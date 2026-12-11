import express from 'express';
import { relinkAfterChange } from '../lib/effectsLink.js';
import { pool } from '../db/pool.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { FULL_READERS } from '../lib/permissions.js';
import multer from 'multer';
import { backupTables, ImportError } from '../lib/registryImport.js';
import { buildTemplate, parseMioWorkbook, planMioImport, applyMioImport, summarizeMio } from '../lib/mioImport.js';
import { REGIONS, detectRegion } from '../lib/mioSchema.js';
import { planDedupe, summarizeDedupe, applyDedupe, undoMerge } from '../lib/mioDedupe.js';

// Раздел «Дебюрократизация МИО»: сводка по регионам и перенос рекомендаций из реестра.
// Список рекомендаций, карточка, смена статуса и выгрузка идут через общие
// маршруты реестра с параметром section=mio.

const router = express.Router();
router.use(authMiddleware);

// После изменения записей (загрузка, перенос, дубли, отмена) эффекты привязываются заново.
router.use(relinkAfterChange);
const nonTd = requireRole(...FULL_READERS);
const admin = requireRole('admin');

const DONE = `status_normalized = 'Исполнено'`;
const WORK = `status_normalized ilike 'в работе%'`;
const CLOSED = `(${DONE} or status_normalized in ('Для снятия с контроля', 'Снято с контроля') or status_normalized ilike 'не поддерживается%')`;
const OVERDUE = `(not ${CLOSED} and due_sort_key < current_date and due_parse_failed is not true)`;

// Сводка для карты, рейтинга и сравнения по сферам.
router.get('/summary', nonTd, async (_req, res) => {
  try {
    const byRegion = await pool.query(`
      select region,
        count(*)::int as total,
        count(*) filter (where ${DONE})::int as done,
        count(*) filter (where ${WORK} or status_normalized in ('Исполнено частично', 'Не исполнено'))::int as in_work,
        count(*) filter (where status_normalized = 'Исполнено частично')::int as partial,
        count(*) filter (where status_normalized ilike 'не поддерживается%' or status_normalized in ('Снято с контроля', 'Для снятия с контроля'))::int as excluded,
        count(*) filter (where ${OVERDUE})::int as overdue,
        count(*) filter (where ${OVERDUE} and (${WORK} or status_normalized in ('Исполнено частично', 'Не исполнено')))::int as overdue_in_work,
        count(*) filter (where coalesce(btrim(status_normalized), '') in ('', 'Не указано'))::int as no_status,
        max(updated_at) as updated_at
      from mio_recommendations
      group by region
    `);
    const bySphere = await pool.query(`
      select region, coalesce(nullif(btrim(sphere_normalized), ''), 'Без сферы') as sphere,
        count(*)::int as total, count(*) filter (where ${DONE})::int as done
      from mio_recommendations
      group by 1, 2
    `);
    res.json({ regions: REGIONS, byRegion: byRegion.rows, bySphere: bySphere.rows });
  } catch (e) {
    console.error('mio summary error:', e.message);
    res.status(500).json({ error: 'Не удалось загрузить сводку' });
  }
});

// Кандидаты на перенос: записи реестра, где ответственный похож на МИО.
router.get('/transfer/candidates', admin, async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      select btrim(responsible_org) as responsible_org, count(*)::int as count,
        array_agg(distinct btrim(cycle)) as cycles
      from registry_recommendations
      where responsible_org ~* '(акимат|аппарат акима|(^|[^а-яё])мио([^а-яё]|$))'
      group by 1
      order by 2 desc
    `);
    res.json(rows.map(r => ({ ...r, region: detectRegion(r.responsible_org) })));
  } catch (e) {
    console.error('mio candidates error:', e.message);
    res.status(500).json({ error: 'Не удалось найти записи' });
  }
});

// Перенос записей одного ответственного в раздел МИО.
// dry_run=1: только список записей. Иначе резервная копия и перенос одной транзакцией.
router.post('/transfer', admin, async (req, res) => {
  const org = String(req.body?.responsible_org || '').trim();
  const region = String(req.body?.region || '').trim();
  const dryRun = req.query.dry_run === '1' || req.body?.dry_run === true;
  if (!org) return res.status(400).json({ error: 'Не указан ответственный орган' });
  if (!REGIONS.includes(region)) return res.status(400).json({ error: 'Выберите регион из списка' });

  const select = `
    select id, seq_no, btrim(cycle) as cycle, btrim(sphere_normalized) as sphere,
      proposal_text, btrim(due_raw) as due_raw, btrim(status_normalized) as status
    from registry_recommendations
    where btrim(responsible_org) = $1
    order by coalesce(seq_no, id)`;

  if (dryRun) {
    try {
      const { rows } = await pool.query(select, [org]);
      return res.json({ dry_run: true, responsible_org: org, region, count: rows.length, items: rows });
    } catch (e) {
      console.error('mio transfer preview error:', e.message);
      return res.status(500).json({ error: 'Не удалось подготовить перенос' });
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('LOCK TABLE recommendations IN SHARE ROW EXCLUSIVE MODE');
    const { rows } = await client.query(select, [org]);
    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Записей для переноса нет' });
    }
    const ids = rows.map(r => r.id);
    const backups = await backupTables(client);
    await client.query(`update recommendations set section = 'mio', region = $2 where id = any($1::int[])`, [ids, region]);
    const { rows: [t] } = await client.query(
      `insert into mio_transfers (created_by, responsible_org, region, record_ids, backups)
       values ($1, $2, $3, $4, $5) returning id, created_at`,
      [req.user?.email || null, org, region, ids, backups]
    );
    await client.query('COMMIT');
    console.log(`[mio] transfer #${t.id}: ${ids.length} records of "${org}" -> ${region} by ${req.user?.email}; backup ${backups.join(', ')}`);
    res.json({ ok: true, transfer_id: t.id, count: ids.length, backups });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('mio transfer error:', e.message);
    res.status(500).json({ error: 'Перенос не выполнен, изменения не применены' });
  } finally {
    client.release();
  }
});

router.get('/transfers', admin, async (_req, res) => {
  try {
    const { rows } = await pool.query(`
      select id, created_at, created_by, responsible_org, region,
        cardinality(record_ids) as count, undone_at, undone_by
      from mio_transfers order by id desc limit 50`);
    res.json(rows);
  } catch (e) {
    console.error('mio transfers error:', e.message);
    res.status(500).json({ error: 'Не удалось загрузить журнал переносов' });
  }
});

// Отмена переноса: записи возвращаются в реестр. Статусы и история не меняются.
router.post('/transfers/:id/undo', admin, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ error: 'Неверный номер переноса' });
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [t] } = await client.query('select * from mio_transfers where id = $1 for update', [id]);
    if (!t) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Перенос не найден' }); }
    if (t.undone_at) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Перенос уже отменен' }); }
    const r = await client.query(
      `update recommendations set section = 'registry', region = null where id = any($1::int[]) and section = 'mio'`,
      [t.record_ids]
    );
    await client.query('update mio_transfers set undone_at = now(), undone_by = $2 where id = $1', [id, req.user?.email || null]);
    await client.query('COMMIT');
    res.json({ ok: true, returned: r.rowCount });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('mio undo error:', e.message);
    res.status(500).json({ error: 'Отмена не выполнена' });
  } finally {
    client.release();
  }
});

// ---------- загрузка плана региона из Excel ----------
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 1 } });

router.get('/template', nonTd, async (_req, res) => {
  try {
    const buf = await buildTemplate();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="mio_plan_template.xlsx"; filename*=UTF-8''${encodeURIComponent('Шаблон плана МИО.xlsx')}`);
    res.end(Buffer.from(buf));
  } catch (e) {
    console.error('mio template error:', e.message);
    res.status(500).json({ error: 'Не удалось сформировать шаблон' });
  }
});

// POST /import?dry_run=1 — сравнение файла с рекомендациями региона, ничего не меняет.
// POST /import            — резервная копия, затем обновление и добавление.
router.post('/import', admin, upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не передан' });
  // Пустой регион: определить по файлу (лист на регион или колонка «Регион МИО»).
  const region = String(req.body?.region || '').trim();
  if (region && !REGIONS.includes(region)) return res.status(400).json({ error: 'Выберите регион из списка' });
  const dryRun = req.query.dry_run === '1' || req.query.dry_run === 'true';
  const fileName = Buffer.from(req.file.originalname || 'file.xlsx', 'latin1').toString('utf8');
  let parsed;
  try {
    parsed = await parseMioWorkbook(req.file.buffer, fileName, region);
  } catch (e) {
    if (e instanceof ImportError) return res.status(400).json({ error: e.message });
    console.error('MIO IMPORT PARSE ERROR:', e.message);
    return res.status(400).json({ error: 'Не удалось прочитать файл. Сохраните его в Excel как .xlsx и загрузите снова.' });
  }
  try {
    if (dryRun) {
      const plan = await planMioImport(pool, parsed);
      return res.json({ dry_run: true, ...summarizeMio(plan, parsed) });
    }
    const { plan, backups } = await applyMioImport(pool, parsed, { userEmail: req.user?.email });
    console.log(`[mio import] ${parsed.regions.join(', ')} ${fileName}: +${plan.inserts.length} ~${plan.updates.length} by ${req.user?.email}; backup ${backups.join(', ')}`);
    return res.json({ ok: true, ...summarizeMio(plan, parsed), backups });
  } catch (e) {
    if (e instanceof ImportError) return res.status(400).json({ error: e.message });
    console.error('MIO IMPORT ERROR:', e.message);
    return res.status(500).json({ error: 'Ошибка при загрузке, изменения не применены' });
  }
});

router.get('/imports', admin, async (_req, res) => {
  try {
    const { rows } = await pool.query('select id, created_at, created_by, region, file_name, inserted, updated from mio_imports order by id desc limit 50');
    res.json(rows);
  } catch (e) {
    console.error('mio imports error:', e.message);
    res.status(500).json({ error: 'Не удалось загрузить журнал' });
  }
});

// ---------- дубли: запись из реестра и та же рекомендация из файла ----------
// POST /dedupe?dry_run=1 — найти пары, ничего не меняет. POST /dedupe — объединить.
router.post('/dedupe', admin, async (req, res) => {
  const region = String(req.body?.region || req.query.region || '').trim();
  if (region && !REGIONS.includes(region)) return res.status(400).json({ error: 'Неизвестный регион' });
  const dryRun = req.query.dry_run === '1' || req.query.dry_run === 'true';
  try {
    if (dryRun) return res.json({ dry_run: true, ...summarizeDedupe(await planDedupe(pool, region)) });
    const { pairs, backups, mergeId } = await applyDedupe(pool, region, { userEmail: req.user?.email });
    console.log(`[mio dedupe] #${mergeId} ${region || 'все регионы'}: ${pairs.length} pairs by ${req.user?.email}; backup ${backups.join(', ')}`);
    return res.json({ ok: true, merge_id: mergeId, ...summarizeDedupe(pairs), backups });
  } catch (e) {
    console.error('mio dedupe error:', e.message);
    return res.status(500).json({ error: 'Объединение не выполнено, изменений нет' });
  }
});

router.get('/merges', admin, async (_req, res) => {
  try {
    const { rows } = await pool.query(`select id, created_at, created_by, region, jsonb_array_length(pairs)::int as count, undone_at
      from mio_merges order by id desc limit 50`);
    res.json(rows);
  } catch (e) {
    console.error('mio merges error:', e.message);
    res.status(500).json({ error: 'Не удалось загрузить журнал' });
  }
});

router.post('/merges/:id/undo', admin, async (req, res) => {
  try {
    res.json({ ok: true, ...(await undoMerge(pool, Number(req.params.id), { userEmail: req.user?.email })) });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('mio merge undo error:', e.message);
    res.status(500).json({ error: 'Отмена не выполнена' });
  }
});

export default router;
