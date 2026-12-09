// Создает учетные записи 20 территориальных департаментов (роль td).
// Каждой записи выдается свой случайный временный пароль, который нужно
// сменить при первом входе. Пароли в код и в журнал не попадают: они
// записываются только в файл secrets/td-accounts-<дата>.csv (каталог в .gitignore).
//
// Запуск:  TD_EMAIL_DOMAIN=example.kz node backend/scripts/seed-td-users.js [--reset]
//   --reset  выдать новые временные пароли и уже существующим записям ТД.
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { config } from 'dotenv';
import { mkdirSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { TD_LIST } from '../src/lib/tdList.js';
import { generateTempPassword } from '../src/lib/password.js';

config();
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
config({ path: join(ROOT, '.env') });

if (!process.env.DATABASE_URL) { console.error('ERROR: DATABASE_URL не задан'); process.exit(1); }
const DOMAIN = process.env.TD_EMAIL_DOMAIN;
if (!DOMAIN) { console.error('ERROR: задайте TD_EMAIL_DOMAIN (домен адресов учетных записей ТД)'); process.exit(1); }
const RESET = process.argv.includes('--reset');

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });

async function main() {
  const rows = [['email', 'td_name', 'temp_password', 'action']];
  for (let i = 0; i < TD_LIST.length; i++) {
    const td_name = TD_LIST[i];
    const email = `td-${i + 1}@${DOMAIN}`.toLowerCase();
    const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email]);
    if (existing.rowCount > 0 && !RESET) { console.log(`SKIP  ${email}`); continue; }
    const password = generateTempPassword();
    const hash = await bcrypt.hash(password, 12);
    if (existing.rowCount > 0) {
      await pool.query(
        `UPDATE users SET password_hash = $1, must_change_password = true, is_active = true,
                password_changed_at = date_trunc('second', now()) WHERE id = $2`,
        [hash, existing.rows[0].id]
      );
      rows.push([email, td_name, password, 'reset']);
      console.log(`RESET ${email}  →  ${td_name}`);
    } else {
      await pool.query(
        `INSERT INTO users (email, password_hash, name, role, td_name, must_change_password)
         VALUES ($1, $2, $3, 'td', $4, true)`,
        [email, hash, td_name, td_name]
      );
      rows.push([email, td_name, password, 'created']);
      console.log(`OK    ${email}  →  ${td_name}`);
    }
  }
  if (rows.length > 1) {
    const dir = join(ROOT, 'secrets');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = join(dir, `td-accounts-${new Date().toISOString().slice(0, 10)}.csv`);
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n';
    writeFileSync(file, '﻿' + csv, { mode: 0o600 });
    console.log(`\nВременные пароли записаны в ${file}. Передайте их адресатам и удалите файл.`);
  }
  console.log(`Обработано: ${rows.length - 1} из ${TD_LIST.length}`);
  await pool.end();
}

main().catch(e => { console.error(e.message); process.exit(1); });
