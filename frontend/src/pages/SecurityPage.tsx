import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import type { AuthUser } from './LoginPage';
import { MfaSetup, RecoveryCodes } from '@/components/security/MfaSetup';
import { postJson } from '@/components/security/ui';
import { api } from '@/lib/api';
import { useI18n, formatDate } from '@/i18n';
import { PageHeader, Card, CardHead, Button, Field, LoadingBlock, ErrorBlock } from '@/components/ui';

interface Me extends AuthUser { recovery_codes_left: number; mfa_required: boolean; last_login_at: string | null }

/** Подтверждение паролем и кодом для отключения 2FA и для новых резервных кодов. */
function ConfirmForm({ action, onDone, onCancel }: { action: 'disable' | 'codes'; onDone: (data: Record<string, unknown>) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null); setBusy(true);
    try {
      const r = await postJson(action === 'disable' ? '/api/auth/mfa/disable' : '/api/auth/mfa/recovery-codes', { password, code });
      if (!r.ok) { setError(String(r.data.error || t('security.error'))); return; }
      onDone(r.data);
    } catch { setError(t('security.network')); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="st-form st-form--narrow">
      {action === 'disable' && <div className="st-confirm">{t('security.disableConfirm')}</div>}
      <Field label={t('security.password')}>
        {id => <input id={id} className="st-input" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required autoFocus />}
      </Field>
      <Field label={t('security.codeOrRecovery')} error={error}>
        {(id, d) => <input id={id} aria-describedby={d} className="st-input" autoComplete="one-time-code" value={code} onChange={e => setCode(e.target.value)} required />}
      </Field>
      <div className="st-btn-row">
        <Button type="submit" variant={action === 'disable' ? 'danger' : 'primary'} disabled={busy}>{action === 'disable' ? t('security.disable') : t('security.issueCodes')}</Button>
        <Button onClick={onCancel}>{t('common.cancel')}</Button>
      </div>
    </form>
  );
}

export default function SecurityPage({ onUserChange }: { onUserChange: (u: Partial<AuthUser>) => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [mode, setMode] = useState<'view' | 'setup' | 'disable' | 'codes'>('view');
  const [newCodes, setNewCodes] = useState<string[] | null>(null);
  const { data: me, isLoading, error, refetch } = useQuery<Me>({ queryKey: ['/api/auth/me'], queryFn: () => api('/api/auth/me') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['/api/auth/me'] });

  const when = (iso: string) => {
    const d = new Date(iso);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${formatDate(d)}, ${p(d.getHours())}:${p(d.getMinutes())}`;
  };

  return (
    <div className="st-page st-page--narrow">
      <PageHeader title={t('security.title')} subtitle={t('security.subtitle')} />
      {isLoading ? <Card><LoadingBlock /></Card> : error || !me ? <Card><ErrorBlock onRetry={() => refetch()} /></Card> : (
        <>
          <Card className="st-card-pad st-card-pad--b">
            <CardHead title={t('security.mfaTitle')}
              action={<span className={`st-flag${me.mfa_enabled ? ' st-flag--ok' : ' st-flag--warn'}`}><span className={`st-mk st-mk--${me.mfa_enabled ? 'done' : 'review'}`} aria-hidden="true" />{me.mfa_enabled ? t('security.on') : t('security.off')}</span>} />
            <p className="st-dialog-text st-sec-about">{t('security.about')}{me.mfa_required && <> <b>{t('security.required')}</b></>}</p>

            {newCodes ? (
              <RecoveryCodes codes={newCodes} onDone={() => { setNewCodes(null); setMode('view'); refresh(); }} />
            ) : mode === 'setup' ? (
              <div className="st-form--narrow"><MfaSetup onCancel={() => setMode('view')} onEnabled={u => { onUserChange(u); setMode('view'); refresh(); }} /></div>
            ) : mode === 'disable' || mode === 'codes' ? (
              <ConfirmForm action={mode} onCancel={() => setMode('view')}
                onDone={data => {
                  if (mode === 'codes') setNewCodes(data.recovery_codes as string[]);
                  else { onUserChange({ mfa_enabled: false }); setMode('view'); refresh(); }
                }} />
            ) : me.mfa_enabled ? (
              <div className="st-form">
                <p className="st-dialog-text st-inline-icon"><KeyRound size={16} aria-hidden="true" />{t('security.codesLeft', { n: me.recovery_codes_left })}{me.recovery_codes_left <= 3 && <b className="st-late"> {t('security.codesLow')}</b>}</p>
                <div className="st-btn-row">
                  <Button onClick={() => setMode('codes')}>{t('security.newCodes')}</Button>
                  {!me.mfa_required && <Button variant="danger" onClick={() => setMode('disable')}>{t('security.disable')}</Button>}
                </div>
              </div>
            ) : (
              <div className="st-btn-row"><Button variant="primary" onClick={() => setMode('setup')}>{t('security.connect')}</Button></div>
            )}
          </Card>

          <Card className="st-card-pad st-card-pad--b">
            {me.last_login_at && <p className="st-dialog-text"><b>{t('security.lastLogin', { when: when(me.last_login_at) })}</b></p>}
            <p className="st-dialog-text st-muted">{t('security.logoutNote')}</p>
          </Card>
        </>
      )}
    </div>
  );
}
