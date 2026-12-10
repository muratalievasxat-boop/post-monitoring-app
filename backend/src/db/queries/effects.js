import { pool } from '../pool.js';
import { EFFECT_KINDS, CITIZEN_TIME_SEQ, SHORT_TITLES, effectsTableExists, shorten } from '../../lib/effects.js';

// Эффекты рекомендаций центра для Обзора и страницы «Эффекты».
// Статус рекомендации берется из реестра по П/п; если записи в реестре нет, из файла эффектов.
// Реализовано: «Исполнено». Ожидается: «В работе» (включая просроченные).
// «Не поддерживается», «Для снятия с контроля» и записи без статуса в итоги не входят.
// На рекомендацию и вид берется наибольшее значение: одинаковые эффекты из разных мест кейса не складываются.

const GRP = (s) => `CASE
    WHEN btrim(lower(coalesce(${s}, ''))) like 'исполнено%' THEN 'done'
    WHEN btrim(lower(coalesce(${s}, ''))) like 'в работе%' THEN 'work'
    ELSE 'other' END`;

const LIVE = `
  live AS (
    SELECT DISTINCT ON (seq_no) id, seq_no, status_normalized, proposal_text, responsible_org
    FROM registry_recommendations WHERE seq_no IS NOT NULL ORDER BY seq_no, id
  )`;

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const WITH_EFFECT = `('заявленный', 'расчетный', 'охват')`;
const WITH_SUM = `('заявленный', 'расчетный')`;

/** Строки эффектов центра со статусом-группой и id записи реестра. */
async function centerRows(where = 'true', values = []) {
  const { rows } = await pool.query(`
    WITH ${LIVE}
    SELECT e.id, e.seq_no, e.cycle, e.analysis_part, e.kind_key, e.value_norm::float8 AS v, e.value::float8 AS value,
      e.unit_raw, e.type_raw, e.nature, e.short_title, e.term_before::float8 AS tb, e.term_after::float8 AS ta,
      l.id AS rec_id, l.proposal_text, l.responsible_org, ${GRP('coalesce(l.status_normalized, e.status_file)')} AS grp,
      coalesce(l.status_normalized, e.status_file) AS status
    FROM recommendation_effects e
    LEFT JOIN live l ON l.seq_no = e.seq_no
    WHERE e.section = 'registry' AND ${where}`, values);
  // Название: короткая формулировка, если задана; иначе начало текста из реестра; иначе из файла.
  for (const r of rows) {
    r.curated = Object.hasOwn(SHORT_TITLES, r.seq_no);
    if (!r.curated && r.proposal_text) r.short_title = shorten(r.proposal_text) ?? r.short_title;
  }
  return rows;
}

function maxPerRec(rows) {
  const m = new Map();
  for (const r of rows) {
    const k = `${r.seq_no}|${r.kind_key}`;
    const cur = m.get(k);
    if (!cur || (r.v ?? -1) > (cur.v ?? -1)) m.set(k, r);
  }
  return [...m.values()];
}

const recLink = r => ({ seq_no: r.seq_no, rec_id: r.rec_id, cycle: r.cycle, title: r.short_title, status: r.grp });

export async function getEffectsOverview() {
  if (!(await effectsTableExists(pool))) return { available: false };
  const rows = maxPerRec(await centerRows(`e.kind_key = ANY($1) AND e.value_norm IS NOT NULL AND e.value_norm > 0`, [EFFECT_KINDS]));
  if (!rows.length) return { available: false };

  const kinds = {};
  for (const key of EFFECT_KINDS) {
    const k = { done: { value: 0, n: 0 }, work: { value: 0, n: 0 } };
    let top = null;
    for (const r of rows.filter(x => x.kind_key === key && x.grp !== 'other')) {
      k[r.grp].value += r.v; k[r.grp].n += 1;
      if (!top || r.v > top.v) top = r;
    }
    // Крупнейшая рекомендация вида: подпись, когда реализованная часть пока мала.
    k.top = top ? { ...recLink(top), value: top.v } : null;
    kinds[key] = k;
  }
  // Сроки не суммируются: средний выигрыш в днях на рекомендацию.
  for (const g of ['done', 'work']) {
    const t = kinds.term[g];
    t.avg_days = t.n ? t.value / t.n : null;
  }

  // Крупнейшие эффекты для бюджета: одна строка на рекомендацию.
  const money = new Map();
  for (const r of rows.filter(x => (x.kind_key === 'budget_year' || x.kind_key === 'budget_once') && x.grp !== 'other')) {
    const cur = money.get(r.seq_no);
    if (!cur || r.v > cur.v) money.set(r.seq_no, r);
  }
  const largest = [...money.values()].sort((a, b) => b.v - a.v).slice(0, 5)
    .map(r => ({ ...recLink(r), value: r.v, period: r.kind_key === 'budget_year' ? 'year' : 'once' }));

  // Заметно людям: самый крупный снятый поток визитов и сроки «с X до Y» (сначала исполненные).
  const people = [];
  const visit = rows.filter(x => x.kind_key === 'visits' && x.grp !== 'other')
    .sort((a, b) => (a.grp === 'done' ? 0 : 1) - (b.grp === 'done' ? 0 : 1) || b.v - a.v)[0];
  if (visit) people.push({ ...recLink(visit), kind: 'visits', value: visit.v, cso: /цон/i.test(visit.type_raw || '') });
  const all = await centerRows(`e.kind_key = 'term' AND e.term_before IS NOT NULL AND e.term_after IS NOT NULL AND e.term_before > e.term_after`);
  const seen = new Set();
  // Сначала рекомендации с короткой формулировкой, затем исполненные, затем по выигрышу в днях.
  for (const r of all.filter(x => x.grp !== 'other')
    .sort((a, b) => Number(b.curated) - Number(a.curated) || (a.grp === 'done' ? 0 : 1) - (b.grp === 'done' ? 0 : 1) || (b.tb - b.ta) - (a.tb - a.ta))) {
    if (seen.has(r.seq_no) || people.length >= 4) continue;
    seen.add(r.seq_no);
    people.push({ ...recLink(r), kind: 'term', before: r.tb, after: r.ta, unit: /календар/i.test(r.unit_raw || '') ? 'cal' : /рабоч/i.test(r.unit_raw || '') ? 'work' : 'days' });
  }

  // Время, возвращенное людям.
  // Время граждан: крупнейший эффект в часах (по умолчанию линия 1414), в пересчете на день.
  const cit = rows.filter(x => x.kind_key === 'citizen_time' && x.grp !== 'other')
    .sort((a, b) => (a.seq_no === CITIZEN_TIME_SEQ ? -1 : 0) - (b.seq_no === CITIZEN_TIME_SEQ ? -1 : 0) || b.v - a.v)[0];
  const sum = (key, grps) => rows.filter(x => x.kind_key === key && grps.includes(x.grp)).reduce((a, x) => ({ value: a.value + x.v, n: a.n + 1 }), { value: 0, n: 0 });
  const staffAll = sum('staff_time', ['done', 'work']);
  const staffDone = sum('staff_time', ['done']);
  const reportsDone = sum('reports', ['done']);
  const reportsAll = sum('reports', ['done', 'work']);
  const time = {
    citizen: cit ? { ...recLink(cit), per_day: cit.v / 365 } : null,
    staff: staffAll.n ? { per_year: staffAll.value, n: staffAll.n, status: staffDone.n === staffAll.n ? 'done' : 'work' } : null,
    reports: reportsAll.n ? (reportsDone.n
      ? { value: reportsDone.value, n: reportsDone.n, status: 'done' }
      : { value: reportsAll.value, n: reportsAll.n, status: 'work' }) : null,
  };

  const { rows: cyc } = await pool.query(`SELECT DISTINCT cycle FROM recommendation_effects WHERE section = 'registry' AND cycle IS NOT NULL`);
  const cycles = cyc.map(c => c.cycle).filter(c => ROMAN.includes(c)).sort((a, b) => ROMAN.indexOf(a) - ROMAN.indexOf(b));
  return { available: true, cycles, kinds, largest, people, time };
}

export async function getEffectsCoverage() {
  if (!(await effectsTableExists(pool))) return { available: false };
  const { rows } = await pool.query(`
    WITH recs AS (
      SELECT seq_no, min(cycle) AS cycle, min(coalesce(nullif(analysis_part, '—'), '')) AS part,
        bool_or(nature IN ${WITH_EFFECT}) AS eff, bool_or(nature IN ${WITH_SUM}) AS sum
      FROM recommendation_effects WHERE section = 'registry' AND seq_no IS NOT NULL GROUP BY seq_no
    )
    SELECT cycle, part, count(*)::int AS total, count(*) FILTER (WHERE eff)::int AS with_effect, count(*) FILTER (WHERE sum)::int AS with_sum
    FROM recs GROUP BY cycle, part`);
  if (!rows.length) return { available: false };
  const totals = { total: 0, with_effect: 0, with_sum: 0 };
  const byCycle = new Map(), byPart = new Map();
  for (const r of rows) {
    for (const k of Object.keys(totals)) totals[k] += r[k];
    const c = byCycle.get(r.cycle) ?? { cycle: r.cycle, total: 0, with_effect: 0 };
    c.total += r.total; c.with_effect += r.with_effect; byCycle.set(r.cycle, c);
    if (r.part) {
      const p = byPart.get(r.part) ?? { part: r.part, total: 0, with_effect: 0 };
      p.total += r.total; p.with_effect += r.with_effect; byPart.set(r.part, p);
    }
  }
  return {
    available: true,
    totals: { ...totals, scale_only: totals.with_effect - totals.with_sum },
    by_cycle: [...byCycle.values()].sort((a, b) => ROMAN.indexOf(a.cycle) - ROMAN.indexOf(b.cycle)),
    by_part: [...byPart.values()].sort((a, b) => b.with_effect - a.with_effect),
  };
}

// Фильтры списка: вид на странице «Эффекты» → виды в таблице.
export const LIST_KINDS = {
  budget: ['budget_year', 'budget_once'], staff: ['staff'], term: ['term'], docs: ['docs'], visits: ['visits'],
  time: ['citizen_time', 'staff_time'], reports: ['reports'], scale: ['scale'],
};
const KIND_ORDER = ['budget_year', 'budget_once', 'staff', 'visits', 'term', 'docs', 'citizen_time', 'staff_time', 'reports', 'other', 'scale'];

export async function listEffects({ kind = '', status = '', page = 1, limit = 50 }) {
  if (!(await effectsTableExists(pool))) return { available: false, rows: [], total: 0 };
  const values = [];
  const where = [`e.nature IN ${WITH_EFFECT}`];
  if (LIST_KINDS[kind]) { values.push(LIST_KINDS[kind]); where.push(`e.kind_key = ANY($${values.length})`); }
  let rows = await centerRows(where.join(' AND '), values);
  if (status === 'done' || status === 'work') rows = rows.filter(r => r.grp === status);
  rows.sort((a, b) => KIND_ORDER.indexOf(a.kind_key) - KIND_ORDER.indexOf(b.kind_key)
    || ((a.kind_key.startsWith('budget') ? b.v - a.v : 0)) || (b.v ?? b.value ?? 0) - (a.v ?? a.value ?? 0) || a.seq_no - b.seq_no);
  const total = rows.length;
  const off = (Math.max(1, page) - 1) * limit;
  return {
    available: true, total,
    rows: rows.slice(off, off + limit).map(r => ({
      id: r.id, seq_no: r.seq_no, rec_id: r.rec_id, cycle: r.cycle, part: r.analysis_part, title: r.short_title, org: r.responsible_org,
      kind: r.kind_key, type: r.type_raw, value: r.value, value_norm: r.v, unit: r.unit_raw, nature: r.nature,
      before: r.tb, after: r.ta, status: r.grp, status_text: r.status,
    })),
  };
}
