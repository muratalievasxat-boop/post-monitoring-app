import { useMemo, useCallback, useState, Component, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import {
  Chart as ChartJS, ArcElement, BarElement, LineElement, PointElement,
  CategoryScale, LinearScale, Tooltip, Legend,
} from "chart.js";
import ChartDataLabels from "chartjs-plugin-datalabels";
import { Bar, Line } from "react-chartjs-2";
import { Trophy, BarChart2, AlertTriangle, MapPinned, ArrowRight } from "lucide-react";
import type { RegistryDrillDown, RegionsIntent } from "@/App";
import ActiveFilters from "@/components/shared/ActiveFilters";
import { toRegionSummaries, pctColor, type MioSummary } from "@/lib/debureau";
import { groupCompletionForms } from "@/lib/completionForm";
import EmptyState from "@/components/shared/EmptyState";
import ErrorState from "@/components/shared/ErrorState";
import ActionQueueCard from "@/components/dashboard/ActionQueueCard";
import TrendCard from "@/components/charts/TrendCard";
import SphereCycleCard from "@/components/dashboard/SphereCycleCard";
import RankedOwnersCard from "@/components/dashboard/RankedOwnersCard";
import { DashboardFilterProvider, useDashboardFilters } from "@/lib/dashboardFilters";
import { useChartTheme, withAlpha } from "@/lib/chartTheme";
import CycleFunnel from "@/components/charts/CycleFunnel";
import SavedViewsBar from "@/components/dashboard/SavedViewsBar";

ChartJS.register(ArcElement, BarElement, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, ChartDataLabels);

/*
 * Dashboard layout by role
 * ────────────────────────────────────────────────────────────────
 *  viewer           KPI · progress bar · trend card · cycle charts
 *  analyst / admin  + action queue · sphere leaders · ranked owners
 *                   · completion form · sphere × cycle heatmap
 * ────────────────────────────────────────────────────────────────
 */

class ChartErrorBoundary extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null };
  static getDerivedStateFromError(e: Error) { return { error: e.message }; }
  render() {
    if (this.state.error) return (
      <div style={{ padding: "16px", color: "#cc2424", fontSize: 12, background: "hsl(var(--status-overdue-soft))", borderRadius: 8, border: "1px solid #fca5a5" }}>
        Ошибка графика: {this.state.error}
      </div>
    );
    return this.props.children;
  }
}

interface DashboardSummary {
  totals: { all: number; active: number; done: number; rejected: number; excluded: number; unknown: number; overdue: number };
  byCycle: { cycle: string; count: number }[];
  byCycleStatus: { cycle: string; done: number; active: number; rejected: number; excluded: number; total: number }[];
  byCycleTypeCompletion: { cycle: string; analiz_total: number; analiz_done: number; monitoring_total: number; monitoring_done: number }[];
  byOrgStatus: { responsible_org: string; done: number; total: number; pct: number }[];
  byOverdueOrg: { responsible_org: string; overdue_count: number }[];
  bySphereStatus: { sphere: string; done: number; total: number; pct: number }[];
  byAttention: { responsible_org: string; total: number; done: number; pct: number }[];
  byCompletionForm: { completion_form: string; total: number; done: number; pct: number }[];
}

const STATUS_KEY_MAP: Record<string, keyof DashboardSummary["byCycleStatus"][0]> = {
  "Исполнено": "done", "В работе": "active", "Для снятия с контроля": "excluded",
};
// Static hex used only for non-chart UI (chip backgrounds, KPI rings)
const STATUS_COLOR_MAP: Record<string, string> = {
  "Исполнено": "#1f8455", "В работе": "#ce7509", "Для снятия с контроля": "#738196",
};

const CYCLE_STATUS_LABELS = ["Исполнено", "В работе", "Для снятия с контроля"] as const;

type DashboardRole = 'admin' | 'analyst' | 'viewer';

// Две плитки показателей: основной реестр («Центр») и раздел МИО («Регионы»).
// Проценты считаются внутри своей плитки и не складываются.
interface TileMetric { label: string; value: number | null; tone: "green" | "amber" | "red" | "blue"; onClick?: () => void; hint?: string }

function SummaryTile({ title, subtitle, total, metrics, onOpen, openLabel, loading }: {
  title: string; subtitle: string; total: number | null; metrics: TileMetric[];
  onOpen?: () => void; openLabel: string; loading?: boolean;
}) {
  const pct = (v: number | null) => (v != null && total ? Math.round((v / total) * 100) : null);
  return (
    <section className="card sum-tile">
      <div className="sum-tile-head">
        <div>
          <div className="sum-tile-title">{title}</div>
          <div className="sum-tile-sub">{subtitle}</div>
        </div>
        {onOpen && <button type="button" className="open-list-btn" onClick={onOpen}>{openLabel} <ArrowRight size={14} /></button>}
      </div>
      <div className="sum-tile-grid">
        <div className="sum-metric sum-metric--total">
          <span className="sum-metric-label">Всего</span>
          <span className="sum-metric-value">{loading || total == null ? "…" : total.toLocaleString("ru")}</span>
        </div>
        {metrics.map(m => {
          const body = (
            <>
              <span className="sum-metric-label">{m.label}</span>
              <span className="sum-metric-value">{loading || m.value == null ? "…" : m.value.toLocaleString("ru")}</span>
              <span className="sum-metric-pct">{loading || pct(m.value) == null ? " " : `${pct(m.value)}%`}</span>
            </>
          );
          return m.onClick
            ? <button key={m.label} type="button" className={`sum-metric sum-metric--${m.tone}`} onClick={m.onClick} title={m.hint}>{body}</button>
            : <div key={m.label} className={`sum-metric sum-metric--${m.tone}`} title={m.hint}>{body}</div>;
        })}
      </div>
    </section>
  );
}

function SummaryTiles({ stats, onDrillDown, onOpenRegions }: {
  stats: DashboardSummary;
  onDrillDown?: (f: RegistryDrillDown) => void;
  onOpenRegions?: (i: RegionsIntent) => void;
}) {
  // Сводка МИО запрашивается только там, где раздел доступен (роль monitor ее не получает).
  const { data: mio, isLoading } = useQuery<MioSummary>({
    queryKey: ["/api/mio/summary"],
    queryFn: () => apiRequest("GET", "/api/mio/summary").then((r) => r.json()),
    enabled: !!onOpenRegions,
  });
  const regions = toRegionSummaries(mio);
  const sum = (k: "total" | "done" | "inWork" | "overdue") => regions.reduce((a, r) => a + r[k], 0);
  const t = stats.totals;
  const centerActive = t.active + (t.rejected ?? 0);
  const regionsTotal = mio ? sum("total") : null;
  const dd = onDrillDown;
  return (
    <>
      <div className={`sum-tiles${onOpenRegions ? "" : " sum-tiles--single"}`}>
        <SummaryTile
          title="Центр"
          subtitle="основной реестр рекомендаций"
          total={t.all}
          openLabel="Открыть реестр"
          onOpen={dd ? () => dd({}) : undefined}
          metrics={[
            { label: "Исполнено", value: t.done, tone: "green", onClick: dd ? () => dd({ status: "Исполнено" }) : undefined },
            { label: "В работе", value: centerActive, tone: "amber", onClick: dd ? () => dd({ status: "В работе" }) : undefined },
            { label: "Просрочено", value: t.overdue ?? 0, tone: "red", onClick: dd ? () => dd({ overdue: true }) : undefined, hint: "В работе, срок истек" },
          ]}
        />
        {onOpenRegions && (
          <SummaryTile
            title="Регионы"
            subtitle="дебюрократизация МИО, 20 регионов"
            total={regionsTotal}
            loading={isLoading}
            openLabel="Открыть раздел"
            onOpen={() => onOpenRegions({ sort: "low" })}
            metrics={[
              { label: "Исполнено", value: mio ? sum("done") : null, tone: "green", onClick: () => onOpenRegions({ sort: "low", status: "Исполнено" }) },
              { label: "В работе", value: mio ? sum("inWork") : null, tone: "amber", onClick: () => onOpenRegions({ sort: "low" }), hint: "В работе, исполнено частично, не исполнено" },
              { label: "Просрочено", value: mio ? sum("overdue") : null, tone: "red", onClick: () => onOpenRegions({ sort: "overdue", overdue: true }), hint: "Не закрыто, срок истек" },
            ]}
          />
        )}
      </div>
      {onOpenRegions && regionsTotal != null && (
        <div className="sum-both">Всего по обоим: <b>{(t.all + regionsTotal).toLocaleString("ru")}</b></div>
      )}
    </>
  );
}

function HBarChart({ labels, values, color, isCount, onClickLabel }: {
  labels: string[]; values: number[]; color: string; isCount?: boolean; onClickLabel?: (label: string) => void;
}) {
  const ct = useChartTheme();
  const h = Math.max(100, labels.length * 34 + 52);
  return (
    <div style={{ height: h, position: "relative" }}>
      <Bar
        data={{ labels, datasets: [{ data: values, backgroundColor: withAlpha(color, 0.73), hoverBackgroundColor: color, borderRadius: 3, barPercentage: 0.72 }] }}
        options={{
          indexAxis: "y" as const,
          responsive: true,
          maintainAspectRatio: false,
          layout: { padding: { right: 44, left: 8 } },
          onClick: (_: any, elements: any[]) => {
            if (!elements.length || !onClickLabel) return;
            onClickLabel(labels[elements[0].index]);
          },
          onHover: (event: any, elements: any[]) => {
            const canvas = event.native?.target as HTMLCanvasElement;
            if (canvas) canvas.style.cursor = elements.length && onClickLabel ? "pointer" : "default";
          },
          scales: {
            x: {
              min: 0,
              ...(!isCount ? { max: 100 } : {}),
              border: { display: false },
              grid: { color: ct.grid },
              ticks: { color: ct.muted, font: { size: 10 }, callback: (v: any) => isCount ? v : v + "%" },
            },
            y: {
              border: { display: false },
              grid: { display: false },
              ticks: {
                color: ct.muted, font: { size: 10 },
                callback: (_: any, i: number) => { const l = labels[i] || ""; return l.length > 18 ? l.slice(0, 16) + "…" : l; },
              },
            },
          },
          plugins: {
            legend: { display: false },
            datalabels: {
              display: false,
              anchor: "end" as const, align: "end" as const, offset: 2,
              color, font: { size: 10, weight: "bold" as const },
              formatter: (v: number) => isCount ? v : v + "%",
            },
            tooltip: { callbacks: { label: (ctx: any) => isCount ? ` ${ctx.parsed?.x ?? 0}` : ` ${ctx.parsed?.x ?? 0}%` } },
          },
        }}
      />
    </div>
  );
}

function PartialFilterBadge() {
  return (
    <span style={{
      fontSize: 10, fontWeight: 500, padding: "2px 6px",
      background: "hsl(var(--muted))", color: "hsl(var(--muted-foreground))",
      borderRadius: 4, border: "1px solid hsl(var(--border))",
      whiteSpace: "nowrap",
    }}>
      фильтр не применён
    </span>
  );
}

function FilterChipBar() {
  const { status, cycle, sphere, setStatus, setCycle, setSphere, reset } = useDashboardFilters();
  const items = [
    status ? { key: "status", label: status,          onRemove: () => setStatus(null) } : null,
    cycle  ? { key: "cycle",  label: `Цикл ${cycle}`, onRemove: () => setCycle(null) } : null,
    sphere ? { key: "sphere", label: sphere,          onRemove: () => setSphere(null) } : null,
  ].filter((c): c is { key: string; label: string; onRemove: () => void } => c !== null);
  return <ActiveFilters items={items} onReset={reset} />;
}

// Форма закрытия: сотни формулировок сведены в категории, подписи полностью,
// по нажатию на строку видны исходные формулировки.
function CompletionFormList({ rows, color }: { rows: DashboardSummary["byCompletionForm"]; color: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const groups = useMemo(() => groupCompletionForms(rows), [rows]);
  const max = Math.max(1, ...groups.map(g => g.total));
  return (
    <div className="cf-list">
      {groups.map(g => {
        const isOpen = open === g.category;
        const shown = g.variants.slice(0, 6);
        return (
          <div key={g.category} className="cf-item">
            <button type="button" className="cf-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.category)}
              title={`${g.category}: ${g.total}, исполнено ${g.done}. Формулировок в реестре: ${g.variants.length}. Нажмите, чтобы увидеть.`}>
              <span className="cf-label">{g.category}</span>
              <span className="cf-bar"><span style={{ width: `${(g.total / max) * 100}%`, background: color }} /></span>
              <span className="cf-num"><b>{g.total}</b><span className="cf-done">исп. {g.done}</span></span>
            </button>
            {isOpen && (
              <div className="cf-variants">
                {shown.map(v => <div key={v.text} className="cf-variant"><span className="cf-vn">{v.total}</span><span>{v.text}</span></div>)}
                {g.variants.length > shown.length && <div className="cf-more">и еще {g.variants.length - shown.length} формулировок</div>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

// Блок «Требуют внимания»: два входа сразу после сводных показателей.
function AttentionBlock({ overdue, overdueOrgs, onDrillDown, onOpenRegions }: {
  overdue: number;
  overdueOrgs: { responsible_org: string; overdue_count: number }[];
  onDrillDown?: (f: RegistryDrillDown) => void;
  onOpenRegions?: (i: RegionsIntent) => void;
}) {
  const { data: mio, isLoading: mioLoading } = useQuery<MioSummary>({
    queryKey: ["/api/mio/summary"],
    queryFn: () => apiRequest("GET", "/api/mio/summary").then((r) => r.json()),
    enabled: !!onOpenRegions,
  });
  const regions = toRegionSummaries(mio).filter(r => r.total > 0);
  const low = [...regions].sort((a, b) => a.pct - b.pct || b.overdue - a.overdue).slice(0, 3);
  const lowCount = regions.filter(r => r.pct < 50).length;
  const topOrgs = overdueOrgs.slice(0, 3);

  return (
    <section className={`attention-grid${onOpenRegions ? "" : " attention-grid--single"}`} aria-label="Требуют внимания">
      <div className="card attention-card">
        <div className="attention-head">
          <AlertTriangle size={16} color="hsl(var(--status-overdue))" style={{ alignSelf: "center" }} />
          <span className="attention-title">Просрочки</span>
          <span className="attention-num" style={{ color: overdue ? "hsl(var(--status-overdue))" : "hsl(var(--fg-meta))" }}>{overdue.toLocaleString("ru")}</span>
          <span className="attention-sub">в работе, срок истек</span>
        </div>
        {topOrgs.length > 0 && (
          <div className="attention-list">
            {topOrgs.map(o => (
              <button key={o.responsible_org} type="button" className="attention-row"
                disabled={!onDrillDown}
                onClick={() => onDrillDown?.({ search: o.responsible_org, overdue: true })}
                title={`${o.responsible_org}: открыть просроченные`}>
                <span className="attention-row-name">{o.responsible_org}</span>
                <span className="attention-row-meta" style={{ color: "hsl(var(--status-overdue))", fontWeight: 600 }}>{o.overdue_count} просрочено</span>
              </button>
            ))}
          </div>
        )}
        {onDrillDown && overdue > 0 && (
          <div className="attention-foot">
            <button type="button" className="open-list-btn open-list-btn--danger" onClick={() => onDrillDown({ overdue: true })}>
              Открыть просроченные <ArrowRight size={14} />
            </button>
          </div>
        )}
      </div>

      {onOpenRegions && (
        <div className="card attention-card">
          <div className="attention-head">
            <MapPinned size={16} color="hsl(var(--accent))" style={{ alignSelf: "center" }} />
            <span className="attention-title">Регионы с низким исполнением</span>
            {mioLoading ? <span className="attention-sub">Загрузка…</span> : (
              <>
                <span className="attention-num" style={{ color: "hsl(var(--fg-headline))" }}>{lowCount}</span>
                <span className="attention-sub">из {regions.length} регионов исполнили меньше половины</span>
              </>
            )}
          </div>
          {low.length > 0 && (
            <div className="attention-list">
              {low.map(r => (
                <button key={r.region} type="button" className="attention-row"
                  onClick={() => onOpenRegions({ region: r.region, sort: "low" })}
                  title={`${r.region}: открыть в разделе регионов`}>
                  <span className="attention-row-name">{r.region}</span>
                  <span className="attention-row-meta">
                    {r.done} из {r.total} · <b style={{ color: pctColor(r.pct) }}>{r.pct}%</b>
                    {r.overdue > 0 && <> · <span style={{ color: "hsl(var(--status-overdue))", fontWeight: 600 }}>{r.overdue} просрочено</span></>}
                  </span>
                </button>
              ))}
            </div>
          )}
          {!mioLoading && regions.length === 0 && <div className="attention-sub">Рекомендаций по регионам пока нет.</div>}
          <div className="attention-foot">
            <button type="button" className="open-list-btn" onClick={() => onOpenRegions({ sort: "low" })}>
              Открыть рейтинг регионов <ArrowRight size={14} />
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function DashboardInner({
  onDrillDown,
  onOpenRegions,
  role = 'viewer',
}: {
  onDrillDown?: (f: RegistryDrillDown) => void;
  onOpenRegions?: (i: RegionsIntent) => void;
  role?: DashboardRole;
}) {
  const isAnalyst = role === 'admin' || role === 'analyst';
  const { status } = useDashboardFilters();
  const ct = useChartTheme();

  const { data: stats, isLoading, error, refetch } = useQuery<DashboardSummary>({
    queryKey: ["/api/dashboard/summary"],
    queryFn: () => apiRequest("GET", "/api/dashboard/summary").then((r) => r.json()),
  });

  const overallPct = useMemo(() => !stats ? 0 : Math.round((stats.totals.done / (stats.totals.all || 1)) * 100), [stats]);


  const handleCycleChartClick = useCallback((_: any, elements: any[]) => {
    if (!elements.length || !onDrillDown || !stats) return;
    const { datasetIndex, index } = elements[0];
    const cycle = stats.byCycleStatus[index]?.cycle;
    const clickedStatus = CYCLE_STATUS_LABELS[datasetIndex as 0 | 1 | 2];
    if (cycle) onDrillDown({ cycle, status: clickedStatus });
  }, [stats, onDrillDown]);

  const handleLineChartClick = useCallback((_: any, elements: any[]) => {
    if (!elements.length || !onDrillDown || !stats) return;
    const cycle = stats.byCycleTypeCompletion[elements[0].index]?.cycle;
    if (cycle) onDrillDown({ cycle });
  }, [stats, onDrillDown]);

  const statusChartColor: Record<string, string> = {
    "Исполнено": ct.statusDone, "В работе": ct.statusActive, "Для снятия с контроля": ct.statusExcluded,
  };

  const cycleStackedData = useMemo(() => {
    const items = stats?.byCycleStatus ?? [];
    const labels = items.map((x) => `Цикл ${x.cycle}`);
    if (status && STATUS_KEY_MAP[status]) {
      const key = STATUS_KEY_MAP[status];
      return {
        labels,
        datasets: [{ label: status, data: items.map(x => x[key] as number), backgroundColor: statusChartColor[status], borderRadius: 4, stack: undefined }],
      };
    }
    return {
      labels,
      datasets: [
        { label: "Исполнено",               data: items.map(x => x.done),     backgroundColor: ct.statusDone,     stack: "s" },
        { label: "В работе",                data: items.map(x => x.active),   backgroundColor: ct.statusActive,   stack: "s" },
        { label: "Для снятия с контроля",   data: items.map(x => x.excluded), backgroundColor: ct.statusExcluded, stack: "s" },
      ],
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, status, ct]);

  const cycleLineData = useMemo(() => {
    const items = stats?.byCycleTypeCompletion ?? [];
    return {
      labels: items.map(x => `Цикл ${x.cycle}`),
      datasets: [
        {
          label: "Анализ (% исполнения)",
          data: items.map(x => x.analiz_total > 0 ? Math.round(x.analiz_done / x.analiz_total * 100) : 0),
          borderColor: ct.analiz, backgroundColor: withAlpha(ct.analiz, 0.13),
          tension: 0.3, pointRadius: 4, pointHoverRadius: 6, fill: false,
        },
        {
          label: "Мониторинг (% исполнения)",
          data: items.map(x => x.monitoring_total > 0 ? Math.round(x.monitoring_done / x.monitoring_total * 100) : 0),
          borderColor: ct.monitoring, backgroundColor: withAlpha(ct.monitoring, 0.13),
          tension: 0.3, pointRadius: 4, pointHoverRadius: 6, fill: false,
        },
      ],
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stats, ct]);

  if (isLoading) return (
    <div className="dashboard-page">
      <div className="kpi-grid">
        {[0, 1, 2, 3].map(i => <div key={i} className="skeleton" style={{ height: 80, borderRadius: 12 }} />)}
      </div>
      <div className="skeleton" style={{ height: 14, borderRadius: 8 }} />
      <div className="dashboard-row-2">
        <div className="skeleton" style={{ height: 280, borderRadius: 12 }} />
        <div className="skeleton" style={{ height: 280, borderRadius: 12 }} />
      </div>
    </div>
  );
  if (error || !stats) return (
    <div className="dashboard-page">
      <ErrorState onRetry={() => refetch()} />
    </div>
  );

  const progressItems = [
    { label: "Исполнено",        val: stats.totals.done,                                  color: "hsl(var(--status-done))" },
    { label: "В работе",         val: stats.totals.active + (stats.totals.rejected ?? 0), color: "hsl(var(--status-active))" },
    { label: "Снято с контроля", val: stats.totals.excluded,                              color: "hsl(var(--status-excluded))" },
  ];

  const cycles = (stats.byCycleStatus ?? [])
    .map(x => x.cycle)
    .filter(c => c !== 'Без цикла');

  return (
    <div className="dashboard-page">

      <SummaryTiles stats={stats} onDrillDown={onDrillDown} onOpenRegions={onOpenRegions} />

      {!!status && <FilterChipBar />}

      <AttentionBlock
        overdue={stats.totals.overdue ?? 0}
        overdueOrgs={stats.byOverdueOrg ?? []}
        onDrillDown={onDrillDown}
        onOpenRegions={onOpenRegions}
      />

      <SavedViewsBar />

      {/* Компактный прогресс — только мобильный */}
      <div className="mobile-progress-compact">
        Прогресс <strong>{overallPct}%</strong>
        <span className="mp-sep"> · </span>
        <span className="mp-counts">{stats.totals.done.toLocaleString('ru')} из {stats.totals.all.toLocaleString('ru')}</span>
      </div>

      {/* Общий прогресс */}
      <div className="card progress-card">
        <div className="progress-header">
          <span className="progress-header-title">Центр: общий прогресс исполнения</span>
          <span className="progress-header-stat">
            {stats.totals.done} из {stats.totals.all} · <strong style={{ color: "hsl(var(--status-done))" }}>{overallPct}%</strong>
          </span>
        </div>
        <div className="progress-bar-track">
          {progressItems.map(({ val, color }) => (
            <div
              key={color}
              className="progress-bar-segment"
              style={{ width: `${(val / (stats.totals.all || 1)) * 100}%`, background: color }}
            />
          ))}
        </div>
        <div className="progress-legend">
          {progressItems.map(({ label, val, color }) => (
            <div key={label} className="legend-item">
              <div className="legend-dot" style={{ background: color }} />
              {label}: <strong style={{ color: "hsl(var(--fg-body))" }}>{val}</strong>
            </div>
          ))}
        </div>
      </div>

      {/* Тренд исполнения — только десктоп */}
      <div className="trend-card-wrapper">
        <TrendCard weeks={12} title="% исполнения, 12 недель" />
      </div>

      {/* % исполнения по циклам — только viewer, только десктоп */}
      {!isAnalyst && (
        <div className="cycle-charts-row">
          <div className="card chart-card">
            <div className="card-hd">
              <div className="card-title">% исполнения по циклам</div>
              <div className="card-subtitle">{onDrillDown ? "Нажмите на цикл — увидите все рекомендации этого цикла" : "Анализ vs Мониторинг — динамика"}</div>
            </div>
            <ChartErrorBoundary>
            <Line key="line-type-completion" data={cycleLineData} options={{
              responsive: true, maintainAspectRatio: true,
              onClick: handleLineChartClick,
              onHover: (event: any, elements: any[]) => {
                const canvas = event.native?.target as HTMLCanvasElement;
                if (canvas) canvas.style.cursor = elements.length && onDrillDown ? "pointer" : "default";
              },
              plugins: {
                legend: { display: true, position: "bottom" as const, labels: { color: "#5d6679", boxWidth: 10, font: { size: 11 } } },
                datalabels: { display: false },
              },
              scales: {
                x: { ticks: { color: ct.muted, font: { size: 11 } } },
                y: { min: 0, max: 100, ticks: { color: ct.muted, font: { size: 11 }, callback: (v: any) => v + "%" } },
              },
            }} />
            </ChartErrorBoundary>
          </div>
        </div>
      )}

      {/* Analyst / admin sections */}
      {isAnalyst && (
        <>
          {/* Row A: Исполнение по циклам (stacked bar) + % исполнения (line) */}
          <div className="dashboard-row-2 cycle-charts-row">
            <div className="card chart-card">
              <div className="card-hd">
                <div className="card-title">Исполнение по циклам</div>
                <div className="card-subtitle">{onDrillDown ? "Нажмите на столбец — откроется список рекомендаций" : "Структура статусов"}</div>
              </div>
              <ChartErrorBoundary>
              <Bar key={`cycle-bar-${status ?? "all"}`} data={cycleStackedData} options={{
                responsive: true, maintainAspectRatio: true,
                onClick: handleCycleChartClick,
                onHover: (event: any, elements: any[]) => {
                  const canvas = event.native?.target as HTMLCanvasElement;
                  if (canvas) canvas.style.cursor = elements.length && onDrillDown ? "pointer" : "default";
                },
                plugins: {
                  legend: { display: true, position: "bottom" as const, labels: { color: "#5d6679", boxWidth: 10, font: { size: 11 } } },
                  datalabels: { display: false },
                },
                scales: {
                  x: { stacked: true, ticks: { color: ct.muted, font: { size: 11 } } },
                  y: { stacked: true, ticks: { color: ct.muted, font: { size: 11 } } },
                },
              }} />
              </ChartErrorBoundary>
            </div>
            <div className="card chart-card">
              <div className="card-hd">
                <div className="card-title">% исполнения по циклам</div>
                <div className="card-subtitle">{onDrillDown ? "Нажмите на цикл — увидите все рекомендации этого цикла" : "Анализ vs Мониторинг — динамика"}</div>
              </div>
              <ChartErrorBoundary>
              <Line key="line-type-completion" data={cycleLineData} options={{
                responsive: true, maintainAspectRatio: true,
                onClick: handleLineChartClick,
                onHover: (event: any, elements: any[]) => {
                  const canvas = event.native?.target as HTMLCanvasElement;
                  if (canvas) canvas.style.cursor = elements.length && onDrillDown ? "pointer" : "default";
                },
                plugins: {
                  legend: { display: true, position: "bottom" as const, labels: { color: "#5d6679", boxWidth: 10, font: { size: 11 } } },
                  datalabels: { display: false },
                },
                scales: {
                  x: { ticks: { color: ct.muted, font: { size: 11 } } },
                  y: { min: 0, max: 100, ticks: { color: ct.muted, font: { size: 11 }, callback: (v: any) => v + "%" } },
                },
              }} />
              </ChartErrorBoundary>
            </div>
          </div>

          {/* Row B: [CycleFunnel + ActionQueue (1fr)] [RankedOwnersCard (2fr)] */}
          <div className="dashboard-row-3">
            <div className="funnel-queue-col">
              {cycles.length > 0 && (
                <div style={{ maxHeight: 280, overflow: "hidden" }}>
                  <CycleFunnel cycles={cycles} />
                </div>
              )}
              <ActionQueueCard
                previewLimit={4}
                onItemClick={onDrillDown ? (responsible) => onDrillDown({ search: responsible }) : undefined}
                partialFilter={!!status}
              />
            </div>
            <div data-filtered={status ? "partial" : undefined}>
              <RankedOwnersCard
                onItemClick={onDrillDown ? (org) => onDrillDown({ search: org }) : undefined}
                partialFilter={!!status}
              />
            </div>
          </div>

          {/* Row C: Лидеры по сферам (1/2) + Форма закрытия (1/2) — только десктоп */}
          <div className="dashboard-row-2">
            <div className="card chart-card sphere-leaders-wrapper" data-filtered={status ? "partial" : undefined}>
              <div className="card-hd">
                <div className="card-title">
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <Trophy size={14} />Лидеры по сферам
                  </span>
                </div>
                <div className="card-subtitle" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  по % исполнения
                  {status && <PartialFilterBadge />}
                </div>
              </div>
              {(stats.bySphereStatus ?? []).length === 0 ? (
                <EmptyState icon={BarChart2} title="Нет данных по сферам" />
              ) : (
                <ChartErrorBoundary>
                <HBarChart
                  labels={(stats.bySphereStatus ?? []).map(r => r.sphere)}
                  values={(stats.bySphereStatus ?? []).map(r => r.pct)}
                  color={ct.analiz}
                  onClickLabel={onDrillDown ? (label) => onDrillDown({ sphere: label }) : undefined}
                />
                </ChartErrorBoundary>
              )}
            </div>
            <div className="card chart-card completion-form-wrapper" data-filtered={status ? "partial" : undefined}>
              <div className="card-hd">
                <div className="card-title">Форма закрытия</div>
                <div className="card-subtitle" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  всего · исполнено
                  {status && <PartialFilterBadge />}
                </div>
              </div>
              {(stats.byCompletionForm ?? []).length === 0 ? (
                <EmptyState icon={BarChart2} title="Форма закрытия не указана" />
              ) : (
                <CompletionFormList rows={stats.byCompletionForm} color={ct.monitoring} />
              )}
            </div>
          </div>

          {/* Row D: SphereCycleCard full width — только десктоп */}
          <div className="heatmap-wrapper">
            <SphereCycleCard
              onClickCell={onDrillDown ? (sphere, cycle) => onDrillDown({ sphere, cycle }) : undefined}
              partialFilter={!!status}
            />
          </div>
        </>
      )}

    </div>
  );
}

export default function DashboardPage(props: {
  onDrillDown?: (f: RegistryDrillDown) => void;
  onOpenRegions?: (i: RegionsIntent) => void;
  role?: DashboardRole;
}) {
  return (
    <DashboardFilterProvider>
      <DashboardInner {...props} />
    </DashboardFilterProvider>
  );
}
