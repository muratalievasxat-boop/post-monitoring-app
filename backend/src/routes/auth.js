import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db/pool.js';
import { authMiddleware, JWT_SECRET } from '../middleware/auth.js';
import { rateLimit } from '../lib/rateLimit.js';
import { validatePassword } from '../lib/password.js';

const router = Router();

// Хэш для выравнивания времени ответа, когда пользователь не найден.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20 });
const loginPerEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  key: req => 'e:' + String(req.body?.email || '').toLowerCase().trim(),
});

function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, role: u.role, td_name: u.td_name,
           must_change_password: !!u.must_change_password };
}

function signToken(u) {
  return jwt.sign(
    { id: u.id, email: u.email, name: u.name, role: u.role, td_name: u.td_name },
    JWT_SECRET,
    { expiresIn: '12h', algorithm: 'HS256' }
  );
}

router.post('/login', loginLimiter, loginPerEmailLimiter, async (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    return res.status(400).json({ error: 'Email и пароль обязательны' });
  }
  try {
    const result = await pool.query('SELECT * FROM users WHERE email = $1', [email.toLowerCase().trim()]);
    const user = result.rows[0];
    const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !ok || user.is_active === false) {
      return res.status(401).json({ error: 'Неверный email или пароль' });
    }
    res.json({ token: signToken(user), user: publicUser(user) });
  } catch (e) {
    console.error('/auth/login error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

router.get('/me', authMiddleware, async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, email, name, role, td_name, must_change_password, created_at FROM users WHERE id = $1',
      [req.user.id]
    );
    if (!result.rows[0]) return res.status(404).json({ error: 'Пользователь не найден' });
    res.json(result.rows[0]);
  } catch (e) {
    console.error('/auth/me error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

// Смена собственного пароля. Возвращает новый токен: старые токены аннулируются.
router.post('/change-password', authMiddleware, loginLimiter, async (req, res) => {
  const { current_password, new_password } = req.body || {};
  if (typeof current_password !== 'string' || typeof new_password !== 'string') {
    return res.status(400).json({ error: 'Укажите текущий и новый пароль' });
  }
  const err = validatePassword(new_password);
  if (err) return res.status(400).json({ error: err });
  if (new_password === current_password) return res.status(400).json({ error: 'Новый пароль совпадает с текущим' });
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE id = $1', [req.user.id]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(current_password, user.password_hash))) {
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
    res.json({ token: signToken(upd.rows[0]), user: publicUser(upd.rows[0]) });
  } catch (e) {
    console.error('/auth/change-password error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
});

export default router;
