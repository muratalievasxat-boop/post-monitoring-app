// Общие графики основного реестра для Обзора и «Аналитики реестра».
// Цвета только из токенов (классы в styles/ui.css), статус всегда с подписью.
import { useMemo, type CSSProperties } from 'react';
import { useI18n } from '@/i18n';
import { pctOf, STATUS_MODES, type RegistryTotals, type RecLite, type DashboardSummary, type StatusMode } from '@/lib/registryTotals';
import type { RegistryDrillDown } from '@/App';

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
      <p className="st-ov-note">{unit === 1 ? t('charts.waffleUnit1') : t('charts.waffleUnitN', { n: unit })} {t('overview.overdueNote')}</p>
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

/** Насыщенность ячейки по доле: от 10% до 60% цвета поверх фона карточки (текст остается --ink). */
const mix = (pct: number) => `${Math.round(10 + Math.min(100, Math.max(0, pct)) * 0.5)}%`;

/** Переключатель среза: «Исполнено / В работе / Просрочено». */
export function StatusSwitch({ mode, onChange }: { mode: StatusMode; onChange: (m: StatusMode) => void }) {
  const { t } = useI18n();
  return (
    <div className="st-seg st-seg--view" role="group" aria-label={t('charts.modeLabel')}>
      {STATUS_MODES.map(m => (
        <button key={m} type="button" aria-pressed={mode === m} onClick={() => onChange(m)}>
          <span className={`st-ov-mk st-stack-seg--${m}`} aria-hidden="true" />{t(`charts.mode_${m}`)}
        </button>
      ))}
    </div>
  );
}

const TONE: Record<StatusMode, 'done' | 'work' | 'late'> = { done: 'done', work: 'work', late: 'late' };

/** 2.2 «Тепловая таблица» по циклам: доли исполненных, в работе и просроченных от всех рекомендаций цикла. */
export function CyclesHeat({ summary, overdue, inWork, mode, onDrillDown }: { summary: DashboardSummary; overdue: RecLite[]; inWork: RecLite[]; mode: StatusMode; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const rows = useMemo(() => {
    const count = (list: RecLite[]) => { const m = new Map<string, number>(); for (const r of list) if (r.cycle) m.set(r.cycle, (m.get(r.cycle) ?? 0) + 1); return m; };
    const od = count(overdue), wk = count(inWork);
    return (summary.byCycleStatus ?? []).filter(c => c.total > 0).map(c => ({ cycle: c.cycle, total: c.total, done: c.done, work: wk.get(c.cycle) ?? 0, late: od.get(c.cycle) ?? 0 }));
  }, [summary, overdue, inWork]);
  const drill = (m: StatusMode, cycle: string): RegistryDrillDown => (m === 'done' ? { cycle, status: 'Исполнено' } : m === 'work' ? { cycle, status: 'В работе' } : { cycle, overdue: true });
  return (
    <table className="st-cheat">
      <caption className="st-sr-only">{t('charts.cyclesCaption')}</caption>
      <thead>
        <tr>
          <th scope="col" className="st-sr-only">{t('charts.cycle')}</th>
          <th scope="col" className="num">{t('charts.total')}</th>
          {STATUS_MODES.map(m => <th key={m} scope="col" className={mode === m ? 'is-on' : undefined}>{t(`charts.mode_${m}`)}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={r.cycle}>
            <th scope="row">{t('charts.cycleN', { c: r.cycle })}</th>
            <td className="num">{fmt(r.total)}</td>
            {STATUS_MODES.map(m => {
              const n = r[m]; const p = pctOf(n, r.total);
              return (
                <td key={m}>
                  <button type="button" className={`st-cheat-cell st-cheat-cell--${TONE[m]}${mode === m ? ' is-on' : ''}`} style={{ '--mix': mix(m === 'late' ? p * 1.6 : p) } as CSSProperties}
                    title={t('charts.doneOf', { done: n, total: r.total })}
                    aria-label={t('charts.cell', { c: r.cycle, status: t(`charts.mode_${m}`), pct: p, n, total: r.total })}
                    onClick={() => onDrillDown(drill(m, r.cycle))}>{p}%</button>
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface OwnerRow { org: string; total: number; done: number; overdue: number; pct_done: number }

/** 3.2 «Таблица с мини-полосой»: доля исполнения и выбранный срез ведомства в одной строке. */
export function OrgsTable({ orgs, limit, mode, onDrillDown }: { orgs: OwnerRow[]; limit: number; mode: StatusMode; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  // «В работе» по ведомству API не отдает: показываем «не исполнено» = всего − исполнено.
  const val = (o: OwnerRow) => (mode === 'done' ? o.pct_done : mode === 'work' ? o.total - o.done : o.overdue);
  const list = orgs.filter(o => o.total > 0 && (mode !== 'late' || o.overdue > 0))
    .sort((a, b) => (mode === 'done' ? a.pct_done - b.pct_done || b.total - a.total : val(b) - val(a)));
  const top = list.slice(0, limit);
  const rest = list.slice(limit);
  const max = mode === 'done' ? 100 : (top.length ? Math.max(...top.map(val)) : 0);
  const colLabel = t(`charts.orgCol_${mode}`);
  return (
    <>
      <table className="st-otable">
        <caption className="st-sr-only">{t('charts.orgsCaption', { mode: colLabel })}</caption>
        <thead>
          <tr>
            <th scope="col">{t('charts.org')}</th>
            <th scope="col">{t('charts.done')}</th>
            <th scope="col">{colLabel}</th>
          </tr>
        </thead>
        <tbody>
          {top.map(o => {
            const v = val(o);
            return (
              <tr key={o.org}>
                <th scope="row">
                  <button type="button" className="st-otable-org" aria-label={t('charts.orgOpen', { org: o.org, mode: colLabel, v: mode === 'done' ? `${v}%` : v })}
                    onClick={() => onDrillDown(mode === 'late' ? { org: o.org, overdue: true } : mode === 'done' ? { org: o.org, status: 'Исполнено' } : { org: o.org })}>{o.org}</button>
                </th>
                <td className="st-otable-done"><b>{o.pct_done}%</b> <span className="st-muted">{t('charts.doneOf', { done: o.done, total: o.total })}</span></td>
                <td className="st-otable-od">
                  <b className={`st-otable-n st-otable-n--${mode}`}>{mode === 'done' ? `${v}%` : v}</b>
                  <span className="st-otable-bar" aria-hidden="true"><span className={`st-stack-seg--${mode}`} style={{ width: `${max ? (v / max) * 100 : 0}%` }} /></span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {rest.length > 0 && <p className="st-ov-note">{mode === 'late'
        ? t('overview.orgsRest', { n: rest.length, overdue: rest.reduce((a, o) => a + o.overdue, 0) })
        : t('charts.orgsRestN', { n: rest.length })}{mode === 'work' ? ` ${t('charts.workNote')}` : ''}</p>}
      {rest.length === 0 && mode === 'work' && <p className="st-ov-note">{t('charts.workNote')}</p>}
    </>
  );
}

/** Сферы: доля исполнения или число в работе / просроченных по выбранному срезу. */
export function SpheresBars({ summary, overdue, inWork, mode, onDrillDown }: { summary: DashboardSummary; overdue: RecLite[]; inWork: RecLite[]; mode: StatusMode; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const rows = useMemo(() => {
    const count = (list: RecLite[]) => { const m = new Map<string, number>(); for (const r of list) { const k = r.sphere_normalized || ''; m.set(k, (m.get(k) ?? 0) + 1); } return m; };
    const od = count(overdue), wk = count(inWork);
    return (summary.bySphereStatus ?? []).map(s => ({ ...s, work: wk.get(s.sphere) ?? 0, late: od.get(s.sphere) ?? 0 }));
  }, [summary, overdue, inWork]);
  const val = (r: typeof rows[number]) => (mode === 'done' ? r.pct : mode === 'work' ? r.work : r.late);
  const sorted = [...rows].sort((a, b) => (mode === 'done' ? a.pct - b.pct : val(b) - val(a)));
  const max = mode === 'done' ? 100 : Math.max(1, ...sorted.map(val));
  return (
    <ul className="st-ra-bars">
      {sorted.map(r => {
        const v = val(r);
        const shown = mode === 'done' ? `${v}%` : String(v);
        return (
          <li key={r.sphere}>
            <button type="button" className="st-ra-bar" aria-label={t('charts.sphereOpen', { sphere: r.sphere, mode: t(`charts.orgCol_${mode}`), v: shown, done: r.done, total: r.total })}
              onClick={() => onDrillDown(mode === 'late' ? { sphere: r.sphere, overdue: true } : mode === 'done' ? { sphere: r.sphere, status: 'Исполнено' } : { sphere: r.sphere, status: 'В работе' })}>
              <span className="st-ra-bar-label">{r.sphere}</span>
              <span className="st-bar-track" aria-hidden="true"><span className={`st-bar-fill st-stack-seg--${mode}`} style={{ width: `${(v / max) * 100}%` }} /></span>
              <span className="st-ra-bar-v"><b className={mode === 'late' ? 'st-late' : undefined}>{shown}</b> <span className="st-muted">{t('charts.doneOf', { done: r.done, total: r.total })}</span></span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** 3.3 «Плитки по площади»: доля ведомства в общей просрочке. Две строки, площадь ~ числу просроченных. */
export function OrgsTiles({ orgs, onDrillDown }: { orgs: OwnerRow[]; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const list = orgs.filter(o => o.overdue > 0).sort((a, b) => b.overdue - a.overdue);
  const total = list.reduce((a, o) => a + o.overdue, 0);
  if (!total) return null;
  const row1 = list.slice(0, 3);
  const row2 = list.slice(3, 6);
  const rest = list.slice(6);
  const restSum = rest.reduce((a, o) => a + o.overdue, 0);
  const sum1 = row1.reduce((a, o) => a + o.overdue, 0);
  const sum2 = total - sum1;
  const tile = (o: OwnerRow, i: number) => (
    <button key={o.org} type="button" className={`st-tiles-t st-tiles-t--${i < 3 ? 'hi' : 'mid'}`} style={{ flexGrow: o.overdue }}
      title={`${o.org}: ${t('charts.tileOf', { n: o.overdue, pct: pctOf(o.overdue, total) })}`}
      aria-label={`${o.org}: ${t('charts.tileOf', { n: o.overdue, pct: pctOf(o.overdue, total) })}. ${t('charts.openRegistry')}`}
      onClick={() => onDrillDown({ org: o.org, overdue: true })}>
      <span className="st-tiles-name">{o.org}</span><b className="st-tiles-n">{o.overdue}</b>
    </button>
  );
  return (
    <>
      <div className="st-tiles-map">
        <div className="st-tiles-row" style={{ flexGrow: sum1 }}>{row1.map((o, i) => tile(o, i))}</div>
        {sum2 > 0 && (
          <div className="st-tiles-row" style={{ flexGrow: sum2 }}>
            {row2.map((o, i) => tile(o, i + 3))}
            {restSum > 0 && (
              <div className="st-tiles-t st-tiles-t--low" style={{ flexGrow: restSum }} title={t('charts.tilesRest', { n: rest.length, overdue: restSum })}>
                <span className="st-tiles-name">{t('charts.tilesRest', { n: rest.length, overdue: restSum })}</span><b className="st-tiles-n">{restSum}</b>
              </div>
            )}
          </div>
        )}
      </div>
      <p className="st-ov-note">{t('charts.tilesNote', { total, top: row1.reduce((a, o) => a + o.overdue, 0), pct: pctOf(sum1, total) })}</p>
    </>
  );
}
