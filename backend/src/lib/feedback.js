// Отзывы об интерфейсе: кнопка «Оставить отзыв» на каждой странице и в карточке
// записи. Оставить отзыв может любой вошедший пользователь; список всех отзывов
// и отметку «обработано» видят администратор и руководитель управления.
import { pool } from '../db/pool.js';

export const FEEDBACK_MAX = 4000;
export const FEEDBACK_PER_HOUR = 30;

export async function ensureFeedbackSchema(db = pool) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS feedback (
      id serial PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      user_id integer,
      user_name text,
      user_email text,
      user_role text,
      page text,
      page_label text,
      url text,
      record_id integer,
      record_label text,
      text text NOT NULL,
      processed_at timestamptz,
      processed_by integer,
      processed_by_name text,
      note text
    )
  `);
  await db.query('CREATE INDEX IF NOT EXISTS idx_feedback_open ON feedback (created_at DESC) WHERE processed_at IS NULL');
  await db.query('CREATE INDEX IF NOT EXISTS idx_feedback_user ON feedback (user_id, created_at DESC)');
}

const clip = (v, n) => {
  if (v == null) return null;
  const s = String(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  return s ? s.slice(0, n) : null;
};

/**
 * Проверка отзыва, присланного из интерфейса. Возвращает { value } или { error }.
 * Страница и запись приходят из интерфейса и служат только подписью: права
 * на запись не проверяются, отзыв ничего не меняет в данных.
 */
export function validateFeedback(body) {
  const b = body && typeof body === 'object' ? body : {};
  const text = typeof b.text === 'string' ? b.text.replace(/\r\n/g, '\n').trim() : '';
  if (text.length < 3) return { error: 'Напишите отзыв (не короче 3 символов)' };
  if (text.length > FEEDBACK_MAX) return { error: `Отзыв длиннее ${FEEDBACK_MAX} символов` };
  let recordId = null;
  if (b.record_id != null && b.record_id !== '') {
    recordId = Number(b.record_id);
    if (!Number.isInteger(recordId) || recordId <= 0 || recordId > 2147483647) return { error: 'Неверный номер записи' };
  }
  const url = clip(b.url, 500);
  return {
    value: {
      text,
      page: clip(b.page, 60),
      page_label: clip(b.page_label, 200),
      // Только адрес внутри приложения (хэш-маршрут), без внешних ссылок.
      url: url && url.startsWith('#') ? url : null,
      record_id: recordId,
      record_label: clip(b.record_label, 200),
    },
  };
}

export function validateProcess(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (typeof b.processed !== 'boolean') return { error: 'Укажите processed: true или false' };
  const note = b.note == null ? undefined : clip(b.note, 2000);
  return { value: { processed: b.processed, note } };
}
