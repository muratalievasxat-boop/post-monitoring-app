import type { TKey } from '@/i18n';

// Разделы и их адреса (хэш-маршруты, как в макете). Внутренние id разделов прежние.
export type TabId = 'dashboard' | 'effects' | 'registry' | 'update' | 'export' | 'cases' | 'users' | 'cases-dashboard' | 'cycles' | 'debureau' | 'security' | 'audit' | 'feedback';
export type Role = 'admin' | 'head' | 'analyst' | 'leadership' | 'td' | 'viewer' | 'monitor';
export type NavGroup = 'monitoring' | 'td' | 'admin' | 'profile';

export interface RouteDef { id: TabId; hash: string; label: TKey; group: NavGroup; roles: Role[] }

// Права повторяют проверки бэкенда (requireRole в backend/src/routes).
export const ROUTES: RouteDef[] = [
  { id: 'dashboard',       hash: 'overview',  label: 'nav.overview',  group: 'monitoring', roles: ['admin', 'head', 'analyst', 'leadership', 'viewer', 'monitor'] },
  { id: 'effects',         hash: 'effects',   label: 'nav.effects',   group: 'monitoring', roles: ['admin', 'head', 'analyst', 'leadership', 'viewer', 'monitor'] },
  { id: 'debureau',        hash: 'regions',   label: 'nav.regions',   group: 'monitoring', roles: ['admin', 'head', 'analyst', 'leadership', 'viewer'] },
  { id: 'registry',        hash: 'registry',  label: 'nav.registry',  group: 'monitoring', roles: ['admin', 'head', 'analyst', 'leadership', 'viewer', 'monitor'] },
  { id: 'cases',           hash: 'cases',     label: 'nav.cases',     group: 'td',         roles: ['admin', 'head', 'analyst', 'leadership', 'viewer', 'td'] },
  { id: 'cases-dashboard', hash: 'analytics', label: 'nav.analytics', group: 'td',         roles: ['admin', 'head', 'analyst', 'leadership', 'viewer'] },
  { id: 'update',          hash: 'history',   label: 'nav.history',   group: 'admin',      roles: ['admin', 'head', 'analyst', 'leadership'] },
  { id: 'cycles',          hash: 'cycles',    label: 'nav.cycles',    group: 'admin',      roles: ['admin', 'head', 'analyst'] },
  { id: 'export',          hash: 'data',      label: 'nav.data',      group: 'admin',      roles: ['admin', 'head', 'analyst'] },
  { id: 'users',           hash: 'users',     label: 'nav.users',     group: 'admin',      roles: ['admin'] },
  { id: 'audit',           hash: 'audit',     label: 'nav.audit',     group: 'admin',      roles: ['admin', 'head'] },
  { id: 'feedback',        hash: 'feedback',  label: 'nav.feedback',  group: 'admin',      roles: ['admin', 'head'] },
  // Открывается из меню профиля, в сайдбаре не показывается.
  { id: 'security',        hash: 'security',  label: 'nav.security',  group: 'profile',    roles: ['admin', 'head', 'analyst', 'leadership', 'viewer', 'monitor', 'td'] },
];

export const GROUP_ORDER: NavGroup[] = ['monitoring', 'td', 'admin'];

export function routesFor(role: Role | undefined): RouteDef[] {
  return role ? ROUTES.filter(r => r.roles.includes(role)) : [];
}

export function canOpen(role: Role | undefined, tab: TabId): boolean {
  return routesFor(role).some(r => r.id === tab);
}

export function defaultTab(role: Role | undefined): TabId {
  return role === 'td' ? 'cases' : 'dashboard';
}

export function routeById(id: TabId): RouteDef | undefined { return ROUTES.find(r => r.id === id); }

export function tabFromHash(hash: string): TabId | null {
  const h = hash.replace(/^#\/?/, '').split(/[?/]/)[0];
  // «Аналитика реестра» вошла в Обзор (10.12): старые ссылки ведут на Обзор.
  if (h === 'registry-analytics') return 'dashboard';
  // «Кейсы» вошли в «Эффекты» (11.12): старый адрес #stories ведет к блоку кейсов.
  if (h === 'stories') return 'effects';
  return ROUTES.find(r => r.hash === h)?.id ?? null;
}

export function hashFor(tab: TabId): string { return '#' + (routeById(tab)?.hash ?? 'overview'); }

// Группы ролей повторяют backend/src/lib/permissions.js.
export const isManagerRole = (role: Role | undefined) => role === 'admin' || role === 'head';
export const isEditorRole = (role: Role | undefined) => role === 'admin' || role === 'head' || role === 'analyst';
/** Выгрузки Excel: редакторы и руководство (просмотр). */
export const isDownloaderRole = (role: Role | undefined) => isEditorRole(role) || role === 'leadership';
