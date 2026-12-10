import { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { ListChecks, CheckCircle2, Loader, AlertTriangle, HelpCircle, ArrowRightLeft, Download, X, Undo2, Upload, FileSpreadsheet, Copy, ChevronUp, ChevronDown, ArrowRight, Wrench } from 'lucide-react';
import RegionPctMap from '@/components/RegionPctMap';
import RegistryPage from '@/pages/RegistryPage';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { downloadWithAuth } from '@/lib/download';
import { shortRegion } from '@/lib/kzRegions';
import { pctColor, statusParts, toRegionSummaries, type MioSummary, type RegionSummary } from '@/lib/debureau';
import type { AuthUser } from '@/pages/LoginPage';
import type { RegistryDrillDown, RegionsIntent } from '@/App';

function Kpi({ label, value, foot, tone, icon: Icon, onOpen, openLabel }: {
  label: string; value: number; foot?: string; tone: 'blue' | 'green' | 'amber' | 'slate' | 'red'; icon: React.ElementType;
  /** Карточка, которая открывает список: вся карточка нажимается, внизу явная подпись. */
  onOpen?: () => void; openLabel?: string;
}) {
  const body = (
    <>
      <div className="kpi-top">
        <div className="kpi-label">{label}</div>
        <div className="kpi-icon"><Icon size={16} strokeWidth={1.5} /></div>
      </div>
      <div className="kpi-value">{value.toLocaleString('ru')}</div>
      <div className="kpi-foot"><span className="kpi-pct">{foot ?? ''}</span><span /></div>
      {onOpen && <div className="kpi-open" style={{ marginTop: 6, display: 'inline-flex', alignItems: 'center', gap: 4 }}>{openLabel} <ArrowRight size={13} /></div>}
    </>
  );
  if (!onOpen) return <div className={`kpi-card kpi-card--${tone}`}>{body}</div>;
  return (
    <div className={`kpi-card kpi-card--${tone} kpi-card--clickable`} role="button" tabIndex={0} onClick={onOpen}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}>
      {body}
    </div>
  );
}

function Bar({ pct }: { pct: number }) {
  return (
    <div style={{ height: 6, flex: 1, minWidth: 40, background: 'hsl(var(--border))', borderRadius: 4, overflow: 'hidden' }}>
      <div style={{ height: '100%', width: `${pct}%`, background: pctColor(pct), borderRadius: 4 }} />
    </div>
  );
}

// ─── рейтинг регионов ────────────────────────────────────────────────────────

export type SortKey = 'low' | 'overdue' | 'open' | 'top';
// Осталось исполнить: все, кроме исполненных и не поддерживаемых (снятых).
const openOf = (r: RegionSummary) => Math.max(0, r.total - r.done - r.excluded);

const SORTS: [SortKey, string][] = [
  ['low', 'Низкое исполнение'],
  ['overdue', 'Больше просрочек'],
  ['open', 'Больше остаток'],
  ['top', 'Лидеры исполнения'],
];
const SORT_FN: Record<SortKey, (a: RegionSummary, b: RegionSummary) => number> = {
  low: (a, b) => a.pct - b.pct || b.overdue - a.overdue,
  overdue: (a, b) => b.overdue - a.overdue || a.pct - b.pct,
  open: (a, b) => openOf(b) - openOf(a) || a.pct - b.pct,
  top: (a, b) => b.pct - a.pct || openOf(a) - openOf(b),
};

function Segmented<T extends string>({ value, onChange, options, small }: { value: T; onChange: (v: T) => void; options: [T, string][]; small?: boolean }) {
  return (
    <div role="tablist" style={{ display: 'inline-flex', padding: 3, borderRadius: 10, background: 'hsl(var(--bg-elevated))', gap: 2, maxWidth: '100%' }}>
      {options.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          style={{ border: 'none', cursor: 'pointer', borderRadius: 8, padding: small ? '6px 10px' : '8px 14px', minHeight: small ? 32 : 40,
            fontSize: small ? 12 : 13, fontWeight: value === k ? 600 : 500, whiteSpace: 'nowrap',
            background: value === k ? 'hsl(var(--bg-card))' : 'transparent', boxShadow: value === k ? '0 1px 3px rgba(0,0,0,.12)' : 'none',
            color: value === k ? 'hsl(var(--fg-headline))' : 'hsl(var(--fg-meta))' }}>
          {label}
        </button>
      ))}
    </div>
  );
}

// Список регионов: основной инструмент сравнения. Полное название, вторая строка
// «исполнено из всего · доля · просрочено». Выбранный на карте регион подсвечивается
// и прокручивается в видимую часть списка.
function Rating({ rows, selected, onOpen, sort, onSort, maxHeight }: {
  rows: RegionSummary[]; selected: string; onOpen: (r: string) => void; sort: SortKey; onSort: (s: SortKey) => void; maxHeight?: number;
}) {
  const withData = rows.filter(r => r.total > 0).sort(SORT_FN[sort]);
  const without = rows.filter(r => r.total === 0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const box = listRef.current;
    if (!box || !selected) return;
    const row = box.querySelector<HTMLElement>(`[data-region="${CSS.escape(selected)}"]`);
    if (!row) return;
    if (box.scrollHeight > box.clientHeight) {
      // Прокручиваем только сам список, страница остается на месте.
      const top = row.offsetTop - box.clientHeight / 2 + row.offsetHeight / 2;
      box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
  }, [selected, sort]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <label className="region-sort">
        Сортировка
        <select className="filter-select" value={sort} onChange={e => onSort(e.target.value as SortKey)}>
          {SORTS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </select>
      </label>
      {withData.length === 0 && (
        <div style={{ fontSize: 13, color: 'hsl(var(--fg-meta))', padding: '8px 0 12px' }}>Рекомендаций МИО пока нет.</div>
      )}
      <div ref={listRef} className="region-rating-list" style={{ position: 'relative', ...(maxHeight ? { maxHeight, overflowY: 'auto' } : {}) }}>
        {withData.map((r, i) => (
          <button key={r.region} type="button" data-region={r.region} aria-pressed={selected === r.region}
            className={`region-row${selected === r.region ? ' selected' : ''}`}
            onClick={() => onOpen(selected === r.region ? '' : r.region)}
            title={`${r.region}: исполнено ${r.done} из ${r.total}, осталось ${openOf(r)}, просрочено ${r.overdue}`}>
            <span className="region-row-rank">{i + 1}</span>
            <span style={{ minWidth: 0 }}>
              <span className="region-row-name" style={{ display: 'block' }}>{r.region}</span>
              <span className="region-row-stats" style={{ display: 'block' }}>
                {r.done} из {r.total} · <b style={{ color: pctColor(r.pct) }}>{r.pct}%</b> · <span className={r.overdue ? 'od' : 'od-zero'}>{r.overdue} просрочено</span>
                {sort === 'open' && <> · осталось {openOf(r)}</>}
              </span>
            </span>
            <span className="region-row-side">
              <span className="region-row-pct" style={{ color: pctColor(r.pct) }}>{r.pct}%</span>
              <span style={{ display: 'flex', width: '100%' }}><Bar pct={r.pct} /></span>
            </span>
          </button>
        ))}
        {without.map(r => (
          <button key={r.region} type="button" data-region={r.region} className={`region-row${selected === r.region ? ' selected' : ''}`}
            onClick={() => onOpen(selected === r.region ? '' : r.region)}>
            <span className="region-row-rank">·</span>
            <span className="region-row-name">{r.region}</span>
            <span className="region-row-stats" style={{ textAlign: 'right', color: 'hsl(var(--fg-meta))' }}>нет рекомендаций</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ─── плитки: одинаковые квадраты, расположение примерно как на карте ─────────

const TILE_ORDER: [string, string][] = [
  ['Западно-Казахстанская область', 'ЗКО'], ['Актюбинская область', 'Актюб.'], ['Костанайская область', 'Кост.'], ['Северо-Казахстанская область', 'СКО'],
  ['Атырауская область', 'Атырау'], ['Область Ұлытау', 'Ұлытау'], ['Акмолинская область', 'Акмол.'], ['Павлодарская область', 'Павл.'],
  ['Мангистауская область', 'Манг.'], ['Карагандинская область', 'Караг.'], ['город Астана', 'Астана'], ['Восточно-Казахстанская область', 'ВКО'],
  ['Кызылординская область', 'Кызыл.'], ['Туркестанская область', 'Турк.'], ['Жамбылская область', 'Жамб.'], ['Область Абай', 'Абай'],
  ['город Шымкент', 'Шымкент'], ['Алматинская область', 'Алмат.'], ['город Алматы', 'Алматы'], ['Область Жетісу', 'Жетісу'],
];

function TileGrid({ rows, selected, onOpen }: { rows: RegionSummary[]; selected: string; onOpen: (r: string) => void }) {
  const by = new Map(rows.map(r => [r.region, r]));
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 6 }}>
        {TILE_ORDER.map(([region, abbr]) => {
          const r = by.get(region);
          const has = !!r && r.total > 0;
          const sel = selected === region;
          return (
            <button key={region} type="button" onClick={() => onOpen(sel ? '' : region)} title={region}
              style={{ aspectRatio: '1 / 1', minHeight: 44, border: sel ? '2px solid hsl(var(--fg-headline))' : '2px solid transparent', borderRadius: 10, cursor: 'pointer',
                background: has ? pctColor(r!.pct) : '#cbd5e1', color: has ? '#fff' : '#475569', padding: 4,
                display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, textAlign: 'center', lineHeight: 1.15 }}>
              <span style={{ fontSize: 12, fontWeight: 700 }}>{abbr}</span>
              {has ? <>
                <span style={{ fontSize: 15, fontWeight: 700 }}>{r!.pct}%</span>
                <span style={{ fontSize: 10.5, opacity: .95 }}>{r!.done} из {r!.total}</span>
              </> : <span style={{ fontSize: 10.5 }}>нет рекомендаций</span>}
            </button>
          );
        })}
      </div>
      <div style={{ fontSize: 11, color: 'hsl(var(--fg-meta))', marginTop: 8 }}>Плитки одного размера, расположение приблизительно повторяет карту.</div>
    </div>
  );
}

// Города республиканского значения на карте слишком мелкие для нажатия.
function CityButtons({ rows, selected, onOpen }: { rows: RegionSummary[]; selected: string; onOpen: (r: string) => void }) {
  const by = new Map(rows.map(r => [r.region, r]));
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 6, marginTop: 8 }}>
      {['город Астана', 'город Алматы', 'город Шымкент'].map(c => {
        const r = by.get(c);
        const has = !!r && r.total > 0;
        const sel = selected === c;
        return (
          <button key={c} type="button" onClick={() => onOpen(sel ? '' : c)}
            style={{ minHeight: 48, minWidth: 0, borderRadius: 10, cursor: 'pointer', padding: '4px 6px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 1,
              border: sel ? '2px solid hsl(var(--fg-headline))' : '1px solid hsl(var(--border))', boxShadow: `inset 5px 0 0 ${has ? pctColor(r!.pct) : '#cbd5e1'}`, background: 'hsl(var(--bg-card))', fontSize: 12.5 }}>
            <span style={{ color: 'hsl(var(--fg-headline))', fontWeight: 500 }}>{shortRegion(c).replace('г. ', '')}</span>
            {has ? <>
              <b style={{ color: pctColor(r!.pct), fontSize: 13 }}>{r!.pct}%</b>
              <span style={{ fontSize: 11, color: 'hsl(var(--fg-meta))', whiteSpace: 'nowrap' }}>{r!.done} из {r!.total}</span>
            </> : <span style={{ fontSize: 11, color: 'hsl(var(--fg-meta))' }}>нет рекомендаций</span>}
          </button>
        );
      })}
    </div>
  );
}

// Нижняя выдвижная карточка выбранного региона (телефон).
function RegionSheet({ rows, region, onClose, onGo, onOpenOverdue }: { rows: RegionSummary[]; region: string; onClose: () => void; onGo: () => void; onOpenOverdue?: () => void }) {
  const [open, setOpen] = useState(false);
  const r = rows.find(x => x.region === region);
  if (!r) return null;
  return (
    <div role="dialog" aria-label={region} style={{ position: 'fixed', left: 0, right: 0, bottom: 0, zIndex: 900, background: 'hsl(var(--bg-card))',
      borderRadius: '16px 16px 0 0', boxShadow: '0 -6px 24px rgba(0,0,0,.18)', maxHeight: open ? '80vh' : 90 + 'px', height: open ? '80vh' : 'auto',
      display: 'flex', flexDirection: 'column', paddingBottom: 'env(safe-area-inset-bottom, 0px)', transition: 'max-height .2s' }}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-label={open ? 'Свернуть' : 'Развернуть'}
        style={{ border: 'none', background: 'none', padding: '8px 0 0', cursor: 'pointer', display: 'flex', justifyContent: 'center' }}>
        <span style={{ width: 40, height: 4, borderRadius: 2, background: 'hsl(var(--border))' }} />
      </button>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 12px 10px 16px', minHeight: 60 }}>
        <div style={{ flex: 1, minWidth: 0 }} onClick={() => setOpen(o => !o)}>
          <div style={{ fontWeight: 700, fontSize: 15, color: 'hsl(var(--fg-headline))' }}>{region}</div>
          <div style={{ fontSize: 12.5, color: 'hsl(var(--fg-body))', marginTop: 2 }}>
            {r.total ? <>Исполнено <b style={{ color: pctColor(r.pct) }}>{r.done} из {r.total} · {r.pct}%</b>, просрочено {r.overdue}</> : 'Нет рекомендаций'}
          </div>
        </div>
        <button type="button" className="btn-secondary" style={{ minHeight: 44, minWidth: 44, padding: '0 10px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setOpen(o => !o)} aria-label={open ? 'Свернуть' : 'Подробнее'}>{open ? <ChevronDown size={18} /> : <ChevronUp size={18} />}</button>
        <button type="button" className="btn-secondary" style={{ minHeight: 44, minWidth: 44, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={onClose} aria-label="Закрыть"><X size={18} /></button>
      </div>
      {open && (
        <div style={{ overflowY: 'auto', padding: '0 16px 16px', flex: 1 }}>
          <RegionPanel rows={rows} region={region} onReset={onClose} onGo={() => { setOpen(false); onGo(); }} onOpenOverdue={onOpenOverdue ? () => { setOpen(false); onOpenOverdue(); } : undefined} flat />
        </div>
      )}
    </div>
  );
}

function useIsMobile() {
  const q = '(max-width: 640px)';
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return m;
}

// ─── статусы по регионам ─────────────────────────────────────────────────────

// Части полосы не пересекаются: просроченные вынесены из «В работе» и «Без статуса»,
// поэтому сумма частей равна числу рекомендаций (см. statusParts).
const SEG = [
  { key: 'done', label: 'Исполнено', color: '#16a34a' },
  { key: 'inWork', label: 'В работе в срок', color: '#d97706' },
  { key: 'overdue', label: 'Просрочено', color: '#dc2626' },
  { key: 'excluded', label: 'Не поддерживается', color: '#94a3b8' },
  { key: 'rest', label: 'Без статуса', color: '#e2e8f0' },
] as const;

// ─── сводка под картой: страна или выбранный регион ──────────────────────────

interface OverdueItem { id: number; mio_no: number | null; region?: string; proposal_text: string; due_raw: string; status_normalized: string }

function RegionPanel({ rows, region, onReset, onGo, onOpenOverdue, flat }: { rows: RegionSummary[]; region: string; onReset: () => void; onGo: () => void; onOpenOverdue?: () => void; flat?: boolean }) {
  const list = region ? rows.filter(r => r.region === region) : rows;
  const sum = (k: 'total' | 'done' | 'inWork' | 'excluded' | 'overdue' | 'overdueInWork') => list.reduce((a, r) => a + r[k], 0);
  const total = sum('total');
  const inWorkAll = sum('inWork');
  const v = statusParts({ total, done: sum('done'), inWork: inWorkAll, overdue: sum('overdue'), overdueInWork: sum('overdueInWork'), excluded: sum('excluded') });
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
    <div style={{ marginTop: flat ? 0 : 14, paddingTop: flat ? 0 : 14, borderTop: flat ? 'none' : '1px solid hsl(var(--border-hair))', display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        {!flat && <div style={{ fontSize: 14, fontWeight: 600, color: 'hsl(var(--fg-headline))' }}>{region || 'Все регионы'}</div>}
        {!flat && <div style={{ fontSize: 12.5, color: 'hsl(var(--fg-meta))' }}>{total} рекомендаций</div>}
        {!flat && <span style={{ flex: 1 }} />}
        {region && <button className="btn-secondary" style={{ padding: flat ? '10px 14px' : '4px 10px', fontSize: flat ? 13 : 12, width: flat ? '100%' : undefined }} onClick={onGo}>{flat ? 'Показать рекомендации региона' : 'К рекомендациям региона'}</button>}
        {region && !flat && <button className="btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={onReset}>Все регионы</button>}
      </div>
      <div style={{ display: 'flex', height: 12, borderRadius: 6, overflow: 'hidden', background: 'hsl(var(--border))' }}>
        {SEG.map(s => v[s.key] ? <span key={s.key} style={{ width: `${v[s.key] / total * 100}%`, background: s.color }} /> : null)}
      </div>
      <div className="deb-tiles" style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 8 }}>
        {SEG.map(s => ({ key: s.key, label: s.label, n: v[s.key], color: s.color })).map(x => (
          <div key={x.label} style={{ padding: '6px 10px', borderRadius: 8, background: 'hsl(var(--bg-elevated))' }}
            title={x.key === 'inWork' ? `Всего в работе ${inWorkAll}, из них просрочено ${inWorkAll - x.n}` : x.key === 'overdue' ? 'Не закрыто, срок истек' : undefined}>
            <div style={{ fontSize: 11, color: 'hsl(var(--fg-meta))', display: 'flex', alignItems: 'center', gap: 5 }}>
              <span style={{ width: 8, height: 8, borderRadius: 2, background: x.color, border: x.color === '#e2e8f0' ? '1px solid #cbd5e1' : 'none' }} />{x.label}
            </div>
            <div style={{ fontSize: 16, fontWeight: 700, color: 'hsl(var(--fg-headline))' }}>{x.n} <span style={{ fontSize: 12, fontWeight: 500, color: 'hsl(var(--fg-meta))' }}>{p(x.n)}%</span></div>
            {x.key === 'inWork' && inWorkAll !== x.n && <div style={{ fontSize: 11, color: 'hsl(var(--fg-meta))' }}>всего в работе {inWorkAll}</div>}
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
          {onOpenOverdue && (
            <div style={{ marginTop: 8 }}>
              <button type="button" className="open-list-btn open-list-btn--danger" onClick={onOpenOverdue}>
                Открыть просроченные{data.total ? ` (${data.total})` : ''} <ArrowRight size={14} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatusBreakdown({ rows, selected, onOpen }: { rows: RegionSummary[]; selected: string; onOpen: (r: string) => void }) {
  const data = rows.filter(r => r.total > 0)
    .map(r => ({ region: r.region, total: r.total, pct: r.pct, ...statusParts(r) }))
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
          {['Всего', 'Исполнено', 'В работе в срок', 'Просрочено', 'Не поддерж.', 'Без статуса'].map(h => <span key={h} className="deb-sb-hcol" style={head}>{h}</span>)}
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
            {num(r.inWork, r.total, undefined, 'В работе в срок')}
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

export default function DebureauPage({ user, intent, onIntentApplied }: { user: AuthUser; intent?: RegionsIntent | null; onIntentApplied?: () => void }) {
  const [region, setRegion] = useState('');
  const isMobile = useIsMobile();
  // На телефоне по умолчанию список: карта Казахстана на узком экране мелкая.
  const [mode, setMode] = useState<'map' | 'tiles' | 'list'>(() => (typeof window !== 'undefined' && window.matchMedia('(max-width: 640px)').matches ? 'list' : 'map'));
  // По умолчанию сверху регионы с низким исполнением: руководителю сразу видно, где нужна помощь.
  const [sort, setSort] = useState<SortKey>(intent?.sort ?? 'low');
  const [tableDrill, setTableDrill] = useState<RegistryDrillDown | null>(null);
  const [transferOpen, setTransferOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [dedupeOpen, setDedupeOpen] = useState(false);
  const [exportError, setExportError] = useState('');
  const actionsRef = useRef<HTMLDetailsElement>(null);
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
  const overdueInWork = withData.reduce((a, r) => a + r.overdueInWork, 0);
  const noStatus = withData.reduce((a, r) => a + r.noStatus, 0);
  const excluded = withData.reduce((a, r) => a + r.excluded, 0);
  const pct = (n: number) => (total ? `${n} из ${total} · ${Math.round(n / total * 100)}%` : '');

  // Переход с дашборда: выбрать регион и сортировку.
  useEffect(() => {
    if (!intent) return;
    if (intent.sort) setSort(intent.sort);
    if (intent.region !== undefined) setRegion(intent.region);
    if (intent.overdue || intent.status) {
      setTableDrill({ overdue: intent.overdue, status: intent.status });
      requestAnimationFrame(() => requestAnimationFrame(goToTable));
    }
    onIntentApplied?.();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent]);

  // Выбор региона только фильтрует таблицу, страница не прокручивается.
  function openRegion(r: string) { setRegion(r); }
  function goToTable() { document.getElementById('mio-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  // Карточка и кнопка «Просрочено» открывают список просроченных (с учетом выбранного региона).
  function openOverdue() {
    setTableDrill({ overdue: true });
    requestAnimationFrame(goToTable);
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
    <div className="content debureau-page" style={{ gap: 16 }}>

      <div className="deb-toolbar" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <div className="deb-toolbar-desc" style={{ fontSize: 13, color: 'hsl(var(--fg-meta))', flex: '1 1 260px', minWidth: 0 }}>
          Рекомендации по дебюрократизации местных исполнительных органов: {withData.length} из 20 регионов
        </div>
        {exportError && <span style={{ fontSize: 12, color: '#dc2626' }}>{exportError}</span>}
        {(isAdmin || canExport) && (
          // Служебные операции свернуты в одно меню, чтобы не занимать первый экран.
          <details className="deb-actions" ref={actionsRef}>
            <summary className="btn-secondary"><Wrench size={14} />Действия с данными<ChevronDown size={14} /></summary>
            <div className="deb-actions-menu" onClick={() => actionsRef.current?.removeAttribute('open')}>
              {isAdmin && <button type="button" onClick={() => setImportOpen(true)}><Upload size={14} />Загрузить планы</button>}
              {isAdmin && <button type="button" onClick={() => setTransferOpen(true)}><ArrowRightLeft size={14} />Перенести из реестра</button>}
              {isAdmin && <button type="button" onClick={() => setDedupeOpen(true)}><Copy size={14} />Проверить дубли</button>}
              {canExport && <button type="button" onClick={exportExcel}><Download size={14} />Скачать Excel{region ? ' по региону' : ''}</button>}
            </div>
          </details>
        )}
      </div>

      <div className="kpi-grid">
        <Kpi label="Рекомендаций" value={total} foot={`${withData.length} из 20 регионов`} tone="blue" icon={ListChecks} />
        <Kpi label="Исполнено" value={done} foot={pct(done)} tone="green" icon={CheckCircle2} />
        <Kpi label="В работе" value={inWork} foot={overdueInWork ? `${pct(inWork)}; из них просрочено ${overdueInWork}` : pct(inWork)} tone="amber" icon={Loader} />
        <Kpi label="Просрочено" value={overdue} foot={pct(overdue)} tone="red" icon={AlertTriangle}
          onOpen={overdue ? openOverdue : undefined} openLabel="Открыть просроченные" />
        <Kpi label="Не поддерживается" value={excluded} foot={noStatus ? `${pct(excluded)}; без статуса ${noStatus}` : pct(excluded)} tone="slate" icon={HelpCircle} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: isMobile || mode === 'list' ? 'minmax(0, 1fr)' : 'minmax(0, 1.65fr) minmax(300px, 1fr)', gap: 16 }} className="debureau-2col">
        <div className="card" style={{ padding: isMobile ? '14px 14px' : '16px 20px' }}>
          <div className="card-title-row" style={{ marginBottom: 10 }}>
            <div className="card-title">Исполнение рекомендаций по регионам</div>
            <Segmented value={mode} onChange={setMode} options={[['map', 'Карта'], ['tiles', 'Плитки'], ['list', 'Список']]} />
          </div>
          {mode === 'map' && <>
            <RegionPctMap rows={rows} selected={region} onClickRegion={r => openRegion(region === r ? '' : r)} compact={isMobile} />
            {isMobile && <CityButtons rows={rows} selected={region} onOpen={openRegion} />}
          </>}
          {mode === 'tiles' && <TileGrid rows={rows} selected={region} onOpen={openRegion} />}
          {mode === 'list' && <Rating rows={rows} selected={region} onOpen={openRegion} sort={sort} onSort={setSort} />}
          <RegionPanel rows={rows} region={isMobile ? '' : region} onReset={() => setRegion('')} onGo={goToTable} onOpenOverdue={openOverdue} />
        </div>
        {!isMobile && mode !== 'list' && (
          <div className="card" style={{ padding: '16px 20px' }}>
            <div className="card-title-row" style={{ marginBottom: 8 }}>
              <div className="card-title">Рейтинг регионов</div>
              <div className="card-meta">исполнено из всего · доля · просрочено</div>
            </div>
            <Rating rows={rows} selected={region} onOpen={openRegion} sort={sort} onSort={setSort} maxHeight={640} />
          </div>
        )}
      </div>

      {withData.length > 0 && (
        <div className="card" style={{ padding: '16px 20px' }}>
          <div className="card-title-row" style={{ marginBottom: 10 }}>
            <div className="card-title">Статусы по регионам</div>
            <div className="card-meta">число и доля от рекомендаций региона; части не пересекаются и в сумме дают «Всего»</div>
          </div>
          <StatusBreakdown rows={rows} selected={region} onOpen={openRegion} />
        </div>
      )}

      <div id="mio-table" style={{ scrollMarginTop: 64 }}>
        <RegistryPage user={user} section="mio" region={region} regions={summary.regions} onRegionChange={setRegion}
          drillDown={tableDrill} onDrillDownApplied={() => setTableDrill(null)} />
      </div>

      {importOpen && <ImportModal regions={summary.regions} initialRegion={region} onClose={() => setImportOpen(false)} />}
      {isMobile && region && <RegionSheet key={region} rows={rows} region={region} onClose={() => setRegion('')} onGo={goToTable} onOpenOverdue={openOverdue} />}
      {isMobile && region && <div style={{ height: 90 }} />}
      {dedupeOpen && <DedupeModal onClose={() => setDedupeOpen(false)} />}
      {transferOpen && <TransferModal regions={summary.regions} onClose={() => setTransferOpen(false)} />}
    </div>
  );
}
