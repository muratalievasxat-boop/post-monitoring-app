// Демо-режим: закрытая копия сервиса с условными данными для внешнего UX-аудита.
//
// Включается переменной DEMO_MODE=1. В демо-режиме:
//  - при первом старте на ПУСТОЙ базе создаются таблицы и условные данные;
//  - если в базе уже есть записи без отметки демо, сервер не запускается
//    (защита от случайного подключения к рабочей базе);
//  - учетные записи демо получают пароли из переменных окружения DEMO_PASSWORD_*;
//  - все изменения через API запрещены (только просмотр), если не задан DEMO_ALLOW_WRITES=1;
//  - интерфейс показывает пометку «Демо, данные условные».

import bcrypt from 'bcryptjs';
import { randomBytes } from 'crypto';
import {
  makeRng, generateRegistry, generateMio, generateCases,
  CASE_COMMENT_TEXTS, TD_SUMMARY_TEXTS,
} from './demoData.js';
import { TD_LIST } from '../lib/tdList.js';
import { effectsTableExists, replaceEffects, insertEffects, classifyEffect, parseTermPair } from '../lib/effects.js';
import { linkEffects, effectsTablePresent } from '../lib/effectsLink.js';

export const DEMO_MODE = ['1', 'true', 'yes'].includes(String(process.env.DEMO_MODE || '').toLowerCase());
export const DEMO_READONLY = DEMO_MODE && !['1', 'true', 'yes'].includes(String(process.env.DEMO_ALLOW_WRITES || '').toLowerCase());

export const DEMO_DOMAIN = 'demo.test';

// Учетная запись создается всегда, а включается, только если задан ее пароль.
export const DEMO_ACCOUNTS = [
  { env: 'DEMO_PASSWORD_AUDIT', email: `audit@${DEMO_DOMAIN}`, name: 'Аудитор интерфейса (полный просмотр)', role: 'admin' },
  { env: 'DEMO_PASSWORD_MONITOR', email: `monitor@${DEMO_DOMAIN}`, name: 'Демо: мониторинг исполнения', role: 'monitor' },
  { env: 'DEMO_PASSWORD_VIEWER', email: `viewer@${DEMO_DOMAIN}`, name: 'Демо: наблюдатель', role: 'viewer' },
  { env: 'DEMO_PASSWORD_TD', email: `td@${DEMO_DOMAIN}`, name: 'Демо: сотрудник ТД', role: 'td', td_name: 'Акмолинская область' },
];

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Вызывается из authMiddleware после проверки пользователя.
// Исключение: отзыв об интерфейсе (POST /api/feedback) не меняет демо-данные.
export function demoWriteBlocked(req) {
  if (req.method === 'POST' && (req.originalUrl || '').replace(/\?.*$/, '') === '/api/feedback') return false;
  return DEMO_READONLY && !READ_METHODS.has(req.method);
}

export const DEMO_WRITE_ERROR = 'Демо-версия: изменения отключены, данные условные';

async function tableExists(db, name) {
  const { rows } = await db.query('SELECT to_regclass($1) AS t', [name]);
  return !!rows[0].t;
}

async function isSeeded(db) {
  if (!(await tableExists(db, 'public.app_settings'))) return false;
  const { rows } = await db.query("SELECT value FROM app_settings WHERE key = 'demo_seeded'");
  return !!rows[0];
}

// Проверка до любых миграций: демо-режим допускается только на пустой базе
// или на базе, которую ранее заполнил сам демо-режим.
export async function assertDemoDatabase(db) {
  if (await isSeeded(db)) return 'seeded';
  for (const t of ['public.recommendations', 'public.users', 'public.cases']) {
    if (await tableExists(db, t)) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${t}`);
      if (rows[0].n > 0) {
        throw new Error(`DEMO_MODE включен, но в таблице ${t} уже есть ${rows[0].n} записей без отметки демо. ` +
          'Похоже на рабочую базу: демо-режим подключается только к новой пустой базе.');
      }
    }
  }
  return 'empty';
}

// Базовые таблицы, которые на рабочей базе созданы скриптами sql/*.sql.
export async function prepareDemoSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS recommendations (
      id serial PRIMARY KEY, seq_no integer, record_type_raw text, record_type_normalized text,
      cycle text, sphere_raw text, sphere_normalized text, proposal_text text NOT NULL,
      responsible_org text, interested_orgs text, completion_form text, due_raw text,
      status_raw text, status_normalized text, status_group text, position_2024_2025 text,
      position_2026 text, adgs_position text, case_note text, status_updated_at timestamptz,
      source_row_no integer, source_file_name text, source_sheet_name text, quality_flag text,
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
      due_sort_key date, due_parse_failed boolean DEFAULT false
    )`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS recommendation_responsible (
      id serial PRIMARY KEY,
      record_id integer NOT NULL REFERENCES recommendations(id) ON DELETE CASCADE,
      org_name text NOT NULL,
      role text NOT NULL CHECK (role IN ('primary', 'co')),
      UNIQUE (record_id, role, org_name)
    )`);
  await db.query('CREATE INDEX IF NOT EXISTS idx_rec_resp_record_id ON recommendation_responsible(record_id)');
  await db.query(`CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT now())`);
}

const randomHash = () => bcrypt.hash(randomBytes(24).toString('base64'), 10);

async function insertRecommendation(client, rec) {
  const { rows } = await client.query(`
    INSERT INTO recommendations (seq_no, record_type_raw, record_type_normalized, cycle, sphere_raw,
      sphere_normalized, proposal_text, responsible_org, interested_orgs, completion_form, due_raw,
      due_sort_key, due_parse_failed, status_raw, status_normalized, status_group, position_2024_2025,
      position_2026, adgs_position, case_note, status_updated_at, source_file_name, source_sheet_name,
      source_row_no, section, region, mio_no, created_at, updated_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,
      'Демо: условные данные.xlsx', $22, $23, $24, $25, $26, now() - interval '400 days', $21)
    RETURNING id`, [
    rec.seq_no, rec.record_type_raw, rec.record_type_normalized, rec.cycle, rec.sphere_raw,
    rec.sphere_normalized, rec.proposal_text, rec.responsible_org, rec.interested_orgs,
    rec.completion_form, rec.due_raw, rec.due_sort_key, rec.due_parse_failed, rec.status_raw,
    rec.status_normalized, rec.status_group, rec.position_2024_2025, rec.position_2026,
    rec.adgs_position, rec.case_note, rec.status_updated_at,
    rec.section === 'mio' ? rec.region : 'перечень', rec.seq_no ?? rec.mio_no,
    rec.section, rec.region, rec.mio_no,
  ]);
  const id = rows[0].id;
  await client.query(
    "INSERT INTO recommendation_responsible (record_id, org_name, role) VALUES ($1, $2, 'primary')",
    [id, rec.responsible.primary]);
  for (const co of rec.responsible.co) {
    await client.query(
      "INSERT INTO recommendation_responsible (record_id, org_name, role) VALUES ($1, $2, 'co') ON CONFLICT DO NOTHING",
      [id, co]);
  }
  return id;
}

// Заполняет пустую базу условными данными. Выполняется после миграций main.js,
// когда уже есть колонки section/region/mio_no, таблицы users, cases и т.д.
export async function seedDemoData(pool, { now = new Date(), log = console.log } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const r = makeRng(20261209);
    const registry = generateRegistry(r, now);
    const mio = generateMio(r, now);
    const cases = generateCases(r, now);

    // Пользователи: демо-учетные записи и вымышленные авторы кейсов (отключены, войти нельзя).
    const userIds = {};
    for (const a of DEMO_ACCOUNTS) {
      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, name, role, td_name, is_active, must_change_password, password_changed_at)
         VALUES ($1, $2, $3, $4, $5, false, false, date_trunc('second', now())) RETURNING id`,
        [a.email, await randomHash(), a.name, a.role, a.td_name || null]);
      userIds[a.email] = rows[0].id;
    }
    const authorHash = await randomHash();
    const tdAuthors = [];
    for (let i = 0; i < TD_LIST.length; i++) {
      const { rows } = await client.query(
        `INSERT INTO users (email, password_hash, name, role, td_name, is_active, must_change_password, password_changed_at)
         VALUES ($1, $2, $3, 'td', $4, false, false, date_trunc('second', now())) RETURNING id`,
        [`td-${String(i + 1).padStart(2, '0')}@${DEMO_DOMAIN}`, authorHash, `Условный сотрудник ТД № ${i + 1}`, TD_LIST[i]]);
      tdAuthors.push(rows[0].id);
    }
    const { rows: [{ id: analystId }] } = await client.query(
      `INSERT INTO users (email, password_hash, name, role, is_active, must_change_password, password_changed_at)
       VALUES ($1, $2, 'Условный аналитик', 'analyst', false, false, date_trunc('second', now())) RETURNING id`,
      [`analyst@${DEMO_DOMAIN}`, authorHash]);

    // Реестр и раздел МИО.
    let historyCount = 0;
    for (const rec of [...registry, ...mio]) {
      const id = await insertRecommendation(client, rec);
      const ageDays = (now - rec.status_updated_at) / 86400000;
      if (rec.status_normalized === 'Исполнено' && ageDays < 90) {
        await client.query(
          'INSERT INTO status_history (record_id, old_status, new_status, comment, changed_at) VALUES ($1, $2, $3, $4, $5)',
          [id, 'В работе', 'Исполнено', 'Условный пример: подтверждающий документ получен.', rec.status_updated_at]);
        historyCount++;
      } else if (rec.status_normalized === 'В работе' && ageDays < 90 && historyCount % 3 === 0) {
        await client.query(
          'INSERT INTO status_history (record_id, old_status, new_status, comment, changed_at) VALUES ($1, $2, $3, $4, $5)',
          [id, 'Не поддерживается', 'В работе', 'Условный пример: позиция пересмотрена.', rec.status_updated_at]);
        historyCount++;
      }
    }

    // Кейсы ТД.
    const { rows: cats } = await client.query('SELECT id FROM case_categories ORDER BY sort_order');
    const { rows: cycles } = await client.query('SELECT id, name FROM case_cycles');
    const cycleId = Object.fromEntries(cycles.map(c => [c.name, c.id]));
    const demoTdName = DEMO_ACCOUNTS.find(a => a.role === 'td').td_name;
    let commentCount = 0;
    for (const c of cases) {
      const author = c.td_name === demoTdName ? userIds[`td@${DEMO_DOMAIN}`] : tdAuthors[c.td_index];
      const { rows: [{ id }] } = await client.query(
        `INSERT INTO cases (title, sphere, problem, problem_description, solution, npa_refs, measurable_effect,
           td_name, submitted_by, status, analyst_comment, category_id, cycle_id, due_date, created_at, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$15) RETURNING id`,
        [c.title, c.sphere, c.problem, c.problem_description, c.solution, c.npa_refs,
          c.measurable_effect ? JSON.stringify(c.measurable_effect) : null, c.td_name, author, c.status,
          c.analyst_comment, cats[c.category_index % cats.length]?.id ?? null,
          cycleId[c.cycle_name] ?? null, c.due_date, c.created_at]);
      for (let k = 0; k < c.comments; k++) {
        await client.query(
          'INSERT INTO case_comments (case_id, user_id, text, created_at) VALUES ($1, $2, $3, $4)',
          [id, k % 2 ? author : analystId, CASE_COMMENT_TEXTS[(id + k) % CASE_COMMENT_TEXTS.length],
            new Date(c.created_at.getTime() + (k + 1) * 86400000)]);
        commentCount++;
      }
    }
    for (let i = 0; i < 3; i++) {
      await client.query('INSERT INTO td_summaries (td_name, summary) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [TD_LIST[i * 5], TD_SUMMARY_TEXTS[i]]);
    }

    await client.query(
      "INSERT INTO app_settings (key, value) VALUES ('demo_seeded', $1)", [now.toISOString()]);
    const resetCode = String(process.env.DEMO_RESET_CODE || '').trim();
    if (resetCode) await client.query("INSERT INTO app_settings (key, value) VALUES ('demo_reset_code', $1)", [resetCode]);
    await client.query('COMMIT');
    log(`[demo] условные данные созданы: реестр ${registry.length}, МИО ${mio.length}, кейсы ${cases.length}, ` +
      `комментарии ${commentCount}, история статусов ${historyCount}`);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Пароли демо-учетных записей берутся из окружения при каждом старте.
// Нет переменной: учетная запись отключена. Пароли в журнал не выводятся.
export async function syncDemoAccounts(db, { log = console.log } = {}) {
  const enabled = [];
  for (const a of DEMO_ACCOUNTS) {
    const pw = process.env[a.env];
    const { rows } = await db.query('SELECT id, password_hash, is_active FROM users WHERE email = $1', [a.email]);
    if (!rows[0]) continue;
    if (!pw) {
      if (rows[0].is_active) await db.query('UPDATE users SET is_active = false WHERE id = $1', [rows[0].id]);
      continue;
    }
    if (!(await bcrypt.compare(pw, rows[0].password_hash)) || !rows[0].is_active) {
      await db.query(
        `UPDATE users SET password_hash = $1, is_active = true, must_change_password = false,
           password_changed_at = date_trunc('second', now()) WHERE id = $2`,
        [await bcrypt.hash(pw, 12), rows[0].id]);
    }
    enabled.push(`${a.email} (${a.role})`);
  }
  log(`[demo] включенные учетные записи: ${enabled.join(', ') || 'нет (задайте DEMO_PASSWORD_*)'}`);
}

// Порядок вызова из main.js: assert и prepare до миграций, seed и sync после.
export async function demoBeforeMigrations(pool) {
  let state = await assertDemoDatabase(pool);
  // Пересоздание данных: новое значение DEMO_RESET_CODE очищает демо-базу один раз.
  // Срабатывает только на базе с отметкой демо (проверено выше).
  const resetCode = String(process.env.DEMO_RESET_CODE || '').trim();
  if (state === 'seeded' && resetCode) {
    const { rows } = await pool.query("SELECT value FROM app_settings WHERE key = 'demo_reset_code'");
    if (rows[0]?.value !== resetCode) {
      console.log('[demo] DEMO_RESET_CODE: демо-база очищается и будет заполнена заново');
      await pool.query('DROP SCHEMA public CASCADE');
      await pool.query('CREATE SCHEMA public');
      state = 'empty';
    }
  }
  await prepareDemoSchema(pool);
  return state;
}

export async function demoAfterMigrations(pool, state) {
  if (state === 'empty') await seedDemoData(pool);
  await seedDemoEffects(pool);
  await seedDemoMioEffects(pool);
  await syncDemoAccounts(pool);
}

// Условные эффекты рекомендаций для демо (Обзор и страница «Эффекты»).
// Создаются один раз: если таблицы эффектов нет или она пуста. Значения и тексты вымышленные.
export async function seedDemoEffects(pool, { log = console.log } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (await effectsTableExists(client)) {
      const { rows: [{ n }] } = await client.query('SELECT count(*)::int AS n FROM recommendation_effects');
      if (n > 0) { await client.query('COMMIT'); return; }
    }
    const r = makeRng(20261210);
    const { rows: reg } = await client.query(
      "SELECT seq_no, cycle FROM recommendations WHERE section = 'registry' AND seq_no IS NOT NULL ORDER BY seq_no");
    const PARTS = ['Кадры', 'Госуслуги', 'НПА', 'Мониторинг'];
    const KINDS = [
      () => ({ type: 'Экономия бюджета', value: r.int(5, 900), unit: 'млн тенге в год' }),
      () => ({ type: 'Снятые издержки', value: r.int(100, 4000), unit: 'млн тенге (разово)' }),
      () => ({ type: 'Сокращение штата', value: r.int(1, 60), unit: 'штатных единиц' }),
      () => { const b = r.pick([10, 15, 20, 30]); const a = Math.max(1, Math.round(b * r.pick([0.2, 0.3, 0.5]))); return { type: 'Сокращение срока', value: b - a, unit: 'рабочих дней', formula: `${b} − ${a}` }; },
      () => ({ type: 'Снятые документы', value: r.int(1, 4), unit: 'документа на заявку' }),
      () => ({ type: 'Снятые посещения ЦОН', value: r.int(2000, 90000), unit: 'обращений в год' }),
      () => ({ type: 'Трудозатраты услугодателя', value: r.int(200, 4000), unit: 'часов в год' }),
      () => ({ type: 'Экономия времени заявителей', value: r.int(20000, 900000), unit: 'часов в год' }),
      () => ({ type: 'Автоматизация отчетности', value: r.int(3, 20), unit: 'видов отчетов' }),
    ];
    const rows = [];
    for (const x of reg) {
      const part = r.pick(PARTS);
      const base = { section: 'registry', seq_no: x.seq_no, rec_key: String(x.seq_no), cycle: x.cycle, analysis_part: part,
        rec_text: 'Условная рекомендация демо-копии.', short_title: `Условная рекомендация № ${x.seq_no}`, doc_name: 'Условный анализ' };
      const roll = r.int(1, 100);
      if (roll > 30) { rows.push({ ...base, nature: roll > 40 ? 'нет' : 'охват', type_raw: roll > 40 ? null : 'Охват', value: roll > 40 ? null : r.int(10, 5000), unit_raw: roll > 40 ? null : 'обращений в год', kind_key: roll > 40 ? 'none' : 'scale' }); continue; }
      const k = r.weighted(KINDS.map((f, i) => [f, [18, 6, 16, 22, 12, 8, 8, 3, 7][i]]))();
      const nature = r.chance(0.6) ? 'заявленный' : 'расчетный';
      const cls = classifyEffect({ nature, type: k.type, unit: k.unit, value: k.value });
      const pair = cls.kind_key === 'term' ? parseTermPair(k.formula, k.unit) : null;
      rows.push({ ...base, nature, type_raw: k.type, value: k.value, unit_raw: k.unit, formula: k.formula ?? null,
        source_quote: 'Условный пример: формулировка из анализа.', ...cls, term_before: pair?.before ?? null, term_after: pair?.after ?? null });
    }
    await replaceEffects(client, rows);
    await client.query('COMMIT');
    log(`[demo] условные эффекты созданы: ${rows.length}`);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

// Условные эффекты областей для демо: строки «как из заключения ТД» по записям списков областей.
// Добавляются один раз, если в таблице эффектов еще нет строк МИО; затем связи пересчитываются.
export async function seedDemoMioEffects(pool, { log = console.log } = {}) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    if (!(await effectsTablePresent(client))) { await client.query('COMMIT'); return; }
    const { rows: [{ n }] } = await client.query(`SELECT count(*)::int AS n FROM recommendation_effects WHERE section = 'mio'`);
    if (n > 0) { await client.query('COMMIT'); return; }
    const r = makeRng(20261211);
    const { rows: mio } = await client.query(
      `SELECT id, region, mio_no, proposal_text FROM recommendations WHERE section = 'mio' AND mio_no IS NOT NULL ORDER BY region, mio_no`);
    const KINDS = [
      () => ({ type: 'Сокращение штата', value: r.int(1, 8), unit: 'штатных единиц' }),
      () => ({ type: 'Экономия бюджета', value: r.int(5, 300), unit: 'млн тенге в год' }),
      () => ({ type: 'Снятые документы', value: r.int(1, 3), unit: 'документа на заявку' }),
      () => { const b = r.pick([10, 15, 20]); const a = Math.max(1, Math.round(b * 0.5)); return { type: 'Сокращение срока', value: b - a, unit: 'рабочих дней', formula: `${b} − ${a}` }; },
    ];
    const rows = [];
    for (const x of mio) {
      const td = TD_LIST.indexOf(x.region) + 1;
      if (td < 1) continue;
      const doc = x.region === 'город Шымкент' ? 'Шымкент, условное заключение.docx' : `ТД ${String(td).padStart(2, '0')}.docx`;
      const base = { section: 'mio', seq_no: null, rec_key: String(100000 + td * 1000 + x.mio_no), cycle: 'МИО', doc_name: doc,
        list_no: String(x.mio_no), analysis_part: r.pick(['Кадры', 'Госуслуги', 'НПА']), rec_text: x.proposal_text,
        short_title: null, source_quote: 'Условный пример: формулировка из заключения ТД.' };
      const roll = r.int(1, 100);
      if (roll > 35) { rows.push({ ...base, nature: 'нет', kind_key: 'none' }); continue; }
      const k = r.pick(KINDS)();
      const cls = classifyEffect({ nature: 'заявленный', type: k.type, unit: k.unit, value: k.value });
      const pair = cls.kind_key === 'term' ? parseTermPair(k.formula, k.unit) : null;
      rows.push({ ...base, nature: 'заявленный', type_raw: k.type, value: k.value, unit_raw: k.unit, formula: k.formula ?? null,
        ...cls, term_before: pair?.before ?? null, term_after: pair?.after ?? null });
    }
    if (rows.length) {
      await insertEffects(client, rows);
      await linkEffects(client);
    }
    await client.query('COMMIT');
    log(`[demo] условные эффекты областей созданы: ${rows.length}`);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
