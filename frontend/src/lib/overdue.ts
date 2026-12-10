// Просрочка записи, как ее считает бэкенд (backend/src/db/queries/recommendations.js):
// реестр: статус «В работе» и срок истек; МИО: любой незакрытый статус и срок истек.

interface DueRec { status_normalized?: string | null; due_sort_key?: string | null; due_parse_failed?: boolean | null }

export function isOpenStatus(status: string | null | undefined, mio: boolean): boolean {
  const s = (status ?? '').trim().toLowerCase();
  if (!mio) return s.startsWith('в работе');
  if (s === 'исполнено' || s === 'для снятия с контроля' || s === 'снято с контроля') return false;
  return !s.startsWith('не поддерживается');
}

/** Дней просрочки или null, если запись не просрочена. */
export function overdueDays(r: DueRec, mio = false, today = new Date()): number | null {
  if (!r.due_sort_key || r.due_parse_failed || !isOpenStatus(r.status_normalized, mio)) return null;
  const due = new Date(`${String(r.due_sort_key).slice(0, 10)}T00:00:00`);
  const d0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((d0.getTime() - due.getTime()) / 86_400_000);
  return days > 0 ? days : null;
}
