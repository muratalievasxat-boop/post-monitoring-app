import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, Map as MapIcon, AlertTriangle, Target, ArrowRight } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { toRegionSummaries, type MioSummary, type RegionSummary } from '@/lib/debureau';
import { shortRegion } from '@/lib/kzRegions';
import { useI18n } from '@/i18n';
import { PageHeader, Card, CardHead, Progress, Button, LoadingBlock, ErrorBlock } from '@/components/ui';
import { RegionMap } from '@/components/map/RegionMap';
import type { RegistryDrillDown, RegionsIntent } from '@/App';

interface Summary { totals: { all: number; done: number; overdue: number } }
interface OwnerRow { org: string; overdue: number }

const pctOf = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** Обзор: KPI реестра и регионов, просрочка, «Требуют внимания», карта и слабые регионы. */
export default function OverviewPage({ onDrillDown, onOpenRegions, showRegions }: {
  onDrillDown: (f: RegistryDrillDown) => void;
  onOpenRegions?: (i: RegionsIntent) => void;
  /** Роль видит раздел «Регионы» (у роли monitor доступа к МИО нет). */
  showRegions: boolean;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<string | null>(null);

  const summaryQ = useQuery<Summary>({
    queryKey: ['/api/dashboard/summary'],
    queryFn: () => apiRequest('GET', '/api/dashboard/summary').then(r => r.json()),
  });
  const mioQ = useQuery<MioSummary>({
    queryKey: ['/api/mio/summary'],
    queryFn: () => apiRequest('GET', '/api/mio/summary').then(r => r.json()),
    enabled: showRegions,
  });
  const ownersQ = useQuery<OwnerRow[]>({
    queryKey: ['/api/dashboard/owners-ranking', 'overdue', 3],
    queryFn: () => apiRequest('GET', '/api/dashboard/owners-ranking?metric=overdue&limit=3').then(r => r.json()),
    enabled: !showRegions,
  });

  const rows: RegionSummary[] = useMemo(() => toRegionSummaries(mioQ.data).filter(r => r.total > 0), [mioQ.data]);
  const mioTotal = rows.reduce((a, r) => a + r.total, 0);
  const mioDone = rows.reduce((a, r) => a + r.done, 0);
  const mioOverdue = rows.reduce((a, r) => a + r.overdue, 0);
  const low = useMemo(() => [...rows].sort((a, b) => a.pct - b.pct || b.overdue - a.overdue).slice(0, 5), [rows]);
  const topOverdue = useMemo(() => [...rows].filter(r => r.overdue > 0).sort((a, b) => b.overdue - a.overdue).slice(0, 3), [rows]);

  const s = summaryQ.data?.totals;

  if (summaryQ.isLoading) return <div className="st-page"><PageHeader title={t('overview.title')} subtitle={t('overview.subtitle')} /><LoadingBlock /></div>;
  if (summaryQ.error || !s) return <div className="st-page"><PageHeader title={t('overview.title')} /><ErrorBlock onRetry={() => summaryQ.refetch()} /></div>;

  const regPct = pctOf(s.done, s.all);
  const mioPct = pctOf(mioDone, mioTotal);
  const attentionList = showRegions
    ? topOverdue.map(r => `${shortRegion(r.region)} ${r.overdue}`).join(', ')
    : (ownersQ.data ?? []).filter(o => o.overdue > 0).map(o => `${o.org} ${o.overdue}`).join(', ');

  return (
    <div className="st-page">
      <PageHeader title={t('overview.title')} subtitle={t('overview.subtitle')} />

      <div className={`st-ov-kpis${showRegions ? '' : ' st-ov-kpis--2'}`}>
        <Card className="st-ov-kpi">
          <h2 className="st-ov-kpi-title"><FileText size={16} aria-hidden="true" />{t('overview.registry')}</h2>
          <div className="st-ov-big"><span className="st-num">{s.done.toLocaleString('ru-RU')}</span><span className="st-ov-of">{t('overview.ofTotal', { n: s.all.toLocaleString('ru-RU') })}</span></div>
          <div className="st-ov-row"><span>{t('overview.done')}</span><b>{regPct}%</b></div>
          <Progress value={regPct} label={t('overview.progressLabel', { pct: regPct })} />
        </Card>

        {showRegions && (
          <Card className="st-ov-kpi">
            <h2 className="st-ov-kpi-title"><MapIcon size={16} aria-hidden="true" />{t('overview.regions')}</h2>
            {mioQ.isLoading ? <LoadingBlock /> : (
              <>
                <div className="st-ov-big"><span className="st-num">{mioDone.toLocaleString('ru-RU')}</span><span className="st-ov-of">{t('overview.ofTotal', { n: mioTotal.toLocaleString('ru-RU') })}</span></div>
                <div className="st-ov-row"><span>{t('overview.doneRegions', { n: rows.length })}</span><b>{mioPct}%</b></div>
                <Progress value={mioPct} label={t('overview.progressLabel', { pct: mioPct })} />
              </>
            )}
          </Card>
        )}

        <Card tone="late" className="st-ov-kpi">
          <h2 className="st-ov-kpi-title st-ov-kpi-title--late"><AlertTriangle size={16} aria-hidden="true" />{t('overview.overdue')}</h2>
          <div className="st-ov-late">
            <button type="button" className="st-ov-late-item" onClick={() => onDrillDown({ overdue: true })}>
              <span className="st-num">{s.overdue.toLocaleString('ru-RU')}</span>
              <span>{t('overview.overdueRegistry')}</span>
            </button>
            {showRegions && (
              <button type="button" className="st-ov-late-item" onClick={() => onOpenRegions?.({ sort: 'overdue', overdue: true })}>
                <span className="st-num">{mioOverdue.toLocaleString('ru-RU')}</span>
                <span>{t('overview.overdueRegions')}</span>
              </button>
            )}
          </div>
          <div className="st-ov-note" title={t('overview.overdueHint')}>{t('overview.overdueNote')}</div>
        </Card>
      </div>

      <Card tone="focus" className="st-ov-attention">
        <Target size={18} aria-hidden="true" />
        <b>{t('overview.attention')}</b>
        <span className="st-ov-attention-text">
          {attentionList
            ? (showRegions ? t('overview.attentionRegions', { list: attentionList }) : t('overview.attentionOrgs', { list: attentionList }))
            : t('overview.attentionNone')}
        </span>
        {attentionList && (
          showRegions
            ? <button type="button" className="st-link st-ov-attention-link" onClick={() => onOpenRegions?.({ sort: 'overdue' })}>{t('overview.toRating')} <ArrowRight size={14} aria-hidden="true" /></button>
            : <button type="button" className="st-link st-ov-attention-link" onClick={() => onDrillDown({ overdue: true })}>{t('overview.toOverdue')} <ArrowRight size={14} aria-hidden="true" /></button>
        )}
      </Card>

      {showRegions && (
        <div className="st-ov-grid">
          <Card>
            <CardHead title={t('overview.mapTitle')} subtitle={t('overview.mapSub')}
              action={<Button size="sm" onClick={() => onOpenRegions?.({ region: selected ?? undefined })}>{t('overview.openMap')} <ArrowRight size={14} aria-hidden="true" /></Button>} />
            {mioQ.isLoading ? <LoadingBlock /> : mioQ.error ? <ErrorBlock onRetry={() => mioQ.refetch()} /> : (
              <RegionMap rows={rows} selected={selected} onSelect={r => setSelected(cur => (cur === r ? null : r))} fallbackRegion={low[0]?.region} />
            )}
          </Card>

          <Card>
            <CardHead title={t('overview.lowTitle')} subtitle={t('overview.lowSub')} />
            <table className="st-low">
              <thead>
                <tr>
                  <th scope="col">{t('overview.colRegion')}</th>
                  <th scope="col" className="num">{t('overview.colShare')}</th>
                  <th scope="col" className="num">{t('overview.colOverdue')}</th>
                </tr>
              </thead>
              <tbody>
                {low.map(r => (
                  <tr key={r.region} className={selected === r.region ? 'is-selected' : undefined}>
                    <th scope="row">
                      <button type="button" className="st-low-name" onClick={() => onOpenRegions?.({ region: r.region })}>{r.region}</button>
                      <Progress value={r.pct} label={t('overview.progressLabel', { pct: r.pct })} tone={r.pct < 25 ? 'late' : r.pct < 50 ? 'warn' : undefined} />
                    </th>
                    <td className="num"><b className="st-low-pct">{r.pct}%</b><div className="st-low-of">{t('map.doneOf', { done: r.done, total: r.total })}</div></td>
                    <td className="num">{r.overdue > 0 ? <span className="st-badge-late">{r.overdue}</span> : <span className="st-muted">0</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button type="button" className="st-link st-low-all" onClick={() => onOpenRegions?.({ sort: 'low' })}>
              {t('overview.allRegions', { n: rows.length })} <ArrowRight size={14} aria-hidden="true" />
            </button>
          </Card>
        </div>
      )}
    </div>
  );
}
