import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { ListChecks, CheckCircle2, Loader, AlertTriangle, HelpCircle, ArrowRightLeft, Download, X, Undo2, Upload, FileSpreadsheet, Copy } from 'lucide-react';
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
        <button key={r.region} type="button" className="deb-rating-row" onClick={() => onOpen(selected === r.region ? '' : r.region)}
          title={`${r.region}: исполнено ${r.done} из ${r.total}, просрочено ${r.overdue}`}
          style={{ display: 'grid', gridTemplateColumns: '22px minmax(0,1.3fr) minmax(0,1fr) 72px 40px', alignItems: 'center', gap: 8,
            padding: '6px 4px', border: 'none', borderBottom: '1px solid hsl(var(--border-hair))', cursor: 'pointer', textAlign: 'left', fontSize: 12.5,
            background: selected === r.region ? 'hsl(var(--bg-elevated))' : 'none' }}>
          <span style={{ color: 'hsl(var(--fg-meta))', fontWeight: 600 }}>{i + 1}</span>
          <span className="deb-rating-name" style={{ color: 'hsl(var(--fg-headline))', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shortRegion(r.region)}</span>
          <span className="deb-rating-bar" style={{ display: 'flex' }}><Bar pct={r.pct} /></span>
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

// ─── статусы по регионам ─────────────────────────────────────────────────────

const SEG = [
  { key: 'done', label: 'Исполнено', color: '#16a34a' },
  { key: 'inWork', label: 'В работе', color: '#d97706' },
  { key: 'excluded', label: 'Не поддерживается', color: '#94a3b8' },
  { key: 'rest', label: 'Без статуса', color: '#e2e8f0' },
] as const;

// ─── сводка под картой: страна или выбранный регион ──────────────────────────

interface OverdueItem { id: number; mio_no: number | null; region?: string; proposal_text: string; due_raw: string; status_normalized: string }

function RegionPanel({ rows, region, onReset, onGo }: { rows: RegionSummary[]; region: string; onReset: () => void; onGo: () => void }) {
  const list = region ? rows.filter(r => r.region === region) : rows;
  const sum = (k: 'total' | 'done' | 'inWork' | 'excluded' | 'overdue') => list.reduce((a, r) => a + r[k], 0);
  const total = sum('total');
  const v = { done: sum('done'), inWork: sum('inWork'), excluded: sum('excluded'), rest: 0 };
  v.rest = Math.max(0, total - v.done - v.inWork - v.excluded);
  const overdue = sum('overdue');
  const qs = new URLSearchParams({ section: 'mio', overdue: '1', limit: '5' });
  if (region) qs.set('region', region);
  const { data } = useQuery<{ items: OverdueItem[]; total: number }>({
    queryKey: ['/api/recommendations', 'mio-overdue', region],
    queryFn: () => apiRequest('GET', `/api/recommendations?${qs}`).then(r => r.json()),
    enabled: total > 0,
  });
  const p = (n: number) => (total ? Math.round(n / total * 100) : 0);
  if (!total) return null;
  return (
    <div style={{ marginTop: 14, paddingTop: 14, borderTop: '1px solid hsl(var(--border-hair))', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'hsl(var(--fg-headline))' }}>{region || 'Все регионы'}</div>
        <div style={{ fontSize: 12.5, color: 'hsl(var(--fg-meta))' }}>{total} рекомендаций</div>
        <span style={{ flex: 1 }} />
        {region && <button className="btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={onGo}>К рекомендациям региона</button>}
        {region && <button className="btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={onReset}>Все регионы</button>}
      </div>
      <div style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', background: 'hsl(var(--border))' }}>
        {SEG.map(s => v[s.key] ? <span key={s.key} style={{ width: `${v[s.key] / total * 100}%`, background: s.color }} /> : null)}
      </div>
      <div className="deb-tiles" style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 8 }}>
        {[...SEG.map(s => ({ label: s.label, n: v[s.key], color: s.color })), { label: 'Просрочено', n: overdue, color: '#dc2626' }].map(x => (
          <div key={x.label} style={{ padding: '6px 10px', borderRadius: 8, background: 'hsl(var(--bg-elevated))' }}>
            <div style={{ fontSize: 11, color: 'hsl(var(--fg-meta))', display: 'flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: x.color, border: x.color === '#e2e8f0' ? '1px solid #cbd5e1' : 'none' }} />{x.label}
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'hsl(var(--fg-headline))' }}>{x.n} <span style={{ fontSize: 12, fontWeight: 500, color: 'hsl(var(--fg-meta))' }}>{p(x.n)}%</span></div>
          </div>
        ))}
      </div>
      {data && data.items.length > 0 && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'hsl(var(--fg-meta))', marginBottom: 4 }}>
            Просроченные, самые давние{data.total > data.items.length ? ` (${data.items.length} из ${data.total})` : ''}
          </div>
          {data.items.map(i => (
            <div key={i.id} className="deb-od-row" style={{ display: 'grid', gridTemplateColumns: region ? '44px minmax(0,1fr) 150px' : '130px minmax(0,1fr) 150px', gap: 10, padding: '5px 0', borderTop: '1px solid hsl(var(--border-hair))', fontSize: 12.5, alignItems: 'baseline' }}>
              <span className="deb-od-meta" style={{ color: 'hsl(var(--fg-meta))', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{region ? `№ ${i.mio_no ?? '—'}` : `${shortRegion(i.region ?? '')}, № ${i.mio_no ?? '—'}`}</span>
              <span className="deb-od-text" style={{ color: 'hsl(var(--fg-body))', overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{i.proposal_text}</span>
              <span className="deb-od-due" style={{ color: '#dc2626', fontSize: 12, textAlign: 'right' }}>{i.due_raw}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function StatusBreakdown({ rows, selected, onOpen }: { rows: RegionSummary[]; selected: string; onOpen: (r: string) => void }) {
  const data = rows.filter(r => r.total > 0)
    .map(r => ({ ...r, rest: Math.max(0, r.total - r.done - r.inWork - r.excluded) }))
    .sort((a, b) => b.pct - a.pct || b.total - a.total);
  if (!data.length) return null;
  const cols = 'minmax(130px,1.1fr) minmax(160px,2fr) 52px 92px 72px 82px 92px 74px';
  const num = (n: number, t: number, color?: string, label?: string) => (
    <span className="deb-sb-num" data-label={label} style={{ textAlign: 'right', whiteSpace: 'nowrap', color: n ? (color ?? 'hsl(var(--fg-body))') : 'hsl(var(--fg-meta))' }}>
      {n ? <>{n} <span style={{ fontSize: 11, color: 'hsl(var(--fg-meta))' }}>{Math.round(n / t * 100)}%</span></> : '—'}
    </span>
  );
  const head = { fontSize: 11, fontWeight: 600, color: 'hsl(var(--fg-meta))', textAlign: 'right' as const };
  return (
    <div className="deb-sb" style={{ overflowX: 'auto' }}>
      <div className="deb-sb-inner" style={{ minWidth: 820 }}>
        <div className="deb-sb-head" style={{ display: 'grid', gridTemplateColumns: cols, gap: 10, padding: '0 6px 6px', alignItems: 'end' }}>
          <span className="deb-sb-hcol" style={{ ...head, textAlign: 'left' }}>Регион</span>
          <span className="deb-sb-legend" style={{ ...head, textAlign: 'left', display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            {SEG.map(s => <span key={s.key} style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 500 }}>
              <span style={{ width: 9, height: 9, borderRadius: 2, background: s.color, border: s.key === 'rest' ? '1px solid #cbd5e1' : 'none' }} />{s.label}</span>)}
          </span>
          {['Всего', 'Исполнено', 'В работе', 'Просрочено', 'Не поддерж.', 'Без статуса'].map(h => <span key={h} className="deb-sb-hcol" style={head}>{h}</span>)}
        </div>
        {data.map(r => (
          <button key={r.region} type="button" className="deb-sb-row" onClick={() => onOpen(selected === r.region ? '' : r.region)}
            title={`${r.region}: показать рекомендации`}
            style={{ display: 'grid', gridTemplateColumns: cols, gap: 10, alignItems: 'center', width: '100%', padding: '6px', fontSize: 12.5,
              border: 'none', borderTop: '1px solid hsl(var(--border-hair))', cursor: 'pointer', textAlign: 'left',
              background: selected === r.region ? 'hsl(var(--bg-elevated))' : 'none', color: 'hsl(var(--fg-body))' }}>
            <span className="deb-sb-name" style={{ color: 'hsl(var(--fg-headline))', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shortRegion(r.region)}</span>
            <span className="deb-sb-bar" style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', background: 'hsl(var(--border))' }}>
              {SEG.map(s => { const v = r[s.key]; return v ? <span key={s.key} style={{ width: `${v / r.total * 100}%`, background: s.color }} /> : null; })}
            </span>
            <span className="deb-sb-total" style={{ textAlign: 'right', fontWeight: 600 }}>{r.total}</span>
            {num(r.done, r.total, '#15803d', 'Исполнено')}
            {num(r.inWork, r.total, undefined, 'В работе')}
            {num(r.overdue, r.total, '#dc2626', 'Просрочено')}
            {num(r.excluded, r.total, undefined, 'Не поддерж.')}
            {num(r.rest, r.total, undefined, 'Без статуса')}
          </button>
        ))}
      </div>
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


// ─── дубли: запись из реестра и та же рекомендация из файла ──────────────────

interface DedupeItem { region: string; score: number; keep: { id: number; seq_no: number | null; status: string; text: string }; archive: { id: number; mio_no: number; status: string; text: string } }
interface DedupePreview { pairs: number; by_region: { region: string; count: number }[]; items: DedupeItem[] }
interface Merge { id: number; created_at: string; created_by: string | null; region: string | null; count: number; undone_at: string | null }

function DedupeModal({ onClose }: { onClose: () => void }) {
  const [done, setDone] = useState<string | null>(null);
  const { data: preview, isFetching } = useQuery<DedupePreview>({
    queryKey: ['/api/mio/dedupe/preview'],
    queryFn: () => apiRequest('POST', '/api/mio/dedupe?dry_run=1').then(r => r.json()),
  });
  const { data: merges = [] } = useQuery<Merge[]>({
    queryKey: ['/api/mio/merges'],
    queryFn: () => apiRequest('GET', '/api/mio/merges').then(r => r.json()),
  });
  const refresh = () => {
    for (const k of ['/api/mio/summary', '/api/mio/dedupe/preview', '/api/mio/merges', '/api/recommendations', '/api/recommendations/filters']) {
      queryClient.invalidateQueries({ queryKey: [k] });
    }
  };
  const apply = useMutation({
    mutationFn: () => apiRequest('POST', '/api/mio/dedupe').then(r => r.json()),
    onSuccess: (r: { pairs: number }) => { setDone(`Объединено ${r.pairs} пар. Лишние записи убраны в архив, резервная копия сохранена.`); refresh(); },
  });
  const undo = useMutation({
    mutationFn: (id: number) => apiRequest('POST', `/api/mio/merges/${id}/undo`).then(r => r.json()),
    onSuccess: (r: { returned: number }) => { setDone(`Объединение отменено, возвращено ${r.returned} записей.`); refresh(); },
  });
  const cell = { fontSize: 12, lineHeight: 1.4, verticalAlign: 'top' as const };

  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 1000 }}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ width: 'min(1100px, 100%)' }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">Дубли в разделе МИО</div>
            <div className="modal-subtitle">Запись, перенесенная из реестра, и та же рекомендация из файла плана с немного другим текстом. При объединении остается запись из реестра с ее историей, она получает номер, текст и статус из файла. Вторая запись уходит в архив. Перед изменением делается резервная копия, объединение можно отменить.</div>
          </div>
          <button className="modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body" style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {done && <div style={{ padding: '8px 12px', borderRadius: 8, background: '#dcfce7', color: '#166534', fontSize: 13 }}>{done}</div>}
          {isFetching && <div style={{ fontSize: 13, color: 'hsl(var(--fg-meta))' }}>Поиск дублей…</div>}
          {preview && !isFetching && (preview.pairs === 0
            ? <div style={{ fontSize: 13, color: 'hsl(var(--fg-body))' }}>Дублей не найдено.</div>
            : <>
              <div style={{ fontSize: 13, color: 'hsl(var(--fg-body))' }}>
                Найдено пар: <b>{preview.pairs}</b> ({preview.by_region.map(r => `${r.region}: ${r.count}`).join('; ')}).
              </div>
              <div style={{ maxHeight: 420, flexShrink: 0, overflowY: 'auto', border: '1px solid hsl(var(--border-hair))', borderRadius: 8 }}>
                <table className="data-table" style={{ minWidth: 0 }}>
                  <thead><tr><th style={{ width: 50 }}>Схожесть</th><th>Остается (из реестра)</th><th>Уходит в архив (из файла)</th></tr></thead>
                  <tbody>
                    {preview.items.map(i => (
                      <tr key={i.archive.id}>
                        <td style={cell}>{i.score}%</td>
                        <td style={cell}>{i.keep.seq_no ? `П/п ${i.keep.seq_no} · ` : ''}<b>{i.keep.status || 'без статуса'}</b><br />{i.keep.text}</td>
                        <td style={cell}>№ {i.archive.mio_no} · <b>{i.archive.status || 'без статуса'}</b><br />{i.archive.text}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                <button className="btn-primary" disabled={apply.isPending} onClick={() => apply.mutate()}>
                  {apply.isPending ? 'Объединение…' : `Объединить ${preview.pairs} пар`}
                </button>
              </div>
            </>)}
          {apply.error && <div style={{ fontSize: 13, color: '#dc2626' }}>{(apply.error as Error).message}</div>}
          {merges.length > 0 && (
            <div>
              <div className="detail-block-title" style={{ marginBottom: 6 }}>Журнал объединений</div>
              <table className="data-table" style={{ minWidth: 0 }}>
                <thead><tr><th style={{ width: 130 }}>Когда</th><th>Регион</th><th style={{ width: 70 }}>Пар</th><th style={{ width: 160 }}>Кто</th><th style={{ width: 120 }} /></tr></thead>
                <tbody>
                  {merges.map(m => (
                    <tr key={m.id}>
                      <td style={{ fontSize: 12 }}>{new Date(m.created_at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' })}</td>
                      <td style={{ fontSize: 12.5 }}>{m.region ?? 'все регионы'}</td>
                      <td>{m.count}</td>
                      <td style={{ fontSize: 12 }}>{m.created_by ?? '—'}</td>
                      <td>{m.undone_at ? <span style={{ fontSize: 12, color: 'hsl(var(--fg-meta))' }}>отменено</span>
                        : <button className="btn-secondary" style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }} disabled={undo.isPending} onClick={() => undo.mutate(m.id)}><Undo2 size={13} />Отменить</button>}</td>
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
  in_file: number; in_region: number; to_insert: number; to_update: number; unchanged: number; not_in_file: number; fuzzy_matches?: number;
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
              {(preview.fuzzy_matches ?? 0) > 0 && (
                <div style={box('#e0f2fe', '#075985')}>
                  {preview.fuzzy_matches} пунктов сопоставлены с уже имеющимися записями по похожему тексту (кавычки, точки, отдельные слова). Их текст заменится текстом из файла, новые записи не создаются.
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
  const [dedupeOpen, setDedupeOpen] = useState(false);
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

  // Выбор региона только фильтрует таблицу, страница не прокручивается.
  function openRegion(r: string) { setRegion(r); }
  function goToTable() { document.getElementById('mio-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }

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
    <div className="content debureau-page" style={{ gap: 16 }}>

      <div className="deb-toolbar" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="deb-toolbar-desc" style={{ fontSize: 13, color: 'hsl(var(--fg-meta))', flex: '1 1 260px', minWidth: 0 }}>
          Рекомендации по дебюрократизации местных исполнительных органов: {withData.length} из 20 регионов
        </div>
        {exportError && <span style={{ fontSize: 12, color: '#dc2626' }}>{exportError}</span>}
        {isAdmin && <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setImportOpen(true)}><Upload size={14} />Загрузить планы</button>}
        {isAdmin && <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setTransferOpen(true)}><ArrowRightLeft size={14} />Перенести из реестра</button>}
        {isAdmin && <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }} onClick={() => setDedupeOpen(true)}><Copy size={14} />Проверить дубли</button>}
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
          <RegionPctMap rows={rows} selected={region} onClickRegion={r => openRegion(region === r ? '' : r)} />
          <RegionPanel rows={rows} region={region} onReset={() => setRegion('')} onGo={goToTable} />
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
            <div className="card-title">Статусы по регионам</div>
            <div className="card-meta">число и доля от рекомендаций региона; просрочено входит в «В работе» и «Без статуса»</div>
          </div>
          <StatusBreakdown rows={rows} selected={region} onOpen={openRegion} />
        </div>
      )}

      <div id="mio-table" style={{ scrollMarginTop: 64 }}>
        <RegistryPage user={user} section="mio" region={region} regions={summary.regions} onRegionChange={setRegion} />
      </div>

      {importOpen && <ImportModal regions={summary.regions} initialRegion={region} onClose={() => setImportOpen(false)} />}
      {dedupeOpen && <DedupeModal onClose={() => setDedupeOpen(false)} />}
      {transferOpen && <TransferModal regions={summary.regions} onClose={() => setTransferOpen(false)} />}
    </div>
  );
}
