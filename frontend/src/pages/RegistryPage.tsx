import { useMemo, useState, useEffect, useRef } from "react";
import { useMutation, useQuery, keepPreviousData } from "@tanstack/react-query";
import { Download, Pencil } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { downloadWithAuth } from "@/lib/download";
import type { RegistryDrillDown } from "@/App";
import type { AuthUser } from "@/pages/LoginPage";
import { useEffectLabel, type EffectBrief } from '@/components/effects/effectLabel';
import { useI18n, formatDate } from "@/i18n";
import { overdueDays } from "@/lib/overdue";
import {
  PageHeader, Card, Kpi, Button, Field, StatusLabel, Dialog, Pager,
  LoadingBlock, ErrorBlock, EmptyBlock,
} from "@/components/ui";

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
  due_sort_key?: string | null;
  due_parse_failed?: boolean | null;
  status_normalized?: string;
  position_2024_2025?: string;
  position_2026?: string;
  adgs_position?: string;
  case_note?: string;
  case_text?: string;
  effect?: EffectBrief | null;
  effects?: EffectBrief[];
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

interface Summary {
  totals: { all: number; active: number; done: number; excluded: number; overdue: number };
}

// Статусы, которые можно выставить записи (значения из базы, не тексты интерфейса).
const STATUSES = ["Исполнено", "В работе", "Не поддерживается", "Для снятия с контроля"] as const;
const PAGE_SIZE = 20;

function uniq(values?: string[]) {
  return Array.from(new Set((values ?? []).map(v => (v ?? "").trim()).filter(Boolean)));
}

function pct(n: number, total: number) {
  return total ? Math.round((n / total) * 100) : 0;
}

// ── Component ─────────────────────────────────────────────────────────────────

interface RegistryPageProps {
  drillDown?: RegistryDrillDown | null;
  onDrillDownApplied?: () => void;
  user?: AuthUser | null;
  /** Раздел «Регионы»: та же таблица, но записи МИО и фильтр по региону. */
  section?: 'mio';
  region?: string;
  regions?: string[];
  onRegionChange?: (region: string) => void;
}

export default function RegistryPage({ drillDown, onDrillDownApplied, user, section, region = '', regions = [], onRegionChange }: RegistryPageProps = {}) {
  const { t } = useI18n();
  const effLabel = useEffectLabel();
  const isMio = section === 'mio';
  const canEdit = user?.role === 'admin' || user?.role === 'analyst';
  const canExport = canEdit;

  const [search, setSearch] = useState("");
  const [cycle, setCycle] = useState("");
  const [status, setStatus] = useState("");
  const [sphere, setSphere] = useState("");
  const [type, setType] = useState("");
  const [effect, setEffect] = useState("");
  const [exec, setExec] = useState("");
  const [includeCo, setIncludeCo] = useState(true);
  const [page, setPage] = useState(1);
  const [overdueFilter, setOverdueFilter] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [statusDialog, setStatusDialog] = useState<{ ids: string[]; selectedStatus: string; comment: string } | null>(null);
  const [detailItem, setDetailItem] = useState<Rec | null>(null);
  const [editItem, setEditItem] = useState<Rec | null>(null);
  const [edit, setEdit] = useState({ status: "", deadline: "", position: "", adgs: "", comment: "", by: "" });
  const [exporting, setExporting] = useState(false);
  const selectAllRef = useRef<HTMLInputElement>(null);

  // Переход с Обзора: фильтр приходит готовым.
  useEffect(() => {
    if (!drillDown) return;
    if (drillDown.search !== undefined) setSearch(drillDown.search);
    if (drillDown.cycle !== undefined) setCycle(drillDown.cycle);
    if (drillDown.status !== undefined) setStatus(drillDown.status);
    if (drillDown.sphere !== undefined) setSphere(drillDown.sphere);
    if (drillDown.type !== undefined) setType(drillDown.type);
    if (drillDown.effect !== undefined) setEffect(drillDown.effect);
    if (drillDown.overdue !== undefined) setOverdueFilter(drillDown.overdue);
    if (drillDown.org !== undefined) { setExec(drillDown.org); setIncludeCo(false); }
    if (drillDown.open) setDetailItem({ id: String(drillDown.open.id), seq_no: drillDown.open.seq_no != null ? String(drillDown.open.seq_no) : undefined });
    setPage(1);
    onDrillDownApplied?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drillDown]);

  const params = useMemo(() => {
    const p = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (search) p.set("q", search);
    if (cycle) p.set("cycle", cycle);
    if (status) p.set("status", status);
    if (sphere) p.set("sphere", sphere);
    if (type) p.set("type", type);
    if (effect) p.set("effect", effect);
    if (exec) { p.set("exec", exec); if (includeCo) p.set("include_co", "1"); }
    if (overdueFilter) p.set("overdue", "1");
    if (isMio) { p.set("section", "mio"); if (region) p.set("region", region); }
    return p.toString();
  }, [page, search, cycle, status, sphere, type, effect, exec, includeCo, overdueFilter, isMio, region]);

  useEffect(() => { setPage(1); setSelectedIds(new Set()); }, [region]);

  const { data, isLoading, isPlaceholderData, error, refetch } = useQuery<PageResult>({
    queryKey: ["/api/recommendations", params],
    queryFn: () => apiRequest("GET", `/api/recommendations?${params}`).then(r => r.json()),
    placeholderData: keepPreviousData,
  });

  const { data: filters } = useQuery<Filters>({
    queryKey: ["/api/recommendations/filters", isMio ? "mio" : "registry"],
    queryFn: () => apiRequest("GET", `/api/recommendations/filters${isMio ? "?section=mio" : ""}`).then(r => r.json()),
    staleTime: 60_000,
  });

  // KPI реестра: сводка дашборда + число «Не поддерживается» (сводка учитывает его в «активных»).
  const { data: summary } = useQuery<Summary>({
    queryKey: ["/api/dashboard/summary"],
    queryFn: () => apiRequest("GET", "/api/dashboard/summary").then(r => r.json()),
    enabled: !isMio,
  });
  const { data: notSupported } = useQuery<PageResult>({
    queryKey: ["/api/recommendations", "count-not-supported"],
    queryFn: () => apiRequest("GET", `/api/recommendations?status=${encodeURIComponent("Не поддерживается")}&limit=1`).then(r => r.json()),
    enabled: !isMio,
  });

  const { data: detailFull } = useQuery<Rec>({
    queryKey: ["/api/recommendations/detail", detailItem?.id],
    queryFn: () => apiRequest("GET", `/api/recommendations/${detailItem!.id}`).then(r => r.json()),
    enabled: !!detailItem,
  });
  const { data: historyData } = useQuery<StatusHistoryEntry[]>({
    queryKey: ["/api/recommendations/history", detailItem?.id],
    queryFn: () => apiRequest("GET", `/api/recommendations/${detailItem!.id}/history`).then(r => r.json()),
    enabled: !!detailItem,
  });

  const rows = data?.items ?? [];
  const total = data?.total ?? 0;
  const currentPage = data?.page ?? 1;
  const totalPages = data?.pages ?? 1;
  const statuses = uniq(filters?.statuses);
  const spheres = uniq(filters?.spheres);
  const cycles = uniq(filters?.cycles);
  const overdueCount = filters?.overdueCount;
  const hasFilters = !!(search || cycle || status || sphere || type || effect || exec || overdueFilter || (isMio && region));

  const allSelected = rows.length > 0 && rows.every(r => selectedIds.has(r.id));
  const someSelected = !allSelected && rows.some(r => selectedIds.has(r.id));
  useEffect(() => { if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected; }, [someSelected]);

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: ["/api/recommendations"] });
    queryClient.invalidateQueries({ queryKey: ["/api/recommendations/filters"] });
    queryClient.invalidateQueries({ queryKey: ["/api/dashboard/summary"] });
    queryClient.invalidateQueries({ queryKey: ["/api/mio/summary"] });
  }

  const editMutation = useMutation({
    mutationFn: (payload: Record<string, string>) =>
      apiRequest("PATCH", `/api/recommendations/${editItem?.id}/status`, payload).then(r => r.json()),
    onSuccess: () => { invalidate(); setEditItem(null); },
  });

  const statusMutation = useMutation({
    mutationFn: ({ ids, status_normalized, comment }: { ids: string[]; status_normalized: string; comment: string }) => {
      if (ids.length === 1) {
        return apiRequest("PATCH", `/api/recommendations/${ids[0]}/status`, { status_normalized, comment }).then(r => r.json());
      }
      return apiRequest("PATCH", "/api/recommendations/bulk/status", { ids, status_normalized, comment }).then(r => r.json());
    },
    onSuccess: () => {
      invalidate();
      setStatusDialog(null);
      setSelectedIds(new Set());
      if (detailItem) queryClient.invalidateQueries({ queryKey: ["/api/recommendations/history", detailItem.id] });
    },
  });

  /** Текст ошибки сервера для диалога: «403: {"error":"…"}» → «…». */
  const errText = (e: unknown) => {
    const m = e instanceof Error ? e.message : '';
    try { const j = JSON.parse(m.slice(m.indexOf(':') + 1)); if (j?.error) return String(j.error); } catch { /* не JSON */ }
    return t('registry.saveError');
  };

  function reset() {
    setSearch(""); setCycle(""); setStatus(""); setSphere(""); setType(""); setEffect("");
    setExec(""); setIncludeCo(true); setOverdueFilter(false); setPage(1); setSelectedIds(new Set());
    if (isMio) onRegionChange?.("");
  }

  function openEdit(item: Rec) {
    editMutation.reset();
    setEditItem(item);
    setEdit({ status: item.status_normalized || "", deadline: item.due_raw || "", position: item.position_2026 || "", adgs: item.adgs_position || "", comment: item.case_note || "", by: "" });
  }

  function toggleSelect(id: string) {
    setSelectedIds(prev => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  }

  function toggleSelectAll() {
    setSelectedIds(prev => {
      const next = new Set(prev);
      rows.forEach(r => (allSelected ? next.delete(r.id) : next.add(r.id)));
      return next;
    });
  }

  function doExport() {
    const p = new URLSearchParams();
    if (cycle) p.set("cycle", cycle);
    if (status) p.set("status", status);
    if (sphere) p.set("sphere", sphere);
    if (exec) p.set("responsible", exec);
    if (search) p.set("q", search);
    if (isMio) { p.set("section", "mio"); if (region) p.set("region", region); }
    setExporting(true);
    downloadWithAuth(`/api/admin/registry/export${p.toString() ? "?" + p.toString() : ""}`, "registry_export.xlsx")
      .catch(err => alert(t('registry.exportError', { msg: err.message })))
      .finally(() => setExporting(false));
  }

  const setF = <T,>(fn: (v: T) => void) => (v: T) => { fn(v); setPage(1); setSelectedIds(new Set()); };
  const di = detailFull || detailItem;
  const recNo = (r: Rec) => (isMio ? (r.mio_no ?? r.seq_no ?? r.id) : (r.seq_no || r.id));

  // KPI
  const tot = summary?.totals;
  const ns = notSupported?.total ?? 0;
  const inWork = tot ? Math.max(0, tot.active - ns) : 0;
  const closed = tot ? tot.excluded + ns : 0;

  return (
    <div className="st-page">
      {!isMio && (
        <>
          <PageHeader
            title={t('registry.title')}
            subtitle={cycles.length ? t('registry.subtitle', { cycles: cycles.length > 1 ? `${cycles[0]}–${cycles[cycles.length - 1]}` : cycles[0] }) : undefined}
            actions={canExport && (
              <Button onClick={doExport} disabled={exporting}>
                <Download size={16} aria-hidden="true" />{t('registry.export')}
              </Button>
            )}
          />
          {tot && (
            <Card className="st-kpis" aria-label={t('registry.title')}>
              <Kpi label={t('registry.kpiTotal')} value={tot.all.toLocaleString('ru-RU')} />
              <Kpi label={t('registry.kpiDone')} value={tot.done} extra={`${pct(tot.done, tot.all)}%`} />
              <Kpi label={t('registry.kpiInWork')} value={inWork} extra={tot.overdue > 0 ? <span className="st-kpi-extra is-late">{t('registry.kpiOverdueOf', { n: tot.overdue })}</span> : undefined} />
              <Kpi label={t('registry.kpiClosed')} value={closed} extra={closed > 0 ? <span className="st-kpi-extra st-ov-kpi-split"><span><span className="st-ov-mk st-stack-seg--removed" aria-hidden="true" />{t('overview.kpiRemoved', { n: tot.excluded })}</span><span><span className="st-ov-mk st-stack-seg--nosup" aria-hidden="true" />{t('overview.kpiNoSup', { n: ns })}</span></span> : undefined} />
            </Card>
          )}
        </>
      )}

      {/* ── Фильтры ── */}
      <Card className="st-filters">
        <div className="st-filter-row">
          <Field label={t('registry.search')} hideLabel>
            {id => <input id={id} type="search" className="st-input" value={search} placeholder={t('registry.searchPh')} onChange={e => setF(setSearch)(e.target.value)} />}
          </Field>
          {isMio && (
            <Field label={t('registry.region')} hideLabel>
              {id => (
                <select id={id} className="st-select" value={region} onChange={e => onRegionChange?.(e.target.value)}>
                  <option value="">{t('registry.allRegions')}</option>
                  {regions.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
              )}
            </Field>
          )}
          <Field label={t('registry.cycle')} hideLabel>
            {id => (
              <select id={id} className="st-select" value={cycle} onChange={e => setF(setCycle)(e.target.value)}>
                <option value="">{t('registry.allCycles')}</option>
                {cycles.map(c => <option key={c} value={c}>{t('registry.cycleN', { c })}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('registry.status')} hideLabel>
            {id => (
              <select id={id} className="st-select" value={status} onChange={e => setF(setStatus)(e.target.value)}>
                <option value="">{t('registry.allStatuses')}</option>
                {statuses.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('registry.sphere')} hideLabel>
            {id => (
              <select id={id} className="st-select" value={sphere} onChange={e => setF(setSphere)(e.target.value)}>
                <option value="">{t('registry.allSpheres')}</option>
                {spheres.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
          </Field>
          {!isMio && (filters?.types ?? []).length > 0 && (
            <Field label={t('registry.type')} hideLabel>
              {id => (
                <select id={id} className="st-select" value={type} onChange={e => setF(setType)(e.target.value)}>
                  <option value="">{t('registry.allTypes')}</option>
                  {(filters?.types ?? []).map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              )}
            </Field>
          )}
          {(
            <Field label={t('registry.effect')} hideLabel>
              {id => (
                <select id={id} className="st-select" value={effect} onChange={e => setF(setEffect)(e.target.value)}>
                  <option value="">{t('registry.effectAll')}</option>
                  {(['any', 'budget', 'staff', 'term', 'docs', 'visits', 'time', 'reports', 'scale'] as const).map(k => <option key={k} value={k}>{t(`registry.effect_${k}`)}</option>)}
                </select>
              )}
            </Field>
          )}
          {!isMio && (
            <Field label={t('registry.org')} hideLabel>
              {id => (
                <select id={id} className="st-select st-select--wide" value={exec} onChange={e => setF(setExec)(e.target.value)}>
                  <option value="">{t('registry.allOrgs')}</option>
                  {(filters?.execs ?? []).map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              )}
            </Field>
          )}
          <label className={`st-check${overdueFilter ? ' st-check--late' : ''}`}>
            <input type="checkbox" checked={overdueFilter} onChange={e => setF(setOverdueFilter)(e.target.checked)} />
            {t('registry.onlyOverdue')}{overdueCount !== undefined ? ` · ${overdueCount}` : ''}
          </label>
        </div>
        <div className="st-filter-meta">
          <span aria-live="polite">
            {isLoading || isPlaceholderData ? t('common.loading') : <>{t('registry.foundRecords', { n: '' })}<b>{total.toLocaleString('ru-RU')}</b></>}
            {exec && (
              <label className="st-inline-check">
                <input type="checkbox" checked={includeCo} onChange={e => setF(setIncludeCo)(e.target.checked)} />
                {t('registry.includeCo')}
              </label>
            )}
          </span>
          {hasFilters && <button type="button" className="st-link" onClick={reset}>{t('common.resetFilters')}</button>}
        </div>
      </Card>

      {/* ── Таблица ── */}
      <Card className="st-card--flush">
        {canEdit && selectedIds.size > 0 && (
          <div className="st-bulkbar" role="region" aria-label={t('registry.selected', { n: selectedIds.size })}>
            <span>{t('registry.selected', { n: '' })}<b>{selectedIds.size}</b></span>
            <span className="st-bulkbar-actions">
              <button type="button" className="st-link" onClick={() => setSelectedIds(new Set())}>{t('registry.clearSelection')}</button>
              <Button variant="primary" size="sm" onClick={() => setStatusDialog({ ids: Array.from(selectedIds), selectedStatus: "", comment: "" })}>{t('registry.changeStatus')}</Button>
            </span>
          </div>
        )}

        {isLoading ? <LoadingBlock /> : error ? <ErrorBlock message={t('registry.loadError')} onRetry={() => refetch()} /> : rows.length === 0 ? (
          <EmptyBlock>
            {t('registry.empty')}
            {hasFilters && <Button size="sm" onClick={reset}>{t('common.resetFilters')}</Button>}
          </EmptyBlock>
        ) : (
          <div className={`st-table-wrap${isPlaceholderData ? ' is-refetching' : ''}`}>
            <table className="st-table st-registry-table">
              <thead>
                <tr>
                  {canEdit && (
                    <th className="col-check">
                      <input ref={selectAllRef} type="checkbox" className="st-cb" checked={allSelected} onChange={toggleSelectAll} aria-label={t('registry.selectAll')} />
                    </th>
                  )}
                  <th className="col-no">{t('registry.colNo')}</th>
                  <th>{t('registry.colText')}</th>
                  <th className="col-org">{isMio ? t('registry.region') : t('registry.colOrg')}</th>
                  <th className="col-cycle">{t('registry.colCycle')}</th>
                  <th className="col-due">{t('registry.colDue')}</th>
                  <th className="col-status">{t('registry.colStatus')}</th>
                  <th className="col-effect">{t('registry.effect')}</th>
                  <th className="col-actions"><span className="st-sr-only">{t('registry.colActions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(item => (
                  <tr key={item.id} className={selectedIds.has(item.id) ? 'is-selected' : undefined}>
                    {canEdit && (
                      <td className="col-check">
                        <input type="checkbox" className="st-cb" checked={selectedIds.has(item.id)} onChange={() => toggleSelect(item.id)} aria-label={t('registry.selectRow', { n: String(recNo(item)) })} />
                      </td>
                    )}
                    <td className="col-no"><b>{recNo(item)}</b></td>
                    <td>
                      <button type="button" className="st-rec-text st-rec-open" onClick={() => setDetailItem(item)}>{item.proposal_text || t('common.dash')}</button>
                      {item.sphere_normalized && <div className="st-rec-sub">{item.sphere_normalized}</div>}
                    </td>
                    <td className="col-org">{isMio ? (item.region || t('common.dash')) : (item.responsible_org || t('common.dash'))}</td>
                    <td className="col-cycle">{item.cycle || t('common.dash')}</td>
                    <td className="col-due">{item.due_raw || t('common.dash')}</td>
                    <td className="col-status"><StatusLabel status={item.status_normalized} overdueDays={overdueDays(item, isMio)} /></td>
                    <td className={`col-effect${item.effect ? '' : ' is-empty'}`}>
                      {item.effect ? <>
                        <span className={item.effect.kind === 'scale' ? 'st-eff st-eff--scale' : 'st-eff'}>{effLabel(item.effect)}</span>
                        {(item.effect.kinds ?? 1) > 1 && <span className="st-rec-sub">{t('registry.effMore', { n: (item.effect.kinds ?? 1) - 1 })}</span>}
                      </> : <span className="st-muted" aria-label={t('registry.effNone')}>{t('common.dash')}</span>}
                    </td>
                    <td className="col-actions">
                      {canEdit && (
                        <button type="button" className="st-icon-btn st-icon-btn--ghost st-rec-edit" onClick={() => openEdit(item)} aria-label={`${t('registry.changeStatus')}: ${recNo(item)}`} title={t('registry.changeStatus')}>
                          <Pencil size={16} aria-hidden="true" /><span className="st-rec-edit-label" aria-hidden="true">{t('registry.changeStatus')}</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!isLoading && !error && rows.length > 0 && (
          <Pager page={currentPage} pages={totalPages} onPage={p => { setPage(p); setSelectedIds(new Set()); }} />
        )}
      </Card>

      {/* ── Смена статуса (одной или нескольких записей) ── */}
      {statusDialog && (
        <Dialog
          title={statusDialog.ids.length === 1 ? t('registry.changeStatus') : t('registry.changeStatusN', { n: statusDialog.ids.length })}
          onClose={() => setStatusDialog(null)}
          footer={<>
            <Button onClick={() => setStatusDialog(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" disabled={!statusDialog.selectedStatus || statusMutation.isPending}
              onClick={() => statusMutation.mutate({ ids: statusDialog.ids, status_normalized: statusDialog.selectedStatus, comment: statusDialog.comment })}>
              {statusMutation.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </>}
        >
          <Field label={t('registry.newStatus')}>
            {id => (
              <select id={id} className="st-select" value={statusDialog.selectedStatus} onChange={e => setStatusDialog(m => m && { ...m, selectedStatus: e.target.value })}>
                <option value="">{t('registry.chooseStatus')}</option>
                {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('registry.comment')} hint={t('registry.commentHint')}>
            {(id, d) => <textarea id={id} aria-describedby={d} className="st-input" rows={3} value={statusDialog.comment} placeholder={t('registry.commentPh')} onChange={e => setStatusDialog(m => m && { ...m, comment: e.target.value })} />}
          </Field>
          {statusMutation.isError && <div className="st-msg st-msg--err" role="alert">{errText(statusMutation.error)}</div>}
        </Dialog>
      )}

      {/* ── Карточка записи ── */}
      {detailItem && di && (
        <Dialog title={t('registry.detailTitle', { n: String(recNo(di)) })} onClose={() => setDetailItem(null)} size="lg"
          footer={<>
            {canEdit && <Button onClick={() => { const it = di; setDetailItem(null); openEdit(it); }}><Pencil size={16} aria-hidden="true" /> {t('registry.changeStatus')}</Button>}
            <Button variant="primary" onClick={() => setDetailItem(null)}>{t('common.close')}</Button>
          </>}>
          <dl className="st-dl">
            <dt>{isMio ? t('registry.fMioNo') : t('registry.fNo')}</dt><dd>{recNo(di)}{isMio && di.region ? ` · ${di.region}` : ''}</dd>
            {!isMio && <><dt>{t('registry.fType')}</dt><dd>{di.record_type_normalized || t('common.dash')}</dd></>}
            <dt>{t('registry.fCycle')}</dt><dd>{di.cycle || t('common.dash')}</dd>
            <dt>{t('registry.fSphere')}</dt><dd>{di.sphere_normalized || t('common.dash')}</dd>
            <dt>{t('registry.fText')}</dt><dd className="st-dd-long">{di.proposal_text || t('common.dash')}</dd>
            <dt>{t('registry.fOrg')}</dt>
            <dd>
              {di.responsible?.primary ? <b>{di.responsible.primary}</b> : (di.responsible_org || t('common.dash'))}
              {!!di.responsible?.co?.length && <div className="st-rec-sub">{t('registry.fCo')}: {di.responsible.co.join(', ')}</div>}
            </dd>
            {!isMio && <><dt>{t('registry.fInterested')}</dt><dd className="st-dd-long">{di.interested_orgs || t('common.dash')}</dd></>}
            <dt>{t('registry.fForm')}</dt><dd className="st-dd-long">{di.completion_form || t('common.dash')}</dd>
            <dt>{t('registry.fDue')}</dt><dd>{di.due_raw || t('common.dash')}</dd>
            <dt>{t('registry.fStatus')}</dt><dd><StatusLabel status={di.status_normalized} overdueDays={overdueDays(di, isMio)} /></dd>
            {!isMio && <><dt>{t('registry.fPos2425')}</dt><dd className="st-dd-long">{di.position_2024_2025 || t('common.dash')}</dd></>}
            <dt>{t('registry.fPos2026')}</dt><dd className="st-dd-long">{di.position_2026 || t('common.dash')}</dd>
            {!isMio && <><dt>{t('registry.fAdgs')}</dt><dd className="st-dd-long">{di.adgs_position || t('common.dash')}</dd></>}
            {!isMio && <><dt>{t('registry.fCase')}</dt><dd className="st-dd-long">{di.case_text || di.case_note || t('common.dash')}</dd></>}
            <dt>{t('registry.effect')}</dt>
            <dd>
              {di.effects?.length ? (
                <ul className="st-eff-list">
                  {di.effects.map(e => (
                    <li key={e.kind}>
                      <b className={e.kind === 'scale' ? 'st-eff st-eff--scale' : 'st-eff'}>{effLabel(e)}</b>
                      {e.type && <span className="st-rec-sub">{e.type}{e.formula ? ` · ${e.formula}` : ''}</span>}
                      {e.quote && <span className="st-rec-sub st-eff-quote">{e.quote}</span>}
                    </li>
                  ))}
                </ul>
              ) : t('common.dash')}
            </dd>
          </dl>
          <section aria-labelledby="st-hist">
            <h3 className="st-h3" id="st-hist">{t('registry.history')}</h3>
            {!historyData ? <div className="st-muted">{t('common.loading')}</div> : historyData.length === 0 ? (
              <div className="st-muted">{t('registry.historyEmpty')}</div>
            ) : (
              <ul className="st-hist">
                {historyData.map(h => (
                  <li key={h.id}>
                    <span className="st-muted">{formatDate(h.changed_at)}</span>
                    <span>{h.old_status || t('common.dash')} → <b>{h.new_status || t('common.dash')}</b></span>
                    {h.comment && <span className="st-muted">{h.comment}</span>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Dialog>
      )}

      {/* ── Редактирование записи ── */}
      {editItem && (
        <Dialog title={t('registry.editTitle', { n: String(recNo(editItem)) })} onClose={() => setEditItem(null)} size="lg"
          footer={<>
            <Button onClick={() => setEditItem(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" disabled={editMutation.isPending}
              onClick={() => editMutation.mutate({ status: edit.status, deadline: edit.deadline, position2026: edit.position, adgsPosition: edit.adgs, changedBy: edit.by, comment: edit.comment })}>
              {editMutation.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </>}>
          <div className="st-form-grid">
            <Field label={t('registry.fStatus')}>
              {id => (
                <select id={id} className="st-select" value={edit.status} onChange={e => setEdit(s => ({ ...s, status: e.target.value }))}>
                  <option value="">{t('registry.chooseStatus')}</option>
                  {STATUSES.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              )}
            </Field>
            <Field label={t('registry.fDeadline')}>{id => <input id={id} className="st-input" value={edit.deadline} onChange={e => setEdit(s => ({ ...s, deadline: e.target.value }))} />}</Field>
            <Field label={t('registry.fPosition')}>{id => <input id={id} className="st-input" value={edit.position} onChange={e => setEdit(s => ({ ...s, position: e.target.value }))} />}</Field>
            <Field label={t('registry.fAdgs')}>{id => <input id={id} className="st-input" value={edit.adgs} onChange={e => setEdit(s => ({ ...s, adgs: e.target.value }))} />}</Field>
          </div>
          <Field label={t('registry.comment')}>{id => <textarea id={id} className="st-input" rows={4} value={edit.comment} onChange={e => setEdit(s => ({ ...s, comment: e.target.value }))} />}</Field>
          <Field label={t('registry.fChangedBy')}>{id => <input id={id} className="st-input" value={edit.by} placeholder={t('registry.fChangedByPh')} onChange={e => setEdit(s => ({ ...s, by: e.target.value }))} />}</Field>
          {editMutation.isError && <div className="st-msg st-msg--err" role="alert">{errText(editMutation.error)}</div>}
        </Dialog>
      )}
    </div>
  );
}
