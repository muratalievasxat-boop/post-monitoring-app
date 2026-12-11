import { pool } from '../pool.js';
import { parseResponsible } from '../../lib/parseResponsible.js';
import { effectsTableExists } from '../../lib/effects.js';
import { LIST_KINDS } from './effects.js';

const EFFECT_NATURE = `('заявленный', 'расчетный', 'охват')`;
// Главный эффект записи для колонки «Эффект»: сначала деньги и штат, масштаб проблемы последним.
const EFFECT_ORDER = `array['budget_year','budget_once','staff','visits','term','docs','citizen_time','staff_time','reports','other','scale']`;
// kindParam: номер параметра с видами из фильтра «Эффект»; тогда в колонке сначала эффект этого вида.
const mainEffectSql = (idExpr, kindParam = null) => `(
  select json_build_object('kind', e.kind_key, 'value', e.value_norm, 'raw', e.value, 'unit', e.unit_raw,
    'before', e.term_before, 'after', e.term_after,
    'kinds', (select count(distinct e2.kind_key) from recommendation_effects e2 where e2.recommendation_id = ${idExpr} and e2.nature in ${EFFECT_NATURE}))
  from recommendation_effects e
  where e.recommendation_id = ${idExpr} and e.nature in ${EFFECT_NATURE}
  order by ${kindParam ? `(e.kind_key = any($${kindParam})) desc, ` : ''}array_position(${EFFECT_ORDER}, e.kind_key), e.value_norm desc nulls last, e.id
  limit 1) as effect`;

/** Все эффекты записи для карточки: один на вид, наибольший. */
export async function getRecommendationEffects(id) {
  if (!(await effectsTableExists(pool))) return [];
  const { rows } = await pool.query(`
    select distinct on (kind_key) kind_key as kind, value_norm::float8 as value, value::float8 as raw, unit_raw as unit,
      type_raw as type, nature, formula, source_quote as quote, assumption, term_before::float8 as before, term_after::float8 as after
    from recommendation_effects
    where recommendation_id = $1 and nature in ${EFFECT_NATURE}
    order by kind_key, value_norm desc nulls last, id`, [id]);
  const order = ['budget_year', 'budget_once', 'staff', 'visits', 'term', 'docs', 'citizen_time', 'staff_time', 'reports', 'other', 'scale'];
  return rows.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
}

function norm(v) {
  return String(v || '').trim().toLowerCase();
}

function normalizeStatusGroup(status) {
  const v = norm(status);
  if (!v) return 'unknown';
  if (v.startsWith('исполн')) return 'done';
  if (v.startsWith('в работе')) return 'active';
  if (v === 'не поддерживается') return 'active';
  if (v.includes('не поддерж') && v.includes('исключ')) return 'excluded';
  if (v.includes('исключ') || v.includes('снятия с контроля')) return 'excluded';
  return 'unknown';
}

const statusNormSql = `btrim(lower(coalesce(status_normalized, '')))`;

// Реестр и раздел «Дебюрократизация МИО» хранятся в одной таблице recommendations
// (колонка section). Представления создает lib/mioSchema.js при старте сервера.
const REGISTRY = 'registry_recommendations';
const MIO = 'mio_recommendations';
const sourceFor = (params = {}) => (params.section === 'mio' ? MIO : REGISTRY);

// «Просрочено» в реестре: в работе и срок истек.
const REGISTRY_OVERDUE_SQL = `(${statusNormSql} like 'в работе%' and due_sort_key < current_date and due_parse_failed is not true)`;
// «Просрочено» в разделе МИО, как в сводке routes/mio.js: все незакрытые (в работе,
// не исполнено, частично, без статуса) с истекшим сроком.
const MIO_OVERDUE_SQL = `(coalesce(status_normalized, '') <> 'Исполнено'
  and coalesce(status_normalized, '') not in ('Для снятия с контроля', 'Снято с контроля')
  and coalesce(status_normalized, '') not ilike 'не поддерживается%'
  and due_sort_key < current_date and due_parse_failed is not true)`;

export async function getDashboardSummary({ includeCo = false } = {}) {
  const activeSql   = `(status_normalized ilike 'в работе%' or status_normalized = 'Не поддерживается')`;
  const doneSql     = `status_normalized ilike 'исполнено%'`;
  const excludedSql = `(status_normalized ilike 'не поддерживается%исключ%' or status_normalized = 'Для снятия с контроля')`;

  const activeR   = `(r.status_normalized ilike 'в работе%' or r.status_normalized = 'Не поддерживается')`;
  const doneR     = `r.status_normalized ilike 'исполнено%'`;
  const roleWhere = includeCo ? `rr.role IN ('primary', 'co')` : `rr.role = 'primary'`;

  const totalsRes = await pool.query(`
    select
      count(*)::int as all,
      count(*) filter (where ${activeSql})::int as active,
      count(*) filter (where ${doneSql})::int as done,
      count(*) filter (where ${excludedSql})::int as excluded,
      0::int as rejected,
      0::int as unknown,
      count(*) filter (where ${REGISTRY_OVERDUE_SQL})::int as overdue
    from ${REGISTRY}
  `);

  const byCycleRes = await pool.query(`
    select coalesce(nullif(btrim(cycle), ''), 'Без цикла') as cycle, count(*)::int as count
    from ${REGISTRY}
    group by 1
    order by 1 asc
  `);

  const byCycleStatusRes = await pool.query(`
    select
      coalesce(nullif(btrim(cycle), ''), 'Без цикла') as cycle,
      count(*) filter (where ${doneSql})::int as done,
      count(*) filter (where ${activeSql})::int as active,
      count(*) filter (where ${excludedSql})::int as excluded,
      0::int as rejected,
      count(*)::int as total
    from ${REGISTRY}
    group by 1
    order by 1 asc
  `);

  const byCycleTypeCompletionRes = await pool.query(`
    select
      coalesce(nullif(btrim(cycle), ''), 'Без цикла') as cycle,
      count(*) filter (where btrim(record_type_normalized) = 'Анализ')::int as analiz_total,
      count(*) filter (where btrim(record_type_normalized) = 'Анализ' and ${doneSql})::int as analiz_done,
      count(*) filter (where btrim(record_type_normalized) = 'Мониторинг')::int as monitoring_total,
      count(*) filter (where btrim(record_type_normalized) = 'Мониторинг' and ${doneSql})::int as monitoring_done
    from ${REGISTRY}
    group by 1
    order by 1 asc
  `);

  const byOrgStatusRes = await pool.query(`
    select
      coalesce(rr.org_name, 'Не указан') as responsible_org,
      count(*) filter (where ${doneR})::int as done,
      count(*)::int as total,
      round(
        count(*) filter (where ${doneR})::numeric * 100
        / nullif(count(*), 0)
      )::int as pct
    from ${REGISTRY} r
    left join recommendation_responsible rr on rr.record_id = r.id and ${roleWhere}
    group by 1
    having count(*) >= 5
    order by pct desc, total desc
    limit 15
  `);

  const byOverdueOrgRes = await pool.query(`
    select
      coalesce(rr.org_name, 'Не указан') as responsible_org,
      count(*)::int as overdue_count
    from ${REGISTRY} r
    left join recommendation_responsible rr on rr.record_id = r.id and ${roleWhere}
    where (${activeR})
      and r.due_sort_key < current_date
      and r.due_parse_failed is not true
    group by 1
    order by 2 desc
    limit 15
  `);

  const bySphereStatusRes = await pool.query(`
    select
      coalesce(nullif(btrim(sphere_normalized), ''), 'Без сферы') as sphere,
      count(*) filter (where ${doneSql})::int as done,
      count(*)::int as total,
      round(
        count(*) filter (where ${doneSql})::numeric * 100
        / nullif(count(*), 0)
      )::int as pct
    from ${REGISTRY}
    group by 1
    having count(*) >= 3
    order by pct desc, total desc
    limit 15
  `);

  const byAttentionRes = await pool.query(`
    select responsible_org, total, done, pct
    from (
      select
        coalesce(rr.org_name, 'Не указан') as responsible_org,
        count(*)::int as total,
        count(*) filter (where ${doneR})::int as done,
        round(
          count(*) filter (where ${doneR})::numeric * 100
          / nullif(count(*), 0)
        )::int as pct
      from ${REGISTRY} r
      left join recommendation_responsible rr on rr.record_id = r.id and ${roleWhere}
      where btrim(r.cycle) = 'VII'
      group by 1
    ) t
    where total >= 10 and pct <= 10
    order by pct asc, total desc
  `);

  // Все формулировки без ограничения: дашборд сводит их в категории (lib/completionForm.ts).
  const byCompletionFormRes = await pool.query(`
    select
      coalesce(nullif(btrim(completion_form), ''), 'Не указана') as completion_form,
      count(*)::int as total,
      count(*) filter (where ${doneSql})::int as done,
      round(
        count(*) filter (where ${doneSql})::numeric * 100
        / nullif(count(*), 0)
      )::int as pct
    from ${REGISTRY}
    where coalesce(btrim(completion_form), '') <> ''
    group by 1
    order by total desc
  `);

  return {
    totals: totalsRes.rows[0],
    byCycle: byCycleRes.rows,
    byCycleStatus: byCycleStatusRes.rows,
    byCycleTypeCompletion: byCycleTypeCompletionRes.rows,
    byOrgStatus: byOrgStatusRes.rows,
    byOverdueOrg: byOverdueOrgRes.rows,
    bySphereStatus: bySphereStatusRes.rows,
    byAttention: byAttentionRes.rows,
    byCompletionForm: byCompletionFormRes.rows,
  };
}

export async function getRecommendationFilters(params = {}) {
  const src = sourceFor(params);
  const cycles = await pool.query(`
    select distinct btrim(cycle) as cycle
    from ${src}
    where coalesce(btrim(cycle), '') <> ''
    order by 1
  `);

  const statuses = await pool.query(`
    select distinct status_normalized
    from ${src}
    where coalesce(btrim(status_normalized), '') <> ''
    order by 1
  `);

  const spheres = await pool.query(`
    select distinct btrim(sphere_normalized) as sphere
    from ${src}
    where coalesce(btrim(sphere_normalized), '') <> ''
    order by 1
  `);

  const types = await pool.query(`
    select distinct btrim(record_type_normalized) as record_type
    from ${src}
    where coalesce(btrim(record_type_normalized), '') <> ''
    order by 1
  `);

  const execs = await pool.query(`
    select distinct org_name as responsible_org
    from recommendation_responsible
    where role = 'primary' and record_id in (select id from ${src})
    order by 1
    limit 200
  `);

  // Число на кнопке «Просрочено» считается так же, как сам фильтр в listRecommendations.
  const overdueRes = await pool.query(`
    select count(*)::int as count
    from ${src}
    where ${src === MIO ? MIO_OVERDUE_SQL : REGISTRY_OVERDUE_SQL}
  `);

  return {
    cycles: cycles.rows.map(r => r.cycle),
    statuses: statuses.rows.map(r => r.status_normalized),
    spheres: spheres.rows.map(r => r.sphere),
    types: types.rows.map(r => r.record_type),
    execs: execs.rows.map(r => r.responsible_org),
    overdueCount: overdueRes.rows[0]?.count ?? 0,
  };
}

export async function listRecommendations(params) {
  const src = sourceFor(params);
  const region = params.section === 'mio' ? String(params.region || '') : '';
  const q = params.search || params.q || '';
  const cycle = params.cycle || '';
  const status = params.status || '';
  const sphere = params.sphere || '';
  const type = params.type || '';
  const exec = params.exec || '';
  const includeCo = params.include_co === '1';
  const overdue = params.overdue === '1';
  // Фильтр «есть эффект» (реестр центра и списки областей): any или вид эффекта (см. LIST_KINDS в queries/effects.js).
  const effect = (params.effect === 'any' || Object.hasOwn(LIST_KINDS, String(params.effect || ''))) ? String(params.effect) : '';
  const page = Math.max(Number(params.page || 1), 1);
  const limit = Math.min(Number(params.limit || params.pageSize || 100), 500);
  const offset = (page - 1) * limit;

  const values = [];
  const where = [];

  if (q) {
    values.push(`%${q}%`);
    const i = values.length;
    where.push(`
      (
        coalesce(proposal_text,'') ilike $${i}
        or coalesce(responsible_org,'') ilike $${i}
        or coalesce(sphere_normalized,'') ilike $${i}
      )
    `);
  }

  if (cycle) {
    values.push(cycle.trim());
    where.push(`btrim(coalesce(cycle,'')) = $${values.length}`);
  }

  if (status) {
    values.push(status.trim().toLowerCase());
    where.push(`lower(btrim(coalesce(status_normalized,''))) = $${values.length}`);
  }

  if (sphere) {
    values.push(sphere.trim());
    where.push(`btrim(coalesce(sphere_normalized,'')) = $${values.length}`);
  }

  if (type) {
    values.push(type.trim());
    where.push(`btrim(coalesce(record_type_normalized,'')) = $${values.length}`);
  }

  if (exec) {
    const roleClause = includeCo ? `rr.role IN ('primary', 'co')` : `rr.role = 'primary'`;
    values.push(exec.trim());
    where.push(`
      exists (
        select 1 from recommendation_responsible rr
        where rr.record_id = ${src}.id and ${roleClause} and rr.org_name = $${values.length}
      )
    `);
  }

  if (region) {
    values.push(region.trim());
    where.push(`region = $${values.length}`);
  }

  if (overdue) where.push(src === MIO ? MIO_OVERDUE_SQL : REGISTRY_OVERDUE_SQL);
  // Заявки исполнителей на закрытие, ждущие решения руководителя.
  if (params.closure === 'pending') where.push('closure_status is not null');

  let effectOrder = '';
  let kindParamNo = null;
  if (effect) {
    if (!(await effectsTableExists(pool))) where.push('false');
    else {
      let kindSql = '';
      if (effect !== 'any') { values.push(LIST_KINDS[effect]); kindParamNo = values.length; kindSql = ` and e.kind_key = any($${values.length})`; }
      where.push(`exists (select 1 from recommendation_effects e where e.recommendation_id = ${src}.id and e.nature in ${EFFECT_NATURE}${kindSql})`);
      // Выбран вид эффекта: сначала крупнейшие (как в прежней таблице «Все эффекты» на странице «Эффекты»).
      if (effect !== 'any') effectOrder = `(select max(coalesce(e.value_norm, e.value)) from recommendation_effects e where e.recommendation_id = ${src}.id and e.nature in ${EFFECT_NATURE}${kindSql}) desc nulls last, `;
    }
  }

  const whereSql = where.length ? `where ${where.join(' and ')}` : '';
  const effectCol = (await effectsTableExists(pool)) ? mainEffectSql(`${src}.id`, kindParamNo) : 'null::json as effect';

  const sql = `
    select
      id,
      seq_no,
      mio_no,
      ${src === MIO ? 'region,' : ''}
      due_sort_key,
      due_parse_failed,
      btrim(coalesce(record_type_normalized, '')) as record_type_normalized,
      btrim(coalesce(cycle, '')) as cycle,
      btrim(coalesce(sphere_normalized, '')) as sphere_normalized,
      coalesce(proposal_text, '') as proposal_text,
      btrim(coalesce(responsible_org, '')) as responsible_org,
      btrim(coalesce(due_raw, '')) as due_raw,
      btrim(coalesce(status_normalized, '')) as status_normalized,
      closure_status,
      ${effectCol}
    from ${src}
    ${whereSql}
    order by ${effectOrder}${src === MIO ? (overdue ? 'due_sort_key, region, mio_no nulls last, id' : 'region, mio_no nulls last, seq_no, id') : 'id asc'}
    limit $${values.length + 1}
    offset $${values.length + 2}
  `;

  const countSql = `
    select count(*)::int as total
    from ${src}
    ${whereSql}
  `;

  const rowsRes = await pool.query(sql, [...values, limit, offset]);
  const countRes = await pool.query(countSql, values);

  const total = countRes.rows[0]?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / limit));

  return {
    items: rowsRes.rows,
    total,
    page,
    pages,
    limit,
    offset,
  };
}

export async function getRecommendationById(id) {
  const res = await pool.query(`
    select
      r.id,
      r.seq_no,
      r.mio_no,
      r.region,
      btrim(coalesce(r.record_type_raw, '')) as record_type_raw,
      btrim(coalesce(r.record_type_normalized, '')) as record_type_normalized,
      btrim(coalesce(r.cycle, '')) as cycle,
      btrim(coalesce(r.sphere_raw, '')) as sphere_raw,
      btrim(coalesce(r.sphere_normalized, '')) as sphere_normalized,
      coalesce(r.proposal_text, '') as proposal_text,
      btrim(coalesce(r.responsible_org, '')) as responsible_raw,
      coalesce(r.interested_orgs, '') as interested_orgs,
      coalesce(r.completion_form, '') as completion_form,
      btrim(coalesce(r.due_raw, '')) as due_raw,
      btrim(coalesce(r.status_raw, '')) as status_raw,
      btrim(coalesce(r.status_normalized, '')) as status_normalized,
      coalesce(r.position_2024_2025, '') as position_2024_2025,
      coalesce(r.position_2026, '') as position_2026,
      coalesce(r.adgs_position, '') as adgs_position,
      null::text as changed_by,
      coalesce(r.case_note, '') as case_note,
      r.closure_status,
      r.closure_comment,
      r.closure_by_name,
      r.closure_at,
      (select count(*)::int from recommendation_attachments a where a.record_id = r.id) as attachments_count,
      r.status_updated_at,
      r.source_row_no,
      r.source_file_name,
      r.source_sheet_name,
      r.created_at,
      r.updated_at,
      (
        select org_name
        from recommendation_responsible
        where record_id = r.id and role = 'primary'
        limit 1
      ) as _responsible_primary,
      coalesce(
        (
          select array_agg(org_name order by id)
          from recommendation_responsible
          where record_id = r.id and role = 'co'
        ),
        '{}'::text[]
      ) as _responsible_co
    from recommendations r
    where r.id = $1
  `, [id]);

  const row = res.rows[0];
  if (!row) return null;

  row.status_group = normalizeStatusGroup(row.status_normalized);

  const primary = row._responsible_primary ?? null;
  const co = Array.isArray(row._responsible_co) ? row._responsible_co : [];
  const raw = row.responsible_raw ?? '';

  row.responsible = primary
    ? { primary, co, raw }
    : { ...parseResponsible(raw), raw };
  row.responsible_org = primary ?? raw;

  delete row._responsible_primary;
  delete row._responsible_co;
  delete row.responsible_raw;

  return row;
}

export async function getStatusHistory(id) {
  const res = await pool.query(`
    select id, old_status, new_status, comment, changed_at, kind, changed_by_name
    from status_history
    where record_id = $1
    order by changed_at desc
    limit 50
  `, [id]);
  return res.rows;
}

// Запись в историю: смена статуса, комментарий, заявка на закрытие и решение по ней.
async function writeHistory(db, { id, oldStatus, newStatus, comment, kind, actor }) {
  await db.query(
    `insert into status_history (record_id, old_status, new_status, comment, kind, changed_by, changed_by_name)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [id, oldStatus, newStatus, comment, kind, actor?.id ?? null, actor?.name || actor?.email || null]
  );
}

// Регион, цикл и статус записи: для проверки закрепления исполнителя.
export async function getRecordMeta(id) {
  if (!/^\d+$/.test(String(id))) return null;
  const { rows } = await pool.query(
    `select id, section, btrim(coalesce(region, '')) as region, btrim(coalesce(cycle, '')) as cycle,
            status_normalized, closure_status
       from recommendations where id = $1`, [id]);
  return rows[0] || null;
}

/**
 * Смена статуса и сопутствующих полей. status уже проверен по списку
 * (lib/permissions.js). mode='request': статус не меняется, создается заявка
 * на закрытие для руководителя.
 */
export async function updateRecommendationStatus(id, payload, actor = null, mode = 'apply') {
  const status_norm = payload.status || null;
  const dueRaw      = payload.due_raw?.trim() || payload.deadline?.trim() || null;
  const pos2026     = payload.position_2026 ?? payload.position2026 ?? null;
  const adgsPos     = payload.adgs_position ?? payload.adgsPosition ?? null;
  const caseNote    = (payload.comment ?? payload.case_note ?? null) || null;

  const client = await pool.connect();
  try {
    await client.query('begin');
    const oldRes = await client.query('select status_normalized, case_note from recommendations where id = $1 for update', [id]);
    if (!oldRes.rows[0]) { await client.query('rollback'); return null; }
    const old_status = oldRes.rows[0].status_normalized;
    // Прежний комментарий, присланный формой без изменений, в историю не пишется.
    const newNote = caseNote && caseNote !== oldRes.rows[0].case_note ? caseNote : null;
    const applyStatus = mode === 'apply' ? status_norm : null;

    const res = await client.query(`
      update recommendations
      set
        status_normalized = coalesce($2, status_normalized),
        due_raw           = coalesce($3, due_raw),
        position_2026     = coalesce($4, position_2026),
        adgs_position     = coalesce($5, adgs_position),
        -- Комментарий заявки хранится в заявке и истории, а не в поле «Кейс».
        case_note         = case when $7 = 'request' then case_note else coalesce($6, case_note) end,
        status_updated_at = case when $2::text is not null then now() else status_updated_at end,
        updated_at        = now(),
        -- Заявка на закрытие: новая заявка заменяет прежнюю; прямая смена
        -- статуса руководителем снимает ее.
        closure_status  = case when $7 = 'request' then $8 when $2::text is not null then null else closure_status end,
        closure_comment = case when $7 = 'request' then $6 when $2::text is not null then null else closure_comment end,
        closure_by      = case when $7 = 'request' then $9::int when $2::text is not null then null else closure_by end,
        closure_by_name = case when $7 = 'request' then $10 when $2::text is not null then null else closure_by_name end,
        closure_at      = case when $7 = 'request' then now() when $2::text is not null then null else closure_at end
      where id = $1
      returning id, status_normalized, closure_status
    `, [id, applyStatus, dueRaw, pos2026, adgsPos, caseNote, mode, status_norm,
        actor?.id ?? null, actor?.name || actor?.email || null]);

    if (mode === 'request') {
      await writeHistory(client, { id, oldStatus: old_status, newStatus: status_norm, comment: caseNote, kind: 'closure_request', actor });
    } else if (applyStatus || newNote) {
      await writeHistory(client, { id, oldStatus: old_status, newStatus: applyStatus, comment: applyStatus ? caseNote : newNote, kind: applyStatus ? 'status' : 'comment', actor });
    }
    await client.query('commit');
    return { ...res.rows[0], pending_approval: mode === 'request' };
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

// Отдельный комментарий без смены статуса.
export async function addRecommendationComment(id, text, actor) {
  const { rows } = await pool.query('select status_normalized from recommendations where id = $1', [id]);
  if (!rows[0]) return null;
  await writeHistory(pool, { id, oldStatus: rows[0].status_normalized, newStatus: null, comment: text, kind: 'comment', actor });
  return { id: Number(id) };
}

// Решение руководителя по заявке на закрытие.
export async function decideClosure(id, approve, comment, actor) {
  const client = await pool.connect();
  try {
    await client.query('begin');
    const { rows } = await client.query(
      'select status_normalized, closure_status from recommendations where id = $1 for update', [id]);
    if (!rows[0]) { await client.query('rollback'); return { error: 404 }; }
    const { status_normalized: oldStatus, closure_status: requested } = rows[0];
    if (!requested) { await client.query('rollback'); return { error: 409 }; }
    await client.query(`
      update recommendations set
        status_normalized = case when $2 then $3 else status_normalized end,
        status_updated_at = case when $2 then now() else status_updated_at end,
        case_note = coalesce($4, case_note),
        closure_status = null, closure_comment = null, closure_by = null, closure_by_name = null, closure_at = null,
        updated_at = now()
      where id = $1`, [id, approve, requested, comment || null]);
    await writeHistory(client, {
      id, oldStatus, newStatus: approve ? requested : null, comment: comment || null,
      kind: approve ? 'closure_approved' : 'closure_rejected', actor,
    });
    await client.query('commit');
    return { ok: true, status: approve ? requested : oldStatus, requested };
  } catch (e) {
    await client.query('rollback').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export async function listClosureRequests() {
  const { rows } = await pool.query(`
    select id, section, seq_no, mio_no, btrim(coalesce(region, '')) as region, btrim(coalesce(cycle, '')) as cycle,
           left(coalesce(proposal_text, ''), 400) as proposal_text, btrim(coalesce(responsible_org, '')) as responsible_org,
           status_normalized, closure_status, closure_comment, closure_by_name, closure_at
      from recommendations
     where closure_status is not null and section in ('registry', 'mio')
     order by closure_at asc
     limit 500`);
  return rows;
}

export async function getOwnersRanking(metric = 'volume', limit = 15) {
  const validMetrics = ['volume', 'pct_done', 'overdue'];
  const m = validMetrics.includes(metric) ? metric : 'volume';
  const l = Math.min(Math.max(Number(limit) || 15, 1), 50);

  const { rows } = await pool.query(`
    with ranked as (
      select
        rr.org_name as org,
        count(*)::int as total,
        count(*) filter (where r.status_normalized ilike 'исполнено%')::int as done,
        -- Просрочка считается по одному правилу во всей системе: «В работе» и срок истек.
        count(*) filter (where ${REGISTRY_OVERDUE_SQL.replace(/status_normalized/g, 'r.status_normalized').replace(/due_sort_key/g, 'r.due_sort_key').replace(/due_parse_failed/g, 'r.due_parse_failed')})::int as overdue,
        coalesce(max(current_date - r.due_sort_key) filter (where ${REGISTRY_OVERDUE_SQL.replace(/status_normalized/g, 'r.status_normalized').replace(/due_sort_key/g, 'r.due_sort_key').replace(/due_parse_failed/g, 'r.due_parse_failed')}), 0)::int as oldest_overdue_days,
        coalesce(
          round(count(*) filter (where r.status_normalized ilike 'исполнено%')::numeric * 100
                / nullif(count(*), 0))::int,
          0
        ) as pct_done
      from ${REGISTRY} r
      join recommendation_responsible rr on rr.record_id = r.id and rr.role = 'primary'
      group by rr.org_name
      having count(*) >= 3
    )
    select * from ranked
    order by
      case $1
        when 'pct_done' then pct_done
        when 'overdue'  then overdue
        else            total
      end desc
    limit $2
  `, [m, l]);

  return rows;
}

export async function getSphereCycleMatrix() {
  const { rows } = await pool.query(`
    select
      coalesce(nullif(btrim(sphere_normalized), ''), 'Без сферы') as sphere,
      coalesce(nullif(btrim(cycle), ''), 'Без цикла') as cycle,
      count(*)::int as total,
      count(*) filter (where status_normalized ilike 'исполнено%')::int as done,
      case when count(*) > 0
        then round(count(*) filter (where status_normalized ilike 'исполнено%')::numeric * 100 / count(*))::int
        else null end as pct
    from ${REGISTRY}
    group by 1, 2
    having count(*) >= 3
    order by 1, 2
  `);
  return rows;
}

export async function getSphereTotals() {
  const { rows } = await pool.query(`
    select
      coalesce(nullif(btrim(sphere_normalized), ''), 'Без сферы') as sphere,
      count(*)::int as total,
      count(*) filter (where status_normalized ilike 'исполнено%')::int as done,
      round(count(*) filter (where status_normalized ilike 'исполнено%')::numeric * 100 / nullif(count(*), 0))::int as pct
    from ${REGISTRY}
    group by 1
    having count(*) >= 3
    order by total desc
  `);
  return rows;
}

export async function getActionQueue(limit = 20) {
  // Очередь просрочек: только «В работе», как KPI и фильтр «Только просроченные».
  const activeWhere = `(r.status_normalized ilike 'в работе%')`;

  const [summaryRes, itemsRes] = await Promise.all([
    pool.query(`
      select
        count(*) filter (where due_sort_key < current_date - interval '365 days' and due_parse_failed is not true)::int as overdue_old,
        count(*) filter (where due_sort_key < current_date and due_sort_key >= current_date - interval '365 days' and due_parse_failed is not true)::int as overdue_recent,
        count(*)::int as active,
        count(*) filter (where due_sort_key < current_date and due_parse_failed is not true)::int as total_attention
      from ${REGISTRY} r
      where ${activeWhere}
    `),
    pool.query(`
      select
        r.id,
        r.seq_no,
        r.proposal_text,
        coalesce(rr.org_name, btrim(coalesce(r.responsible_org, ''))) as responsible_org,
        btrim(coalesce(r.sphere_normalized, '')) as sphere_normalized,
        btrim(coalesce(r.due_raw, '')) as due_raw,
        r.due_sort_key,
        btrim(coalesce(r.cycle, '')) as cycle,
        (current_date - r.due_sort_key)::int as days_overdue,
        case when r.due_sort_key < current_date - interval '365 days' then 'old' else 'recent' end as priority_tier
      from ${REGISTRY} r
      left join recommendation_responsible rr on rr.record_id = r.id and rr.role = 'primary'
      where ${activeWhere}
        and r.due_sort_key < current_date
        and r.due_parse_failed is not true
      order by r.due_sort_key asc
      limit $1
    `, [limit]),
  ]);

  return {
    items: itemsRes.rows,
    summary: summaryRes.rows[0],
  };
}

export async function getCycleFunnel(cycle) {
  const activeSql   = `(status_normalized ilike 'в работе%' or status_normalized = 'Не поддерживается')`;
  const doneSql     = `status_normalized ilike 'исполнено%'`;
  const excludedSql = `(status_normalized ilike 'не поддерживается%исключ%' or status_normalized = 'Для снятия с контроля')`;

  const { rows } = await pool.query(`
    select
      btrim(cycle) as cycle,
      count(*)::int                                            as total,
      count(*) filter (where ${activeSql})::int               as active,
      count(*) filter (where ${doneSql})::int                 as done,
      count(*) filter (where ${excludedSql})::int             as excluded
    from ${REGISTRY}
    where btrim(cycle) = $1
    group by btrim(cycle)
  `, [String(cycle ?? '').trim()]);

  return rows[0] ?? null;
}

export async function getStatusTrends(weeks = 12) {
  const w = Math.min(Math.max(Number(weeks) || 12, 1), 52);

  const { rows: [{ cnt }] } = await pool.query(
    'select count(*)::int as cnt from status_history'
  );

  const donePat     = `lower(status_at_week) like 'исполнено%'`;
  const activePat   = `(lower(status_at_week) like 'в работе%' or status_at_week = 'Не поддерживается')`;
  const excludedPat = `(lower(status_at_week) like 'не поддерживается%исключ%' or lower(status_at_week) = 'для снятия с контроля')`;

  // Avoid heavy CROSS JOIN when history is essentially empty
  if (cnt < 10) {
    const { rows: [point] } = await pool.query(`
      select
        to_char(date_trunc('week', now()), 'YYYY-MM-DD') as week_start,
        count(*)::int as total,
        count(*) filter (where status_normalized ilike 'исполнено%')::int as done,
        count(*) filter (where status_normalized ilike 'в работе%'
                              or status_normalized = 'Не поддерживается')::int as active,
        count(*) filter (where status_normalized ilike 'не поддерживается%исключ%')::int as excluded,
        round(count(*) filter (where status_normalized ilike 'исполнено%')::numeric * 100
          / nullif(count(*), 0))::int as pct_done
      from ${REGISTRY}
    `);
    return [point];
  }

  const { rows } = await pool.query(`
    with weeks as (
      select generate_series(
        date_trunc('week', now() - ($1::int - 1) * interval '1 week'),
        date_trunc('week', now()),
        interval '1 week'
      )::date as week_start
    ),
    latest_status as (
      select w.week_start, r.id,
        coalesce(
          (select sh.new_status from status_history sh
           where sh.record_id = r.id
             and sh.changed_at <= w.week_start + interval '1 week'
           order by sh.changed_at desc limit 1),
          r.status_normalized
        ) as status_at_week
      from weeks w cross join ${REGISTRY} r
    )
    select
      to_char(week_start, 'YYYY-MM-DD') as week_start,
      count(*)::int as total,
      count(*) filter (where ${donePat})::int as done,
      count(*) filter (where ${activePat})::int as active,
      count(*) filter (where ${excludedPat})::int as excluded,
      round(count(*) filter (where ${donePat})::numeric * 100
        / nullif(count(*), 0))::int as pct_done
    from latest_status
    group by week_start
    order by week_start asc
  `, [w]);

  return rows;
}
