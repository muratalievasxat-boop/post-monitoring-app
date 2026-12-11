// Эффекты рекомендаций по анализам (заключениям) циклов.
// Источник: файл «Эффекты_рекомендаций_по_анализам.xlsx», лист «Расчет по кейсам»:
// одна строка на рекомендацию и найденный эффект (или строка «нет», если чисел в кейсе нет).
// Таблица создается загрузчиком (scripts/load-effects.js) или демо-режимом;
// рабочий сервер ее не создает: без таблицы эндпоинты отвечают «данных нет».
import ExcelJS from 'exceljs';
import { linkEffects } from './effectsLink.js';

export const EFFECTS_DDL = `
  DROP TABLE IF EXISTS recommendation_effects;
  CREATE TABLE recommendation_effects (
    id             serial PRIMARY KEY,
    section        text NOT NULL CHECK (section IN ('registry', 'mio')),
    seq_no         integer,          -- П/п свода (центр); для МИО null
    rec_key        text NOT NULL,    -- ключ рекомендации из файла (центр: П/п, МИО: код ТД)
    cycle          text,
    doc_name       text,             -- файл заключения
    list_no        text,             -- № в перечне документа
    analysis_part  text,             -- раздел анализа: Кадры, Госуслуги, НПА, Мониторинг
    case_title     text,
    rec_text       text,
    short_title    text,             -- короткая формулировка для Обзора (если задана)
    status_file    text,             -- статус по своду на дату файла
    nature         text,             -- заявленный | расчетный | охват | нет
    type_raw       text,
    value          numeric,
    unit_raw       text,
    formula        text,
    source_quote   text,
    assumption     text,
    reliability    text,
    note           text,
    kind_key       text NOT NULL,    -- см. EFFECT_KINDS
    value_norm     numeric,          -- в единице вида: млн тенге, штатные единицы, дни, документы, визиты в год, часы в год
    term_before    numeric,          -- срок «с X до Y», если есть
    term_after     numeric,
    recommendation_id integer,       -- запись реестра (recommendations.id): центр или область; см. lib/effectsLink.js
    link_method    text,             -- seq_no | mio_no | text
    loaded_at      timestamptz NOT NULL DEFAULT now()
  );
  CREATE INDEX recommendation_effects_seq_idx ON recommendation_effects (section, seq_no);
  CREATE INDEX recommendation_effects_kind_idx ON recommendation_effects (kind_key);
  CREATE INDEX recommendation_effects_rec_idx ON recommendation_effects (recommendation_id);
`;

// Виды эффекта, которые складываются в итоги Обзора.
//   budget_year  экономия бюджета в год, млн тенге
//   budget_once  разовый эффект для бюджета, млн тенге
//   staff        штатные единицы
//   term         сокращение срока услуги или процедуры, дни (не суммируется: считаются рекомендации и средний выигрыш)
//   docs         документы и справки, которые больше не нужны в заявке
//   visits       визиты в ЦОН и госорганы, которых больше не будет, в год
//   citizen_time время граждан, часы в год
//   staff_time   время госслужащих на ручную работу, часы в год
//   reports      виды отчетов, переведенные в автоматический режим
//   scale        масштаб проблемы из кейса (охват), в итоги не входит
//   other        прочие числовые эффекты (видны в списке)
//   none         в кейсе нет чисел
export const EFFECT_KINDS = ['budget_year', 'budget_once', 'staff', 'term', 'docs', 'visits', 'citizen_time', 'staff_time', 'reports'];

// Правки к файлу, согласованные с заказчиком.
// № 1316: в заключении «7000–8000 человеко-часов в год», но расчет самих авторов
// (2 000 писем по 20 минут) дает около 667 часов; решение 10.12: брать расчет авторов.
export const OVERRIDES = {
  registry: {
    1316: { match: r => /трудозатрат/i.test(r.type_raw || ''), value: 2000 * 20 / 60, formula: '2 000 писем × 20 мин',
      assumption: 'расчет по данным кейса', unit_raw: 'человеко-часов в год' },
  },
};

// Короткие формулировки для Обзора. Для остальных рекомендаций берется начало текста.
export const SHORT_TITLES = {
  75: 'Сведения о здоровье ребенка из информационных систем вместо справок',
  95: 'Автоматическое формирование отчетов',
  737: 'Проактивное переоформление разрешения на спецводопользование',
  739: 'Аренда водохозяйственных сооружений: исключить документы из Правил',
  607: 'Батиметрическая съемка раз в год вместо четырех',
  1003: 'Поэтапная оптимизация фронт-офисов ЦОН',
  1006: 'Поступление средств, не уплаченных за госуслугу',
  1011: 'Служба 1414 сама перезванивает гражданам вместо ожидания на линии',
  1033: 'Перерегистрация юрлиц без визита в ЦОН: данные передает нотариус',
  1034: 'Справка о доходах на портале, без похода в ЦОН',
  1035: 'Автоматическое уведомление об изменении ОКЭД на портале',
  1054: 'Издержки МИО при регистрации: изменение приказа МЦРИАП',
  1104: 'Ликвидация НАО «Казахстанский институт общественного развития»',
  1105: 'Реорганизация НАО «Международный центр межконфессионального и межрелигиозного диалога»',
  1269: 'Передача 6 колледжей Жамбылской области в конкурентную среду',
  1293: 'Земельный участок в поселке или селе через ЦОН',
};

// Рекомендация, которая показывается в карточке «Время граждан» (линия 1414).
export const CITIZEN_TIME_SEQ = 1011;

export async function ensureEffectsTable(db) {
  await db.query(EFFECTS_DDL);
}

/** Таблица эффектов есть и уже привязана к реестру (колонка recommendation_id). */
export async function effectsTableExists(db) {
  const { rows } = await db.query(`
    SELECT EXISTS (SELECT 1 FROM information_schema.columns
                   WHERE table_schema = 'public' AND table_name = 'recommendation_effects' AND column_name = 'recommendation_id') AS ok`);
  return rows[0].ok;
}

/** Число из ячейки: «1 234,5», «9–10» (берется нижняя граница), «-3». */
export function parseNumber(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).replace(/[\s ]/g, '').replace(/,/g, '.');
  const range = s.match(/^(-?\d+(?:\.\d+)?)[–—-](\d+(?:\.\d+)?)$/);
  if (range) return Number(range[1]);
  const m = s.match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/** «15 − 3» или «(15 → 3)» → { before, after }. */
export function parseTermPair(formula, unit) {
  const f = String(formula || '').match(/^\s*(\d+(?:[.,]\d+)?)\s*[−–-]\s*(\d+(?:[.,]\d+)?)\s*$/);
  if (f) return { before: Number(f[1].replace(',', '.')), after: Number(f[2].replace(',', '.')) };
  const u = String(unit || '').match(/(\d+(?:[.,]\d+)?)\s*→\s*(\d+(?:[.,]\d+)?)/);
  if (u) return { before: Number(u[1].replace(',', '.')), after: Number(u[2].replace(',', '.')) };
  return null;
}

/**
 * Вид эффекта и величина в единице вида. Правило:
 * - деньги: «млрд/млн/тенге»; «в год» в единице = ежегодно, иначе разово; суммы граждан и МРП в бюджет не входят;
 * - штат: тип про штат или должности;
 * - срок: сокращение срока в днях (недели × 5);
 * - документы: снятые документы и справки на заявку (бумажные потоки «в год» не входят);
 * - визиты: снятые посещения ЦОН и госорганов в год, физические возвраты бланков;
 * - время граждан и госслужащих: часы в год;
 * - отчеты: виды отчетов, переведенные в автоматический режим.
 */
export function classifyEffect({ nature, type, unit, value }) {
  const n = String(nature || '').trim().toLowerCase();
  const t = String(type || '').trim().toLowerCase();
  const u = String(unit || '').trim().toLowerCase();
  if (n === 'нет' || !n) return { kind_key: 'none', value_norm: null };
  if (n === 'охват') return { kind_key: 'scale', value_norm: value };
  if (value == null) return { kind_key: 'other', value_norm: null };
  const v = Math.abs(value);
  const yearly = /в год/.test(u);
  if (/^(млрд|млн|тыс\.?|тенге)/.test(u) && !/семью|мрп/.test(u)) {
    const f = u.startsWith('млрд') ? 1000 : u.startsWith('млн') ? 1 : u.startsWith('тыс') ? 1e-3 : 1e-6;
    return { kind_key: yearly ? 'budget_year' : 'budget_once', value_norm: v * f };
  }
  if (/штат|должност/.test(t) || /^штатн/.test(u)) return { kind_key: 'staff', value_norm: v };
  if (/срок/.test(t) && !/увеличен/.test(t)) {
    if (/недел/.test(u)) return { kind_key: 'term', value_norm: v * 5 };
    if (/дн|день|дня/.test(u)) return { kind_key: 'term', value_norm: v };
  }
  if (/документ|справк/.test(t) && !yearly) return { kind_key: 'docs', value_norm: v };
  if ((/посещени/.test(t) && yearly) || (/возврат/.test(u) && yearly)) return { kind_key: 'visits', value_norm: v };
  if (/времени заявител/.test(t) && /^час/.test(u) && yearly) return { kind_key: 'citizen_time', value_norm: v };
  if (/трудозатрат/.test(t) && /час/.test(u) && yearly) return { kind_key: 'staff_time', value_norm: v };
  if (/автоматизация отчетност/.test(t)) return { kind_key: 'reports', value_norm: v };
  return { kind_key: 'other', value_norm: null };
}

function cellValue(c) {
  const v = c?.value;
  if (v == null) return null;
  if (typeof v === 'object') {
    if ('result' in v) return v.result ?? null;
    if ('richText' in v) return v.richText.map(x => x.text).join('');
    if ('text' in v) return v.text;
    if (v instanceof Date) return v.toISOString();
  }
  return v;
}

const COLS = {
  cycle: h => h === 'цикл',
  doc: h => h === 'документ',
  seqNo: h => h.startsWith('п/п свода'),
  listNo: h => h.startsWith('№ в перечне'),
  part: h => h.startsWith('раздел анализа'),
  caseTitle: h => h.startsWith('кейс'),
  rec: h => h === 'рекомендация',
  status: h => h.startsWith('статус'),
  nature: h => h.startsWith('характер'),
  type: h => h.startsWith('тип эффекта'),
  value: h => h.startsWith('величина'),
  unit: h => h === 'единица',
  formula: h => h === 'формула',
  quote: h => h.startsWith('исходные числа'),
  assumption: h => h === 'допущение',
  reliability: h => h === 'надежность',
  note: h => h === 'примечание',
  key: h => h.startsWith('ключ'),
};

export function shorten(text, max = 110) {
  let s = String(text || '').replace(/\s+/g, ' ').trim()
    .replace(/^(рассмотреть (вопрос|возможность)( о)?|предлагается|рекомендуется|принять меры по)\s+/i, '');
  if (!s) return null;
  s = s[0].toUpperCase() + s.slice(1);
  if (s.length <= max) return s.replace(/\.$/, '');
  const cut = s.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), 60)).replace(/[,;:.\s]+$/, '') + '…';
}

/** Читает лист «Расчет по кейсам» (путь к файлу или Buffer) и возвращает строки для recommendation_effects. */
export async function readEffectsWorkbook(source) {
  const wb = new ExcelJS.Workbook();
  if (Buffer.isBuffer(source)) await wb.xlsx.load(source);
  else await wb.xlsx.readFile(source);
  const ws = wb.getWorksheet('Расчет по кейсам');
  if (!ws) throw new Error('В файле нет листа «Расчет по кейсам»');
  const head = {};
  ws.getRow(1).eachCell({ includeEmpty: false }, (c, col) => { head[col] = String(cellValue(c) ?? '').trim().toLowerCase(); });
  const col = {};
  for (const [k, pred] of Object.entries(COLS)) {
    const e = Object.entries(head).find(([, h]) => pred(h));
    col[k] = e ? Number(e[0]) : -1;
  }
  const missing = ['cycle', 'nature', 'type', 'value', 'unit', 'key'].filter(k => col[k] < 0);
  if (missing.length) throw new Error(`Нет колонок: ${missing.join(', ')}`);
  const get = (row, k) => (col[k] > 0 ? cellValue(row.getCell(col[k])) : null);
  const txt = v => (v == null ? null : String(v).trim() || null);
  const out = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const cycle = txt(get(row, 'cycle'));
    const key = txt(get(row, 'key'));
    if (!cycle || !key) continue;
    const section = cycle.toUpperCase() === 'МИО' ? 'mio' : 'registry';
    const seq = section === 'registry' ? parseNumber(get(row, 'seqNo')) : null;
    const rec = {
      section, seq_no: seq != null ? Math.trunc(seq) : null, rec_key: key, cycle,
      doc_name: txt(get(row, 'doc')), list_no: txt(get(row, 'listNo')), analysis_part: txt(get(row, 'part')),
      case_title: txt(get(row, 'caseTitle')), rec_text: txt(get(row, 'rec')), status_file: txt(get(row, 'status')),
      nature: txt(get(row, 'nature')), type_raw: txt(get(row, 'type')), value: parseNumber(get(row, 'value')),
      unit_raw: txt(get(row, 'unit')), formula: txt(get(row, 'formula')), source_quote: txt(get(row, 'quote')),
      assumption: txt(get(row, 'assumption')), reliability: txt(get(row, 'reliability')), note: txt(get(row, 'note')),
    };
    const ov = rec.seq_no != null ? OVERRIDES[section]?.[rec.seq_no] : null;
    if (ov && ov.match(rec)) Object.assign(rec, { value: ov.value, formula: ov.formula, assumption: ov.assumption, unit_raw: ov.unit_raw ?? rec.unit_raw });
    const cls = classifyEffect({ nature: rec.nature, type: rec.type_raw, unit: rec.unit_raw, value: rec.value });
    const pair = cls.kind_key === 'term' ? parseTermPair(rec.formula, rec.unit_raw) : null;
    out.push({
      ...rec, ...cls,
      term_before: pair?.before ?? null, term_after: pair?.after ?? null,
      short_title: (rec.seq_no != null && section === 'registry' && SHORT_TITLES[rec.seq_no]) || shorten(rec.rec_text),
    });
  }
  return out;
}

const INSERT_COLS = ['section', 'seq_no', 'rec_key', 'cycle', 'doc_name', 'list_no', 'analysis_part', 'case_title', 'rec_text', 'short_title',
  'status_file', 'nature', 'type_raw', 'value', 'unit_raw', 'formula', 'source_quote', 'assumption', 'reliability', 'note',
  'kind_key', 'value_norm', 'term_before', 'term_after'];

/** Пересоздает таблицу, записывает эффекты и привязывает их к записям реестра (одна транзакция у вызывающего). */
export async function replaceEffects(client, rows) {
  await ensureEffectsTable(client);
  await insertEffects(client, rows);
  // Каждая строка эффекта получает ссылку на свою запись реестра (центр или область).
  return linkEffects(client);
}

/** Добавляет строки эффектов в существующую таблицу (без привязки). */
export async function insertEffects(client, rows) {
  const chunk = 200;
  for (let i = 0; i < rows.length; i += chunk) {
    const part = rows.slice(i, i + chunk);
    const values = [];
    const tuples = part.map((r, j) => `(${INSERT_COLS.map((c, k) => { values.push(r[c] ?? null); return `$${j * INSERT_COLS.length + k + 1}`; }).join(', ')})`);
    await client.query(`INSERT INTO recommendation_effects (${INSERT_COLS.join(', ')}) VALUES ${tuples.join(', ')}`, values);
  }
}
