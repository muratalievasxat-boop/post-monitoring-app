import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Download } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { downloadWithAuth } from '@/lib/download';
import { pctBucket, toRegionSummaries, type MioSummary } from '@/lib/debureau';
import { groupCompletionForms } from '@/lib/completionForm';
import { useI18n } from '@/i18n';
import { PageHeader, Card, CardHead, Button, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import { useRegistryTotals, useOverdueRecs, useInWorkRecs, pctOf, type StatusMode } from '@/lib/registryTotals';
import { TotalsWaffle, TotalsKpis, StatusSwitch, CyclesHeat, OrgsTable, SpheresBars, OrgsTiles, type OwnerRow } from '@/components/registry/RegistryCharts';
import type { RegistryDrillDown, RegionsIntent } from '@/App';

interface QueueItem {
  id: number | string; seq_no?: number | string | null; proposal_text?: string | null; responsible_org?: string | null;
  due_raw?: string | null; days_overdue?: number | null;
}
interface MatrixCell { sphere: string; cycle: string; total: number; done: number; pct: number }

const QUEUE_N = 4;
const ORGS_N = 6;
const WEAK_N = 3;
const IN_WORK = 'В работе';
const fmt = (n: number) => n.toLocaleString('ru-RU');

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }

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
  const [mode, setMode] = useState<StatusMode>('late');

  const { summaryQ, totals } = useRegistryTotals();
  const overdueQ = useOverdueRecs();
  const inWorkQ = useInWorkRecs();
  const queueQ = useQuery<{ items: QueueItem[] }>({
    queryKey: ['/api/dashboard/action-queue', QUEUE_N],
    queryFn: () => apiRequest('GET', `/api/dashboard/action-queue?limit=${QUEUE_N}`).then(r => r.json()),
  });
  const ownersQ = useQuery<OwnerRow[]>({
    queryKey: ['/api/dashboard/owners-ranking', 'overdue', 50],
    queryFn: () => apiRequest('GET', '/api/dashboard/owners-ranking?metric=overdue&limit=50').then(r => r.json()),
  });
  const matrixQ = useQuery<MatrixCell[]>({
    queryKey: ['/api/dashboard/sphere-cycle-matrix'],
    queryFn: () => apiRequest('GET', '/api/dashboard/sphere-cycle-matrix').then(r => r.json()),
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

  // Ближайшие сроки: только «В работе» с неистекшим сроком.
  const deadlines = useMemo(() => {
    const today = startOfToday().getTime();
    const day = 86_400_000;
    const c = { d30: 0, d90: 0, later: 0, none: 0 };
    for (const r of inWorkQ.data ?? []) {
      if (!r.due_sort_key || r.due_parse_failed) { c.none++; continue; }
      const diff = (new Date(r.due_sort_key).getTime() - today) / day;
      if (diff < 0) continue;
      if (diff < 30) c.d30++; else if (diff < 90) c.d90++; else c.later++;
    }
    return { ...c, inTime: c.d30 + c.d90 + c.later + c.none };
  }, [inWorkQ.data]);

  const forms = useMemo(() => {
    const g = groupCompletionForms(summaryQ.data?.byCompletionForm ?? []).map(x => ({ ...x, pct: pctOf(x.done, x.total) }));
    const other = g.filter(x => x.category === 'Прочее');
    return [...g.filter(x => x.category !== 'Прочее').sort((a, b) => b.pct - a.pct), ...other];
  }, [summaryQ.data]);
  const worstForm = useMemo(() => forms.filter(f => f.total > 0).reduce<typeof forms[number] | null>((w, f) => (!w || f.pct < w.pct ? f : w), null), [forms]);

  const matrix = useMemo(() => {
    const cells = matrixQ.data ?? [];
    const cycles = [...new Set(cells.map(c => c.cycle))];
    const spheres = [...(summaryQ.data?.bySphereStatus ?? [])].sort((a, b) => b.pct - a.pct || b.total - a.total).map(s => s.sphere);
    const rows = spheres.length ? spheres : [...new Set(cells.map(c => c.sphere))];
    const by = new Map(cells.map(c => [`${c.sphere}|${c.cycle}`, c]));
    return { cycles, rows, by };
  }, [matrixQ.data, summaryQ.data]);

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

      <div className="st-ov-switch">
        <span>{t('overview.switchLabel')}</span>
        <StatusSwitch mode={mode} onChange={setMode} />
        <span className="st-muted">{t('overview.switchHint')}</span>
      </div>

      <div className="st-ov-row">
        <Card>
          <CardHead title={t('overview.cyclesTitle')} subtitle={t('overview.cyclesSub')} />
          {state(overdueQ) ?? state(inWorkQ) ?? (
            <>
              <CyclesHeat summary={summaryQ.data!} overdue={overdueQ.data ?? []} inWork={inWorkQ.data ?? []} mode={mode} onDrillDown={onDrillDown} />
              <p className="st-ov-note">{t('charts.cyclesNote')}</p>
            </>
          )}
        </Card>

        <Card className="st-ov-queue">
          <CardHead title={t('overview.queueTitle')} subtitle={t('overview.queueSub')}
            action={more(t('overview.queueAll'), () => onDrillDown({ overdue: true }))} />
          {state(queueQ) ?? (!(queueQ.data?.items ?? []).length ? <EmptyBlock>{t('overview.queueEmpty')}</EmptyBlock> : (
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
          ))}
        </Card>
      </div>

      <Card className="st-ov-full st-ov-orgs">
        <CardHead title={t('overview.orgsTitle')} subtitle={t(`overview.orgsSub_${mode}`)} />
        {state(ownersQ) ?? (!(ownersQ.data ?? []).length ? <EmptyBlock>{t('overview.orgsEmpty')}</EmptyBlock> : (
          <OrgsTable orgs={ownersQ.data ?? []} limit={ORGS_N} mode={mode} onDrillDown={onDrillDown} />
        ))}
      </Card>

      <div className="st-ov-row">
        <Card>
          <CardHead title={t('charts.spheresTitle')} subtitle={t(`overview.spheresSub_${mode}`)} />
          {state(overdueQ) ?? state(inWorkQ) ?? (!(summaryQ.data?.bySphereStatus ?? []).length ? <EmptyBlock /> : (
            <SpheresBars summary={summaryQ.data!} overdue={overdueQ.data ?? []} inWork={inWorkQ.data ?? []} mode={mode} onDrillDown={onDrillDown} />
          ))}
        </Card>

        <Card>
          <CardHead title={t('ranalytics.heatTitle')} subtitle={t('ranalytics.heatSub')} />
          {state(matrixQ) ?? (!matrix.cycles.length ? <EmptyBlock /> : (
            <>
              <div className="st-ra-heat-wrap" tabIndex={0} role="region" aria-label={t('ranalytics.heatScroll')}>
                <table className="st-ra-heat">
                  <caption className="st-sr-only">{t('ranalytics.heatCaption')}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className="st-sr-only">{t('ranalytics.sphere')}</th>
                      {matrix.cycles.map(c => <th key={c} scope="col"><span className="st-sr-only">{t('ranalytics.cycleN', { c })}</span><span aria-hidden="true">{c}</span></th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {matrix.rows.map(sp => (
                      <tr key={sp}>
                        <th scope="row">{sp}</th>
                        {matrix.cycles.map(c => {
                          const cell = matrix.by.get(`${sp}|${c}`);
                          if (!cell) return <td key={c}><span className="st-ra-cell st-ra-cell--empty" title={t('ranalytics.heatEmpty')}><span aria-hidden="true">·</span><span className="st-sr-only">{t('ranalytics.heatEmpty')}</span></span></td>;
                          const label = t('ranalytics.heatCell', { sphere: sp, cycle: c, pct: cell.pct, done: cell.done, total: cell.total });
                          return (
                            <td key={c}>
                              <button type="button" className={`st-ra-cell st-ra-cell--b${pctBucket(cell.pct)}`} title={label} aria-label={label}
                                onClick={() => onDrillDown({ sphere: sp, cycle: c })}>{cell.pct}%</button>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="st-map-legend st-ra-legend">
                <ul aria-label={t('ranalytics.legend')}>
                  {([0, 25, 50, 75] as const).map(b => <li key={b}><span className={`st-ra-sw st-ra-cell--b${b}`} aria-hidden="true" />{t(`ranalytics.bucket${b}`)}</li>)}
                </ul>
              </div>
              <p className="st-ov-note">{t('ranalytics.heatNote')}</p>
            </>
          ))}
        </Card>
      </div>

      <div className="st-ov-row">
        <Card>
          <CardHead title={t('ranalytics.deadlinesTitle')} subtitle={t('ranalytics.deadlinesSub')} action={more(t('ranalytics.toRegistry'), () => onDrillDown({ status: IN_WORK }))} />
          {state(inWorkQ) ?? (
            <>
              <ul className="st-ra-tiles">
                {([['d30', deadlines.d30], ['d90', deadlines.d90], ['dLater', deadlines.later], ['dNone', deadlines.none]] as const).map(([k, n]) => (
                  <li key={k} className={`st-ra-tile${k === 'd30' && n > 0 ? ' st-ra-tile--soon' : ''}`}>
                    <b className="st-ra-tile-n">{fmt(n)}</b>
                    <span>{t(`ranalytics.${k}`)}</span>
                  </li>
                ))}
              </ul>
              <p className="st-ov-note">{deadlines.none > 0
                ? t('ranalytics.deadlinesNote', { n: deadlines.inTime, none: deadlines.none })
                : t('ranalytics.deadlinesNoteOk', { n: deadlines.inTime })}</p>
            </>
          )}
        </Card>

        <Card>
          <CardHead title={t('ranalytics.formsTitle')} subtitle={t('ranalytics.formsSub')} />
          {!forms.length ? <EmptyBlock /> : (
            <>
              <ul className="st-ra-bars">
                {forms.map(f => (
                  <li key={f.category} className="st-ra-bar st-ra-bar--static" title={t('ranalytics.formsVariants', { n: f.variants.length })}>
                    <span className="st-ra-bar-label">{f.category}</span>
                    <span className="st-bar-track" aria-hidden="true"><span className="st-bar-fill st-bar-fill--done" style={{ width: `${f.pct}%` }} /></span>
                    <span className="st-ra-bar-v"><b>{f.pct}%</b> <span className="st-muted">{t('ranalytics.doneOf', { done: f.done, total: f.total })}</span></span>
                  </li>
                ))}
              </ul>
              {worstForm && <p className="st-ov-note">{t('ranalytics.formsWorst', { name: worstForm.category, pct: worstForm.pct, done: worstForm.done, total: worstForm.total })}</p>}
            </>
          )}
        </Card>
      </div>

      <div className="st-ov-row">
        <Card>
          <CardHead title={t('ranalytics.tilesTitle')} subtitle={t('ranalytics.tilesSub')} />
          {state(ownersQ) ?? <OrgsTiles orgs={ownersQ.data ?? []} onDrillDown={onDrillDown} />}
        </Card>
        <TypeByCycle rows={summaryQ.data?.byCycleTypeCompletion ?? []} onDrillDown={onDrillDown} />
      </div>
    </div>
  );
}

/** Анализ и мониторинг по циклам: доля исполнения по типу рекомендации. */
function TypeByCycle({ rows, onDrillDown }: { rows: { cycle: string; analiz_total: number; analiz_done: number; monitoring_total: number; monitoring_done: number }[]; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  return (
    <Card>
      <CardHead title={t('ranalytics.typeTitle')} subtitle={t('ranalytics.typeSub')} />
      {!rows.length ? <EmptyBlock /> : (
        <>
          <div className="st-ra-cols">
            {rows.map(r => {
              const bars = [
                { type: 'Анализ', label: t('ranalytics.typeAnalysis'), tone: 'a', done: r.analiz_done, total: r.analiz_total },
                { type: 'Мониторинг', label: t('ranalytics.typeMonitoring'), tone: 'm', done: r.monitoring_done, total: r.monitoring_total },
              ];
              return (
                <div key={r.cycle} className="st-ra-col-group" role="group" aria-label={t('ranalytics.cycleN', { c: r.cycle })}>
                  <div className="st-ra-col-pair">
                    {bars.map(b => {
                      const pct = pctOf(b.done, b.total);
                      return (
                        <button key={b.type} type="button" className="st-ra-col" disabled={!b.total}
                          aria-label={t('ranalytics.typeBar', { cycle: r.cycle, type: b.label, pct, done: b.done, total: b.total })}
                          onClick={() => onDrillDown({ cycle: r.cycle, type: b.type })}>
                          <span className="st-ra-col-v">{pct}%</span>
                          <span className="st-ra-col-track"><span className={`st-ra-col-fill st-ra-col-fill--${b.tone}`} style={{ height: `${pct}%` }} /></span>
                          <span className="st-ra-col-n">{t('ranalytics.doneOf', { done: b.done, total: b.total })}</span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="st-ra-col-x" aria-hidden="true">{t('ranalytics.cycleN', { c: r.cycle })}</span>
                </div>
              );
            })}
          </div>
          <ul className="st-ov-legend st-ra-col-legend" aria-label={t('ranalytics.legend')}>
            <li><span className="st-ov-mk st-ra-col-fill--a" aria-hidden="true" />{t('ranalytics.typeAnalysis')} <span className="st-muted">{t('ranalytics.typeLeft')}</span></li>
            <li><span className="st-ov-mk st-ra-col-fill--m" aria-hidden="true" />{t('ranalytics.typeMonitoring')} <span className="st-muted">{t('ranalytics.typeRight')}</span></li>
          </ul>
          <p className="st-ov-note">{t('ranalytics.typeNote')}</p>
        </>
      )}
    </Card>
  );
}
