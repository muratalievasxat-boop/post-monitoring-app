import jwt from 'jsonwebtoken';
import { pool } from '../db/pool.js';
import { demoWriteBlocked, DEMO_WRITE_ERROR } from '../demo/demoMode.js';

// Секрет подписи токенов обязателен. Значения по умолчанию нет намеренно:
// известный секрет позволяет выпустить токен с любой ролью без пароля.
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET не задан или короче 32 символов. Сгенерируйте: openssl rand -hex 32');
  process.exit(1);
}

// Проверяет подпись токена и актуальное состояние учетной записи в базе:
// отключенная запись или смененный пароль сразу аннулируют выданные токены,
// роль и ТД берутся из базы, а не из токена.
export async function authMiddleware(req, res, next) {
  const header = req.headers['authorization'] || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Требуется авторизация' });
  let payload;
  try {
    payload = jwt.verify(token, JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    return res.status(401).json({ error: 'Недействительный токен' });
  }
  try {
    const { rows } = await pool.query(
      `SELECT id, email, name, role, td_name, is_active, must_change_password,
              extract(epoch from password_changed_at)::bigint AS pwd_changed
         FROM users WHERE id = $1`,
      [payload.id]
    );
    const u = rows[0];
    if (!u || !u.is_active) return res.status(401).json({ error: 'Учетная запись отключена' });
    if (u.pwd_changed && payload.iat && Number(payload.iat) < Number(u.pwd_changed)) {
      return res.status(401).json({ error: 'Сессия устарела, войдите снова' });
    }
    req.user = { id: u.id, email: u.email, name: u.name, role: u.role, td_name: u.td_name };
    // Демо-копия: только просмотр, включая смену пароля.
    if (demoWriteBlocked(req)) return res.status(403).json({ error: DEMO_WRITE_ERROR, demo_readonly: true });
    // До смены временного пароля доступны только /auth/me и /auth/change-password.
    if (u.must_change_password && !req.originalUrl.startsWith('/api/auth/')) {
      return res.status(403).json({ error: 'Необходимо сменить временный пароль', must_change_password: true });
    }
    next();
  } catch (e) {
    console.error('authMiddleware error:', e.message);
    res.status(500).json({ error: 'Ошибка сервера' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Требуется авторизация' });
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'Нет доступа' });
    next();
  };
}

export { JWT_SECRET };
