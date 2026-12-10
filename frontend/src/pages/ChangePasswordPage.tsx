import { useState, type FormEvent } from 'react';
import type { AuthUser } from './LoginPage';
import { useI18n } from '@/i18n';
import { Button, Field } from '@/components/ui';

interface Props {
  user: AuthUser;
  onChanged: (token: string, user: AuthUser) => void;
  onLogout: () => void;
}

// Обязательная смена временного пароля при первом входе.
export default function ChangePasswordPage({ user, onChanged, onLogout }: Props) {
  const { t } = useI18n();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [errs, setErrs] = useState<{ current?: string; next?: string; repeat?: string }>({});
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const n: typeof errs = {};
    if (next.length < 10) n.next = t('changePw.errShort');
    else if (next !== repeat) n.repeat = t('changePw.errMatch');
    setErrs(n);
    if (n.next || n.repeat) return;
    setLoading(true);
    try {
      const res = await fetch('/api/auth/change-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ current_password: current, new_password: next }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setErrs({ current: data.error || t('changePw.errFail') }); return; }
      onChanged(data.token, data.user);
    } catch {
      setErrs({ current: t('login.errNetwork') });
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="st-auth">
      <div className="st-auth-card">
        <h1 className="st-h2">{t('changePw.title')}</h1>
        <p className="st-dialog-text">{t('changePw.text', { email: user.email })}</p>
        <form onSubmit={handleSubmit} className="st-form" noValidate>
          <Field label={t('changePw.current')} error={errs.current}>
            {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!errs.current} className="st-input" type="password" autoComplete="current-password" value={current} onChange={e => setCurrent(e.target.value)} required autoFocus />}
          </Field>
          <Field label={t('changePw.next')} hint={t('changePw.nextHint')} error={errs.next}>
            {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!errs.next} className="st-input" type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} required />}
          </Field>
          <Field label={t('changePw.repeat')} error={errs.repeat}>
            {(id, d) => <input id={id} aria-describedby={d} aria-invalid={!!errs.repeat} className="st-input" type="password" autoComplete="new-password" value={repeat} onChange={e => setRepeat(e.target.value)} required />}
          </Field>
          <Button type="submit" variant="primary" className="st-btn--block" disabled={loading}>{loading ? t('changePw.saving') : t('changePw.submit')}</Button>
          <Button variant="ghost" className="st-btn--block" onClick={onLogout}>{t('changePw.logout')}</Button>
        </form>
      </div>
    </main>
  );
}
