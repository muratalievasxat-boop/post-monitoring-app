// Защита учетных записей: блокировка после неудачных попыток входа,
// двухфакторный вход, отзыв сессий.
import { pool } from '../db/pool.js';

export const LOGIN_MAX_FAILED = Math.max(3, parseInt(process.env.LOGIN_MAX_FAILED || '5', 10) || 5);
// Первая блокировка 15 минут, каждая следующая серия ошибок вдвое дольше, не более суток.
export const LOCK_BASE_MINUTES = Math.max(1, parseInt(process.env.LOGIN_LOCK_MINUTES || '15', 10) || 15);
export const SESSION_HOURS = Math.min(24, Math.max(1, parseInt(process.env.SESSION_HOURS || '8', 10) || 8));

// Роли, для которых двухфакторный вход обязателен, через запятую (например admin,analyst).
// Пусто: двухфакторный вход доступен всем, но не обязателен.
export const MFA_REQUIRED_ROLES = (process.env.MFA_REQUIRED_ROLES || '')
  .split(',').map(s => s.trim()).filter(Boolean);

export function mfaRequiredFor(role) {
  return MFA_REQUIRED_ROLES.includes(role) || MFA_REQUIRED_ROLES.includes('*');
}

export function lockMinutes(failedCount) {
  const series = Math.floor(failedCount / LOGIN_MAX_FAILED);
  if (series < 1) return 0;
  return Math.min(LOCK_BASE_MINUTES * 2 ** (series - 1), 24 * 60);
}

export async function ensureAccountSecuritySchema(db = pool) {
  await db.query(`ALTER TABLE users
    ADD COLUMN IF NOT EXISTS failed_login_count INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS last_login_ip TEXT,
    ADD COLUMN IF NOT EXISTS tokens_valid_after TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS totp_secret_enc TEXT,
    ADD COLUMN IF NOT EXISTS totp_enabled BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS totp_last_step BIGINT,
    ADD COLUMN IF NOT EXISTS totp_enabled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS recovery_codes JSONB`);
}

/** Неудачная попытка: увеличивает счетчик и при необходимости блокирует. */
export async function registerFailure(userId) {
  const { rows } = await pool.query(
    'UPDATE users SET failed_login_count = failed_login_count + 1 WHERE id = $1 RETURNING failed_login_count',
    [userId]
  );
  const count = rows[0]?.failed_login_count || 0;
  const minutes = count % LOGIN_MAX_FAILED === 0 ? lockMinutes(count) : 0;
  if (minutes > 0) {
    await pool.query(`UPDATE users SET locked_until = now() + ($2 || ' minutes')::interval WHERE id = $1`, [userId, String(minutes)]);
  }
  return { count, lockedMinutes: minutes };
}

export async function registerSuccess(userId, ip) {
  await pool.query(
    'UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = now(), last_login_ip = $2 WHERE id = $1',
    [userId, ip]
  );
}

export function isLocked(user) {
  return user?.locked_until && new Date(user.locked_until).getTime() > Date.now();
}
