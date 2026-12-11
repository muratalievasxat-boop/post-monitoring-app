// Проверка прав на запущенном сервере (CI: демо-база с разрешенной записью).
// Запуск: BASE_URL=http://localhost:3099 DATABASE_URL=... node backend/scripts/test-permissions.mjs
// Создает тестовые учетные записи прямо в базе (только для тестовой базы:
// скрипт отказывается работать, если в базе нет демо-учеток @demo.test).
import { randomBytes } from 'crypto';
import pg from 'pg';
import bcrypt from 'bcryptjs';

const BASE = process.env.BASE_URL || 'http://localhost:3099';
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const PASS = 'T' + randomBytes(12).toString('hex') + '!a9';

let failed = 0, passed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
}

async function api(token, method, path, body, headers = {}) {
  const opts = { method, headers: { ...headers } };
  if (token) opts.headers.Authorization = `Bearer ${token}`;
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
  const r = await fetch(BASE + path, opts);
  let data = null;
  try { data = await r.json(); } catch { /* файл или пусто */ }
  return { status: r.status, data };
}

async function main() {
  const demo = await db.query(`select count(*)::int as n from users where email like '%@demo.test'`);
  if (!demo.rows[0].n) throw new Error('Не демо-база: тест прав не запускается');

  const hash = await bcrypt.hash(PASS, 4);
  const accounts = {
    admin:   { role: 'admin' },
    head:    { role: 'head' },
    exec:    { role: 'analyst', scope_regions: ['Акмолинская область'], scope_cycles: ['VII'] },
    exec0:   { role: 'analyst' },
    leader:  { role: 'leadership' },
    viewer:  { role: 'viewer' },
    monitor: { role: 'monitor' },
    td:      { role: 'td', td_name: 'Акмолинская область' },
  };
  const tok = {};
  for (const [k, a] of Object.entries(accounts)) {
    const email = `perm-${k}@perm.test`;
    await db.query(
      `insert into users (email, password_hash, name, role, td_name, is_active, must_change_password,
                          password_changed_at, scope_regions, scope_cycles)
       values ($1, $2, $3, $4, $5, true, false, now() - interval '1 minute', $6, $7)
       on conflict (email) do update set password_hash = excluded.password_hash, role = excluded.role,
         td_name = excluded.td_name, is_active = true, must_change_password = false,
         password_changed_at = excluded.password_changed_at, tokens_valid_after = null,
         failed_login_count = 0, locked_until = null,
         scope_regions = excluded.scope_regions, scope_cycles = excluded.scope_cycles`,
      [email, hash, `Тест ${k}`, a.role, a.td_name || null, a.scope_regions || [], a.scope_cycles || []]);
    const r = await api(null, 'POST', '/api/auth/login', { email, password: PASS });
    if (!r.data?.token) throw new Error(`Вход ${k}: ${r.status} ${JSON.stringify(r.data)}`);
    tok[k] = r.data.token;
  }

  // Закрепление исполнителей включается EXECUTOR_SCOPE=1 (по умолчанию выключено).
  const scoped = !!(await api(tok.exec, 'GET', '/api/auth/me')).data?.scope_enabled;
  const forbid = (r) => scoped ? r.status === 403 : r.status === 200;
  const forbid201 = (r) => scoped ? r.status === 403 : r.status === 201;
  console.log(`Закрепление исполнителей: ${scoped ? 'включено' : 'выключено'}`);
  const pick = async (where) => (await db.query(
    `select id from recommendations where ${where} and closure_status is null order by id limit 1`)).rows[0].id;
  const regOwn = await pick(`section = 'registry' and cycle = 'VII' and status_normalized = 'В работе'`);
  const regOwn2 = await pick(`section = 'registry' and cycle = 'VII' and status_normalized = 'В работе' and id <> ${regOwn}`);
  const regOther = await pick(`section = 'registry' and cycle = 'V'`);
  const mioOwn = await pick(`section = 'mio' and region = 'Акмолинская область'`);
  const mioOther = await pick(`section = 'mio' and region = 'город Алматы'`);
  const statusOf = async (id) => (await db.query('select status_normalized, closure_status from recommendations where id = $1', [id])).rows[0];
  const all = Object.keys(tok);
  const expect = async (name, who, method, path, body, want) => {
    for (const k of all) {
      const r = await api(tok[k], method, path, typeof body === 'function' ? body() : body);
      const ok = who.includes(k) ? want.includes(r.status) : [403, 401].includes(r.status);
      check(`${name}: ${k} → ${r.status}`, ok, JSON.stringify(r.data)?.slice(0, 200));
    }
  };

  console.log('Пользователи и администрирование');
  await expect('список пользователей', ['admin'], 'GET', '/api/users', undefined, [200]);
  await expect('создание пользователя', ['admin'], 'POST', '/api/users',
    () => ({ email: `perm-new-${randomBytes(4).toString('hex')}@perm.test`, password: PASS, name: 'Новый', role: 'analyst', scope_cycles: ['VI'] }), [201]);
  check('регистрации без администратора нет', (await api(null, 'POST', '/api/auth/register', { email: 'x@perm.test', password: PASS })).status === 404);
  const badRegion = await api(tok.admin, 'POST', '/api/users', { email: 'perm-bad@perm.test', password: PASS, name: 'X', role: 'analyst', scope_regions: ['Марс'] });
  check('неизвестный регион в закреплении отклонен', badRegion.status === 400);
  await expect('импорт свода', ['admin'], 'POST', '/api/admin/registry/import?dry_run=1', {}, [400]);
  await expect('загрузка эффектов', ['admin'], 'POST', '/api/admin/registry/effects?dry_run=1', {}, [400]);
  await expect('журнал загрузок эффектов', ['admin'], 'GET', '/api/admin/registry/effects/imports', undefined, [200]);
  await expect('загрузка МИО', ['admin'], 'POST', '/api/mio/import?dry_run=1', {}, [400]);
  await expect('перенос МИО', ['admin'], 'GET', '/api/mio/transfer/candidates', undefined, [200]);
  await expect('журнал действий', ['admin', 'head'], 'GET', '/api/audit?limit=5', undefined, [200]);
  await expect('выгрузка Excel', ['admin', 'head', 'exec', 'exec0', 'leader'], 'GET', '/api/admin/registry/export?cycle=VIII', undefined, [200]);

  console.log('Просмотр');
  await expect('Обзор', ['admin', 'head', 'exec', 'exec0', 'leader', 'viewer', 'monitor'], 'GET', '/api/dashboard/summary', undefined, [200]);
  await expect('Реестр', ['admin', 'head', 'exec', 'exec0', 'leader', 'viewer', 'monitor'], 'GET', '/api/recommendations?limit=5', undefined, [200]);
  await expect('Регионы', ['admin', 'head', 'exec', 'exec0', 'leader', 'viewer'], 'GET', '/api/mio/summary', undefined, [200]);
  await expect('заявки на закрытие', ['admin', 'head', 'exec', 'exec0'], 'GET', '/api/recommendations/closure-requests', undefined, [200]);

  console.log('Статусы');
  for (const k of ['leader', 'viewer', 'monitor', 'td']) {
    check(`${k} не меняет статус`, (await api(tok[k], 'PATCH', `/api/recommendations/${regOwn}/status`, { status: 'В работе' })).status === 403);
  }
  check('исполнитель меняет статус в своем цикле', (await api(tok.exec, 'PATCH', `/api/recommendations/${regOwn}/status`, { status: 'Не поддерживается', comment: 'тест' })).status === 200);
  check('статус применен', (await statusOf(regOwn)).status_normalized === 'Не поддерживается');
  check('исполнитель и чужой цикл', forbid(await api(tok.exec, 'PATCH', `/api/recommendations/${regOther}/status`, { status: 'В работе' })));
  check('исполнитель меняет свой регион МИО', (await api(tok.exec, 'PATCH', `/api/recommendations/${mioOwn}/status`, { status: 'В работе' })).status === 200);
  check('исполнитель и чужой регион МИО', forbid(await api(tok.exec, 'PATCH', `/api/recommendations/${mioOther}/status`, { status: 'В работе' })));
  check('исполнитель без закрепления', forbid(await api(tok.exec0, 'PATCH', `/api/recommendations/${regOwn}/status`, { status: 'Не поддерживается' })));
  await api(tok.head, 'PATCH', `/api/recommendations/${regOwn}/status`, { status: 'Не поддерживается' });
  check('произвольный статус отклонен', (await api(tok.head, 'PATCH', `/api/recommendations/${regOther}/status`, { status: 'Закрыто навсегда' })).status === 400);
  if (scoped) {
    const before = (await statusOf(regOther)).status_normalized;
    const bulk = await api(tok.exec, 'PATCH', '/api/recommendations/bulk/status', { ids: [regOwn2, regOther], status: 'Не поддерживается' });
    check('массовая смена с чужой записью отклонена целиком', bulk.status === 403
      && (await statusOf(regOwn2)).status_normalized === 'В работе' && (await statusOf(regOther)).status_normalized === before);
  } else {
    const bulk = await api(tok.exec, 'PATCH', '/api/recommendations/bulk/status', { ids: [regOther], status: 'Не поддерживается' });
    check('массовая смена исполнителем', bulk.status === 200 && (await statusOf(regOther)).status_normalized === 'Не поддерживается');
    const bulk2 = await api(tok.exec, 'PATCH', '/api/recommendations/bulk/status', { ids: [regOther], status: 'Исполнено' });
    check('массовое закрытие исполнителем стало заявкой', bulk2.data?.pending_approval === 1 && (await statusOf(regOther)).closure_status === 'Исполнено');
    check('руководитель закрывает поверх заявки', (await api(tok.head, 'PATCH', `/api/recommendations/${regOther}/status`, { status: 'В работе' })).status === 200
      && (await statusOf(regOther)).closure_status === null);
  }

  console.log('Утверждение закрытия');
  const req1 = await api(tok.exec, 'PATCH', `/api/recommendations/${regOwn2}/status`, { status: 'Исполнено', comment: 'Приказ № 1' });
  const s1 = await statusOf(regOwn2);
  check('закрытие исполнителем стало заявкой', req1.status === 200 && req1.data?.pending_approval === true && s1.status_normalized === 'В работе' && s1.closure_status === 'Исполнено');
  check('исполнитель не утверждает', (await api(tok.exec, 'POST', `/api/recommendations/${regOwn2}/closure/approve`, {})).status === 403);
  check('просмотр не утверждает', (await api(tok.viewer, 'POST', `/api/recommendations/${regOwn2}/closure/approve`, {})).status === 403);
  check('возврат без причины отклонен', (await api(tok.head, 'POST', `/api/recommendations/${regOwn2}/closure/reject`, {})).status === 400);
  check('руководитель утверждает', (await api(tok.head, 'POST', `/api/recommendations/${regOwn2}/closure/approve`, {})).status === 200);
  const s2 = await statusOf(regOwn2);
  check('после утверждения статус Исполнено, заявки нет', s2.status_normalized === 'Исполнено' && s2.closure_status === null);
  const hist = await api(tok.head, 'GET', `/api/recommendations/${regOwn2}/history`);
  check('история с автором и видом записи', hist.data?.[0]?.kind === 'closure_approved' && hist.data?.[0]?.changed_by_name === 'Тест head'
    && hist.data?.some(h => h.kind === 'closure_request' && h.changed_by_name === 'Тест exec'));
  await api(tok.exec, 'PATCH', `/api/recommendations/${mioOwn}/status`, { status: 'Исполнено' });
  check('возврат заявки', (await api(tok.head, 'POST', `/api/recommendations/${mioOwn}/closure/reject`, { comment: 'Нет документа' })).status === 200
    && (await statusOf(mioOwn)).closure_status === null && (await statusOf(mioOwn)).status_normalized === 'В работе');
  check('руководитель закрывает сразу', (await api(tok.head, 'PATCH', `/api/recommendations/${regOther}/status`, { status: 'Исполнено' })).data?.pending_approval === false
    && (await statusOf(regOther)).status_normalized === 'Исполнено');

  console.log('Комментарии и документы');
  check('комментарий исполнителя в своей области', (await api(tok.exec, 'POST', `/api/recommendations/${regOwn}/comments`, { text: 'Запрошен ответ' })).status === 201);
  check('комментарий исполнителя вне области', forbid201(await api(tok.exec, 'POST', `/api/recommendations/${regOther}/comments`, { text: 'x' })));
  check('комментарий просмотра', (await api(tok.viewer, 'POST', `/api/recommendations/${regOwn}/comments`, { text: 'x' })).status === 403);
  const pdf = () => { const f = new FormData(); f.append('file', new Blob([Buffer.from('%PDF-1.4\n%тест\n')], { type: 'application/pdf' }), 'приказ.pdf'); return f; };
  const up = await api(tok.exec, 'POST', `/api/recommendations/${regOwn}/attachments`, pdf());
  check('исполнитель загружает документ в своей области', up.status === 201 && up.data?.filename === 'приказ.pdf');
  check('исполнитель и загрузка вне области', forbid201(await api(tok.exec, 'POST', `/api/recommendations/${regOther}/attachments`, pdf())));
  check('просмотр не загружает', (await api(tok.viewer, 'POST', `/api/recommendations/${regOwn}/attachments`, pdf())).status === 403);
  const fake = new FormData(); fake.append('file', new Blob(['<html>'], { type: 'application/pdf' }), 'x.pdf');
  check('подмена формата отклонена', (await api(tok.head, 'POST', `/api/recommendations/${regOwn}/attachments`, fake)).status === 400);
  const dl = await fetch(`${BASE}/api/recommendations/attachments/${up.data?.id}/download`, { headers: { Authorization: `Bearer ${tok.viewer}` } });
  check('просмотр скачивает документ', dl.status === 200);
  check('исполнитель не удаляет документ', (await api(tok.exec, 'DELETE', `/api/recommendations/attachments/${up.data?.id}`)).status === 403);
  check('руководитель удаляет документ', (await api(tok.head, 'DELETE', `/api/recommendations/attachments/${up.data?.id}`)).status === 200);
  check('удаления рекомендаций через API нет', (await api(tok.admin, 'DELETE', `/api/recommendations/${regOwn}`)).status === 404);


  console.log('Руководство (просмотр)');
  for (const [name, path] of [
    ['эффекты', '/api/dashboard/effects'], ['МИО списком', '/api/recommendations?section=mio&limit=5'],
    ['карточка записи', `/api/recommendations/${regOwn}`], ['история записи', `/api/recommendations/${regOwn}/history`],
    ['документы записи', `/api/recommendations/${regOwn}/attachments`], ['кейсы ТД', '/api/cases'],
    ['аналитика кейсов ТД', '/api/cases/stats'], ['кейсы (слайды)', '/api/case-stories'],
    ['выгрузка реестра', '/api/admin/registry/export'], ['выгрузка МИО', '/api/admin/registry/export?section=mio'],
    ['последние изменения статусов', '/api/status-history/recent'],
  ]) check(`руководство читает: ${name}`, (await api(tok.leader, 'GET', path)).status === 200);
  const card = await api(tok.leader, 'GET', `/api/recommendations/${regOwn}`);
  check('в карточке все действия недоступны', card.data?.can && Object.values(card.data.can).every(v => v === false));
  const caseId = (await db.query('select id from cases order by id limit 1')).rows[0]?.id;
  const cycleId = (await db.query('select id from case_cycles order by id limit 1')).rows[0]?.id;
  for (const [name, method, path, body] of [
    ['массовая смена статуса', 'PATCH', '/api/recommendations/bulk/status', { ids: [regOwn], status: 'В работе' }],
    ['комментарий', 'POST', `/api/recommendations/${regOwn}/comments`, { text: 'x' }],
    ['документ', 'POST', `/api/recommendations/${regOwn}/attachments`, pdf()],
    ['утверждение закрытия', 'POST', `/api/recommendations/${regOwn}/closure/approve`, {}],
    ['удаление документа', 'DELETE', '/api/recommendations/attachments/1', undefined],
    ['статус кейса ТД', 'PATCH', `/api/cases/${caseId}/status`, { status: 'approved' }],
    ['комментарий к кейсу ТД', 'POST', `/api/cases/${caseId}/comments`, { text: 'x' }],
    ['цикл кейсов', 'PATCH', `/api/cases/cycles/${cycleId}/close`, {}],
    ['кейс (слайд)', 'POST', '/api/case-stories', { seq_no: 1 }],
    ['заявки на закрытие', 'GET', '/api/recommendations/closure-requests', undefined],
    ['пользователи', 'GET', '/api/users', undefined],
    ['журнал действий', 'GET', '/api/audit?limit=5', undefined],
    ['журнал загрузок эффектов', 'GET', '/api/admin/registry/effects/imports', undefined],
    ['импорт свода', 'POST', '/api/admin/registry/import?dry_run=1', {}],
    ['перенос МИО', 'GET', '/api/mio/transfer/candidates', undefined],
    ['список отзывов', 'GET', '/api/feedback', undefined],
  ]) check(`руководство не может: ${name}`, (await api(tok.leader, method, path, body)).status === 403);

  console.log('Отзывы');
  check('пустой отзыв отклонен', (await api(tok.leader, 'POST', '/api/feedback', { text: ' ' })).status === 400);
  const fb = await api(tok.leader, 'POST', '/api/feedback', {
    text: 'Не понятно, что значит цвет полосы', page: 'registry', page_label: 'Реестр', url: '#registry', record_id: regOwn, record_label: 'П/п 1',
  });
  check('руководство оставляет отзыв', fb.status === 201 && fb.data?.id > 0);
  const saved = (await db.query('select user_email, user_role, page, record_id, text, processed_at from feedback where id = $1', [fb.data?.id])).rows[0];
  check('отзыв сохранен с автором, страницей, записью и временем', saved?.user_email === 'perm-leader@perm.test' && saved?.user_role === 'leadership'
    && saved?.page === 'registry' && saved?.record_id === regOwn && saved?.text.startsWith('Не понятно') && saved?.processed_at === null);
  check('отзыв оставляет и другая роль', (await api(tok.viewer, 'POST', '/api/feedback', { text: 'Отзыв наблюдателя', page: 'overview' })).status === 201);
  await expect('список отзывов', ['admin', 'head'], 'GET', '/api/feedback', undefined, [200]);
  const list = await api(tok.head, 'GET', '/api/feedback?status=open');
  check('руководитель видит отзыв в списке', list.data?.items?.some(i => i.id === fb.data?.id && i.user_name === 'Тест leader'));
  await expect('отметка «обработано»', ['admin', 'head'], 'PATCH', `/api/feedback/${fb.data?.id}`, { processed: true, note: 'Учтем' }, [200]);
  const mine = await api(tok.leader, 'GET', '/api/feedback/mine');
  const own = mine.data?.find(i => i.id === fb.data?.id);
  check('автор видит, что отзыв обработан', !!own?.processed_at && own?.note === 'Учтем');
  check('чужие отзывы автору не видны', !mine.data?.some(i => i.text === 'Отзыв наблюдателя'));
  check('отметку можно снять', (await api(tok.admin, 'PATCH', `/api/feedback/${fb.data?.id}`, { processed: false })).data?.processed_at === null);

  if (scoped) {
  console.log('Закрепление меняется сразу');
  const execId = (await db.query(`select id from users where email = 'perm-exec@perm.test'`)).rows[0].id;
  check('руководитель не меняет закрепление', (await api(tok.head, 'PATCH', `/api/users/${execId}`, { scope_cycles: ['V'] })).status === 403);
  check('администратор меняет закрепление', (await api(tok.admin, 'PATCH', `/api/users/${execId}`, { scope_cycles: ['V'] })).status === 200);
  check('исполнитель теперь меняет цикл V', (await api(tok.exec, 'PATCH', `/api/recommendations/${regOther}/status`, { status: 'В работе' })).status === 200);
  check('и больше не меняет цикл VII', (await api(tok.exec, 'PATCH', `/api/recommendations/${regOwn}/status`, { status: 'В работе' })).status === 403);
  const me = await api(tok.exec, 'GET', '/api/auth/me');
  check('закрепление видно в профиле', JSON.stringify(me.data?.scope_cycles) === '["V"]');
  }

  const denied = await db.query(`select count(*)::int as n from audit_log where result = 'denied' and user_email = 'perm-exec@perm.test'`);
  check('отказы записаны в журнал действий', denied.rows[0].n > 0);
  check('руководитель не меняет пользователей', (await api(tok.head, 'PATCH', `/api/users/${(await db.query(`select id from users where email = 'perm-exec@perm.test'`)).rows[0].id}`, { role: 'admin' })).status === 403);

  console.log(`\nИтого: ${passed} проверок прошло, ${failed} не прошло`);
  await db.end();
  process.exit(failed ? 1 : 0);
}

main().catch(async (e) => { console.error(e); await db.end().catch(() => {}); process.exit(1); });
