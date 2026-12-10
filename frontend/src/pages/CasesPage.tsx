import { useMemo, useState, type FormEvent } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { BarChart3, Plus, Paperclip, Download, X, Lock } from 'lucide-react';
import type { AuthUser } from './LoginPage';
import { downloadWithAuth } from '../lib/download';
import { api } from '@/lib/api';
import { canOpen, hashFor } from '@/lib/routes';
import { useI18n, formatDate, type TKey } from '@/i18n';
import { PageHeader, Card, Kpi, Button, Field, Dialog, LoadingBlock, ErrorBlock, EmptyBlock, Pager } from '@/components/ui';

// ─── типы ────────────────────────────────────────────────────────────────────

interface MeasurableEffect { type: string; value: string; unit: string; verification: string }
interface Comment { id: number; user_id: number; author_name: string | null; text: string; created_at: string }
interface Attachment { id: number; filename: string; mimetype: string; size_bytes: number; created_at: string }
interface CycleRow { id: number; name: string; is_open: boolean }
interface CategoryRow { id: number; name: string; sort_order: number }

export interface CaseRow {
  id: number;
  title: string;
  sphere: string | null;
  td_name: string | null;
  status: string;
  author_name: string | null;
  created_at: string;
  cycle_id?: number | null;
  category_id?: number | null;
  category_name?: string | null;
}

interface CaseDetail extends CaseRow {
  problem: string | null;
  problem_description: string | null;
  solution: string | null;
  npa_refs: string | null;
  measurable_effect: MeasurableEffect | null;
  analyst_comment: string | null;
  submitted_by: number;
  cycle_name: string | null;
  due_date: string | null;
  comments: Comment[];
  attachments: Attachment[];
}

export const CASE_STATUSES = ['draft', 'pending', 'in_review', 'returned', 'accepted', 'rejected'] as const;
const ANALYST_STATUSES = ['in_review', 'returned', 'accepted', 'rejected'] as const;
const PAGE = 20;

/** Маркер статуса кейса: принят как «Исполнено», возвращен и отклонен как «на решении», черновик пустой. */
const CASE_KIND: Record<string, 'done' | 'work' | 'review' | 'none'> = {
  draft: 'none', pending: 'work', in_review: 'work', returned: 'review', accepted: 'done', rejected: 'review',
};

export function CaseStatus({ status }: { status: string }) {
  const { t } = useI18n();
  const label = (CASE_STATUSES as readonly string[]).includes(status) ? t(`cases.status.${status}` as TKey) : status;
  return (
    <span className="st-status">
      <span className="st-status-line"><span className={`st-mk st-mk--${CASE_KIND[status] ?? 'work'}`} aria-hidden="true" />{label}</span>
    </span>
  );
}

function fmtDateTime(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${formatDate(d)}, ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const mb = (bytes: number) => (bytes / 1024 / 1024).toFixed(1);
const today = () => new Date().toISOString().split('T')[0];

// ─── страница ────────────────────────────────────────────────────────────────

export default function CasesPage({ user }: { user: AuthUser }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [cycle, setCycle] = useState('');
  const [status, setStatus] = useState('');
  const [td, setTd] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);

  const { data: cases = [], isLoading, error, refetch } = useQuery<CaseRow[]>({ queryKey: ['/api/cases'], queryFn: () => api('/api/cases') });
  const { data: cycles = [] } = useQuery<CycleRow[]>({ queryKey: ['/api/cases/cycles'], queryFn: () => api<CycleRow[]>('/api/cases/cycles').catch(() => []) });
  const refresh = () => qc.invalidateQueries({ queryKey: ['/api/cases'] });

  const isTd = user.role === 'td';
  const tdOptions = useMemo(() => [...new Set(cases.map(c => c.td_name).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b, 'ru')), [cases]);
  const catOptions = useMemo(() => [...new Map(cases.filter(c => c.category_id && c.category_name).map(c => [c.category_id, c.category_name as string])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1], 'ru')), [cases]);

  const kpi = useMemo(() => {
    const n = (...s: string[]) => cases.filter(c => s.includes(c.status)).length;
    return { total: cases.length, accepted: n('accepted'), pending: n('pending', 'in_review'), returned: n('returned', 'rejected'), draft: n('draft') };
  }, [cases]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return cases.filter(c =>
      (!cycle || String(c.cycle_id) === cycle) && (!status || c.status === status) && (!td || c.td_name === td)
      && (!category || String(c.category_id) === category)
      && (!q || c.title.toLowerCase().includes(q) || (c.td_name ?? '').toLowerCase().includes(q) || String(c.id) === q));
  }, [cases, search, cycle, status, td, category]);

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const cur = Math.min(page, pages);
  const shown = rows.slice((cur - 1) * PAGE, cur * PAGE);
  const filtered = !!(search || cycle || status || td || category);
  const reset = () => { setSearch(''); setCycle(''); setStatus(''); setTd(''); setCategory(''); setPage(1); };
  const on = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); };

  return (
    <div className="st-page">
      <PageHeader title={t('cases.title')} subtitle={isTd ? t('cases.subtitleTd') : t('cases.subtitle')}
        actions={<>
          {canOpen(user.role, 'cases-dashboard') && <a className="st-btn st-btn--secondary" href={hashFor('cases-dashboard')}><BarChart3 size={16} aria-hidden="true" />{t('cases.analytics')}</a>}
          {isTd && <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={16} aria-hidden="true" />{t('cases.create')}</Button>}
        </>} />

      <Card className="st-kpis">
        <Kpi label={t('cases.kpiTotal')} value={kpi.total} />
        <Kpi label={t('cases.kpiAccepted')} value={kpi.accepted} />
        <Kpi label={t('cases.kpiPending')} value={kpi.pending} />
        <Kpi label={t('cases.kpiReturned')} value={kpi.returned} />
        <Kpi label={t('cases.kpiDraft')} value={kpi.draft} />
      </Card>

      <Card className="st-filters">
        <div className="st-filter-row">
          <Field label={t('cases.search')} hideLabel>
            {id => <input id={id} type="search" className="st-input" value={search} placeholder={t('cases.search')} onChange={e => on(setSearch)(e.target.value)} />}
          </Field>
          <Field label={t('cases.filterCycle')} hideLabel>
            {id => (
              <select id={id} className="st-select" value={cycle} onChange={e => on(setCycle)(e.target.value)}>
                <option value="">{t('cases.allCycles')}</option>
                {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('cases.filterStatus')} hideLabel>
            {id => (
              <select id={id} className="st-select" value={status} onChange={e => on(setStatus)(e.target.value)}>
                <option value="">{t('cases.allStatuses')}</option>
                {CASE_STATUSES.map(s => <option key={s} value={s}>{t(`cases.status.${s}`)}</option>)}
              </select>
            )}
          </Field>
          {!isTd && (
            <Field label={t('cases.filterTd')} hideLabel>
              {id => (
                <select id={id} className="st-select" value={td} onChange={e => on(setTd)(e.target.value)}>
                  <option value="">{t('cases.allTd')}</option>
                  {tdOptions.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              )}
            </Field>
          )}
          <Field label={t('cases.filterCategory')} hideLabel>
            {id => (
              <select id={id} className="st-select st-select--wide" value={category} onChange={e => on(setCategory)(e.target.value)}>
                <option value="">{t('cases.allCategories')}</option>
                {catOptions.map(([cid, name]) => <option key={cid ?? name} value={String(cid)}>{name}</option>)}
              </select>
            )}
          </Field>
          {filtered && <button type="button" className="st-link st-nowrap" onClick={reset}>{t('common.resetFilters')}</button>}
        </div>
      </Card>

      <Card className="st-card--flush">
        {isLoading ? <LoadingBlock /> : error ? <ErrorBlock onRetry={() => refetch()} /> : rows.length === 0 ? (
          <EmptyBlock>
            {filtered ? t('cases.emptyFiltered') : t('cases.empty')}
            {isTd && !filtered && <Button variant="primary" onClick={() => setCreateOpen(true)}><Plus size={16} aria-hidden="true" />{t('cases.create')}</Button>}
          </EmptyBlock>
        ) : (
          <>
            <div className="st-table-wrap">
              <table className="st-table st-cases-table">
                <thead>
                  <tr>
                    <th scope="col">{t('cases.colNo')}</th>
                    <th scope="col">{t('cases.colCase')}</th>
                    <th scope="col">{t('cases.colSphere')}</th>
                    {!isTd && <th scope="col">{t('cases.colTd')}</th>}
                    <th scope="col">{t('cases.colAuthor')}</th>
                    <th scope="col">{t('cases.colStatus')}</th>
                    <th scope="col">{t('cases.colDate')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map(c => (
                    <tr key={c.id} className="is-clickable" onClick={() => setDetailId(c.id)}>
                      <td><b>{c.id}</b></td>
                      <td className="col-title">
                        <button type="button" className="st-row-link" onClick={e => { e.stopPropagation(); setDetailId(c.id); }} aria-label={t('cases.open', { title: c.title })}>{c.title}</button>
                      </td>
                      <td>{c.sphere ?? t('common.dash')}</td>
                      {!isTd && <td>{c.td_name ?? t('common.dash')}</td>}
                      <td className="st-muted">{c.author_name ?? t('common.dash')}</td>
                      <td><CaseStatus status={c.status} /></td>
                      <td className="st-nowrap">{formatDate(new Date(c.created_at))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={cur} pages={pages} onPage={setPage} info={t('cases.shown', { n: shown.length, total: rows.length })} />
          </>
        )}
      </Card>

      {createOpen && <CreateCaseDialog onClose={() => setCreateOpen(false)} onCreated={refresh} />}
      {detailId !== null && <CaseDialog caseId={detailId} user={user} onClose={() => setDetailId(null)} onUpdated={refresh} />}
    </div>
  );
}

// ─── новый кейс ──────────────────────────────────────────────────────────────

function CreateCaseDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const { t, dict } = useI18n();
  const [form, setForm] = useState({ title: '', sphere: '', problem: '', problem_description: '', solution: '', npa_refs: '', category_id: '', due_date: '' });
  const [effect, setEffect] = useState<MeasurableEffect>({ type: '', value: '', unit: '', verification: '' });
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const { data: activeCycle, isLoading } = useQuery<CycleRow | null>({ queryKey: ['/api/cases/cycles/active'], queryFn: () => api('/api/cases/cycles/active') });
  const { data: categories = [] } = useQuery<CategoryRow[]>({ queryKey: ['/api/cases/categories'], queryFn: () => api('/api/cases/categories') });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm(f => ({ ...f, [k]: e.target.value }));
  const setEf = (k: keyof MeasurableEffect) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setEffect(f => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent | null, status: 'draft' | 'pending') {
    e?.preventDefault();
    if (!form.title.trim()) { setError(t('cases.form.errTitle')); return; }
    if (!form.category_id) { setError(t('cases.form.errCategory')); return; }
    if (!form.due_date) { setError(t('cases.form.errDue')); return; }
    if (form.due_date < today()) { setError(t('cases.form.errDuePast')); return; }
    setSaving(true); setError(null);
    try {
      const body: Record<string, unknown> = { ...form, status };
      if (effect.type || effect.value || effect.unit || effect.verification) body.measurable_effect = effect;
      const created = await api<{ id: number }>('/api/cases', 'POST', body);
      for (const file of files) {
        const fd = new FormData();
        fd.append('file', file);
        await fetch(`/api/cases/${created.id}/attachments`, { method: 'POST', body: fd });
      }
      onCreated(); onClose();
    } catch (err) { setError((err as Error).message || t('cases.form.errNetwork')); }
    finally { setSaving(false); }
  }

  const open = !isLoading && !!activeCycle;

  return (
    <Dialog title={t('cases.create')} onClose={onClose} size="lg"
      footer={open ? <>
        <Button disabled={saving} onClick={() => submit(null, 'draft')}>{t('cases.form.saveDraft')}</Button>
        <Button variant="primary" disabled={saving} onClick={() => submit(null, 'pending')}>{saving ? t('cases.form.sending') : t('cases.form.submit')}</Button>
      </> : <Button onClick={onClose}>{t('common.close')}</Button>}>
      {isLoading ? <LoadingBlock /> : !activeCycle ? (
        <div className="st-state"><Lock size={24} aria-hidden="true" /><b>{t('cases.form.closedTitle')}</b>{t('cases.form.closedText')}</div>
      ) : (
        <form className="st-form" onSubmit={e => submit(e, 'pending')} noValidate>
          <h3 className="st-h">{t('cases.form.main')}</h3>
          <div className="st-form-grid">
            <Field label={t('cases.form.cycle')}>{id => <input id={id} className="st-input" value={activeCycle.name} readOnly />}</Field>
            <Field label={`${t('cases.form.category')} *`}>
              {id => (
                <select id={id} className="st-select" required value={form.category_id} onChange={set('category_id')}>
                  <option value="">{t('cases.form.categoryPick')}</option>
                  {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              )}
            </Field>
          </div>
          <Field label={`${t('cases.form.name')} *`}>{id => <input id={id} className="st-input" required value={form.title} onChange={set('title')} placeholder={t('cases.form.namePh')} />}</Field>
          <div className="st-form-grid">
            <Field label={t('cases.form.sphere')}>{id => <input id={id} className="st-input" value={form.sphere} onChange={set('sphere')} placeholder={t('cases.form.spherePh')} />}</Field>
            <Field label={`${t('cases.form.due')} *`}>{id => <input id={id} className="st-input" type="date" required min={today()} value={form.due_date} onChange={set('due_date')} />}</Field>
          </div>

          <h3 className="st-h">{t('cases.form.problem')}</h3>
          <Field label={t('cases.form.problemShort')}>{id => <input id={id} className="st-input" value={form.problem} onChange={set('problem')} placeholder={t('cases.form.problemShortPh')} />}</Field>
          <Field label={t('cases.form.problemDesc')}>{id => <textarea id={id} className="st-input st-textarea" rows={4} value={form.problem_description} onChange={set('problem_description')} />}</Field>

          <h3 className="st-h">{t('cases.form.solution')}</h3>
          <Field label={t('cases.form.solutionText')}>{id => <textarea id={id} className="st-input st-textarea" rows={4} value={form.solution} onChange={set('solution')} />}</Field>
          <Field label={t('cases.form.npa')}>{id => <textarea id={id} className="st-input st-textarea" rows={2} value={form.npa_refs} onChange={set('npa_refs')} placeholder={t('cases.form.npaPh')} />}</Field>

          <h3 className="st-h">{t('cases.form.effect')}</h3>
          <div className="st-form-grid st-form-grid--3">
            <Field label={t('cases.form.effectType')}>
              {id => (
                <select id={id} className="st-select" value={effect.type} onChange={setEf('type')}>
                  <option value="">{t('common.dash')}</option>
                  {dict.cases.effectTypes.map(x => <option key={x} value={x}>{x}</option>)}
                </select>
              )}
            </Field>
            <Field label={t('cases.form.effectValue')}>{id => <input id={id} className="st-input" type="number" value={effect.value} onChange={setEf('value')} />}</Field>
            <Field label={t('cases.form.effectUnit')}>{id => <input id={id} className="st-input" value={effect.unit} onChange={setEf('unit')} placeholder={t('cases.form.effectUnitPh')} />}</Field>
          </div>
          <Field label={t('cases.form.effectCheck')}>{id => <textarea id={id} className="st-input st-textarea" rows={2} value={effect.verification} onChange={setEf('verification')} />}</Field>

          <h3 className="st-h">{t('cases.form.files')}</h3>
          <Field label={t('cases.form.files')} hint={t('cases.form.filesHint')} hideLabel>
            {(id, d) => <input id={id} aria-describedby={d} type="file" multiple className="st-file"
              accept=".pdf,.docx,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={e => setFiles(Array.from(e.target.files || []).slice(0, 5))} />}
          </Field>
          {files.length > 0 && (
            <ul className="st-files">
              {files.map((f, i) => (
                <li key={i}>
                  <Paperclip size={14} aria-hidden="true" /><span>{f.name}</span><span className="st-muted">{t('cases.form.mb', { n: mb(f.size) })}</span>
                  <button type="button" className="st-icon-btn st-icon-btn--ghost" onClick={() => setFiles(fs => fs.filter((_, j) => j !== i))} aria-label={t('cases.form.fileRemove', { name: f.name })}><X size={16} aria-hidden="true" /></button>
                </li>
              ))}
            </ul>
          )}
          {error && <div className="st-field-error" role="alert">{error}</div>}
        </form>
      )}
    </Dialog>
  );
}

// ─── карточка кейса ──────────────────────────────────────────────────────────

function Info({ label, value }: { label: string; value?: string | null }) {
  if (!value) return null;
  return <div className="st-info"><div className="st-label">{label}</div><div className="st-info-value">{value}</div></div>;
}

function CaseDialog({ caseId, user, onClose, onUpdated }: { caseId: number; user: AuthUser; onClose: () => void; onUpdated: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [newStatus, setNewStatus] = useState('');
  const [analystComment, setAnalystComment] = useState('');
  const [commentText, setCommentText] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [dlError, setDlError] = useState<string | null>(null);

  const { data: c, isLoading, error } = useQuery<CaseDetail>({ queryKey: ['/api/cases', caseId], queryFn: () => api(`/api/cases/${caseId}`) });

  const statusMutation = useMutation({
    mutationFn: () => api(`/api/cases/${caseId}/status`, 'PATCH', { status: newStatus, analyst_comment: analystComment || undefined }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['/api/cases', caseId] }); onUpdated(); setNewStatus(''); setAnalystComment(''); setStatusError(null); },
    onError: (e: Error) => setStatusError(e.message),
  });
  const commentMutation = useMutation({
    mutationFn: () => api(`/api/cases/${caseId}/comments`, 'POST', { text: commentText }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['/api/cases', caseId] }); setCommentText(''); setCommentError(null); },
    onError: (e: Error) => setCommentError(e.message),
  });

  const isAnalyst = user.role === 'admin' || user.role === 'analyst';
  const canComment = user.role !== 'viewer' && user.role !== 'monitor';

  return (
    <Dialog title={c?.title ?? t('cases.title')} onClose={onClose} size="lg">
      {isLoading ? <LoadingBlock /> : error || !c ? <ErrorBlock message={t('cases.detail.loadError')} /> : (
        <div className="st-case">
          <div className="st-case-meta">
            <CaseStatus status={c.status} />
            {c.td_name && <span>{c.td_name}</span>}
            {c.author_name && <span>{c.author_name}</span>}
            <span>{formatDate(new Date(c.created_at))}</span>
          </div>
          <div className="st-flags">
            {c.cycle_name && <span className="st-flag">{c.cycle_name}</span>}
            {c.category_name && <span className="st-flag">{c.category_name}</span>}
            {c.sphere && <span className="st-flag">{c.sphere}</span>}
            {c.due_date && <span className="st-flag">{t('cases.detail.due', { date: formatDate(new Date(c.due_date)) })}</span>}
          </div>

          {c.attachments?.length > 0 && (
            <section className="st-sec">
              <h3 className="st-h">{t('cases.detail.docs')}</h3>
              <ul className="st-files">
                {c.attachments.map(a => (
                  <li key={a.id}>
                    <Paperclip size={14} aria-hidden="true" /><span>{a.filename}</span><span className="st-muted">{t('cases.form.mb', { n: mb(a.size_bytes) })}</span>
                    <Button size="sm" variant="ghost" onClick={() => downloadWithAuth(`/api/cases/attachments/${a.id}/download`, a.filename).catch(err => setDlError(t('cases.detail.downloadError', { msg: err.message })))}>
                      <Download size={14} aria-hidden="true" />{t('cases.detail.download')}
                    </Button>
                  </li>
                ))}
              </ul>
              {dlError && <div className="st-field-error" role="alert">{dlError}</div>}
            </section>
          )}

          <section className="st-sec">
            <h3 className="st-h">{t('cases.form.problem')}</h3>
            <Info label={t('cases.form.problemShort')} value={c.problem} />
            <Info label={t('cases.form.problemDesc')} value={c.problem_description} />
          </section>
          <section className="st-sec">
            <h3 className="st-h">{t('cases.form.solution')}</h3>
            <Info label={t('cases.form.solutionText')} value={c.solution} />
            <Info label={t('cases.form.npa')} value={c.npa_refs} />
          </section>
          {c.measurable_effect && (
            <section className="st-sec">
              <h3 className="st-h">{t('cases.form.effect')}</h3>
              <div className="st-form-grid">
                <Info label={t('cases.form.effectType')} value={c.measurable_effect.type} />
                <Info label={t('cases.form.effectValue')} value={c.measurable_effect.value ? `${c.measurable_effect.value} ${c.measurable_effect.unit}` : null} />
              </div>
              <Info label={t('cases.detail.effectVerify')} value={c.measurable_effect.verification} />
            </section>
          )}
          {c.analyst_comment && (
            <section className="st-sec">
              <h3 className="st-h">{t('cases.detail.analystComment')}</h3>
              <div className="st-note">{c.analyst_comment}</div>
            </section>
          )}

          {isAnalyst && (
            <section className="st-sec">
              <h3 className="st-h">{t('cases.detail.changeStatus')}</h3>
              <div className="st-form-grid">
                <Field label={t('cases.detail.newStatus')}>
                  {id => (
                    <select id={id} className="st-select" value={newStatus} onChange={e => setNewStatus(e.target.value)}>
                      <option value="">{t('cases.detail.pick')}</option>
                      {ANALYST_STATUSES.map(s => <option key={s} value={s}>{s === 'returned' ? t('cases.statusReturnedLong') : t(`cases.status.${s}`)}</option>)}
                    </select>
                  )}
                </Field>
                <div className="st-info"><div className="st-label">{t('cases.detail.current')}</div><CaseStatus status={c.status} /></div>
              </div>
              <Field label={t('cases.detail.analystComment')}>
                {id => <textarea id={id} className="st-input st-textarea" rows={2} value={analystComment} onChange={e => setAnalystComment(e.target.value)} placeholder={t('cases.detail.analystCommentPh')} />}
              </Field>
              {statusError && <div className="st-field-error" role="alert">{statusError}</div>}
              <div className="st-btn-row">
                <Button variant="primary" disabled={!newStatus || statusMutation.isPending} onClick={() => statusMutation.mutate()}>
                  {statusMutation.isPending ? t('common.saving') : t('cases.detail.saveStatus')}
                </Button>
              </div>
            </section>
          )}

          <section className="st-sec">
            <h3 className="st-h">{t('cases.detail.comments', { n: c.comments.length })}</h3>
            {c.comments.length === 0 ? <p className="st-muted">{t('cases.detail.noComments')}</p> : (
              <ul className="st-comments">
                {c.comments.map(cm => (
                  <li key={cm.id}>
                    <div className="st-comment-head"><b>{cm.author_name ?? t('cases.detail.someone')}</b><span className="st-muted">{fmtDateTime(cm.created_at)}</span></div>
                    <div className="st-info-value">{cm.text}</div>
                  </li>
                ))}
              </ul>
            )}
            {canComment && (
              <>
                <Field label={t('cases.detail.commentLabel')}>
                  {id => <textarea id={id} className="st-input st-textarea" rows={2} value={commentText} onChange={e => setCommentText(e.target.value)} />}
                </Field>
                {commentError && <div className="st-field-error" role="alert">{commentError}</div>}
                <div className="st-btn-row">
                  <Button disabled={!commentText.trim() || commentMutation.isPending} onClick={() => commentMutation.mutate()}>
                    {commentMutation.isPending ? t('cases.form.sending') : t('cases.detail.send')}
                  </Button>
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </Dialog>
  );
}
