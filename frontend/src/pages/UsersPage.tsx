import { useMemo, useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { useI18n } from '@/i18n';
import type { Role } from '@/lib/routes';
import { PageHeader, Card, Button, Field, Dialog, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';

interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  td_name: string | null;
  is_active?: boolean;
  must_change_password?: boolean;
  created_at: string;
  mfa_enabled?: boolean;
  last_login_at?: string | null;
  locked_until?: string | null;
  scope_regions?: string[];
  scope_cycles?: string[];
}

interface ScopeOptions { enabled?: boolean; regions: string[]; cycles: string[] }

const ROLE_ORDER: Role[] = ['admin', 'head', 'analyst', 'leadership', 'viewer', 'monitor', 'td'];

async function call(url: string, method = 'GET', body?: unknown) {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

function fmtLogin(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Пользователи: список, роли с реальными правами, добавление, изменение, удаление. */
export default function UsersPage() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [role, setRole] = useState<'' | Role>('');
  const [state, setState] = useState<'' | 'active' | 'inactive'>('');
  const [editing, setEditing] = useState<User | 'new' | null>(null);
  const [deleting, setDeleting] = useState<User | null>(null);

  const { data: users = [], isLoading, error, refetch } = useQuery<User[]>({ queryKey: ['/api/users'], queryFn: () => call('/api/users') });
  const { data: tdList = [] } = useQuery<string[]>({ queryKey: ['/api/users/td-list'], queryFn: () => call('/api/users/td-list').catch(() => []) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['/api/users'] });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users
      .filter(u => (!role || u.role === role) && (!state || (state === 'active' ? u.is_active !== false : u.is_active === false))
        && (!q || u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)))
      .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name, 'ru'));
  }, [users, search, role, state]);

  const { data: scopeInfo } = useQuery<ScopeOptions>({ queryKey: ['/api/users/scope-options'], queryFn: () => call('/api/users/scope-options') });
  const scopeOn = !!scopeInfo?.enabled;
  const access = (u: User) => {
    if (u.role === 'td') return t('users.access.td', { td: u.td_name ?? t('common.dash') });
    if (u.role === 'analyst' && scopeOn) {
      const parts = [...(u.scope_cycles ?? []).map(c => t('users.scopeCycle', { c })), ...(u.scope_regions ?? [])];
      return parts.length ? t('users.scopeSummary', { list: parts.join(', ') }) : t('users.scopeNone');
    }
    return t(`users.access.${u.role}` as 'users.access.admin');
  };

  return (
    <div className="st-page">
      <PageHeader title={t('users.title')} subtitle={t('users.subtitle')}
        actions={<Button variant="primary" onClick={() => setEditing('new')}><Plus size={16} aria-hidden="true" />{t('users.add')}</Button>} />

      <Card className="st-filters">
        <div className="st-filter-row">
          <Field label={t('users.search')} hideLabel>
            {id => <input id={id} type="search" className="st-input" value={search} placeholder={t('users.search')} onChange={e => setSearch(e.target.value)} />}
          </Field>
          <Field label={t('users.role')} hideLabel>
            {id => (
              <select id={id} className="st-select st-select--wide" value={role} onChange={e => setRole(e.target.value as Role | '')}>
                <option value="">{t('users.allRoles')}</option>
                {ROLE_ORDER.map(r => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('users.state')} hideLabel>
            {id => (
              <select id={id} className="st-select" value={state} onChange={e => setState(e.target.value as '' | 'active' | 'inactive')}>
                <option value="">{t('users.allStates')}</option>
                <option value="active">{t('users.active')}</option>
                <option value="inactive">{t('users.inactive')}</option>
              </select>
            )}
          </Field>
        </div>
      </Card>

      <Card className="st-card--flush">
        {isLoading ? <LoadingBlock /> : error ? <ErrorBlock onRetry={() => refetch()} /> : rows.length === 0 ? <EmptyBlock>{t('users.empty')}</EmptyBlock> : (
          <>
            <div className="st-table-wrap">
              <table className="st-table">
                <thead>
                  <tr>
                    <th scope="col">{t('users.colName')}</th>
                    <th scope="col">{t('users.colEmail')}</th>
                    <th scope="col">{t('users.colRole')}</th>
                    <th scope="col">{t('users.colAccess')}</th>
                    <th scope="col">{t('users.colLogin')}</th>
                    <th scope="col"><span className="st-sr-only">{t('users.colActions')}</span></th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(u => {
                    const locked = !!u.locked_until && new Date(u.locked_until) > new Date();
                    return (
                      <tr key={u.id} className={u.is_active === false ? 'is-muted' : undefined}>
                        <td>
                          <b>{u.name}</b>
                          <span className="st-flags">
                            {u.is_active === false && <span className="st-flag st-flag--late">{t('users.flagOff')}</span>}
                            {u.is_active !== false && u.must_change_password && <span className="st-flag st-flag--warn">{t('users.flagTemp')}</span>}
                            {locked && <span className="st-flag st-flag--late">{t('users.flagLocked')}</span>}
                            {u.mfa_enabled && <span className="st-flag">{t('users.flagMfa')}</span>}
                          </span>
                        </td>
                        <td className="st-muted">{u.email}</td>
                        <td>{t(`roles.${u.role}`)}</td>
                        <td className="st-muted">{access(u)}</td>
                        <td className="st-muted st-nowrap">{u.last_login_at ? fmtLogin(u.last_login_at) : t('users.never')}</td>
                        <td className="num st-nowrap">
                          <button type="button" className="st-icon-btn st-icon-btn--ghost" onClick={() => setEditing(u)} aria-label={`${t('users.edit')}: ${u.name}`} title={t('users.edit')}><Pencil size={16} aria-hidden="true" /></button>
                          <button type="button" className="st-icon-btn st-icon-btn--ghost st-icon-btn--late" onClick={() => setDeleting(u)} aria-label={`${t('users.remove')}: ${u.name}`} title={t('users.remove')}><Trash2 size={16} aria-hidden="true" /></button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="st-pager"><span className="st-pager-info">{t('users.shown', { n: rows.length, total: users.length })}</span></div>
          </>
        )}
      </Card>

      {editing && <UserDialog editing={editing === 'new' ? null : editing} tdList={tdList} onClose={() => setEditing(null)} onSaved={refresh} />}
      {deleting && <DeleteDialog user={deleting} onClose={() => setDeleting(null)} onDeleted={refresh} />}
    </div>
  );
}

function UserDialog({ editing, tdList, onClose, onSaved }: { editing: User | null; tdList: string[]; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [form, setForm] = useState({
    name: editing?.name ?? '', email: editing?.email ?? '', password: '',
    role: (editing?.role ?? 'analyst') as Role, td_name: editing?.td_name ?? '', is_active: editing?.is_active !== false,
    scope_regions: editing?.scope_regions ?? [], scope_cycles: editing?.scope_cycles ?? [],
  });
  const { data: scopeOpts } = useQuery<ScopeOptions>({ queryKey: ['/api/users/scope-options'], queryFn: () => call('/api/users/scope-options') });
  const toggle = (key: 'scope_regions' | 'scope_cycles', v: string) =>
    setForm(f => ({ ...f, [key]: f[key].includes(v) ? f[key].filter(x => x !== v) : [...f[key], v] }));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isNew = !editing;

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!form.name.trim() || !form.email.trim()) { setError(t('users.errRequired')); return; }
    if (isNew && !form.password) { setError(t('users.errPassword')); return; }
    if (form.role === 'td' && !form.td_name) { setError(t('users.errTd')); return; }
    setSaving(true); setError(null);
    try {
      const body: Record<string, string | boolean | null | string[]> = { name: form.name.trim(), email: form.email.trim(), role: form.role, td_name: form.role === 'td' ? form.td_name : null };
      if (form.role === 'analyst' && scopeOpts?.enabled) { body.scope_regions = form.scope_regions; body.scope_cycles = form.scope_cycles; }
      if (form.password) body.password = form.password;
      if (editing) body.is_active = form.is_active;
      await call(editing ? `/api/users/${editing.id}` : '/api/users', editing ? 'PATCH' : 'POST', body);
      onSaved(); onClose();
    } catch (err) { setError((err as Error).message || t('users.errNetwork')); }
    finally { setSaving(false); }
  }

  return (
    <Dialog title={isNew ? t('users.newTitle') : t('users.editTitle')} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={saving} onClick={() => submit()}>{saving ? t('common.saving') : isNew ? t('users.create') : t('common.save')}</Button>
      </>}>
      <form onSubmit={submit} className="st-form" noValidate>
        <Field label={t('users.fName')}>{id => <input id={id} className="st-input" required autoComplete="name" value={form.name} placeholder={t('users.fNamePh')} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />}</Field>
        <Field label={t('users.fEmail')}>{id => <input id={id} className="st-input" type="email" required autoComplete="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />}</Field>
        <Field label={isNew ? t('users.fPassword') : t('users.fPasswordKeep')} hint={t('users.fPasswordHint')}>
          {(id, d) => <input id={id} aria-describedby={d} className="st-input" type="password" autoComplete="new-password" value={form.password} placeholder={t('users.fPasswordPh')} onChange={e => setForm(f => ({ ...f, password: e.target.value }))} />}
        </Field>
        <Field label={t('users.fRole')} hint={form.role === 'td' ? undefined : t(`users.access.${form.role}` as 'users.access.admin')}>
          {(id, d) => (
            <select id={id} aria-describedby={d} className="st-select" value={form.role} onChange={e => setForm(f => ({ ...f, role: e.target.value as Role }))}>
              {ROLE_ORDER.map(r => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
            </select>
          )}
        </Field>
        {form.role === 'td' && (
          <Field label={t('users.fTd')}>
            {id => (
              <select id={id} className="st-select" value={form.td_name} onChange={e => setForm(f => ({ ...f, td_name: e.target.value }))}>
                <option value="">{t('users.fTdChoose')}</option>
                {tdList.map(td => <option key={td} value={td}>{td}</option>)}
              </select>
            )}
          </Field>
        )}
        {form.role === 'analyst' && scopeOpts?.enabled && (
          <fieldset className="st-scope">
            <legend className="st-field-label">{t('users.scopeTitle')}</legend>
            <p className="st-muted">{t('users.scopeHint')}</p>
            <div className="st-scope-group" role="group" aria-label={t('users.scopeCycles')}>
              <b>{t('users.scopeCycles')}</b>
              {(scopeOpts?.cycles ?? []).map(c => (
                <label key={c} className="st-inline-check"><input type="checkbox" checked={form.scope_cycles.includes(c)} onChange={() => toggle('scope_cycles', c)} />{c}</label>
              ))}
            </div>
            <div className="st-scope-group" role="group" aria-label={t('users.scopeRegions')}>
              <b>{t('users.scopeRegions')}</b>
              {(scopeOpts?.regions ?? []).map(r => (
                <label key={r} className="st-inline-check"><input type="checkbox" checked={form.scope_regions.includes(r)} onChange={() => toggle('scope_regions', r)} />{r}</label>
              ))}
            </div>
          </fieldset>
        )}
        {!isNew && (
          <label className="st-inline-check">
            <input type="checkbox" checked={form.is_active} onChange={e => setForm(f => ({ ...f, is_active: e.target.checked }))} />
            {t('users.fActive')}
          </label>
        )}
        {editing && <SecurityActions user={editing} onDone={() => { onSaved(); onClose(); }} onError={setError} />}
        <div className="st-field-error" role="alert">{error}</div>
      </form>
    </Dialog>
  );
}

function SecurityActions({ user, onDone, onError }: { user: User; onDone: () => void; onError: (e: string) => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [confirmMfa, setConfirmMfa] = useState(false);
  const locked = !!user.locked_until && new Date(user.locked_until) > new Date();

  async function run(body: Record<string, boolean>) {
    setBusy(true);
    try { await call(`/api/users/${user.id}`, 'PATCH', body); onDone(); }
    catch (e) { onError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <section className="st-sec" aria-label={t('users.secTitle')}>
      <h3 className="st-h3">{t('users.secTitle')}</h3>
      <p className="st-muted">
        {user.mfa_enabled ? t('users.secMfaOn') : t('users.secMfaOff')}
        {user.last_login_at && <> · {t('users.secLast', { date: fmtLogin(user.last_login_at) })}</>}
        {locked && <span className="st-late"> · {t('users.secLockedUntil', { time: fmtLogin(user.locked_until!) })}</span>}
      </p>
      {confirmMfa ? (
        <div className="st-confirm" role="alert">
          <p>{t('users.resetMfaConfirm', { email: user.email })}</p>
          <span className="st-confirm-btns">
            <Button size="sm" onClick={() => setConfirmMfa(false)}>{t('common.cancel')}</Button>
            <Button size="sm" variant="danger" disabled={busy} onClick={() => run({ reset_mfa: true })}>{t('users.resetMfa')}</Button>
          </span>
        </div>
      ) : (
        <div className="st-btn-row">
          {locked && <Button size="sm" disabled={busy} onClick={() => run({ unlock: true })}>{t('users.unlock')}</Button>}
          {user.mfa_enabled && <Button size="sm" disabled={busy} onClick={() => setConfirmMfa(true)}>{t('users.resetMfa')}</Button>}
          <Button size="sm" disabled={busy} onClick={() => run({ revoke_sessions: true })}>{t('users.revoke')}</Button>
        </div>
      )}
    </section>
  );
}

function DeleteDialog({ user, onClose, onDeleted }: { user: User; onClose: () => void; onDeleted: () => void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function del() {
    setBusy(true);
    try { await call(`/api/users/${user.id}`, 'DELETE'); onDeleted(); onClose(); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  return (
    <Dialog title={t('users.deleteTitle')} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="danger" disabled={busy} onClick={del}>{busy ? t('users.deleting') : t('users.remove')}</Button>
      </>}>
      <p className="st-dialog-text">{t('users.deleteText', { name: user.name, email: user.email })}</p>
      <div className="st-field-error" role="alert">{error}</div>
    </Dialog>
  );
}
