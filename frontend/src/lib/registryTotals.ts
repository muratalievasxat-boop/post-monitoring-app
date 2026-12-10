// Итоги реестра «Центр» для Обзора.
// «Не поддерживается» бэкенд относит к активным; на экране это отдельный статус, не «В работе».
import { useQuery } from '@tanstack/react-query';
import { apiRequest } from '@/lib/queryClient';

export interface DashboardSummary {
  totals: { all: number; active: number; done: number; excluded: number; overdue: number };
  byCycle?: { cycle: string; count: number }[];
  byCycleStatus?: { cycle: string; done: number; active: number; excluded: number; total: number }[];
  bySphereStatus?: { sphere: string; done: number; total: number; pct: number }[];
  byCompletionForm?: { completion_form: string; total: number; done: number }[];
  byCycleTypeCompletion?: { cycle: string; analiz_total: number; analiz_done: number; monitoring_total: number; monitoring_done: number }[];
}

export interface RegistryTotals {
  all: number; done: number; inWork: number; overdue: number; workOk: number;
  /** «Для снятия с контроля» (status_group excluded). */ removed: number;
  /** «Не поддерживается». */ notSupported: number;
  /** removed + notSupported. */ closed: number;
  cyclesLabel: string;
}

export const NOT_SUPPORTED = 'Не поддерживается';

export function useDashboardSummary() {
  return useQuery<DashboardSummary>({
    queryKey: ['/api/dashboard/summary'],
    queryFn: () => apiRequest('GET', '/api/dashboard/summary').then(r => r.json()),
  });
}

export function useRegistryTotals() {
  const summaryQ = useDashboardSummary();
  const nsQ = useQuery<{ total: number }>({
    queryKey: ['/api/recommendations', 'count-not-supported'],
    queryFn: () => apiRequest('GET', `/api/recommendations?status=${encodeURIComponent(NOT_SUPPORTED)}&limit=1`).then(r => r.json()),
  });
  const s = summaryQ.data?.totals;
  let totals: RegistryTotals | null = null;
  if (s) {
    const ns = nsQ.data?.total ?? 0;
    const inWork = Math.max(0, s.active - ns);
    const overdue = Math.min(s.overdue, inWork);
    const cycles = (summaryQ.data?.byCycle ?? []).map(c => c.cycle).filter(Boolean);
    totals = {
      all: s.all, done: s.done, inWork, overdue, workOk: inWork - overdue, removed: s.excluded, notSupported: ns, closed: s.excluded + ns,
      cyclesLabel: cycles.length > 1 ? `${cycles[0]}–${cycles[cycles.length - 1]}` : (cycles[0] ?? ''),
    };
  }
  return { summaryQ, totals };
}

/** Весь список рекомендаций по фильтру: бэкенд отдает не больше 500 за запрос. */
export interface RecLite { id: string | number; cycle?: string; sphere_normalized?: string; responsible_org?: string; due_sort_key?: string | null; due_parse_failed?: boolean | null }
export async function fetchAllRecs(query: string): Promise<RecLite[]> {
  const out: RecLite[] = [];
  for (let page = 1; page <= 20; page++) {
    const r = await apiRequest('GET', `/api/recommendations?${query}&limit=500&page=${page}`).then(x => x.json());
    out.push(...(r.items ?? []));
    if (out.length >= (r.total ?? 0) || !(r.items ?? []).length) break;
  }
  return out;
}

export function useOverdueRecs() {
  return useQuery<RecLite[]>({
    queryKey: ['/api/recommendations', 'all', 'overdue'],
    queryFn: () => fetchAllRecs('overdue=1'),
  });
}

export const pctOf = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

export function useInWorkRecs() {
  return useQuery<RecLite[]>({
    queryKey: ['/api/recommendations', 'all', 'in-work'],
    queryFn: () => fetchAllRecs(`status=${encodeURIComponent('В работе')}`),
  });
}

/** Срез Обзора: по какому статусу смотреть циклы, ведомства и сферы. */
export type StatusMode = 'done' | 'work' | 'late';
export const STATUS_MODES: StatusMode[] = ['done', 'work', 'late'];

export function useNotSupportedRecs() {
  return useQuery<RecLite[]>({
    queryKey: ['/api/recommendations', 'all', 'not-supported'],
    queryFn: () => fetchAllRecs(`status=${encodeURIComponent(NOT_SUPPORTED)}`),
  });
}
