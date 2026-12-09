// Поиск и объединение дублей в разделе МИО.
//
// Дубль возникает, когда запись перенесли из реестра (номера в плане нет),
// а текст в файле плана немного отличается: загрузка тогда добавляет новую запись.
// Пара: старая запись без номера (из реестра, с историей) и новая запись из файла
// (номер есть, seq_no нет) с похожим текстом в том же регионе.
// Объединение: старая запись получает номер и поля из файла, новая уходит в архив
// (section = 'archived'). Записи не удаляются; перед изменением делается резервная копия.
import { backupTables, syncResponsible, dueCols, normalizeText } from './registryImport.js';
import { FIELDS, pairSimilar } from './mioImport.js';
import { REGIONS } from './mioSchema.js';

const COLS = `id, region, mio_no, seq_no, source_row_no, source_file_name, source_sheet_name, ${FIELDS.join(', ')}`;

export async function planDedupe(db, region = '') {
  const regions = region ? [region] : REGIONS;
  const out = [];
  for (const reg of regions) {
    const { rows } = await db.query(`SELECT ${COLS} FROM recommendations WHERE section = 'mio' AND region = $1 ORDER BY id`, [reg]);
    const old = rows.filter(r => r.mio_no == null);
    const fresh = rows.filter(r => r.mio_no != null && r.seq_no == null);
    if (!old.length || !fresh.length) continue;
    for (const p of pairSimilar(old, fresh, r => r.proposal_text, r => r.proposal_text)) {
      out.push({ region: reg, keep: p.left, archive: p.right, score: p.score });
    }
  }
  return out;
}

export function summarizeDedupe(pairs) {
  const byRegion = {};
  for (const p of pairs) byRegion[p.region] = (byRegion[p.region] || 0) + 1;
  return {
    pairs: pairs.length,
    by_region: Object.entries(byRegion).map(([region, count]) => ({ region, count })),
    items: pairs.map(p => ({
      region: p.region, score: p.score,
      keep: { id: p.keep.id, seq_no: p.keep.seq_no, status: p.keep.status_normalized, text: p.keep.proposal_text },
      archive: { id: p.archive.id, mio_no: p.archive.mio_no, status: p.archive.status_normalized, text: p.archive.proposal_text },
    })),
  };
}

const differs = (a, b) => normalizeText(a ?? '') !== '' && normalizeText(a ?? '') !== normalizeText(b ?? '');

export async function applyDedupe(pool, region, { userEmail }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE recommendations IN SHARE ROW EXCLUSIVE MODE');
    const pairs = await planDedupe(client, region);
    if (!pairs.length) { await client.query('ROLLBACK'); return { pairs, backups: [], mergeId: null }; }
    const backups = await backupTables(client);
    const historyIds = [];
    const comment = `Объединение дублей МИО${userEmail ? ` (${userEmail})` : ''}`;
    for (const { keep, archive } of pairs) {
      const changed = FIELDS.filter(f => differs(archive[f], keep[f]));
      const sets = ['mio_no = $1', 'source_row_no = $2', 'source_file_name = $3', 'source_sheet_name = $4', 'updated_at = now()'];
      const vals = [archive.mio_no, archive.source_row_no, archive.source_file_name, archive.source_sheet_name];
      for (const f of changed) { vals.push(archive[f]); sets.push(`${f} = $${vals.length}`); }
      if (changed.includes('due_raw')) {
        const dc = dueCols(archive.due_raw);
        vals.push(dc.due_sort_key, dc.due_parse_failed);
        sets.push(`due_sort_key = $${vals.length - 1}`, `due_parse_failed = $${vals.length}`);
      }
      if (changed.includes('status_normalized')) sets.push('status_updated_at = now()');
      await client.query(`UPDATE recommendations SET section = 'archived', updated_at = now() WHERE id = $1`, [archive.id]);
      vals.push(keep.id);
      await client.query(`UPDATE recommendations SET ${sets.join(', ')} WHERE id = $${vals.length}`, vals);
      if (changed.includes('status_normalized')) {
        const h = await client.query(
          'INSERT INTO status_history (record_id, old_status, new_status, comment) VALUES ($1, $2, $3, $4) RETURNING id',
          [keep.id, keep.status_normalized, archive.status_normalized, comment]);
        historyIds.push(h.rows[0].id);
      }
      if (changed.includes('responsible_org')) await syncResponsible(client, keep.id, archive.responsible_org);
    }
    const log = pairs.map(p => ({ keep: p.keep.id, archive: p.archive.id, score: p.score }));
    const { rows: [m] } = await client.query(
      'INSERT INTO mio_merges (created_by, region, pairs, history_ids, backups) VALUES ($1, $2, $3, $4, $5) RETURNING id',
      [userEmail || null, region || null, JSON.stringify(log), historyIds, backups]);
    await client.query('COMMIT');
    return { pairs, backups, mergeId: m.id };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Отмена: сохраненные записи возвращаются к состоянию из резервной копии,
// архивные снова попадают в раздел МИО, записи истории от объединения убираются.
export async function undoMerge(pool, id, { userEmail }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [m] } = await client.query('SELECT * FROM mio_merges WHERE id = $1 FOR UPDATE', [id]);
    if (!m) throw Object.assign(new Error('Объединение не найдено'), { status: 404 });
    if (m.undone_at) throw Object.assign(new Error('Объединение уже отменено'), { status: 400 });
    const backup = (m.backups || []).find(b => /^backup\.recommendations_\d+$/.test(b));
    if (!backup) throw Object.assign(new Error('Нет резервной копии для отмены'), { status: 400 });
    const keepIds = m.pairs.map(p => p.keep);
    const archIds = m.pairs.map(p => p.archive);
    const cols = ['mio_no', 'source_row_no', 'source_file_name', 'source_sheet_name', 'due_sort_key', 'due_parse_failed', 'status_updated_at', ...FIELDS];
    await client.query(`UPDATE recommendations SET section = 'mio', updated_at = now() WHERE id = any($1::int[]) AND section = 'archived'`, [archIds]);
    await client.query(`UPDATE recommendations r SET ${cols.map(c => `${c} = b.${c}`).join(', ')}, updated_at = now()
      FROM ${backup} b WHERE b.id = r.id AND r.id = any($1::int[])`, [keepIds]);
    if (m.history_ids?.length) await client.query('DELETE FROM status_history WHERE id = any($1::int[])', [m.history_ids]);
    const { rows: kept } = await client.query('SELECT id, responsible_org FROM recommendations WHERE id = any($1::int[])', [keepIds]);
    for (const k of kept) await syncResponsible(client, k.id, k.responsible_org);
    await client.query('UPDATE mio_merges SET undone_at = now(), undone_by = $2 WHERE id = $1', [id, userEmail || null]);
    await client.query('COMMIT');
    return { returned: archIds.length };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
