import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Pencil } from 'lucide-react';
import type { AuthUser } from './LoginPage';
import { api } from '@/lib/api';
import { hashFor } from '@/lib/routes';
import { useI18n, formatDate } from '@/i18n';
import { PageHeader, Card, CardHead, Kpi, Progress, Button, Field, Dialog, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import { CaseStatus, type CaseRow } from './CasesPage';

interface TdRow { td_name: string; total: number; accepted: number; rejected: number; returned: number; score: number | string; manual_summary: string | null }
interface Stats { byTd: TdRow[] }
interface CycleRow { id: number; name: string; is_open: boolean }
interface CategoryRow { id: number; name: string }

const TOP = 8;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const score = (r: TdRow) => Number(r.score);
const fmtScore = (n: number) => n.toFixed(2).replace('.', ',');

/** Горизонтальная полоса с подписью и числом: статус читается по подписи, цвет только дублирует. */
function BarRow({ label, value, max, tone }: { label: string; value: number; max: number; tone: 'done' | 'work' | 'review' | 'late' | 'draft' }) {
  return (
    <div className="st-bar-row">
      <span className="st-bar-label">{label}</span>
      <span className="st-bar-track" aria-hidden="true"><span className={`st-bar-fill st-bar-fill--${tone}`} style={{ width: `${max ? (value / max) * 100 : 0}%` }} /></span>
      <b className="st-bar-value">{value}</b>
    </div>
  );
}

/** Аналитика кейсов: статусы, что требует решения, рейтинг ТД с выводом аналитика. */
export default function CasesDashboardPage({ user }: { user?: AuthUser }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [cycleId, setCycleId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [all, setAll] = useState(false);
  const [detailTd, setDetailTd] = useState<string | null>(null);
  const [editTd, setEditTd] = useState<TdRow | null>(null);

  const { data: cycles = [] } = useQuery<CycleRow[]>({ queryKey: ['/api/cases/cycles'], queryFn: () => api('/api/cases/cycles') });
  const { data: categories = [] } = useQuery<CategoryRow[]>({ queryKey: ['/api/cases/categories'], queryFn: () => api('/api/cases/categories') });
  const { data: cases = [], isLoading: casesLoading, error: casesError, refetch } = useQuery<CaseRow[]>({ queryKey: ['/api/cases'], queryFn: () => api('/api/cases') });
  const qs = new URLSearchParams();
  if (cycleId) qs.set('cycle_id', cycleId);
  if (categoryId) qs.set('category_id', categoryId);
  const statsKey = ['/api/cases/stats', cycleId, categoryId];
  const { data: stats, isLoading: statsLoading } = useQuery<Stats>({ queryKey: statsKey, queryFn: () => api(`/api/cases/stats${qs.toString() ? `?${qs}` : ''}`) });

  const filtered = useMemo(() => cases.filter(c => (!cycleId || String(c.cycle_id) === cycleId) && (!categoryId || String(c.category_id) === categoryId)), [cases, cycleId, categoryId]);
  const n = useMemo(() => {
    const by = (s: string) => filtered.filter(c => c.status === s).length;
    return { total: filtered.length, accepted: by('accepted'), pending: by('pending'), in_review: by('in_review'), rejected: by('rejected'), returned: by('returned'), draft: by('draft') };
  }, [filtered]);

  const rating = useMemo(() => [...(stats?.byTd ?? [])].sort((a, b) => score(b) - score(a) || pct(b.accepted, b.total) - pct(a.accepted, a.total) || a.td_name.localeCompare(b.td_name, 'ru')), [stats]);
  const shown = all ? rating : rating.slice(0, TOP);
  const canEdit = user?.role === 'admin' || user?.role === 'analyst';
  const maxDist = Math.max(n.accepted, n.pending, n.in_review, n.rejected, n.returned, n.draft);
  const maxDecide = Math.max(n.pending, n.in_review, n.returned);
  const open = n.pending + n.in_review + n.returned;

  return (
    <div className="st-page">
      <PageHeader title={t('analytics.title')} subtitle={t('analytics.subtitle')}
        actions={<>
          <Field label={t('cases.filterCycle')} hideLabel>
            {id => (
              <select id={id} className="st-select" value={cycleId} onChange={e => setCycleId(e.target.value)}>
                <option value="">{t('cases.allCycles')}</option>
                {cycles.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('cases.filterCategory')} hideLabel>
            {id => (
              <select id={id} className="st-select" value={categoryId} onChange={e => setCategoryId(e.target.value)}>
                <option value="">{t('cases.allCategories')}</option>
                {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </Field>
          <a className="st-btn st-btn--secondary st-btn--link" href={hashFor('cases')}>{t('analytics.toCases')}</a>
        </>} />

      {casesLoading ? <Card><LoadingBlock /></Card> : casesError ? <Card><ErrorBlock onRetry={() => refetch()} /></Card> : (
        <>
          <Card className="st-kpis">
            <Kpi label={t('cases.kpiTotal')} value={n.total} />
            <Kpi label={t('cases.kpiAccepted')} value={n.accepted} />
            <Kpi label={t('cases.kpiPending')} value={n.pending + n.in_review} />
            <Kpi label={t('analytics.kpiRejected')} value={n.rejected} />
            <Kpi label={t('analytics.kpiReturned')} value={n.returned} />
            <Kpi label={t('cases.kpiDraft')} value={n.draft} />
          </Card>

          <div className="st-grid-2">
            <Card className="st-card-pad">
              <CardHead title={t('analytics.distTitle')} subtitle={t('analytics.distSub', { n: n.total })} />
              <div className="st-bars">
                <BarRow label={t('cases.kpiAccepted')} value={n.accepted} max={maxDist} tone="done" />
                <BarRow label={t('cases.status.pending')} value={n.pending} max={maxDist} tone="work" />
                <BarRow label={t('cases.status.in_review')} value={n.in_review} max={maxDist} tone="work" />
                <BarRow label={t('analytics.rejected')} value={n.rejected} max={maxDist} tone="late" />
                <BarRow label={t('analytics.returned')} value={n.returned} max={maxDist} tone="review" />
                <BarRow label={t('analytics.drafts')} value={n.draft} max={maxDist} tone="draft" />
              </div>
            </Card>
            <Card className="st-card-pad st-decide">
              <CardHead title={t('analytics.decideTitle')} subtitle={t('analytics.decideSub')} />
              <div className="st-bars">
                <BarRow label={t('cases.status.pending')} value={n.pending} max={maxDecide} tone="work" />
                <BarRow label={t('cases.status.in_review')} value={n.in_review} max={maxDecide} tone="work" />
                <BarRow label={t('analytics.returned')} value={n.returned} max={maxDecide} tone="review" />
              </div>
              <div className="st-callout">
                <span><b>{open}</b> {t('analytics.decideNote')}</span>
                <a className="st-link st-ov-attention-link" href={hashFor('cases')}>{t('analytics.openCases')}<ArrowRight size={16} aria-hidden="true" /></a>
              </div>
            </Card>
          </div>

          <Card className="st-card--flush">
            <div className="st-card-pad">
              <CardHead title={t('analytics.ratingTitle')}
                subtitle={<>{t('analytics.ratingSub')} {rating.length > TOP && !all ? t('analytics.ratingShown', { n: shown.length, total: rating.length }) : null}</>}
                action={rating.length > TOP ? <Button size="sm" onClick={() => setAll(v => !v)}>{all ? t('analytics.showTop') : t('analytics.showAll')}</Button> : undefined} />
            </div>
            {statsLoading ? <LoadingBlock /> : rating.length === 0 ? <EmptyBlock>{t('analytics.empty')}</EmptyBlock> : (
              <div className="st-table-wrap">
                <table className="st-table st-rating">
                  <thead>
                    <tr>
                      <th scope="col">{t('analytics.colTd')}</th>
                      <th scope="col" className="num">{t('analytics.colTotal')}</th>
                      <th scope="col" className="num">{t('analytics.colAccepted')}</th>
                      <th scope="col" className="num">{t('analytics.colRejected')}</th>
                      <th scope="col">{t('analytics.colShare')}</th>
                      <th scope="col" className="num">{t('analytics.colScore')}</th>
                      <th scope="col">{t('analytics.colSummary')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map(r => {
                      const share = pct(r.accepted, r.total);
                      return (
                        <tr key={r.td_name}>
                          <th scope="row"><button type="button" className="st-row-link" onClick={() => setDetailTd(r.td_name)}>{r.td_name}</button></th>
                          <td className="num">{r.total}</td>
                          <td className="num">{r.accepted}</td>
                          <td className="num">{r.rejected}</td>
                          <td>
                            <span className="st-share">
                              <Progress value={share} label={t('analytics.shareOf', { pct: share })} tone={share < 25 ? 'late' : undefined} />
                              <b>{share}%</b>
                            </span>
                          </td>
                          <td className="num"><b>{fmtScore(score(r))}</b></td>
                          <td className="col-summary">
                            <span className="st-summary">
                              <span className={r.manual_summary ? '' : 'st-muted'}>{r.manual_summary || t('analytics.noSummary')}</span>
                              {canEdit && <button type="button" className="st-icon-btn st-icon-btn--ghost" onClick={() => setEditTd(r)} aria-label={t('analytics.editSummary', { td: r.td_name })}><Pencil size={16} aria-hidden="true" /></button>}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {detailTd && <TdCasesDialog td={detailTd} cases={filtered.filter(c => c.td_name === detailTd)} onClose={() => setDetailTd(null)} />}
      {editTd && <SummaryDialog row={editTd} onClose={() => setEditTd(null)} onSaved={() => qc.invalidateQueries({ queryKey: ['/api/cases/stats'] })} />}
    </div>
  );
}

function TdCasesDialog({ td, cases, onClose }: { td: string; cases: CaseRow[]; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Dialog title={t('analytics.tdCases', { td })} onClose={onClose} footer={<Button onClick={onClose}>{t('common.close')}</Button>}>
      {cases.length === 0 ? <EmptyBlock>{t('analytics.tdEmpty')}</EmptyBlock> : (
        <table className="st-table st-table--compact">
          <tbody>
            {cases.map(c => (
              <tr key={c.id}>
                <td><b>{c.id}</b></td>
                <td>{c.title}</td>
                <td><CaseStatus status={c.status} /></td>
                <td className="st-nowrap st-muted">{formatDate(new Date(c.created_at))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Dialog>
  );
}

function SummaryDialog({ row, onClose, onSaved }: { row: TdRow; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [value, setValue] = useState(row.manual_summary ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    setSaving(true); setError(null);
    try { await api(`/api/cases/td-summary/${encodeURIComponent(row.td_name)}`, 'PATCH', { summary: value }); onSaved(); onClose(); }
    catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }
  return (
    <Dialog title={t('analytics.colSummary')} onClose={onClose}
      footer={<><Button onClick={onClose}>{t('common.cancel')}</Button><Button variant="primary" disabled={saving} onClick={save}>{saving ? t('common.saving') : t('common.save')}</Button></>}>
      <Field label={t('analytics.summaryLabel', { td: row.td_name })} error={error}>
        {(id, d) => <textarea id={id} aria-describedby={d} className="st-input st-textarea" rows={4} value={value} onChange={e => setValue(e.target.value)} />}
      </Field>
    </Dialog>
  );
}
