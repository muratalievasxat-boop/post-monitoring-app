// Проверка защитных механизмов на запущенном сервере (тестовая или демо-база!).
// Сервер для проверки запускайте с LOGIN_RATE_PER_EMAIL=50, иначе сработает лимит частоты.
// Блокирует тестовую учетную запись и включает на ней второй фактор: не запускать на рабочей базе.
//   BASE_URL=http://localhost:3002 ADMIN_EMAIL=... ADMIN_PASSWORD=... \
//   VICTIM_EMAIL=... VICTIM_PASSWORD=... node scripts/smoke-security.mjs
import assert from 'node:assert/strict';
import { hotp, base32Decode, currentStep } from '../src/lib/totp.js';

const BASE = process.env.BASE_URL || 'http://localhost:3002';
const { ADMIN_EMAIL, ADMIN_PASSWORD, VICTIM_EMAIL, VICTIM_PASSWORD } = process.env;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !VICTIM_EMAIL || !VICTIM_PASSWORD) {
  console.error('Задайте ADMIN_EMAIL, ADMIN_PASSWORD, VICTIM_EMAIL, VICTIM_PASSWORD');
  process.exit(2);
}

async function api(method, path, { token, body, ip } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (ip) headers['X-Forwarded-For'] = ip;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch { /* not json */ }
  return { status: res.status, data, headers: res.headers };
}

const ok = (name) => console.log('  ✓', name);
const code = (secret, offset = 0) => hotp(base32Decode(secret), currentStep() + offset);

// 1. Заголовки
{
  const r = await fetch(BASE + '/api/health');
  assert.match(r.headers.get('content-security-policy') || '', /default-src 'self'/);
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.ok(!r.headers.get('x-powered-by'));
  ok('заголовки безопасности');
}

// 2. Вход администратора
const adminLogin = await api('POST', '/api/auth/login', { body: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, ip: '10.0.0.1' });
assert.equal(adminLogin.status, 200, JSON.stringify(adminLogin.data));
const adminToken = adminLogin.data.token;
ok('вход администратора');

// 3. Блокировка после 5 неудачных попыток (с разных адресов, чтобы не сработал лимит по IP)
const victim = (await api('GET', '/api/users', { token: adminToken })).data.find(u => u.email === VICTIM_EMAIL);
assert.ok(victim, 'учетная запись для проверки не найдена');
await api('PATCH', `/api/users/${victim.id}`, { token: adminToken, body: { unlock: true, reset_mfa: true } });
const statuses = [];
for (let i = 0; i < 5; i++) {
  statuses.push((await api('POST', '/api/auth/login', { body: { email: VICTIM_EMAIL, password: 'wrong-password-1' }, ip: `10.0.1.${i}` })).status);
}
assert.deepEqual(statuses, [401, 401, 401, 401, 423]);
const lockedRight = await api('POST', '/api/auth/login', { body: { email: VICTIM_EMAIL, password: VICTIM_PASSWORD }, ip: '10.0.1.9' });
assert.equal(lockedRight.status, 423, 'верный пароль во время блокировки не пускает');
ok('блокировка после 5 ошибок, верный пароль во время блокировки отклоняется');

const listed = (await api('GET', '/api/users', { token: adminToken })).data.find(u => u.id === victim.id);
assert.ok(listed.locked_until, 'администратор видит блокировку');
await api('PATCH', `/api/users/${victim.id}`, { token: adminToken, body: { unlock: true } });
const afterUnlock = await api('POST', '/api/auth/login', { body: { email: VICTIM_EMAIL, password: VICTIM_PASSWORD }, ip: '10.0.2.1' });
assert.equal(afterUnlock.status, 200);
let vToken = afterUnlock.data.token;
ok('разблокировка администратором');

// 4. Подключение второго фактора
const setupBad = await api('POST', '/api/auth/mfa/setup', { token: vToken, body: { password: 'wrong' }, ip: '10.0.2.1' });
assert.equal(setupBad.status, 400);
const setup = await api('POST', '/api/auth/mfa/setup', { token: vToken, body: { password: VICTIM_PASSWORD }, ip: '10.0.2.1' });
assert.equal(setup.status, 200);
assert.match(setup.data.otpauth_uri, /^otpauth:\/\/totp\//);
const secret = setup.data.secret;
const enableBad = await api('POST', '/api/auth/mfa/enable', { token: vToken, body: { code: '000000' }, ip: '10.0.2.1' });
assert.equal(enableBad.status, 400);
const enable = await api('POST', '/api/auth/mfa/enable', { token: vToken, body: { code: code(secret) }, ip: '10.0.2.1' });
assert.equal(enable.status, 200, JSON.stringify(enable.data));
assert.equal(enable.data.recovery_codes.length, 10);
const recovery = enable.data.recovery_codes;
ok('подключение второго фактора, 10 резервных кодов');

// 5. Вход с вторым фактором
const step1 = await api('POST', '/api/auth/login', { body: { email: VICTIM_EMAIL, password: VICTIM_PASSWORD }, ip: '10.0.3.1' });
assert.equal(step1.status, 200);
assert.equal(step1.data.mfa_required, true);
assert.ok(!step1.data.token, 'без кода токен сессии не выдается');
const mfaAsAccess = await api('GET', '/api/dashboard/summary', { token: step1.data.mfa_token });
assert.equal(mfaAsAccess.status, 401, 'промежуточный токен не работает как сессия');
const wrongCode = await api('POST', '/api/auth/login/mfa', { body: { mfa_token: step1.data.mfa_token, code: '123456' }, ip: '10.0.3.1' });
assert.equal(wrongCode.status, 401);
// Код текущего шага уже использован при подключении: нужен следующий.
const reuse = await api('POST', '/api/auth/login/mfa', { body: { mfa_token: step1.data.mfa_token, code: code(secret) }, ip: '10.0.3.1' });
assert.equal(reuse.status, 401, 'повторное использование кода отклоняется');
const step2 = await api('POST', '/api/auth/login/mfa', { body: { mfa_token: step1.data.mfa_token, code: code(secret, 1) }, ip: '10.0.3.1' });
assert.equal(step2.status, 200, JSON.stringify(step2.data));
vToken = step2.data.token;
assert.equal(step2.data.user.mfa_enabled, true);
ok('вход по паролю и коду; промежуточный токен и повтор кода отклоняются');

// 6. Резервный код одноразовый
const s1 = await api('POST', '/api/auth/login', { body: { email: VICTIM_EMAIL, password: VICTIM_PASSWORD }, ip: '10.0.4.1' });
const rc = await api('POST', '/api/auth/login/mfa', { body: { mfa_token: s1.data.mfa_token, code: recovery[0].toLowerCase() }, ip: '10.0.4.1' });
assert.equal(rc.status, 200);
const s2 = await api('POST', '/api/auth/login', { body: { email: VICTIM_EMAIL, password: VICTIM_PASSWORD }, ip: '10.0.4.2' });
const rc2 = await api('POST', '/api/auth/login/mfa', { body: { mfa_token: s2.data.mfa_token, code: recovery[0] }, ip: '10.0.4.2' });
assert.equal(rc2.status, 401);
ok('резервный код срабатывает один раз');

// 7. Выход аннулирует токен
const me1 = await api('GET', '/api/auth/me', { token: rc.data.token });
assert.equal(me1.status, 200);
await new Promise(r => setTimeout(r, 1100));
const logout = await api('POST', '/api/auth/logout', { token: rc.data.token });
assert.equal(logout.status, 200);
const me2 = await api('GET', '/api/auth/me', { token: rc.data.token });
assert.equal(me2.status, 401);
const me3 = await api('GET', '/api/auth/me', { token: vToken });
assert.equal(me3.status, 401, 'выход завершает все сеансы пользователя');
ok('выход завершает все сеансы');

// 8. Журнал действий
const log = await api('GET', '/api/audit?user=' + encodeURIComponent(VICTIM_EMAIL) + '&limit=200', { token: adminToken });
assert.equal(log.status, 200);
const actions = new Set(log.data.items.map(i => `${i.action}:${i.result}`));
for (const a of ['auth.login:fail', 'auth.login:locked', 'auth.mfa_enable:ok', 'auth.login:ok', 'auth.mfa:fail', 'auth.recovery_code_used:ok', 'auth.logout:ok']) {
  assert.ok(actions.has(a), `в журнале нет ${a}`);
}
assert.ok(!JSON.stringify(log.data).includes(VICTIM_PASSWORD), 'пароль не попадает в журнал');
const vLogin = await api('POST', '/api/auth/login', { body: { email: VICTIM_EMAIL, password: VICTIM_PASSWORD }, ip: '10.0.5.1' });
const vOk = await api('POST', '/api/auth/login/mfa', { body: { mfa_token: vLogin.data.mfa_token, code: recovery[1] }, ip: '10.0.5.1' });
const denied = await api('GET', '/api/audit', { token: vOk.data.token });
assert.equal(denied.status, 403, 'журнал доступен только администратору: ' + JSON.stringify([vLogin.status, vOk.status, denied.status, denied.data]));
ok('журнал содержит события входа и недоступен не-администратору');

// 9. Сброс второго фактора администратором завершает сеансы
await api('PATCH', `/api/users/${victim.id}`, { token: adminToken, body: { reset_mfa: true, unlock: true } });
assert.equal((await api('GET', '/api/auth/me', { token: vOk.data.token })).status, 401);
const plain = await api('POST', '/api/auth/login', { body: { email: VICTIM_EMAIL, password: VICTIM_PASSWORD }, ip: '10.0.6.1' });
assert.ok(plain.data.token && !plain.data.mfa_required);
ok('сброс второго фактора администратором');

console.log('Все проверки пройдены');
