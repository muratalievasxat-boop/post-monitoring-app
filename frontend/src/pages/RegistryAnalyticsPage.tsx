import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { pctBucket } from '@/lib/debureau';
import { groupCompletionForms, type CompletionFormRow } from '@/lib/completionForm';
import { useI18n } from '@/i18n';
import { PageHeader, Card, CardHead, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import type { RegistryDrillDown } from '@/App';

interface Summary {
  bySphereStatus: { sphere: string; done: number; total: number; pct: number }[];
  byCompletionForm: CompletionFormRow[];
  byCycleTypeCompletion: { cycle: string; analiz_total: number; analiz_done: number; monitoring_total: number; monitoring_done: number }[];
}
interface OwnerRow { org: string; total: number; done: number; overdue: number; pct_done: number }
interface MatrixCell { sphere: string; cycle: string; total: number; done: number; pct: number }
interface Rec { id: string | number; cycle?: string; sphere_normalized?: string; due_sort_key?: string | null; due_parse_failed?: boolean | null }

const IN_WORK = 'В работе';
const PAGE = 500;
const ORGS_SHORT = 6;
const pctOf = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** Весь список рекомендаций по фильтру: бэкенд отдает не больше 500 за запрос. */
async function fetchAll(query: string): Promise<Rec[]> {
  const out: Rec[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await apiRequest('GET', `/api/recommendations?${query}&limit=${PAGE}&page=${page}`).then(x => x.json());
    out.push(...(r.items ?? []));
    if (out.length >= (r.total ?? 0) || !(r.items ?? []).length) break;
  }
  return out;
}

function startOfToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }

/** Аналитика реестра: разрезы, которые не помещаются на Обзор. Только чтение, данные из готовых эндпоинтов. */
export default function RegistryAnalyticsPage({ onDrillDown }: { onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const [allOrgs, setAllOrgs] = useState(false);

  const summaryQ = useQuery<Summary>({
    queryKey: ['/api/dashboard/summary'],
    queryFn: () => apiRequest('GET', '/api/dashboard/summary').then(r => r.json()),
  });
  const ownersQ = useQuery<OwnerRow[]>({
    queryKey: ['/api/dashboard/owners-ranking', 'pct_done', 50],
    queryFn: () => apiRequest('GET', '/api/dashboard/owners-ranking?metric=pct_done&limit=50').then(r => r.json()),
  });
  const matrixQ = useQuery<MatrixCell[]>({
    queryKey: ['/api/dashboard/sphere-cycle-matrix'],
    queryFn: () => apiRequest('GET', '/api/dashboard/sphere-cycle-matrix').then(r => r.json()),
  });
  const inWorkQ = useQuery<Rec[]>({
    queryKey: ['/api/recommendations', 'all', 'in-work'],
    queryFn: () => fetchAll(`status=${encodeURIComponent(IN_WORK)}`),
  });
  const overdueQ = useQuery<Rec[]>({
    queryKey: ['/api/recommendations', 'all', 'overdue'],
    queryFn: () => fetchAll('overdue=1'),
  });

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

  const overdueBySphere = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of overdueQ.data ?? []) { const k = r.sphere_normalized || ''; m.set(k, (m.get(k) ?? 0) + 1); }
    return m;
  }, [overdueQ.data]);

  const orgs = useMemo(() => [...(ownersQ.data ?? [])].sort((a, b) => a.pct_done - b.pct_done || b.total - a.total), [ownersQ.data]);
  const spheres = useMemo(() => [...(summaryQ.data?.bySphereStatus ?? [])].sort((a, b) => b.pct - a.pct || b.total - a.total), [summaryQ.data]);
  const forms = useMemo(() => {
    const g = groupCompletionForms(summaryQ.data?.byCompletionForm ?? []).map(x => ({ ...x, pct: pctOf(x.done, x.total) }));
    const other = g.filter(x => x.category === 'Прочее');
    return [...g.filter(x => x.category !== 'Прочее').sort((a, b) => b.pct - a.pct), ...other];
  }, [summaryQ.data]);
  const worstForm = useMemo(() => forms.filter(f => f.total > 0).reduce<typeof forms[number] | null>((w, f) => (!w || f.pct < w.pct ? f : w), null), [forms]);

  const matrix = useMemo(() => {
    const cells = matrixQ.data ?? [];
    const cycles = [...new Set(cells.map(c => c.cycle))];
    const rows = spheres.length ? spheres.map(s => s.sphere) : [...new Set(cells.map(c => c.sphere))];
    const by = new Map(cells.map(c => [`${c.sphere}|${c.cycle}`, c]));
    return { cycles, rows, by };
  }, [matrixQ.data, spheres]);

  const typeRows = summaryQ.data?.byCycleTypeCompletion ?? [];
  const shownOrgs = allOrgs ? orgs : orgs.slice(0, ORGS_SHORT);

  const more = (onClick: () => void) => (
    <button type="button" className="st-link st-ov-more" onClick={onClick}>{t('ranalytics.toRegistry')} <ArrowRight size={14} aria-hidden="true" /></button>
  );
  const state = (q: { isLoading: boolean; error: unknown; refetch: () => unknown }) =>
    q.isLoading ? <LoadingBlock /> : q.error ? <ErrorBlock onRetry={() => q.refetch()} /> : null;

  return (
    <div className="st-page st-ov st-ra">
      <PageHeader title={t('ranalytics.title')} subtitle={t('ranalytics.subtitle')} />

      <div className="st-ra-grid">
        {/* 4. Ближайшие сроки */}
        <Card>
          <CardHead title={t('ranalytics.deadlinesTitle')} subtitle={t('ranalytics.deadlinesSub')} action={more(() => onDrillDown({ status: IN_WORK }))} />
          {state(inWorkQ) ?? (
            <>
              <ul className="st-ra-tiles">
                {([['d30', deadlines.d30], ['d90', deadlines.d90], ['dLater', deadlines.later], ['dNone', deadlines.none]] as const).map(([k, n]) => (
                  <li key={k} className={`st-ra-tile${k === 'd30' && n > 0 ? ' st-ra-tile--soon' : ''}`}>
                    <b className="st-ra-tile-n">{n.toLocaleString('ru-RU')}</b>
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

        {/* 6. Ведомства: доля исполнения */}
        <Card>
          <CardHead title={t('ranalytics.orgsTitle')} subtitle={t('ranalytics.orgsSub')} />
          {state(ownersQ) ?? (!orgs.length ? <EmptyBlock /> : (
            <>
              <ul className="st-ra-bars">
                {shownOrgs.map(o => (
                  <li key={o.org}>
                    <button type="button" className="st-ra-bar" aria-label={t('ranalytics.orgOpen', { org: o.org, pct: o.pct_done, done: o.done, total: o.total })}
                      onClick={() => onDrillDown({ org: o.org })}>
                      <span className="st-ra-bar-label">{o.org}</span>
                      <span className="st-bar-track" aria-hidden="true"><span className="st-bar-fill st-bar-fill--done" style={{ width: `${o.pct_done}%` }} /></span>
                      <span className="st-ra-bar-v"><b>{o.pct_done}%</b> <span className="st-muted">{t('ranalytics.doneOf', { done: o.done, total: o.total })}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
              {orgs.length > ORGS_SHORT && (
                <button type="button" className="st-link st-ov-more st-ra-toggle" aria-expanded={allOrgs} onClick={() => setAllOrgs(v => !v)}>
                  {allOrgs ? t('ranalytics.orgsShowLess') : t('ranalytics.orgsShowAll', { n: orgs.length })}
                </button>
              )}
            </>
          ))}
        </Card>

        {/* 7. Сферы */}
        <Card>
          <CardHead title={t('ranalytics.spheresTitle')} subtitle={t('ranalytics.spheresSub')} />
          {state(summaryQ) ?? (!spheres.length ? <EmptyBlock /> : (
            <ul className="st-ra-bars">
              {spheres.map(s => {
                const od = overdueBySphere.get(s.sphere) ?? 0;
                return (
                  <li key={s.sphere}>
                    <button type="button" className="st-ra-bar" aria-label={t('ranalytics.sphereOpen', { sphere: s.sphere, pct: s.pct, done: s.done, total: s.total, overdue: od })}
                      onClick={() => onDrillDown({ sphere: s.sphere })}>
                      <span className="st-ra-bar-label">{s.sphere}</span>
                      <span className="st-bar-track" aria-hidden="true"><span className="st-bar-fill st-bar-fill--done" style={{ width: `${s.pct}%` }} /></span>
                      <span className="st-ra-bar-v"><b>{s.pct}%</b> <span className="st-muted">{t('ranalytics.doneOf', { done: s.done, total: s.total })}</span>
                        {od > 0 && <span className="st-late st-ra-od">{t('ranalytics.sphereOverdue', { n: od })}</span>}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ))}
        </Card>

        {/* 8. Сфера × цикл */}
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

        {/* 9. Форма завершения */}
        <Card>
          <CardHead title={t('ranalytics.formsTitle')} subtitle={t('ranalytics.formsSub')} />
          {state(summaryQ) ?? (!forms.length ? <EmptyBlock /> : (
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
          ))}
        </Card>

        {/* 10. Анализ и мониторинг по циклам */}
        <Card>
          <CardHead title={t('ranalytics.typeTitle')} subtitle={t('ranalytics.typeSub')} />
          {state(summaryQ) ?? (!typeRows.length ? <EmptyBlock /> : (
            <>
              <div className="st-ra-cols">
                {typeRows.map(r => {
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
          ))}
        </Card>
      </div>
    </div>
  );
}
