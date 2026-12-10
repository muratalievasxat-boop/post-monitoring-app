import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useI18n, formatLongDate } from "@/i18n";
import { PageHeader, Card, Field, StatusLabel, LoadingBlock, ErrorBlock, EmptyBlock } from "@/components/ui";

interface HistoryItem {
  id: number;
  record_id: number;
  old_status: string | null;
  new_status: string | null;
  comment: string | null;
  changed_at: string;
}

const PERIODS = { p7: 7, p30: 30, p90: 90, pAll: 0 } as const;
type Period = keyof typeof PERIODS;

function dayKey(d: Date) { return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; }
function hhmm(d: Date) { return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; }

/** История изменений: журнал смен статусов реестра, сгруппированный по дням. */
export default function UpdatePage({ onOpenRecord }: { onOpenRecord?: (recordId: number) => void }) {
  const { t, dict } = useI18n();
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<Period>("p30");
  const [newStatus, setNewStatus] = useState("");

  const { data, isLoading, error, refetch } = useQuery<HistoryItem[]>({
    queryKey: ["/api/status-history/recent"],
    queryFn: () => apiRequest("GET", "/api/status-history/recent").then(r => r.json()),
    refetchInterval: 30_000,
  });
  const all = data ?? [];

  const statuses = useMemo(() => Array.from(new Set(all.map(h => h.new_status).filter(Boolean) as string[])).sort(), [all]);
  const items = useMemo(() => {
    const days = PERIODS[period];
    const from = days ? Date.now() - days * 86_400_000 : 0;
    const q = search.trim().toLowerCase();
    return all.filter(h =>
      new Date(h.changed_at).getTime() >= from &&
      (!newStatus || h.new_status === newStatus) &&
      (!q || String(h.record_id).includes(q) || (h.comment ?? "").toLowerCase().includes(q)));
  }, [all, period, newStatus, search]);

  const groups = useMemo(() => {
    const out: { key: string; label: string; rows: HistoryItem[] }[] = [];
    for (const h of items) {
      const d = new Date(h.changed_at);
      const k = dayKey(d);
      const last = out[out.length - 1];
      if (last && last.key === k) last.rows.push(h);
      else out.push({ key: k, label: formatLongDate(d, dict), rows: [h] });
    }
    return out;
  }, [items, dict]);

  return (
    <div className="st-page">
      <PageHeader title={t("history.title")} subtitle={t("history.subtitle")} />

      <Card className="st-filters">
        <div className="st-filter-row">
          <Field label={t("history.search")} hideLabel>
            {id => <input id={id} type="search" className="st-input" value={search} placeholder={t("history.search")} onChange={e => setSearch(e.target.value)} />}
          </Field>
          <Field label={t("history.period")} hideLabel>
            {id => (
              <select id={id} className="st-select st-select--auto" value={period} onChange={e => setPeriod(e.target.value as Period)}>
                {(Object.keys(PERIODS) as Period[]).map(p => <option key={p} value={p}>{t(`history.${p}`)}</option>)}
              </select>
            )}
          </Field>
          <Field label={t("history.newStatus")} hideLabel>
            {id => (
              <select id={id} className="st-select st-select--auto" value={newStatus} onChange={e => setNewStatus(e.target.value)}>
                <option value="">{t("history.anyStatus")}</option>
                {statuses.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
            )}
          </Field>
        </div>
        <div className="st-filter-meta">
          <span aria-live="polite">{t("history.count", { n: "" })}<b>{items.length}</b></span>
          {all.length >= 100 && <span>{t("history.limitNote", { n: all.length })}</span>}
        </div>
      </Card>

      <Card className="st-card--flush">
        {isLoading ? <LoadingBlock /> : error ? <ErrorBlock onRetry={() => refetch()} /> : items.length === 0 ? (
          <EmptyBlock>{all.length ? t("history.empty") : t("history.emptyAll")}</EmptyBlock>
        ) : (
          <div className="st-table-wrap">
            <table className="st-table st-hist-table">
              <thead>
                <tr>
                  <th scope="col" className="col-time">{t("history.colTime")}</th>
                  <th scope="col" className="col-rec">{t("history.colRecord")}</th>
                  <th scope="col">{t("history.colChange")}</th>
                  <th scope="col">{t("history.colComment")}</th>
                </tr>
              </thead>
              {groups.map(g => (
                <tbody key={g.key}>
                  <tr className="st-day-row"><th colSpan={4} scope="rowgroup">{g.label}</th></tr>
                  {g.rows.map(h => (
                    <tr key={h.id}>
                      <td className="col-time">{hhmm(new Date(h.changed_at))}</td>
                      <td className="col-rec">
                        {onOpenRecord
                          ? <button type="button" className="st-link" onClick={() => onOpenRecord(h.record_id)} aria-label={`${t("history.openRecord")}: ${h.record_id}`}>{t("history.record", { n: h.record_id })}</button>
                          : <b>{t("history.record", { n: h.record_id })}</b>}
                      </td>
                      <td>
                        <span className="st-change">
                          <StatusLabel status={h.old_status} />
                          <span aria-hidden="true">→</span>
                          <StatusLabel status={h.new_status} />
                        </span>
                      </td>
                      <td className="st-muted">{h.comment || t("common.dash")}</td>
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
