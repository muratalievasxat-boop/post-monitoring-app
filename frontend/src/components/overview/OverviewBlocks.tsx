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
    <Card className="st-ov-full st-calm-card">
      <CardHead title={<>{t('overview.orgsTitle')}<InfoHint text={t('overview.orgsNote')} /></>} subtitle={t('overview.orgsSub2')}
        action={<button type="button" className="st-link st-ov-more" onClick={() => onDrillDown({ overdue: true })}>{t('overview.queueAll')} <ArrowRight size={14} aria-hidden="true" /></button>} />
      <div className="st-pill-seg" role="group" aria-label={t('overview.orgsSort')}>
        {ORG_SORTS.map(s => <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)}>{t(`overview.orgsSort_${s}`)}</button>)}
      </div>
      {q.isLoading ? <LoadingBlock /> : q.error ? <ErrorBlock onRetry={() => q.refetch()} /> : !list.length ? <EmptyBlock>{t('overview.orgsEmpty')}</EmptyBlock> : (
        <>
          <ul className="st-corgs" aria-label={t('overview.orgsCaption')}>
            {shown.map(o => (
              <li key={o.org}>
                <button type="button" className="st-corg" aria-label={t('overview.orgOpen2', { org: o.org, n: o.overdue, pct: o.pct_done })}
                  onClick={() => onDrillDown(o.overdue > 0 ? { org: o.org, overdue: true } : { org: o.org })}>
                  <span className="st-corg-name">{o.org}
                    <small>{o.oldest_overdue_days
                      ? t('overview.orgDoneOldest', { done: o.done, total: o.total, days: fmt(o.oldest_overdue_days) })
                      : t('overview.orgDoneOnly', { done: o.done, total: o.total })}</small>
                  </span>
                  <span className="st-corg-track" aria-hidden="true"><i style={{ width: `${(o.overdue / max) * 100}%` }} /></span>
                  <span className={`st-corg-n${o.overdue ? '' : ' is-zero'}`}>{o.overdue}<small>{t('overview.overdueWord')}</small></span>
                </button>
              </li>
            ))}
          </ul>
          {rest.length > 0 && (
            <button type="button" className="st-link st-corg-more" aria-expanded={all} onClick={() => setAll(v => !v)}>
              {all ? t('ranalytics.orgsShowLess') : t('ranalytics.orgsShowAll', { n: list.length })}
            </button>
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
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card className="st-ov-full st-calm-card">
      <CardHead title={t('overview.cyclesTitle2')} subtitle={t('overview.cyclesSub3')} />
      <ul className="st-ccycles">
        {rows.map(r => {
          const isOpen = open === r.cycle;
          return (
            <li key={r.cycle} className={isOpen ? 'is-open' : undefined}>
              <button type="button" className="st-ccycle" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.cycle)}
                aria-label={`${t('charts.cycleN', { c: r.cycle })}: ${t('overview.cycleRecs', { n: r.total })}, ${pctOf(r.done, r.total)}% ${t('overview.doneShort')}, ${t('overview.cycleLate', { n: r.late })}`}>
                <span className="st-ccycle-name">{t('charts.cycleN', { c: r.cycle })}<small>{t('overview.cycleRecs', { n: r.total })}</small></span>
                <span className="st-cstack" aria-hidden="true">
                  {parts.filter(p => r[p] > 0).map(p => <i key={p} className={`st-stack-seg--${p}`} style={{ flexGrow: r[p] }} />)}
                </span>
                <span className="st-ccycle-pct"><b>{pctOf(r.done, r.total)}%</b> {t('overview.doneShort')}
                  {r.late > 0 && <em>{t('overview.cycleLate', { n: r.late })}</em>}</span>
              </button>
              {isOpen && (
                <div className="st-ccycle-tip">
                  {parts.map(p => <span key={p}><i className={`st-stack-seg--${p}`} aria-hidden="true" />{label(p).toLowerCase()} {r[p]}</span>)}
                  <button type="button" className="st-link" onClick={() => onDrillDown({ cycle: r.cycle })}>{t('overview.cycleOpen')} <ArrowRight size={13} aria-hidden="true" /></button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <ul className="st-clegend">
        {parts.map((p, i) => <li key={p}><i className={`st-stack-seg--${p}`} aria-hidden="true" />{label(p)} {fmt(totals[i])}</li>)}
      </ul>
    </Card>
  );
}
