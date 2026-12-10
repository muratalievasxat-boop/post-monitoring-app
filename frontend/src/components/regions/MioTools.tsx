// Служебные операции раздела «Регионы» (только администратор): перенос из реестра,
// проверка дублей, загрузка планов МИО. Логика и запросы прежние, меняется только вид.
import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { FileSpreadsheet, Undo2 } from 'lucide-react';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { downloadWithAuth } from '@/lib/download';
import { useI18n, formatDate } from '@/i18n';
import { Button, Dialog, Field, LoadingBlock } from '@/components/ui';

const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${formatDate(d)}, ${p(d.getHours())}:${p(d.getMinutes())}`;
};

function invalidate(keys: string[]) { for (const k of keys) queryClient.invalidateQueries({ queryKey: [k] }); }

/** Кнопка отмены с подтверждением в той же строке. */
function UndoButton({ label, disabled, onConfirm }: { label: string; disabled?: boolean; onConfirm: () => void }) {
  const { t } = useI18n();
  const [ask, setAsk] = useState(false);
  if (!ask) return <Button size="sm" disabled={disabled} onClick={() => setAsk(true)} aria-label={label}><Undo2 size={14} aria-hidden="true" />{t('regions.tools.undo')}</Button>;
  return (
    <span className="st-confirm-btns">
      <Button size="sm" variant="danger" onClick={() => { setAsk(false); onConfirm(); }}>{t('common.confirm')}</Button>
      <Button size="sm" onClick={() => setAsk(false)}>{t('common.cancel')}</Button>
    </span>
  );
}

function Msg({ kind, children }: { kind: 'ok' | 'warn' | 'err' | 'info'; children: React.ReactNode }) {
  return <div className={`st-msg st-msg--${kind}`} role={kind === 'err' ? 'alert' : 'status'}>{children}</div>;
}

// ─── перенос из реестра ──────────────────────────────────────────────────────

interface Candidate { responsible_org: string; count: number; cycles: string[]; region: string | null }
interface Preview { count: number; items: { id: number; seq_no: number | null; cycle: string; sphere: string; proposal_text: string; due_raw: string; status: string }[] }
interface Transfer { id: number; created_at: string; created_by: string | null; responsible_org: string; region: string; count: number; undone_at: string | null }

export function TransferDialog({ regions, onClose }: { regions: string[]; onClose: () => void }) {
  const { t } = useI18n();
  const [org, setOrg] = useState('');
  const [region, setRegion] = useState('');
  const [done, setDone] = useState<string | null>(null);

  const { data: candidates = [], isLoading } = useQuery<Candidate[]>({ queryKey: ['/api/mio/transfer/candidates'], queryFn: () => apiRequest('GET', '/api/mio/transfer/candidates').then(r => r.json()) });
  const { data: transfers = [] } = useQuery<Transfer[]>({ queryKey: ['/api/mio/transfers'], queryFn: () => apiRequest('GET', '/api/mio/transfers').then(r => r.json()) });
  const { data: preview, isFetching: previewLoading } = useQuery<Preview>({
    queryKey: ['/api/mio/transfer/preview', org, region],
    queryFn: () => apiRequest('POST', '/api/mio/transfer?dry_run=1', { responsible_org: org, region }).then(r => r.json()),
    enabled: !!org && !!region,
  });
  const refresh = () => invalidate(['/api/mio/summary', '/api/mio/transfers', '/api/mio/transfer/candidates', '/api/recommendations', '/api/recommendations/filters', '/api/dashboard/summary']);
  const apply = useMutation({
    mutationFn: () => apiRequest('POST', '/api/mio/transfer', { responsible_org: org, region }).then(r => r.json()),
    onSuccess: (r: { count: number }) => { setDone(t('regions.tools.moved', { n: r.count })); setOrg(''); setRegion(''); refresh(); },
  });
  const undo = useMutation({
    mutationFn: (id: number) => apiRequest('POST', `/api/mio/transfers/${id}/undo`).then(r => r.json()),
    onSuccess: (r: { returned: number }) => { setDone(t('regions.tools.returned', { n: r.returned })); refresh(); },
  });
  const err = (apply.error || undo.error) as Error | null;

  return (
    <Dialog title={t('regions.tools.transferTitle')} onClose={onClose} size="lg" footer={<Button onClick={onClose}>{t('common.close')}</Button>}>
      <div className="st-tools">
        <p className="st-dialog-text">{t('regions.tools.transferSub')}</p>
        {done && <Msg kind="ok">{done}</Msg>}
        {err && <Msg kind="err">{err.message}</Msg>}

        <section className="st-sec">
          <h3 className="st-h">{t('regions.tools.transferStep1')}</h3>
          {isLoading ? <LoadingBlock /> : candidates.length === 0 ? <p className="st-muted">{t('regions.tools.noCandidates')}</p> : (
            <div className="st-table-wrap st-tools-box">
              <table className="st-table">
                <thead><tr><th scope="col">{t('regions.tools.colOrg')}</th><th scope="col" className="num">{t('regions.tools.count')}</th><th scope="col">{t('regions.tools.colCycles')}</th><th scope="col">{t('regions.tools.colRegion')}</th><th scope="col"><span className="st-sr-only">{t('common.select')}</span></th></tr></thead>
                <tbody>
                  {candidates.map(c => (
                    <tr key={c.responsible_org} className={org === c.responsible_org ? 'is-selected' : undefined}>
                      <td>{c.responsible_org}</td>
                      <td className="num">{c.count}</td>
                      <td>{c.cycles.filter(Boolean).join(', ')}</td>
                      <td className={c.region ? undefined : 'st-muted'}>{c.region ?? t('regions.tools.undefinedRegion')}</td>
                      <td className="num"><Button size="sm" onClick={() => { setOrg(c.responsible_org); setRegion(c.region ?? ''); setDone(null); }}>{t('common.select')}</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {org && (
          <section className="st-sec">
            <h3 className="st-h">{t('regions.tools.transferStep2')}</h3>
            <div className="st-tools-row">
              <span>«{org}» →</span>
              <Field label={t('regions.tools.pickRegion')} hideLabel>
                {id => (
                  <select id={id} className="st-select" value={region} onChange={e => setRegion(e.target.value)}>
                    <option value="">{t('regions.tools.pickRegion')}</option>
                    {regions.map(r => <option key={r} value={r}>{r}</option>)}
                  </select>
                )}
              </Field>
              {preview && <b>{t('regions.tools.willMove', { n: preview.count })}</b>}
              <span className="st-grow" />
              <Button variant="primary" disabled={!region || !preview?.count || apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? t('regions.tools.moving') : t('regions.tools.move')}</Button>
            </div>
            {previewLoading ? <LoadingBlock /> : preview && (
              <div className="st-table-wrap st-tools-box">
                <table className="st-table">
                  <thead><tr><th scope="col">{t('regions.tools.colNo')}</th><th scope="col">{t('regions.tools.colCycle')}</th><th scope="col">{t('regions.tools.colSphere')}</th><th scope="col">{t('regions.tools.colText')}</th><th scope="col">{t('regions.tools.colStatus')}</th></tr></thead>
                  <tbody>{preview.items.map(i => <tr key={i.id}><td>{i.seq_no ?? i.id}</td><td>{i.cycle}</td><td>{i.sphere}</td><td>{i.proposal_text}</td><td>{i.status}</td></tr>)}</tbody>
                </table>
              </div>
            )}
          </section>
        )}

        {transfers.length > 0 && (
          <section className="st-sec">
            <h3 className="st-h">{t('regions.tools.transferLog')}</h3>
            <div className="st-table-wrap">
              <table className="st-table">
                <thead><tr><th scope="col">{t('regions.tools.when')}</th><th scope="col">{t('regions.tools.colOrg')}</th><th scope="col" className="num">{t('regions.tools.count')}</th><th scope="col">{t('regions.tools.who')}</th><th scope="col"><span className="st-sr-only">{t('regions.tools.undo')}</span></th></tr></thead>
                <tbody>
                  {transfers.map(x => (
                    <tr key={x.id}>
                      <td className="st-nowrap">{fmtWhen(x.created_at)}</td>
                      <td>{x.responsible_org} → {x.region}</td>
                      <td className="num">{x.count}</td>
                      <td>{x.created_by ?? t('common.dash')}</td>
                      <td className="num">{x.undone_at ? <span className="st-muted">{t('regions.tools.undone')}</span> : <UndoButton label={`${t('regions.tools.undo')}: ${fmtWhen(x.created_at)}`} disabled={undo.isPending} onConfirm={() => undo.mutate(x.id)} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </Dialog>
  );
}

// ─── дубли ───────────────────────────────────────────────────────────────────

interface DedupeItem { region: string; score: number; keep: { id: number; seq_no: number | null; status: string; text: string }; archive: { id: number; mio_no: number; status: string; text: string } }
interface DedupePreview { pairs: number; by_region: { region: string; count: number }[]; items: DedupeItem[] }
interface Merge { id: number; created_at: string; created_by: string | null; region: string | null; count: number; undone_at: string | null }

export function DedupeDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [done, setDone] = useState<string | null>(null);
  const { data: preview, isFetching } = useQuery<DedupePreview>({ queryKey: ['/api/mio/dedupe/preview'], queryFn: () => apiRequest('POST', '/api/mio/dedupe?dry_run=1').then(r => r.json()) });
  const { data: merges = [] } = useQuery<Merge[]>({ queryKey: ['/api/mio/merges'], queryFn: () => apiRequest('GET', '/api/mio/merges').then(r => r.json()) });
  const refresh = () => invalidate(['/api/mio/summary', '/api/mio/dedupe/preview', '/api/mio/merges', '/api/recommendations', '/api/recommendations/filters']);
  const apply = useMutation({
    mutationFn: () => apiRequest('POST', '/api/mio/dedupe').then(r => r.json()),
    onSuccess: (r: { pairs: number }) => { setDone(t('regions.tools.merged', { n: r.pairs })); refresh(); },
  });
  const undo = useMutation({
    mutationFn: (id: number) => apiRequest('POST', `/api/mio/merges/${id}/undo`).then(r => r.json()),
    onSuccess: (r: { returned: number }) => { setDone(t('regions.tools.mergeUndone', { n: r.returned })); refresh(); },
  });
  const err = (apply.error || undo.error) as Error | null;
  const st = (s: string) => s || t('regions.tools.noStatus');

  return (
    <Dialog title={t('regions.tools.dedupeTitle')} onClose={onClose} size="lg"
      footer={<>
        <Button onClick={onClose}>{t('common.close')}</Button>
        {preview && preview.pairs > 0 && !isFetching && <Button variant="primary" disabled={apply.isPending} onClick={() => apply.mutate()}>{apply.isPending ? t('regions.tools.merging') : t('regions.tools.merge', { n: preview.pairs })}</Button>}
      </>}>
      <div className="st-tools">
        <p className="st-dialog-text">{t('regions.tools.dedupeSub')}</p>
        {done && <Msg kind="ok">{done}</Msg>}
        {err && <Msg kind="err">{err.message}</Msg>}
        {isFetching ? <LoadingBlock /> : preview && (preview.pairs === 0 ? <p className="st-dialog-text">{t('regions.tools.dedupeNone')}</p> : (
          <>
            <p className="st-dialog-text"><b>{t('regions.tools.dedupeFound', { n: preview.pairs })}</b> ({preview.by_region.map(r => `${r.region}: ${r.count}`).join('; ')})</p>
            <div className="st-table-wrap st-tools-box st-tools-box--tall">
              <table className="st-table">
                <thead><tr><th scope="col" className="num">{t('regions.tools.colScore')}</th><th scope="col">{t('regions.tools.colKeep')}</th><th scope="col">{t('regions.tools.colArchive')}</th></tr></thead>
                <tbody>
                  {preview.items.map(i => (
                    <tr key={i.archive.id}>
                      <td className="num">{i.score}%</td>
                      <td>{i.keep.seq_no ? `${t('regions.tools.seqNo', { n: i.keep.seq_no })} · ` : ''}<b>{st(i.keep.status)}</b><br />{i.keep.text}</td>
                      <td>{t('regions.tools.mioNo', { n: i.archive.mio_no })} · <b>{st(i.archive.status)}</b><br />{i.archive.text}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ))}
        {merges.length > 0 && (
          <section className="st-sec">
            <h3 className="st-h">{t('regions.tools.mergeLog')}</h3>
            <div className="st-table-wrap">
              <table className="st-table">
                <thead><tr><th scope="col">{t('regions.tools.when')}</th><th scope="col">{t('regions.tools.colRegion')}</th><th scope="col" className="num">{t('regions.tools.pairs')}</th><th scope="col">{t('regions.tools.who')}</th><th scope="col"><span className="st-sr-only">{t('regions.tools.undo')}</span></th></tr></thead>
                <tbody>
                  {merges.map(m => (
                    <tr key={m.id}>
                      <td className="st-nowrap">{fmtWhen(m.created_at)}</td>
                      <td>{m.region ?? t('regions.tools.allRegions')}</td>
                      <td className="num">{m.count}</td>
                      <td>{m.created_by ?? t('common.dash')}</td>
                      <td className="num">{m.undone_at ? <span className="st-muted">{t('regions.tools.undone')}</span> : <UndoButton label={`${t('regions.tools.undo')}: ${fmtWhen(m.created_at)}`} disabled={undo.isPending} onConfirm={() => undo.mutate(m.id)} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </Dialog>
  );
}

// ─── загрузка планов ─────────────────────────────────────────────────────────

interface ImportSummary {
  regions: { region: string; in_file: number; in_region: number; to_insert: number; to_update: number; unchanged: number; status_changes: number }[];
  sheet: string; columns: Record<string, boolean>;
  in_file: number; in_region: number; to_insert: number; to_update: number; unchanged: number; not_in_file: number; fuzzy_matches?: number;
  status_changes: number; text_changes: number; text_changes_sample: { mio_no: number; from: string; to: string }[];
  detected_region: string | null;
  sample: { region: string; mio_no: number; sphere: string; proposal_text: string; due_raw: string; status: string }[];
  warnings: string[]; warnings_total: number;
}

async function postImport(file: File, region: string, dryRun: boolean): Promise<ImportSummary> {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('region', region);
  const res = await fetch(`/api/mio/import${dryRun ? '?dry_run=1' : ''}`, { method: 'POST', body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export function ImportPlansDialog({ regions, initialRegion, onClose }: { regions: string[]; initialRegion: string; onClose: () => void }) {
  const { t } = useI18n();
  const [region, setRegion] = useState(initialRegion);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportSummary | null>(null);
  const [result, setResult] = useState<ImportSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function check(f = file, r = region) {
    setPreview(null); setResult(null); setErr('');
    if (!f) return;
    setBusy(true);
    try { setPreview(await postImport(f, r, true)); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  async function apply() {
    if (!file) return;
    setBusy(true); setErr('');
    try { setResult(await postImport(file, region, false)); setPreview(null); invalidate(['/api/mio/summary', '/api/recommendations', '/api/recommendations/filters']); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const mismatch = region && preview?.detected_region && preview.detected_region !== region;
  const missingCols = preview ? Object.entries(preview.columns).filter(([, v]) => !v).map(([k]) => k) : [];
  const canApply = !!preview && preview.to_insert + preview.to_update > 0;
  const stats: [string, number][] = preview ? [
    [t('regions.tools.inFile'), preview.in_file], [t('regions.tools.inRegion'), preview.in_region], [t('regions.tools.toInsert'), preview.to_insert],
    [t('regions.tools.toUpdate'), preview.to_update], [t('regions.tools.unchanged'), preview.unchanged], [t('regions.tools.statusChanges'), preview.status_changes],
    [t('regions.tools.notInFile'), preview.not_in_file],
  ] : [];

  return (
    <Dialog title={t('regions.tools.importTitle')} onClose={onClose} size="lg"
      footer={<>
        <Button onClick={onClose}>{t('common.close')}</Button>
        {preview && <Button variant="primary" disabled={busy || !canApply} onClick={apply}>{region ? t('regions.tools.loadInto', { region }) : t('regions.tools.loadMany', { n: preview.regions.length })}</Button>}
      </>}>
      <div className="st-tools">
        <p className="st-dialog-text">{t('regions.tools.importSub')}</p>
        <div className="st-tools-row">
          <Field label={t('regions.tools.colRegion')}>
            {id => (
              <select id={id} className="st-select" value={region} onChange={e => { setRegion(e.target.value); check(file, e.target.value); }}>
                <option value="">{t('regions.tools.regionByFile')}</option>
                {regions.map(r => <option key={r} value={r}>{r}</option>)}
              </select>
            )}
          </Field>
          <Field label={t('regions.tools.file')}>
            {id => <input id={id} type="file" accept=".xlsx" className="st-file" onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); check(f, region); }} />}
          </Field>
          <span className="st-grow" />
          <Button onClick={() => downloadWithAuth('/api/mio/template', 'Шаблон плана МИО.xlsx').catch(e => setErr((e as Error).message))}>
            <FileSpreadsheet size={16} aria-hidden="true" />{t('regions.tools.template')}
          </Button>
        </div>

        {busy && <LoadingBlock />}
        {err && <Msg kind="err">{err}</Msg>}
        {result && <Msg kind="ok">{t('regions.tools.loaded', { ins: result.to_insert, upd: result.to_update, same: result.unchanged })}</Msg>}

        {preview && (
          <>
            {mismatch && <Msg kind="warn">{t('regions.tools.mismatch', { detected: preview.detected_region ?? '', region })}</Msg>}
            {preview.text_changes > 0 && (
              <Msg kind="warn">
                {t('regions.tools.textChanges', { n: preview.text_changes })}
                {preview.text_changes_sample.slice(0, 3).map(x => <div key={x.mio_no} className="st-msg-sub">{t('regions.tools.mioNo', { n: x.mio_no })}: «{x.from.slice(0, 80)}» → «{x.to.slice(0, 80)}»</div>)}
              </Msg>
            )}
            {(preview.fuzzy_matches ?? 0) > 0 && <Msg kind="info">{t('regions.tools.fuzzy', { n: preview.fuzzy_matches ?? 0 })}</Msg>}
            <div className="st-tools-stats">
              {stats.map(([k, v]) => <div key={k} className="st-kpi"><div className="st-label">{k}</div><div className="st-kpi-value st-kpi-value--sm">{v}</div></div>)}
            </div>
            {preview.regions.length > 1 && (
              <div className="st-table-wrap st-tools-box">
                <table className="st-table">
                  <thead><tr><th scope="col">{t('regions.tools.colRegion')}</th><th scope="col" className="num">{t('regions.tools.inFile')}</th><th scope="col" className="num">{t('regions.tools.colNow')}</th><th scope="col" className="num">{t('regions.tools.toInsert')}</th><th scope="col" className="num">{t('regions.tools.toUpdate')}</th><th scope="col" className="num">{t('regions.tools.unchanged')}</th><th scope="col" className="num">{t('regions.tools.statusChanges')}</th></tr></thead>
                  <tbody>{preview.regions.map(r => <tr key={r.region}><td>{r.region}</td><td className="num">{r.in_file}</td><td className="num">{r.in_region}</td><td className="num">{r.to_insert}</td><td className="num">{r.to_update}</td><td className="num">{r.unchanged}</td><td className="num">{r.status_changes}</td></tr>)}</tbody>
                </table>
              </div>
            )}
            {missingCols.length > 0 && <p className="st-muted">{t('regions.tools.missingCols', { list: missingCols.join(', ') })}</p>}
            {preview.warnings_total > 0 && (
              <details className="st-details">
                <summary>{t('regions.tools.skipped', { n: preview.warnings_total })}</summary>
                {preview.warnings.map(w => <div key={w}>{w}</div>)}
              </details>
            )}
            <section className="st-sec">
              <h3 className="st-h">{t('regions.tools.firstRows')}</h3>
              <div className="st-table-wrap">
                <table className="st-table">
                  <thead><tr><th scope="col">{t('regions.tools.colRegion')}</th><th scope="col">{t('regions.tools.colNo')}</th><th scope="col">{t('regions.tools.colSphere')}</th><th scope="col">{t('regions.tools.colText')}</th><th scope="col">{t('regions.tools.colDue')}</th><th scope="col">{t('regions.tools.colStatus')}</th></tr></thead>
                  <tbody>{preview.sample.map(r => <tr key={`${r.region}-${r.mio_no}`}><td>{r.region}</td><td>{r.mio_no}</td><td>{r.sphere || t('common.dash')}</td><td>{r.proposal_text}</td><td>{r.due_raw || t('common.dash')}</td><td>{r.status || t('common.dash')}</td></tr>)}</tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </div>
    </Dialog>
  );
}
