import React, { useEffect, useRef, useState } from 'react';
import { Menu, Moon, Sun, LogOut, ShieldCheck } from 'lucide-react';
import type { AuthUser } from '@/pages/LoginPage';
import { useI18n, formatLongDate } from '@/i18n';
import type { TKey } from '@/i18n';
import { FeedbackButton } from '@/components/feedback/FeedbackDialog';

interface TopbarProps {
  group?: TKey;
  page: TKey;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onMenuToggle?: () => void;
  menuOpen?: boolean;
  user?: AuthUser | null;
  onLogout: () => void;
  onOpenSecurity?: () => void;
  demo?: boolean;
  /** Раздел для отзыва (хэш без #). */
  pageId?: string;
}

export function userInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

export const Topbar: React.FC<TopbarProps> = ({ group, page, theme, onToggleTheme, onMenuToggle, menuOpen, user, onLogout, onOpenSecurity, demo, pageId }) => {
  const { t, dict } = useI18n();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="st-topbar">
      {onMenuToggle && (
        <button type="button" className="st-icon-btn st-menu-btn" onClick={onMenuToggle} aria-label={t('nav.openMenu')} aria-expanded={menuOpen} aria-controls="st-sidebar">
          <Menu size={20} aria-hidden="true" />
        </button>
      )}
      <nav className="st-crumbs" aria-label="breadcrumb">
        {group && <><span>{t(group)}</span><span className="st-crumbs-sep" aria-hidden="true">/</span></>}
        <b aria-current="page">{t(page)}</b>
      </nav>
      <div className="st-topbar-right">
        <span className="st-slice">{t('app.sliceOn', { date: formatLongDate(new Date(), dict) })}</span>
        {demo && <span className="st-demo-dot">{t('app.demoMarker')}</span>}
        {user && pageId && <FeedbackButton context={() => ({ page: pageId, pageLabel: t(page), url: window.location.hash || `#${pageId}` })} />}
        {user && (
          <div className="st-profile" ref={boxRef}>
            <button type="button" className="st-avatar" aria-haspopup="menu" aria-expanded={open} aria-label={`${t('profile.menu')}: ${user.name}`} onClick={() => setOpen(o => !o)}>
              {userInitials(user.name)}
            </button>
            {open && (
              <div className="st-menu" role="menu">
                <div className="st-menu-head">
                  <div className="st-menu-name">{user.name}</div>
                  <div className="st-menu-sub">{t(`roles.${user.role}`)}</div>
                </div>
                <button type="button" role="menuitem" className="st-menu-item" onClick={onToggleTheme}>
                  {theme === 'light' ? <Moon size={16} aria-hidden="true" /> : <Sun size={16} aria-hidden="true" />}
                  {theme === 'light' ? t('profile.themeDark') : t('profile.themeLight')}
                </button>
                {onOpenSecurity && (
                  <button type="button" role="menuitem" className="st-menu-item" onClick={() => { setOpen(false); onOpenSecurity(); }}>
                    <ShieldCheck size={16} aria-hidden="true" />
                    {t('nav.security')}
                    {!user.mfa_enabled && <span className="st-menu-flag">{t('profile.mfaOff')}</span>}
                  </button>
                )}
                <button type="button" role="menuitem" className="st-menu-item" onClick={onLogout}>
                  <LogOut size={16} aria-hidden="true" />
                  {t('profile.logout')}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
