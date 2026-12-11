// Загрузка файла эффектов из приложения (раздел «Импорт и экспорт», только admin).
// Проверка ничего не меняет и показывает итоги. Загрузка пересоздает recommendation_effects
// в одной транзакции; прежняя таблица сохраняется в схеме backup, журнал в effects_imports.
// Отмена возвращает таблицу из копии последней действующей загрузки.
import { EFFECT_KINDS, replaceEffects } from './effects.js';
import { planEffectLinks, loadLinkRecords, linkEffects } from './effectsLink.js';

const WITH_EFFECT = ['заявленный', 'расчетный', 'охват'];
const WITH_SUM = ['заявленный', 'расчетный'];

const grpOf = (s) => {
  const v = String(s || '').trim().toLowerCase();
  return v.startsWith('исполнено') ? 'done' : v.startsWith('в работе') ? 'work' : 'other';
};

async function tableExists(db, name) {
  const { rows } = await db.query('SELECT to_regclass($1) IS NOT NULL AS ok', [name]);
  return rows[0].ok;
}

export async function ensureImportsTable(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS effects_imports (
      id           serial PRIMARY KEY,
      created_at   timestamptz NOT NULL DEFAULT now(),
      created_by   text,
      file_name    text,
      rows_count   integer NOT NULL,
      backup_table text,
      undone_at    timestamptz,
      undone_by    text
    )`);
}

/** Итоги файла: строки, рекомендации, найденные в реестре, суммы по видам (статус из реестра). */
export async function summarizeEffects(db, rows) {
  const center = rows.filter(r => r.section === 'registry');
  const mio = rows.filter(r => r.section === 'mio');
  const seqs = [...new Set(center.filter(r => r.seq_no != null).map(r => r.seq_no))];
  // Сверка с реестром: какие рекомендации файла найдут свою запись (центр по П/п, области по номеру и тексту).
  const { links, stats: reconcile } = planEffectLinks(rows, await loadLinkRecords(db));
  const { rows: live } = await db.query(`SELECT id, status_normalized FROM registry_recommendations`);
  const liveStatus = new Map(live.map(r => [r.id, r.status_normalized]));
  // Статус берется из записи реестра центра; рекомендации, которые в центре не найдены, в итоги не входят.
  const status = new Map();
  for (const r of center) {
    const l = links.get(String(r.rec_key));
    if (l?.section === 'registry' && r.seq_no != null) status.set(r.seq_no, liveStatus.get(l.id));
  }

  const recSet = (list, pred) => new Set(list.filter(pred).map(r => r.rec_key)).size;
  // Наибольшее значение на рекомендацию и вид, как на Обзоре.
  const best = new Map();
  for (const r of center) {
    if (!EFFECT_KINDS.includes(r.kind_key) || !(r.value_norm > 0) || r.seq_no == null) continue;
    const k = `${r.seq_no}|${r.kind_key}`;
    if (!best.has(k) || r.value_norm > best.get(k).value_norm) best.set(k, r);
  }
  const kinds = Object.fromEntries(EFFECT_KINDS.map(k => [k, { done: { value: 0, n: 0 }, work: { value: 0, n: 0 } }]));
  for (const r of best.values()) {
    if (!status.has(r.seq_no)) continue;
    const g = grpOf(status.get(r.seq_no));
    if (g === 'other') continue;
    kinds[r.kind_key][g].value += Number(r.value_norm);
    kinds[r.kind_key][g].n += 1;
  }

  let current = null;
  if (await tableExists(db, 'public.recommendation_effects')) {
    const { rows: c } = await db.query('SELECT count(*)::int AS n FROM recommendation_effects');
    current = { rows: c[0].n };
  }
  return {
    rows: rows.length,
    center: {
      rows: center.length, recs: seqs.length, found: status.size,
      with_effect: recSet(center, r => WITH_EFFECT.includes(r.nature)),
      with_sum: recSet(center, r => WITH_SUM.includes(r.nature)),
    },
    mio: { rows: mio.length, recs: new Set(mio.map(r => r.rec_key)).size, with_effect: recSet(mio, r => WITH_EFFECT.includes(r.nature)) },
    kinds,
    current,
    reconcile,
  };
}

/** Загрузка: копия прежней таблицы, пересоздание, запись в журнал. Одна транзакция. */
export async function applyEffects(pool, rows, { fileName, userEmail }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['effects_import']);
    await ensureImportsTable(client);
    let backup = null;
    if (await tableExists(client, 'public.recommendation_effects')) {
      const ts = new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 17);
      backup = `backup.recommendation_effects_${ts}`;
      await client.query('CREATE SCHEMA IF NOT EXISTS backup');
      await client.query(`CREATE TABLE ${backup} AS TABLE public.recommendation_effects`);
    }
    await replaceEffects(client, rows);
    const { rows: j } = await client.query(
      `INSERT INTO effects_imports (created_by, file_name, rows_count, backup_table) VALUES ($1, $2, $3, $4) RETURNING id`,
      [userEmail || null, fileName || null, rows.length, backup]);
    await client.query('COMMIT');
    return { id: j[0].id, backup };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

export async function listEffectImports(db) {
  await ensureImportsTable(db);
  const { rows } = await db.query(`
    SELECT id, created_at, created_by, file_name, rows_count, backup_table IS NOT NULL AS has_backup, undone_at, undone_by
    FROM effects_imports ORDER BY id DESC LIMIT 20`);
  const active = rows.find(r => !r.undone_at);
  return rows.map(r => ({ ...r, can_undo: !!active && r.id === active.id }));
}

/** Отмена последней действующей загрузки: таблица возвращается к состоянию до нее. */
export async function undoEffectImport(pool, id, { userEmail }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['effects_import']);
    await ensureImportsTable(client);
    const { rows } = await client.query('SELECT * FROM effects_imports WHERE undone_at IS NULL ORDER BY id DESC LIMIT 1');
    const last = rows[0];
    if (!last || last.id !== id) {
      throw Object.assign(new Error('Отменить можно только последнюю действующую загрузку'), { status: 400 });
    }
    await client.query('DROP TABLE IF EXISTS public.recommendation_effects');
    if (last.backup_table) {
      if (!(await tableExists(client, last.backup_table))) {
        throw Object.assign(new Error('Резервная копия не найдена, отмена невозможна'), { status: 409 });
      }
      await client.query(`CREATE TABLE public.recommendation_effects AS TABLE ${last.backup_table}`);
      await client.query('CREATE INDEX IF NOT EXISTS recommendation_effects_seq_idx ON recommendation_effects (section, seq_no)');
      await client.query('CREATE INDEX IF NOT EXISTS recommendation_effects_kind_idx ON recommendation_effects (kind_key)');
      // Старые копии могли быть без связей с реестром: связи считаются заново.
      await linkEffects(client);
    }
    await client.query('UPDATE effects_imports SET undone_at = now(), undone_by = $2 WHERE id = $1', [id, userEmail || null]);
    await client.query('COMMIT');
    return { id, restored: !!last.backup_table };
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}
