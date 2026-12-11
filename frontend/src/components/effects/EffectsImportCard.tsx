// Загрузка файла эффектов (раздел «Импорт и экспорт», только admin): файл, проверка, загрузка,
// журнал загрузок с отменой последней. Образец: импорт реестра в ExportPage.
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FileCheck, TrendingUp, X } from 'lucide-react';
import { useI18n, type TKey } from '@/i18n';
import { Card, CardHead, Button } from '@/components/ui';
import { useMoney } from '@/components/overview/EffectsBlocks';
import EffectsReconcile, { type Reconcile } from './EffectsReconcile';

interface Part { value: number; n: number }
interface Summary {
  file_name: string; rows: number;
  center: { rows: number; recs: number; found: number; with_effect: number; with_sum: number };
  mio: { rows: number; recs: number; with_effect: number };
  kinds: Record<string, { done: Part; work: Part }>;
  current: { rows: number } | null;
  reconcile?: Reconcile;
}
interface ImportRow {
  id: number; created_at: string; created_by: string | null; file_name: string | null; rows_count: number;
  has_backup: boolean; undone_at: string | null; undone_by: string | null; can_undo: boolean;
}

const KINDS = ['budget_year', 'budget_once', 'staff', 'visits', 'term', 'docs', 'citizen_time', 'staff_time', 'reports'] as const;
const nf = (n: number, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d });

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data as T;
}
function postEffects(file: File, dryRun: boolean) {
  const fd = new FormData();
  fd.append('file', file);
  return call<Summary>(`/api/admin/registry/effects${dryRun ? '?dry_run=1' : ''}`, { method: 'POST', body: fd });
}

export default function EffectsImportCard() {
  const { t, dict } = useI18n();
  const money = useMoney();
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Summary | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [current, setCurrent] = useState<Reconcile | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const journalQ = useQuery<ImportRow[]>({
    queryKey: ['/api/admin/registry/effects/imports'],
    queryFn: () => call<ImportRow[]>('/api/admin/registry/effects/imports'),
  });

  const step = result ? 3 : preview ? 2 : 1;
  const reset = () => { setFile(null); setPreview(null); setResult(null); setError(null); if (input.current) input.current.value = ''; };
  const pick = (f: File | null | undefined) => { if (!f) return; reset(); setFile(f); };
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['/api/admin/registry/effects/imports'] });
    qc.invalidateQueries({ predicate: q => String(q.queryKey[0]).startsWith('/api/dashboard/effects') });
  };

  async function check() {
    if (!file) return;
    setBusy(true); setError(null);
    try { setPreview(await postEffects(file, true)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const s = await postEffects(file, false);
      setResult(t('data.fxDone', { n: nf(s.rows), recs: nf(s.center.recs) }));
      setPreview(null);
      refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function undo(id: number) {
    setBusy(true); setError(null);
    try {
      await call(`/api/admin/registry/effects/imports/${id}/undo`, { method: 'POST' });
      setResult(t('data.fxUndone'));
      refresh();
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  async function reconcile() {
    setBusy(true); setError(null);
    try {
      const r = await call<{ reconcile: Reconcile | null }>('/api/admin/registry/effects/reconcile');
      if (r.reconcile) setCurrent(r.reconcile); else setError(t('data.rcEmpty'));
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  const fmtKind = (k: string, p: Part) => {
    if (!p.n) return '—';
    if (k === 'budget_year' || k === 'budget_once') { const [v, u] = money(p.value); return `${v} ${u}`; }
    if (k === 'term') return t('data.fxServices', { n: nf(p.n) });
    return nf(p.value);
  };
  const date = (s: string) => new Date(s).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const journal = journalQ.data ?? [];

  return (
    <Card className="st-card-pad st-import st-fx-import">
      <CardHead title={t('data.fxTitle')} subtitle={`${t('data.stepOf', { n: step })} · ${t(`data.fxHint${step}` as TKey)}`} />
      <ol className="st-steps">
        {dict.data.fxSteps.map((s, i) => (
          <li key={s} className={i + 1 === step ? 'is-current' : i + 1 < step ? 'is-done' : ''} aria-current={i + 1 === step ? 'step' : undefined}>{i + 1} {s}</li>
        ))}
      </ol>

      {step === 1 && !file && (
        <div className={`st-drop${drag ? ' is-drag' : ''}`}
          onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f && /\.xlsx$/i.test(f.name)) pick(f); }}>
          <TrendingUp size={24} aria-hidden="true" className="st-drop-icon" />
          <b>{t('data.fxDrop')}</b>
          <span>{t('data.dropOr')} <button type="button" className="st-link st-link--u" onClick={() => input.current?.click()}>{t('data.dropPick')}</button> · {t('data.fxDropLimit')}</span>
          <input ref={input} type="file" accept=".xlsx" className="st-sr-only" tabIndex={-1} aria-hidden="true" onChange={e => pick(e.target.files?.[0])} />
        </div>
      )}

      {file && step < 3 && (
        <div className="st-file-chip">
          <FileCheck size={18} aria-hidden="true" />
          <span className="st-file-chip-name">{file.name}</span>
          <span className="st-muted">{file.size < 1024 * 1024 ? t('data.kb', { n: Math.max(1, Math.round(file.size / 1024)) }) : t('data.mb', { n: (file.size / 1024 / 1024).toFixed(1) })}</span>
          <button type="button" className="st-icon-btn st-icon-btn--ghost" onClick={reset} aria-label={t('data.fileRemove')} disabled={busy}><X size={16} aria-hidden="true" /></button>
        </div>
      )}

      {preview && (
        <>
          <dl className="st-dl st-import-sum">
            <dt>{t('data.fxRows')}</dt><dd><b>{nf(preview.rows)}</b></dd>
            <dt>{t('data.fxCenterRecs')}</dt><dd>{nf(preview.center.recs)}</dd>
            <dt>{t('data.fxFound')}</dt><dd>{nf(preview.center.found)}</dd>
            <dt>{t('data.fxCenterWith')}</dt><dd><b>{nf(preview.center.with_effect)}</b></dd>
            <dt>{t('data.fxCenterSum')}</dt><dd>{nf(preview.center.with_sum)}</dd>
            {preview.mio.recs > 0 && <><dt>{t('data.fxMio')}</dt><dd>{t('data.fxMioVal', { n: nf(preview.mio.with_effect), recs: nf(preview.mio.recs) })}</dd></>}
            <dt>{t('data.fxCurrent')}</dt><dd>{preview.current ? t('data.fxCurrentRows', { n: nf(preview.current.rows) }) : t('data.fxCurrentNone')}</dd>
          </dl>
          <table className="st-fx-imp-tbl">
            <caption>{t('data.fxKindsCaption')}</caption>
            <thead><tr><th scope="col">{t('data.fxKind')}</th><th scope="col">{t('data.fxDone2')}</th><th scope="col">{t('data.fxWork')}</th></tr></thead>
            <tbody>
              {KINDS.filter(k => preview.kinds[k] && preview.kinds[k].done.n + preview.kinds[k].work.n > 0).map(k => (
                <tr key={k}>
                  <th scope="row">{k === 'budget_year' || k === 'budget_once' ? `${t(`effects.k_${k}`)}, ${t(`effects.s_${k}`)}` : t(`effects.kn_${k}` as TKey)}</th>
                  <td>{fmtKind(k, preview.kinds[k].done)}</td>
                  <td>{fmtKind(k, preview.kinds[k].work)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {preview.reconcile && <EffectsReconcile data={preview.reconcile} />}
        </>
      )}

      {result && <div className="st-callout st-callout--ok" role="status">{result}</div>}
      {error && <div className="st-field-error" role="alert">{error}</div>}

      <div className="st-btn-row">
        {step === 1 && file && <Button variant="primary" disabled={busy} onClick={check}>{busy ? t('data.checking') : t('data.check')}</Button>}
        {step === 2 && <><Button disabled={busy} onClick={reset}>{t('common.cancel')}</Button><Button variant="primary" disabled={busy} onClick={apply}>{busy ? t('data.applying') : t('data.fxApply')}</Button></>}
        {step === 3 && <Button onClick={reset}>{t('data.again')}</Button>}
      </div>

      {step < 3 && (
        <div className="st-callout st-callout--info">
          <b>{t('data.backupNote')}</b>
          <span>{t('data.fxBackupText')}</span>
        </div>
      )}

      {step === 1 && !file && (
        <div className="st-fx-rec-now">
          <Button size="sm" disabled={busy} onClick={reconcile}>{t('data.rcCheckNow')}</Button>
          {current && <EffectsReconcile data={current} />}
        </div>
      )}

      {journal.length > 0 && (
        <div className="st-fx-journal">
          <div className="st-label">{t('data.fxJournal')}</div>
          <ul>
            {journal.slice(0, 5).map(j => (
              <li key={j.id} className={j.undone_at ? 'is-undone' : undefined}>
                <span className="st-fx-journal-t">
                  <b>{j.file_name ?? t('data.fxNoName')}</b>
                  <span className="st-muted">{date(j.created_at)}{j.created_by ? ` · ${j.created_by}` : ''} · {t('data.fxCurrentRows', { n: nf(j.rows_count) })}</span>
                  {j.undone_at && <span className="st-muted">{t('data.fxUndoneAt', { at: date(j.undone_at) })}</span>}
                </span>
                {j.can_undo && <Button size="sm" disabled={busy} onClick={() => undo(j.id)}>{t(j.has_backup ? 'data.fxUndo' : 'data.fxUndoFirst')}</Button>}
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
