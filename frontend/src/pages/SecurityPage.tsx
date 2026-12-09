import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheck, ShieldAlert, KeyRound } from 'lucide-react';
import type { AuthUser } from './LoginPage';
import { MfaSetup, RecoveryCodes, ErrorBox } from '@/components/security/MfaSetup';
import { inputStyle, labelStyle, primaryBtn, secondaryBtn, postJson } from '@/components/security/ui';

interface Me extends AuthUser {
  recovery_codes_left: number;
  mfa_required: boolean;
  last_login_at: string | null;
}

// Подтверждение паролем и кодом для отключения 2FA и новых резервных кодов.
function ConfirmForm({ action, onDone, onCancel }: {
  action: 'disable' | 'codes';
  onDone: (data: Record<string, unknown>) => void;
  onCancel: () => void;
}) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      const r = await postJson(action === 'disable' ? '/api/auth/mfa/disable' : '/api/auth/mfa/recovery-codes', { password, code });
      if (!r.ok) { setError(String(r.data.error || 'Ошибка')); return; }
      onDone(r.data);
    } catch { setError('Не удалось подключиться к серверу'); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 360 }}>
      <div>
        <label style={labelStyle} htmlFor="c-pass">Пароль</label>
        <input id="c-pass" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required autoFocus style={inputStyle} />
      </div>
      <div>
        <label style={labelStyle} htmlFor="c-code">Код из приложения или резервный код</label>
        <input id="c-code" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} required style={inputStyle} />
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="submit" disabled={busy} style={action === 'disable' ? { ...primaryBtn(busy), background: '#dc2626' } : primaryBtn(busy)}>
          {action === 'disable' ? 'Отключить' : 'Выпустить новые коды'}
        </button>
        <button type="button" onClick={onCancel} style={secondaryBtn}>Отмена</button>
      </div>
    </form>
  );
}

export default function SecurityPage({ onUserChange }: { onUserChange: (u: Partial<AuthUser>) => void }) {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'view' | 'setup' | 'disable' | 'codes'>('view');
  const [newCodes, setNewCodes] = useState<string[] | null>(null);

  const { data: me, isLoading } = useQuery<Me>({
    queryKey: ['/api/auth/me'],
    queryFn: async () => {
      const res = await fetch('/api/auth/me');
      if (!res.ok) throw new Error('Ошибка загрузки');
      return res.json();
    },
  });

  function refresh() { qc.invalidateQueries({ queryKey: ['/api/auth/me'] }); }

  if (isLoading || !me) {
    return <div className="content"><div className="card" style={{ padding: 24 }}>Загрузка...</div></div>;
  }

  return (
    <div className="content" style={{ gap: 16, maxWidth: 720 }}>
      <div className="card" style={{ padding: '20px 22px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          {me.mfa_enabled ? <ShieldCheck size={20} color="#059669" /> : <ShieldAlert size={20} color="#d97706" />}
          <span style={{ fontWeight: 700, fontSize: 16 }}>Двухфакторный вход</span>
          <span style={{
            marginLeft: 'auto', fontSize: 12, fontWeight: 600, borderRadius: 6, padding: '2px 8px',
            background: me.mfa_enabled ? '#05966915' : '#d9770615', color: me.mfa_enabled ? '#059669' : '#d97706',
          }}>{me.mfa_enabled ? 'Подключен' : 'Не подключен'}</span>
        </div>
        <div style={{ fontSize: 13, color: 'hsl(var(--muted-foreground))', marginBottom: 14 }}>
          Кроме пароля при входе запрашивается шестизначный код из приложения на телефоне. Украденного или подобранного
          пароля для входа будет недостаточно.
          {me.mfa_required && ' Для вашей роли двухфакторный вход обязателен.'}
        </div>

        {newCodes ? (
          <RecoveryCodes codes={newCodes} onDone={() => { setNewCodes(null); setMode('view'); refresh(); }} />
        ) : mode === 'setup' ? (
          <div style={{ maxWidth: 380 }}>
            <MfaSetup onCancel={() => setMode('view')} onEnabled={u => { onUserChange(u); setMode('view'); refresh(); }} />
          </div>
        ) : mode === 'disable' || mode === 'codes' ? (
          <ConfirmForm
            action={mode === 'disable' ? 'disable' : 'codes'}
            onCancel={() => setMode('view')}
            onDone={data => {
              if (mode === 'codes') setNewCodes(data.recovery_codes as string[]);
              else { onUserChange({ mfa_enabled: false }); setMode('view'); refresh(); }
            }}
          />
        ) : me.mfa_enabled ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
              <KeyRound size={14} /> Осталось резервных кодов: <strong>{me.recovery_codes_left}</strong>
              {me.recovery_codes_left <= 3 && <span style={{ color: '#d97706' }}> (выпустите новые)</span>}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setMode('codes')} style={secondaryBtn}>Новые резервные коды</button>
              {!me.mfa_required && (
                <button type="button" onClick={() => setMode('disable')} style={{ ...secondaryBtn, color: '#dc2626', borderColor: '#fca5a5' }}>Отключить</button>
              )}
            </div>
          </div>
        ) : (
          <button type="button" onClick={() => setMode('setup')} style={primaryBtn()}>Подключить</button>
        )}
      </div>

      <div className="card" style={{ padding: '16px 22px', fontSize: 13, color: 'hsl(var(--muted-foreground))' }}>
        {me.last_login_at && <div>Последний вход: {new Date(me.last_login_at).toLocaleString('ru')}</div>}
        <div style={{ marginTop: 4 }}>
          Кнопка «Выйти» завершает сеансы на всех устройствах. Если телефон с приложением потерян, войдите по резервному
          коду и подключите вход заново или обратитесь к администратору.
        </div>
      </div>
    </div>
  );
}
