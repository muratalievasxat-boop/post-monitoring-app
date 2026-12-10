// Раздел «Дебюрократизация МИО»: типы сводки и общие помощники.

export interface MioRegionRow {
  region: string;
  total: number;
  done: number;
  in_work: number;
  overdue: number;
  overdue_in_work?: number;
  no_status: number;
  partial?: number;
  excluded?: number;
  updated_at: string | null;
}

export interface MioSphereRow { region: string; sphere: string; total: number; done: number }

export interface MioSummary {
  regions: string[];
  byRegion: MioRegionRow[];
  bySphere: MioSphereRow[];
}

export interface RegionSummary {
  region: string;
  total: number;
  done: number;
  inWork: number;
  overdue: number;
  overdueInWork: number; // просроченные из «В работе»; остальные просроченные без статуса
  noStatus: number;
  excluded: number;
  pct: number; // доля исполненных, %
}

export function toRegionSummaries(s: MioSummary | undefined): RegionSummary[] {
  if (!s) return [];
  const by = new Map(s.byRegion.filter(r => r.region).map(r => [r.region, r]));
  return s.regions.map(region => {
    const r = by.get(region);
    const total = r?.total ?? 0;
    const done = r?.done ?? 0;
    return {
      region, total, done,
      inWork: r?.in_work ?? 0,
      overdue: r?.overdue ?? 0,
      overdueInWork: r?.overdue_in_work ?? 0,
      noStatus: r?.no_status ?? 0,
      excluded: r?.excluded ?? 0,
      pct: total ? Math.round(done / total * 100) : 0,
    };
  });
}

/** Корзина доли исполнения: 0–24, 25–49, 50–74, 75–100 (как в легенде карты). */
export type PctBucket = 0 | 25 | 50 | 75;
export function pctBucket(pct: number): PctBucket {
  return pct < 25 ? 0 : pct < 50 ? 25 : pct < 75 ? 50 : 75;
}

/** Цвет доли исполнения из токенов --map-*: слабые регионы самые контрастные. */
export function pctColor(pct: number | null | undefined): string {
  if (pct == null) return 'var(--track)';
  return `var(--map-${pctBucket(pct)})`;
}

/**
 * Разбивка региона (или суммы регионов) на непересекающиеся части для полосы статусов.
 * Просроченные вынесены из «В работе» и «Без статуса», поэтому сумма частей равна total.
 */
export interface StatusParts { done: number; inWork: number; overdue: number; excluded: number; rest: number }
export function statusParts(r: Pick<RegionSummary, 'total' | 'done' | 'inWork' | 'overdue' | 'overdueInWork' | 'excluded'>): StatusParts {
  const restAll = Math.max(0, r.total - r.done - r.inWork - r.excluded);
  const odWork = Math.min(r.overdueInWork, r.inWork);
  const odRest = Math.min(Math.max(0, r.overdue - odWork), restAll);
  return { done: r.done, inWork: r.inWork - odWork, overdue: odWork + odRest, excluded: r.excluded, rest: restAll - odRest };
}
