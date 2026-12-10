// Блоки Обзора под исполнением: ведомства таблицей, циклы полосами.
// Цвета только из токенов (классы в styles/ui.css), у каждого статуса есть подпись.
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { useI18n } from '@/i18n';
import { Card, CardHead, LoadingBlock, ErrorBlock, EmptyBlock, InfoHint } from '@/components/ui';
import { pctOf, type DashboardSummary, type RecLite } from '@/lib/registryTotals';
import type { RegistryDrillDown } from '@/App';

const fmt = (n: number, digits = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: digits });

// ── Ведомства ──────────────────────────────────────────────────────────────

export interface OwnerRow { org: string; total: number; done: number; overdue: number; pct_done: number; oldest_overdue_days?: number }
type OrgSort = 'overdue' | 'pct_done' | 'volume';
const ORG_SORTS: OrgSort[] = ['overdue', 'pct_done', 'volume'];
const ORGS_SHORT = 8;

/** Ведомства: кто держит просрочку и как давно. Строка открывает Реестр. */
export function OrgsCard({ onDrillDown }: { onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const [sort, setSort] = useState<OrgSort>('overdue');
  const [all, setAll] = useState(false);
  const q = useQuery<OwnerRow[]>({
    queryKey: ['/api/dashboard/owners-ranking', 'volume', 50],
    queryFn: () => apiRequest('GET', '/api/dashboard/owners-ranking?metric=volume&limit=50').then(r => r.json()),
  });
  const list = useMemo(() => [...(q.data ?? [])].sort((a, b) => (
    sort === 'overdue' ? b.overdue - a.overdue || (b.oldest_overdue_days ?? 0) - (a.oldest_overdue_days ?? 0)
      : sort === 'pct_done' ? a.pct_done - b.pct_done || b.total - a.total
        : b.total - a.total)), [q.data, sort]);
  const shown = all ? list : list.slice(0, ORGS_SHORT);
  const max = Math.max(1, ...list.map(o => o.overdue));
  const rest = list.slice(ORGS_SHORT);

  return (
    <Card className="st-ov-full">
      <CardHead title={<>{t('overview.orgsTitle')}<InfoHint text={t('overview.orgsNote')} /></>} subtitle={t('overview.orgsSub2')}
        action={<button type="button" className="st-link st-ov-more" onClick={() => onDrillDown({ overdue: true })}>{t('overview.queueAll')} <ArrowRight size={14} aria-hidden="true" /></button>} />
      <div className="st-ov-switch">
        <span>{t('overview.orgsSort')}</span>
        <div className="st-seg st-seg--view" role="group" aria-label={t('overview.orgsSort')}>
          {ORG_SORTS.map(s => <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)}>{t(`overview.orgsSort_${s}`)}</button>)}
        </div>
      </div>
      {q.isLoading ? <LoadingBlock /> : q.error ? <ErrorBlock onRetry={() => q.refetch()} /> : !list.length ? <EmptyBlock>{t('overview.orgsEmpty')}</EmptyBlock> : (
        <>
          <table className="st-otable st-otable2">
            <caption className="st-sr-only">{t('overview.orgsCaption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('charts.org')}</th>
                <th scope="col" className="num">{t('charts.total')}</th>
                <th scope="col">{t('charts.done')}</th>
                <th scope="col">{t('charts.overdue')}</th>
                <th scope="col">{t('overview.oldest')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(o => (
                <tr key={o.org}>
                  <th scope="row">
                    <button type="button" className="st-otable-org" aria-label={t('overview.orgOpen2', { org: o.org, n: o.overdue, pct: o.pct_done })}
                      onClick={() => onDrillDown(o.overdue > 0 ? { org: o.org, overdue: true } : { org: o.org })}>{o.org}</button>
                  </th>
                  <td className="num" data-label={t('charts.total')}>{fmt(o.total)}</td>
                  <td className="st-otable-done" data-label={t('charts.done')}><b>{o.pct_done}%</b> <span className="st-muted">{t('charts.doneOf', { done: o.done, total: o.total })}</span></td>
                  <td className="st-otable-od" data-label={t('charts.overdue')}>
                    <b className={`st-otable-n${o.overdue ? ' st-otable-n--late' : ''}`}>{o.overdue}</b>
                    <span className="st-otable-bar" aria-hidden="true"><span className="st-stack-seg--late" style={{ width: `${(o.overdue / max) * 100}%` }} /></span>
                  </td>
                  <td data-label={t('overview.oldest')}>{o.oldest_overdue_days ? <span className="st-late">{t('status.overdueDays', { n: o.oldest_overdue_days })}</span> : <span className="st-muted">—</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rest.length > 0 && (
            <p className="st-ov-note">
              <button type="button" className="st-link st-ra-toggle" aria-expanded={all} onClick={() => setAll(v => !v)}>
                {all ? t('ranalytics.orgsShowLess') : t('ranalytics.orgsShowAll', { n: list.length })}
              </button>
            </p>
          )}
        </>
      )}
    </Card>
  );
}

// ── Циклы ──────────────────────────────────────────────────────────────────

/** Циклы: одна полоса на цикл, пять статусов с числами. */
export function CyclesCard({ summary, overdue, inWork, notSupported, onDrillDown }: {
  summary: DashboardSummary; overdue: RecLite[]; inWork: RecLite[]; notSupported: RecLite[]; onDrillDown: (f: RegistryDrillDown) => void;
}) {
  const { t } = useI18n();
  const rows = useMemo(() => {
    const count = (list: RecLite[]) => { const m = new Map<string, number>(); for (const r of list) if (r.cycle) m.set(r.cycle, (m.get(r.cycle) ?? 0) + 1); return m; };
    const od = count(overdue), wk = count(inWork), ns = count(notSupported);
    return (summary.byCycleStatus ?? []).filter(c => c.total > 0).map(c => {
      const late = od.get(c.cycle) ?? 0;
      return { cycle: c.cycle, total: c.total, done: c.done, work: Math.max(0, (wk.get(c.cycle) ?? 0) - late), late, removed: c.excluded, nosup: ns.get(c.cycle) ?? 0 };
    });
  }, [summary, overdue, inWork, notSupported]);
  const parts = ['done', 'work', 'late', 'removed', 'nosup'] as const;
  const label = (p: typeof parts[number]) => t(p === 'done' ? 'overview.legendDone' : p === 'work' ? 'overview.legendWork' : p === 'late' ? 'overview.legendOverdue' : p === 'removed' ? 'overview.legendRemoved' : 'overview.legendNoSup');
  const totals = parts.map(p => rows.reduce((a, r) => a + r[p], 0));
  return (
    <Card className="st-ov-full">
      <CardHead title={t('overview.cyclesTitle2')} subtitle={t('overview.cyclesSub2')} />
      <ul className="st-cbars">
        {rows.map(r => (
          <li key={r.cycle}>
            <button type="button" className="st-cbar-row" onClick={() => onDrillDown({ cycle: r.cycle })}
              aria-label={`${t('charts.cycleN', { c: r.cycle })}: ${parts.map(p => `${label(p)} ${r[p]}`).join(', ')}. ${t('charts.openRegistry')}`}>
              <b className="st-cbar-name">{t('charts.cycleN', { c: r.cycle })}</b>
              <span className="st-muted st-cbar-total">{r.total}</span>
              <span className="st-cbar" aria-hidden="true">
                {parts.filter(p => r[p] > 0).map(p => (
                  <span key={p} className={`st-cbar-seg st-stack-seg--${p}`} style={{ flexGrow: r[p] }} title={`${label(p)}: ${r[p]}`}>
                    {r[p] / r.total >= 0.06 ? r[p] : ''}
                  </span>
                ))}
              </span>
              <span className="st-cbar-pct"><b>{pctOf(r.done, r.total)}%</b> <span className="st-muted">{t('overview.doneShort')}</span></span>
            </button>
          </li>
        ))}
      </ul>
      <ul className="st-ov-legend">
        {parts.map((p, i) => <li key={p}><span className={`st-ov-mk st-stack-seg--${p}`} aria-hidden="true" />{label(p)} <b>{fmt(totals[i])}</b></li>)}
      </ul>
    </Card>
  );
}
