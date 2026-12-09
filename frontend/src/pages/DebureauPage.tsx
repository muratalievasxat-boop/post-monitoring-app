import { useMemo, useState } from 'react';
import { ListChecks, CheckCircle2, Loader, AlertTriangle, MapPinned, Upload, Download, X } from 'lucide-react';
import RegionPctMap from '@/components/RegionPctMap';
import { shortRegion, KZ_REGIONS_RU } from '@/lib/kzRegions';
import {
  THEMES, STATUSES, STATUS_COLOR, demoMeasures, displayStatus, isOverdue, pctColor, summarize,
  type Measure, type RegionSummary,
} from '@/lib/debureau';

const ALL = '';
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString('ru-RU');

function Kpi({ label, value, foot, tone, icon: Icon }: {
  label: string; value: string | number; foot?: string; tone: 'blue' | 'green' | 'amber' | 'slate'; icon: React.ElementType;
}) {
  return (
    <div className={`kpi-card kpi-card--${tone}`}>
      <div className="kpi-top">
        <div className="kpi-label">{label}</div>
        <div className="kpi-icon"><Icon size={16} strokeWidth={1.5} /></div>
      </div>
      <div className="kpi-value">{value}</div>
      <div className="kpi-foot"><span className="kpi-pct">{foot ?? ''}</span><span /></div>
    </div>
  );
}

function StatusPill({ m }: { m: Measure }) {
  const s = displayStatus(m);
  const c = STATUS_COLOR[s];
  return (
    <span style={{ background: c + '18', color: c, border: `1px solid ${c}44`, borderRadius: 6, padding: '1px 8px', fontSize: 11, fontWeight: 600, whiteSpace: 'nowrap' }}>
      {s}
    </span>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <div style={{ height: 6, flex: 1, minWidth: 60, background: 'hsl(var(--border))', borderRadius: 4, overflow: 'hidden' }}>
      <div style={{ height: '100%', width: `${pct}%`, background: pctColor(pct), borderRadius: 4 }} />
    </div>
  );
}

// ─── рейтинг областей ────────────────────────────────────────────────────────

function Rating({ rows, onOpen }: { rows: RegionSummary[]; onOpen: (r: string) => void }) {
  const sorted = [...rows].filter(r => r.total > 0).sort((a, b) => b.pct - a.pct || a.overdue - b.overdue);
  return (
    <div style={{ display: 'flex', flexDirection: 'column' }}>
      {sorted.map((r, i) => (
        <button key={r.region} type="button" onClick={() => onOpen(r.region)}
          style={{ display: 'grid', gridTemplateColumns: '22px minmax(0,1.4fr) minmax(0,1fr) 40px 52px', alignItems: 'center', gap: 8,
            padding: '6px 4px', border: 'none', borderBottom: '1px solid hsl(var(--border-hair))', background: 'none', cursor: 'pointer', textAlign: 'left', fontSize: 12.5 }}>
          <span style={{ color: 'hsl(var(--fg-meta))', fontWeight: 600 }}>{i + 1}</span>
          <span style={{ color: 'hsl(var(--fg-headline))', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{shortRegion(r.region)}</span>
          <Bar pct={r.pct} />
          <span style={{ fontWeight: 700, color: pctColor(r.pct), textAlign: 'right' }}>{r.pct}%</span>
          <span style={{ fontSize: 11, color: r.overdue ? '#dc2626' : 'hsl(var(--fg-meta))', textAlign: 'right' }} title="Просрочено">
            {r.overdue ? `⚠ ${r.overdue}` : '—'}
          </span>
        </button>
      ))}
    </div>
  );
}

// ─── матрица «тема × область» ────────────────────────────────────────────────

function ThemeMatrix({ measures, onOpen }: { measures: Measure[]; onOpen: (r: string) => void }) {
  const cell = (region: string, theme: string) => {
    const ms = measures.filter(m => m.region === region && m.theme === theme);
    const done = ms.filter(m => m.status === 'Исполнено').length;
    return { total: ms.length, done, pct: ms.length ? Math.round(done / ms.length * 100) : null };
  };
  return (
    <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'separate', borderSpacing: 3, fontSize: 11.5, width: '100%', minWidth: 900 }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', fontWeight: 600, color: 'hsl(var(--fg-meta))', padding: '4px 6px', minWidth: 150 }}>Область</th>
            {THEMES.map(t => (
              <th key={t} style={{ fontWeight: 600, color: 'hsl(var(--fg-meta))', padding: '4px 4px', verticalAlign: 'bottom', lineHeight: 1.25, maxWidth: 110 }}>{t}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {KZ_REGIONS_RU.map(region => (
            <tr key={region}>
              <td style={{ padding: '3px 6px', whiteSpace: 'nowrap' }}>
                <button type="button" onClick={() => onOpen(region)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: 'hsl(var(--fg-headline))', fontSize: 12 }}>
                  {shortRegion(region)}
                </button>
              </td>
              {THEMES.map(t => {
                const c = cell(region, t);
                return (
                  <td key={t} title={c.total ? `${region}: ${t}. Исполнено ${c.done} из ${c.total}` : `${region}: тема не отражена в плане`}
                    style={{ textAlign: 'center', borderRadius: 4, height: 24, fontWeight: 600,
                      background: c.pct == null ? 'transparent' : pctColor(c.pct), color: c.pct == null ? 'hsl(var(--fg-meta))' : '#fff',
                      border: c.pct == null ? '1px dashed hsl(var(--border))' : 'none' }}>
                    {c.total ? `${c.done}/${c.total}` : '—'}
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

// ─── план одной области ──────────────────────────────────────────────────────

function RegionPlanModal({ region, measures, summary, onClose }: {
  region: string; measures: Measure[]; summary?: RegionSummary; onClose: () => void;
}) {
  const ms = measures.filter(m => m.region === region);
  const byTheme = THEMES.map(t => ({ theme: t, items: ms.filter(m => m.theme === t) })).filter(g => g.items.length);
  const s = summary;
  return (
    <div className="modal-backdrop" onClick={onClose} style={{ zIndex: 1000 }}>
      <div className="modal" onClick={e => e.stopPropagation()} style={{ width: 'min(1000px, 100%)' }}>
        <div className="modal-header">
          <div>
            <div className="modal-title">План дебюрократизации: {region}</div>
            <div className="modal-subtitle">
              {s ? `${s.total} мер · исполнено ${s.done} (${s.pct}%) · в работе ${s.inWork} · просрочено ${s.overdue}` : 'План не загружен'}
            </div>
          </div>
          <button className="modal-close" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="modal-body" style={{ overflowY: 'auto' }}>
          {s && s.total > 0 && (
            <div style={{ display: 'flex', height: 10, borderRadius: 5, overflow: 'hidden', marginBottom: 16 }}>
              {[
                ['Исполнено', ms.filter(m => m.status === 'Исполнено').length],
                ['В работе', ms.filter(m => m.status === 'В работе' && !isOverdue(m)).length],
                ['Просрочено', s.overdue],
                ['Не начато', ms.filter(m => m.status === 'Не начато' && !isOverdue(m)).length],
              ].map(([k, v]) => <div key={k as string} title={`${k}: ${v}`} style={{ width: `${(v as number) / s.total * 100}%`, background: STATUS_COLOR[k as string] }} />)}
            </div>
          )}
          {byTheme.length === 0 && <div style={{ padding: 30, textAlign: 'center', color: 'hsl(var(--fg-meta))' }}>План области еще не загружен</div>}
          {byTheme.map(g => (
            <div key={g.theme} style={{ marginBottom: 16 }}>
              <div style={{ fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '.04em', color: 'hsl(var(--fg-meta))', marginBottom: 6 }}>
                {g.theme} · {g.items.filter(m => m.status === 'Исполнено').length}/{g.items.length}
              </div>
              {g.items.map(m => (
                <div key={m.id} style={{ display: 'grid', gridTemplateColumns: '28px minmax(0,1fr) 170px 86px 96px', gap: 10, alignItems: 'start', padding: '8px 0', borderBottom: '1px solid hsl(var(--border-hair))', fontSize: 13 }}>
                  <span style={{ color: 'hsl(var(--fg-meta))' }}>{m.num}</span>
                  <div>
                    <div style={{ color: 'hsl(var(--fg-headline))' }}>{m.title}</div>
                    <div style={{ fontSize: 11.5, color: 'hsl(var(--fg-meta))', marginTop: 2 }}>
                      Результат: {m.result}{m.note ? ` · ${m.note}` : ''}
                    </div>
                  </div>
                  <span style={{ fontSize: 12, color: 'hsl(var(--fg-body))' }}>{m.responsible}</span>
                  <span style={{ fontSize: 12, color: isOverdue(m) ? '#dc2626' : 'hsl(var(--fg-body))' }}>до {fmtDate(m.deadline)}</span>
                  <span><StatusPill m={m} /></span>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// ─── страница ────────────────────────────────────────────────────────────────

export default function DebureauPage({ canEdit = false }: { canEdit?: boolean }) {
  const all = useMemo(() => demoMeasures(), []);
  const [theme, setTheme] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [region, setRegion] = useState(ALL);
  const [search, setSearch] = useState('');
  const [openRegion, setOpenRegion] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const PAGE = 15;

  // Тема и статус влияют на все блоки; область и поиск только на таблицу мер.
  const scoped = all.filter(m =>
    (!theme || m.theme === theme) &&
    (!status || (status === 'Просрочено' ? isOverdue(m) : m.status === status)));
  const summary = summarize(scoped);
  const loaded = summary.filter(s => s.total > 0);
  const total = scoped.length;
  const done = scoped.filter(m => m.status === 'Исполнено').length;
  const inWork = scoped.filter(m => m.status === 'В работе').length;
  const overdue = scoped.filter(m => isOverdue(m)).length;
  const pct = total ? Math.round(done / total * 100) : 0;

  const q = search.trim().toLowerCase();
  const tableRows = scoped.filter(m => (!region || m.region === region) && (!q || m.title.toLowerCase().includes(q) || m.responsible.toLowerCase().includes(q)));
  const pages = Math.max(1, Math.ceil(tableRows.length / PAGE));
  const pageRows = tableRows.slice((page - 1) * PAGE, page * PAGE);

  const reset = () => { setTheme(ALL); setStatus(ALL); setRegion(ALL); setSearch(''); setPage(1); };

  return (
    <div className="content" style={{ gap: 16 }}>

      <div style={{ background: '#fef3c7', border: '1px solid #fcd34d', color: '#92400e', borderRadius: 8, padding: '8px 12px', fontSize: 12.5 }}>
        Макет. Показаны условные данные; после загрузки планов областей здесь будут реальные пункты.
      </div>

      {/* Фильтры и действия */}
      <div className="filters-row" style={{ alignItems: 'center' }}>
        <select className="filter-select" value={theme} onChange={e => { setTheme(e.target.value); setPage(1); }}>
          <option value={ALL}>Все темы</option>
          {THEMES.map(t => <option key={t} value={t}>{t}</option>)}
        </select>
        <select className="filter-select" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
          <option value={ALL}>Все статусы</option>
          {[...STATUSES, 'Просрочено'].map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <button className="btn-secondary" onClick={reset}>Сбросить</button>
        <div style={{ flex: 1 }} />
        {canEdit && <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Upload size={14} />Загрузить план области</button>}
        <button className="btn-secondary" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Download size={14} />Скачать Excel</button>
      </div>

      {/* KPI */}
      <div className="kpi-grid">
        <Kpi label="Мер в планах" value={total} foot={`${loaded.length} из 20 планов`} tone="blue" icon={ListChecks} />
        <Kpi label="Исполнено" value={done} foot={`${pct}%`} tone="green" icon={CheckCircle2} />
        <Kpi label="В работе" value={inWork} foot={`${total ? Math.round(inWork / total * 100) : 0}%`} tone="amber" icon={Loader} />
        <Kpi label="Просрочено" value={overdue} foot="срок прошел, не исполнено" tone="slate" icon={AlertTriangle} />
        <Kpi label="Областей ≥ 70%" value={loaded.filter(s => s.pct >= 70).length} foot={`ниже 40%: ${loaded.filter(s => s.pct < 40).length}`} tone="blue" icon={MapPinned} />
      </div>

      {/* Карта и рейтинг */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.65fr) minmax(300px, 1fr)', gap: 16 }} className="debureau-2col">
        <div className="card" style={{ padding: '16px 20px' }}>
          <div className="card-title-row" style={{ marginBottom: 8 }}>
            <div className="card-title">Исполнение планов по регионам</div>
            <div className="card-meta">Нажмите на регион, чтобы открыть его план</div>
          </div>
          <RegionPctMap rows={summary} selected={openRegion} onClickRegion={setOpenRegion} />
        </div>
        <div className="card" style={{ padding: '16px 20px' }}>
          <div className="card-title-row" style={{ marginBottom: 8 }}>
            <div className="card-title">Рейтинг регионов</div>
            <div className="card-meta">доля исполненных · просрочено</div>
          </div>
          <Rating rows={summary} onOpen={setOpenRegion} />
        </div>
      </div>

      {/* Темы */}
      <div className="card" style={{ padding: '16px 20px' }}>
        <div className="card-title-row" style={{ marginBottom: 10 }}>
          <div className="card-title">Сравнение по темам</div>
          <div className="card-meta">исполнено / всего мер; пунктир: тема не отражена в плане региона</div>
        </div>
        <ThemeMatrix measures={scoped} onOpen={setOpenRegion} />
      </div>

      {/* Все меры */}
      <div className="card" style={{ padding: '16px 20px' }}>
        <div className="card-title-row" style={{ marginBottom: 10 }}>
          <div className="card-title">Все меры планов</div>
          <div className="card-meta">{tableRows.length} мер</div>
        </div>
        <div className="filters-row" style={{ marginBottom: 10 }}>
          <input className="search-input" placeholder="Поиск по мере или исполнителю…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
          <select className="filter-select" value={region} onChange={e => { setRegion(e.target.value); setPage(1); }}>
            <option value={ALL}>Все регионы</option>
            {KZ_REGIONS_RU.map(r => <option key={r} value={r}>{r}</option>)}
          </select>
        </div>
        <div style={{ overflowX: 'auto' }}>
          <table className="data-table" style={{ minWidth: 980 }}>
            <thead>
              <tr>
                <th style={{ width: 150 }}>Регион</th><th style={{ width: 36 }}>№</th><th>Мера</th><th style={{ width: 170 }}>Тема</th>
                <th style={{ width: 170 }}>Исполнитель</th><th style={{ width: 92 }}>Срок</th><th style={{ width: 110 }}>Статус</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map(m => (
                <tr key={m.id}>
                  <td><button type="button" onClick={() => setOpenRegion(m.region)} style={{ background: 'none', border: 'none', padding: 0, color: '#2563eb', cursor: 'pointer', fontSize: 13, textAlign: 'left' }}>{shortRegion(m.region)}</button></td>
                  <td style={{ color: 'hsl(var(--fg-meta))' }}>{m.num}</td>
                  <td>{m.title}</td>
                  <td style={{ fontSize: 12 }}>{m.theme}</td>
                  <td style={{ fontSize: 12 }}>{m.responsible}</td>
                  <td style={{ fontSize: 12, color: isOverdue(m) ? '#dc2626' : undefined }}>{fmtDate(m.deadline)}</td>
                  <td><StatusPill m={m} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="pager" style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'flex-end', marginTop: 10, fontSize: 12 }}>
          <button className="btn-secondary" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Назад</button>
          <span className="pager-info">{page} из {pages}</span>
          <button className="btn-secondary" disabled={page >= pages} onClick={() => setPage(p => p + 1)}>Вперед</button>
        </div>
      </div>

      {openRegion && (
        <RegionPlanModal region={openRegion} measures={scoped} summary={summary.find(s => s.region === openRegion)} onClose={() => setOpenRegion(null)} />
      )}
    </div>
  );
}
