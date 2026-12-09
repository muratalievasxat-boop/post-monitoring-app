import { useEffect, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';
import { Plus, Minus, RotateCcw, Maximize2, X } from 'lucide-react';
import { KZ_REGION_EN_TO_RU } from '@/lib/kzRegions';
import { pctColor, type RegionSummary } from '@/lib/debureau';

// Карта Казахстана с окраской регионов по доле исполнения плана.
// Основа та же, что у карты кейсов ТД (KazakhstanMap), но шкала и подсказка свои.
// compact (телефон): высота 240 px, масштаб двумя пальцами и кнопками, режим на весь экран,
// на карте только проценты, подсказка не показывается (данные региона в нижней карточке).

interface GeoFeature {
  type: 'Feature';
  properties: { name: string; [k: string]: unknown };
  geometry: GeoPermissibleObjects;
}

// У городов на карте мало места: их данные в подсказке, рейтинге и кнопках под картой.
const CITIES = new Set(['Astana', 'Almaty (city)', 'Shymkent (city)']);

const W = 800;
const H = 500;
const MAX_K = 6;

type View = { k: number; x: number; y: number };
const IDENTITY: View = { k: 1, x: 0, y: 0 };

function clampView(v: View): View {
  const k = Math.min(MAX_K, Math.max(1, v.k));
  // Карта не уходит за край: смещение в пределах увеличенной области.
  const x = Math.min(0, Math.max(W - W * k, v.x));
  const y = Math.min(0, Math.max(H - H * k, v.y));
  return { k, x, y };
}

function zoomAt(v: View, factor: number, cx: number, cy: number): View {
  const k = Math.min(MAX_K, Math.max(1, v.k * factor));
  const f = k / v.k;
  return clampView({ k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f });
}

export default function RegionPctMap({ rows, selected, onClickRegion, compact = false }: {
  rows: RegionSummary[];
  selected?: string | null;
  onClickRegion: (region: string) => void;
  compact?: boolean;
}) {
  const [features, setFeatures] = useState<GeoFeature[]>([]);
  const [hover, setHover] = useState<{ region: string; x: number; y: number; w: number } | null>(null);
  const [view, setView] = useState<View>(IDENTITY);
  const [full, setFull] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; dist: number; view: View; mid: [number, number] } | null>(null);
  const byRegion = new Map(rows.map(r => [r.region, r]));

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}kz.json`).then(r => r.json()).then(d => setFeatures(d.features as GeoFeature[]));
  }, []);

  useEffect(() => {
    if (!full) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false); };
    window.addEventListener('keydown', onKey);
    return () => { document.body.style.overflow = prev; window.removeEventListener('keydown', onKey); };
  }, [full]);

  const projection = geoMercator().fitSize([W, H], { type: 'FeatureCollection', features } as GeoPermissibleObjects);
  const path = geoPath(projection);
  const zoomable = compact || full;

  // Координаты указателя в единицах viewBox.
  function toSvg(clientX: number, clientY: number): [number, number] {
    const r = svgRef.current!.getBoundingClientRect();
    const s = Math.min(r.width / W, r.height / H);
    const ox = (r.width - W * s) / 2, oy = (r.height - H * s) / 2;
    return [(clientX - r.left - ox) / s, (clientY - r.top - oy) / s];
  }

  function onPointerDown(e: React.PointerEvent) {
    if (!zoomable) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 1) {
      gesture.current = { moved: false, dist: 0, view, mid: toSvg(pts[0].x, pts[0].y) };
    } else if (pts.length === 2) {
      const [a, b] = pts;
      gesture.current = { moved: true, dist: Math.hypot(a.x - b.x, a.y - b.y), view, mid: toSvg((a.x + b.x) / 2, (a.y + b.y) / 2) };
    }
  }

  function onPointerMove(e: React.PointerEvent) {
    if (!zoomable || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (!g) return;
    const pts = [...pointers.current.values()];
    if (pts.length >= 2) {
      const [a, b] = pts;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (g.dist > 0) setView(zoomAt(g.view, d / g.dist, g.mid[0], g.mid[1]));
    } else if (pts.length === 1) {
      const [px, py] = toSvg(pts[0].x, pts[0].y);
      const dx = px - g.mid[0], dy = py - g.mid[1];
      if (Math.hypot(dx, dy) > 6) g.moved = true;
      if (g.moved && g.view.k > 1) setView(clampView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy }));
    }
  }

  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      // Сразу после жеста не считать касание выбором региона.
      setTimeout(() => { gesture.current = null; }, 0);
    } else if (pointers.current.size === 1 && gesture.current) {
      const [p] = [...pointers.current.values()];
      gesture.current = { moved: true, dist: 0, view, mid: toSvg(p.x, p.y) };
    }
  }

  function click(region: string) {
    if (gesture.current?.moved) return;
    onClickRegion(region);
  }

  function move(e: React.MouseEvent, region: string) {
    if (compact && !full) return;
    const rect = wrapRef.current!.getBoundingClientRect();
    setHover({ region, x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width });
  }

  const hs = hover ? byRegion.get(hover.region) : undefined;
  const short = compact || full;
  const labelSize = (short ? 30 : 13) / view.k;
  const btn: React.CSSProperties = {
    width: 44, height: 44, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: 10, border: '1px solid hsl(var(--border))', background: 'hsl(var(--bg-card))',
    color: 'hsl(var(--fg-headline))', cursor: 'pointer', boxShadow: '0 1px 4px rgba(0,0,0,.08)',
  };

  const map = (
    <div style={{ display: 'flex', flexDirection: 'column', flex: full ? 1 : undefined, minHeight: 0 }}>
      {zoomable && (
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, marginBottom: 6 }}>
          <button type="button" aria-label="Приблизить" style={btn} onClick={() => setView(v => zoomAt(v, 1.6, W / 2, H / 2))}><Plus size={18} /></button>
          <button type="button" aria-label="Отдалить" style={btn} onClick={() => setView(v => zoomAt(v, 1 / 1.6, W / 2, H / 2))}><Minus size={18} /></button>
          {view.k > 1 && <button type="button" aria-label="Сбросить масштаб" style={btn} onClick={() => setView(IDENTITY)}><RotateCcw size={16} /></button>}
          {!full && <button type="button" aria-label="На весь экран" style={btn} onClick={() => setFull(true)}><Maximize2 size={16} /></button>}
        </div>
      )}
    <div ref={wrapRef} style={{ position: 'relative', width: '100%', height: full ? undefined : compact ? 240 : 'auto', flex: full ? 1 : undefined, minHeight: 0 }}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid meet"
        style={{ width: '100%', height: zoomable ? '100%' : 'auto', display: 'block', touchAction: zoomable ? (view.k > 1 || full ? 'none' : 'pan-y') : 'auto', userSelect: 'none' }}
        onMouseLeave={() => setHover(null)}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {features.map(f => {
            const region = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
            const s = byRegion.get(region);
            const active = hover?.region === region || selected === region;
            return (
              <path key={f.properties.name}
                d={path(f.geometry) ?? ''}
                fill={pctColor(s && s.total ? s.pct : null)}
                fillOpacity={active ? 1 : 0.82}
                stroke="white"
                strokeWidth={0.8 / view.k}
                style={{ cursor: 'pointer', transition: 'fill-opacity .12s' }}
                onMouseMove={e => move(e, region)}
                onClick={() => click(region)}
              />
            );
          })}
          {/* Контур выбранного и наведенного региона поверх соседей. */}
          {features.filter(f => {
            const region = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
            return region === selected || region === hover?.region;
          }).map(f => {
            const region = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
            return (
              <path key={`outline-${f.properties.name}`} d={path(f.geometry) ?? ''} fill="none" pointerEvents="none"
                stroke={region === selected ? 'hsl(var(--fg-headline))' : '#fff'} strokeWidth={(region === selected ? 2.5 : 2) / view.k} />
            );
          })}
          {features.map(f => {
            const region = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
            const s = byRegion.get(region);
            const center = path.centroid(f.geometry);
            if (!s || CITIES.has(f.properties.name) || Number.isNaN(center[0])) return null;
            const style = { fontSize: labelSize, fontWeight: 700, fill: '#fff', pointerEvents: 'none' as const, paintOrder: 'stroke' as const, stroke: 'rgba(0,0,0,.3)', strokeWidth: 2 / view.k };
            if (!s.total) return null;
            return short ? (
              <text key={`l-${f.properties.name}`} x={center[0]} y={center[1]} textAnchor="middle" dominantBaseline="middle" style={style}>{s.pct}%</text>
            ) : (
              <text key={`l-${f.properties.name}`} x={center[0]} y={center[1]} textAnchor="middle" style={style}>
                <tspan x={center[0]} dy="-0.2em">{s.done} из {s.total}</tspan>
                <tspan x={center[0]} dy="1.15em" style={{ fontSize: 12 / view.k }}>{s.pct}%</tspan>
              </text>
            );
          })}
        </g>
      </svg>


      {hover && !(compact && !full) && (
        <div style={{
          position: 'absolute', left: Math.max(0, Math.min(hover.x + 12, hover.w - 240)), top: hover.y + 12,
          width: 228, background: 'hsl(var(--bg-card))', border: '1px solid hsl(var(--border))', borderRadius: 8,
          padding: '8px 12px', fontSize: 12, pointerEvents: 'none', boxShadow: '0 4px 16px rgba(0,0,0,.15)', zIndex: 20,
        }}>
          <div style={{ fontWeight: 700, marginBottom: 4, color: 'hsl(var(--fg-headline))' }}>{hover.region}</div>
          {hs && hs.total ? (
            <div style={{ color: 'hsl(var(--muted-foreground))', lineHeight: 1.55 }}>
              Исполнено <b style={{ color: pctColor(hs.pct) }}>{hs.done} из {hs.total} ({hs.pct}%)</b><br />
              В работе {hs.inWork} · Без статуса {hs.noStatus}<br />
              Просрочено <b style={{ color: hs.overdue ? '#dc2626' : 'inherit' }}>{hs.overdue}</b>
            </div>
          ) : <div style={{ color: 'hsl(var(--muted-foreground))' }}>Нет рекомендаций</div>}
          <div style={{ marginTop: 4, fontSize: 11, color: 'hsl(var(--fg-meta))' }}>Нажмите, чтобы показать рекомендации региона</div>
        </div>
      )}
    </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 8, fontSize: 11, color: 'hsl(var(--muted-foreground))' }}>
        <span>0%</span>
        <div style={{ width: 'min(180px, 40%)', height: 8, borderRadius: 4, background: `linear-gradient(90deg, ${pctColor(0)}, ${pctColor(50)}, ${pctColor(100)})` }} />
        <span style={{ whiteSpace: 'nowrap' }}>100% исполнено</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#cbd5e1' }} /> нет рекомендаций
        </span>
      </div>
    </div>
  );

  if (!full) return map;
  return (
    <div role="dialog" aria-label="Карта на весь экран" style={{ position: 'fixed', inset: 0, zIndex: 1100, background: 'hsl(var(--bg-card))', padding: '12px 12px calc(12px + env(safe-area-inset-bottom, 0px))', display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, height: 40 }}>
        <div style={{ fontWeight: 600, color: 'hsl(var(--fg-headline))', flex: 1 }}>Исполнение по регионам</div>
        <button type="button" aria-label="Закрыть" style={btn} onClick={() => { setFull(false); setView(IDENTITY); }}><X size={18} /></button>
      </div>
      {map}
    </div>
  );
}
