import type { TKey } from '@/i18n';

// Разделы и их адреса (хэш-маршруты, как в макете). Внутренние id разделов прежние.
export type TabId = 'dashboard' | 'effects' | 'stories' | 'registry' | 'update' | 'export' | 'cases' | 'users' | 'cases-dashboard' | 'cycles' | 'debureau' | 'security' | 'audit';
export type Role = 'admin' | 'analyst' | 'td' | 'viewer' | 'monitor';
export type NavGroup = 'monitoring' | 'td' | 'admin' | 'profile';

export interface RouteDef { id: TabId; hash: string; label: TKey; group: NavGroup; roles: Role[] }

// Права повторяют проверки бэкенда (requireRole в backend/src/routes).
export const ROUTES: RouteDef[] = [
  { id: 'dashboard',       hash: 'overview',  label: 'nav.overview',  group: 'monitoring', roles: ['admin', 'analyst', 'viewer', 'monitor'] },
  { id: 'effects',         hash: 'effects',   label: 'nav.effects',   group: 'monitoring', roles: ['admin', 'analyst', 'viewer', 'monitor'] },
  { id: 'stories',         hash: 'stories',   label: 'nav.stories',   group: 'monitoring', roles: ['admin', 'analyst', 'viewer', 'monitor'] },
  { id: 'debureau',        hash: 'regions',   label: 'nav.regions',   group: 'monitoring', roles: ['admin', 'analyst', 'viewer'] },
  { id: 'registry',        hash: 'registry',  label: 'nav.registry',  group: 'monitoring', roles: ['admin', 'analyst', 'viewer', 'monitor'] },
  { id: 'cases',           hash: 'cases',     label: 'nav.cases',     group: 'td',         roles: ['admin', 'analyst', 'viewer', 'td'] },
  { id: 'cases-dashboard', hash: 'analytics', label: 'nav.analytics', group: 'td',         roles: ['admin', 'analyst', 'viewer'] },
  { id: 'update',          hash: 'history',   label: 'nav.history',   group: 'admin',      roles: ['admin', 'analyst'] },
  { id: 'cycles',          hash: 'cycles',    label: 'nav.cycles',    group: 'admin',      roles: ['admin', 'analyst'] },
  { id: 'export',          hash: 'data',      label: 'nav.data',      group: 'admin',      roles: ['admin', 'analyst'] },
  { id: 'users',           hash: 'users',     label: 'nav.users',     group: 'admin',      roles: ['admin'] },
  { id: 'audit',           hash: 'audit',     label: 'nav.audit',     group: 'admin',      roles: ['admin'] },
  // Открывается из меню профиля, в сайдбаре не показывается.
  { id: 'security',        hash: 'security',  label: 'nav.security',  group: 'profile',    roles: ['admin', 'analyst', 'viewer', 'monitor', 'td'] },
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
  return ROUTES.find(r => r.hash === h)?.id ?? null;
}

export function hashFor(tab: TabId): string { return '#' + (routeById(tab)?.hash ?? 'overview'); }
