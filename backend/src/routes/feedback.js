// API отзывов (lib/feedback.js). Пишут все вошедшие, читают все отзывы и
// отмечают обработанными роли MANAGERS (администратор, руководитель управления).
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { MANAGERS } from '../lib/permissions.js';
import { validateFeedback, validateProcess, FEEDBACK_PER_HOUR } from '../lib/feedback.js';

const router = Router();
router.use(authMiddleware);
const managers = requireRole(...MANAGERS);

const COLS = `id, created_at, user_name, user_role, page, page_label, url, record_id, record_label, text,
  processed_at, processed_by_name, note`;

router.post('/', async (req, res) => {
  const v = validateFeedback(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  try {
    const { rows: [{ n }] } = await pool.query(
      `SELECT count(*)::int AS n FROM feedback WHERE user_id = $1 AND created_at > now() - interval '1 hour'`, [req.user.id]);
    if (n >= FEEDBACK_PER_HOUR) return res.status(429).json({ error: 'Слишком много отзывов за час, попробуйте позже' });
    const f = v.value;
    const { rows: [row] } = await pool.query(
      `INSERT INTO feedback (user_id, user_name, user_email, user_role, page, page_label, url, record_id, record_label, text)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING ${COLS}`,
      [req.user.id, req.user.name, req.user.email, req.user.role, f.page, f.page_label, f.url, f.record_id, f.record_label, f.text]);
    res.status(201).json(row);
  } catch (e) {
    console.error('POST /feedback error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Свои отзывы и их состояние.
router.get('/mine', async (req, res) => {
  try {
    const { rows } = await pool.query(`SELECT ${COLS} FROM feedback WHERE user_id = $1 ORDER BY created_at DESC LIMIT 100`, [req.user.id]);
    res.json(rows);
  } catch (e) {
    console.error('GET /feedback/mine error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Все отзывы: ?status=open|done|all (по умолчанию open).
router.get('/', managers, async (req, res) => {
  const status = ['open', 'done', 'all'].includes(req.query.status) ? req.query.status : 'open';
  const where = status === 'open' ? 'WHERE processed_at IS NULL' : status === 'done' ? 'WHERE processed_at IS NOT NULL' : '';
  try {
    const { rows } = await pool.query(`SELECT ${COLS}, user_email FROM feedback ${where} ORDER BY created_at DESC LIMIT 500`);
    const { rows: [counts] } = await pool.query(
      `SELECT count(*) FILTER (WHERE processed_at IS NULL)::int AS open, count(*) FILTER (WHERE processed_at IS NOT NULL)::int AS done FROM feedback`);
    res.json({ items: rows, counts });
  } catch (e) {
    console.error('GET /feedback error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.patch('/:id', managers, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Неверный номер' });
  const v = validateProcess(req.body);
  if (v.error) return res.status(400).json({ error: v.error });
  try {
    const { processed, note } = v.value;
    const { rows: [row] } = await pool.query(
      `UPDATE feedback SET
         processed_at = CASE WHEN $2 THEN coalesce(processed_at, now()) ELSE NULL END,
         processed_by = CASE WHEN $2 THEN $3::int ELSE NULL END,
         processed_by_name = CASE WHEN $2 THEN $4 ELSE NULL END,
         note = CASE WHEN $5 THEN $6 ELSE note END
       WHERE id = $1 RETURNING ${COLS}`,
      [id, processed, req.user.id, req.user.name, note !== undefined, note ?? null]);
    if (!row) return res.status(404).json({ error: 'Не найдено' });
    res.json(row);
  } catch (e) {
    console.error('PATCH /feedback error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default router;
