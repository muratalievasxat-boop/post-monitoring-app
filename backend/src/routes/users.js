import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { pool } from '../db/pool.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';
import { TD_LIST } from '../lib/tdList.js';
import { validatePassword } from '../lib/password.js';
import { audit } from '../lib/audit.js';
import { MFA_REQUIRED_ROLES } from '../lib/accountSecurity.js';

const router = Router();
router.use(authMiddleware, requireRole('admin'));

// GET /api/users
router.get('/', async (_req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, email, name, role, td_name, is_active, must_change_password, created_at,
              totp_enabled AS mfa_enabled, last_login_at, failed_login_count,
              CASE WHEN locked_until > now() THEN locked_until END AS locked_until
         FROM users ORDER BY created_at DESC`
    );
    res.set('X-Mfa-Required-Roles', MFA_REQUIRED_ROLES.join(','));
    res.json(result.rows);
  } catch (e) {
    console.error('GET /users error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// GET /api/users/td-list
router.get('/td-list', (_req, res) => {
  res.json(TD_LIST);
});

// POST /api/users
router.post('/', async (req, res) => {
  const { email, password, name, role, td_name } = req.body;
  if (!email || !password || !name || !role) {
    return res.status(400).json({ error: 'email, password, name, role обязательны' });
  }
  if (!['admin', 'analyst', 'td', 'viewer', 'monitor'].includes(role)) {
    return res.status(400).json({ error: 'Недопустимая роль' });
  }
  if (role === 'td' && !td_name) {
    return res.status(400).json({ error: 'Для роли ТД укажите территориальный департамент' });
  }
  const pwErr = validatePassword(password, { email });
  if (pwErr) return res.status(400).json({ error: pwErr });
  try {
    const hash = await bcrypt.hash(password, 12);
    // Пароль, заданный администратором, временный: при первом входе его нужно сменить.
    const result = await pool.query(
      `INSERT INTO users (email, password_hash, name, role, td_name, must_change_password)
       VALUES ($1, $2, $3, $4, $5, true)
       RETURNING id, email, name, role, td_name, created_at`,
      [email.toLowerCase().trim(), hash, name.trim(), role, td_name || null]
    );
    await audit(req, 'user.create', { objectType: 'user', objectId: result.rows[0].id, details: { target: result.rows[0].email, role } });
    res.status(201).json(result.rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'Пользователь с таким email уже существует' });
    console.error('POST /users error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// PATCH /api/users/:id
router.patch('/:id', async (req, res) => {
  const { name, email, password, role, td_name, is_active, unlock, reset_mfa, revoke_sessions } = req.body;
  if (password) {
    const pwErr = validatePassword(password, { email });
    if (pwErr) return res.status(400).json({ error: pwErr });
  }
  if (String(req.params.id) === String(req.user.id) && (is_active === false || (role && role !== 'admin'))) {
    return res.status(400).json({ error: 'Нельзя отключить себя или снять с себя роль администратора' });
  }
  if (role && !['admin', 'analyst', 'td', 'viewer', 'monitor'].includes(role)) {
    return res.status(400).json({ error: 'Недопустимая роль' });
  }
  if (role === 'td' && td_name === '') {
    return res.status(400).json({ error: 'Для роли ТД укажите территориальный департамент' });
  }
  try {
    const current = await pool.query('SELECT id, email, role, is_active FROM users WHERE id = $1', [req.params.id]);
    if (!current.rows[0]) return res.status(404).json({ error: 'Пользователь не найден' });

    const updates = [];
    const values = [];
    let idx = 1;
    if (name)     { updates.push(`name = $${idx++}`);          values.push(name.trim()); }
    if (email)    { updates.push(`email = $${idx++}`);         values.push(email.toLowerCase().trim()); }
    if (role)     { updates.push(`role = $${idx++}`);          values.push(role); }
    if (td_name !== undefined) { updates.push(`td_name = $${idx++}`); values.push(td_name || null); }
    if (typeof is_active === 'boolean') { updates.push(`is_active = $${idx++}`); values.push(is_active); }
    if (password) {
      const hash = await bcrypt.hash(password, 12);
      updates.push(`password_hash = $${idx++}`);
      values.push(hash);
      // Сброс администратором: пароль временный, старые сессии пользователя аннулируются.
      updates.push(`must_change_password = true`, `password_changed_at = date_trunc('second', now())`);
    }
    // Снятие блокировки после неудачных попыток входа.
    if (unlock === true) updates.push('failed_login_count = 0', 'locked_until = NULL');
    // Сброс второго фактора (потерян телефон): при следующем входе пользователь подключит его заново.
    if (reset_mfa === true) {
      updates.push('totp_enabled = false', 'totp_secret_enc = NULL', 'totp_last_step = NULL',
        'totp_enabled_at = NULL', 'recovery_codes = NULL');
    }
    // Завершить все сеансы пользователя (и при сбросе второго фактора тоже).
    if (revoke_sessions === true || reset_mfa === true || is_active === false || (role && role !== current.rows[0].role)) {
      updates.push(`tokens_valid_after = date_trunc('second', now()) + interval '1 second'`);
    }
    if (!updates.length) return res.status(400).json({ error: 'Нечего обновлять' });

    values.push(req.params.id);
    const result = await pool.query(
      `UPDATE users SET ${updates.join(', ')} WHERE id = $${idx}
       RETURNING id, email, name, role, td_name, is_active, must_change_password, created_at, totp_enabled AS mfa_enabled`,
      values
    );
    const before = current.rows[0];
    const changes = {};
    if (role && role !== before.role) changes.role = { from: before.role, to: role };
    if (typeof is_active === 'boolean' && is_active !== before.is_active) changes.is_active = { from: before.is_active, to: is_active };
    if (email && email.toLowerCase().trim() !== before.email) changes.email = { from: before.email, to: email.toLowerCase().trim() };
    if (password) changes.password_reset = true;
    if (unlock === true) changes.unlock = true;
    if (reset_mfa === true) changes.mfa_reset = true;
    if (revoke_sessions === true) changes.sessions_revoked = true;
    await audit(req, 'user.change', { objectType: 'user', objectId: before.id, details: { target: before.email, ...changes } });
    res.json(result.rows[0]);
  } catch (e) {
    if (e.code === '23505') return res.status(400).json({ error: 'Email уже занят' });
    console.error('PATCH /users/:id error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// DELETE /api/users/:id
router.delete('/:id', async (req, res) => {
  if (String(req.params.id) === String(req.user.id)) {
    return res.status(400).json({ error: 'Нельзя удалить собственную учетную запись' });
  }
  try {
    const result = await pool.query(
      'DELETE FROM users WHERE id = $1 RETURNING id, email',
      [req.params.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Пользователь не найден' });
    await audit(req, 'user.delete', { objectType: 'user', objectId: result.rows[0].id, details: { target: result.rows[0].email } });
    res.json({ ok: true, deleted: result.rows[0] });
  } catch (e) {
    console.error('DELETE /users/:id error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default router;
