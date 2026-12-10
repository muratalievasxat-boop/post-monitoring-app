import type { AuthUser } from './LoginPage';
import { MfaSetup } from '@/components/security/MfaSetup';
import { secondaryBtn } from '@/components/security/ui';

// Для ролей, где второй фактор обязателен, работа начинается после его подключения.
export default function MfaRequiredPage({ user, onEnabled, onLogout }: {
  user: AuthUser;
  onEnabled: (user: AuthUser) => void;
  onLogout: () => void;
}) {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'var(--bg)', padding: 16 }}>
      <div className="card" style={{ width: '100%', maxWidth: 420, padding: '28px 26px' }}>
        <div style={{ marginBottom: 16, textAlign: 'center' }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'var(--text)', marginBottom: 6 }}>Двухфакторный вход</div>
          <div style={{ fontSize: 13, color: 'var(--muted)' }}>
            {user.email}: для вашей роли вход по паролю и коду с телефона обязателен. Подключение занимает около минуты.
          </div>
        </div>
        <MfaSetup onEnabled={onEnabled} />
        <button type="button" onClick={onLogout} style={{ ...secondaryBtn, width: '100%', marginTop: 10, color: 'var(--muted)' }}>Выйти</button>
      </div>
    </div>
  );
}
