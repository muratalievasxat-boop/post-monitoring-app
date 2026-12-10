import type { AuthUser } from './LoginPage';
import { MfaSetup } from '@/components/security/MfaSetup';
import { useI18n } from '@/i18n';
import { Button } from '@/components/ui';

// Для ролей, где второй фактор обязателен, работа начинается после его подключения.
export default function MfaRequiredPage({ user, onEnabled, onLogout }: { user: AuthUser; onEnabled: (user: AuthUser) => void; onLogout: () => void }) {
  const { t } = useI18n();
  return (
    <main className="st-auth">
      <div className="st-auth-card">
        <h1 className="st-h2">{t('security.requiredTitle')}</h1>
        <p className="st-dialog-text">{t('security.requiredText', { email: user.email })}</p>
        <MfaSetup onEnabled={onEnabled} />
        <Button variant="ghost" onClick={onLogout}>{t('security.logout')}</Button>
      </div>
    </main>
  );
}
