// Раздел «Дебюрократизация МИО».
// Рекомендации МИО лежат в той же таблице recommendations, что и реестр,
// и отличаются колонкой section ('registry' или 'mio') и регионом.
// Так у них остаются статусы, история, ответственные и общая загрузка свода.
// Реестр и дашборд читают представление registry_recommendations,
// раздел МИО читает mio_recommendations.

export const REGIONS = [
  'Абай', 'Акмолинская область', 'Актюбинская область', 'Алматинская область',
  'Атырауская область', 'Восточно-Казахстанская область', 'Жамбылская область',
  'Жетісу', 'Западно-Казахстанская область', 'Карагандинская область',
  'Костанайская область', 'Кызылординская область', 'Мангистауская область',
  'Павлодарская область', 'Северо-Казахстанская область', 'Туркестанская область',
  'Ұлытау', 'город Алматы', 'город Астана', 'город Шымкент',
].map(r => (/^(Абай|Жетісу|Ұлытау)$/.test(r) ? `Область ${r}` : r));

// Порядок важен: «Алматинская» раньше «Алматы».
const REGION_PATTERNS = [
  [/жамбыл/i, 'Жамбылская область'],
  [/акмол/i, 'Акмолинская область'],
  [/акт[юо]б/i, 'Актюбинская область'],
  [/алматинск/i, 'Алматинская область'],
  [/алматы/i, 'город Алматы'],
  [/атырау/i, 'Атырауская область'],
  [/абай/i, 'Область Абай'],
  [/[ұу]лытау/i, 'Область Ұлытау'],
  [/костана/i, 'Костанайская область'],
  [/кызылорд/i, 'Кызылординская область'],
  [/манг[иы]ст/i, 'Мангистауская область'],
  [/северо-казахстан|(^|[^а-яё])ско([^а-яё]|$)/i, 'Северо-Казахстанская область'],
  [/астан/i, 'город Астана'],
  [/павлодар/i, 'Павлодарская область'],
  [/шымкент/i, 'город Шымкент'],
  [/туркестан/i, 'Туркестанская область'],
  [/западно-казахстан|(^|[^а-яё])зко([^а-яё]|$)/i, 'Западно-Казахстанская область'],
  [/карагандин/i, 'Карагандинская область'],
  [/жет[іи]су|жетысу/i, 'Область Жетісу'],
  [/восточно-казахстан|(^|[^а-яё])вко([^а-яё]|$)/i, 'Восточно-Казахстанская область'],
];

export function detectRegion(org) {
  const s = String(org || '');
  for (const [re, name] of REGION_PATTERNS) if (re.test(s)) return name;
  return null;
}

export async function ensureMioSchema(pool) {
  try {
    await pool.query(`ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS section text NOT NULL DEFAULT 'registry'`);
    await pool.query(`ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS region text`);
    // Номер пункта в плане региона. seq_no остается пустым: он принадлежит своду реестра.
    await pool.query(`ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS mio_no integer`);
    await pool.query(`CREATE INDEX IF NOT EXISTS idx_recommendations_section ON recommendations(section)`);
    // Представления пересоздаются при каждом старте, чтобы подхватить новые колонки таблицы.
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DROP VIEW IF EXISTS registry_recommendations');
      await client.query('DROP VIEW IF EXISTS mio_recommendations');
      await client.query(`CREATE VIEW registry_recommendations AS SELECT * FROM recommendations WHERE section = 'registry'`);
      await client.query(`CREATE VIEW mio_recommendations AS SELECT * FROM recommendations WHERE section = 'mio'`);
      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mio_transfers (
        id          serial PRIMARY KEY,
        created_at  timestamptz NOT NULL DEFAULT now(),
        created_by  text,
        responsible_org text NOT NULL,
        region      text NOT NULL,
        record_ids  integer[] NOT NULL,
        backups     text[],
        undone_at   timestamptz,
        undone_by   text
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mio_imports (
        id          serial PRIMARY KEY,
        created_at  timestamptz NOT NULL DEFAULT now(),
        created_by  text,
        region      text NOT NULL,
        file_name   text,
        inserted    integer NOT NULL DEFAULT 0,
        updated     integer NOT NULL DEFAULT 0,
        backups     text[]
      )
    `);
    // Объединение дублей: запись из файла сливается с перенесенной из реестра,
    // лишняя получает section = 'archived' и пропадает из обоих разделов.
    await pool.query(`
      CREATE TABLE IF NOT EXISTS mio_merges (
        id          serial PRIMARY KEY,
        created_at  timestamptz NOT NULL DEFAULT now(),
        created_by  text,
        region      text,
        pairs       jsonb NOT NULL,
        history_ids integer[],
        backups     text[],
        undone_at   timestamptz,
        undone_by   text
      )
    `);
    console.log('[migration] mio section ready');
  } catch (e) {
    console.error('[migration] mio section failed:', e.message);
  }
}
