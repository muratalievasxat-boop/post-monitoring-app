import express from 'express';
import { relinkAfterChange, reconcileCurrent } from '../lib/effectsLink.js';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { parseWorkbook, planImport, applyImport, summarize, ImportError } from '../lib/registryImport.js';
import { pool } from '../db/pool.js';
import { readEffectsWorkbook } from '../lib/effects.js';
import { summarizeEffects, applyEffects, listEffectImports, undoEffectImport } from '../lib/effectsImport.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { DOWNLOADERS } from '../lib/permissions.js';


const router = express.Router();
// Выгрузка: руководитель, исполнители и руководство (просмотр); импорт свода
// и эффектов только администратор (requireRole('admin') на каждом маршруте).
router.use(authMiddleware, requireRole(...DOWNLOADERS));

// После изменения записей (загрузка, перенос, дубли, отмена) эффекты привязываются заново.
router.use(relinkAfterChange);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 30 * 1024 * 1024, files: 1 } });


// ---------- IMPORT ----------
// POST /import?dry_run=1  — сравнение файла с реестром, ничего не меняет.
// POST /import            — применение: резервная копия, затем обновление по «П/п».
router.post('/import', requireRole('admin'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не передан' });
  const dryRun = req.query.dry_run === '1' || req.query.dry_run === 'true';
  const fileName = Buffer.from(req.file.originalname || 'file.xlsx', 'latin1').toString('utf8');
  let parsed;
  try {
    parsed = await parseWorkbook(req.file.buffer, fileName);
  } catch (e) {
    if (e instanceof ImportError) return res.status(400).json({ error: e.message });
    console.error('IMPORT PARSE ERROR:', e.message);
    return res.status(400).json({ error: 'Не удалось прочитать файл. Сохраните его в Excel как .xlsx и загрузите снова.' });
  }
  try {
    if (dryRun) {
      const plan = await planImport(pool, parsed);
      return res.json({ dry_run: true, ...summarize(plan, parsed) });
    }
    const { plan, backups } = await applyImport(pool, parsed, { userEmail: req.user?.email });
    console.log(`[import] ${fileName}: +${plan.inserts.length} ~${plan.updates.length} by ${req.user?.email}; backup ${backups.join(', ')}`);
    return res.json({ ok: true, ...summarize(plan, parsed), backups });
  } catch (e) {
    console.error('IMPORT ERROR:', e.message);
    return res.status(500).json({ error: 'Ошибка при импорте, изменения не применены' });
  }
});


// ---------- ЭФФЕКТЫ ----------
// POST /effects?dry_run=1 — итоги файла эффектов, база не меняется.
// POST /effects           — загрузка: копия прежней таблицы в схеме backup, журнал effects_imports.
// GET  /effects/imports   — журнал загрузок.  POST /effects/imports/:id/undo — отмена последней.
router.post('/effects', requireRole('admin'), upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Файл не передан' });
  const dryRun = req.query.dry_run === '1' || req.query.dry_run === 'true';
  const fileName = Buffer.from(req.file.originalname || 'file.xlsx', 'latin1').toString('utf8');
  let rows;
  try {
    rows = await readEffectsWorkbook(req.file.buffer);
  } catch (e) {
    console.error('EFFECTS PARSE ERROR:', e.message);
    const known = /листа|колонок/.test(e.message);
    return res.status(400).json({ error: known ? e.message : 'Не удалось прочитать файл. Сохраните его в Excel как .xlsx и загрузите снова.' });
  }
  if (!rows.length) return res.status(400).json({ error: 'На листе «Расчет по кейсам» нет строк с эффектами' });
  try {
    if (dryRun) return res.json({ dry_run: true, file_name: fileName, ...(await summarizeEffects(pool, rows)) });
    const r = await applyEffects(pool, rows, { fileName, userEmail: req.user?.email });
    console.log(`[effects] ${fileName}: ${rows.length} строк by ${req.user?.email}; backup ${r.backup || 'нет'}`);
    return res.json({ ok: true, file_name: fileName, import_id: r.id, ...(await summarizeEffects(pool, rows)) });
  } catch (e) {
    console.error('EFFECTS IMPORT ERROR:', e.message);
    return res.status(500).json({ error: 'Ошибка при загрузке эффектов, изменения не применены' });
  }
});

// GET /effects/reconcile — сверка загруженных эффектов с реестром (центр и области), база не меняется.
router.get('/effects/reconcile', requireRole('admin'), async (_req, res) => {
  try {
    res.json({ reconcile: await reconcileCurrent(pool) });
  } catch (e) {
    console.error('effects reconcile error:', e.message);
    res.status(500).json({ error: 'Не удалось сверить эффекты с реестром' });
  }
});

router.get('/effects/imports', requireRole('admin'), async (_req, res) => {
  try {
    res.json(await listEffectImports(pool));
  } catch (e) {
    console.error('EFFECTS IMPORTS ERROR:', e.message);
    res.status(500).json({ error: 'Не удалось загрузить журнал' });
  }
});

router.post('/effects/imports/:id/undo', requireRole('admin'), async (req, res) => {
  try {
    res.json({ ok: true, ...(await undoEffectImport(pool, Number(req.params.id), { userEmail: req.user?.email })) });
  } catch (e) {
    if (e.status) return res.status(e.status).json({ error: e.message });
    console.error('EFFECTS UNDO ERROR:', e.message);
    res.status(500).json({ error: 'Ошибка при отмене, изменения не применены' });
  }
});


// ---------- EXPORT ----------
router.get('/export', async (req, res) => {
  try {
    const {
      cycle = '',
      status = '',
      sphere = '',
      responsible = '',
      q = '',
      section = '',
      region = '',
    } = req.query;
    const isMio = section === 'mio';


    const values = [];
    const where = [];


    if (q) {
      values.push(`%${q}%`);
      const i = values.length;
      where.push(`(
        coalesce(proposal_text,'') ilike $${i}
        or coalesce(responsible_org,'') ilike $${i}
        or coalesce(sphere_normalized,'') ilike $${i}
      )`);
    }

    if (cycle) {
      values.push(cycle.trim());
      where.push(`btrim(coalesce(cycle,'')) = $${values.length}`);
    }

    if (status) {
      values.push(status.trim().toLowerCase());
      where.push(`lower(btrim(coalesce(status_normalized,''))) = $${values.length}`);
    }

    if (sphere) {
      values.push(sphere.trim());
      where.push(`btrim(coalesce(sphere_normalized,'')) = $${values.length}`);
    }

    if (responsible) {
      values.push(`%${responsible.trim()}%`);
      const i = values.length;
      where.push(`(coalesce(responsible_org,'') ilike $${i}
        or exists (select 1 from recommendation_responsible rr
                   where rr.record_id = recommendations.id and rr.org_name ilike $${i}))`);
    }

    if (isMio && region) {
      values.push(String(region).trim());
      where.push(`region = $${values.length}`);
    }

    const whereSql = where.length ? `where ${where.join(' and ')}` : '';

    // Таблица recommendations (sql/009); прежняя registry_records в базе отсутствует.
    const sql = `
      select
        coalesce(seq_no, id)             as "№",
        record_type_normalized           as "Тип записи",
        cycle                            as "Цикл",
        sphere_normalized                as "Сфера",
        proposal_text                    as "Предложение",
        responsible_org                  as "Ответственный",
        interested_orgs                  as "Заинтересованные органы",
        completion_form                  as "Форма завершения",
        due_raw                          as "Срок исполнения",
        status_raw                       as "Статус ГО (исходный)",
        status_normalized                as "Статус ГО",
        position_2024_2025               as "Позиция ГО 2024-2025",
        position_2026                    as "Позиция ГО 2026",
        adgs_position                    as "Позиция АДГС",
        case_note                        as "Кейс"${isMio ? `,
        region                           as "Регион"` : ''}
      from ${isMio ? 'mio_recommendations' : 'registry_recommendations'} recommendations
      ${whereSql}
      order by coalesce(seq_no, id) asc, id asc
    `;

    const { rows } = await pool.query(sql, values);


    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(isMio ? 'МИО' : 'реестр');


    if (rows.length === 0) {
      sheet.addRow(['Нет данных по заданным фильтрам']);
    } else {
      const headers = Object.keys(rows[0]);
      sheet.addRow(headers);
      rows.forEach(r => {
        sheet.addRow(headers.map(h => r[h]));
      });
      sheet.columns.forEach(col => {
        let maxLength = 10;
        col.eachCell({ includeEmpty: true }, cell => {
          const v = cell.value ? String(cell.value) : '';
          maxLength = Math.max(maxLength, v.length);
        });
        col.width = Math.min(maxLength + 2, 80);
      });
    }


    const fileName = `${isMio ? 'mio' : 'registry'}_export_${new Date()
      .toISOString()
      .slice(0, 10)}.xlsx`;


    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${encodeURIComponent(fileName)}"`,
    );


    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('EXPORT ERROR:', err);
    res
      .status(500)
      .json({ error: 'Ошибка при экспорте' });
  }
});


export default router;