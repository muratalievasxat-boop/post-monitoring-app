import { useEffect, useState, type FormEvent } from 'react';
import QRCode from 'qrcode';
import type { AuthUser } from '@/pages/LoginPage';
import { useI18n } from '@/i18n';
import { Button, Field } from '@/components/ui';
import { postJson } from './ui';

export function ErrorBox({ children }: { children: React.ReactNode }) {
  return <div role="alert" className="st-msg st-msg--err">{children}</div>;
}

/** Резервные коды показываются один раз: их нужно сохранить или распечатать. */
export function RecoveryCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const { t } = useI18n();
  const [saved, setSaved] = useState(false);
  function download() {
    const text = `${t('security.codesFileHead').replace(/\\n/g, '\n')}\n\n${codes.join('\n')}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'rezervnye-kody.txt'; a.click();
    URL.revokeObjectURL(url);
    setSaved(true);
  }
  return (
    <div className="st-form">
      <p className="st-dialog-text">{t('security.codesText')}</p>
      <ul className="st-codes">{codes.map(c => <li key={c}>{c}</li>)}</ul>
      <div className="st-btn-row">
        <Button onClick={download}>{t('security.codesDownload')}</Button>
        <Button onClick={() => { navigator.clipboard?.writeText(codes.join('\n')); setSaved(true); }}>{t('security.codesCopy')}</Button>
      </div>
      <label className="st-check">
        <input type="checkbox" checked={saved} onChange={e => setSaved(e.target.checked)} />
        {t('security.codesSaved')}
      </label>
      <div className="st-btn-row"><Button variant="primary" disabled={!saved} onClick={onDone}>{t('security.done')}</Button></div>
    </div>
  );
}

/** Подключение двухфакторного входа: пароль, QR-код, код из приложения, резервные коды. */
export function MfaSetup({ onEnabled, onCancel }: { onEnabled: (user: AuthUser) => void; onCancel?: () => void }) {
  const { t, dict } = useI18n();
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
      if (!r.ok) { setError(String(r.data.error || t('security.error'))); return; }
      setSecret(String(r.data.secret)); setUri(String(r.data.otpauth_uri)); setStage('scan');
    } catch { setError(t('security.network')); }
    finally { setBusy(false); }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      const r = await postJson('/api/auth/mfa/enable', { code });
      if (!r.ok) { setError(String(r.data.error || t('security.error'))); return; }
      setCodes(r.data.recovery_codes as string[]);
      setUser(r.data.user as AuthUser);
      setStage('codes');
    } catch { setError(t('security.network')); }
    finally { setBusy(false); }
  }

  if (stage === 'codes' && user) return <RecoveryCodes codes={codes} onDone={() => onEnabled(user)} />;

  if (stage === 'scan') {
    return (
      <form onSubmit={confirm} className="st-form">
        <ol className="st-ol">{dict.security.steps.map(s => <li key={s}>{s}</li>)}</ol>
        <div className="st-qr">{qr ? <img src={qr} width={200} height={200} alt={t('security.qrAlt')} /> : <div className="st-qr-ph" />}</div>
        <p className="st-qr-key">{t('security.manualKey')}:<br /><code>{secret.replace(/(.{4})/g, '$1 ').trim()}</code></p>
        <Field label={t('security.appCode')} error={error}>
          {(id, d) => <input id={id} aria-describedby={d} className="st-input st-input--code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} value={code} onChange={e => setCode(e.target.value)} required autoFocus />}
        </Field>
        <div className="st-btn-row">
          <Button type="submit" variant="primary" disabled={busy}>{busy ? t('security.checking') : t('security.connect')}</Button>
          {onCancel && <Button onClick={onCancel}>{t('common.cancel')}</Button>}
        </div>
      </form>
    );
  }

  return (
    <form onSubmit={start} className="st-form">
      <Field label={t('security.currentPassword')} error={error}>
        {(id, d) => <input id={id} aria-describedby={d} className="st-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required autoFocus />}
      </Field>
      <div className="st-btn-row">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? t('security.checking') : t('security.continue')}</Button>
        {onCancel && <Button onClick={onCancel}>{t('common.cancel')}</Button>}
      </div>
    </form>
  );
}
