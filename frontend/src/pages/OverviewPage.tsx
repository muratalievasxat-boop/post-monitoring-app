import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Download } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { downloadWithAuth } from '@/lib/download';
import { toRegionSummaries, type MioSummary } from '@/lib/debureau';
import { useI18n } from '@/i18n';
import { PageHeader, Card, CardHead, Button, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import { useRegistryTotals, useOverdueRecs, useInWorkRecs, useNotSupportedRecs, pctOf } from '@/lib/registryTotals';
import { TotalsWaffle, TotalsKpis } from '@/components/registry/RegistryCharts';
import { EffectsCard, OrgsCard, CyclesCard, type OwnerRow } from '@/components/overview/OverviewBlocks';
import type { RegistryDrillDown, RegionsIntent } from '@/App';


const WEAK_N = 3;
const fmt = (n: number) => n.toLocaleString('ru-RU');


/** Составная полоса статусов: части не пересекаются, сумма равна целому. */
function StackBar({ parts, label, size = 'md' }: { parts: { n: number; tone: string }[]; label: string; size?: 'md' | 'sm' }) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  return (
    <div className={`st-stack st-stack--${size}`} role="img" aria-label={label}>
      {total > 0 && parts.filter(p => p.n > 0).map(p => (
        <span key={p.tone} className={`st-stack-seg st-stack-seg--${p.tone}`} style={{ flexGrow: p.n }} />
      ))}
    </div>
  );
}

/**
 * Обзор: одна страница. Сверху рядом «Центр» (реестр центральных госорганов) и «Регионы» (МИО),
 * ниже переключатель статуса и разрезы Центра. Цифры только из API.
 */
export default function OverviewPage({ onDrillDown, onOpenRegions, showRegions, canExport }: {
  onDrillDown: (f: RegistryDrillDown) => void;
  onOpenRegions?: (i: RegionsIntent) => void;
  /** Роль видит раздел «Регионы» (у роли monitor доступа к МИО нет). */
  showRegions: boolean;
  /** Выгрузка реестра доступна только admin и analyst. */
  canExport?: boolean;
}) {
  const { t } = useI18n();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { summaryQ, totals } = useRegistryTotals();
  const overdueQ = useOverdueRecs();
  const inWorkQ = useInWorkRecs();
  const nsQ = useNotSupportedRecs();
  const ownersQ = useQuery<OwnerRow[]>({
    queryKey: ['/api/dashboard/owners-ranking', 'overdue', 50],
    queryFn: () => apiRequest('GET', '/api/dashboard/owners-ranking?metric=overdue&limit=50').then(r => r.json()),
  });
  const mioQ = useQuery<MioSummary>({
    queryKey: ['/api/mio/summary'],
    queryFn: () => apiRequest('GET', '/api/mio/summary').then(r => r.json()),
    enabled: showRegions,
  });

  const mio = useMemo(() => {
    const rows = toRegionSummaries(mioQ.data).filter(r => r.total > 0);
    const sum = (k: 'total' | 'done' | 'inWork' | 'overdue' | 'overdueInWork' | 'excluded') => rows.reduce((a, r) => a + r[k], 0);
    const total = sum('total'), done = sum('done'), overdue = sum('overdue'), inWork = sum('inWork'), excluded = sum('excluded');
    const work = Math.max(0, inWork - sum('overdueInWork'));
    const other = Math.max(0, total - done - overdue - work);
    const weak = [...rows].sort((a, b) => a.pct - b.pct || b.total - a.total).slice(0, WEAK_N);
    return { total, done, overdue, inWork, work, other, excluded: Math.min(excluded, other), none: Math.max(0, other - excluded), weak };
  }, [mioQ.data]);

  // «Главное»: три вывода из тех же данных, что и графики ниже.
  const insight = useMemo(() => {
    const od = overdueQ.data ?? [];
    const byCycle = new Map<string, number>();
    for (const r of od) if (r.cycle) byCycle.set(r.cycle, (byCycle.get(r.cycle) ?? 0) + 1);
    const cycles = summaryQ.data?.byCycleStatus ?? [];
    let worst: { cycle: string; late: number; total: number; pct: number } | null = null;
    for (const c of cycles) {
      const late = byCycle.get(c.cycle) ?? 0;
      if (late > 0 && (!worst || late > worst.late)) worst = { cycle: c.cycle, late, total: c.total, pct: pctOf(c.done, c.total) };
    }
    const top = [...(ownersQ.data ?? [])].filter(o => o.overdue > 0).sort((a, b) => b.overdue - a.overdue).slice(0, 3);
    return { worst, topN: top.length, topSum: top.reduce((a, o) => a + o.overdue, 0) };
  }, [overdueQ.data, summaryQ.data, ownersQ.data]);




  const s = totals;
  const header = (
    <PageHeader title={t('overview.title')}
      subtitle={s ? t('overview.subtitleN', { n: fmt(s.all), cycles: s.cyclesLabel }) : t('overview.subtitle')}
      actions={canExport && (
        <Button onClick={doExport} disabled={exporting}><Download size={16} aria-hidden="true" />{t('overview.export')}</Button>
      )} />
  );

  function doExport() {
    setExporting(true);
    setExportError(null);
    downloadWithAuth('/api/admin/registry/export', 'registry_export.xlsx')
      .catch(err => setExportError(t('registry.exportError', { msg: err.message })))
      .finally(() => setExporting(false));
  }

  const state = (q: { isLoading: boolean; error: unknown; refetch: () => unknown }) =>
    q.isLoading ? <LoadingBlock /> : q.error ? <ErrorBlock onRetry={() => q.refetch()} /> : null;
  const more = (label: string, onClick: () => void) => (
    <button type="button" className="st-link st-ov-more" onClick={onClick}>{label} <ArrowRight size={14} aria-hidden="true" /></button>
  );

  if (summaryQ.isLoading) return <div className="st-page">{header}<LoadingBlock /></div>;
  if (summaryQ.error || !s) return <div className="st-page">{header}<ErrorBlock onRetry={() => summaryQ.refetch()} /></div>;

  const regionsCard = showRegions && (
    <Card className="st-ov-regions">
      <CardHead title={t('overview.mioTitle')} subtitle={t('overview.mioSub', { n: mio.weak.length ? toRegionSummaries(mioQ.data).filter(r => r.total > 0).length : 0 })}
        action={onOpenRegions && more(t('overview.mioOpen'), () => onOpenRegions({}))} />
      {state(mioQ) ?? (mio.total === 0 ? <EmptyBlock /> : (
        <>
          <div className="st-ov-kpis-mio">
            <div className="st-kpi"><div className="st-label">{t('overview.kpiTotal')}</div><div className="st-kpi-value">{fmt(mio.total)}</div></div>
            <div className="st-kpi"><div className="st-label">{t('overview.kpiDone')}</div><div className="st-kpi-value">{fmt(mio.done)}</div><div className="st-ov-kpi-sub">{t('overview.ofAll', { pct: pctOf(mio.done, mio.total) })}</div></div>
            <div className="st-kpi"><div className="st-label">{t('overview.kpiInWork')}</div><div className="st-kpi-value">{fmt(mio.inWork)}</div><div className="st-ov-kpi-sub">{t('overview.mioInWorkSub')}</div></div>
            <div className="st-kpi"><div className="st-label">{t('overview.mioOverdue')}</div><div className="st-kpi-value st-late-value">{fmt(mio.overdue)}</div>
              <div className="st-ov-kpi-sub">{mio.overdue > 0 && onOpenRegions
                ? <button type="button" className="st-link st-late-link" onClick={() => onOpenRegions({ overdue: true })}>{t('overview.mioOverdueOpen')}</button>
                : null}</div></div>
          </div>
          <StackBar label={t('overview.mioBar', { done: mio.done, work: mio.work, overdue: mio.overdue, other: mio.other })}
            parts={[{ n: mio.done, tone: 'done' }, { n: mio.work, tone: 'work' }, { n: mio.overdue, tone: 'late' }, { n: mio.other, tone: 'other' }]} />
          <ul className="st-ov-legend">
            <li><span className="st-ov-mk st-stack-seg--done" aria-hidden="true" />{t('overview.legendDone')} <b>{fmt(mio.done)}</b></li>
            <li><span className="st-ov-mk st-stack-seg--work" aria-hidden="true" />{t('overview.legendWork')} <b>{fmt(mio.work)}</b></li>
            <li><span className="st-ov-mk st-stack-seg--late" aria-hidden="true" />{t('overview.legendOverdue')} <b>{fmt(mio.overdue)}</b></li>
            {mio.other > 0 && <li><span className="st-ov-mk st-stack-seg--other" aria-hidden="true" />{t('overview.mioOther', { n: fmt(mio.other), excluded: mio.excluded, none: mio.none })}</li>}
          </ul>
          {mio.weak.length > 0 && (
            <div className="st-ov-weak">
              <div className="st-label">{t('overview.mioWeak')}</div>
              <ul>
                {mio.weak.map(r => (
                  <li key={r.region}>
                    {onOpenRegions
                      ? <button type="button" aria-label={t('overview.mioWeakOpen', { region: r.region, pct: r.pct })} onClick={() => onOpenRegions({ region: r.region })}>{r.region} <b>{r.pct}%</b></button>
                      : <span>{r.region} <b>{r.pct}%</b></span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ))}
    </Card>
  );

  return (
    <div className="st-page st-ov">
      {header}
      {exportError && <div className="st-state st-state--error" role="alert">{exportError}</div>}

      {/* Телефон: сначала крупная плашка просрочки. */}
      {s.overdue > 0 && (
        <button type="button" className="st-ov-late-banner" onClick={() => onDrillDown({ overdue: true })}>
          <span><b className="st-num">{fmt(s.overdue)}</b> {t('overview.lateBanner')}</span>
          <b>{t('overview.toRegistry')} <ArrowRight size={14} aria-hidden="true" /></b>
        </button>
      )}

      <div className={showRegions ? 'st-ov-top' : undefined}>
        <Card className="st-ov-totals">
          <CardHead title={t('overview.totalsTitle')}
            subtitle={t('overview.totalsSub', { cycles: s.cyclesLabel })}
            action={more(t('overview.allRegistry'), () => onDrillDown({}))} />
          <TotalsKpis totals={s} onOverdue={() => onDrillDown({ overdue: true })} />
          <div className="st-ov-center-body">
            <TotalsWaffle totals={s} />
            {s.overdue > 0 && (
              <div className="st-ov-insight">
                <div className="st-label">{t('overview.insightTitle')}</div>
                <p><b className="st-late">{t('overview.insightLate', { n: fmt(s.overdue), of: fmt(s.inWork) })}</b> {t('overview.insightLateTail')}</p>
                {insight.worst && <p>{t('overview.insightCycle', { c: insight.worst.cycle, pct: insight.worst.pct, late: insight.worst.late, total: insight.worst.total })}</p>}
                {insight.topN > 0 && <p>{t('overview.insightOrgs', { n: insight.topN, sum: insight.topSum, total: s.overdue })}</p>}
                {more(t('overview.insightOpen'), () => onDrillDown({ overdue: true }))}
              </div>
            )}
          </div>
        </Card>
        {regionsCard}
      </div>

      {showRegions && mio.total > 0 && (
        <p className="st-ov-both">{t('overview.both', { n: fmt(s.all + mio.total), center: fmt(s.all), regions: fmt(mio.total) })}</p>
      )}

      <EffectsCard onDrillDown={onDrillDown} />

      <OrgsCard onDrillDown={onDrillDown} />

      {state(overdueQ) ?? state(inWorkQ) ?? state(nsQ) ?? (
        <CyclesCard summary={summaryQ.data!} overdue={overdueQ.data ?? []} inWork={inWorkQ.data ?? []} notSupported={nsQ.data ?? []} onDrillDown={onDrillDown} />
      )}
    </div>
  );
}
