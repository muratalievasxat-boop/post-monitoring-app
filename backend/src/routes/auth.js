import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db/pool.js';
import { authMiddleware, JWT_SECRET, MFA_TOKEN_SECRET } from '../middleware/auth.js';
import { rateLimit } from '../lib/rateLimit.js';
import { validatePassword } from '../lib/password.js';
import { scopeEnabled } from '../lib/permissions.js';
import { audit, clientIp } from '../lib/audit.js';
import {
  registerFailure, registerSuccess, isLocked, mfaRequiredFor, SESSION_HOURS,
} from '../lib/accountSecurity.js';
import {
  generateSecret, verifyTotp, encryptSecret, decryptSecret, otpauthUri,
  generateRecoveryCodes, hashRecoveryCode,
} from '../lib/totp.js';

const router = Router();

const MFA_ISSUER = process.env.MFA_ISSUER || 'Мониторинг рекомендаций';
const LOCKED_ERROR = 'Учетная запись временно заблокирована из-за неудачных попыток входа. Повторите позже или обратитесь к администратору.';

// Хэш для выравнивания времени ответа, когда пользователь не найден.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

const envInt = (name, def) => Math.max(1, parseInt(process.env[name] || '', 10) || def);
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: envInt('LOGIN_RATE_PER_IP', 20) });
const loginPerEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: envInt('LOGIN_RATE_PER_EMAIL', 10),
  key: req => 'e:' + String(req.body?.email || '').toLowerCase().trim(),
});
const mfaLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: envInt('MFA_RATE_PER_IP', 15) });

function publicUser(u) {
  return {
    id: u.id, email: u.email, name: u.name, role: u.role, td_name: u.td_name,
    must_change_password: !!u.must_change_password,
    mfa_enabled: !!u.totp_enabled,
    mfa_setup_required: !u.totp_enabled && mfaRequiredFor(u.role),
    // Закрепленные регионы и циклы исполнителя (интерфейс скрывает кнопки вне их).
    scope_regions: u.scope_regions || [], scope_cycles: u.scope_cycles || [],
    scope_enabled: scopeEnabled(),
  };
}

function signToken(u) {
  return jwt.sign(
    { id: u.id, email: u.email, name: u.name, role: u.role, td_name: u.td_name, typ: 'access' },
    JWT_SECRET,
    { expiresIn: `${SESSION_HOURS}h`, algorithm: 'HS256' }
  );
}

function signMfaToken(u) {
  return jwt.sign({ id: u.id, typ: 'mfa' }, MFA_TOKEN_SECRET, { expiresIn: '5m', algorithm: 'HS256' });
}

async function completeLogin(req, res, user, method) {
  await registerSuccess(user.id, clientIp(req));
  await audit(req, 'auth.login', { user, result: 'ok', details: { method } });
  res.json({ token: signToken(user), user: publicUser(user) });
}

// Проверяет код приложения или резервный код. Возвращает способ или null.
async function checkSecondFactor(user, code) {
  const raw = String(code || '').trim();
  if (/^\d{6}$/.test(raw.replace(/\s/g, ''))) {
    let secret;
    try { secret = decryptSecret(user.totp_secret_enc); } catch { return null; }
    const step = verifyTotp(secret, raw, { lastStep: user.totp_last_step });
    if (step == null) return null;
    // Условие в WHERE исключает повторное использование кода параллельным запросом.
    const upd = await pool.query(
      'UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2)',
      [user.id, step]
    );
    return upd.rowCount ? 'totp' : null;
  }
  const h = hashRecoveryCode(raw);
  const codes = Array.isArray(user.recovery_codes) ? user.recovery_codes : [];
  if (!raw || !codes.includes(h)) return null;
  const upd = await pool.query(
    `UPDATE users SET recovery_codes = recovery_codes - $2::text WHERE id = $1 AND recovery_codes ? $2::text`,
    [user.id, h]
  );
  return upd.rowCount ? 'recovery_code' : null;
}

router.post('/login', loginLimiter, loginPerEmailLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'Email и пароль обязательны' });
  }
  const normEmail = email.toLowerCase().trim();
  try {
    const result = await pool.query('SELECT * FROM users WHERE email = $1', [normEmail]);
    const user = result.rows[0];
    if (user && isLocked(user)) {
      await audit(req, 'auth.login', { email: normEmail, objectType: 'user', objectId: user.id, result: 'locked' });
      return res.status(423).json({ error: LOCKED_ERROR, locked_until: user.locked_until });
    }
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok || user.is_active === false) {
      let lock = null;
      if (user && user.is_active !== false) lock = await registerFailure(user.id);
      await audit(req, 'auth.login', {
        email: normEmail, objectType: 'user', objectId: user?.id,
        result: lock?.lockedMinutes ? 'locked' : 'fail',
        details: { reason: !user ? 'unknown_user' : user.is_active === false ? 'inactive' : 'bad_password',
                   failed: lock?.count, locked_minutes: lock?.lockedMinutes || undefined },
      });
      if (lock?.lockedMinutes) return res.status(423).json({ error: LOCKED_ERROR });
      return res.status(401).json({ error: 'Неверный email или пароль' });
    }
    if (user.totp_enabled) {
      await audit(req, 'auth.password_ok', { user, details: { next: 'mfa' } });
      return res.json({ mfa_required: true, mfa_token: signMfaToken(user) });
    }
    await completeLogin(req, res, user, 'password');
  } catch (e) {
    console.error('/auth/login error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Второй шаг входа: код из приложения или резервный код.
router.post('/login/mfa', mfaLimiter, async (req, res) => {
  const { mfa_token, code } = req.body || {};
  let payload;
  try {
    payload = jwt.verify(String(mfa_token || ''), MFA_TOKEN_SECRET, { algorithms: ['HS256'] });
    if (payload.typ !== 'mfa') throw new Error('typ');
  } catch {
    return res.status(401).json({ error: 'Время на ввод кода истекло, войдите снова', mfa_expired: true });
  }
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [payload.id]);
    const user = rows[0];
    if (!user || user.is_active === false || !user.totp_enabled) {
      return res.status(401).json({ error: 'Войдите снова', mfa_expired: true });
    }
    if (isLocked(user)) {
      await audit(req, 'auth.mfa', { user, result: 'locked' });
      return res.status(423).json({ error: LOCKED_ERROR });
    }
    const method = await checkSecondFactor(user, code);
    if (!method) {
      const lock = await registerFailure(user.id);
      await audit(req, 'auth.mfa', { user, result: lock.lockedMinutes ? 'locked' : 'fail',
        details: { failed: lock.count, locked_minutes: lock.lockedMinutes || undefined } });
      if (lock.lockedMinutes) return res.status(423).json({ error: LOCKED_ERROR });
      return res.status(401).json({ error: 'Неверный код' });
    }
    if (method === 'recovery_code') {
      const left = (await pool.query('SELECT jsonb_array_length(coalesce(recovery_codes, \'[]\')) AS n FROM users WHERE id = $1', [user.id])).rows[0].n;
      await audit(req, 'auth.recovery_code_used', { user, details: { left } });
    }
    await completeLogin(req, res, user, method);
  } catch (e) {
    console.error('/auth/login/mfa error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, email, name, role, td_name, must_change_password, created_at, totp_enabled,
              jsonb_array_length(coalesce(recovery_codes, '[]')) AS recovery_codes_left, last_login_at
         FROM users WHERE id = $1`,
      [req.user.id]
    );
    const u = result.rows[0];
    if (!u) return res.status(404).json({ error: 'Пользователь не найден' });
    res.json({ ...publicUser({ ...u, scope_regions: req.user.scope_regions, scope_cycles: req.user.scope_cycles }), created_at: u.created_at, recovery_codes_left: u.recovery_codes_left,
               mfa_required: mfaRequiredFor(u.role) });
  } catch (e) {
    console.error('/auth/me error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Выход: все выданные этому пользователю токены перестают действовать.
router.post('/logout', authMiddleware, async (req, res) => {
  try {
    await pool.query(
      `UPDATE users SET tokens_valid_after = date_trunc('second', now()) + interval '1 second' WHERE id = $1`,
      [req.user.id]
    );
    await audit(req, 'auth.logout');
    res.json({ ok: true });
  } catch (e) {
    console.error('/auth/logout error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Смена собственного пароля. Возвращает новый токен: старые токены аннулируются.
router.post('/change-password', authMiddleware, loginLimiter, async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (typeof current_password !== 'string' || typeof new_password !== 'string') {
    return res.status(400).json({ error: 'Укажите текущий и новый пароль' });
  }
  const err = validatePassword(new_password, { email: req.user.email });
  if (err) return res.status(400).json({ error: err });
  if (new_password === current_password) return res.status(400).json({ error: 'Новый пароль совпадает с текущим' });
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(current_password, user.password_hash))) {
      await audit(req, 'auth.password_change', { result: 'fail', details: { reason: 'bad_current_password' } });
      return res.status(400).json({ error: 'Текущий пароль неверен' });
    }
    const hash = await bcrypt.hash(new_password, 12);
    // Время смены округляется вниз до секунды, чтобы новый токен (iat в секундах) оставался действительным.
    const upd = await pool.query(
      `UPDATE users SET password_hash = $1, must_change_password = false,
              password_changed_at = date_trunc('second', now())
        WHERE id = $2 RETURNING *`,
      [hash, user.id]
    );
    await audit(req, 'auth.password_change');
    res.json({ token: signToken(upd.rows[0]), user: publicUser(upd.rows[0]) });
  } catch (e) {
    console.error('/auth/change-password error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// ── Двухфакторный вход ────────────────────────────────────────────────────────

async function loadSelf(id) {
  return (await pool.query('SELECT * FROM users WHERE id = $1', [id])).rows[0];
}

// Шаг 1: подтвердить пароль и получить секрет для приложения-аутентификатора.
router.post('/mfa/setup', authMiddleware, mfaLimiter, async (req, res) => {
  const { password } = req.body || {};
  try {
    const user = await loadSelf(req.user.id);
    if (user.totp_enabled) return res.status(400).json({ error: 'Двухфакторный вход уже подключен' });
    if (typeof password !== 'string' || !(await bcrypt.compare(password, user.password_hash))) {
      await audit(req, 'auth.mfa_setup', { result: 'fail', details: { reason: 'bad_password' } });
      return res.status(400).json({ error: 'Неверный пароль' });
    }
    const secret = generateSecret();
    await pool.query('UPDATE users SET totp_secret_enc = $2, totp_last_step = NULL WHERE id = $1',
      [user.id, encryptSecret(secret)]);
    await audit(req, 'auth.mfa_setup');
    res.json({ secret, otpauth_uri: otpauthUri({ secret, account: user.email, issuer: MFA_ISSUER }) });
  } catch (e) {
    console.error('/auth/mfa/setup error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Шаг 2: подтвердить код из приложения. Возвращает резервные коды (один раз).
router.post('/mfa/enable', authMiddleware, mfaLimiter, async (req, res) => {
  const { code } = req.body || {};
  try {
    const user = await loadSelf(req.user.id);
    if (user.totp_enabled) return res.status(400).json({ error: 'Двухфакторный вход уже подключен' });
    if (!user.totp_secret_enc) return res.status(400).json({ error: 'Сначала начните подключение' });
    const step = verifyTotp(decryptSecret(user.totp_secret_enc), code);
    if (step == null) {
      await audit(req, 'auth.mfa_enable', { result: 'fail' });
      return res.status(400).json({ error: 'Код не подошел. Проверьте время на телефоне и введите новый код.' });
    }
    const codes = generateRecoveryCodes();
    const upd = await pool.query(
      `UPDATE users SET totp_enabled = true, totp_enabled_at = now(), totp_last_step = $2,
              recovery_codes = $3::jsonb WHERE id = $1 RETURNING *`,
      [user.id, step, JSON.stringify(codes.map(hashRecoveryCode))]
    );
    await audit(req, 'auth.mfa_enable');
    res.json({ recovery_codes: codes, user: publicUser(upd.rows[0]) });
  } catch (e) {
    console.error('/auth/mfa/enable error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

async function checkPasswordAndCode(req, res) {
  const { password, code } = req.body || {};
  const user = await loadSelf(req.user.id);
  if (!user.totp_enabled) { res.status(400).json({ error: 'Двухфакторный вход не подключен' }); return null; }
  if (typeof password !== 'string' || !(await bcrypt.compare(password, user.password_hash))) {
    res.status(400).json({ error: 'Неверный пароль' }); return null;
  }
  if (!(await checkSecondFactor(user, code))) {
    res.status(400).json({ error: 'Неверный код' }); return null;
  }
  return user;
}

// Новые резервные коды (старые перестают действовать).
router.post('/mfa/recovery-codes', authMiddleware, mfaLimiter, async (req, res) => {
  try {
    const user = await checkPasswordAndCode(req, res);
    if (!user) return audit(req, 'auth.mfa_recovery_regenerate', { result: 'fail' });
    const codes = generateRecoveryCodes();
    await pool.query('UPDATE users SET recovery_codes = $2::jsonb WHERE id = $1',
      [user.id, JSON.stringify(codes.map(hashRecoveryCode))]);
    await audit(req, 'auth.mfa_recovery_regenerate');
    res.json({ recovery_codes: codes });
  } catch (e) {
    console.error('/auth/mfa/recovery-codes error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.post('/mfa/disable', authMiddleware, mfaLimiter, async (req, res) => {
  try {
    if (mfaRequiredFor(req.user.role)) {
      return res.status(400).json({ error: 'Для вашей роли двухфакторный вход обязателен' });
    }
    const user = await checkPasswordAndCode(req, res);
    if (!user) return audit(req, 'auth.mfa_disable', { result: 'fail' });
    const upd = await pool.query(
      `UPDATE users SET totp_enabled = false, totp_secret_enc = NULL, totp_last_step = NULL,
              totp_enabled_at = NULL, recovery_codes = NULL WHERE id = $1 RETURNING *`,
      [user.id]
    );
    await audit(req, 'auth.mfa_disable');
    res.json({ ok: true, user: publicUser(upd.rows[0]) });
  } catch (e) {
    console.error('/auth/mfa/disable error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default router;
