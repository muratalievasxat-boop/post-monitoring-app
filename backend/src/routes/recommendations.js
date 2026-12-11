import express from 'express';
import multer from 'multer';
import {
  getRecommendationById,
  getRecommendationEffects,
  getRecommendationFilters,
  getStatusHistory,
  listRecommendations,
  updateRecommendationStatus,
  getRecordMeta,
  addRecommendationComment,
  decideClosure,
  listClosureRequests,
} from '../db/queries/recommendations.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { pool } from '../db/pool.js';
import { audit } from '../lib/audit.js';
import {
  READERS, EDITORS, MANAGERS, normalizeStatus, canWrite, statusChangeMode,
} from '../lib/permissions.js';

const router = express.Router();
router.use(authMiddleware);

const readers  = requireRole(...READERS);
const editors  = requireRole(...EDITORS);
const managers = requireRole(...MANAGERS);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

const NO_SCOPE = 'Запись вне закрепленных за вами регионов и циклов';

// Роль «Мониторинг исполнения» видит только основной реестр: раздел МИО ей закрыт
// и в списках (section=mio), и при запросе отдельной записи по id.
const isRegistryOnly = (req) => req.user?.role === 'monitor';
function denyMioSection(req, res, next) {
  if (isRegistryOnly(req) && req.query.section === 'mio') return res.status(403).json({ error: 'Нет доступа' });
  next();
}
async function denyMioRecord(req, res, next) {
  if (!isRegistryOnly(req)) return next();
  try {
    const { rowCount } = await pool.query('select 1 from registry_recommendations where id = $1', [req.params.id]);
    if (!rowCount) return res.status(404).json({ error: 'Not found' });
    next();
  } catch (e) {
    console.error('record access check error:', e.message);
    res.status(500).json({ error: 'Failed to load recommendation' });
  }
}

// Проверка статуса из запроса: только значения из списка (lib/permissions.js).
function readStatus(body) {
  const raw = body?.status ?? body?.status_normalized;
  if (raw == null || String(raw).trim() === '') return { status: null };
  const status = normalizeStatus(raw);
  return status ? { status } : { error: 'Недопустимый статус' };
}

function denied(req, res, action, id, error = NO_SCOPE) {
  audit(req, 'access.denied', { objectType: 'recommendation', objectId: id, result: 'denied', details: { action } });
  return res.status(403).json({ error });
}

router.get('/filters', readers, denyMioSection, async (req, res) => {
  try {
    const data = await getRecommendationFilters(req.query);
    res.json(data);
  } catch (error) {
    console.error('filters error:', error);
    res.status(500).json({ error: 'Failed to load filters' });
  }
});

router.get('/', readers, denyMioSection, async (req, res) => {
  try {
    const data = await listRecommendations(req.query);
    res.json(data);
  } catch (error) {
    console.error('recommendations list error:', error);
    res.status(500).json({ error: 'Failed to load recommendations' });
  }
});

// Заявки на закрытие, ждущие решения. Регистрируется раньше /:id.
router.get('/closure-requests', editors, async (_req, res) => {
  try {
    res.json(await listClosureRequests());
  } catch (e) {
    console.error('closure requests error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Массовая смена статуса. Исполнитель меняет только записи в своей области:
// если хотя бы одна вне ее, не меняется ничего.
router.patch('/bulk/status', editors, async (req, res) => {
  try {
    const { ids, ...payload } = req.body || {};
    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'ids array required' });
    }
    if (ids.length > 500) return res.status(400).json({ error: 'Не более 500 записей за раз' });
    const st = readStatus(payload);
    if (st.error) return res.status(400).json({ error: st.error });
    const metas = [];
    for (const id of ids) {
      const meta = await getRecordMeta(id);
      if (!meta) continue;
      if (!canWrite(req.user, 'status', meta)) return denied(req, res, 'bulk.status', id);
      metas.push(meta);
    }
    let updated = 0, requested = 0;
    for (const meta of metas) {
      const status = st.status === meta.status_normalized ? null : st.status;
      const mode = statusChangeMode(req.user, status);
      const r = await updateRecommendationStatus(meta.id, { ...payload, status }, req.user, mode);
      if (r) { updated++; if (r.pending_approval) requested++; }
    }
    res.json({ ok: true, updated, pending_approval: requested });
  } catch (error) {
    console.error('bulk status error:', error);
    res.status(500).json({ error: 'Failed to bulk update status' });
  }
});

// Скачать подтверждающий документ.
router.get('/attachments/:attachmentId/download', readers, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `select a.filename, a.mimetype, a.data, r.section
         from recommendation_attachments a join recommendations r on r.id = a.record_id
        where a.id = $1`, [req.params.attachmentId]);
    if (!rows[0] || (isRegistryOnly(req) && rows[0].section !== 'registry')) return res.status(404).json({ error: 'Файл не найден' });
    res.setHeader('Content-Type', rows[0].mimetype);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(rows[0].filename)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(rows[0].data);
  } catch (e) {
    console.error('rec attachment download error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Удалить документ: только руководитель и администратор.
router.delete('/attachments/:attachmentId', managers, async (req, res) => {
  try {
    const { rows } = await pool.query(
      'delete from recommendation_attachments where id = $1 returning id, record_id, filename', [req.params.attachmentId]);
    if (!rows[0]) return res.status(404).json({ error: 'Файл не найден' });
    await audit(req, 'recommendation.attachment.delete', { objectType: 'recommendation', objectId: rows[0].record_id, details: { file: rows[0].filename } });
    res.json({ ok: true });
  } catch (e) {
    console.error('rec attachment delete error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.get('/:id', readers, denyMioRecord, async (req, res) => {
  try {
    const item = await getRecommendationById(req.params.id);
    if (!item) {
      return res.status(404).json({ error: 'Not found' });
    }
    item.can = {
      status: canWrite(req.user, 'status', item),
      comment: canWrite(req.user, 'comment', item),
      attach: canWrite(req.user, 'attach', item),
      approve: canWrite(req.user, 'approve', item),
      detach: canWrite(req.user, 'detach', item),
    };
    item.effects = await getRecommendationEffects(item.id);
    res.json(item);
  } catch (error) {
    console.error('recommendation detail error:', error);
    res.status(500).json({ error: 'Failed to load recommendation' });
  }
});

router.get('/:id/history', readers, denyMioRecord, async (req, res) => {
  try {
    const history = await getStatusHistory(req.params.id);
    res.json(history);
  } catch (error) {
    console.error('status history error:', error);
    res.status(500).json({ error: 'Failed to load status history' });
  }
});

router.patch('/:id/status', editors, async (req, res) => {
  try {
    const meta = await getRecordMeta(req.params.id);
    if (!meta) return res.status(404).json({ error: 'Not found' });
    if (!canWrite(req.user, 'status', meta)) return denied(req, res, 'status', meta.id);
    const st = readStatus(req.body);
    if (st.error) return res.status(400).json({ error: st.error });
    // Форма редактирования присылает и прежний статус: это не смена статуса.
    if (st.status && st.status === meta.status_normalized) st.status = null;
    const mode = statusChangeMode(req.user, st.status);
    const updated = await updateRecommendationStatus(meta.id, { ...req.body, status: st.status }, req.user, mode);
    if (!updated) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true, id: updated.id, status: updated.status_normalized, pending_approval: !!updated.pending_approval });
  } catch (error) {
    console.error('recommendation patch error:', error);
    res.status(500).json({ error: 'Failed to update recommendation status' });
  }
});

// Комментарий без смены статуса.
router.post('/:id/comments', editors, async (req, res) => {
  const text = String(req.body?.text ?? '').trim();
  if (!text) return res.status(400).json({ error: 'Текст комментария обязателен' });
  if (text.length > 4000) return res.status(400).json({ error: 'Комментарий длиннее 4000 символов' });
  try {
    const meta = await getRecordMeta(req.params.id);
    if (!meta) return res.status(404).json({ error: 'Not found' });
    if (!canWrite(req.user, 'comment', meta)) return denied(req, res, 'comment', meta.id);
    await addRecommendationComment(meta.id, text, req.user);
    res.status(201).json({ ok: true });
  } catch (e) {
    console.error('rec comment error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Решение руководителя по заявке на закрытие: approve или reject.
router.post('/:id/closure/:decision(approve|reject)', managers, async (req, res) => {
  try {
    const comment = String(req.body?.comment ?? '').trim().slice(0, 4000);
    const approve = req.params.decision === 'approve';
    if (!approve && !comment) return res.status(400).json({ error: 'Укажите, что доработать' });
    const r = await decideClosure(req.params.id, approve, comment, req.user);
    if (r.error === 404) return res.status(404).json({ error: 'Not found' });
    if (r.error === 409) return res.status(409).json({ error: 'Заявки на закрытие нет' });
    await audit(req, approve ? 'recommendation.closure.approve' : 'recommendation.closure.reject', {
      objectType: 'recommendation', objectId: req.params.id, details: { status: r.requested },
    });
    res.json({ ok: true, status: r.status });
  } catch (e) {
    console.error('closure decision error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.get('/:id/attachments', readers, denyMioRecord, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `select id, filename, mimetype, size_bytes, uploaded_by_name, created_at
         from recommendation_attachments where record_id = $1 order by created_at`, [req.params.id]);
    res.json(rows);
  } catch (e) {
    console.error('rec attachments error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

const ALLOWED_MIMETYPES = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

router.post('/:id/attachments', editors, upload.single('file'), async (req, res) => {
  try {
    const meta = await getRecordMeta(req.params.id);
    if (!meta) return res.status(404).json({ error: 'Not found' });
    if (!canWrite(req.user, 'attach', meta)) return denied(req, res, 'attach', meta.id);
    if (!req.file) return res.status(400).json({ error: 'Файл не прикреплен' });
    const { mimetype, size, buffer } = req.file;
    // Имя файла из multer приходит в latin1.
    const filename = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 200);
    if (!ALLOWED_MIMETYPES.includes(mimetype)) return res.status(400).json({ error: 'Разрешены только PDF, DOCX, XLSX' });
    // Тип по содержимому: PDF начинается с %PDF-, DOCX и XLSX являются ZIP-архивами.
    const isPdf = buffer.subarray(0, 5).toString('latin1') === '%PDF-';
    const isZip = buffer.length > 4 && buffer[0] === 0x50 && buffer[1] === 0x4b && buffer[2] === 0x03 && buffer[3] === 0x04;
    if (mimetype === 'application/pdf' ? !isPdf : !isZip) {
      return res.status(400).json({ error: 'Содержимое файла не соответствует формату PDF, DOCX или XLSX' });
    }
    const { rows: cnt } = await pool.query('select count(*)::int as n from recommendation_attachments where record_id = $1', [meta.id]);
    if (cnt[0].n >= 10) return res.status(400).json({ error: 'Не более 10 файлов на рекомендацию' });
    const { rows } = await pool.query(
      `insert into recommendation_attachments (record_id, filename, mimetype, size_bytes, data, uploaded_by, uploaded_by_name)
       values ($1, $2, $3, $4, $5, $6, $7)
       returning id, filename, mimetype, size_bytes, uploaded_by_name, created_at`,
      [meta.id, filename, mimetype, size, buffer, req.user.id, req.user.name || req.user.email]);
    res.status(201).json(rows[0]);
  } catch (e) {
    console.error('rec attachment upload error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default router;
