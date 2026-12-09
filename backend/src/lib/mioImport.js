// Загрузка плана дебюрократизации одного региона (xlsx) в раздел МИО.
//
// Регион выбирается при загрузке. Записи сопоставляются внутри региона:
// сначала по номеру пункта плана (mio_no), затем по тексту рекомендации
// (так находятся записи, перенесенные из реестра без номера).
// Записи, которых нет в файле, не удаляются. Смена статуса пишется в историю.
// Перед применением создается резервная копия таблиц, как при загрузке свода.
import ExcelJS from 'exceljs';
import {
  ImportError, normalizeText, normalizeStatus, normalizeSphere,
  backupTables, syncResponsible, dueCols,
} from './registryImport.js';
import { detectRegion } from './mioSchema.js';

// Колонки шаблона: заголовок и варианты, по которым колонка узнается в чужих файлах.
export const TEMPLATE_COLUMNS = [
  { key: 'num', title: '№', width: 6, match: h => ['№', 'п/п', '№ п/п', 'n', 'номер'].includes(h) },
  { key: 'sphere', title: 'Сфера', width: 20, match: h => h === 'сфера' || h.startsWith('направлени') || h === 'тема' },
  { key: 'proposal', title: 'Рекомендация', width: 70, match: h => /^(рекомендаци|предложени|мера|меры|мероприяти|наименование)/.test(h) },
  { key: 'responsible', title: 'Ответственный исполнитель', width: 30, match: h => h.startsWith('ответственн') || h.startsWith('исполнител') },
  { key: 'interested', title: 'Заинтересованные органы', width: 25, match: h => h.startsWith('заинтересованн') || h.startsWith('соисполнител') },
  { key: 'completionForm', title: 'Форма завершения', width: 25, match: h => h.startsWith('форма завершения') || h.startsWith('форма исполнения') || h.startsWith('ожидаемый результат') },
  { key: 'due', title: 'Срок исполнения', width: 16, match: h => h.startsWith('срок') },
  { key: 'status', title: 'Статус', width: 16, match: h => h.startsWith('статус') },
  { key: 'progress', title: 'Информация об исполнении', width: 50, match: h => h.startsWith('информация об исполнени') || h.startsWith('ход исполнения') || h.startsWith('позиция го') || h.startsWith('отметка') },
  { key: 'adgs', title: 'Позиция АДГС', width: 30, match: h => h.startsWith('позиция адгс') },
];

const FIELDS = [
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
  ws.columns = TEMPLATE_COLUMNS.map(c => ({ header: c.title, key: c.key, width: c.width }));
  const head = ws.getRow(1);
  head.font = { bold: true };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  const help = wb.addWorksheet('Как заполнять');
  help.getColumn(1).width = 110;
  [
    'Один файл содержит план одного региона. Регион выбирается при загрузке.',
    'Одна строка равна одной рекомендации. Обязательны колонки «№» и «Рекомендация».',
    '«№» — номер пункта в плане региона. По нему запись обновляется при повторной загрузке.',
    '«Сфера» — общая тема для сравнения регионов: Функции, Госуправление, Отчетность, Госзакупки, Цифровизация, Госуслуги и др.',
    '«Срок исполнения» — например: «1 квартал 2026 года», «до 30 июня 2026 года», «2026 год».',
    '«Статус» — Исполнено, В работе или пусто. Пустой статус при повторной загрузке не стирает уже указанный.',
    'Повторная загрузка обновляет записи и добавляет новые. Записи, которых нет в файле, не удаляются.',
  ].forEach(t => help.addRow([t]));
  return wb.xlsx.writeBuffer();
}

export async function parseMioWorkbook(buffer, fileName) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch {
    throw new ImportError('Файл поврежден или не является файлом Excel. Сохраните его как «Книга Excel (.xlsx)» и загрузите снова.');
  }
  // Лист: «План», иначе первый лист, где найдутся заголовки.
  const sheets = [...wb.worksheets].sort((a, b) => (b.name.trim().toLowerCase() === 'план') - (a.name.trim().toLowerCase() === 'план'));
  for (const sheet of sheets) {
    for (let r = 1; r <= Math.min(15, sheet.rowCount); r++) {
      const headers = {};
      sheet.getRow(r).eachCell({ includeEmpty: false }, (c, col) => { headers[col] = normalizeText(cellText(c)).toLowerCase(); });
      const COL = {};
      for (const c of TEMPLATE_COLUMNS) {
        const e = Object.entries(headers).find(([col, h]) => c.match(h) && !Object.values(COL).includes(Number(col)));
        COL[c.key] = e ? Number(e[0]) : -1;
      }
      if (COL.num > 0 && COL.proposal > 0) return readRows(sheet, r, COL, fileName);
    }
  }
  throw new ImportError('Не найдена строка заголовков с колонками «№» и «Рекомендация». Используйте шаблон.');
}

function readRows(sheet, headerRowNo, COL, fileName) {
  const rows = [];
  const warnings = [];
  const seen = new Map();
  const get = (row, k) => (COL[k] > 0 ? normalizeText(cellText(row.getCell(COL[k]))) : '');
  const getOrg = (row, k) => (COL[k] > 0 ? String(cellText(row.getCell(COL[k]))).split(/\r?\n/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n') : '');
  for (let r = headerRowNo + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const numRaw = get(row, 'num');
    const proposal = get(row, 'proposal');
    if (!numRaw && !proposal) continue;
    const num = parseInt(numRaw.replace(/[^\d]/g, ''), 10);
    if (!Number.isFinite(num)) { warnings.push(`Строка ${r}: нет номера пункта, пропущена`); continue; }
    if (!proposal) { warnings.push(`Строка ${r} (№ ${num}): пустая рекомендация, пропущена`); continue; }
    if (seen.has(num)) { warnings.push(`Строка ${r}: номер ${num} повторяется (уже в строке ${seen.get(num)}), пропущена`); continue; }
    seen.set(num, r);
    const status = normalizeStatus(get(row, 'status'));
    const sphere = normalizeSphere(get(row, 'sphere'));
    rows.push({
      mio_no: num,
      source_row_no: r,
      sphere_raw: sphere.raw,
      sphere_normalized: sphere.normalized,
      proposal_text: proposal,
      responsible_org: getOrg(row, 'responsible'),
      interested_orgs: get(row, 'interested'),
      completion_form: get(row, 'completionForm'),
      due_raw: get(row, 'due'),
      status_raw: status.raw,
      status_normalized: status.normalized,
      status_group: status.group,
      position_2026: get(row, 'progress'),
      adgs_position: get(row, 'adgs'),
    });
  }
  if (!rows.length) throw new ImportError('В файле нет ни одной строки с номером и рекомендацией');
  // Регион по заголовку листа и ответственным: для предупреждения о неверно выбранном регионе.
  const votes = new Map();
  const vote = t => { const reg = detectRegion(t); if (reg) votes.set(reg, (votes.get(reg) || 0) + 1); };
  for (let r = 1; r < headerRowNo; r++) vote(cellText(sheet.getRow(r).getCell(1)));
  vote(sheet.name);
  rows.forEach(x => vote(x.responsible_org));
  const detectedRegion = [...votes.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  const columns = Object.fromEntries(TEMPLATE_COLUMNS.map(c => [c.title, COL[c.key] > 0]));
  return { rows, warnings, sheetName: sheet.name, fileName, columns, detectedRegion };
}

const same = (a, b) => normalizeText(a ?? '') === normalizeText(b ?? '');
const key = t => normalizeText(t).toLowerCase();

// Пустая ячейка в файле не стирает заполненное в базе (статус, ход исполнения и т. д.).
function changedFields(e, r) {
  return FIELDS.filter(f => normalizeText(r[f]) !== '' && !same(e[f], r[f]));
}

export async function planMioImport(db, parsed, region) {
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
  for (const r of parsed.rows) {
    let e = byNo.get(r.mio_no);
    if (!e || used.has(e.id)) e = (byText.get(key(r.proposal_text)) || []).find(x => !used.has(x.id) && x.mio_no == null);
    if (!e) { inserts.push(r); continue; }
    used.add(e.id);
    const changed = changedFields(e, r);
    const setNo = e.mio_no == null || Number(e.mio_no) !== r.mio_no;
    if (!changed.length && !setNo) { unchanged++; continue; }
    updates.push({ id: e.id, row: r, changed, setNo });
    if (changed.includes('proposal_text')) textChanges.push({ mio_no: r.mio_no, from: e.proposal_text, to: r.proposal_text });
    if (changed.includes('status_normalized')) statusChanges.push({ mio_no: r.mio_no, from: e.status_normalized, to: r.status_normalized });
  }
  return { region, inRegion: existing.length, inFile: parsed.rows.length, inserts, updates, unchanged, statusChanges, textChanges,
    notInFile: existing.length - used.size };
}

export function summarizeMio(plan, parsed) {
  return {
    region: plan.region,
    sheet: parsed.sheetName,
    columns: parsed.columns,
    in_file: plan.inFile,
    in_region: plan.inRegion,
    to_insert: plan.inserts.length,
    to_update: plan.updates.length,
    unchanged: plan.unchanged,
    not_in_file: plan.notInFile,
    status_changes: plan.statusChanges.length,
    status_changes_sample: plan.statusChanges.slice(0, 20),
    text_changes: plan.textChanges.length,
    text_changes_sample: plan.textChanges.slice(0, 10),
    detected_region: parsed.detectedRegion,
    sample: parsed.rows.slice(0, 10).map(r => ({ mio_no: r.mio_no, sphere: r.sphere_normalized, proposal_text: r.proposal_text, due_raw: r.due_raw, status: r.status_normalized })),
    warnings: parsed.warnings.slice(0, 50),
    warnings_total: parsed.warnings.length,
  };
}

export async function applyMioImport(pool, parsed, region, { userEmail }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE recommendations IN SHARE ROW EXCLUSIVE MODE');
    const plan = await planMioImport(client, parsed, region);
    const backups = await backupTables(client);
    const comment = `План МИО ${parsed.fileName || ''}${userEmail ? ` (${userEmail})` : ''}`.trim();

    for (const { id, row, changed } of plan.updates) {
      const prev = await client.query('SELECT status_normalized FROM recommendations WHERE id = $1', [id]);
      const sets = ['mio_no = $1', 'source_row_no = $2', 'source_file_name = $3', 'source_sheet_name = $4', 'updated_at = now()'];
      const vals = [row.mio_no, row.source_row_no, parsed.fileName, parsed.sheetName];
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
      const vals = ['mio', region, row.mio_no, ...FIELDS.map(f => row[f]), dc.due_sort_key, dc.due_parse_failed, row.source_row_no, parsed.fileName, parsed.sheetName];
      const { rows: [{ id }] } = await client.query(
        `INSERT INTO recommendations (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`, vals);
      await syncResponsible(client, id, row.responsible_org);
    }
    await client.query(
      `INSERT INTO mio_imports (created_by, region, file_name, inserted, updated, backups) VALUES ($1, $2, $3, $4, $5, $6)`,
      [userEmail || null, region, parsed.fileName, plan.inserts.length, plan.updates.length, backups]);
    await client.query('COMMIT');
    return { plan, backups };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
