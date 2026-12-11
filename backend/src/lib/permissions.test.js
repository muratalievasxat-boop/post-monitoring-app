import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  canWrite, inScope, normalizeStatus, statusChangeMode, sanitizeScope, ROLES, READERS, EDITORS, MANAGERS,
} from './permissions.js';

const admin = { role: 'admin' };
const head = { role: 'head' };
const exec = { role: 'analyst', scope_regions: ['Акмолинская область'], scope_cycles: ['VII'] };
const execEmpty = { role: 'analyst', scope_regions: [], scope_cycles: [] };
const viewer = { role: 'viewer' };
const monitor = { role: 'monitor' };
const td = { role: 'td', td_name: 'Акмолинская область' };

const mioOwn = { section: 'mio', region: 'Акмолинская область', cycle: 'IX' };
const mioOther = { section: 'mio', region: 'город Алматы', cycle: 'IX' };
const regOwn = { section: 'registry', region: '', cycle: 'VII' };
const regOther = { section: 'registry', region: '', cycle: 'V' };

test('группы ролей', () => {
  assert.deepEqual(MANAGERS, ['admin', 'head']);
  for (const r of EDITORS) assert.ok(READERS.includes(r));
  assert.ok(!READERS.includes('td'));
  assert.ok(ROLES.includes('head'));
});

test('руководитель и администратор меняют любые записи', () => {
  for (const u of [admin, head]) {
    for (const rec of [mioOwn, mioOther, regOwn, regOther]) {
      for (const a of ['status', 'comment', 'attach', 'approve', 'detach']) assert.equal(canWrite(u, a, rec), true, `${u.role} ${a}`);
    }
  }
});

test('закрепление выключено по умолчанию: исполнитель меняет любые записи', () => {
  delete process.env.EXECUTOR_SCOPE;
  for (const a of ['status', 'comment', 'attach']) {
    for (const rec of [mioOwn, mioOther, regOwn, regOther]) assert.equal(canWrite(execEmpty, a, rec), true);
  }
});

test('с EXECUTOR_SCOPE=1 исполнитель работает только в своих регионах и циклах', () => {
  process.env.EXECUTOR_SCOPE = '1';
  for (const a of ['status', 'comment', 'attach']) {
    assert.equal(canWrite(exec, a, mioOwn), true);
    assert.equal(canWrite(exec, a, regOwn), true);
    assert.equal(canWrite(exec, a, mioOther), false);
    assert.equal(canWrite(exec, a, regOther), false);
    assert.equal(canWrite(execEmpty, a, regOwn), false);
  }
  delete process.env.EXECUTOR_SCOPE;
});

test('исполнитель не утверждает закрытие и не удаляет документы', () => {
  assert.equal(canWrite(exec, 'approve', regOwn), false);
  assert.equal(canWrite(exec, 'detach', regOwn), false);
});

test('просмотр, мониторинг и ТД ничего не меняют', () => {
  for (const u of [viewer, monitor, td, null, {}]) {
    for (const a of ['status', 'comment', 'attach', 'approve', 'detach']) assert.equal(canWrite(u, a, regOwn), false);
  }
});

test('закрепление не дает прав другим ролям', () => {
  assert.equal(inScope({ role: 'viewer', scope_cycles: ['VII'] }, regOwn), false);
});

test('статусы только из списка', () => {
  assert.equal(normalizeStatus('исполнено'), 'Исполнено');
  assert.equal(normalizeStatus('  в   работе '), 'В работе');
  assert.equal(normalizeStatus(''), null);
  assert.equal(normalizeStatus('Закрыто навсегда'), undefined);
  assert.equal(normalizeStatus('<script>'), undefined);
});

test('закрытие исполнителем идет через утверждение', () => {
  assert.equal(statusChangeMode(exec, 'Исполнено'), 'request');
  assert.equal(statusChangeMode(exec, 'Для снятия с контроля'), 'request');
  assert.equal(statusChangeMode(exec, 'В работе'), 'apply');
  assert.equal(statusChangeMode(exec, 'Не поддерживается'), 'apply');
  assert.equal(statusChangeMode(head, 'Исполнено'), 'apply');
  assert.equal(statusChangeMode(admin, 'Исполнено'), 'apply');
  assert.equal(statusChangeMode(exec, null), 'none');
});

test('проверка закрепления от администратора', () => {
  assert.deepEqual(sanitizeScope([' VII ', 'VII', '']), ['VII']);
  assert.throws(() => sanitizeScope('VII'));
  assert.throws(() => sanitizeScope(['Марс'], { allowedRegions: ['Акмолинская область'] }));
  assert.throws(() => sanitizeScope(Array.from({ length: 60 }, (_, i) => `c${i}`)));
});

test('руководство (просмотр): читает все, скачивает выгрузки, ничего не меняет', async () => {
  const { DOWNLOADERS, FULL_READERS } = await import('./permissions.js');
  const leader = { role: 'leadership' };
  assert.ok(ROLES.includes('leadership'));
  assert.ok(READERS.includes('leadership'));
  assert.ok(FULL_READERS.includes('leadership'));
  assert.ok(DOWNLOADERS.includes('leadership'));
  assert.ok(!EDITORS.includes('leadership'));
  assert.ok(!MANAGERS.includes('leadership'));
  for (const scope of [undefined, '1']) {
    if (scope) process.env.EXECUTOR_SCOPE = scope; else delete process.env.EXECUTOR_SCOPE;
    for (const rec of [mioOwn, mioOther, regOwn, regOther]) {
      for (const a of ['status', 'comment', 'attach', 'approve', 'detach']) assert.equal(canWrite(leader, a, rec), false, `${a}`);
    }
    assert.equal(inScope(leader, regOwn), false);
  }
  delete process.env.EXECUTOR_SCOPE;
});
