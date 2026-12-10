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

/** Плавная шкала красный → янтарный → зеленый, как в тепловой карте дашборда. */
export function pctColor(pct: number | null | undefined): string {
  if (pct == null) return '#cbd5e1';
  const lerp = (a: string, b: string, t: number) => {
    const p = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
    const [ar, ag, ab] = p(a); const [br, bg, bb] = p(b);
    return `rgb(${Math.round(ar + (br - ar) * t)},${Math.round(ag + (bg - ag) * t)},${Math.round(ab + (bb - ab) * t)})`;
  };
  const x = Math.max(0, Math.min(100, pct));
  return x < 50 ? lerp('#dc2626', '#d97706', x / 50) : lerp('#d97706', '#16a34a', (x - 50) / 50);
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
