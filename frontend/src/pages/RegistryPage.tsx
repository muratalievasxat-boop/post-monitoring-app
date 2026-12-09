import { useMemo, useState, useEffect, useRef } from "react";
import { useMutation, useQuery, keepPreviousData } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import type { RegistryDrillDown } from "@/App";
import type { AuthUser } from "@/pages/LoginPage";
import ActiveFilters, { type ActiveFilter } from "@/components/shared/ActiveFilters";

// ── Types ────────────────────────────────────────────────────────────────────

interface Rec {
  id: string;
  seq_no?: string;
  mio_no?: number | null;
  region?: string | null;
  record_type_normalized?: string;
  cycle?: string;
  sphere_normalized?: string;
  proposal_text?: string;
  responsible_org?: string;
  responsible?: { primary: string | null; co: string[]; raw: string };
  interested_orgs?: string;
  completion_form?: string;
  due_raw?: string;
  status_normalized?: string;
  position_2024_2025?: string;
  position_2026?: string;
  adgs_position?: string;
  case_note?: string;
  case_text?: string;
}

interface StatusHistoryEntry {
  id: number;
  old_status: string | null;
  new_status: string | null;
  comment: string | null;
  changed_at: string;
}

interface Filters {
  cycles?: string[];
  statuses?: string[];
  spheres?: string[];
  types?: string[];
  execs?: string[];
  overdueCount?: number;
}

interface PageResult {
  items?: Rec[];
  total?: number;
  page?: number;
  pages?: number;
}

// ── Constants ─────────────────────────────────────────────────────────────────

const ALL = "__all__";

const STATUSES = ["Исполнено", "В работе", "Не поддерживается", "Для снятия с контроля"] as const;

// ── Helpers ───────────────────────────────────────────────────────────────────

function statusClass(status?: string | null): string {
  const s = (status || "").toLowerCase().trim();
  if (s === "исполнено") return "done";
  if (s.startsWith("в работе")) return "work";
  if (s.includes("снятия с контроля")) return "excluded";
  if (s.startsWith("не поддерживается")) return "overdue";
  return "work";
}

function getStatusColor(status?: string | null): string {
  const s = (status || "").toLowerCase().trim();
  if (s === "исполнено") return "#16a34a";
  if (s.startsWith("в работе")) return "#2563eb";
  if (s.startsWith("не поддерживается")) return "#dc2626";
  if (s.includes("снятия с контроля")) return "#d97706";
  return "#94a3b8";
}

function statusBadgeStyle(status?: string | null, clickable = false): React.CSSProperties {
  const s = (status || "").toLowerCase();
  const isWork = s.includes("в работе");
  const isDone = s.includes("исполнено");
  const isOverdue = s.includes("не поддерживается") && !s.includes("исключ");
  const isExcluded = s.includes("исключ") || s.includes("снятия с контроля") || s.includes("для снятия");

  const bg = isDone ? "hsl(var(--status-done-soft))"
    : isWork ? "hsl(var(--status-active-soft))"
    : isOverdue ? "hsl(var(--status-overdue-soft))"
    : isExcluded ? "hsl(var(--status-excluded-soft))"
    : "hsl(var(--bg-elevated))";

  const color = isDone ? "hsl(var(--status-done))"
    : isWork ? "hsl(var(--status-active))"
    : isOverdue ? "hsl(var(--status-overdue))"
    : isExcluded ? "hsl(var(--status-excluded))"
    : "hsl(var(--fg-meta))";

  return {
    background: bg,
    color,
    borderRadius: 999,
    padding: "3px 10px",
    fontSize: 11,
    fontWeight: 600,
    cursor: clickable ? "pointer" : "default",
    whiteSpace: "nowrap",
    display: "inline-flex",
    alignItems: "center",
    gap: 3,
    userSelect: "none",
    maxWidth: 240,
    overflow: "hidden",
    textOverflow: "ellipsis",
  };
}

function miniStatusBadge(status?: string | null): React.CSSProperties {
  return {
    background: getStatusColor(status),
    color: "#fff",
    borderRadius: 4,
    padding: "1px 6px",
    fontSize: 11,
    fontWeight: 600,
    whiteSpace: "nowrap",
    display: "inline-block",
  };
}

function normalizeLabel(value?: string | null) {
  if (!value) return "";
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

function uniqNormalized(values?: string[]) {
  const map = new Map<string, string>();
  for (const raw of values || []) {
    const normalized = normalizeLabel(raw);
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (!map.has(key)) map.set(key, normalized);
  }
  return Array.from(map.values());
}

function uniqRaw(values?: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const v of values || []) {
    const t = v.trim();
    if (t && !seen.has(t)) { seen.add(t); result.push(t); }
  }
  return result;
}

function fmtDate(iso: string) {
  const d = new Date(iso);
  return d.toLocaleDateString("ru", { day: "2-digit", month: "2-digit", year: "2-digit" })
    + " " + d.toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
}

// ── RegCard ───────────────────────────────────────────────────────────────────

function RegCard({ item, onClick }: { item: Rec; onClick: () => void }) {
  const sClass = statusClass(item.status_normalized);
  return (
    <div
      className="rec-card"
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } }}
    >
      <div className="rec-top">
        {item.cycle && <span className="rec-cycle">Цикл {item.cycle}</span>}
        <span className={`rec-status ${sClass}`}>
          {normalizeLabel(item.status_normalized) || "Нет статуса"}
        </span>
        {item.due_raw && <span className="rec-due">{item.due_raw}</span>}
      </div>
      <div className="rec-text">{item.proposal_text || "—"}</div>
      <div className="rec-meta">
        {item.sphere_normalized && <span>{item.sphere_normalized}</span>}
        {item.sphere_normalized && (item.responsible?.primary || item.responsible_org) && (
          <span className="rec-meta-dot" />
        )}
        {(item.responsible?.primary || item.responsible_org) && (
          <span>{item.responsible?.primary || item.responsible_org}</span>
        )}
      </div>
    </div>
  );
}

// ── Component ─────────────────────────────────────────────────────────────────

interface RegistryPageProps {
  drillDown?: RegistryDrillDown | null;
  onDrillDownApplied?: () => void;
  user?: AuthUser | null;
  /** Раздел «Дебюрократизация МИО»: та же таблица, но записи МИО и фильтр по региону. */
  section?: 'mio';
  region?: string;
  regions?: string[];
  onRegionChange?: (region: string) => void;
}

export default function RegistryPage({ drillDown, onDrillDownApplied, user, section, region = '', regions = [], onRegionChange }: RegistryPageProps = {}) {
  const isMio = section === 'mio';
  const isViewer = user?.role === 'viewer' || user?.role === 'monitor';
  // Filter state
  const [search, setSearch] = useState("");
  const [cycle, setCycle] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [sphere, setSphere] = useState(ALL);
  const [type, setType] = useState(ALL);
  const [exec, setExec] = useState(ALL);
  const [includeCo, setIncludeCo] = useState(false);
  const [page, setPage] = useState(1);
  const [overdueFilter, setOverdueFilter] = useState(false);

  // Selection state
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Dropdown state (which row's dropdown is open)
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);

  // Inline status modal state
  const [inlineModal, setInlineModal] = useState<{
    ids: string[];
    selectedStatus: string;
    comment: string;
  } | null>(null);

  // Detail modal state
  const [detailItem, setDetailItem] = useState<Rec | null>(null);

  // Full edit modal state
  const [editItem, setEditItem] = useState<Rec | null>(null);
  const [editStatus, setEditStatus] = useState("");
  const [editDeadline, setEditDeadline] = useState("");
  const [editPosition, setEditPosition] = useState("");
  const [editAdgs, setEditAdgs] = useState("");
  const [editComment, setEditComment] = useState("");
  const [editBy, setEditBy] = useState("");

  // Mobile breakpoint
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    setIsMobile(mq.matches);
    const handler = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    mq.addEventListener("change", handler);
    return () => mq.removeEventListener("change", handler);
  }, []);

  // Select-all checkbox ref (for indeterminate state)
  const selectAllRef = useRef<HTMLInputElement>(null);

  // Drill down
  useEffect(() => {
    if (!drillDown) return;
    if (drillDown.search !== undefined) setSearch(drillDown.search);
    if (drillDown.cycle !== undefined) setCycle(drillDown.cycle);
    if (drillDown.status !== undefined) setStatus(drillDown.status);
    if (drillDown.sphere !== undefined) setSphere(drillDown.sphere);
    if (drillDown.overdue !== undefined) setOverdueFilter(drillDown.overdue);
    setPage(1);
    onDrillDownApplied?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillDown]);

  // Build query params
  const params = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: "100" });
    if (search) p.set("q", search);
    if (cycle !== ALL) p.set("cycle", cycle);
    if (status !== ALL) p.set("status", status);
    if (sphere !== ALL) p.set("sphere", sphere);
    if (type !== ALL) p.set("type", type);
    if (exec !== ALL) { p.set("exec", exec); if (includeCo) p.set("include_co", "1"); }
    if (overdueFilter) p.set("overdue", "1");
    if (isMio) { p.set("section", "mio"); if (region) p.set("region", region); }
    return p.toString();
  }, [page, search, cycle, status, sphere, type, exec, includeCo, overdueFilter, isMio, region]);

  // Смена региона на карте раздела МИО возвращает таблицу на первую страницу.
  useEffect(() => { setPage(1); setSelectedIds(new Set()); }, [region]);

  // Queries
  // При смене фильтра прежние строки остаются на экране (приглушенно) до прихода новых,
  // а счетчик показывает «Загрузка», а не ноль.
  const { data, isLoading, isPlaceholderData, error } = useQuery<PageResult>({
    queryKey: ["/api/recommendations", params],
    queryFn: () => apiRequest("GET", `/api/recommendations?${params}`).then(r => r.json()),
    placeholderData: keepPreviousData,
  });

  const { data: filters } = useQuery<Filters>({
    queryKey: ["/api/recommendations/filters", isMio ? "mio" : "registry"],
    queryFn: () => apiRequest("GET", `/api/recommendations/filters${isMio ? "?section=mio" : ""}`).then(r => r.json()),
    staleTime: 60_000,
  });

  // Detail full record (lazy, only when modal open)
  const { data: detailFull } = useQuery<Rec>({
    queryKey: ["/api/recommendations/detail", detailItem?.id],
    queryFn: () => apiRequest("GET", `/api/recommendations/${detailItem!.id}`).then(r => r.json()),
    enabled: !!detailItem,
  });

  // Status history (lazy, only when detail modal open)
  const { data: historyData } = useQuery<StatusHistoryEntry[]>({
    queryKey: ["/api/recommendations/history", detailItem?.id],
    queryFn: () => apiRequest("GET", `/api/recommendations/${detailItem!.id}/history`).then(r => r.json()),
    enabled: !!detailItem,
  });

  // Derived values
  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const currentPage = data?.page ?? 1;
  const totalPages = data?.pages ?? 1;
  const normalizedStatuses = uniqNormalized(filters?.statuses);
  const normalizedSpheres = uniqNormalized(filters?.spheres);
  const rawCycles = uniqRaw(filters?.cycles);
  const rawTypes = uniqRaw(filters?.types);
  const overdueCount = filters?.overdueCount;

  const activeFilters: ActiveFilter[] = [
    overdueFilter ? { key: "overdue", label: "Просрочено", onRemove: () => { setOverdueFilter(false); setPage(1); } } : null,
    isMio && region ? { key: "region", label: region, onRemove: () => onRegionChange?.("") } : null,
    search ? { key: "search", label: `Поиск: «${search}»`, onRemove: () => { setSearch(""); setPage(1); } } : null,
    cycle !== ALL ? { key: "cycle", label: `Цикл ${cycle}`, onRemove: () => { setCycle(ALL); setPage(1); } } : null,
    status !== ALL ? { key: "status", label: status, onRemove: () => { setStatus(ALL); setPage(1); } } : null,
    sphere !== ALL ? { key: "sphere", label: sphere, onRemove: () => { setSphere(ALL); setPage(1); } } : null,
    type !== ALL ? { key: "type", label: `Тип: ${type}`, onRemove: () => { setType(ALL); setPage(1); } } : null,
    exec !== ALL ? { key: "exec", label: includeCo ? `${exec} (с соисполнителями)` : exec, onRemove: () => { setExec(ALL); setIncludeCo(false); setPage(1); } } : null,
  ].filter((f): f is ActiveFilter => f !== null);
  const isRefetching = isPlaceholderData;

  // Bulk selection helpers
  const allSelected = rows.length > 0 && rows.every(r => selectedIds.has(r.id));
  const someSelected = !allSelected && rows.some(r => selectedIds.has(r.id));

  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected;
  }, [someSelected]);

  // Mutations
  const editMutation = useMutation({
    mutationFn: (payload: Record<string, string>) =>
      apiRequest("PATCH", `/api/recommendations/${editItem?.id}/status`, payload).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/recommendations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
      queryClient.invalidateQueries({ queryKey: ["/api/mio/summary"] });
      setEditItem(null);
    },
  });

  const statusMutation = useMutation({
    mutationFn: ({ ids, status_normalized, comment }: { ids: string[]; status_normalized: string; comment: string }) => {
      if (ids.length === 1) {
        return apiRequest("PATCH", `/api/recommendations/${ids[0]}/status`, { status_normalized, comment }).then(r => r.json());
      }
      return apiRequest("PATCH", "/api/recommendations/bulk/status", { ids, status_normalized, comment }).then(r => r.json());
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/recommendations"] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
      queryClient.invalidateQueries({ queryKey: ["/api/mio/summary"] });
      setInlineModal(null);
      setSelectedIds(new Set());
      // Also refresh history if detail modal is open
      if (detailItem) {
        queryClient.invalidateQueries({ queryKey: ["/api/recommendations/history", detailItem.id] });
      }
    },
  });

  // ── Handlers ──────────────────────────────────────────────────────────────

  function reset() {
    setSearch(""); setCycle(ALL); setStatus(ALL); setSphere(ALL); setType(ALL);
    setExec(ALL); setIncludeCo(false);
    setOverdueFilter(false); setPage(1); setSelectedIds(new Set()); setOpenDropdown(null);
  }

  function openEdit(item: Rec) {
    setEditItem(item);
    setEditStatus(normalizeLabel(item.status_normalized) || "");
    setEditDeadline(item.due_raw || "");
    setEditPosition(item.position_2026 || "");
    setEditAdgs(item.adgs_position || "");
    setEditComment(item.case_note || "");
    setEditBy("");
  }

  function saveEdit() {
    if (!editItem) return;
    editMutation.mutate({
      status: editStatus,
      deadline: editDeadline,
      position2026: editPosition,
      adgsPosition: editAdgs,
      changedBy: editBy,
      comment: editComment,
    });
  }

  function openInlineModal(ids: string[], selectedStatus = "") {
    setOpenDropdown(null);
    setInlineModal({ ids, selectedStatus, comment: "" });
  }

  function saveInlineModal() {
    if (!inlineModal || !inlineModal.selectedStatus) return;
    statusMutation.mutate({
      ids: inlineModal.ids,
      status_normalized: inlineModal.selectedStatus,
      comment: inlineModal.comment,
    });
  }

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelected) {
      setSelectedIds(prev => {
        const next = new Set(prev);
        rows.forEach(r => next.delete(r.id));
        return next;
      });
    } else {
      setSelectedIds(prev => {
        const next = new Set(prev);
        rows.forEach(r => next.add(r.id));
        return next;
      });
    }
  }

  // Display item for detail modal (full record preferred over list row)
  const di = detailFull || detailItem;

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="registry-card">

      {/* Dropdown click-away overlay */}
      {openDropdown && (
        <div
          style={{ position: "fixed", inset: 0, zIndex: 99 }}
          onClick={() => setOpenDropdown(null)}
        />
      )}

      {/* ── Filters ── */}
      <div className="filters-row">
        <input
          className="search-input"
          value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }}
          placeholder={isMio ? "Поиск по тексту рекомендации, сфере..." : "Поиск по тексту, ГО, сфере..."}
        />
        {isMio && (
          <select className="filter-select" value={region} onChange={e => onRegionChange?.(e.target.value)}>
            <option value="">Все регионы</option>
            {regions.map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        )}
        <select className="filter-select" value={cycle} onChange={e => { setCycle(e.target.value); setPage(1); }}>
          <option value={ALL}>Все циклы</option>
          {rawCycles.map(item => <option key={item} value={item}>Цикл {item}</option>)}
        </select>
        <select className="filter-select" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
          <option value={ALL}>Все статусы</option>
          {normalizedStatuses.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
        <select className="filter-select" value={sphere} onChange={e => { setSphere(e.target.value); setPage(1); }}>
          <option value={ALL}>Все сферы</option>
          {normalizedSpheres.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
        <select className="filter-select" value={type} onChange={e => { setType(e.target.value); setPage(1); }}>
          <option value={ALL}>Тип: все</option>
          {rawTypes.map(item => <option key={item} value={item}>{item}</option>)}
        </select>
        {!isMio && (
          <select className="filter-select" value={exec} onChange={e => { setExec(e.target.value); setIncludeCo(false); setPage(1); }}>
            <option value={ALL}>Все ведомства</option>
            {(filters?.execs ?? []).map(item => <option key={item} value={item}>{item}</option>)}
          </select>
        )}
        <button className="btn-secondary" onClick={() => { reset(); if (isMio) onRegionChange?.(""); }}>Сбросить</button>
      </div>

      {/* ── Quick filter + meta ── */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <button
          type="button"
          className={`overdue-toggle${overdueFilter ? " on" : ""}`}
          aria-pressed={overdueFilter}
          onClick={() => { setOverdueFilter(f => !f); setPage(1); setSelectedIds(new Set()); }}
          title={isMio ? "Не исполнено, срок истек" : "В работе, срок истек"}
        >
          <span className="overdue-dot" />
          Просрочено{overdueCount !== undefined ? ` (${overdueCount})` : ""}
        </button>
        {exec !== ALL && (
          <button
            onClick={() => { setIncludeCo(c => !c); setPage(1); }}
            style={{
              height: 28, padding: "0 12px",
              borderRadius: 14, fontSize: 12, fontWeight: 600, fontFamily: "inherit",
              border: `1.5px solid ${includeCo ? "#2563eb" : "hsl(var(--border))"}`,
              background: includeCo ? "#eff6ff" : "transparent",
              color: includeCo ? "#1d4ed8" : "hsl(var(--muted-foreground))",
              cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 5,
              transition: "all 0.15s",
            }}
            title="Показывать записи, где ведомство является соисполнителем"
          >
            {includeCo ? "✓" : "+"} Вкл. соисполнителей
          </button>
        )}
        <div className="registry-meta" style={{ margin: 0 }} aria-live="polite">
          {isLoading || isRefetching ? "Загрузка…" : `Найдено: ${total.toLocaleString("ru-RU")} записей`}
        </div>
      </div>

      <ActiveFilters
        items={activeFilters}
        onReset={() => { reset(); if (isMio) onRegionChange?.(""); }}
      />

      {/* ── Bulk action panel ── */}
      {selectedIds.size >= 2 && !isViewer && (
        <div style={{
          display: "flex", alignItems: "center", gap: 10,
          padding: "8px 14px", borderRadius: 8,
          background: "#1e293b", color: "#fff",
          flexWrap: "wrap",
        }}>
          <span style={{ fontSize: 13, fontWeight: 600 }}>
            Выбрано {selectedIds.size} {selectedIds.size === 1 ? "запись" : selectedIds.size < 5 ? "записи" : "записей"}
          </span>
          <button
            onClick={() => openInlineModal(Array.from(selectedIds))}
            style={{
              height: 28, padding: "0 12px", borderRadius: 6,
              fontSize: 12, fontWeight: 700, fontFamily: "inherit",
              background: "#2563eb", color: "#fff", border: "none", cursor: "pointer",
            }}
          >
            Изменить статус
          </button>
          <button
            onClick={() => setSelectedIds(new Set())}
            style={{
              marginLeft: "auto", background: "none", border: "none",
              color: "#94a3b8", cursor: "pointer", fontSize: 12, padding: "0 4px",
            }}
          >
            ✕ Снять выбор
          </button>
        </div>
      )}

      {/* ── Table ── */}
      {isLoading ? (
        <div className="card loading">{isMio ? "Загрузка рекомендаций..." : "Загрузка реестра..."}</div>
      ) : error ? (
        <div className="card error">{isMio ? "Не удалось загрузить рекомендации." : "Не удалось загрузить реестр."}</div>
      ) : (
        <>
          {isMobile ? (
            <div className={`registry-cards${isRefetching ? " is-refetching" : ""}`}>
              {rows.length === 0 ? (
                <div style={{ padding: "24px", textAlign: "center", fontSize: 13, color: "hsl(var(--fg-meta))" }}>
                  Нет данных для отображения
                </div>
              ) : rows.map(item => (
                <RegCard key={item.id} item={item} onClick={() => setDetailItem(item)} />
              ))}
            </div>
          ) : (
            <div className={`table-wrap${isRefetching ? " is-refetching" : ""}`}>
              <table className="data-table data-table-compact">
                <thead>
                  <tr>
                    {!isViewer && (
                      <th style={{ width: 32, padding: "8px 6px" }}>
                        <input
                          ref={selectAllRef}
                          type="checkbox"
                          checked={allSelected}
                          onChange={toggleSelectAll}
                          style={{ cursor: "pointer" }}
                          title={allSelected ? "Снять выбор" : "Выбрать все на странице"}
                        />
                      </th>
                    )}
                    <th className="col-num">№</th>
                    <th className="col-cycle">Цикл</th>
                    <th className="col-sphere">Сфера</th>
                    <th className="col-proposal">{isMio ? "Рекомендация" : "Предложение"}</th>
                    <th className="col-org">Отв. орган</th>
                    <th className="col-deadline">Срок</th>
                    <th className="col-status">Статус ГО</th>
                    <th className="col-actions">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(item => (
                    <tr
                      key={item.id}
                      style={overdueFilter ? { background: "rgba(250,204,21,0.13)" } : undefined}
                    >
                      {!isViewer && (
                        <td style={{ padding: "6px 6px" }}>
                          <input
                            type="checkbox"
                            checked={selectedIds.has(item.id)}
                            onChange={() => toggleSelect(item.id)}
                            style={{ cursor: "pointer" }}
                          />
                        </td>
                      )}
                      <td>{isMio ? (item.mio_no ?? item.seq_no ?? "—") : (item.seq_no || item.id)}</td>
                      <td>{item.cycle || "—"}</td>
                      <td>{item.sphere_normalized || "—"}</td>
                      <td className="proposal-cell">
                        <div className="proposal-clamp">{item.proposal_text || "—"}</div>
                      </td>
                      <td className={`org-cell${(item.responsible_org || "").length > 16 ? " org-cell--wrap" : ""}`}>{item.responsible_org || "—"}</td>
                      <td className="due-cell">{item.due_raw || "—"}</td>
                      <td style={{ position: "relative" }}>
                        <span
                          className={`rec-status ${statusClass(item.status_normalized)}`}
                          style={{ cursor: !isViewer ? "pointer" : "default", userSelect: "none" }}
                          onClick={isViewer ? undefined : e => {
                            e.stopPropagation();
                            setOpenDropdown(openDropdown === item.id ? null : item.id);
                          }}
                          title={isViewer ? undefined : "Нажмите для изменения статуса"}
                        >
                          {normalizeLabel(item.status_normalized) || "Нет статуса"}
                          {!isViewer && <span style={{ fontSize: 8, opacity: 0.7 }}>▼</span>}
                        </span>
                        {!isViewer && openDropdown === item.id && (
                          <div style={{
                            position: "absolute", top: "calc(100% + 4px)", left: 0,
                            zIndex: 100,
                            background: "hsl(var(--card))",
                            border: "1px solid hsl(var(--border))",
                            borderRadius: 8, padding: 4, minWidth: 210,
                            boxShadow: "0 4px 20px rgba(0,0,0,0.14)",
                          }}>
                            {STATUSES.map(s => (
                              <div
                                key={s}
                                onClick={() => openInlineModal([item.id], s)}
                                style={{
                                  padding: "5px 8px", cursor: "pointer", borderRadius: 6,
                                  display: "flex", alignItems: "center",
                                }}
                                onMouseEnter={e => (e.currentTarget.style.background = "hsl(var(--muted))")}
                                onMouseLeave={e => (e.currentTarget.style.background = "transparent")}
                              >
                                <span style={statusBadgeStyle(s)}>{s}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                      <td>
                        <div className="action-row">
                          <button className="btn-link" onClick={() => setDetailItem(item)}>Подробнее</button>
                          {!isViewer && <button className="btn-link" onClick={() => openEdit(item)}>Изм.</button>}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={isViewer ? 8 : 9} style={{ textAlign: "center", padding: "24px", color: "#64748b" }}>
                        Нет данных для отображения
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          <div className="pager">
            <button className="btn-secondary" disabled={currentPage <= 1} onClick={() => setPage(p => Math.max(1, p - 1))}>
              Назад
            </button>
            <span className="pager-info">Страница {currentPage} из {totalPages}</span>
            <button className="btn-secondary" disabled={currentPage >= totalPages} onClick={() => setPage(p => p + 1)}>
              Вперёд
            </button>
          </div>
        </>
      )}

      {/* ── Inline / Bulk Status Modal ── */}
      {inlineModal && (
        <div className="modal-backdrop" onClick={() => setInlineModal(null)}>
          <div className="modal-card" style={{ maxWidth: 400 }} onClick={e => e.stopPropagation()}>
            <div className="modal-title">
              {inlineModal.ids.length === 1
                ? "Изменить статус"
                : `Изменить статус (${inlineModal.ids.length} записей)`}
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <label className="form-label">Статус</label>
                <select
                  className="form-input"
                  value={inlineModal.selectedStatus}
                  onChange={e => setInlineModal(m => m ? { ...m, selectedStatus: e.target.value } : null)}
                >
                  <option value="">Выберите статус</option>
                  {STATUSES.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
                {inlineModal.selectedStatus && (
                  <div style={{ marginTop: 6 }}>
                    <span style={statusBadgeStyle(inlineModal.selectedStatus)}>
                      {inlineModal.selectedStatus}
                    </span>
                  </div>
                )}
              </div>
              <div>
                <label className="form-label">Комментарий (необязательно)</label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  value={inlineModal.comment}
                  onChange={e => setInlineModal(m => m ? { ...m, comment: e.target.value } : null)}
                  placeholder="Причина изменения..."
                />
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setInlineModal(null)}>Отмена</button>
              <button
                className="btn-primary"
                onClick={saveInlineModal}
                disabled={!inlineModal.selectedStatus || statusMutation.isPending}
              >
                {statusMutation.isPending ? "Сохранение..." : "Сохранить"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Detail Modal ── */}
      {detailItem && di && (
        <div className="modal-backdrop" onClick={() => setDetailItem(null)}>
          <div className="modal-card modal-card-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-title">Подробно по записи #{isMio ? (di.mio_no ?? di.seq_no ?? di.id) : (di.seq_no || di.id)}</div>

            <div className="record-details">
              <div className="record-row">
                <div className="record-label">{isMio ? "№ в плане региона" : "П/п"}</div>
                <div className="record-value">{isMio ? (di.mio_no ?? di.seq_no ?? "—") : (di.seq_no || di.id || "—")}{isMio && di.region ? ` · ${di.region}` : ""}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Анализ / мониторинг</div>
                <div className="record-value">{di.record_type_normalized || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">ЦИКЛ</div>
                <div className="record-value">{di.cycle || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Сфера</div>
                <div className="record-value">{di.sphere_normalized || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">{isMio ? "Рекомендация" : "Предложения"}</div>
                <div className="record-value record-value-long">{di.proposal_text || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Ответственный исполнитель</div>
                <div className="record-value">
                  {di.responsible?.primary ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
                      <span style={{ fontWeight: 700, fontSize: 14, color: "hsl(var(--foreground))" }}>
                        {di.responsible.primary}
                      </span>
                      {di.responsible.co.length > 0 && (
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 4, alignItems: "center" }}>
                          <span style={{ fontSize: 11, fontWeight: 600, color: "hsl(var(--muted-foreground))", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                            Соисполнители:
                          </span>
                          {di.responsible.co.map((org, i) => (
                            <span key={i} style={{ fontSize: 12, color: "hsl(var(--foreground))", background: "hsl(var(--muted))", borderRadius: 5, padding: "1px 7px" }}>
                              {org}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    di.responsible_org || "—"
                  )}
                </div>
              </div>
              <div className="record-row">
                <div className="record-label">Заинтересованные государственные органы</div>
                <div className="record-value record-value-long">{di.interested_orgs || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Форма завершения</div>
                <div className="record-value record-value-long">{di.completion_form || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Срок исполнения</div>
                <div className="record-value">{di.due_raw || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Статус ГО</div>
                <div className="record-value">
                  <span className={`rec-status ${statusClass(di.status_normalized)}`}>
                    {normalizeLabel(di.status_normalized) || "—"}
                  </span>
                </div>
              </div>
              <div className="record-row">
                <div className="record-label">Позиция ГО на 2024-2025 гг.</div>
                <div className="record-value record-value-long">{di.position_2024_2025 || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Позиция ГО на 27.03.2026</div>
                <div className="record-value record-value-long">{di.position_2026 || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Позиция АДГС</div>
                <div className="record-value record-value-long">{di.adgs_position || "—"}</div>
              </div>
              <div className="record-row">
                <div className="record-label">Кейс</div>
                <div className="record-value record-value-long">{di.case_text || di.case_note || "—"}</div>
              </div>
            </div>

            {/* ── История изменений ── */}
            <div style={{
              marginTop: 18, paddingTop: 14,
              borderTop: "1px solid hsl(var(--border))",
            }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: "hsl(var(--foreground))", marginBottom: 10 }}>
                История изменений статуса
              </div>
              {!historyData ? (
                <div style={{ fontSize: 12, color: "hsl(var(--muted-foreground))" }}>Загрузка...</div>
              ) : historyData.length === 0 ? (
                <div style={{ fontSize: 12, color: "hsl(var(--muted-foreground))" }}>Изменений не зафиксировано</div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {historyData.map(h => (
                    <div key={h.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 12 }}>
                      <span style={{ color: "hsl(var(--muted-foreground))", flexShrink: 0, minWidth: 100 }}>
                        {fmtDate(h.changed_at)}
                      </span>
                      <span style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                        <span style={miniStatusBadge(h.old_status)}>{h.old_status || "—"}</span>
                        <span style={{ color: "hsl(var(--muted-foreground))" }}>→</span>
                        <span style={miniStatusBadge(h.new_status)}>{h.new_status || "—"}</span>
                        {h.comment && (
                          <span style={{ color: "hsl(var(--muted-foreground))", fontStyle: "italic" }}>
                            · {h.comment}
                          </span>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="modal-actions">
              <button className="btn-primary" onClick={() => setDetailItem(null)}>Закрыть</button>
            </div>
          </div>
        </div>
      )}

      {/* ── Full Edit Modal ── */}
      {editItem && (
        <div className="modal-backdrop" onClick={() => setEditItem(null)}>
          <div className="modal-card modal-card-lg" onClick={e => e.stopPropagation()}>
            <div className="modal-title">Обновление записи #{editItem.seq_no || editItem.id}</div>

            <div className="modal-grid">
              <div>
                <label className="form-label">Статус</label>
                <select className="form-input" value={editStatus} onChange={e => setEditStatus(e.target.value)}>
                  <option value="">Выберите статус</option>
                  {STATUSES.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="form-label">Срок</label>
                <input className="form-input" value={editDeadline} onChange={e => setEditDeadline(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Позиция 2026</label>
                <input className="form-input" value={editPosition} onChange={e => setEditPosition(e.target.value)} />
              </div>
              <div>
                <label className="form-label">Позиция АДГС</label>
                <input className="form-input" value={editAdgs} onChange={e => setEditAdgs(e.target.value)} />
              </div>
              <div className="modal-col-span">
                <label className="form-label">Комментарий</label>
                <textarea className="form-textarea" rows={4} value={editComment} onChange={e => setEditComment(e.target.value)} />
              </div>
              <div className="modal-col-span">
                <label className="form-label">Кто изменил</label>
                <input className="form-input" value={editBy} onChange={e => setEditBy(e.target.value)} placeholder="ФИО / подразделение" />
              </div>
            </div>

            <div className="modal-actions">
              <button className="btn-secondary" onClick={() => setEditItem(null)}>Отмена</button>
              <button className="btn-primary" onClick={saveEdit} disabled={editMutation.isPending}>
                {editMutation.isPending ? "Сохранение..." : "Сохранить"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
