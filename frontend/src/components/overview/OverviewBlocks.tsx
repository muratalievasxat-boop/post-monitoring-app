// Блоки упрощенного Обзора (решение 10.12): эффекты, ведомства таблицей, циклы полосами.
// Цвета только из токенов (классы в styles/ui.css), у каждого статуса есть подпись.
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { useI18n } from '@/i18n';
import { Card, CardHead, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import { pctOf, type DashboardSummary, type RecLite } from '@/lib/registryTotals';
import type { RegistryDrillDown } from '@/App';

const fmt = (n: number, digits = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: digits });

// ── Эффекты ────────────────────────────────────────────────────────────────

type EffectKey = 'budget' | 'staff' | 'labor' | 'term';
interface Bucket { value: number; n: number; top: { seq_no: number | null; value: number } | null }
interface EffectKind {
  key: EffectKey; realized: Bucket; potential: Bucket & { late_n: number }; other_n: number; total_n: number;
  term?: { pairs: number; median_before: number | null; median_after: number | null };
}
export interface EffectsSummary {
  available: boolean;
  coverage?: { with_effect: number; total: number };
  kinds?: EffectKind[];
  mio?: { with_effect: number; kinds: { key: EffectKey; value: number; n: number; top: { value: number } | null }[] };
}

const DIGITS: Record<EffectKey, number> = { budget: 1, staff: 0, labor: 0, term: 0 };

/** «Эффект рекомендаций»: реализованный (исполнено) и потенциальный (в работе) по видам. */
export function EffectsCard({ onDrillDown }: { onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const q = useQuery<EffectsSummary>({
    queryKey: ['/api/dashboard/effects'],
    queryFn: () => apiRequest('GET', '/api/dashboard/effects').then(r => r.json()),
  });
  const d = q.data;
  const cov = d?.coverage;
  const kinds = (d?.kinds ?? []).filter(k => k.total_n > 0);

  const amount = (k: EffectKey, b: Bucket) => (k === 'term'
    ? t('effects.recs', { n: b.n })
    : `${fmt(b.value, DIGITS[k])} ${t(`effects.unit_${k}`)}`);
  const top = (k: EffectKey, b: Bucket) => (k !== 'term' && b.top && b.n > 1 && b.top.value > b.value / 2
    ? <span className="st-eff-top">{t('effects.top', { no: b.top.seq_no ?? '—', v: fmt(b.top.value, DIGITS[k]) })}</span>
    : null);

  return (
    <Card className="st-ov-full st-eff">
      <CardHead title={t('effects.title')}
        subtitle={cov && cov.with_effect > 0 ? t('effects.coverage', { n: fmt(cov.with_effect), total: fmt(cov.total), pct: pctOf(cov.with_effect, cov.total) }) : t('effects.sub')}
        action={cov && cov.with_effect > 0 ? (
          <button type="button" className="st-link st-ov-more" onClick={() => onDrillDown({ effect: 'any' })}>{t('effects.all')} <ArrowRight size={14} aria-hidden="true" /></button>
        ) : undefined} />
      {q.isLoading ? <LoadingBlock /> : q.error ? <ErrorBlock onRetry={() => q.refetch()} /> : !d?.available || !kinds.length ? (
        <EmptyBlock>{t('effects.empty')}</EmptyBlock>
      ) : (
        <>
          <table className="st-eff-table">
            <caption className="st-sr-only">{t('effects.caption')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('effects.kind')}</th>
                <th scope="col"><span className="st-ov-mk st-stack-seg--done" aria-hidden="true" />{t('effects.realized')}</th>
                <th scope="col"><span className="st-ov-mk st-stack-seg--work" aria-hidden="true" />{t('effects.potential')}</th>
                <th scope="col"><span className="st-ov-mk st-stack-seg--late" aria-hidden="true" />{t('effects.late')}</th>
                <th scope="col">{t('effects.notCounted')}</th>
              </tr>
            </thead>
            <tbody>
              {kinds.map(k => (
                <tr key={k.key}>
                  <th scope="row">
                    <button type="button" className="st-eff-kind" onClick={() => onDrillDown({ effect: k.key })}
                      aria-label={t('effects.openKind', { kind: t(`effects.kind_${k.key}`), n: k.total_n })}>
                      <b>{t(`effects.kind_${k.key}`)}</b>
                      <span className="st-muted">{k.key === 'term' && k.term?.median_before != null && k.term.median_after != null
                        ? t('effects.termTypical', { b: fmt(k.term.median_before, 1), a: fmt(k.term.median_after, 1) })
                        : t(`effects.unitLong_${k.key}`)}</span>
                    </button>
                  </th>
                  <td data-label={t('effects.realized')}>
                    <button type="button" className="st-eff-cell" disabled={!k.realized.n}
                      onClick={() => onDrillDown({ effect: k.key, status: 'Исполнено' })}>
                      <b className="st-eff-v">{k.realized.n ? amount(k.key, k.realized) : '—'}</b>
                      {k.key !== 'term' && k.realized.n > 0 && <span className="st-muted">{t('effects.recs', { n: k.realized.n })}</span>}
                      {top(k.key, k.realized)}
                    </button>
                  </td>
                  <td data-label={t('effects.potential')}>
                    <button type="button" className="st-eff-cell" disabled={!k.potential.n}
                      onClick={() => onDrillDown({ effect: k.key, status: 'В работе' })}>
                      <b className="st-eff-v">{k.potential.n ? amount(k.key, k.potential) : '—'}</b>
                      {k.key !== 'term' && k.potential.n > 0 && <span className="st-muted">{t('effects.recs', { n: k.potential.n })}</span>}
                      {top(k.key, k.potential)}
                    </button>
                  </td>
                  <td data-label={t('effects.late')}>
                    <button type="button" className="st-eff-cell" disabled={!k.potential.late_n}
                      onClick={() => onDrillDown({ effect: k.key, overdue: true })}>
                      <b className={k.potential.late_n ? 'st-eff-v st-late-text' : 'st-eff-v'}>{k.potential.late_n ? t('effects.recs', { n: k.potential.late_n }) : '—'}</b>
                    </button>
                  </td>
                  <td data-label={t('effects.notCounted')} className="st-muted">{k.other_n ? t('effects.recs', { n: k.other_n }) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {d.mio && d.mio.with_effect > 0 && (
            <p className="st-eff-mio">
              <b>{t('effects.mioTitle')}</b>{' '}
              {d.mio.kinds.filter(m => m.n > 0).map(m => (m.key === 'term'
                ? t('effects.mioTerm', { n: m.n })
                : t('effects.mioKind', { kind: t(`effects.kind_${m.key}`), v: fmt(m.value, DIGITS[m.key]), unit: t(`effects.unit_${m.key}`), n: m.n })
                  + (m.top && m.n > 1 && m.top.value > m.value / 2 ? ` ${t('effects.mioTop', { v: fmt(m.top.value, DIGITS[m.key]) })}` : ''))).join(' · ')}
              <span className="st-muted"> {t('effects.mioNote')}</span>
            </p>
          )}
          <p className="st-ov-note">{t('effects.rule')}</p>
        </>
      )}
    </Card>
  );
}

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
      <CardHead title={t('overview.orgsTitle')} subtitle={t('overview.orgsSub2')}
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
          <p className="st-ov-note">
            {rest.length > 0 && (
              <button type="button" className="st-link st-ra-toggle" aria-expanded={all} onClick={() => setAll(v => !v)}>
                {all ? t('ranalytics.orgsShowLess') : t('ranalytics.orgsShowAll', { n: list.length })}
              </button>
            )} {t('overview.orgsNote')}
          </p>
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
      <p className="st-ov-note">{t('overview.cyclesNote2')}</p>
    </Card>
  );
}
