import { useEffect, useRef, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';
import { KZ_REGION_EN_TO_RU } from '@/lib/kzRegions';
import { pctColor, type RegionSummary } from '@/lib/debureau';

// Карта Казахстана с окраской регионов по доле исполнения плана.
// Основа та же, что у карты кейсов ТД (KazakhstanMap), но шкала и подсказка свои.

interface GeoFeature {
  type: 'Feature';
  properties: { name: string; [k: string]: unknown };
  geometry: GeoPermissibleObjects;
}

// У городов на карте мало места: процент для них виден в подсказке и рейтинге.
const CITIES = new Set(['Astana', 'Almaty (city)', 'Shymkent (city)']);

const W = 800;
const H = 500;

export default function RegionPctMap({ rows, selected, onClickRegion }: {
  rows: RegionSummary[];
  selected?: string | null;
  onClickRegion: (region: string) => void;
}) {
  const [features, setFeatures] = useState<GeoFeature[]>([]);
  const [hover, setHover] = useState<{ region: string; x: number; y: number; w: number } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const byRegion = new Map(rows.map(r => [r.region, r]));

  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}kz.json`).then(r => r.json()).then(d => setFeatures(d.features as GeoFeature[]));
  }, []);

  const projection = geoMercator().fitSize([W, H], { type: 'FeatureCollection', features } as GeoPermissibleObjects);
  const path = geoPath(projection);

  function move(e: React.MouseEvent, region: string) {
    const rect = wrapRef.current!.getBoundingClientRect();
    setHover({ region, x: e.clientX - rect.left, y: e.clientY - rect.top, w: rect.width });
  }

  const hs = hover ? byRegion.get(hover.region) : undefined;

  return (
    <div ref={wrapRef} style={{ position: 'relative', width: '100%' }}>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', height: 'auto', display: 'block' }} onMouseLeave={() => setHover(null)}>
        {features.map(f => {
          const region = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
          const s = byRegion.get(region);
          const active = hover?.region === region || selected === region;
          const center = path.centroid(f.geometry);
          return (
            <g key={f.properties.name}>
              <path
                d={path(f.geometry) ?? ''}
                fill={pctColor(s && s.total ? s.pct : null)}
                fillOpacity={active ? 1 : 0.82}
                stroke="white"
                strokeWidth={0.8}
                style={{ cursor: 'pointer', transition: 'fill-opacity .12s' }}
                onMouseMove={e => move(e, region)}
                onClick={() => onClickRegion(region)}
              />
              {s && s.total > 0 && !CITIES.has(f.properties.name) && !Number.isNaN(center[0]) && (
                <text x={center[0]} y={center[1]} textAnchor="middle"
                  style={{ fontSize: 13, fontWeight: 700, fill: '#fff', pointerEvents: 'none', paintOrder: 'stroke', stroke: 'rgba(0,0,0,.25)', strokeWidth: 2 }}>
                  <tspan x={center[0]} dy="-0.2em">{s.done} из {s.total}</tspan>
                  <tspan x={center[0]} dy="1.15em" style={{ fontSize: 12 }}>{s.pct}%</tspan>
                </text>
              )}
            </g>
          );
        })}
        {/* Контур выбранного и наведенного региона рисуется поверх соседей, иначе его частично перекрывают их границы. */}
        {features.filter(f => {
          const region = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
          return region === selected || region === hover?.region;
        }).map(f => {
          const region = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
          return (
            <path key={`outline-${f.properties.name}`} d={path(f.geometry) ?? ''} fill="none" pointerEvents="none"
              stroke={region === selected ? 'hsl(var(--fg-headline))' : '#fff'} strokeWidth={region === selected ? 2.5 : 2} />
          );
        })}
      </svg>

      {hover && (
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
          ) : <div style={{ color: 'hsl(var(--muted-foreground))' }}>Рекомендаций нет</div>}
          <div style={{ marginTop: 4, fontSize: 11, color: 'hsl(var(--fg-meta))' }}>Нажмите, чтобы показать рекомендации региона</div>
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 8, fontSize: 11, color: 'hsl(var(--muted-foreground))' }}>
        <span>0%</span>
        <div style={{ width: 'min(180px, 40%)', height: 8, borderRadius: 4, background: `linear-gradient(90deg, ${pctColor(0)}, ${pctColor(50)}, ${pctColor(100)})` }} />
        <span style={{ whiteSpace: 'nowrap' }}>100% исполнено</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap' }}>
          <span style={{ width: 10, height: 10, borderRadius: 2, background: '#cbd5e1' }} /> рекомендаций нет
        </span>
      </div>
    </div>
  );
}
