import { randomBytes, randomInt } from 'crypto';

// Пароли, опубликованные в открытой истории репозитория. Учетные записи с ними
// отключаются при старте сервера.
export const LEAKED_PASSWORDS = ['Admin123', 'Test123'];

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) return 'Пароль должен быть не короче 10 символов';
  if (!/[A-Za-zА-Яа-я]/.test(pw) || !/\d/.test(pw)) return 'Пароль должен содержать буквы и цифры';
  if (LEAKED_PASSWORDS.some(p => p.toLowerCase() === pw.toLowerCase())) return 'Этот пароль запрещен';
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
