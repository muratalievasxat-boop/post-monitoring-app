import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  hotp, verifyTotp, base32Encode, base32Decode, generateSecret,
  encryptSecret, decryptSecret, generateRecoveryCodes, hashRecoveryCode, currentStep,
} from './totp.js';

process.env.JWT_SECRET ||= 'x'.repeat(40);

// Контрольные значения RFC 6238, приложение B (SHA-1, 8 цифр).
const RFC_KEY = Buffer.from('12345678901234567890');
test('RFC 6238 контрольные значения', () => {
  const vectors = [[59, '94287082'], [1111111109, '07081804'], [1111111111, '14050471'],
    [1234567890, '89005924'], [2000000000, '69279037'], [20000000000, '65353130']];
  for (const [t, code] of vectors) assert.equal(hotp(RFC_KEY, Math.floor(t / 30), 8), code);
});

test('base32 туда и обратно', () => {
  const s = generateSecret();
  assert.equal(s.length, 32);
  assert.equal(base32Encode(base32Decode(s)), s);
  assert.equal(base32Encode(RFC_KEY), 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
});

test('проверка кода: окно, повтор, неверный формат', () => {
  const s = generateSecret();
  const now = Date.now();
  const step = currentStep(now);
  const code = hotp(base32Decode(s), step);
  assert.equal(verifyTotp(s, code, { nowMs: now }), step);
  assert.equal(verifyTotp(s, code, { nowMs: now + 30_000 }), step, 'допуск на один шаг');
  assert.equal(verifyTotp(s, code, { nowMs: now + 95_000 }), null, 'старый код отвергается');
  assert.equal(verifyTotp(s, code, { nowMs: now, lastStep: step }), null, 'повторное использование отвергается');
  assert.equal(verifyTotp(s, 'abc123', { nowMs: now }), null);
  assert.equal(verifyTotp(s, '', { nowMs: now }), null);
});

test('шифрование секрета', () => {
  const s = generateSecret();
  const enc = encryptSecret(s);
  assert.notEqual(enc, s);
  assert.ok(!enc.includes(s));
  assert.equal(decryptSecret(enc), s);
  const parts = enc.split(':');
  parts[3] = Buffer.from('tampered').toString('base64');
  assert.throws(() => decryptSecret(parts.join(':')));
});

test('резервные коды', () => {
  const codes = generateRecoveryCodes();
  assert.equal(codes.length, 10);
  assert.equal(new Set(codes).size, 10);
  for (const c of codes) assert.match(c, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal(hashRecoveryCode(codes[0]), hashRecoveryCode(codes[0].toLowerCase().replace('-', ' ')));
});
