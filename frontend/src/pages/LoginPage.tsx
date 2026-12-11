import { useState, type FormEvent } from 'react';
import { BarChart3 } from 'lucide-react';
import { useI18n } from '@/i18n';
import { useDemo } from '@/lib/useDemo';
import { Button } from '@/components/ui';

interface LoginPageProps {
  onLogin: (token: string, user: AuthUser) => void;
}

export interface AuthUser {
  id: number;
  email: string;
  name: string;
  role: 'admin' | 'head' | 'analyst' | 'leadership' | 'td' | 'viewer' | 'monitor';
  td_name?: string;
  scope_regions?: string[];
  scope_cycles?: string[];
  scope_enabled?: boolean;
  must_change_password?: boolean;
  mfa_enabled?: boolean;
  mfa_setup_required?: boolean;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Поле формы входа: подпись сверху, ошибка под полем, связь через aria-describedby. */
function LoginField({ id, label, error, children }: { id: string; label: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div className={`st-field${error ? ' has-error' : ''}`}>
      <label className="st-field-label" htmlFor={id}>{label}</label>
      {children}
      <div id={`${id}-err`} className="st-field-error" aria-live="polite">{error ?? ''}</div>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const demo = useDemo();
  return (
    <main className="st-login">
      <section className="st-login-hero">
        <div className="st-login-brand">
          <span className="st-login-logo" aria-hidden="true"><BarChart3 size={22} /></span>
          <span>{t('app.title')}</span>
        </div>
        <div className="st-login-hero-text">
          <p className="st-login-hero-title">{t('login.heroTitle')}</p>
          <p className="st-login-hero-sub">{t('login.heroText')}</p>
        </div>
        {demo && <p className="st-login-note">{t('app.demoNote')}</p>}
      </section>
      <section className="st-login-side">
        <div className="st-login-form">{children}</div>
      </section>
    </main>
  );
}

export default function LoginPage({ onLogin }: LoginPageProps) {
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [errs, setErrs] = useState<{ email?: string; password?: string; form?: string }>({});
  const [loading, setLoading] = useState(false);
  // Второй шаг входа: код из приложения-аутентификатора или резервный код.
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [codeErr, setCodeErr] = useState<string | null>(null);
  const [useRecovery, setUseRecovery] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const next: typeof errs = {};
    if (!email.trim()) next.email = t('login.errEmail');
    else if (!EMAIL_RE.test(email.trim())) next.email = t('login.errEmailFormat');
    if (!password) next.password = t('login.errPassword');
    setErrs(next);
    if (next.email || next.password) {
      document.getElementById(next.email ? 'login-email' : 'login-password')?.focus();
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), password }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setErrs({ password: data.error || t('login.errLogin') }); document.getElementById('login-password')?.focus(); return; }
      if (data.mfa_required) { setMfaToken(data.mfa_token); setPassword(''); setCode(''); setCodeErr(null); return; }
      localStorage.setItem('jwt', data.token);
      onLogin(data.token, data.user);
    } catch {
      setErrs({ form: t('login.errNetwork') });
    } finally {
      setLoading(false);
    }
  }

  async function handleCode(e: FormEvent) {
    e.preventDefault();
    setCodeErr(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login/mfa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mfa_token: mfaToken, code }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (data.mfa_expired || res.status === 423) { setMfaToken(null); setErrs({ form: data.error || t('login.errLogin') }); return; }
        setCodeErr(data.error || t('login.errLogin'));
        return;
      }
      localStorage.setItem('jwt', data.token);
      onLogin(data.token, data.user);
    } catch {
      setCodeErr(t('login.errNetwork'));
    } finally {
      setLoading(false);
    }
  }

  if (mfaToken) {
    return (
      <Shell>
        <h1 className="st-login-title">{t('login.codeTitle')}</h1>
        <p className="st-login-sub">{useRecovery ? t('login.recoveryText') : t('login.codeText')}</p>
        <form onSubmit={handleCode} className="st-form" noValidate>
          <LoginField id="login-code" label={useRecovery ? t('login.recovery') : t('login.code')} error={codeErr}>
            <input id="login-code" key={useRecovery ? 'r' : 't'} className="st-input st-input--code" value={code} onChange={e => setCode(e.target.value)}
              required autoFocus inputMode={useRecovery ? 'text' : 'numeric'} autoComplete="one-time-code" maxLength={useRecovery ? 12 : 7}
              aria-invalid={!!codeErr} aria-describedby="login-code-err" />
          </LoginField>
          <Button type="submit" variant="primary" className="st-btn--block" disabled={loading}>{loading ? t('login.checking') : t('login.submit')}</Button>
          <button type="button" className="st-link st-login-alt" onClick={() => { setUseRecovery(r => !r); setCode(''); setCodeErr(null); }}>
            {useRecovery ? t('login.useApp') : t('login.useRecovery')}
          </button>
          <button type="button" className="st-link st-login-alt st-login-alt--muted" onClick={() => { setMfaToken(null); setCodeErr(null); }}>{t('login.back')}</button>
        </form>
      </Shell>
    );
  }

  return (
    <Shell>
      <h1 className="st-login-title">{t('login.title')}</h1>
      <p className="st-login-sub">{t('login.subtitle')}</p>
      <form onSubmit={handleSubmit} className="st-form" noValidate>
        <LoginField id="login-email" label={t('login.email')} error={errs.email}>
          <input id="login-email" type="email" className="st-input" value={email} onChange={e => setEmail(e.target.value)} required autoFocus
            placeholder={t('login.emailPh')} autoComplete="username" spellCheck={false} aria-invalid={!!errs.email} aria-describedby="login-email-err" />
        </LoginField>
        <LoginField id="login-password" label={t('login.password')} error={errs.password}>
          <div className="st-pass">
            <input id="login-password" type={show ? 'text' : 'password'} className="st-input" value={password} onChange={e => setPassword(e.target.value)} required
              autoComplete="current-password" aria-invalid={!!errs.password} aria-describedby="login-password-err" />
            <button type="button" className="st-pass-toggle" onClick={() => setShow(v => !v)} aria-pressed={show} aria-label={show ? t('login.hideAria') : t('login.showAria')} aria-controls="login-password">
              {show ? t('login.hide') : t('login.show')}
            </button>
          </div>
        </LoginField>
        {errs.form && <div className="st-msg st-msg--err" role="alert">{errs.form}</div>}
        <Button type="submit" variant="primary" className="st-btn--block st-btn--lg" disabled={loading}>{loading ? t('login.submitting') : t('login.submit')}</Button>
      </form>
    </Shell>
  );
}
