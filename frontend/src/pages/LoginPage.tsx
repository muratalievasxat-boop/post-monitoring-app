import { useState, type FormEvent } from 'react';

interface LoginPageProps {
  onLogin: (token: string, user: AuthUser) => void;
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: 'admin' | 'analyst' | 'td' | 'viewer' | 'monitor';
  td_name?: string;
  must_change_password?: boolean;
  mfa_enabled?: boolean;
  mfa_setup_required?: boolean;
}

export default function LoginPage({ onLogin }: LoginPageProps) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Второй шаг входа: код из приложения-аутентификатора или резервный код.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Ошибка входа'); return; }
      if (data.mfa_required) { setMfaToken(data.mfa_token); setPassword(''); setCode(''); return; }
      localStorage.setItem('jwt', data.token);
      onLogin(data.token, data.user);
    } catch {
      setError('Не удалось подключиться к серверу');
    } finally {
      setLoading(false);
    }
  }

  async function handleCode(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login/mfa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mfa_token: mfaToken, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Ошибка входа');
        if (data.mfa_expired || res.status === 423) setMfaToken(null);
        return;
      }
      localStorage.setItem('jwt', data.token);
      onLogin(data.token, data.user);
    } catch {
      setError('Не удалось подключиться к серверу');
    } finally {
      setLoading(false);
    }
  }

  const fieldStyle: React.CSSProperties = {
    width: '100%', padding: '8px 12px', borderRadius: 8,
    border: '1px solid hsl(var(--border))', background: 'hsl(var(--background))',
    color: 'hsl(var(--foreground))', fontSize: 14, boxSizing: 'border-box',
  };

  if (mfaToken) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'hsl(var(--background))', padding: '16px' }}>
        <div className="card" style={{ width: '100%', maxWidth: 360, padding: '32px 28px' }}>
          <div style={{ marginBottom: 20, textAlign: 'center' }}>
            <div style={{ fontSize: 24, fontWeight: 800, color: 'hsl(var(--foreground))', marginBottom: 6 }}>Код подтверждения</div>
            <div style={{ fontSize: 13, color: 'hsl(var(--muted-foreground))' }}>
              {useRecovery ? 'Введите один из резервных кодов (вида ABCD-EFGH).' : 'Введите шестизначный код из приложения-аутентификатора на телефоне.'}
            </div>
          </div>
          <form onSubmit={handleCode} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <input
              key={useRecovery ? 'r' : 't'}
              value={code}
              onChange={e => setCode(e.target.value)}
              required
              autoFocus
              aria-label={useRecovery ? 'Резервный код' : 'Код из приложения'}
              inputMode={useRecovery ? 'text' : 'numeric'}
              autoComplete="one-time-code"
              maxLength={useRecovery ? 12 : 7}
              placeholder={useRecovery ? 'ABCD-EFGH' : '123456'}
              style={{ ...fieldStyle, fontSize: 20, letterSpacing: 4, textAlign: 'center' }}
            />
            {error && (
              <div role="alert" style={{ fontSize: 13, color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 8, padding: '8px 12px' }}>{error}</div>
            )}
            <button type="submit" disabled={loading}
              style={{ padding: '10px 0', borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: 14, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1 }}>
              {loading ? 'Проверка...' : 'Войти'}
            </button>
            <button type="button" onClick={() => { setUseRecovery(r => !r); setCode(''); setError(null); }}
              style={{ background: 'none', border: 'none', color: '#2563eb', fontSize: 13, cursor: 'pointer' }}>
              {useRecovery ? 'Ввести код из приложения' : 'Нет доступа к телефону? Резервный код'}
            </button>
            <button type="button" onClick={() => { setMfaToken(null); setError(null); }}
              style={{ background: 'none', border: 'none', color: 'hsl(var(--muted-foreground))', fontSize: 13, cursor: 'pointer' }}>
              Назад
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      background: 'hsl(var(--background))', padding: '16px',
    }}>
      <div className="card" style={{ width: '100%', maxWidth: 360, padding: '32px 28px' }}>
        <div style={{ marginBottom: 24, textAlign: 'center' }}>
          <div style={{ fontSize: 28, fontWeight: 800, color: 'hsl(var(--foreground))', marginBottom: 4 }}>Вход</div>
          <div style={{ fontSize: 13, color: 'hsl(var(--muted-foreground))' }}>Система мониторинга дебюрократизации</div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'hsl(var(--muted-foreground))', display: 'block', marginBottom: 5 }}>
              Email
            </label>
            <input
              type="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              required
              autoFocus
              placeholder="name@example.kz"
              autoComplete="username"
              style={{
                width: '100%', padding: '8px 12px', borderRadius: 8,
                border: '1px solid hsl(var(--border))', background: 'hsl(var(--background))',
                color: 'hsl(var(--foreground))', fontSize: 14, boxSizing: 'border-box',
              }}
            />
          </div>
          <div>
            <label style={{ fontSize: 12, fontWeight: 600, color: 'hsl(var(--muted-foreground))', display: 'block', marginBottom: 5 }}>
              Пароль
            </label>
            <input
              type="password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              required
              placeholder="••••••••"
              autoComplete="current-password"
              style={{
                width: '100%', padding: '8px 12px', borderRadius: 8,
                border: '1px solid hsl(var(--border))', background: 'hsl(var(--background))',
                color: 'hsl(var(--foreground))', fontSize: 14, boxSizing: 'border-box',
              }}
            />
          </div>

          {error && (
            <div style={{ fontSize: 13, color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 8, padding: '8px 12px' }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              marginTop: 4, padding: '10px 0', borderRadius: 8, border: 'none',
              background: '#2563eb', color: '#fff', fontWeight: 700, fontSize: 14,
              cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1,
            }}
          >
            {loading ? 'Вход...' : 'Войти'}
          </button>
        </form>
      </div>
    </div>
  );
}
