import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Download } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { downloadWithAuth } from '@/lib/download';
import { toRegionSummaries, type MioSummary } from '@/lib/debureau';
import { useI18n } from '@/i18n';
import { PageHeader, Card, CardHead, Button, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import type { RegistryDrillDown, RegionsIntent } from '@/App';

interface Summary {
  totals: { all: number; active: number; done: number; excluded: number; overdue: number };
  byCycle?: { cycle: string; count: number }[];
}
interface OwnerRow { org: string; total: number; done: number; overdue: number; pct_done: number }
interface QueueItem {
  id: number | string; seq_no?: number | string | null; proposal_text?: string | null; responsible_org?: string | null;
  due_raw?: string | null; days_overdue?: number | null;
}
interface PageResult { total: number }

const NOT_SUPPORTED = 'Не поддерживается';
const QUEUE_N = 4;
const ORGS_N = 4;
const pctOf = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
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

/** Обзор (вариант A): основной реестр в центре, МИО узкой полосой внизу. */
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

  const summaryQ = useQuery<Summary>({
    queryKey: ['/api/dashboard/summary'],
    queryFn: () => apiRequest('GET', '/api/dashboard/summary').then(r => r.json()),
  });
  // «Не поддерживается» бэкенд относит к активным; на экране они вместе со снятыми (как в Реестре).
  const notSupportedQ = useQuery<PageResult>({
    queryKey: ['/api/recommendations', 'count-not-supported'],
    queryFn: () => apiRequest('GET', `/api/recommendations?status=${encodeURIComponent(NOT_SUPPORTED)}&limit=1`).then(r => r.json()),
  });
  const queueQ = useQuery<{ items: QueueItem[] }>({
    queryKey: ['/api/dashboard/action-queue', QUEUE_N],
    queryFn: () => apiRequest('GET', `/api/dashboard/action-queue?limit=${QUEUE_N}`).then(r => r.json()),
  });
  const ownersQ = useQuery<OwnerRow[]>({
    queryKey: ['/api/dashboard/owners-ranking', 'overdue', 50],
    queryFn: () => apiRequest('GET', '/api/dashboard/owners-ranking?metric=overdue&limit=50').then(r => r.json()),
  });
  const mioQ = useQuery<MioSummary>({
    queryKey: ['/api/mio/summary'],
    queryFn: () => apiRequest('GET', '/api/mio/summary').then(r => r.json()),
    enabled: showRegions,
  });

  const orgs = useMemo(() => (ownersQ.data ?? []).filter(o => o.overdue > 0).sort((a, b) => b.overdue - a.overdue), [ownersQ.data]);
  const mio = useMemo(() => {
    const rows = toRegionSummaries(mioQ.data).filter(r => r.total > 0);
    const sum = (k: 'total' | 'done' | 'inWork' | 'overdue' | 'overdueInWork') => rows.reduce((a, r) => a + r[k], 0);
    const total = sum('total'), done = sum('done'), overdue = sum('overdue');
    const work = Math.max(0, sum('inWork') - sum('overdueInWork'));
    return { total, done, overdue, work, other: Math.max(0, total - done - overdue - work), pct: pctOf(done, total) };
  }, [mioQ.data]);

  const s = summaryQ.data?.totals;
  const header = (
    <PageHeader title={t('overview.title')} subtitle={t('overview.subtitle')}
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

  const ns = notSupportedQ.data?.total ?? 0;
  const inWork = Math.max(0, s.active - ns);
  const closed = s.excluded + ns;
  const overdue = Math.min(s.overdue, inWork);
  const workOk = inWork - overdue;
  const cycles = (summaryQ.data?.byCycle ?? []).map(c => c.cycle).filter(Boolean);
  const cyclesLabel = cycles.length > 1 ? `${cycles[0]}–${cycles[cycles.length - 1]}` : (cycles[0] ?? '');

  const legend = [
    { tone: 'done', label: t('overview.legendDone'), n: s.done },
    { tone: 'work', label: t('overview.legendWork'), n: workOk },
    { tone: 'late', label: t('overview.legendOverdue'), n: overdue },
    { tone: 'closed', label: t('overview.legendClosed'), n: closed },
  ];
  const restOrgs = orgs.slice(ORGS_N);
  const maxOrg = orgs[0]?.overdue ?? 0;

  return (
    <div className="st-page st-ov">
      {header}
      {exportError && <div className="st-state st-state--error" role="alert">{exportError}</div>}

      {/* Телефон: сначала крупная плашка просрочки (OvM). */}
      {overdue > 0 && (
        <button type="button" className="st-ov-late-banner" onClick={() => onDrillDown({ overdue: true })}>
          <span><b className="st-num">{fmt(overdue)}</b> {t('overview.lateBanner')}</span>
          <b>{t('overview.toRegistry')} <ArrowRight size={14} aria-hidden="true" /></b>
        </button>
      )}

      <Card className="st-ov-totals">
        <CardHead
          title={t('overview.totalsTitle')}
          subtitle={<>
            <span className="st-ov-wide">{t('overview.totalsSub', { n: fmt(s.all), cycles: cyclesLabel })}</span>
            <span className="st-ov-narrow">{t('overview.totalsSubShort', { n: fmt(s.all), cycles: cyclesLabel })}</span>
          </>}
          action={<button type="button" className="st-link st-ov-more" onClick={() => onDrillDown({})}>{t('overview.allRegistry')} <ArrowRight size={14} aria-hidden="true" /></button>}
        />
        <div className="st-ov-kpis4">
          <div className="st-kpi"><div className="st-label">{t('overview.kpiTotal')}</div><div className="st-kpi-value">{fmt(s.all)}</div></div>
          <div className="st-kpi"><div className="st-label">{t('overview.kpiDone')}</div><div className="st-kpi-value">{fmt(s.done)}</div><div className="st-ov-kpi-sub">{t('overview.ofAll', { pct: pctOf(s.done, s.all) })}</div></div>
          <div className="st-kpi"><div className="st-label">{t('overview.kpiInWork')}</div><div className="st-kpi-value">{fmt(inWork)}</div>
            <div className="st-ov-kpi-sub">{overdue > 0
              ? <button type="button" className="st-link st-late-link" onClick={() => onDrillDown({ overdue: true })}>{t('overview.overdueOf', { n: fmt(overdue) })}</button>
              : t('overview.overdueOf', { n: 0 })}</div>
          </div>
          <div className="st-kpi"><div className="st-label"><span className="st-ov-wide">{t('overview.kpiClosed')}</span><span className="st-ov-narrow">{t('overview.kpiClosedShort')}</span></div><div className="st-kpi-value">{fmt(closed)}</div><div className="st-ov-kpi-sub">{t('overview.ofAll', { pct: pctOf(closed, s.all) })}</div></div>
        </div>
        <StackBar parts={legend} label={t('overview.barLabel', { done: s.done, work: workOk, overdue, closed })} />
        <ul className="st-ov-legend">
          {legend.map(l => (
            <li key={l.tone}><span className={`st-ov-mk st-stack-seg--${l.tone}`} aria-hidden="true" />{l.label} <b>{fmt(l.n)}</b></li>
          ))}
        </ul>
        <p className="st-ov-note">{t('overview.overdueNote')}</p>
      </Card>

      <div className="st-ov-grid">
        <Card className="st-ov-queue">
          <CardHead title={t('overview.queueTitle')} subtitle={t('overview.queueSub')}
            action={<button type="button" className="st-link st-ov-more" onClick={() => onDrillDown({ overdue: true })}>{t('overview.queueAll')} <ArrowRight size={14} aria-hidden="true" /></button>} />
          {queueQ.isLoading ? <LoadingBlock /> : queueQ.error ? <ErrorBlock onRetry={() => queueQ.refetch()} /> : !(queueQ.data?.items ?? []).length ? <EmptyBlock>{t('overview.queueEmpty')}</EmptyBlock> : (
            <ol className="st-ov-list">
              {queueQ.data!.items.slice(0, QUEUE_N).map(it => {
                const no = String(it.seq_no ?? it.id);
                return (
                  <li key={it.id}>
                    <button type="button" className="st-ov-q" aria-label={`${t('overview.queueOpen', { n: no })}. ${t('status.overdueDays', { n: it.days_overdue ?? 0 })}`}
                      onClick={() => onDrillDown({ open: { id: it.id, seq_no: it.seq_no } })}>
                      <b className="st-ov-q-no">{no}</b>
                      <span className="st-ov-q-body">
                        <span className="st-ov-q-text">{it.proposal_text || t('common.dash')}</span>
                        <span className="st-ov-q-meta">{[it.responsible_org, it.due_raw ? t('overview.queueDue', { due: it.due_raw }) : null].filter(Boolean).join(' · ')}</span>
                      </span>
                      <span className="st-late st-ov-q-late">{t('status.overdueDays', { n: it.days_overdue ?? 0 })}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </Card>

        <Card className="st-ov-orgs">
          <CardHead title={t('overview.orgsTitle')} subtitle={t('overview.orgsSub')} />
          {ownersQ.isLoading ? <LoadingBlock /> : ownersQ.error ? <ErrorBlock onRetry={() => ownersQ.refetch()} /> : !orgs.length ? <EmptyBlock>{t('overview.orgsEmpty')}</EmptyBlock> : (
            <>
              <ol className="st-ov-list">
                {orgs.slice(0, ORGS_N).map(o => (
                  <li key={o.org}>
                    <button type="button" className="st-ov-org" aria-label={t('overview.orgOpen', { org: o.org, n: o.overdue })}
                      onClick={() => onDrillDown({ search: o.org, overdue: true })}>
                      <span className="st-ov-org-name">{o.org}<span className="st-ov-q-meta">{t('overview.orgsDone', { pct: o.pct_done, done: o.done, total: o.total })}</span></span>
                      <span className="st-bar-track" aria-hidden="true"><span className="st-bar-fill st-bar-fill--late" style={{ width: `${maxOrg ? (o.overdue / maxOrg) * 100 : 0}%` }} /></span>
                      <b className="st-ov-org-n">{o.overdue}</b>
                    </button>
                  </li>
                ))}
              </ol>
              {restOrgs.length > 0 && (
                <p className="st-ov-note">{t('overview.orgsRest', { n: restOrgs.length, overdue: restOrgs.reduce((a, o) => a + o.overdue, 0) })}</p>
              )}
            </>
          )}
        </Card>
      </div>

      {showRegions && (
        mioQ.isLoading ? <Card><LoadingBlock /></Card> : mioQ.error ? <Card><ErrorBlock onRetry={() => mioQ.refetch()} /></Card> : mio.total > 0 && (
          <Card as="div" className="st-ov-mio">
            <button type="button" className="st-ov-mio-btn" onClick={() => onOpenRegions?.({})}>
              <span className="st-ov-mio-head">
                <span className="st-h2">{t('overview.mioTitle')}</span>
                <span className="st-card-sub st-ov-wide">{t('overview.mioSub')}</span>
              </span>
              <span className="st-ov-mio-kpis">
                <span><span className="st-label">{t('overview.mioDone')}</span><span className="st-ov-mio-v"><span className="st-ov-wide">{fmt(mio.done)} </span><span className="st-ov-mio-pct">{mio.pct}%</span></span></span>
                <span className="st-ov-wide"><span className="st-label">{t('overview.mioTotal')}</span><span className="st-ov-mio-v">{fmt(mio.total)}</span></span>
                <span><span className="st-label">{t('overview.mioOverdue')}</span><span className="st-ov-mio-v is-late">{fmt(mio.overdue)}</span></span>
              </span>
              <span className="st-ov-mio-bar">
                <StackBar size="sm" label={t('overview.mioBar', { done: mio.done, work: mio.work, overdue: mio.overdue, other: mio.other })}
                  parts={[{ n: mio.done, tone: 'done' }, { n: mio.work, tone: 'work' }, { n: mio.overdue, tone: 'late' }, { n: mio.other, tone: 'closed' }]} />
              </span>
              <b className="st-ov-mio-go"><span className="st-ov-wide">{t('overview.mioOpen')}</span><span className="st-ov-narrow">{t('overview.mioOpenShort')}</span> <ArrowRight size={14} aria-hidden="true" /></b>
            </button>
          </Card>
        )
      )}
    </div>
  );
}
