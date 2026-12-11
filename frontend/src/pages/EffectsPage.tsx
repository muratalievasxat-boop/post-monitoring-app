// Страница «Эффекты» (макет v5, 10.12): покрытие эффектом, разделы анализа, циклы и список всех эффектов.
// Цифры только из API /api/dashboard/effects/coverage и /effects/list.
import { useState } from 'react';
import { useQuery, keepPreviousData } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { useI18n } from '@/i18n';
import { PageHeader, Card, CardHead, InfoHint, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import { cyclesLabel, useMoney } from '@/components/overview/EffectsBlocks';
import type { RegistryDrillDown } from '@/App';

interface Coverage {
  available: boolean;
  totals?: { total: number; with_effect: number; with_sum: number; scale_only: number };
  by_cycle?: { cycle: string; total: number; with_effect: number }[];
  by_part?: { part: string; total: number; with_effect: number }[];
  regions?: { totals: { total: number; with_effect: number; with_sum: number; scale_only: number } };
}
interface Row {
  id: number; seq_no: number; rec_id: number | null; cycle: string | null; part: string | null; title: string | null;
  kind: string; type: string | null; value: number | null; value_norm: number | null; unit: string | null; nature: string;
  before: number | null; after: number | null; status: 'done' | 'work' | 'other'; status_text: string | null;
}
interface List { available: boolean; total: number; rows: Row[] }

type Kind = 'budget_year' | 'budget_once' | 'staff' | 'term' | 'docs' | 'visits' | 'citizen_time' | 'staff_time' | 'reports' | 'scale' | 'other';
const KINDS = ['all', 'budget', 'staff', 'term', 'docs', 'visits', 'time', 'reports', 'scale'] as const;
const STATUSES = ['any', 'done', 'work'] as const;
const PAGE = 30;
const nf = (n: number, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d });
const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);

export default function EffectsPage({ onDrillDown }: { onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const money = useMoney();
  const [kind, setKind] = useState<(typeof KINDS)[number]>('all');
  const [status, setStatus] = useState<(typeof STATUSES)[number]>('any');
  const [limit, setLimit] = useState(PAGE);

  const covQ = useQuery<Coverage>({
    queryKey: ['/api/dashboard/effects/coverage'],
    queryFn: () => apiRequest('GET', '/api/dashboard/effects/coverage').then(r => r.json()),
  });
  const qs = new URLSearchParams({ limit: String(limit) });
  if (kind !== 'all') qs.set('kind', kind);
  if (status !== 'any') qs.set('status', status);
  const listQ = useQuery<List>({
    queryKey: ['/api/dashboard/effects/list', kind, status, limit],
    queryFn: () => apiRequest('GET', `/api/dashboard/effects/list?${qs}`).then(r => r.json()),
    placeholderData: keepPreviousData,
  });

  const cov = covQ.data;
  const header = (
    <PageHeader title={t('effects.pageTitle')}
      subtitle={cov?.by_cycle?.length ? t('effects.pageSub', { cycles: cyclesLabel(cov.by_cycle.map(c => c.cycle)) }) : undefined} />
  );
  if (covQ.isLoading) return <div className="st-page">{header}<LoadingBlock /></div>;
  if (covQ.error) return <div className="st-page">{header}<ErrorBlock onRetry={() => covQ.refetch()} /></div>;
  if (!cov?.available || !cov.totals) return <div className="st-page">{header}<EmptyBlock>{t('effects.empty')}</EmptyBlock></div>;

  const tt = cov.totals;
  const effectText = (r: Row): [string, string] => {
    const v = r.value_norm ?? r.value ?? 0;
    switch (r.kind) {
      case 'budget_year': { const [a, u] = money(v); return [`${a} ${u}`, t('effects.perYear')]; }
      case 'budget_once': { const [a, u] = money(v); return [`${a} ${u}`, t('effects.once')]; }
      case 'staff': return [nf(v, 1), t('effects.u_staff')];
      case 'term': return r.before != null && r.after != null
        ? [t('effects.termShort', { b: nf(r.before), a: nf(r.after) }), t('effects.u_term')]
        : [nf(v), t('effects.u_days')];
      case 'docs': return [nf(v), t('effects.u_docs')];
      case 'visits': return [nf(v), t('effects.u_visits')];
      case 'citizen_time': case 'staff_time': return [nf(v), t('effects.u_hours')];
      case 'reports': return [nf(v), t('effects.u_reports')];
      default: return [r.value != null ? nf(r.value, 1) : '', r.unit ?? ''];
    }
  };
  const open = (r: Row) => onDrillDown(r.rec_id != null ? { open: { id: r.rec_id, seq_no: r.seq_no } } : { search: String(r.seq_no) });
  const bars = (items: { key: string; name: string; total: number; with_effect: number }[], onClick: (k: string) => void) => (
    <ul className="st-fx-bars">
      {items.map(i => (
        <li key={i.key}>
          <button type="button" className="st-fx-br" onClick={() => onClick(i.key)}
            aria-label={t('effects.barOpen', { name: i.name, n: i.with_effect, total: i.total })}>
            <span className="st-fx-br-top"><span>{i.name}</span><span className="st-fx-br-v"><b>{nf(i.with_effect)}</b> {t('effects.ofN', { n: nf(i.total) })}</span></span>
            <span className="st-fx-br-bar" aria-hidden="true"><i style={{ width: `${pct(i.with_effect, i.total)}%` }} /></span>
          </button>
        </li>
      ))}
    </ul>
  );
  const list = listQ.data;

  return (
    <div className="st-page st-fx-page">
      {header}
      <Card>
        <div className="st-fx-kp">
          <div><span className="st-fx-kp-v">{nf(tt.total)}</span><span>{t('effects.kpiTotal')}</span></div>
          <div><span className="st-fx-kp-v st-fx-kp-v--g">{nf(tt.with_effect)}</span><span>{t('effects.kpiWith')} <InfoHint text={t('effects.kpiWithHint')} /></span></div>
          <div><span className="st-fx-kp-v">{nf(tt.with_sum)}</span><span>{t('effects.kpiSum')} <InfoHint text={t('effects.kpiSumHint')} /></span></div>
          <div><span className="st-fx-kp-v">{nf(tt.scale_only)}</span><span>{t('effects.kpiScale')}</span></div>
        </div>
        {cov.regions && cov.regions.totals.total > 0 && (
          <div className="st-fx-kp-reg">
            <b>{t('effects.kpiRegions')}</b>
            <span>{t('effects.kpiRegionsVal', { n: nf(cov.regions.totals.total), w: nf(cov.regions.totals.with_effect), s: nf(cov.regions.totals.with_sum) })}</span>
          </div>
        )}
      </Card>

      <div className="st-fx-two">
        <Card>
          <CardHead title={t('effects.byPart')} subtitle={t('effects.byPartSub')} />
          {bars((cov.by_part ?? []).map(p => ({ key: p.part, name: p.part, total: p.total, with_effect: p.with_effect })),
            () => onDrillDown({ effect: 'any' }))}
        </Card>
        <Card>
          <CardHead title={t('effects.byCycle')} subtitle={t('effects.byCycleSub')} />
          {bars((cov.by_cycle ?? []).map(c => ({ key: c.cycle, name: t('charts.cycleN', { c: c.cycle }), total: c.total, with_effect: c.with_effect })),
            c => onDrillDown({ effect: 'any', cycle: c }))}
        </Card>
      </div>

      <Card>
        <CardHead title={t('effects.listTitle')} subtitle={t('effects.listSub')} />
        <div className="st-fx-chips" role="group" aria-label={t('effects.filterKind')}>
          {KINDS.map(k => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setLimit(PAGE); }}>{t(`effects.f_${k}`)}</button>
          ))}
        </div>
        <div className="st-fx-chips st-fx-chips--sm" role="group" aria-label={t('effects.filterStatus')}>
          {STATUSES.map(s => (
            <button key={s} type="button" aria-pressed={status === s} onClick={() => { setStatus(s); setLimit(PAGE); }}>{t(`effects.s_${s}`)}</button>
          ))}
        </div>
        {listQ.isLoading ? <LoadingBlock /> : listQ.error ? <ErrorBlock onRetry={() => listQ.refetch()} /> : !list?.rows.length ? (
          <EmptyBlock>{t('effects.emptyFilter')}</EmptyBlock>
        ) : (
          <>
            <div className="st-fx-tbl" role="table" aria-label={t('effects.listTitle')}>
              <div className="st-fx-tr st-fx-th" role="row">
                <span role="columnheader">{t('effects.colNo')}</span><span role="columnheader">{t('effects.colCycle')}</span>
                <span role="columnheader">{t('effects.colRec')}</span><span role="columnheader">{t('effects.colKind')}</span>
                <span role="columnheader">{t('effects.colEffect')}</span><span role="columnheader">{t('effects.colStatus')}</span><span />
              </div>
              {list.rows.map(r => {
                const [v, sub] = effectText(r);
                return (
                  <button key={r.id} type="button" role="row" className="st-fx-tr" onClick={() => open(r)}
                    aria-label={t('effects.open', { title: `№ ${r.seq_no}. ${r.title ?? ''}. ${v} ${sub}` })}>
                    <span role="cell" className="st-fx-pn">{r.seq_no}</span>
                    <span role="cell" className="st-fx-pn st-fx-cy">{r.cycle}</span>
                    <span role="cell" className="st-fx-rt">{r.title}{r.part && <small>{r.part}</small>}</span>
                    <span role="cell" className="st-fx-kind">{t(`effects.kn_${r.kind}` as `effects.kn_${Kind}`)}{r.nature === 'расчетный' && <small>{t('effects.calc')}</small>}</span>
                    <span role="cell" className="st-fx-ev">{v}<small>{sub}</small></span>
                    <span role="cell">{r.status === 'other'
                      ? <span className="st-fx-chip">{r.status_text ?? t('effects.statusOther')}</span>
                      : <span className={`st-fx-chip st-fx-chip--${r.status}`}>{t(r.status === 'done' ? 'effects.statusDone' : 'effects.statusWork')}</span>}</span>
                    <ChevronRight size={16} className="st-fx-chev" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
            <div className="st-fx-more">
              <span>{t('effects.shown', { n: nf(list.rows.length), total: nf(list.total) })}</span>
              {list.rows.length < list.total && (
                <button type="button" className="st-link" onClick={() => setLimit(l => l + PAGE)}>{t('effects.more')}</button>
              )}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
