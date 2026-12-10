// Числовые эффекты рекомендаций, извлеченные из заключений (анализов) по циклам.
// Источник: файл «Эффекты_рекомендаций_по_анализам.xlsx», лист «Эффекты».
// Таблица создается загрузчиком (scripts/load-effects.js) или демо-режимом,
// при старте рабочего сервера ее никто не создает: эндпоинт без таблицы отвечает «данных нет».
import ExcelJS from 'exceljs';

export const EFFECTS_DDL = `
  CREATE TABLE IF NOT EXISTS recommendation_effects (
    id            serial PRIMARY KEY,
    section       text NOT NULL CHECK (section IN ('registry', 'mio')),
    seq_no        integer,          -- П/п свода (только для реестра)
    cycle         text,
    org_or_region text,             -- госорган или регион из анализа
    doc_no        text,             -- № в перечне документа
    kind_raw      text NOT NULL,    -- «Вид эффекта» как в файле
    unit_raw      text,
    value_before  numeric,
    value_after   numeric,
    magnitude     numeric,          -- величина эффекта в единице файла (нижняя граница диапазона)
    period        text,
    is_summary    boolean NOT NULL DEFAULT false, -- «в целом…» по разделу, дублирует частные
    kind_key      text NOT NULL,    -- budget | staff | labor | term | other
    value_norm    numeric,          -- величина в единице вида: млн тенге в год, штатные единицы, человеко-часы в год, рабочие дни
    countable     boolean NOT NULL DEFAULT false, -- входит в итог Обзора
    recommendation_brief text,
    quote         text,
    source_file   text,
    source_place  text,
    confidence    text,
    loaded_at     timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX IF NOT EXISTS recommendation_effects_seq_idx ON recommendation_effects (section, seq_no);
  CREATE INDEX IF NOT EXISTS recommendation_effects_kind_idx ON recommendation_effects (kind_key);
`;

export const EFFECT_KINDS = ['budget', 'staff', 'labor', 'term'];

export async function ensureEffectsTable(db) {
  await db.query(EFFECTS_DDL);
}

export async function effectsTableExists(db) {
  const { rows } = await db.query(`SELECT to_regclass('public.recommendation_effects') IS NOT NULL AS ok`);
  return rows[0].ok;
}

/** Число из ячейки: «1 234,5», «9–10» (берется нижняя граница), «-3». */
export function parseNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[\s ]/g, '').replace(/,/g, '.');
  const range = s.match(/^(-?\d+(?:\.\d+)?)[–—-](\d+(?:\.\d+)?)$/);
  if (range) return Number(range[1]);
  const m = s.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

const PERIOD_PER_YEAR = { 'в год': 1, 'в месяц': 12, 'в неделю': 52 };

/**
 * Правило подсчета (решение 10.12):
 * - разные виды не складываются; внутри вида все приводится к одной единице;
 * - проценты, «разы», сценарии и величины «на одно обращение/сотрудника» в итог не входят;
 * - сводные фразы «в целом…» в итог не входят (дублируют частные);
 * - сроки не суммируются: считаются рекомендации и типичное «с X до Y».
 */
export function classifyEffect({ kind, unit, period, isSummary, magnitude, before, after }) {
  const k = String(kind || '').trim().toLowerCase();
  const u = String(unit || '').trim().toLowerCase();
  const p = String(period || '').trim().toLowerCase();
  const pct = k.includes('(%)') || k.includes('(раз)') || u === '%' || u === 'раз';
  let size = magnitude ?? (before != null && after != null ? Math.abs(before - after) : null);
  if (size != null) size = Math.abs(size);
  let kind_key = 'other', value_norm = null;
  if (!pct && k === 'бюджет') {
    const f = u === 'млн тенге' ? 1 : u === 'млрд тенге' ? 1000 : u === 'тенге' ? 1e-6 : u === 'тыс. тенге' || u === 'тыс тенге' ? 1e-3 : null;
    if (f != null) { kind_key = 'budget'; value_norm = size != null ? size * f : null; }
  } else if (!pct && k === 'штат') {
    if (u.startsWith('штатн') || u.startsWith('должност') || u.startsWith('единиц')) { kind_key = 'staff'; value_norm = size; }
  } else if (!pct && k === 'трудозатраты') {
    if (u.startsWith('человеко-час')) { kind_key = 'labor'; value_norm = size; }
  } else if (!pct && k === 'срок') {
    if (u === 'рабочих дней' || u === 'дней' || u === 'календарных дней') { kind_key = 'term'; value_norm = size; }
  }
  const perUnit = p === 'на обращение' || p === 'на сотрудника';
  if (value_norm != null && (kind_key === 'budget' || kind_key === 'labor') && PERIOD_PER_YEAR[p]) value_norm *= PERIOD_PER_YEAR[p];
  const countable = kind_key !== 'other' && !pct && !perUnit && !isSummary && value_norm != null && value_norm > 0;
  return { kind_key, value_norm, countable };
}

function cellValue(c) {
  const v = c?.value;
  if (v == null) return null;
  if (typeof v === 'object') {
    if ('result' in v) return v.result ?? null;
    if ('richText' in v) return v.richText.map(t => t.text).join('');
    if ('text' in v) return v.text;
    if (v instanceof Date) return v.toISOString();
  }
  return v;
}

const COLS = {
  no: h => h === '№',
  cycle: h => h === 'цикл',
  org: h => h.startsWith('госорган'),
  file: h => h === 'файл',
  place: h => h.startsWith('место в файле'),
  seqNo: h => h.startsWith('п/п свода'),
  docNo: h => h.startsWith('№ в перечне'),
  brief: h => h.startsWith('рекомендация'),
  kind: h => h.startsWith('вид эффекта'),
  unit: h => h === 'единица',
  before: h => h.startsWith('значение до'),
  after: h => h.startsWith('значение после'),
  delta: h => h.startsWith('изменение'),
  magnitude: h => h.startsWith('величина эффекта'),
  period: h => h === 'период',
  summary: h => h.startsWith('сводный эффект'),
  quote: h => h.startsWith('цитата'),
  confidence: h => h.startsWith('уверенность'),
};

/** Читает лист «Эффекты» и возвращает строки для таблицы recommendation_effects. */
export async function readEffectsWorkbook(filePath) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const ws = wb.getWorksheet('Эффекты');
  if (!ws) throw new Error('В файле нет листа «Эффекты»');
  const head = {};
  ws.getRow(1).eachCell({ includeEmpty: false }, (c, col) => { head[col] = String(cellValue(c) ?? '').trim().toLowerCase(); });
  const col = {};
  for (const [k, pred] of Object.entries(COLS)) {
    const e = Object.entries(head).find(([, h]) => pred(h));
    col[k] = e ? Number(e[0]) : -1;
  }
  const missing = ['cycle', 'kind', 'unit', 'magnitude'].filter(k => col[k] < 0);
  if (missing.length) throw new Error(`Нет колонок: ${missing.join(', ')}`);
  const get = (row, k) => (col[k] > 0 ? cellValue(row.getCell(col[k])) : null);
  const txt = v => (v == null ? null : String(v).trim() || null);
  const out = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const kind = txt(get(row, 'kind'));
    if (!kind) continue;
    const cycle = txt(get(row, 'cycle'));
    const section = cycle && cycle.toUpperCase() === 'МИО' ? 'mio' : 'registry';
    const seq = parseNumber(get(row, 'seqNo'));
    const before = parseNumber(get(row, 'before'));
    const after = parseNumber(get(row, 'after'));
    const magnitude = parseNumber(get(row, 'magnitude')) ?? parseNumber(get(row, 'delta'));
    const unit = txt(get(row, 'unit'));
    const period = txt(get(row, 'period'));
    const isSummary = String(get(row, 'summary') ?? '').trim().toLowerCase() === 'да';
    const cls = classifyEffect({ kind, unit, period, isSummary, magnitude, before, after });
    out.push({
      section, seq_no: section === 'registry' && seq != null ? Math.trunc(seq) : null, cycle,
      org_or_region: txt(get(row, 'org')), doc_no: txt(get(row, 'docNo')),
      kind_raw: kind, unit_raw: unit, value_before: before, value_after: after, magnitude, period, is_summary: isSummary,
      ...cls,
      recommendation_brief: txt(get(row, 'brief')), quote: txt(get(row, 'quote')),
      source_file: txt(get(row, 'file')), source_place: txt(get(row, 'place')), confidence: txt(get(row, 'confidence')),
    });
  }
  return out;
}

const INSERT_COLS = ['section', 'seq_no', 'cycle', 'org_or_region', 'doc_no', 'kind_raw', 'unit_raw', 'value_before', 'value_after',
  'magnitude', 'period', 'is_summary', 'kind_key', 'value_norm', 'countable', 'recommendation_brief', 'quote', 'source_file', 'source_place', 'confidence'];

/** Полностью заменяет эффекты (одна транзакция у вызывающего). */
export async function replaceEffects(client, rows) {
  await client.query('DELETE FROM recommendation_effects');
  for (const r of rows) {
    await client.query(
      `INSERT INTO recommendation_effects (${INSERT_COLS.join(', ')}) VALUES (${INSERT_COLS.map((_, i) => `$${i + 1}`).join(', ')})`,
      INSERT_COLS.map(c => r[c] ?? (c === 'is_summary' || c === 'countable' ? false : null)));
  }
}
