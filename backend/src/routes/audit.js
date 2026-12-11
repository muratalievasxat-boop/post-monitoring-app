// Просмотр и выгрузка журнала действий. Только администратор.
import { Router } from 'express';
import { pool } from '../db/pool.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { MANAGERS } from '../lib/permissions.js';

const router = Router();
// Журнал действий: администратор и руководитель управления.
router.use(authMiddleware, requireRole(...MANAGERS));

function buildFilter(q) {
  const where = [];
  const params = [];
  const add = (sql, v) => { params.push(v); where.push(sql.replace('?', `$${params.length}`)); };
  if (q.action) add('action ILIKE ?', `${String(q.action).replace(/[%_]/g, '')}%`);
  if (q.user) add('user_email ILIKE ?', `%${String(q.user).replace(/[%_]/g, '')}%`);
  if (q.result) add('result = ?', String(q.result));
  if (q.from && /^\d{4}-\d{2}-\d{2}/.test(q.from)) add('at >= ?::timestamptz', q.from);
  if (q.to && /^\d{4}-\d{2}-\d{2}/.test(q.to)) add("at < (?::date + interval '1 day')", q.to.slice(0, 10));
  if (q.security === '1') where.push("(action LIKE 'auth.%' OR action LIKE 'user.%' OR action LIKE 'users.%' OR result <> 'ok')");
  return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', params };
}

router.get('/', async (req, res) => {
  const limit = Math.min(500, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const offset = Math.max(0, parseInt(req.query.offset, 10) || 0);
  const { sql, params } = buildFilter(req.query);
  try {
    const [rows, total, stats] = await Promise.all([
      pool.query(`SELECT id, at, user_id, user_email, user_role, ip, user_agent, action, object_type, object_id, result, details
                    FROM audit_log ${sql} ORDER BY at DESC, id DESC LIMIT ${limit} OFFSET ${offset}`, params),
      pool.query(`SELECT count(*)::int AS n FROM audit_log ${sql}`, params),
      pool.query(`SELECT
          count(*) FILTER (WHERE action IN ('auth.login','auth.mfa') AND result IN ('fail','locked') AND at > now() - interval '24 hours')::int AS failed_logins_24h,
          count(*) FILTER (WHERE result = 'locked' AND at > now() - interval '7 days')::int AS lockouts_7d,
          count(*) FILTER (WHERE result = 'denied' AND at > now() - interval '7 days')::int AS denied_7d
        FROM audit_log`),
    ]);
    res.json({ items: rows.rows, total: total.rows[0].n, stats: stats.rows[0] });
  } catch (e) {
    console.error('GET /audit error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

function csvCell(v) {
  if (v == null) return '';
  let s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  // Защита от выполнения формул при открытии в Excel.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

router.get('/export.csv', async (req, res) => {
  const { sql, params } = buildFilter(req.query);
  try {
    const { rows } = await pool.query(
      `SELECT id, at, user_email, user_role, ip, action, object_type, object_id, result, details, user_agent
         FROM audit_log ${sql} ORDER BY at DESC, id DESC LIMIT 100000`, params);
    const head = ['id', 'время', 'пользователь', 'роль', 'ip', 'действие', 'объект', 'id объекта', 'результат', 'подробности', 'браузер'];
    const lines = [head.join(';')];
    for (const r of rows) {
      lines.push([r.id, new Date(r.at).toISOString(), r.user_email, r.user_role, r.ip, r.action,
        r.object_type, r.object_id, r.result, r.details, r.user_agent].map(csvCell).join(';'));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="audit-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send('﻿' + lines.join('\r\n'));
  } catch (e) {
    console.error('GET /audit/export error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default router;
