// Сходимость цифр эффектов с реестром на настоящей базе PostgreSQL.
// Запускается, если задан TEST_DATABASE_URL (в CI это служебная база); создает и удаляет свою базу.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const URL_BASE = process.env.TEST_DATABASE_URL;
const DB = `fx_test_${process.pid}`;
const skip = !URL_BASE && 'TEST_DATABASE_URL не задан';

let mod = {};
let admin;

before(async () => {
  if (skip) return;
  admin = new pg.Client({ connectionString: URL_BASE });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${DB}`);
  const u = new URL(URL_BASE);
  u.pathname = `/${DB}`;
  process.env.DATABASE_URL = u.toString();
  const { pool } = await import('../pool.js');
  await pool.query(`
    CREATE TABLE recommendations (
      id serial PRIMARY KEY, seq_no integer, mio_no integer, section text NOT NULL DEFAULT 'registry', region text,
      record_type_normalized text, cycle text, sphere_normalized text, proposal_text text, responsible_org text,
      due_raw text, due_sort_key date, due_parse_failed boolean, status_normalized text, closure_status text);
    CREATE VIEW registry_recommendations AS SELECT * FROM recommendations WHERE section = 'registry';
    CREATE VIEW mio_recommendations AS SELECT * FROM recommendations WHERE section = 'mio';
    INSERT INTO recommendations (seq_no, section, region, mio_no, cycle, proposal_text, responsible_org, status_normalized) VALUES
      (1, 'registry', NULL, NULL, 'I', 'Сократить штат управления', 'МНЭ', 'Исполнено'),
      (2, 'registry', NULL, NULL, 'I', 'Отменить справку', 'МЦРИАП', 'В работе'),
      (3, 'registry', NULL, NULL, 'II', 'Без строки в файле эффектов', 'МФ', 'В работе'),
      (4, 'registry', NULL, NULL, 'II', 'Есть строка, эффекта нет', 'МФ', 'Не поддерживается'),
      (1200, 'mio', 'Жамбылская область', NULL, 'VII', 'Передать колледжи в конкурентную среду', 'Акимат Жамбылской области', 'В работе'),
      (NULL, 'mio', 'город Астана', 1, NULL, 'Объединить отдел социальной защиты и отдел занятости акимата', 'Акимат', 'Исполнено'),
      (NULL, 'mio', 'город Астана', 2, NULL, 'Ремонт дорог в районе', 'Акимат', 'В работе'),
      (NULL, 'archived', 'город Астана', NULL, NULL, 'Объединить отдел социальной защиты и отдел занятости акимата', 'Акимат', 'В работе');
  `);
  const effects = await import('../../lib/effects.js');
  const row = (o) => ({ cycle: 'I', nature: 'заявленный', kind_key: 'none', value_norm: null, ...o });
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await effects.replaceEffects(c, [
      row({ section: 'registry', seq_no: 1, rec_key: '1', type_raw: 'Сокращение штата', value: 5, value_norm: 5, kind_key: 'staff', analysis_part: 'Кадры' }),
      row({ section: 'registry', seq_no: 2, rec_key: '2', nature: 'охват', kind_key: 'scale', value: 1000, value_norm: 1000, analysis_part: 'Госуслуги' }),
      row({ section: 'registry', seq_no: 4, rec_key: '4', cycle: 'II', nature: 'нет', analysis_part: 'НПА' }),
      row({ section: 'registry', seq_no: 1200, rec_key: '1200', cycle: 'VII', type_raw: 'Экономия бюджета', value: 70, value_norm: 70, kind_key: 'budget_year', unit_raw: 'млн тенге в год' }),
      row({ section: 'registry', seq_no: 7777, rec_key: '7777', type_raw: 'Сокращение штата', value: 9, value_norm: 9, kind_key: 'staff' }),
      row({ section: 'mio', seq_no: null, rec_key: '113001', cycle: 'МИО', doc_name: 'ТД 01.docx', list_no: '1', kind_key: 'staff', value: 2, value_norm: 2,
        rec_text: 'Рассмотреть возможность объединить отдел социальной защиты и отдел занятости акимата' }),
    ]);
    await c.query('COMMIT');
  } finally { c.release(); }
  mod = { pool, effects, q: await import('./effects.js'), recs: await import('./recommendations.js') };
});

after(async () => {
  if (skip) return;
  await mod.pool?.end();
  await admin.query(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
  await admin.end();
});

test('итоги страницы «Эффекты» считаются от реестра', { skip }, async () => {
  const cov = await mod.q.getEffectsCoverage();
  assert.equal(cov.available, true);
  const { rows: [{ n }] } = await mod.pool.query('SELECT count(*)::int AS n FROM registry_recommendations');
  // Всего = записи реестра центра, а не строки файла: Жамбыл (1200) и П/п 7777, которого нет в реестре, не входят.
  assert.equal(cov.totals.total, n);
  assert.equal(cov.totals.with_effect, 2);
  assert.equal(cov.totals.with_sum, 1);
  assert.equal(cov.by_cycle.reduce((a, c) => a + c.total, 0), cov.totals.total);
  // Регионы: Жамбыл по П/п и Астана по номеру плана; архив не считается.
  assert.equal(cov.regions.totals.total, 3);
  assert.equal(cov.regions.totals.with_effect, 2);
});

test('Обзор и список эффектов не берут эффекты областей и П/п вне реестра', { skip }, async () => {
  const list = await mod.q.listEffects({ limit: 100 });
  assert.deepEqual([...new Set(list.rows.map(r => r.seq_no))].sort((a, b) => a - b), [1, 2]);
  const ov = await mod.q.getEffectsOverview();
  assert.equal(ov.kinds.staff.done.value, 5);
  assert.equal(ov.kinds.budget_year.work.n, 0);
});

test('колонка и фильтр «Эффект» в Реестре и в списке области', { skip }, async () => {
  const reg = await mod.recs.listRecommendations({ effect: 'any', limit: 50 });
  assert.deepEqual(reg.items.map(x => x.seq_no), [1, 2]);
  assert.equal(reg.items[0].effect.kind, 'staff');
  const mio = await mod.recs.listRecommendations({ section: 'mio', effect: 'any', limit: 50 });
  assert.equal(mio.total, 2);
  const all = await mod.recs.listRecommendations({ section: 'mio', region: 'город Астана', limit: 50 });
  assert.equal(all.items.find(x => x.mio_no === 1).effect.kind, 'staff');
  assert.equal(all.items.find(x => x.mio_no === 2).effect, null);
});

test('фильтр по виду эффекта в Реестре: только этот вид, он же в колонке', { skip }, async () => {
  const staff = await mod.recs.listRecommendations({ effect: 'staff', limit: 50 });
  assert.deepEqual(staff.items.map(x => x.seq_no), [1]);
  assert.equal(staff.items[0].effect.kind, 'staff');
  const scale = await mod.recs.listRecommendations({ effect: 'scale', status: 'В работе', limit: 50 });
  assert.deepEqual(scale.items.map(x => x.seq_no), [2]);
  assert.equal(scale.items[0].effect.kind, 'scale');
});

test('сверка в проверке загрузки', { skip }, async () => {
  const { summarizeEffects } = await import('../../lib/effectsImport.js');
  const { rows } = await mod.pool.query('SELECT * FROM recommendation_effects');
  const s = await summarizeEffects(mod.pool, rows);
  const c = s.reconcile.center;
  assert.equal(c.registry_total, 4);
  assert.equal(c.linked + c.without_line.length, c.registry_total);
  assert.deepEqual(c.not_found, [7777]);
  assert.equal(c.to_regions, 1);
  assert.equal(s.reconcile.mio.linked, 1);
});
