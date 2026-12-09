import test from 'node:test';
import assert from 'node:assert/strict';
import { makeRng, generateRegistry, generateMio, generateCases, DEMO_ORGS } from './demoData.js';
import { REGIONS } from '../lib/mioSchema.js';

const now = new Date('2026-12-09T00:00:00Z');
const r = makeRng(20261209);
const registry = generateRegistry(r, now);
const mio = generateMio(r, now);
const cases = generateCases(r, now);

test('объемы данных', () => {
  assert.equal(registry.length, 300);
  assert.ok(mio.length >= 20 * 14);
  assert.deepEqual([...new Set(mio.map(m => m.region))].sort(), [...REGIONS].sort());
  assert.ok(cases.length > 30);
});

test('генерация детерминирована', () => {
  const r2 = makeRng(20261209);
  assert.deepEqual(generateRegistry(r2, now).map(x => x.proposal_text), registry.map(x => x.proposal_text));
});

test('организации только условные', () => {
  for (const rec of [...registry, ...mio]) {
    for (const org of [rec.responsible.primary, ...rec.responsible.co]) assert.match(org, /^Условн/i, org);
  }
  for (const [name] of DEMO_ORGS) assert.match(name, /^Условн/);
});

test('нет реальных органов и устаревших статусов', () => {
  const text = JSON.stringify([registry, mio, cases]);
  assert.doesNotMatch(text, /акимат|аким[ао]в|АДГС|министерство (финансов|юстиции|здравоохранения) Республики/i);
  const statuses = new Set(registry.map(x => x.status_normalized));
  for (const s of statuses) assert.ok(['В работе', 'Исполнено', 'Не поддерживается', 'Для снятия с контроля'].includes(s), s);
});

test('сроки: есть просроченные и будущие, разбор согласован', () => {
  const today = '2026-12-09';
  const active = registry.filter(x => x.status_normalized === 'В работе' && x.due_sort_key);
  assert.ok(active.some(x => x.due_sort_key < today));
  assert.ok(active.some(x => x.due_sort_key > today));
  for (const x of [...registry, ...mio]) {
    if (x.due_parse_failed) assert.equal(x.due_sort_key, null);
    else assert.match(x.due_sort_key, /^\d{4}-\d{2}-\d{2}$/);
  }
});

test('нумерация МИО внутри региона с 1', () => {
  for (const region of REGIONS) {
    const nos = mio.filter(m => m.region === region).map(m => m.mio_no);
    assert.deepEqual(nos, nos.map((_, i) => i + 1));
  }
});
