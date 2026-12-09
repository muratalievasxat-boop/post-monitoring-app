import express from 'express';
import multer from 'multer';
import ExcelJS from 'exceljs';
import { parseWorkbook, planImport, applyImport, summarize, ImportError } from '../lib/registryImport.js';
import { pool } from '../db/pool.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';


const router = express.Router();
router.use(authMiddleware, requireRole('admin', 'analyst'));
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