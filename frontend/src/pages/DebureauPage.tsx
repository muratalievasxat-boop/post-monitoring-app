import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { ListChecks, CheckCircle2, Loader, AlertTriangle, HelpCircle, ArrowRightLeft, Download, X, Undo2, Upload, FileSpreadsheet } from 'lucide-react';
import RegionPctMap from '@/components/RegionPctMap';
import RegistryPage from '@/pages/RegistryPage';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { downloadWithAuth } from '@/lib/download';
import { shortRegion } from '@/lib/kzRegions';
import { pctColor, toRegionSummaries, type MioSummary, type RegionSummary } from '@/lib/debureau';
import type { AuthUser } from '@/pages/LoginPage';

function Kpi({ label, value, foot, tone, icon: Icon }: {
  label: string; value: number; foot?: string; tone: 'blue' | 'green' | 'amber' | 'slate'; icon: React.ElementType;
}) {
  return (
    <div className={`kpi-card kpi-card--${tone}`}>
      <div className="kpi-top">
        <div className="kpi-label">{label}</div>
        <div className="kpi-icon"><Icon size={16} strokeWidth={1.5} /></div>
      </div>
      <div className="kpi-value">{value.toLocaleString('ru')}</div>
      <div className="kpi-foot"><span className="kpi-pct">{foot ?? ''}</span><span /></div>
    </div>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <div style={{ height: 6, flex: 1, minWidth: 50, background: 'hsl(var(--border))', borderRadius: 4, overflow: 'hidden' }}>
      <div style={{ height: '100%', width: `${pct}%`, background: pctColor(pct), borderRadius: 4 }} />
    </div>
  );
}

// ─── рейтинг регионов ────────────────────────────────────────────────────────

function Rating({ rows, selected, onOpen }: { rows: RegionSummary[]; selected: string; onOpen: (r: string) => void }) {
  const withData = rows.filter(r => r.total > 0).sort((a, b) => b.pct - a.pct || a.overdue - b.overdue);
  const without = rows.filter(r => r.total === 0);
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {withData.length === 0 && (
        <div style={{ fontSize: 13, color: 'hsl(var(--fg-meta))', padding: '8px 0 12px' }}>Рекомендаций МИО пока нет.</div>
      )}
      {withData.map((r, i) => (
        <button key={r.region} type="button" onClick={() => onOpen(selected === r.region ? '' : r.region)}
          title={`${r.region}: исполнено ${r.done} из ${r.total}, просрочено ${r.overdue}`}
          style={{ display: 'grid', gridTemplateColumns: '22px minmax(0,1.3fr) minmax(0,1fr) 72px 40px', alignItems: 'center', gap: 8,
            padding: '6px 4px', border: 'none', borderBottom: '1px solid hsl(var(--border-hair))', cursor: 'pointer', textAlign: 'left', fontSize: 12.5,
            background: selected === r.region ? 'hsl(var(--bg-elevated))' : 'none' }}>
          <span style={{ color: 'hsl(var(--fg-meta))', fontWeight: 600 }}>{i + 1}</span>
          <span style={{ color: 'hsl(var(--fg-headline))', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shortRegion(r.region)}</span>
          <Bar pct={r.pct} />
          <span style={{ fontSize: 12, color: 'hsl(var(--fg-body))', textAlign: 'right', whiteSpace: 'nowrap' }}>{r.done} из {r.total}</span>
          <span style={{ fontWeight: 700, color: pctColor(r.pct), textAlign: 'right' }}>{r.pct}%</span>
        </button>
      ))}
      {without.length > 0 && (
        <div style={{ fontSize: 11.5, color: 'hsl(var(--fg-meta))', marginTop: 10, lineHeight: 1.5 }}>
          Нет рекомендаций ({without.length}): {without.map(r => shortRegion(r.region)).join(', ')}
        </div>
      )}
    </div>
  );
}

// ─── сравнение регионов по сферам ────────────────────────────────────────────

function SphereMatrix({ summary, rows, onOpen }: { summary: MioSummary; rows: RegionSummary[]; onOpen: (r: string) => void }) {
  const spheres = [...new Set(summary.bySphere.map(s => s.sphere))].sort((a, b) => a.localeCompare(b, 'ru'));
  const regions = rows.filter(r => r.total > 0).map(r => r.region);
  const cell = new Map(summary.bySphere.map(s => [`${s.region}|${s.sphere}`, s]));
  if (!regions.length) return null;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'separate', borderSpacing: 3, fontSize: 11.5, width: '100%', minWidth: 160 + spheres.length * 100 }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', fontWeight: 600, color: 'hsl(var(--fg-meta))', padding: '4px 6px', minWidth: 150 }}>Регион</th>
            {spheres.map(s => <th key={s} style={{ fontWeight: 600, color: 'hsl(var(--fg-meta))', padding: '4px', verticalAlign: 'bottom' }}>{s}</th>)}
          </tr>
        </thead>
        <tbody>
          {regions.map(region => (
            <tr key={region}>
              <td style={{ padding: '3px 6px', whiteSpace: 'nowrap' }}>
                <button type="button" onClick={() => onOpen(region)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'hsl(var(--fg-headline))', fontSize: 12 }}>
                  {shortRegion(region)}
                </button>
              </td>
              {spheres.map(s => {
                const c = cell.get(`${region}|${s}`);
                const pct = c ? Math.round(c.done / c.total * 100) : null;
                return (
                  <td key={s} title={c ? `${region}, ${s}: исполнено ${c.done} из ${c.total}` : `${region}: рекомендаций в сфере «${s}» нет`}
                    style={{ textAlign: 'center', borderRadius: 4, height: 24, fontWeight: 600,
                      background: pct == null ? 'transparent' : pctColor(pct), color: pct == null ? 'hsl(var(--fg-meta))' : '#fff',
                      border: pct == null ? '1px dashed hsl(var(--border))' : 'none' }}>
                    {c ? `${c.done} из ${c.total} · ${pct}%` : '—'}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ─── перенос рекомендаций из реестра ─────────────────────────────────────────

interface Candidate { responsible_org: string; count: number; cycles: string[]; region: string | null }
interface Preview { count: number; items: { id: number; seq_no: number | null; cycle: string; sphere: string; proposal_text: string; due_raw: string; status: string }[] }
interface Transfer { id: number; created_at: string; created_by: string | null; responsible_org: string; region: string; count: number; undone_at: string | null }

function TransferModal({ regions, onClose }: { regions: string[]; onClose: () => void }) {
  const [org, setOrg] = useState('');
  const [region, setRegion] = useState('');
  const [done, setDone] = useState<string | null>(null);

  const { data: candidates = [], isLoading } = useQuery<Candidate[]>({
    queryKey: ['/api/mio/transfer/candidates'],
    queryFn: () => apiRequest('GET', '/api/mio/transfer/candidates').then(r => r.json()),
  });
  const { data: transfers = [] } = useQuery<Transfer[]>({
    queryKey: ['/api/mio/transfers'],
    queryFn: () => apiRequest('GET', '/api/mio/transfers').then(r => r.json()),
  });
  const { data: preview, isFetching: previewLoading } = useQuery<Preview>({
    queryKey: ['/api/mio/transfer/preview', org, region],
    queryFn: () => apiRequest('POST', '/api/mio/transfer?dry_run=1', { responsible_org: org, region }).then(r => r.json()),
    enabled: !!org && !!region,
  });

  const refresh = () => {
    for (const k of ['/api/mio/summary', '/api/mio/transfers', '/api/mio/transfer/candidates', '/api/recommendations', '/api/recommendations/filters', '/api/dashboard/summary']) {
      queryClient.invalidateQueries({ queryKey: [k] });
    }
  };
  const apply = useMutation({
    mutationFn: () => apiRequest('POST', '/api/mio/transfer', { responsible_org: org, region }).then(r => r.json()),
    onSuccess: (r: { count: number }) => { setDone(`Перенесено ${r.count} рекомендаций. Резервная копия сохранена.`); setOrg(''); setRegion(''); refresh(); },
  });
  const undo = useMutation({
    mutationFn: (id: number) => apiRequest('POST', `/api/mio/transfers/${id}/undo`).then(r => r.json()),
    onSuccess: (r: { returned: number }) => { setDone(`В реестр возвращено ${r.returned} рекомендаций.`); refresh(); },
  });

  function pick(c: Candidate) { setOrg(c.responsible_org); setRegion(c.region ?? ''); setDone(null); }

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 1000 }}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ width: 'min(980px, 100%)' }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">Перенос рекомендаций МИО из реестра</div>
            <div className="modal-subtitle">Статусы, история и ответственные сохраняются. Перед переносом делается резервная копия, перенос можно отменить.</div>
          </div>
          <button className="modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {done && <div style={{ background: 'hsl(var(--status-done-soft))', color: 'hsl(var(--status-done))', borderRadius: 8, padding: '8px 12px', fontSize: 13 }}>{done}</div>}
          {(apply.error || undo.error) && <div style={{ background: '#fee2e2', color: '#991b1b', borderRadius: 8, padding: '8px 12px', fontSize: 13 }}>{String((apply.error || undo.error) as Error)}</div>}

          <div>
            <div className="detail-block-title" style={{ marginBottom: 6 }}>1. Записи реестра, где ответственный похож на МИО</div>
            {isLoading ? <div style={{ fontSize: 13, color: 'hsl(var(--fg-meta))' }}>Поиск…</div>
              : candidates.length === 0 ? <div style={{ fontSize: 13, color: 'hsl(var(--fg-meta))' }}>В реестре таких записей нет.</div>
              : (
                <table className="data-table" style={{ minWidth: 0 }}>
                  <thead><tr><th>Ответственный в реестре</th><th style={{ width: 70 }}>Записей</th><th style={{ width: 90 }}>Циклы</th><th style={{ width: 230 }}>Регион</th><th style={{ width: 90 }} /></tr></thead>
                  <tbody>
                    {candidates.map(c => (
                      <tr key={c.responsible_org} style={{ background: org === c.responsible_org ? 'hsl(var(--bg-elevated))' : undefined }}>
                        <td>{c.responsible_org}</td>
                        <td>{c.count}</td>
                        <td style={{ fontSize: 12 }}>{c.cycles.filter(Boolean).join(', ')}</td>
                        <td style={{ fontSize: 12, color: c.region ? undefined : 'hsl(var(--fg-meta))' }}>{c.region ?? 'не определен'}</td>
                        <td><button className="btn-secondary" onClick={() => pick(c)}>Выбрать</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
          </div>

          {org && (
            <div>
              <div className="detail-block-title" style={{ marginBottom: 6 }}>2. Проверьте регион и список</div>
              <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <span style={{ fontSize: 13 }}>«{org}» →</span>
                <select className="filter-select" value={region} onChange={e => setRegion(e.target.value)}>
                  <option value="">Выберите регион</option>
                  {regions.map(r => <option key={r} value={r}>{r}</option>)}
                </select>
                {preview && <span style={{ fontSize: 13, fontWeight: 600 }}>Будет перенесено: {preview.count}</span>}
                <div style={{ flex: 1 }} />
                <button className="btn-primary" disabled={!region || !preview?.count || apply.isPending} onClick={() => apply.mutate()}>
                  {apply.isPending ? 'Перенос…' : 'Перенести'}
                </button>
              </div>
              {previewLoading ? <div style={{ fontSize: 13, color: 'hsl(var(--fg-meta))' }}>Подготовка списка…</div> : preview && (
                <div style={{ maxHeight: 260, flexShrink: 0, overflowY: 'auto', border: '1px solid hsl(var(--border-hair))', borderRadius: 8 }}>
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead><tr><th style={{ width: 56 }}>№</th><th style={{ width: 50 }}>Цикл</th><th style={{ width: 120 }}>Сфера</th><th>Рекомендация</th><th style={{ width: 110 }}>Статус</th></tr></thead>
                    <tbody>
                      {preview.items.map(i => (
                        <tr key={i.id}><td>{i.seq_no ?? i.id}</td><td>{i.cycle}</td><td style={{ fontSize: 12 }}>{i.sphere}</td><td style={{ fontSize: 12.5 }}>{i.proposal_text}</td><td style={{ fontSize: 12 }}>{i.status}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {transfers.length > 0 && (
            <div>
              <div className="detail-block-title" style={{ marginBottom: 6 }}>Журнал переносов</div>
              <table className="data-table" style={{ minWidth: 0 }}>
                <thead><tr><th style={{ width: 130 }}>Когда</th><th>Ответственный → регион</th><th style={{ width: 70 }}>Записей</th><th style={{ width: 160 }}>Кто</th><th style={{ width: 120 }} /></tr></thead>
                <tbody>
                  {transfers.map(t => (
                    <tr key={t.id}>
                      <td style={{ fontSize: 12 }}>{new Date(t.created_at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</td>
                      <td style={{ fontSize: 12.5 }}>{t.responsible_org} → {t.region}</td>
                      <td>{t.count}</td>
                      <td style={{ fontSize: 12 }}>{t.created_by ?? '—'}</td>
                      <td>{t.undone_at ? <span style={{ fontSize: 12, color: 'hsl(var(--fg-meta))' }}>отменен</span>
                        : <button className="btn-secondary" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }} disabled={undo.isPending} onClick={() => undo.mutate(t.id)}><Undo2 size={13} />Отменить</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}


// ─── загрузка плана региона из Excel ─────────────────────────────────────────

interface ImportSummary {
  regions: { region: string; in_file: number; in_region: number; to_insert: number; to_update: number; unchanged: number; status_changes: number }[];
  sheet: string; columns: Record<string, boolean>;
  in_file: number; in_region: number; to_insert: number; to_update: number; unchanged: number; not_in_file: number;
  status_changes: number; status_changes_sample: { mio_no: number; from: string | null; to: string }[];
  text_changes: number; text_changes_sample: { mio_no: number; from: string; to: string }[];
  detected_region: string | null;
  sample: { region: string; mio_no: number; sphere: string; proposal_text: string; due_raw: string; status: string }[];
  warnings: string[]; warnings_total: number;
  ok?: boolean; error?: string;
}

async function postImport(file: File, region: string, dryRun: boolean): Promise<ImportSummary> {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('region', region);
  const token = localStorage.getItem('jwt');
  const res = await fetch(`/api/mio/import${dryRun ? '?dry_run=1' : ''}`, { method: 'POST', body: fd, headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Ошибка ${res.status}`);
  return data;
}

function ImportModal({ regions, initialRegion, onClose }: { regions: string[]; initialRegion: string; onClose: () => void }) {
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
    try {
      setResult(await postImport(file, region, false)); setPreview(null);
      for (const k of ['/api/mio/summary', '/api/recommendations', '/api/recommendations/filters']) queryClient.invalidateQueries({ queryKey: [k] });
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const mismatch = region && preview?.detected_region && preview.detected_region !== region;
  const box = (bg: string, fg: string): React.CSSProperties => ({ background: bg, color: fg, borderRadius: 8, padding: '8px 12px', fontSize: 13, lineHeight: 1.5 });
  const missingCols = preview ? Object.entries(preview.columns).filter(([, v]) => !v).map(([k]) => k) : [];

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 1000 }}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ width: 'min(980px, 100%)' }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">Загрузка планов МИО</div>
            <div className="modal-subtitle">Подходят свод с колонкой «Регион МИО», файл ТД с листом на каждый регион или план одного региона (тогда выберите регион). Повторная загрузка обновляет пункты по номеру внутри региона и добавляет новые, ничего не удаляет. Перед загрузкой делается резервная копия.</div>
          </div>
          <button className="modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <select className="filter-select" value={region} onChange={e => { setRegion(e.target.value); check(file, e.target.value); }}>
              <option value="">Регион по файлу</option>
              {regions.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
            <input type="file" accept=".xlsx" onChange={e => { const f = e.target.files?.[0] ?? null; setFile(f); check(f, region); }} />
            <div style={{ flex: 1 }} />
            <button className="btn-secondary" style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}
              onClick={() => downloadWithAuth('/api/mio/template', 'Шаблон плана МИО.xlsx').catch(e => setErr((e as Error).message))}>
              <FileSpreadsheet size={14} />Шаблон Excel
            </button>
          </div>

          {busy && <div style={{ fontSize: 13, color: 'hsl(var(--fg-meta))' }}>Обработка файла…</div>}
          {err && <div style={box('#fee2e2', '#991b1b')}>{err}</div>}
          {result && (
            <div style={box('hsl(var(--status-done-soft))', 'hsl(var(--status-done))')}>
              Загружено: добавлено {result.to_insert}, обновлено {result.to_update}, без изменений {result.unchanged}. Резервная копия сохранена.
            </div>
          )}

          {preview && (
            <>
              {mismatch && <div style={box('#fef3c7', '#92400e')}>Похоже, файл относится к региону «{preview.detected_region}», а выбран «{region}». Проверьте регион.</div>}
              {preview.text_changes > 0 && (
                <div style={box('#fef3c7', '#92400e')}>
                  У {preview.text_changes} пунктов изменится текст рекомендации. Если это не правка формулировок, файл, вероятно, от другого региона.
                  {preview.text_changes_sample.slice(0, 3).map(t => <div key={t.mio_no} style={{ fontSize: 12, marginTop: 4 }}>№ {t.mio_no}: «{t.from.slice(0, 80)}» → «{t.to.slice(0, 80)}»</div>)}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 10 }}>
                {[['В файле', preview.in_file], ['Сейчас в регионе', preview.in_region], ['Будет добавлено', preview.to_insert], ['Будет обновлено', preview.to_update],
                  ['Без изменений', preview.unchanged], ['Смена статуса', preview.status_changes], ['Есть в базе, нет в файле', preview.not_in_file]].map(([k, v]) => (
                  <div key={k as string} className="card" style={{ padding: '10px 12px' }}>
                    <div style={{ fontSize: 11, color: 'hsl(var(--fg-meta))' }}>{k}</div>
                    <div style={{ fontSize: 20, fontWeight: 700 }}>{v as number}</div>
                  </div>
                ))}
              </div>
              {preview.regions.length > 1 && (
                <div style={{ maxHeight: 260, flexShrink: 0, overflowY: 'auto', border: '1px solid hsl(var(--border-hair))', borderRadius: 8 }}>
                  <table className="data-table" style={{ minWidth: 0 }}>
                    <thead><tr><th>Регион</th><th>В файле</th><th>Сейчас</th><th>Добавится</th><th>Обновится</th><th>Без изменений</th><th>Смена статуса</th></tr></thead>
                    <tbody>{preview.regions.map(r => (
                      <tr key={r.region}><td>{r.region}</td><td>{r.in_file}</td><td>{r.in_region}</td><td>{r.to_insert}</td><td>{r.to_update}</td><td>{r.unchanged}</td><td>{r.status_changes}</td></tr>
                    ))}</tbody>
                  </table>
                </div>
              )}
              {missingCols.length > 0 && <div style={{ fontSize: 12.5, color: 'hsl(var(--fg-meta))' }}>Не найдены колонки: {missingCols.join(', ')}. Они останутся пустыми.</div>}
              {preview.warnings_total > 0 && (
                <details style={{ fontSize: 12.5 }}>
                  <summary>Пропущено строк: {preview.warnings_total}</summary>
                  {preview.warnings.map(w => <div key={w}>{w}</div>)}
                </details>
              )}
              <div>
                <div className="detail-block-title" style={{ marginBottom: 6 }}>Первые строки файла</div>
                <table className="data-table" style={{ minWidth: 0 }}>
                  <thead><tr><th style={{ width: 150 }}>Регион</th><th style={{ width: 44 }}>№</th><th style={{ width: 110 }}>Сфера</th><th>Рекомендация</th><th style={{ width: 130 }}>Срок</th><th style={{ width: 100 }}>Статус</th></tr></thead>
                  <tbody>{preview.sample.map(r => (
                    <tr key={`${r.region}-${r.mio_no}`}><td style={{ fontSize: 12 }}>{r.region}</td><td>{r.mio_no}</td><td style={{ fontSize: 12 }}>{r.sphere || '—'}</td><td style={{ fontSize: 12.5 }}>{r.proposal_text}</td><td style={{ fontSize: 12 }}>{r.due_raw || '—'}</td><td style={{ fontSize: 12 }}>{r.status || '—'}</td></tr>
                  ))}</tbody>
                </table>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn-primary" disabled={busy || (preview.to_insert + preview.to_update === 0)} onClick={apply}>
                  {region ? `Загрузить в «${region}»` : `Загрузить (${preview.regions.length} рег.)`}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── страница ────────────────────────────────────────────────────────────────

export default function DebureauPage({ user }: { user: AuthUser }) {
  const [region, setRegion] = useState('');
  const [transferOpen, setTransferOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [exportError, setExportError] = useState('');
  const isAdmin = user.role === 'admin';
  const canExport = user.role === 'admin' || user.role === 'analyst';

  const { data: summary, isLoading, error } = useQuery<MioSummary>({
    queryKey: ['/api/mio/summary'],
    queryFn: () => apiRequest('GET', '/api/mio/summary').then(r => r.json()),
  });

  const rows = toRegionSummaries(summary);
  const withData = rows.filter(r => r.total > 0);
  const total = withData.reduce((a, r) => a + r.total, 0);
  const done = withData.reduce((a, r) => a + r.done, 0);
  const inWork = withData.reduce((a, r) => a + r.inWork, 0);
  const overdue = withData.reduce((a, r) => a + r.overdue, 0);
  const noStatus = withData.reduce((a, r) => a + r.noStatus, 0);
  const excluded = withData.reduce((a, r) => a + r.excluded, 0);
  const pct = (n: number) => (total ? `${n} из ${total} · ${Math.round(n / total * 100)}%` : '');

  function openRegion(r: string) {
    setRegion(r);
    if (r) setTimeout(() => document.getElementById('mio-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  async function exportExcel() {
    setExportError('');
    const qs = new URLSearchParams({ section: 'mio' });
    if (region) qs.set('region', region);
    try { await downloadWithAuth(`/api/admin/registry/export?${qs}`, 'mio_export.xlsx'); }
    catch (e) { setExportError((e as Error).message); }
  }

  if (isLoading) return <div className="content"><div className="card" style={{ padding: 40, textAlign: 'center', color: 'hsl(var(--fg-meta))' }}>Загрузка…</div></div>;
  if (error || !summary) return <div className="content"><div className="card" style={{ padding: 20, color: '#dc2626' }}>Не удалось загрузить раздел</div></div>;

  return (
    <div className="content" style={{ gap: 16 }}>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13, color: 'hsl(var(--fg-meta))' }}>
          Рекомендации по дебюрократизации местных исполнительных органов: {withData.length} из 20 регионов
        </div>
        <div style={{ flex: 1 }} />
        {exportError && <span style={{ fontSize: 12, color: '#dc2626' }}>{exportError}</span>}
        {isAdmin && <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setImportOpen(true)}><Upload size={14} />Загрузить планы</button>}
        {isAdmin && <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setTransferOpen(true)}><ArrowRightLeft size={14} />Перенести из реестра</button>}
        {canExport && <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={exportExcel}><Download size={14} />Скачать Excel</button>}
      </div>

      <div className="kpi-grid">
        <Kpi label="Рекомендаций" value={total} foot={`${withData.length} из 20 регионов`} tone="blue" icon={ListChecks} />
        <Kpi label="Исполнено" value={done} foot={pct(done)} tone="green" icon={CheckCircle2} />
        <Kpi label="В работе" value={inWork} foot={pct(inWork)} tone="amber" icon={Loader} />
        <Kpi label="Просрочено" value={overdue} foot={pct(overdue)} tone="slate" icon={AlertTriangle} />
        <Kpi label="Не поддерживается" value={excluded} foot={noStatus ? `${pct(excluded)}; без статуса ${noStatus}` : pct(excluded)} tone="slate" icon={HelpCircle} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.65fr) minmax(300px, 1fr)', gap: 16 }} className="debureau-2col">
        <div className="card" style={{ padding: '16px 20px' }}>
          <div className="card-title-row" style={{ marginBottom: 8 }}>
            <div className="card-title">Исполнение рекомендаций по регионам</div>
            <div className="card-meta">Нажмите на регион, чтобы показать его рекомендации</div>
          </div>
          <RegionPctMap rows={rows} selected={region} onClickRegion={openRegion} />
        </div>
        <div className="card" style={{ padding: '16px 20px' }}>
          <div className="card-title-row" style={{ marginBottom: 8 }}>
            <div className="card-title">Рейтинг регионов</div>
            <div className="card-meta">исполнено из всего · доля</div>
          </div>
          <Rating rows={rows} selected={region} onOpen={openRegion} />
        </div>
      </div>

      {withData.length > 0 && (
        <div className="card" style={{ padding: '16px 20px' }}>
          <div className="card-title-row" style={{ marginBottom: 10 }}>
            <div className="card-title">Сравнение регионов по сферам</div>
            <div className="card-meta">исполнено из всего · доля; пунктир: в сфере нет рекомендаций</div>
          </div>
          <SphereMatrix summary={summary} rows={rows} onOpen={openRegion} />
        </div>
      )}

      <div id="mio-table" style={{ scrollMarginTop: 64 }}>
        <RegistryPage user={user} section="mio" region={region} regions={summary.regions} onRegionChange={setRegion} />
      </div>

      {importOpen && <ImportModal regions={summary.regions} initialRegion={region} onClose={() => setImportOpen(false)} />}
      {transferOpen && <TransferModal regions={summary.regions} onClose={() => setTransferOpen(false)} />}
    </div>
  );
}
