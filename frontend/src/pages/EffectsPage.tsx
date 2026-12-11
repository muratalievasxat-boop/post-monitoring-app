// Страница «Эффекты» (11.12): итоги покрытия, эффект по видам (плитки ведут в Реестр с фильтром),
// кейсы «проблема → предлагаем → результат» (раздел «Кейсы» вошел сюда), разрезы по разделам и циклам.
// Список эффектов не дублируем: он в Реестре (колонка и фильтр «Эффект»).
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { useI18n } from '@/i18n';
import { ru } from '@/i18n/ru';
import { PageHeader, Card, CardHead, InfoHint, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import { cyclesLabel, plural, useMoney, useEffectsOverview, type EffectsOverview } from '@/components/overview/EffectsBlocks';
import CaseStoriesPage from '@/pages/CaseStoriesPage';
import type { AuthUser } from './LoginPage';
import type { RegistryDrillDown } from '@/App';

interface Coverage {
  available: boolean;
  totals?: { total: number; with_effect: number; with_sum: number; scale_only: number };
  by_cycle?: { cycle: string; total: number; with_effect: number }[];
  by_part?: { part: string; total: number; with_effect: number }[];
  regions?: { totals: { total: number; with_effect: number; with_sum: number; scale_only: number } };
}
// Вид эффекта на странице → фильтр «Эффект» в Реестре.
type FxKey = 'budget_year' | 'budget_once' | 'staff' | 'visits' | 'term' | 'docs' | 'reports' | 'time';
const FX_KEYS: FxKey[] = ['budget_year', 'budget_once', 'staff', 'visits', 'term', 'docs', 'reports', 'time'];
const FX_FILTER: Record<FxKey, string> = { budget_year: 'budget', budget_once: 'budget', staff: 'staff', visits: 'visits', term: 'term', docs: 'docs', reports: 'reports', time: 'time' };
const ST_DONE = 'Исполнено', ST_WORK = 'В работе';

const nf = (n: number, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d });
const pct = (a: number, b: number) => (b ? (a / b) * 100 : 0);

/** Плитка вида эффекта: всего, шкала реализованного, две ссылки в Реестр (исполнено / в работе). */
function KindTile({ k, data, onDrillDown }: { k: FxKey; data: EffectsOverview; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const money = useMoney();
  const kinds = data.kinds ?? {};
  const parts = k === 'time' ? [kinds.citizen_time, kinds.staff_time].filter(Boolean) : [kinds[k]].filter(Boolean);
  if (!parts.length) return null;
  const nDone = parts.reduce((a, p) => a + (p!.done.n ?? 0), 0), nWork = parts.reduce((a, p) => a + (p!.work.n ?? 0), 0);
  const vDone = parts.reduce((a, p) => a + (p!.done.value ?? 0), 0), vWork = parts.reduce((a, p) => a + (p!.work.value ?? 0), 0);
  if (nDone + nWork === 0) return null;
  // Значение плитки: деньги, штат, визиты, документы, отчеты суммой; сроки и время числом рекомендаций.
  const byCount = k === 'term' || k === 'time';
  const val = (v: number, n: number): [string, string] => {
    if (byCount) return [nf(n), plural(n, ru.effects.recsForms)];
    if (k === 'budget_year' || k === 'budget_once') return money(v);
    if (k === 'visits') return v >= 10000 ? [nf(Math.round(v / 1000)), t('effects.uThsPlain')] : [nf(v), ''];
    return [nf(v), ''];
  };
  const [tv, tu] = val(vDone + vWork, nDone + nWork);
  const done = byCount ? nDone : vDone, total = byCount ? nDone + nWork : vDone + vWork;
  const share = total ? (done / total) * 100 : 0;
  const plain = ([v, u]: [string, string]) => (u ? `${v} ${u}` : v);
  const go = (status?: string) => onDrillDown({ effect: FX_FILTER[k], ...(status ? { status } : {}) });
  return (
    <div className="fx2-tile">
      <button type="button" className="fx2-tile-main" onClick={() => go()}
        aria-label={t('effects.tileGo', { kind: `${t(`effects.t_${k}`)}, ${t(`effects.ts_${k}`)}`, total: plain([tv, tu]), n: nDone + nWork })}>
        <span className="fx2-tile-k"><b>{t(`effects.t_${k}`)}</b><span>{t(`effects.ts_${k}`)}</span></span>
        <span className="fx2-tile-v">{tv}{tu && <small>{tu}</small>}</span>
        <span className="fx2-bar" aria-hidden="true"><i style={{ width: `${share > 0 ? Math.max(2, share) : 0}%` }} /></span>
      </button>
      <div className="fx2-tile-st">
        <button type="button" disabled={!nDone} onClick={() => go(ST_DONE)}>
          <i className="fx2-dot fx2-dot--done" aria-hidden="true" />{t('effects.tDone')} <b>{!nDone ? '—' : byCount ? nf(nDone) : plain(val(vDone, nDone))}</b>
        </button>
        <button type="button" disabled={!nWork} onClick={() => go(ST_WORK)}>
          <i className="fx2-dot fx2-dot--work" aria-hidden="true" />{t('effects.tWork')} <b>{!nWork ? '—' : byCount ? nf(nWork) : plain(val(vWork, nWork))}</b>
        </button>
      </div>
    </div>
  );
}

export default function EffectsPage({ user, onDrillDown }: { user: AuthUser; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const covQ = useQuery<Coverage>({
    queryKey: ['/api/dashboard/effects/coverage'],
    queryFn: () => apiRequest('GET', '/api/dashboard/effects/coverage').then(r => r.json()),
  });
  const fxQ = useEffectsOverview();

  // Старый адрес #stories и #effects/cases ведут к блоку кейсов.
  const focusCases = /^#\/?(stories|effects\/cases)/.test(window.location.hash);
  useEffect(() => {
    if (!focusCases || covQ.isLoading) return;
    const id = window.setTimeout(() => document.getElementById('fx-cases')?.scrollIntoView({ block: 'start' }), 300);
    return () => window.clearTimeout(id);
  }, [focusCases, covQ.isLoading]);

  const cov = covQ.data;
  const header = (
    <PageHeader title={t('effects.pageTitle')}
      subtitle={cov?.by_cycle?.length ? t('effects.pageSub', { cycles: cyclesLabel(cov.by_cycle.map(c => c.cycle)) }) : undefined} />
  );
  if (covQ.isLoading) return <div className="st-page">{header}<LoadingBlock /></div>;
  if (covQ.error) return <div className="st-page">{header}<ErrorBlock onRetry={() => covQ.refetch()} /></div>;
  if (!cov?.available || !cov.totals) return (
    <div className="st-page st-fx-page">{header}<EmptyBlock>{t('effects.empty')}</EmptyBlock>
      <CaseStoriesPage user={user} onDrillDown={onDrillDown} embedded />
    </div>
  );

  const tt = cov.totals;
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
  const kp = (v: number, label: React.ReactNode, effect: string, green?: boolean) => (
    <button type="button" className="fx2-kp" onClick={() => onDrillDown(effect ? { effect } : {})}>
      <span className={`st-fx-kp-v${green ? ' st-fx-kp-v--g' : ''}`}>{nf(v)}</span><span>{label}</span>
    </button>
  );
  const fx = fxQ.data;

  return (
    <div className="st-page st-fx-page">
      {header}
      <Card>
        <div className="st-fx-kp">
          {kp(tt.total, t('effects.kpiTotal'), '')}
          {kp(tt.with_effect, <>{t('effects.kpiWith')} <InfoHint text={t('effects.kpiWithHint')} /></>, 'any', true)}
          {kp(tt.with_sum, <>{t('effects.kpiSum')} <InfoHint text={t('effects.kpiSumHint')} /></>, 'any')}
          {kp(tt.scale_only, t('effects.kpiScale'), 'scale')}
        </div>
        {cov.regions && cov.regions.totals.total > 0 && (
          <div className="st-fx-kp-reg">
            <b>{t('effects.kpiRegions')}</b>
            <span>{t('effects.kpiRegionsVal', { n: nf(cov.regions.totals.total), w: nf(cov.regions.totals.with_effect), s: nf(cov.regions.totals.with_sum) })}</span>
          </div>
        )}
      </Card>

      {fx?.available && (
        <Card>
          <CardHead title={t('effects.kindsTitle')} subtitle={t('effects.kindsSub')}
            action={<button type="button" className="st-link fx2-all" onClick={() => onDrillDown({ effect: 'any' })}>{t('effects.toRegistryAll', { n: nf(tt.with_effect) })} <ArrowRight size={14} aria-hidden="true" /></button>} />
          <div className="fx2-grid">
            {FX_KEYS.map(k => <KindTile key={k} k={k} data={fx} onDrillDown={onDrillDown} />)}
          </div>
          <p className="fx2-legend"><span><i className="fx2-dot fx2-dot--done" aria-hidden="true" />{t('effects.tDoneLong')}</span><span><i className="fx2-dot fx2-dot--work" aria-hidden="true" />{t('effects.tWorkLong')}</span></p>
        </Card>
      )}

      <CaseStoriesPage user={user} onDrillDown={onDrillDown} embedded />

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
    </div>
  );
}
