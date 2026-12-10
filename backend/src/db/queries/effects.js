import { pool } from '../pool.js';
import { EFFECT_KINDS, effectsTableExists } from '../../lib/effects.js';

// Сводка эффектов для Обзора. Правило подсчета описано в lib/effects.js (classifyEffect):
// на рекомендацию и вид берется наибольшее значение, разные виды не складываются.
// Реализованный эффект: «Исполнено». Потенциальный: «В работе» (из них просрочено отдельно).
// «Для снятия с контроля», «Не поддерживается» и записи без статуса в итог не входят.

const OVERDUE = `(btrim(lower(coalesce(r.status_normalized, ''))) like 'в работе%' and r.due_sort_key < current_date and r.due_parse_failed is not true)`;

function median(arr) {
  if (!arr.length) return null;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function bucket() { return { value: 0, n: 0, top: null }; }
function add(b, seq, v) {
  b.value += v; b.n += 1;
  if (!b.top || v > b.top.value) b.top = { seq_no: seq, value: v };
}

export async function getEffectsSummary({ includeMio }) {
  if (!(await effectsTableExists(pool))) return { available: false };

  const { rows: totalRows } = await pool.query(`SELECT count(*)::int AS n FROM registry_recommendations`);
  const { rows: cov } = await pool.query(`
    SELECT count(DISTINCT r.seq_no)::int AS n
    FROM registry_recommendations r
    WHERE EXISTS (SELECT 1 FROM recommendation_effects e WHERE e.section = 'registry' AND e.seq_no = r.seq_no)`);

  // Одна строка на рекомендацию и вид: наибольшее значение и статус рекомендации.
  const { rows } = await pool.query(`
    WITH e AS (
      SELECT seq_no, kind_key, max(value_norm) AS v
      FROM recommendation_effects
      WHERE section = 'registry' AND countable AND seq_no IS NOT NULL
      GROUP BY seq_no, kind_key
    ), r AS (
      SELECT DISTINCT ON (seq_no) seq_no, status_normalized, due_sort_key, due_parse_failed
      FROM registry_recommendations WHERE seq_no IS NOT NULL ORDER BY seq_no, id
    )
    SELECT e.seq_no, e.kind_key, e.v::float8 AS v,
      CASE
        WHEN btrim(lower(coalesce(r.status_normalized, ''))) like 'исполнено%' THEN 'done'
        WHEN ${OVERDUE} THEN 'late'
        WHEN btrim(lower(coalesce(r.status_normalized, ''))) like 'в работе%' THEN 'work'
        ELSE 'other'
      END AS grp
    FROM e JOIN r ON r.seq_no = e.seq_no`);

  // Сроки: типичное «с X до Y» по рекомендациям, где в анализе есть пара значений.
  const { rows: pairs } = await pool.query(`
    SELECT DISTINCT ON (e.seq_no) e.seq_no, e.value_before::float8 AS b, e.value_after::float8 AS a
    FROM recommendation_effects e
    JOIN registry_recommendations r ON r.seq_no = e.seq_no
    WHERE e.section = 'registry' AND e.kind_key = 'term' AND e.countable
      AND e.value_before IS NOT NULL AND e.value_after IS NOT NULL AND e.value_before > e.value_after
    ORDER BY e.seq_no, e.value_before DESC`);

  const kinds = EFFECT_KINDS.map(key => {
    const k = { key, realized: bucket(), potential: { ...bucket(), late_n: 0 }, other_n: 0, total_n: 0 };
    for (const r of rows.filter(x => x.kind_key === key)) {
      k.total_n += 1;
      if (r.grp === 'done') add(k.realized, r.seq_no, r.v);
      else if (r.grp === 'work' || r.grp === 'late') { add(k.potential, r.seq_no, r.v); if (r.grp === 'late') k.potential.late_n += 1; }
      else k.other_n += 1;
    }
    if (key === 'term') {
      k.term = { pairs: pairs.length, median_before: median(pairs.map(p => p.b)), median_after: median(pairs.map(p => p.a)) };
    }
    return k;
  });

  const out = {
    available: true,
    coverage: { with_effect: cov[0].n, total: totalRows[0].n },
    kinds,
  };

  if (includeMio) {
    // Эффекты МИО из анализов пока не связаны с записями раздела: без статусов, отдельной строкой.
    const { rows: mio } = await pool.query(`
      SELECT kind_key, coalesce(org_or_region, '') || '|' || coalesce(doc_no, 'id' || id) AS rec, max(value_norm)::float8 AS v
      FROM recommendation_effects
      WHERE section = 'mio' AND countable
      GROUP BY kind_key, rec`);
    const { rows: mioAll } = await pool.query(`
      SELECT count(DISTINCT coalesce(org_or_region, '') || '|' || coalesce(doc_no, 'id' || id))::int AS n
      FROM recommendation_effects WHERE section = 'mio'`);
    out.mio = {
      with_effect: mioAll[0].n,
      kinds: EFFECT_KINDS.map(key => {
        const b = bucket();
        for (const r of mio.filter(x => x.kind_key === key)) add(b, null, r.v);
        return { key, ...b, top: b.top ? { value: b.top.value } : null };
      }),
    };
  }
  return out;
}
