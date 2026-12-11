import React, { useEffect, useRef } from 'react';
import { LayoutGrid, TrendingUp, Map, FileText, Briefcase, BarChart3, History, CalendarRange, Database, Users, ScrollText, ShieldCheck, MessageSquareText, X, type LucideIcon } from 'lucide-react';
import type { AuthUser } from '@/pages/LoginPage';
import { useI18n, KK_READY } from '@/i18n';
import { GROUP_ORDER, routesFor, hashFor, type TabId } from '@/lib/routes';

export type { TabId };

const ICONS: Record<TabId, LucideIcon> = {
  dashboard: LayoutGrid, effects: TrendingUp, debureau: Map, registry: FileText,
  cases: Briefcase, 'cases-dashboard': BarChart3,
  update: History, cycles: CalendarRange, export: Database, users: Users, audit: ScrollText, feedback: MessageSquareText, security: ShieldCheck,
};

interface SidebarProps {
  current: TabId;
  onChange: (tab: TabId) => void;
  user: AuthUser | null;
  isOpen?: boolean;
  onClose?: () => void;
  demo?: boolean;
}

/** Логотип: столбчатая диаграмма в квадрате основного цвета. */
export function BrandMark() {
  return (
    <span className="st-brand-mark" aria-hidden="true">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M3 20h18M6 17v-5m6 5V6m6 11V10" /></svg>
    </span>
  );
}

export const Sidebar: React.FC<SidebarProps> = ({ current, onChange, user, isOpen = false, onClose, demo }) => {
  const { t, lang, setLang } = useI18n();
  const routes = routesFor(user?.role);
  const closeRef = useRef<HTMLButtonElement>(null);
  // Выдвижное меню: при открытии фокус переходит в него.
  useEffect(() => { if (isOpen) closeRef.current?.focus(); }, [isOpen]);

  return (
    <aside id="st-sidebar" className={`st-sidebar${isOpen ? ' st-sidebar--open' : ''}`} aria-label={t('nav.label')}>
      <div className="st-brand">
        <BrandMark />
        <div>
          <div className="st-brand-title">{t('app.title')}</div>
          <div className="st-brand-sub">{t('app.subtitle')}</div>
        </div>
        {onClose && (
          <button ref={closeRef} type="button" className="st-icon-btn st-sidebar-close" onClick={onClose} aria-label={t('nav.closeMenu')}>
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>

      <nav className="st-nav">
        {GROUP_ORDER.map(group => {
          const items = routes.filter(r => r.group === group);
          if (!items.length) return null;
          return (
            <div className="st-nav-group" key={group} role="group" aria-labelledby={`st-nav-${group}`}>
              <div className="st-nav-label" id={`st-nav-${group}`}>{t(`nav.groups.${group}`)}</div>
              {items.map(r => {
                const Icon = ICONS[r.id];
                const active = current === r.id;
                return (
                  <a
                    key={r.id}
                    href={hashFor(r.id)}
                    className={`st-nav-item${active ? ' is-active' : ''}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={e => { e.preventDefault(); onChange(r.id); }}
                  >
                    <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                    <span>{t(r.label)}</span>
                  </a>
                );
              })}
            </div>
          );
        })}
      </nav>

      <div className="st-sidebar-foot">
        {KK_READY && (
          <div className="st-seg" role="group" aria-label={t('lang.label')}>
            <button type="button" aria-pressed={lang === 'ru'} onClick={() => setLang('ru')}>{t('lang.ru')}</button>
            <button type="button" aria-pressed={lang === 'kk'} onClick={() => setLang('kk')}>{t('lang.kk')}</button>
          </div>
        )}
        {demo && <div className="st-foot-note">{t('app.demoNote')}</div>}
      </div>
    </aside>
  );
};
