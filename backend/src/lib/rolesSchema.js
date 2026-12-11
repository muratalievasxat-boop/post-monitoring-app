// Миграция для ролей «Руководитель управления» и «Исполнитель».
// Только добавляет: новая роль в ограничении, новые колонки и таблица.
// Ничего не удаляет и не переписывает; повторный запуск безопасен.
import { ROLES } from './permissions.js';

export async function ensureRolesSchema(db) {
  const q = (sql) => db.query(sql);
  // Роль head. Ограничение пересоздается в одной транзакции, чтобы таблица
  // ни на миг не осталась без проверки.
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check');
    await client.query(`ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN (${ROLES.map(r => `'${r}'`).join(',')}))`);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  // Закрепленные за исполнителем регионы и циклы.
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS scope_regions text[] NOT NULL DEFAULT '{}'`);
  await q(`ALTER TABLE users ADD COLUMN IF NOT EXISTS scope_cycles text[] NOT NULL DEFAULT '{}'`);

  // Автор и вид записи в истории: смена статуса, комментарий, заявка на закрытие,
  // ее утверждение или возврат. Старые записи остаются без автора.
  await q('ALTER TABLE status_history ADD COLUMN IF NOT EXISTS kind text');
  await q('ALTER TABLE status_history ADD COLUMN IF NOT EXISTS changed_by integer');
  await q('ALTER TABLE status_history ADD COLUMN IF NOT EXISTS changed_by_name text');

  // Заявка исполнителя на закрытие. Статус записи не меняется до утверждения,
  // поэтому сводки и дашборд считают ее по-прежнему.
  await q('ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS closure_status text');
  await q('ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS closure_comment text');
  await q('ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS closure_by integer');
  await q('ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS closure_by_name text');
  await q('ALTER TABLE recommendations ADD COLUMN IF NOT EXISTS closure_at timestamptz');
  await q('CREATE INDEX IF NOT EXISTS idx_recommendations_closure ON recommendations (closure_at) WHERE closure_status IS NOT NULL');

  // Подтверждающие документы к рекомендации.
  await q(`
    CREATE TABLE IF NOT EXISTS recommendation_attachments (
      id serial PRIMARY KEY,
      record_id integer NOT NULL REFERENCES recommendations(id) ON DELETE CASCADE,
      filename text NOT NULL,
      mimetype text NOT NULL,
      size_bytes integer NOT NULL,
      data bytea NOT NULL,
      uploaded_by integer,
      uploaded_by_name text,
      created_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await q('CREATE INDEX IF NOT EXISTS idx_rec_attachments_record ON recommendation_attachments (record_id)');
}
