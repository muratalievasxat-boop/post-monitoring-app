import jwt from 'jsonwebtoken';
import { createHash } from 'crypto';
import { pool } from '../db/pool.js';
import { demoWriteBlocked, DEMO_WRITE_ERROR } from '../demo/demoMode.js';
import { mfaRequiredFor } from '../lib/accountSecurity.js';

// Секрет подписи токенов обязателен. Значения по умолчанию нет намеренно:
// известный секрет позволяет выпустить токен с любой ролью без пароля.
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.length < 32) {
  console.error('FATAL: JWT_SECRET не задан или короче 32 символов. Сгенерируйте: openssl rand -hex 32');
  process.exit(1);
}

// Промежуточный токен между вводом пароля и кода подписывается отдельным
// ключом: его нельзя предъявить вместо токена сессии.
const MFA_TOKEN_SECRET = createHash('sha256').update(`${JWT_SECRET}:mfa-login-v1`).digest('hex');

// Проверяет подпись токена и актуальное состояние учетной записи в базе:
// отключенная запись, смененный пароль или выход из системы сразу аннулируют
// выданные токены; роль и ТД берутся из базы, а не из токена.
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
  if (payload.typ && payload.typ !== 'access') return res.status(401).json({ error: 'Недействительный токен' });
  try {
    const { rows } = await pool.query(
      // u.* вместо списка колонок: закрепление (scope_*) появляется миграцией
      // при старте, и запрос не должен падать, пока она не прошла.
      `SELECT u.*, extract(epoch from password_changed_at)::bigint AS pwd_changed,
              extract(epoch from tokens_valid_after)::bigint AS valid_after
         FROM users u WHERE id = $1`,
      [payload.id]
    );
    const u = rows[0];
    if (!u || !u.is_active) return res.status(401).json({ error: 'Учетная запись отключена' });
    const iat = Number(payload.iat || 0);
    if ((u.pwd_changed && iat < Number(u.pwd_changed)) || (u.valid_after && iat < Number(u.valid_after))) {
      return res.status(401).json({ error: 'Сессия завершена, войдите снова' });
    }
    req.user = {
      id: u.id, email: u.email, name: u.name, role: u.role, td_name: u.td_name,
      scope_regions: u.scope_regions || [], scope_cycles: u.scope_cycles || [],
    };
    // Демо-копия: только просмотр, включая смену пароля.
    if (demoWriteBlocked(req)) return res.status(403).json({ error: DEMO_WRITE_ERROR, demo_readonly: true });
    // До смены временного пароля и подключения обязательного второго фактора
    // доступны только маршруты /api/auth/*.
    if (!req.originalUrl.startsWith('/api/auth/')) {
      if (u.must_change_password) {
        return res.status(403).json({ error: 'Необходимо сменить временный пароль', must_change_password: true });
      }
      if (!u.totp_enabled && mfaRequiredFor(u.role)) {
        return res.status(403).json({ error: 'Подключите двухфакторный вход', mfa_setup_required: true });
      }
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

export { JWT_SECRET, MFA_TOKEN_SECRET };
