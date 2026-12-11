// Повторяет backend/src/lib/permissions.js, чтобы скрывать недоступные кнопки.
// Решает всегда сервер: эти проверки только для удобства интерфейса.
import type { AuthUser } from '@/pages/LoginPage';
import { isEditorRole, isManagerRole } from '@/lib/routes';

export const CLOSING_STATUSES = ['Исполнено', 'Для снятия с контроля', 'Снято с контроля'];
export const isClosing = (s: string | null | undefined) => !!s && CLOSING_STATUSES.includes(s);

export function inScope(user: AuthUser | null | undefined, rec: { region?: string | null; cycle?: string | null }): boolean {
  if (!user) return false;
  if (isManagerRole(user.role)) return true;
  if (user.role !== 'analyst') return false;
  // Закрепление выключено (решение 11.12.2026): исполнитель работает со всем реестром.
  if (!user.scope_enabled) return true;
  const region = (rec.region ?? '').trim();
  const cycle = (rec.cycle ?? '').trim();
  return (!!region && (user.scope_regions ?? []).includes(region)) || (!!cycle && (user.scope_cycles ?? []).includes(cycle));
}

export const canEditRecord = (user: AuthUser | null | undefined, rec: { region?: string | null; cycle?: string | null }) =>
  isEditorRole(user?.role) && inScope(user, rec);

/** Исполнитель закрывает рекомендацию только через утверждение руководителем. */
export const needsApproval = (user: AuthUser | null | undefined, status: string) =>
  !isManagerRole(user?.role) && isClosing(status);
