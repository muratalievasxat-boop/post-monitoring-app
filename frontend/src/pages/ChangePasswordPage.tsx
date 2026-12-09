import { useState, type FormEvent } from 'react';
import type { AuthUser } from './LoginPage';

interface Props {
  user: AuthUser;
  onChanged: (token: string, user: AuthUser) => void;
  onLogout: () => void;
}

const inputStyle: React.CSSProperties = {
  width: '100%', padding: '8px 12px', borderRadius: 8,
  border: '1px solid hsl(var(--border))', background: 'hsl(var(--background))',
  color: 'hsl(var(--foreground))', fontSize: 14, boxSizing: 'border-box',
};
const labelStyle: React.CSSProperties = {
  fontSize: 12, fontWeight: 600, color: 'hsl(var(--muted-foreground))', display: 'block', marginBottom: 5,
};

// Обязательная смена временного пароля при первом входе.
export default function ChangePasswordPage({ user, onChanged, onLogout }: Props) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (next.length < 10) { setError('Новый пароль должен быть не короче 10 символов'); return; }
    if (next !== repeat) { setError('Пароли не совпадают'); return; }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${localStorage.getItem('jwt')}` },
        body: JSON.stringify({ current_password: current, new_password: next }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error || 'Не удалось сменить пароль'); return; }
      onChanged(data.token, data.user);
    } catch {
      setError('Не удалось подключиться к серверу');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'hsl(var(--background))', padding: 16 }}>
      <div className="card" style={{ width: '100%', maxWidth: 380, padding: '32px 28px' }}>
        <div style={{ marginBottom: 20, textAlign: 'center' }}>
          <div style={{ fontSize: 22, fontWeight: 800, color: 'hsl(var(--foreground))', marginBottom: 6 }}>Смена пароля</div>
          <div style={{ fontSize: 13, color: 'hsl(var(--muted-foreground))' }}>
            {user.email}: вход выполнен по временному паролю. Задайте собственный пароль, не короче 10 символов, с буквами и цифрами.
          </div>
        </div>
        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div>
            <label style={labelStyle}>Временный пароль</label>
            <input type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} required autoFocus style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>Новый пароль</label>
            <input type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} required style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>Повторите новый пароль</label>
            <input type="password" autoComplete="new-password" value={repeat} onChange={e => setRepeat(e.target.value)} required style={inputStyle} />
          </div>
          {error && (
            <div style={{ fontSize: 13, color: '#cc2424', background: 'hsl(var(--status-overdue-soft))', border: '1px solid #fca5a5', borderRadius: 8, padding: '8px 12px' }}>{error}</div>
          )}
          <button type="submit" disabled={loading}
            style={{ marginTop: 4, padding: '10px 0', borderRadius: 8, border: 'none', background: '#1461b8', color: '#fff', fontWeight: 700, fontSize: 14, cursor: loading ? 'not-allowed' : 'pointer', opacity: loading ? 0.7 : 1 }}>
            {loading ? 'Сохранение...' : 'Сменить пароль'}
          </button>
          <button type="button" onClick={onLogout}
            style={{ padding: '8px 0', borderRadius: 8, border: '1px solid hsl(var(--border))', background: 'none', color: 'hsl(var(--muted-foreground))', fontSize: 13, cursor: 'pointer' }}>
            Выйти
          </button>
        </form>
      </div>
    </div>
  );
}
