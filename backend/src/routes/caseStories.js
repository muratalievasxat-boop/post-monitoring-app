// API раздела «Кейсы» (проблема → предлагаем → результат).
// Читают роли READERS, пишут EDITORS (lib/permissions.js).
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { READERS, EDITORS } from '../lib/permissions.js';
import { validateStory, storyParams, STORY_COLUMNS, statusGroup } from '../lib/caseStories.js';

const router = Router();
router.use(authMiddleware);
const canRead = requireRole(...READERS);
const canEdit = requireRole(...EDITORS);

// Статус, ведомство и цикл берутся из реестра по П/п (первая запись с таким П/п).
const LIST_SQL = `
  WITH live AS (
    SELECT DISTINCT ON (seq_no) id, seq_no, status_normalized, responsible_org, cycle, sphere_normalized, proposal_text
      FROM registry_recommendations WHERE seq_no IS NOT NULL ORDER BY seq_no, id
  )
  SELECT s.*, l.id AS rec_id, l.status_normalized AS status, l.responsible_org AS org, l.cycle, l.sphere_normalized AS sphere
    FROM case_stories s LEFT JOIN live l ON l.seq_no = s.seq_no`;

const shape = r => ({ ...r, status_group: statusGroup(r.status) });

router.get('/', canRead, async (req, res) => {
  try {
    const all = req.query.all === '1' && EDITORS.includes(req.user.role);
    const { rows } = await pool.query(`${LIST_SQL} ${all ? '' : 'WHERE s.published'} ORDER BY s.sort_order, s.id`);
    res.json(rows.map(shape));
  } catch (e) {
    console.error('GET /case-stories error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Подсказка для формы: текст рекомендации и самый крупный эффект из файла эффектов.
router.get('/prefill/:seq', canEdit, async (req, res) => {
  const seq = parseInt(req.params.seq, 10);
  if (!Number.isInteger(seq)) return res.status(400).json({ error: 'Неверный П/п' });
  try {
    const { rows: [rec] } = await pool.query(
      `SELECT id, seq_no, proposal_text, status_normalized AS status, responsible_org AS org, cycle
         FROM registry_recommendations WHERE seq_no = $1 ORDER BY id LIMIT 1`, [seq]);
    if (!rec) return res.status(404).json({ error: 'В реестре нет рекомендации с таким П/п' });
    let effects = [];
    const { rows: [t] } = await pool.query(`SELECT to_regclass('public.recommendation_effects') AS t`);
    if (t?.t) {
      ({ rows: effects } = await pool.query(
        `SELECT case_title, type_raw, value::float8 AS value, unit_raw, kind_key, source_quote
           FROM recommendation_effects WHERE section = 'registry' AND seq_no = $1 AND kind_key <> 'none'
          ORDER BY (kind_key = 'scale'), value_norm DESC NULLS LAST LIMIT 5`, [seq]));
    }
    res.json({ rec, effects });
  } catch (e) {
    console.error('GET /case-stories/prefill error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

const insertSql = `INSERT INTO case_stories (${STORY_COLUMNS.join(', ')}, updated_by)
  VALUES (${STORY_COLUMNS.map((_, i) => `$${i + 1}`).join(', ')}, $${STORY_COLUMNS.length + 1}) RETURNING id`;

router.post('/', canEdit, async (req, res) => {
  const { value, error } = validateStory(req.body);
  if (error) return res.status(400).json({ error });
  try {
    const { rows: [r] } = await pool.query(insertSql, [...storyParams(value), req.user.id]);
    res.status(201).json({ id: r.id });
  } catch (e) {
    console.error('POST /case-stories error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.put('/:id', canEdit, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { value, error } = validateStory(req.body);
  if (error) return res.status(400).json({ error });
  try {
    const sets = STORY_COLUMNS.map((c, i) => `${c} = $${i + 1}`).join(', ');
    const n = STORY_COLUMNS.length;
    const r = await pool.query(`UPDATE case_stories SET ${sets}, updated_at = now(), updated_by = $${n + 1} WHERE id = $${n + 2}`,
      [...storyParams(value), req.user.id, id]);
    if (!r.rowCount) return res.status(404).json({ error: 'Кейс не найден' });
    res.json({ ok: true });
  } catch (e) {
    console.error('PUT /case-stories error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.delete('/:id', canEdit, async (req, res) => {
  try {
    const r = await pool.query('DELETE FROM case_stories WHERE id = $1', [parseInt(req.params.id, 10)]);
    if (!r.rowCount) return res.status(404).json({ error: 'Кейс не найден' });
    res.json({ ok: true });
  } catch (e) {
    console.error('DELETE /case-stories error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Загрузка кейсов файлом JSON (массив кейсов или { stories: [...] }).
// Кейс с П/п, который уже есть в разделе, обновляется; остальные добавляются. Ничего не удаляется.
router.post('/import', requireRole('admin'), async (req, res) => {
  const list = Array.isArray(req.body) ? req.body : req.body?.stories;
  if (!Array.isArray(list) || !list.length) return res.status(400).json({ error: 'В файле нет кейсов' });
  if (list.length > 500) return res.status(400).json({ error: 'Слишком много кейсов в одном файле (больше 500)' });
  const checked = [];
  for (let i = 0; i < list.length; i++) {
    const { value, error } = validateStory(list[i]);
    if (error) return res.status(400).json({ error: `Кейс ${i + 1}: ${error}` });
    checked.push(value);
  }
  const client = await pool.connect();
  let added = 0, updated = 0;
  try {
    await client.query('BEGIN');
    for (const s of checked) {
      if (s.seq_no != null) {
        const n = STORY_COLUMNS.length;
        const sets = STORY_COLUMNS.map((c, i) => `${c} = $${i + 1}`).join(', ');
        const r = await client.query(
          `UPDATE case_stories SET ${sets}, updated_at = now(), updated_by = $${n + 1}
            WHERE id = (SELECT id FROM case_stories WHERE seq_no = $${n + 2} ORDER BY id LIMIT 1)`,
          [...storyParams(s), req.user.id, s.seq_no]);
        if (r.rowCount) { updated++; continue; }
      }
      await client.query(insertSql, [...storyParams(s), req.user.id]);
      added++;
    }
    await client.query('COMMIT');
    res.json({ added, updated });
  } catch (e) {
    await client.query('ROLLBACK');
    console.error('POST /case-stories/import error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  } finally {
    client.release();
  }
});

export default router;
