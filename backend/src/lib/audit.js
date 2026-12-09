// Журнал действий пользователей и событий безопасности.
// Записи только добавляются: изменение и удаление строк запрещено триггером
// на уровне базы, в том числе для администратора приложения. Каждая запись
// дублируется одной строкой JSON в стандартный вывод с префиксом [audit],
// чтобы журнал можно было собирать на отдельном сервере журналов (syslog, SIEM).
import { pool } from '../db/pool.js';

export async function ensureAuditSchema(db = pool) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS audit_log (
      id BIGSERIAL PRIMARY KEY,
      at TIMESTAMPTZ NOT NULL DEFAULT now(),
      user_id INTEGER,
      user_email TEXT,
      user_role TEXT,
      ip TEXT,
      user_agent TEXT,
      action TEXT NOT NULL,
      object_type TEXT,
      object_id TEXT,
      result TEXT NOT NULL DEFAULT 'ok',
      details JSONB
    )
  `);
  await db.query('CREATE INDEX IF NOT EXISTS idx_audit_log_at ON audit_log (at DESC)');
  await db.query('CREATE INDEX IF NOT EXISTS idx_audit_log_user ON audit_log (user_id, at DESC)');
  await db.query('CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log (action, at DESC)');
  await db.query(`
    CREATE OR REPLACE FUNCTION audit_log_append_only() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'audit_log: изменение и удаление записей журнала запрещено';
    END;
    $$ LANGUAGE plpgsql
  `);
  await db.query('DROP TRIGGER IF EXISTS audit_log_no_change ON audit_log');
  await db.query(`
    CREATE TRIGGER audit_log_no_change BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION audit_log_append_only()
  `);
  await db.query('DROP TRIGGER IF EXISTS audit_log_no_truncate ON audit_log');
  await db.query(`
    CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log
    FOR EACH STATEMENT EXECUTE FUNCTION audit_log_append_only()
  `);
}

export function clientIp(req) {
  return (req && (req.ip || req.socket?.remoteAddress)) || null;
}

// Поля, которые никогда не попадают в журнал.
const SECRET_KEYS = /pass|token|secret|code|otp|recovery/i;

export function scrub(obj, depth = 0) {
  if (obj == null || typeof obj !== 'object' || depth > 3) return obj;
  if (Array.isArray(obj)) return obj.slice(0, 50).map(v => scrub(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SECRET_KEYS.test(k)) { out[k] = '***'; continue; }
    out[k] = typeof v === 'string' && v.length > 500 ? v.slice(0, 500) + '…' : scrub(v, depth + 1);
  }
  return out;
}

/**
 * Записывает событие. Ошибка записи не прерывает основное действие, но
 * выводится в журнал процесса.
 * @param {import('express').Request|null} req
 * @param {string} action  например auth.login, user.update, registry.import
 * @param {{user?:object, objectType?:string, objectId?:string|number, result?:string, details?:object}} [o]
 */
export async function audit(req, action, o = {}) {
  const user = o.user || req?.user || null;
  // Маршрут записал событие сам: автоматическая запись по этому запросу не нужна.
  if (req && !o._auto) req._audited = true;
  const row = {
    at: new Date().toISOString(),
    user_id: user?.id ?? null,
    user_email: user?.email ?? o.email ?? null,
    user_role: user?.role ?? null,
    ip: clientIp(req),
    user_agent: req?.headers?.['user-agent']?.slice(0, 300) ?? null,
    action,
    object_type: o.objectType ?? null,
    object_id: o.objectId != null ? String(o.objectId) : null,
    result: o.result || 'ok',
    details: o.details ? scrub(o.details) : null,
  };
  console.log('[audit] ' + JSON.stringify(row));
  try {
    await pool.query(
      `INSERT INTO audit_log (user_id, user_email, user_role, ip, user_agent, action, object_type, object_id, result, details)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [row.user_id, row.user_email, row.user_role, row.ip, row.user_agent, row.action,
       row.object_type, row.object_id, row.result, row.details ? JSON.stringify(row.details) : null]
    );
  } catch (e) {
    console.error('[audit] запись не сохранена:', e.message);
  }
}

// Действия, которые записываются автоматически: любые изменения через API
// и выгрузки данных. Маршруты /api/auth/* пишут свои события сами, подробнее.
const READ_EVENTS = [
  [/^\/api\/export(\/|$|\?)/, 'data.export'],
  [/^\/api\/admin\/registry\/export/, 'data.export'],
  [/^\/api\/cases\/attachments\/\d+\/download/, 'file.download'],
  [/^\/api\/audit\/export/, 'audit.export'],
];

function routeAction(method, path) {
  const p = path.replace(/\?.*$/, '');
  const parts = p.split('/').filter(Boolean); // ['api', 'users', '12']
  const area = parts[1] || 'api';
  const verb = { POST: 'create', PUT: 'update', PATCH: 'update', DELETE: 'delete' }[method] || method.toLowerCase();
  const tail = parts.slice(2).filter(s => !/^\d+$/.test(s)).join('.');
  const id = parts.slice(2).find(s => /^\d+$/.test(s)) || null;
  return { action: `${area}${tail ? '.' + tail : ''}.${verb}`, objectType: area, objectId: id };
}

export function auditMiddleware(req, res, next) {
  const path = req.originalUrl || req.url;
  if (!path.startsWith('/api/') || path.startsWith('/api/auth/') || path.startsWith('/api/health')) return next();
  const mutating = !['GET', 'HEAD', 'OPTIONS'].includes(req.method);
  const readEvent = !mutating && READ_EVENTS.find(([re]) => re.test(path));
  if (!mutating && !readEvent) return next();
  res.on('finish', () => {
    if (req._audited) return;
    // Запросы без действующей сессии (401) уже не несут сведений о пользователе.
    const result = res.statusCode < 400 ? 'ok' : res.statusCode === 403 ? 'denied' : 'error';
    let action, objectType, objectId;
    if (readEvent) {
      action = readEvent[1];
      objectType = path.replace(/\?.*$/, '').split('/')[2];
      objectId = (path.match(/\/(\d+)(\/|$|\?)/) || [])[1] || null;
    } else {
      ({ action, objectType, objectId } = routeAction(req.method, path));
    }
    const details = { method: req.method, path: path.slice(0, 300), http: res.statusCode };
    if (mutating && req.body && typeof req.body === 'object' && Object.keys(req.body).length) {
      details.fields = Object.keys(req.body).slice(0, 30);
      // Значения статусов и ролей полезны для разбора, остальное не сохраняем.
      for (const k of ['status', 'role', 'is_active', 'ids', 'dry_run']) {
        if (k in req.body) details[k] = Array.isArray(req.body[k]) ? req.body[k].slice(0, 50) : req.body[k];
      }
    }
    if (req.file) details.file = { name: req.file.originalname, size: req.file.size };
    audit(req, action, { objectType, objectId, result, details, _auto: true });
  });
  next();
}
