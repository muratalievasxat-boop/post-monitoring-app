// Итоги основного реестра для Обзора.
// Цвета только из токенов (классы в styles/ui.css), статус всегда с подписью.
import { useI18n } from '@/i18n';
import { pctOf, type RegistryTotals } from '@/lib/registryTotals';
import { InfoHint } from '@/components/ui';

const fmt = (n: number) => n.toLocaleString('ru-RU');

/** Распределение целых квадратов по частям методом наибольших остатков. */
function allocate(parts: number[], cells: number): number[] {
  const sum = parts.reduce((a, b) => a + b, 0);
  if (!sum) return parts.map(() => 0);
  const raw = parts.map(p => (p / sum) * cells);
  const base = raw.map(Math.floor);
  let rest = cells - base.reduce((a, b) => a + b, 0);
  raw.map((r, i) => [r - base[i], i] as const).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (rest > 0) { base[i]++; rest--; } });
  return base;
}

/** 1.2 «Сетка из квадратов»: один квадрат = одна рекомендация (или N, если записей больше 400). */
export function TotalsWaffle({ totals }: { totals: RegistryTotals }) {
  const { t } = useI18n();
  const unit = totals.all > 400 ? Math.ceil(totals.all / 300) : 1;
  const parts = [
    { tone: 'done', label: t('overview.legendDone'), n: totals.done },
    { tone: 'work', label: t('overview.legendWork'), n: totals.workOk },
    { tone: 'late', label: t('overview.legendOverdue'), n: totals.overdue },
    { tone: 'removed', label: t('overview.legendRemoved'), n: totals.removed },
    { tone: 'nosup', label: t('overview.legendNoSup'), n: totals.notSupported },
  ];
  const cells = Math.round(totals.all / unit);
  const counts = unit === 1 ? parts.map(p => p.n) : allocate(parts.map(p => p.n), cells);
  const label = t('overview.barLabel', { done: totals.done, work: totals.workOk, overdue: totals.overdue, removed: totals.removed, nosup: totals.notSupported });
  return (
    <div className="st-waffle-wrap">
      <div className="st-waffle" role="img" aria-label={label}>
        {parts.flatMap((p, i) => Array.from({ length: counts[i] }, (_, k) => (
          <span key={`${p.tone}-${k}`} className={`st-waffle-sq st-stack-seg--${p.tone}`} title={`${p.label}: ${fmt(p.n)}`} />
        )))}
      </div>
      <ul className="st-ov-legend">
        {parts.map(p => <li key={p.tone}><span className={`st-ov-mk st-stack-seg--${p.tone}`} aria-hidden="true" />{p.label} <b>{fmt(p.n)}</b></li>)}
      </ul>
      <p className="st-ov-note st-ov-note--hint">{unit === 1 ? t('charts.waffleUnit1') : t('charts.waffleUnitN', { n: unit })}<InfoHint text={t('overview.overdueNote')} /></p>
    </div>
  );
}

/** Четыре главных числа реестра. */
export function TotalsKpis({ totals, onOverdue }: { totals: RegistryTotals; onOverdue?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="st-ov-kpis4">
      <div className="st-kpi"><div className="st-label">{t('overview.kpiTotal')}</div><div className="st-kpi-value">{fmt(totals.all)}</div></div>
      <div className="st-kpi"><div className="st-label">{t('overview.kpiDone')}</div><div className="st-kpi-value">{fmt(totals.done)}</div><div className="st-ov-kpi-sub">{t('overview.ofAll', { pct: pctOf(totals.done, totals.all) })}</div></div>
      <div className="st-kpi"><div className="st-label">{t('overview.kpiInWork')}</div><div className="st-kpi-value">{fmt(totals.inWork)}</div>
        <div className="st-ov-kpi-sub">{totals.overdue > 0 && onOverdue
          ? <button type="button" className="st-link st-late-link" onClick={onOverdue}>{t('overview.overdueOf', { n: fmt(totals.overdue) })}</button>
          : <span className={totals.overdue > 0 ? 'st-late' : undefined}>{t('overview.overdueOf', { n: fmt(totals.overdue) })}</span>}</div>
      </div>
      <div className="st-kpi"><div className="st-label"><span className="st-ov-wide">{t('overview.kpiClosed')}</span><span className="st-ov-narrow">{t('overview.kpiClosedShort')}</span></div><div className="st-kpi-value">{fmt(totals.closed)}</div>
        <div className="st-ov-kpi-sub st-ov-kpi-split">
          <span><span className="st-ov-mk st-stack-seg--removed" aria-hidden="true" />{t('overview.kpiRemoved', { n: fmt(totals.removed) })}</span>
          <span><span className="st-ov-mk st-stack-seg--nosup" aria-hidden="true" />{t('overview.kpiNoSup', { n: fmt(totals.notSupported) })}</span>
        </div></div>
    </div>
  );
}
