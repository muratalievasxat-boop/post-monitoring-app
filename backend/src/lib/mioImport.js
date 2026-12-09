// Загрузка планов дебюрократизации МИО (xlsx) в раздел МИО.
//
// Поддерживаются три вида файлов:
//  - план одного региона (регион выбирается при загрузке);
//  - файл ТД: по листу на регион, регион берется из названия листа;
//  - свод: один лист, регион в колонке «Регион МИО», сквозная нумерация.
//    Номер пункта тогда считается внутри региона (1, 2, …), как в файле ТД.
// Записи сопоставляются внутри региона:
// сначала по номеру пункта плана (mio_no), затем по тексту рекомендации
// (так находятся записи, перенесенные из реестра без номера), затем по похожему тексту.
// Записи, которых нет в файле, не удаляются. Смена статуса пишется в историю.
// Перед применением создается резервная копия таблиц, как при загрузке свода.
import ExcelJS from 'exceljs';
import {
  ImportError, normalizeText, normalizeSphere,
  backupTables, syncResponsible, dueCols,
} from './registryImport.js';
import { detectRegion, REGIONS } from './mioSchema.js';

// Колонки шаблона: заголовок и варианты, по которым колонка узнается в чужих файлах.
export const TEMPLATE_COLUMNS = [
  { key: 'num', title: '№', width: 6, match: h => ['№', 'п/п', '№ п/п', 'n', 'номер'].includes(h) },
  { key: 'region', title: 'Регион', width: 22, optional: true, match: h => ['регион', 'регион мио', 'мио', 'область'].includes(h) },
  { key: 'sphere', title: 'Сфера', width: 20, match: h => h === 'сфера' || h.startsWith('направлени') || h === 'тема' },
  { key: 'proposal', title: 'Рекомендация', width: 70, match: h => /^(рекомендаци|предложени|мера|меры|мероприяти|наименование)/.test(h) },
  { key: 'responsible', title: 'Ответственный исполнитель', width: 30, match: h => h.startsWith('ответственн') || h.startsWith('исполнител') },
  { key: 'interested', title: 'Заинтересованные органы', width: 25, match: h => h.startsWith('заинтересованн') || h.startsWith('соисполнител') },
  { key: 'completionForm', title: 'Форма завершения', width: 25, match: h => h.startsWith('форма завершения') || h.startsWith('форма исполнения') || h.startsWith('ожидаемый результат') },
  { key: 'due', title: 'Срок исполнения', width: 16, match: h => h.startsWith('срок') },
  { key: 'status', title: 'Статус', width: 16, match: h => h.startsWith('статус') },
  { key: 'progress', title: 'Информация об исполнении', width: 50, match: h => h.startsWith('информация об исполнени') || h.startsWith('ход исполнения') || h.startsWith('позиция го') || h === 'позиция' || h.startsWith('отметка') },
  { key: 'adgs', title: 'Позиция АДГС', width: 30, match: h => h.startsWith('позиция адгс') },
];

// Статусы МИО приходят в разной записи («исполнен», «Предложение исполнено»,
// «На исполнении», «Не поддержено МИО»). Общий normalizeStatus реестра
// считал бы «Не исполнено» исполненным, поэтому здесь свои правила.
export function normalizeMioStatus(value) {
  const raw = normalizeText(value);
  const v = raw.toLowerCase().replace(/\.$/, '');
  const out = (normalized, group) => ({ raw, normalized, group });
  if (!raw || v === 'позиция' || v === 'статус') return out('', 'unknown');
  if (/^не\s*исполн/.test(v)) return out('Не исполнено', 'active');
  if (/частичн/.test(v)) return out('Исполнено частично', 'active');
  if (/не\s*поддерж|не\s*принят|не представляется возможн|исключить/.test(v)) return out('Не поддерживается', 'excluded');
  if (/снят[оа]?\s+с\s+контрол|для снятия/.test(v)) return out('Снято с контроля', 'excluded');
  if (/исполнен/.test(v) && !/на исполнении/.test(v)) return out('Исполнено', 'done');
  if (/в работе|на исполнении|в процессе|прорабатыва|^принято/.test(v)) return out('В работе', 'active');
  return out(raw, 'unknown');
}

export const FIELDS = [
  'sphere_raw', 'sphere_normalized', 'proposal_text', 'responsible_org', 'interested_orgs',
  'completion_form', 'due_raw', 'status_raw', 'status_normalized', 'status_group',
  'position_2026', 'adgs_position',
];

function cellText(cell) {
  const v = cell?.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if ('result' in v) return v.result == null ? '' : String(v.result);
    if (v instanceof Date) return v.toLocaleDateString('ru-RU');
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v);
}

export async function buildTemplate() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('План');
  ws.columns = TEMPLATE_COLUMNS.filter(c => !c.optional).map(c => ({ header: c.title, key: c.key, width: c.width }));
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const help = wb.addWorksheet('Как заполнять');
  help.getColumn(1).width = 110;
  [
    'Один файл содержит план одного региона, регион выбирается при загрузке. Можно загрузить и файл ТД (лист на регион) или свод с колонкой «Регион МИО»: регион определится сам.',
    'Одна строка равна одной рекомендации. Обязательны колонки «№» и «Рекомендация».',
    '«№» — номер пункта в плане региона. По нему запись обновляется при повторной загрузке.',
    '«Сфера» — общая тема для сравнения регионов: Функции, Госуправление, Отчетность, Госзакупки, Цифровизация, Госуслуги и др.',
    '«Срок исполнения» — например: «1 квартал 2026 года», «до 30 июня 2026 года», «2026 год».',
    '«Статус» — Исполнено, Исполнено частично, В работе, Не исполнено, Не поддерживается, Снято с контроля или пусто. Пустой статус при повторной загрузке не стирает уже указанный.',
    'Повторная загрузка обновляет записи и добавляет новые. Записи, которых нет в файле, не удаляются.',
  ].forEach(t => help.addRow([t]));
  return wb.xlsx.writeBuffer();
}

const cleanRegionCell = t => normalizeText(t).replace(/^\d+\s*/, '');

function findHeader(sheet) {
  for (let r = 1; r <= Math.min(15, sheet.rowCount); r++) {
    const headers = {};
    sheet.getRow(r).eachCell({ includeEmpty: false }, (c, col) => { headers[col] = normalizeText(cellText(c)).toLowerCase(); });
    const COL = {};
    for (const c of TEMPLATE_COLUMNS) {
      const e = Object.entries(headers).find(([col, h]) => c.match(h) && !Object.values(COL).includes(Number(col)));
      COL[c.key] = e ? Number(e[0]) : -1;
    }
    if (COL.num > 0 && COL.proposal > 0) return { headerRowNo: r, COL };
  }
  return null;
}

// fallbackRegion: регион, выбранный при загрузке ('' — определить по файлу).
export async function parseMioWorkbook(buffer, fileName, fallbackRegion = '') {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch {
    throw new ImportError('Файл поврежден или не является файлом Excel. Сохраните его как «Книга Excel (.xlsx)» и загрузите снова.');
  }
  const found = wb.worksheets.map(sheet => ({ sheet, h: findHeader(sheet) })).filter(x => x.h);
  if (!found.length) throw new ImportError('Не найдена строка заголовков с колонками «№» и «Рекомендация». Используйте шаблон.');
  const multiSheet = found.length > 1;

  const rows = [];
  const warnings = [];
  const sheets = [];
  const columns = {};
  for (const { sheet, h } of found) {
    const { headerRowNo, COL } = h;
    for (const c of TEMPLATE_COLUMNS) columns[c.title] = columns[c.title] || COL[c.key] > 0;
    // Регион листа: по названию листа (файл ТД) или по строкам над заголовком.
    let sheetRegion = multiSheet ? detectRegion(sheet.name) : null;
    if (!sheetRegion && multiSheet) {
      for (let r = 1; r < headerRowNo && !sheetRegion; r++) sheet.getRow(r).eachCell(c => { sheetRegion = sheetRegion || detectRegion(cellText(c)); });
    }
    if (multiSheet && !sheetRegion) { warnings.push(`Лист «${sheet.name}»: регион не определен, лист пропущен`); continue; }

    const get = (row, k) => (COL[k] > 0 ? normalizeText(cellText(row.getCell(COL[k]))) : '');
    const getOrg = (row, k) => (COL[k] > 0 ? String(cellText(row.getCell(COL[k]))).split(/\r?\n/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n') : '');
    let currentRegion = null;      // для свода: регион переносится вниз до следующей смены
    const ordinal = new Map();     // номер пункта внутри региона
    const seen = new Map();
    let sheetRows = 0;
    for (let r = headerRowNo + 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const numRaw = get(row, 'num');
      const proposal = get(row, 'proposal');
      if (!numRaw && !proposal) continue;
      if (!proposal) { warnings.push(`${sheet.name}, строка ${r}: пустая рекомендация, пропущена`); continue; }

      let region = sheetRegion;
      if (!region && COL.region > 0) {
        const cell = cleanRegionCell(get(row, 'region'));
        const d = cell ? detectRegion(cell) : null;
        if (d) currentRegion = d;
        region = currentRegion;
      }
      region = region || fallbackRegion || null;
      if (!region) { warnings.push(`${sheet.name}, строка ${r}: регион не определен, пропущена`); continue; }

      const n = (ordinal.get(region) || 0) + 1;
      ordinal.set(region, n);
      // Сквозная нумерация свода заменяется номером внутри региона.
      const parsedNum = parseInt(numRaw.replace(/[^\d]/g, ''), 10);
      const fromColumn = !sheetRegion && COL.region > 0;
      const num = fromColumn || !Number.isFinite(parsedNum) ? n : parsedNum;
      const k = `${region}|${num}`;
      if (seen.has(k)) { warnings.push(`${sheet.name}, строка ${r}: номер ${num} повторяется в регионе (уже в строке ${seen.get(k)}), пропущена`); continue; }
      seen.set(k, r);

      const status = normalizeMioStatus(get(row, 'status'));
      if (status.raw && status.group === 'unknown' && status.normalized === '') warnings.push(`${sheet.name}, строка ${r}: статус «${status.raw}» не распознан, оставлен пустым`);
      const sphere = normalizeSphere(get(row, 'sphere'));
      const responsible = getOrg(row, 'responsible') || (COL.region > 0 ? getOrg(row, 'region').replace(/^\d+\s*/, '') : '');
      rows.push({
        region,
        mio_no: num,
        source_row_no: r,
        source_sheet_name: sheet.name,
        sphere_raw: sphere.raw,
        sphere_normalized: sphere.normalized,
        proposal_text: proposal,
        responsible_org: responsible,
        interested_orgs: get(row, 'interested'),
        completion_form: get(row, 'completionForm'),
        due_raw: get(row, 'due'),
        status_raw: status.raw,
        status_normalized: status.normalized,
        status_group: status.group,
        position_2026: get(row, 'progress'),
        adgs_position: get(row, 'adgs'),
      });
      sheetRows++;
    }
    sheets.push({ name: sheet.name, rows: sheetRows });
  }
  if (!rows.length) throw new ImportError('В файле нет ни одной строки с рекомендацией и регионом. Если в файле нет колонки «Регион МИО», выберите регион.');

  const regions = [...new Set(rows.map(r => r.region))];
  // Для файла одного региона: регион по заголовку и ответственным, чтобы предупредить о неверном выборе.
  let detectedRegion = null;
  if (regions.length === 1 && fallbackRegion) {
    const votes = new Map();
    const vote = t => { const reg = detectRegion(t); if (reg) votes.set(reg, (votes.get(reg) || 0) + 1); };
    const { sheet, h } = found[0];
    for (let r = 1; r < h.headerRowNo; r++) sheet.getRow(r).eachCell(c => vote(cellText(c)));
    vote(sheet.name);
    rows.forEach(x => vote(x.responsible_org));
    detectedRegion = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  return { rows, warnings, sheets, sheetName: sheets.map(x => x.name).join(', '), fileName, columns, regions, detectedRegion };
}

// Похожесть текстов: доля общих слов (коэффициент Дайса по словам).
// Нужна, когда текст рекомендации в реестре отличается от файла кавычками, точкой или словом.
export const SIMILAR = Number(process.env.MIO_SIMILAR) || 0.8;
function words(t) {
  return new Set(String(t ?? '').toLowerCase().replace(/ё/g, 'е').split(/[^a-zа-я0-9әіңғүұқөһ]+/i).filter(w => w.length > 1));
}
export function similarity(a, b) {
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let common = 0;
  for (const w of A) if (B.has(w)) common++;
  return 2 * common / (A.size + B.size);
}
/** Жадно подбирает пары самых похожих текстов не ниже порога; каждый элемент входит не более чем в одну пару. */
export function pairSimilar(left, right, textL, textR, threshold = SIMILAR) {
  const cand = [];
  const wr = right.map(x => textR(x));
  left.forEach((l, i) => {
    const tl = textL(l);
    right.forEach((_, j) => { const s = similarity(tl, wr[j]); if (s >= threshold) cand.push([s, i, j]); });
  });
  cand.sort((a, b) => b[0] - a[0]);
  const ui = new Set(), uj = new Set(), pairs = [];
  for (const [s, i, j] of cand) {
    if (ui.has(i) || uj.has(j)) continue;
    ui.add(i); uj.add(j);
    pairs.push({ left: left[i], right: right[j], score: Math.round(s * 100) });
  }
  return pairs;
}

const same = (a, b) => normalizeText(a ?? '') === normalizeText(b ?? '');
const key = t => normalizeText(t).toLowerCase();

// Пустая ячейка в файле не стирает заполненное в базе (статус, ход исполнения и т. д.).
function changedFields(e, r) {
  return FIELDS.filter(f => normalizeText(r[f]) !== '' && !same(e[f], r[f]));
}

async function planRegion(db, rows, region) {
  const { rows: existing } = await db.query(
    `SELECT id, mio_no, ${FIELDS.join(', ')} FROM recommendations WHERE section = 'mio' AND region = $1`, [region]);
  const byNo = new Map(existing.filter(e => e.mio_no != null).map(e => [Number(e.mio_no), e]));
  // Одинаковый текст бывает у нескольких пунктов (разные районы), поэтому список.
  const byText = new Map();
  for (const e of existing) {
    const k = key(e.proposal_text);
    if (!byText.has(k)) byText.set(k, []);
    byText.get(k).push(e);
  }
  const used = new Set();
  const inserts = [], updates = [], statusChanges = [], textChanges = [];
  let unchanged = 0;
  const matched = [];
  const pending = [];
  for (const r of rows) {
    let e = byNo.get(r.mio_no);
    if (!e || used.has(e.id)) e = (byText.get(key(r.proposal_text)) || []).find(x => !used.has(x.id) && x.mio_no == null);
    if (!e) { pending.push(r); continue; }
    used.add(e.id);
    matched.push([r, e]);
  }
  // Второй проход: похожий текст среди записей без номера (перенесенных из реестра).
  const free = existing.filter(e => e.mio_no == null && !used.has(e.id));
  const fuzzy = pairSimilar(pending, free, r => r.proposal_text, e => e.proposal_text);
  const fuzzyRows = new Set(fuzzy.map(p => p.left));
  for (const p of fuzzy) { used.add(p.right.id); matched.push([p.left, p.right]); }
  for (const r of pending) if (!fuzzyRows.has(r)) inserts.push(r);
  for (const [r, e] of matched) {
    const changed = changedFields(e, r);
    const setNo = e.mio_no == null || Number(e.mio_no) !== r.mio_no;
    if (!changed.length && !setNo) { unchanged++; continue; }
    updates.push({ id: e.id, row: r, changed, setNo });
    if (changed.includes('proposal_text')) textChanges.push({ region, mio_no: r.mio_no, from: e.proposal_text, to: r.proposal_text });
    if (changed.includes('status_normalized')) statusChanges.push({ region, mio_no: r.mio_no, from: e.status_normalized, to: r.status_normalized });
  }
  return { region, inRegion: existing.length, inFile: rows.length, inserts, updates, unchanged, statusChanges, textChanges, fuzzy: fuzzy.length, notInFile: existing.length - used.size };
}

export async function planMioImport(db, parsed) {
  const byRegion = [];
  for (const region of parsed.regions) {
    if (!REGIONS.includes(region)) throw new ImportError(`Неизвестный регион «${region}»`);
    byRegion.push(await planRegion(db, parsed.rows.filter(r => r.region === region), region));
  }
  const sum = k => byRegion.reduce((a, p) => a + (Array.isArray(p[k]) ? p[k].length : p[k]), 0);
  const cat = k => byRegion.flatMap(p => p[k]);
  return {
    byRegion,
    inRegion: sum('inRegion'), inFile: sum('inFile'), fuzzy: sum('fuzzy'), unchanged: sum('unchanged'), notInFile: sum('notInFile'),
    inserts: cat('inserts'), updates: cat('updates'), statusChanges: cat('statusChanges'), textChanges: cat('textChanges'),
  };
}

export function summarizeMio(plan, parsed) {
  return {
    regions: plan.byRegion.map(p => ({
      region: p.region, in_file: p.inFile, in_region: p.inRegion, to_insert: p.inserts.length,
      to_update: p.updates.length, unchanged: p.unchanged, status_changes: p.statusChanges.length,
    })),
    sheet: parsed.sheetName,
    columns: parsed.columns,
    in_file: plan.inFile,
    in_region: plan.inRegion,
    to_insert: plan.inserts.length,
    to_update: plan.updates.length,
    unchanged: plan.unchanged,
    not_in_file: plan.notInFile,
    fuzzy_matches: plan.fuzzy,
    status_changes: plan.statusChanges.length,
    status_changes_sample: plan.statusChanges.slice(0, 20),
    text_changes: plan.textChanges.length,
    text_changes_sample: plan.textChanges.slice(0, 10),
    detected_region: parsed.detectedRegion,
    sample: parsed.rows.slice(0, 10).map(r => ({ region: r.region, mio_no: r.mio_no, sphere: r.sphere_normalized, proposal_text: r.proposal_text, due_raw: r.due_raw, status: r.status_normalized })),
    warnings: parsed.warnings.slice(0, 50),
    warnings_total: parsed.warnings.length,
  };
}

export async function applyMioImport(pool, parsed, { userEmail }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE recommendations IN SHARE ROW EXCLUSIVE MODE');
    const plan = await planMioImport(client, parsed);
    const backups = await backupTables(client);
    const comment = `План МИО ${parsed.fileName || ''}${userEmail ? ` (${userEmail})` : ''}`.trim();

    for (const { id, row, changed } of plan.updates) {
      const prev = await client.query('SELECT status_normalized FROM recommendations WHERE id = $1', [id]);
      const sets = ['mio_no = $1', 'source_row_no = $2', 'source_file_name = $3', 'source_sheet_name = $4', 'updated_at = now()'];
      const vals = [row.mio_no, row.source_row_no, parsed.fileName, row.source_sheet_name];
      for (const f of changed) { vals.push(row[f]); sets.push(`${f} = $${vals.length}`); }
      if (changed.includes('due_raw')) {
        const dc = dueCols(row.due_raw);
        vals.push(dc.due_sort_key, dc.due_parse_failed);
        sets.push(`due_sort_key = $${vals.length - 1}`, `due_parse_failed = $${vals.length}`);
      }
      if (changed.includes('status_normalized')) sets.push('status_updated_at = now()');
      vals.push(id);
      await client.query(`UPDATE recommendations SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
      if (changed.includes('status_normalized')) {
        await client.query('INSERT INTO status_history (record_id, old_status, new_status, comment) VALUES ($1, $2, $3, $4)',
          [id, prev.rows[0]?.status_normalized, row.status_normalized, comment]);
      }
      if (changed.includes('responsible_org')) await syncResponsible(client, id, row.responsible_org);
    }

    for (const row of plan.inserts) {
      const dc = dueCols(row.due_raw);
      const cols = ['section', 'region', 'mio_no', ...FIELDS, 'due_sort_key', 'due_parse_failed', 'source_row_no', 'source_file_name', 'source_sheet_name'];
      const vals = ['mio', row.region, row.mio_no, ...FIELDS.map(f => row[f]), dc.due_sort_key, dc.due_parse_failed, row.source_row_no, parsed.fileName, row.source_sheet_name];
      const { rows: [{ id }] } = await client.query(
        `INSERT INTO recommendations (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, vals);
      await syncResponsible(client, id, row.responsible_org);
    }
    for (const p of plan.byRegion) {
      await client.query(
        `INSERT INTO mio_imports (created_by, region, file_name, inserted, updated, backups) VALUES ($1, $2, $3, $4, $5, $6)`,
        [userEmail || null, p.region, parsed.fileName, p.inserts.length, p.updates.length, backups]);
    }
    await client.query('COMMIT');
    return { plan, backups };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
