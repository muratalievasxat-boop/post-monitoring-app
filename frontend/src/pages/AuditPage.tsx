import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { downloadWithAuth } from '@/lib/download';
import { api } from '@/lib/api';
import { useI18n, formatDate, type TKey } from '@/i18n';
import type { Dict } from '@/i18n/ru';
import { PageHeader, Card, Kpi, Button, Field, LoadingBlock, ErrorBlock, EmptyBlock, Pager } from '@/components/ui';

interface AuditItem {
  id: string; at: string; user_email: string | null; user_role: string | null; ip: string | null;
  action: string; object_type: string | null; object_id: string | null; result: string; details: Record<string, unknown> | null;
}
interface AuditResponse { items: AuditItem[]; total: number; stats: { failed_logins_24h: number; lockouts_7d: number; denied_7d: number } }

const PAGE = 50;
const RESULT_KIND: Record<string, 'done' | 'review' | 'late' | 'none'> = { ok: 'done', fail: 'review', locked: 'late', denied: 'late', error: 'none' };

function buildQuery(f: Record<string, string>, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) p.set(k, v);
  return p.toString();
}

function describe(d: Record<string, unknown> | null, t: (k: TKey, p?: Record<string, string | number>) => string, dict: Dict): string {
  if (!d) return '';
  const parts: string[] = [];
  if (d.target) parts.push(String(d.target));
  if (d.reason) parts.push(String(d.reason));
  if (typeof d.method === 'string' && d.method.length < 20 && !d.path) parts.push(t('audit.method', { v: d.method }));
  if (d.locked_minutes) parts.push(t('audit.lockMin', { n: String(d.locked_minutes) }));
  if (typeof d.status === 'string') parts.push(t('audit.status', { v: d.status }));
  if (d.role && typeof d.role === 'object') parts.push(t('audit.role', { v: JSON.stringify(d.role) }));
  if (d.file && typeof d.file === 'object') parts.push(t('audit.file', { v: String((d.file as { name?: string }).name ?? '') }));
  if (d.path) parts.push(String(d.path));
  for (const k of Object.keys(dict.audit.flags)) if (d[k]) parts.push(dict.audit.flags[k]);
  return parts.join(' · ');
}

const when = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${formatDate(d)}, ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};

/** Журнал действий (только администратор): фильтры, постраничный просмотр, выгрузка CSV. */
export default function AuditPage() {
  const { t, dict } = useI18n();
  const [filters, setFilters] = useState({ user: '', action: '', result: '', from: '', to: '', security: '' });
  const [page, setPage] = useState(1);
  const [dlError, setDlError] = useState<string | null>(null);
  const offset = (page - 1) * PAGE;

  const q = buildQuery(filters, { limit: String(PAGE), offset: String(offset) });
  const { data, isLoading, error, refetch } = useQuery<AuditResponse>({ queryKey: ['/api/audit', q], queryFn: () => api(`/api/audit?${q}`) });

  const set = (k: keyof typeof filters) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    setPage(1);
    setFilters(f => ({ ...f, [k]: e.target.type === 'checkbox' ? ((e.target as HTMLInputElement).checked ? '1' : '') : e.target.value }));
  };
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;

  return (
    <div className="st-page">
      <PageHeader title={t('audit.title')} subtitle={t('audit.subtitle')}
        actions={<Button onClick={() => { setDlError(null); downloadWithAuth(`/api/audit/export.csv?${buildQuery(filters)}`, 'audit.csv').catch(e => setDlError(e.message)); }}><Download size={16} aria-hidden="true" />{t('audit.exportCsv')}</Button>} />
      {dlError && <div className="st-field-error" role="alert">{dlError}</div>}

      {data && (
        <Card className="st-kpis">
          <Kpi label={t('audit.kpiFailed')} value={data.stats.failed_logins_24h} tone={data.stats.failed_logins_24h > 0 ? 'late' : undefined} />
          <Kpi label={t('audit.kpiLocked')} value={data.stats.lockouts_7d} tone={data.stats.lockouts_7d > 0 ? 'late' : undefined} />
          <Kpi label={t('audit.kpiDenied')} value={data.stats.denied_7d} tone={data.stats.denied_7d > 0 ? 'late' : undefined} />
        </Card>
      )}

      <Card className="st-filters">
        <div className="st-filter-row st-filter-row--wrap">
          <Field label={t('audit.user')} hideLabel>{id => <input id={id} type="search" className="st-input" placeholder={t('audit.user')} value={filters.user} onChange={set('user')} />}</Field>
          <Field label={t('audit.action')} hideLabel>
            {id => (
              <select id={id} className="st-select st-select--auto" value={filters.action} onChange={set('action')}>
                <option value="">{t('audit.allActions')}</option>
                {Object.entries(dict.audit.groups).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('audit.result')} hideLabel>
            {id => (
              <select id={id} className="st-select st-select--auto" value={filters.result} onChange={set('result')}>
                <option value="">{t('audit.anyResult')}</option>
                {Object.entries(dict.audit.results).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('audit.from')} hideLabel>{id => <input id={id} type="date" className="st-input" aria-label={t('audit.from')} value={filters.from} onChange={set('from')} />}</Field>
          <Field label={t('audit.to')} hideLabel>{id => <input id={id} type="date" className="st-input" aria-label={t('audit.to')} value={filters.to} onChange={set('to')} />}</Field>
          <label className="st-check"><input type="checkbox" checked={filters.security === '1'} onChange={set('security')} />{t('audit.securityOnly')}</label>
        </div>
      </Card>

      <Card className="st-card--flush">
        {error ? <ErrorBlock onRetry={() => refetch()} /> : isLoading || !data ? <LoadingBlock /> : data.items.length === 0 ? <EmptyBlock>{t('audit.empty')}</EmptyBlock> : (
          <>
            <div className="st-table-wrap">
              <table className="st-table">
                <thead>
                  <tr>
                    <th scope="col">{t('audit.colTime')}</th>
                    <th scope="col">{t('audit.colUser')}</th>
                    <th scope="col">{t('audit.colAction')}</th>
                    <th scope="col">{t('audit.colResult')}</th>
                    <th scope="col">{t('audit.colDetails')}</th>
                    <th scope="col">{t('audit.colIp')}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map(i => {
                    const kind = RESULT_KIND[i.result] ?? 'none';
                    return (
                      <tr key={i.id}>
                        <td className="st-nowrap">{when(i.at)}</td>
                        <td>{i.user_email ?? t('common.dash')}{i.user_role && <div className="st-muted">{i.user_role}</div>}</td>
                        <td>{dict.audit.actions[i.action] ?? i.action}{i.object_id && <span className="st-muted"> #{i.object_id}</span>}</td>
                        <td className="st-nowrap">
                          <span className="st-status"><span className="st-status-line">
                            <span className={`st-mk st-mk--${kind === 'late' ? 'late' : kind}`} aria-hidden="true" />
                            <span className={kind === 'late' ? 'st-late-text' : undefined}>{dict.audit.results[i.result] ?? i.result}</span>
                          </span></span>
                        </td>
                        <td className="st-muted st-break">{describe(i.details, t, dict)}</td>
                        <td className="st-muted st-nowrap">{i.ip}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={page} pages={pages} onPage={setPage} info={t('audit.range', { from: offset + 1, to: Math.min(offset + PAGE, data.total), total: data.total })} />
          </>
        )}
      </Card>
      <p className="st-muted">{t('audit.note')}</p>
    </div>
  );
}
