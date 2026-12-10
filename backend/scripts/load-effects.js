// Загрузка числовых эффектов рекомендаций из xlsx в таблицу recommendation_effects.
//   node scripts/load-effects.js <файл.xlsx> [--dry-run]
// Нужен DATABASE_URL. Таблица создается, если ее нет; старые эффекты заменяются целиком (одна транзакция).
import { pool } from '../src/db/pool.js';
import { readEffectsWorkbook, ensureEffectsTable, replaceEffects } from '../src/lib/effects.js';

const file = process.argv[2];
const dryRun = process.argv.includes('--dry-run');
if (!file) {
  console.error('Использование: node scripts/load-effects.js <файл.xlsx> [--dry-run]');
  process.exit(1);
}

const rows = await readEffectsWorkbook(file);
const by = {};
for (const r of rows) {
  const k = `${r.section}/${r.kind_key}${r.countable ? '' : ' (не в итоге)'}`;
  by[k] = (by[k] || 0) + 1;
}
console.log(`Прочитано эффектов: ${rows.length}`);
for (const [k, n] of Object.entries(by).sort()) console.log(`  ${k}: ${n}`);

const seqs = [...new Set(rows.filter(r => r.section === 'registry' && r.seq_no != null).map(r => r.seq_no))];
const { rows: found } = await pool.query(
  `SELECT count(DISTINCT seq_no)::int AS n FROM recommendations WHERE section = 'registry' AND seq_no = ANY($1::int[])`, [seqs]);
console.log(`П/п свода в файле: ${seqs.length}, найдено в реестре: ${found[0].n}`);

if (dryRun) {
  console.log('Пробный запуск: база не изменена.');
  await pool.end();
  process.exit(0);
}

const client = await pool.connect();
try {
  await client.query('BEGIN');
  await ensureEffectsTable(client);
  await replaceEffects(client, rows);
  await client.query('COMMIT');
  console.log(`Загружено: ${rows.length}`);
} catch (e) {
  await client.query('ROLLBACK');
  console.error(`Ошибка, база не изменена: ${e.message}`);
  process.exitCode = 1;
} finally {
  client.release();
  await pool.end();
}
