import { LayoutDashboard, Table2, Briefcase, MoreHorizontal } from 'lucide-react';
import type { AuthUser } from '@/pages/LoginPage';
import type { TabId } from '@/lib/routes';
import { useI18n, type TKey } from '@/i18n';

interface BottomNavProps {
  current: TabId;
  onChange: (tab: TabId) => void;
  user: AuthUser | null;
  onOpenMore: () => void;
  isDrawerOpen: boolean;
}

const NAV_ITEMS: { id: TabId; label: TKey; icon: React.FC<{ size: number; strokeWidth: number }> }[] = [
  { id: 'dashboard', label: 'nav.overview', icon: LayoutDashboard },
  { id: 'registry',  label: 'nav.registry', icon: Table2 },
  { id: 'cases',     label: 'nav.cases',    icon: Briefcase },
];

export function BottomNav({ current, onChange, user, onOpenMore, isDrawerOpen }: BottomNavProps) {
  const { t } = useI18n();
  const isMore = current !== 'dashboard' && current !== 'registry' && current !== 'cases' && current !== 'cases-dashboard';

  if (isDrawerOpen) return null;

  return (
    <nav className="bottom-nav" aria-label="Нижняя навигация">
      {NAV_ITEMS.filter(({ id }) => !(user?.role === 'monitor' && id === 'cases')).map(({ id, label, icon: Icon }) => {
        const isActive = current === id || (id === 'cases' && current === 'cases-dashboard');
        return (
          <button
            key={id}
            type="button"
            className={`bottom-nav-btn${isActive ? ' bottom-nav-btn--active' : ''}`}
            onClick={() => onChange(id)}
            aria-label={t(label)}
            aria-current={isActive ? 'page' : undefined}
          >
            <Icon size={20} strokeWidth={isActive ? 2.2 : 1.6} />
            <span>{t(label)}</span>
          </button>
        );
      })}
      <button
        type="button"
        className={`bottom-nav-btn${isMore ? ' bottom-nav-btn--active' : ''}`}
        onClick={onOpenMore}
        aria-label={t('nav.more')}
      >
        <MoreHorizontal size={20} strokeWidth={isMore ? 2.2 : 1.6} />
        <span>{t('nav.more')}</span>
      </button>
    </nav>
  );
}
