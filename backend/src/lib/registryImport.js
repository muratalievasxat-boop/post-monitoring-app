// Загрузка свода пост-мониторинга (xlsx, лист «Перечень») в таблицу recommendations.
//
// Режим: обновление по номеру «П/п» (seq_no). Записи с тем же номером
// обновляются, новые добавляются, записи, которых нет в файле, не удаляются.
// История статусов сохраняется: смена статуса пишется в status_history.
// Перед применением создается резервная копия таблиц в схеме backup.
import ExcelJS from 'exceljs';
import { parseResponsible } from './parseResponsible.js';
import { parseDeadline } from './parseDeadline.js';

export function normalizeText(value) {
  return String(value ?? '')
    .replace(/ /g, ' ')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Переносы строк сохраняются, чтобы parseResponsible мог разделить органы.
function normalizeOrg(value) {
  return String(value ?? '')
    .replace(/ /g, ' ')
    .replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    .split('\n')
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

// Те же правила, что в tools/clean-import.js, которым загружен текущий реестр.
export function normalizeStatus(value) {
  const raw = normalizeText(value);
  const v = raw.toLowerCase();
  if (!raw) return { raw, normalized: '', group: 'unknown' };
  if (v.includes('исполн')) return { raw, normalized: 'Исполнено', group: 'done' };
  if (v.includes('в работе') || v.includes('рассмотр')) return { raw, normalized: 'В работе', group: 'active' };
  if (v.includes('не поддерж') && v.includes('исключ')) return { raw, normalized: 'Не поддерживается - исключить', group: 'excluded' };
  if (v.includes('не поддерж')) return { raw, normalized: 'Не поддерживается', group: 'active' };
  if (v.includes('исключ')) return { raw, normalized: 'Исключить', group: 'excluded' };
  return { raw, normalized: raw, group: 'unknown' };
}

export function normalizeSphere(value) {
  const raw = normalizeText(value);
  const v = raw.toLowerCase();
  if (!raw) return { raw, normalized: '' };
  if (v === 'госзакупки') return { raw, normalized: 'Госзакупки' };
  if (['цифровизация', 'цифровое развитие', 'цифровые развития'].includes(v)) return { raw, normalized: 'Цифровизация' };
  if (v === 'госуслуги') return { raw, normalized: 'Госуслуги' };
  if (v === 'госслужба') return { raw, normalized: 'Госслужба' };
  return { raw, normalized: raw.charAt(0).toUpperCase() + raw.slice(1) };
}

function cellText(cell) {
  const v = cell?.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if ('result' in v) return v.result == null ? '' : String(v.result);
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if ('text' in v) return String(v.text);
    return '';
  }
  return String(v);
}

// Поля, которые берутся из файла и сравниваются с базой.
const FIELDS = [
  'record_type_raw', 'record_type_normalized', 'cycle', 'sphere_raw', 'sphere_normalized',
  'proposal_text', 'responsible_org', 'interested_orgs', 'completion_form', 'due_raw',
  'status_raw', 'status_normalized', 'status_group',
  'position_2024_2025', 'position_2026', 'adgs_position', 'case_note',
];

const REQUIRED = ['seqNo', 'proposal', 'status'];

export async function parseWorkbook(buffer, fileName) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch (e) {
    console.error("xlsx load error:", e.message);
    throw new ImportError("Файл поврежден или не является файлом Excel. Откройте его в Excel, сохраните как «Книга Excel (.xlsx)» и загрузите снова.");
  }
  const sheet = wb.worksheets.find(s => s.name.trim().toLowerCase() === 'перечень') || wb.worksheets[0];
  if (!sheet) throw new ImportError('В файле нет листов');

  // Строка заголовков: первая из первых 10, где есть «П/п».
  let headerRowNo = 0;
  for (let r = 1; r <= Math.min(10, sheet.rowCount); r++) {
    const vals = [];
    sheet.getRow(r).eachCell({ includeEmpty: false }, c => vals.push(normalizeText(cellText(c)).toLowerCase()));
    if (vals.includes('п/п')) { headerRowNo = r; break; }
  }
  if (!headerRowNo) throw new ImportError('Не найдена строка заголовков (ячейка «П/п») на листе «Перечень»');

  const headers = {};
  sheet.getRow(headerRowNo).eachCell({ includeEmpty: false }, (c, col) => {
    headers[col] = normalizeText(cellText(c)).toLowerCase();
  });
  const find = pred => {
    const e = Object.entries(headers).find(([, h]) => pred(h));
    return e ? Number(e[0]) : -1;
  };
  const COL = {
    seqNo: find(h => h === 'п/п'),
    recordType: find(h => h.startsWith('анализ / мониторинг')),
    cycle: find(h => h === 'цикл'),
    sphere: find(h => h === 'сфера'),
    proposal: find(h => h.startsWith('предложени')),
    responsible: find(h => h.startsWith('ответственный исполнитель')),
    interested: find(h => h.startsWith('заинтересованные')),
    completionForm: find(h => h.startsWith('форма завершения')),
    due: find(h => h.startsWith('срок исполнения')),
    status: find(h => h.startsWith('статус го')),
    position2024: find(h => h.startsWith('позиция го') && h.includes('2024')),
    position2026: find(h => h.startsWith('позиция го') && h.includes('2026')),
    adgs: find(h => h.startsWith('позиция адгс')),
    caseNote: find(h => h === 'кейс'),
  };
  const missing = REQUIRED.filter(k => COL[k] < 0);
  if (missing.length) {
    throw new ImportError(`Нет обязательных колонок: ${missing.map(k => ({ seqNo: 'П/п', proposal: 'Предложения', status: 'Статус ГО' })[k]).join(', ')}`);
  }

  const rows = [];
  const warnings = [];
  const seen = new Map();
  const get = (row, k, fn = normalizeText) => (COL[k] > 0 ? fn(cellText(row.getCell(COL[k]))) : '');

  for (let r = headerRowNo + 1; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    const seqRaw = get(row, 'seqNo');
    const proposal = get(row, 'proposal');
    if (!seqRaw && !proposal) continue;
    const seq = parseInt(seqRaw.replace(',', '.'), 10);
    if (!Number.isFinite(seq)) { warnings.push(`Строка ${r}: нет номера «П/п», пропущена`); continue; }
    if (!proposal) { warnings.push(`Строка ${r} (№ ${seq}): пустое предложение, пропущена`); continue; }
    if (seen.has(seq)) { warnings.push(`Строка ${r}: номер ${seq} повторяется (уже в строке ${seen.get(seq)}), пропущена`); continue; }
    seen.set(seq, r);
    const status = normalizeStatus(get(row, 'status'));
    const sphere = normalizeSphere(get(row, 'sphere'));
    const recordType = get(row, 'recordType');
    rows.push({
      seq_no: seq,
      source_row_no: r,
      record_type_raw: recordType,
      record_type_normalized: recordType,
      cycle: get(row, 'cycle'),
      sphere_raw: sphere.raw,
      sphere_normalized: sphere.normalized,
      proposal_text: proposal,
      responsible_org: get(row, 'responsible', normalizeOrg),
      interested_orgs: get(row, 'interested'),
      completion_form: get(row, 'completionForm'),
      due_raw: get(row, 'due'),
      status_raw: status.raw,
      status_normalized: status.normalized,
      status_group: status.group,
      position_2024_2025: get(row, 'position2024'),
      position_2026: get(row, 'position2026'),
      adgs_position: get(row, 'adgs'),
      case_note: get(row, 'caseNote'),
      quality_flag: !status.raw ? 'no_status' : (sphere.normalized ? 'ok' : 'no_sphere'),
    });
  }
  if (rows.length === 0) throw new ImportError('В файле не найдено ни одной записи с номером и предложением');
  return { rows, warnings, sheetName: sheet.name, fileName, columns: COL };
}

export class ImportError extends Error {}

const same = (a, b) => normalizeText(a ?? '') === normalizeText(b ?? '');

// Сравнение файла с базой. Ничего не меняет.
export async function planImport(db, parsed) {
  const { rows: existing } = await db.query(`SELECT id, seq_no, ${FIELDS.join(', ')} FROM recommendations`);
  const bySeq = new Map();
  let noSeq = 0;
  for (const e of existing) {
    if (e.seq_no == null) { noSeq++; continue; }
    bySeq.set(Number(e.seq_no), e);
  }
  const inserts = [], updates = [], statusChanges = [];
  let unchanged = 0;
  for (const r of parsed.rows) {
    const e = bySeq.get(r.seq_no);
    if (!e) { inserts.push(r); continue; }
    const changed = FIELDS.filter(f => !same(e[f], r[f]));
    if (!changed.length) { unchanged++; continue; }
    updates.push({ id: e.id, row: r, changed });
    if (!same(e.status_normalized, r.status_normalized)) {
      statusChanges.push({ seq_no: r.seq_no, from: e.status_normalized, to: r.status_normalized });
    }
  }
  const fileSeqs = new Set(parsed.rows.map(r => r.seq_no));
  const missingInFile = existing.filter(e => e.seq_no != null && !fileSeqs.has(Number(e.seq_no))).map(e => Number(e.seq_no));
  return {
    inDb: existing.length, inFile: parsed.rows.length,
    inserts, updates, unchanged, statusChanges, missingInFile, dbWithoutSeq: noSeq,
  };
}

export function summarize(plan, parsed) {
  return {
    sheet: parsed.sheetName,
    in_file: plan.inFile,
    in_db: plan.inDb,
    to_insert: plan.inserts.length,
    to_update: plan.updates.length,
    unchanged: plan.unchanged,
    status_changes: plan.statusChanges.length,
    status_changes_sample: plan.statusChanges.slice(0, 20),
    missing_in_file: plan.missingInFile.length,
    missing_in_file_sample: plan.missingInFile.slice(0, 50),
    warnings: parsed.warnings.slice(0, 50),
    warnings_total: parsed.warnings.length,
  };
}

export async function syncResponsible(client, id, responsible) {
  await client.query('DELETE FROM recommendation_responsible WHERE record_id = $1', [id]);
  const { primary, co } = parseResponsible(responsible);
  if (!primary) return;
  await client.query(
    `INSERT INTO recommendation_responsible (record_id, org_name, role) VALUES ($1, $2, 'primary') ON CONFLICT DO NOTHING`,
    [id, primary]
  );
  for (const org of co) {
    await client.query(
      `INSERT INTO recommendation_responsible (record_id, org_name, role) VALUES ($1, $2, 'co') ON CONFLICT DO NOTHING`,
      [id, org]
    );
  }
}

export function dueCols(dueRaw) {
  const d = parseDeadline(dueRaw);
  return { due_sort_key: d, due_parse_failed: !!dueRaw && !d };
}

// Резервная копия перед изменением: схема backup, таблицы с отметкой времени.
export async function backupTables(client) {
  // Миллисекунды: две загрузки в одну секунду не должны столкнуться именами копий.
  const ts = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 17);
  await client.query('CREATE SCHEMA IF NOT EXISTS backup');
  const names = [];
  for (const t of ['recommendations', 'recommendation_responsible', 'status_history']) {
    const name = `backup.${t}_${ts}`;
    await client.query(`CREATE TABLE ${name} AS TABLE public.${t}`);
    names.push(name);
  }
  return names;
}

export async function applyImport(pool, parsed, { userEmail }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE recommendations IN SHARE ROW EXCLUSIVE MODE');
    const plan = await planImport(client, parsed);
    const backups = await backupTables(client);
    const comment = `Импорт ${parsed.fileName || 'файла'}${userEmail ? ` (${userEmail})` : ''}`;

    for (const { id, row } of plan.updates) {
      const prev = await client.query('SELECT status_normalized FROM recommendations WHERE id = $1', [id]);
      const dc = dueCols(row.due_raw);
      const sets = FIELDS.map((f, i) => `${f} = $${i + 1}`);
      const vals = FIELDS.map(f => row[f]);
      vals.push(dc.due_sort_key, dc.due_parse_failed, row.source_row_no, parsed.fileName, parsed.sheetName, row.quality_flag, id);
      const n = FIELDS.length;
      await client.query(
        `UPDATE recommendations SET ${sets.join(', ')},
           due_sort_key = $${n + 1}, due_parse_failed = $${n + 2}, source_row_no = $${n + 3},
           source_file_name = $${n + 4}, source_sheet_name = $${n + 5}, quality_flag = $${n + 6},
           updated_at = now(),
           status_updated_at = CASE WHEN status_normalized IS DISTINCT FROM $${FIELDS.indexOf('status_normalized') + 1}
                                    THEN now() ELSE status_updated_at END
         WHERE id = $${n + 7}`,
        vals
      );
      const old = prev.rows[0]?.status_normalized;
      if (!same(old, row.status_normalized)) {
        await client.query(
          'INSERT INTO status_history (record_id, old_status, new_status, comment) VALUES ($1, $2, $3, $4)',
          [id, old, row.status_normalized, comment]
        );
      }
      await syncResponsible(client, id, row.responsible_org);
    }

    for (const row of plan.inserts) {
      const dc = dueCols(row.due_raw);
      const cols = ['seq_no', ...FIELDS, 'due_sort_key', 'due_parse_failed', 'source_row_no', 'source_file_name', 'source_sheet_name', 'quality_flag'];
      const vals = [row.seq_no, ...FIELDS.map(f => row[f]), dc.due_sort_key, dc.due_parse_failed, row.source_row_no, parsed.fileName, parsed.sheetName, row.quality_flag];
      const { rows: [{ id }] } = await client.query(
        `INSERT INTO recommendations (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
        vals
      );
      await syncResponsible(client, id, row.responsible_org);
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
