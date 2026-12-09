import { randomBytes, randomInt } from 'crypto';

// Пароли, опубликованные в открытой истории репозитория. Учетные записи с ними
// отключаются при старте сервера.
export const LEAKED_PASSWORDS = ['Admin123', 'Test123'];

// Частые пароли и шаблоны, которые подбираются первыми.
const WEAK_PATTERNS = [/^(.)\1+$/, /^(?:0123456789|1234567890|qwertyuiop|йцукенгшщз)/i, /^(?:password|пароль|admin|qwerty)\d*$/i];

export function validatePassword(pw, { email } = {}) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Пароль должен быть не короче 10 символов';
  if (pw.length > 128) return 'Пароль должен быть не длиннее 128 символов';
  if (!/[A-Za-zА-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/.test(pw) || !/\d/.test(pw)) return 'Пароль должен содержать буквы и цифры';
  if (LEAKED_PASSWORDS.some(p => p.toLowerCase() === pw.toLowerCase())) return 'Этот пароль запрещен';
  if (WEAK_PATTERNS.some(re => re.test(pw))) return 'Пароль слишком простой';
  const local = String(email || '').split('@')[0].toLowerCase();
  if (local.length >= 4 && pw.toLowerCase().includes(local)) return 'Пароль не должен содержать имя учетной записи';
  return null;
}

// Временный пароль: 12 символов без похожих букв, гарантированно с цифрой.
export function generateTempPassword() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let s = '';
  for (let i = 0; i < 11; i++) s += alphabet[randomInt(alphabet.length)];
  return s + String(randomInt(2, 10));
}

export { randomBytes };
