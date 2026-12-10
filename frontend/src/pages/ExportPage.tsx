import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Database, Download, FileCheck, X } from 'lucide-react';
import type { AuthUser } from './LoginPage';
import { api } from '@/lib/api';
import { downloadWithAuth } from '@/lib/download';
import { useI18n, type TKey } from '@/i18n';
import { PageHeader, Card, CardHead, Button, Field } from '@/components/ui';
import EffectsImportCard from '@/components/effects/EffectsImportCard';

interface Meta { spheres: string[]; cycles: string[]; statuses: string[]; execs: string[] }
interface Summary {
  in_file: number; in_db: number; to_insert: number; to_update: number; unchanged: number;
  status_changes: number; status_changes_sample?: { seq_no: number; from: string | null; to: string | null }[];
  missing_in_file: number; missing_in_file_sample?: number[]; warnings: string[]; warnings_total: number;
}


async function postImport(file: File, dryRun: boolean): Promise<Summary> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch(`/api/admin/registry/import${dryRun ? '?dry_run=1' : ''}`, { method: 'POST', body: fd });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

/** Импорт и экспорт: загрузка свода в три шага (файл, проверка, подтверждение) и выгрузки в Excel. */
export default function ExportPage({ user }: { user?: AuthUser }) {
  const { t } = useI18n();
  const isAdmin = user?.role === 'admin';
  return (
    <div className="st-page">
      <PageHeader title={t('data.title')} subtitle={t('data.subtitle')} />
      <div className={isAdmin ? 'st-grid-2 st-grid-2--data' : ''}>
        {isAdmin && <ImportCard />}
        <ExportCard />
      </div>
      {isAdmin && <EffectsImportCard />}
    </div>
  );
}

function ImportCard() {
  const { t, dict } = useI18n();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Summary | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const step = result ? 3 : preview ? 2 : 1;
  const reset = () => { setFile(null); setPreview(null); setResult(null); setError(null); if (input.current) input.current.value = ''; };
  const pick = (f: File | null | undefined) => { if (!f) return; reset(); setFile(f); };

  async function check() {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const s = await postImport(file, true);
      if (s.to_insert === 0 && s.to_update === 0) setResult(t('data.noChanges', { n: s.unchanged }));
      else setPreview(s);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const s = await postImport(file, false);
      setResult(t('data.done', { ins: s.to_insert, upd: s.to_update, st: s.status_changes }));
      setPreview(null);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }

  return (
    <Card className="st-card-pad st-import">
      <CardHead title={t('data.importTitle')} subtitle={`${t('data.stepOf', { n: step })} · ${t(`data.stepHint${step}` as TKey)}`} />
      <ol className="st-steps">
        {dict.data.steps.map((s, i) => (
          <li key={s} className={i + 1 === step ? 'is-current' : i + 1 < step ? 'is-done' : ''} aria-current={i + 1 === step ? 'step' : undefined}>{i + 1} {s}</li>
        ))}
      </ol>

      {step === 1 && !file && (
        <div className={`st-drop${drag ? ' is-drag' : ''}`}
          onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f && /\.xlsx?$/i.test(f.name)) pick(f); }}>
          <Database size={24} aria-hidden="true" className="st-drop-icon" />
          <b>{t('data.drop')}</b>
          <span>{t('data.dropOr')} <button type="button" className="st-link st-link--u" onClick={() => input.current?.click()}>{t('data.dropPick')}</button> · {t('data.dropLimit')}</span>
          <input ref={input} type="file" accept=".xlsx,.xls" className="st-sr-only" tabIndex={-1} aria-hidden="true" onChange={e => pick(e.target.files?.[0])} />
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
        <dl className="st-dl st-import-sum">
          <dt>{t('data.inFile')}</dt><dd>{preview.in_file}</dd>
          <dt>{t('data.inDb')}</dt><dd>{preview.in_db}</dd>
          <dt>{t('data.toInsert')}</dt><dd><b>{preview.to_insert}</b></dd>
          <dt>{t('data.toUpdate')}</dt><dd><b>{preview.to_update}</b></dd>
          <dt>{t('data.statusChanges')}</dt><dd>{preview.status_changes}</dd>
          <dt>{t('data.unchanged')}</dt><dd>{preview.unchanged}</dd>
          {preview.missing_in_file > 0 && <><dt>{t('data.missing')}</dt><dd>{preview.missing_in_file}</dd></>}
        </dl>
      )}
      {preview && preview.warnings_total > 0 && (
        <div className="st-note"><b>{t('data.warnings', { n: preview.warnings_total })}</b>{'\n'}{preview.warnings.slice(0, 3).join('\n')}</div>
      )}

      {result && <div className="st-callout st-callout--ok" role="status">{result}</div>}
      {error && <div className="st-field-error" role="alert">{error}</div>}

      <div className="st-btn-row">
        {step === 1 && file && <Button variant="primary" disabled={busy} onClick={check}>{busy ? t('data.checking') : t('data.check')}</Button>}
        {step === 2 && <><Button disabled={busy} onClick={reset}>{t('common.cancel')}</Button><Button variant="primary" disabled={busy} onClick={apply}>{busy ? t('data.applying') : t('data.apply')}</Button></>}
        {step === 3 && <Button onClick={reset}>{t('data.again')}</Button>}
      </div>

      {step < 3 && (
        <div className="st-callout st-callout--info">
          <b>{t('data.backupNote')}</b>
          <span>{t('data.backupText')}</span>
        </div>
      )}
    </Card>
  );
}

function ExportCard() {
  const { t } = useI18n();
  const [f, setF] = useState({ cycle: '', status: '', sphere: '', responsible: '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { data: meta } = useQuery<Meta>({ queryKey: ['/api/recommendations/filters'], queryFn: () => api('/api/recommendations/filters') });
  const reg = useQuery<{ total: number }>({ queryKey: ['/api/recommendations', 'count', f], queryFn: () => api(`/api/recommendations?limit=1&${new URLSearchParams(Object.entries({ cycle: f.cycle, status: f.status, sphere: f.sphere, exec: f.responsible }).filter(([, v]) => v))}`) });
  const mio = useQuery<{ total: number }>({ queryKey: ['/api/recommendations', 'count', 'mio'], queryFn: () => api('/api/recommendations?section=mio&limit=1') });

  function download(kind: 'registry' | 'mio') {
    const p = kind === 'mio' ? new URLSearchParams({ section: 'mio' }) : new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    setBusy(kind); setError(null);
    downloadWithAuth(`/api/admin/registry/export${p.toString() ? `?${p}` : ''}`, kind === 'mio' ? 'mio_export.xlsx' : 'registry_export.xlsx')
      .catch(e => setError(t('data.downloadError', { msg: e.message })))
      .finally(() => setBusy(null));
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLSelectElement>) => setF(x => ({ ...x, [k]: e.target.value }));
  const filtered = Object.values(f).some(Boolean);

  const item = (kind: 'registry' | 'mio', label: string, n?: number) => (
    <button type="button" className="st-export-item" onClick={() => download(kind)} disabled={!!busy}>
      <span><b>{label}</b>{n != null && <> · {t('data.exportCount', { n })}</>}</span>
      <span className="st-muted">{busy === kind ? t('data.exporting') : <><Download size={14} aria-hidden="true" /> .xlsx</>}</span>
    </button>
  );

  return (
    <Card className="st-card-pad st-export">
      <CardHead title={t('data.exportTitle')} subtitle={t('data.exportSub')} />
      <div className="st-form-grid">
        <Field label={t('data.cycle')}>{id => <select id={id} className="st-select" value={f.cycle} onChange={set('cycle')}><option value="">{t('data.allCycles')}</option>{(meta?.cycles ?? []).map(v => <option key={v} value={v}>{t('data.cycleN', { n: v })}</option>)}</select>}</Field>
        <Field label={t('data.status')}>{id => <select id={id} className="st-select" value={f.status} onChange={set('status')}><option value="">{t('data.allStatuses')}</option>{(meta?.statuses ?? []).map(v => <option key={v} value={v}>{v}</option>)}</select>}</Field>
        <Field label={t('data.sphere')}>{id => <select id={id} className="st-select" value={f.sphere} onChange={set('sphere')}><option value="">{t('data.allSpheres')}</option>{(meta?.spheres ?? []).map(v => <option key={v} value={v}>{v}</option>)}</select>}</Field>
        <Field label={t('data.exec')}>{id => <select id={id} className="st-select" value={f.responsible} onChange={set('responsible')}><option value="">{t('data.allExecs')}</option>{(meta?.execs ?? []).map(v => <option key={v} value={v}>{v}</option>)}</select>}</Field>
      </div>
      {filtered && <div><button type="button" className="st-link" onClick={() => setF({ cycle: '', status: '', sphere: '', responsible: '' })}>{t('common.resetFilters')}</button></div>}
      <div className="st-export-list">
        {item('registry', t('data.exportRegistry'), reg.data?.total)}
        {item('mio', t('data.exportMio'), mio.data?.total)}
      </div>
      {error && <div className="st-field-error" role="alert">{error}</div>}
    </Card>
  );
}
