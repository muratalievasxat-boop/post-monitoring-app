import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import type { AuthUser } from '@/pages/LoginPage';
import { inputStyle, labelStyle, primaryBtn, secondaryBtn, postJson } from './ui';

export function ErrorBox({ children }: { children: React.ReactNode }) {
  return (
    <div role="alert" style={{ fontSize: 13, color: '#dc2626', background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 8, padding: '8px 12px' }}>
      {children}
    </div>
  );
}

/** Резервные коды показываются один раз: их нужно сохранить или распечатать. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const [saved, setSaved] = useState(false);
  function download() {
    const text = 'Резервные коды для входа в систему мониторинга рекомендаций.\n'
      + 'Каждый код действует один раз. Храните их отдельно от телефона.\n\n' + codes.join('\n') + '\n';
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'rezervnye-kody.txt'; a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ fontSize: 13, color: 'hsl(var(--muted-foreground))' }}>
        Сохраните резервные коды. Они нужны, если телефон потерян или недоступен. Каждый код действует один раз.
        Больше они показаны не будут.
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 6, fontFamily: 'var(--font-mono, monospace)', fontSize: 14,
        background: 'hsl(var(--muted, 210 20% 96%))', padding: 12, borderRadius: 8 }}>
        {codes.map(c => <div key={c}>{c}</div>)}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={download} style={secondaryBtn}>Скачать коды</button>
        <button type="button" onClick={() => { navigator.clipboard?.writeText(codes.join('\n')); setSaved(true); }} style={secondaryBtn}>Скопировать</button>
      </div>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
        <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} />
        Коды сохранены
      </label>
      <button type="button" disabled={!saved} onClick={onDone} style={primaryBtn(!saved)}>Готово</button>
    </div>
  );
}

/**
 * Подключение двухфакторного входа: пароль → QR-код → код из приложения → резервные коды.
 */
export function MfaSetup({ onEnabled, onCancel }: { onEnabled: (user: AuthUser) => void; onCancel?: () => void }) {
  const [stage, setStage] = useState<'password' | 'scan' | 'codes'>('password');
  const [password, setPassword] = useState('');
  const [secret, setSecret] = useState('');
  const [uri, setUri] = useState('');
  const [qr, setQr] = useState('');
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[]>([]);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!uri) return;
    QRCode.toDataURL(uri, { margin: 1, width: 200, errorCorrectionLevel: 'M' }).then(setQr).catch(() => setQr(''));
  }, [uri]);

  async function start(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      const r = await postJson('/api/auth/mfa/setup', { password });
      if (!r.ok) { setError(String(r.data.error || 'Ошибка')); return; }
      setSecret(String(r.data.secret)); setUri(String(r.data.otpauth_uri)); setStage('scan');
    } catch { setError('Не удалось подключиться к серверу'); }
    finally { setBusy(false); }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      const r = await postJson('/api/auth/mfa/enable', { code });
      if (!r.ok) { setError(String(r.data.error || 'Ошибка')); return; }
      setCodes(r.data.recovery_codes as string[]);
      setUser(r.data.user as AuthUser);
      setStage('codes');
    } catch { setError('Не удалось подключиться к серверу'); }
    finally { setBusy(false); }
  }

  if (stage === 'codes' && user) return <RecoveryCodes codes={codes} onDone={() => onEnabled(user)} />;

  if (stage === 'scan') {
    return (
      <form onSubmit={confirm} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: 'hsl(var(--muted-foreground))', display: 'flex', flexDirection: 'column', gap: 4 }}>
          <li>Установите на телефон приложение-аутентификатор: Google Authenticator, Microsoft Authenticator, Яндекс Ключ или аналог.</li>
          <li>Отсканируйте QR-код или введите ключ вручную.</li>
          <li>Введите шестизначный код из приложения.</li>
        </ol>
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          {qr ? <img src={qr} width={200} height={200} alt="QR-код для приложения-аутентификатора" style={{ background: '#fff', padding: 6, borderRadius: 8 }} />
              : <div style={{ width: 200, height: 200 }} />}
        </div>
        <div style={{ fontSize: 12, color: 'hsl(var(--muted-foreground))', textAlign: 'center' }}>
          Ключ для ручного ввода:<br />
          <code style={{ fontSize: 13, letterSpacing: 1, wordBreak: 'break-all', userSelect: 'all' }}>{secret.replace(/(.{4})/g, '$1 ').trim()}</code>
        </div>
        <div>
          <label style={labelStyle} htmlFor="mfa-code">Код из приложения</label>
          <input id="mfa-code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7}
            value={code} onChange={e => setCode(e.target.value)} required autoFocus style={{ ...inputStyle, letterSpacing: 4, fontSize: 18, textAlign: 'center' }} />
        </div>
        {error && <ErrorBox>{error}</ErrorBox>}
        <button type="submit" disabled={busy} style={primaryBtn(busy)}>{busy ? 'Проверка...' : 'Подключить'}</button>
        {onCancel && <button type="button" onClick={onCancel} style={secondaryBtn}>Отмена</button>}
      </form>
    );
  }

  return (
    <form onSubmit={start} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div>
        <label style={labelStyle} htmlFor="mfa-password">Текущий пароль</label>
        <input id="mfa-password" type="password" autoComplete="current-password" value={password}
          onChange={e => setPassword(e.target.value)} required autoFocus style={inputStyle} />
      </div>
      {error && <ErrorBox>{error}</ErrorBox>}
      <button type="submit" disabled={busy} style={primaryBtn(busy)}>{busy ? 'Проверка...' : 'Продолжить'}</button>
      {onCancel && <button type="button" onClick={onCancel} style={secondaryBtn}>Отмена</button>}
    </form>
  );
}
