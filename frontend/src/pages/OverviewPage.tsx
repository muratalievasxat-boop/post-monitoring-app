import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Download } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { downloadWithAuth } from '@/lib/download';
import { toRegionSummaries, type MioSummary } from '@/lib/debureau';
import { useI18n } from '@/i18n';
import { PageHeader, Card, Button, LoadingBlock, ErrorBlock } from '@/components/ui';
import { useRegistryTotals, useOverdueRecs, useInWorkRecs, useNotSupportedRecs } from '@/lib/registryTotals';
import { OrgsCard, CyclesCard } from '@/components/overview/OverviewBlocks';
import { EffectsBanner, LargestCard, PeopleCard, TimeBlock, useEffectsOverview } from '@/components/overview/EffectsBlocks';
import type { RegistryDrillDown, RegionsIntent } from '@/App';

const fmt = (n: number) => n.toLocaleString('ru-RU');

/** Составная полоса статусов: части не пересекаются, сумма равна целому. */
function StackBar({ parts, label }: { parts: { n: number; tone: string }[]; label: string }) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  return (
    <div className="st-stack st-stack--sm" role="img" aria-label={label}>
      {total > 0 && parts.filter(p => p.n > 0).map(p => (
        <span key={p.tone} className={`st-stack-seg st-stack-seg--${p.tone}`} style={{ flexGrow: p.n }} />
      ))}
    </div>
  );
}

/** Компактная карточка исполнения: всего, исполнено, в работе в срок, просрочено и полоса. */
function ExecCard({ title, sub, total, done, work, late, other, onOpen, onLate, openLabel }: {
  title: string; sub: string; total: number; done: number; work: number; late: number; other: number;
  onOpen: () => void; onLate?: () => void; openLabel: string;
}) {
  const { t } = useI18n();
  return (
    <Card className="st-fx-exec">
      <div className="st-fx-exec-h">
        <div><h3 className="st-h2">{title}</h3><p className="st-fx-exec-sub">{sub}</p></div>
        <button type="button" className="st-link st-ov-more" onClick={onOpen}>{openLabel} <ArrowRight size={14} aria-hidden="true" /></button>
      </div>
      <div className="st-fx-exec-row">
        <div><span className="st-fx-exec-v">{fmt(total)}</span>{t('overview.kpiTotal')}</div>
        <div><span className="st-fx-exec-v">{fmt(done)}</span>{t('overview.legendDone')}</div>
        <div><span className="st-fx-exec-v">{fmt(work)}</span>{t('overview.legendWork')}</div>
        <div className="st-fx-exec-late">
          {onLate && late > 0
            ? <button type="button" onClick={onLate} aria-label={t('effects.lateOpen', { n: late })}><span className="st-fx-exec-v">{fmt(late)}</span>{t('overview.legendOverdue')}</button>
            : <><span className="st-fx-exec-v">{fmt(late)}</span>{t('overview.legendOverdue')}</>}
        </div>
      </div>
      <StackBar label={t('overview.mioBar', { done, work, overdue: late, other })}
        parts={[{ n: done, tone: 'done' }, { n: work, tone: 'work' }, { n: late, tone: 'late' }, { n: other, tone: 'other' }]} />
    </Card>
  );
}

/**
 * Обзор (макет v5, 10.12): сверху эффект рекомендаций, ниже крупнейшие эффекты, заметное людям
 * и время, возвращенное людям. Ниже исполнение Центра и Регионов, ведомства и циклы. Цифры только из API.
 */
export default function OverviewPage({ onDrillDown, onOpenRegions, onOpenEffects, showRegions, canExport }: {
  onDrillDown: (f: RegistryDrillDown) => void;
  onOpenRegions?: (i: RegionsIntent) => void;
  onOpenEffects?: () => void;
  /** Роль видит раздел «Регионы» (у роли monitor доступа к МИО нет). */
  showRegions: boolean;
  /** Выгрузка реестра доступна только admin и analyst. */
  canExport?: boolean;
}) {
  const { t } = useI18n();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const { summaryQ, totals } = useRegistryTotals();
  const fxQ = useEffectsOverview();
  const overdueQ = useOverdueRecs();
  const inWorkQ = useInWorkRecs();
  const nsQ = useNotSupportedRecs();
  const mioQ = useQuery<MioSummary>({
    queryKey: ['/api/mio/summary'],
    queryFn: () => apiRequest('GET', '/api/mio/summary').then(r => r.json()),
    enabled: showRegions,
  });

  const mio = useMemo(() => {
    const rows = toRegionSummaries(mioQ.data).filter(r => r.total > 0);
    const sum = (k: 'total' | 'done' | 'inWork' | 'overdue' | 'overdueInWork') => rows.reduce((a, r) => a + r[k], 0);
    const total = sum('total'), done = sum('done'), overdue = sum('overdue');
    const work = Math.max(0, sum('inWork') - sum('overdueInWork'));
    return { regions: rows.length, total, done, overdue, work, other: Math.max(0, total - done - overdue - work) };
  }, [mioQ.data]);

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

  if (summaryQ.isLoading) return <div className="st-page">{header}<LoadingBlock /></div>;
  if (summaryQ.error || !s) return <div className="st-page">{header}<ErrorBlock onRetry={() => summaryQ.refetch()} /></div>;

  const fx = fxQ.data;
  const hasPeople = !!fx?.people?.length, hasLargest = !!fx?.largest?.length;

  return (
    <div className="st-page st-ov">
      {header}
      {exportError && <div className="st-state st-state--error" role="alert">{exportError}</div>}

      {fxQ.isLoading ? <LoadingBlock /> : fxQ.error ? <ErrorBlock onRetry={() => fxQ.refetch()} /> : fx?.available && (
        <>
          <EffectsBanner data={fx} onDrillDown={onDrillDown} onOpenEffects={onOpenEffects} />
          {(hasLargest || hasPeople) && (
            <div className={hasLargest && hasPeople ? 'st-fx-two st-fx-two--ov' : undefined}>
              <LargestCard data={fx} onDrillDown={onDrillDown} />
              <PeopleCard data={fx} onDrillDown={onDrillDown} />
            </div>
          )}
          <TimeBlock data={fx} onDrillDown={onDrillDown} />
        </>
      )}

      <div className="st-calm">
      <div className="st-fx-sec">
        <h2 className="st-fx-sec-t">{t('effects.execTitle')}</h2>
      </div>
      <div className={showRegions ? 'st-fx-two' : undefined}>
        <ExecCard title={t('overview.totalsTitle')} sub={t('effects.execCenterSub', { n: fmt(s.all), cycles: s.cyclesLabel })}
          total={s.all} done={s.done} work={s.workOk} late={s.overdue} other={s.closed}
          openLabel={t('overview.allRegistry')} onOpen={() => onDrillDown({})} onLate={() => onDrillDown({ overdue: true })} />
        {showRegions && (mioQ.isLoading ? <LoadingBlock /> : mioQ.error ? <ErrorBlock onRetry={() => mioQ.refetch()} /> : mio.total > 0 && (
          <ExecCard title={t('overview.mioTitle')} sub={t('effects.execRegionsSub', { n: fmt(mio.total), r: mio.regions })}
            total={mio.total} done={mio.done} work={mio.work} late={mio.overdue} other={mio.other}
            openLabel={t('overview.mioOpen')} onOpen={() => onOpenRegions?.({})} onLate={onOpenRegions && (() => onOpenRegions({ overdue: true }))} />
        ))}
      </div>

      <OrgsCard onDrillDown={onDrillDown} />
      {overdueQ.isLoading || inWorkQ.isLoading || nsQ.isLoading ? <LoadingBlock />
        : overdueQ.error || inWorkQ.error || nsQ.error ? <ErrorBlock onRetry={() => { overdueQ.refetch(); inWorkQ.refetch(); nsQ.refetch(); }} />
        : <CyclesCard summary={summaryQ.data!} overdue={overdueQ.data ?? []} inWork={inWorkQ.data ?? []} notSupported={nsQ.data ?? []} onDrillDown={onDrillDown} />}
      </div>
    </div>
  );
}
