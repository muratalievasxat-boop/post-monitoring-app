import { useEffect, useMemo, useState } from 'react';
import { geoMercator, geoPath } from 'd3-geo';
import type { GeoPermissibleObjects } from 'd3-geo';
import { KZ_REGION_EN_TO_RU } from '@/lib/kzRegions';
import { pctBucket, type RegionSummary } from '@/lib/debureau';
import { useI18n } from '@/i18n';

// Карта исполнения «Степь»: цвет по доле исполнения (--map-0 … --map-75),
// сводка по региону строкой под картой (при наведении, фокусе, выборе), города кружками.
// Текстовая альтернатива (таблица регионов) выводится рядом на странице.

interface GeoFeature { type: 'Feature'; properties: { name: string }; geometry: GeoPermissibleObjects }

const CITIES = new Set(['Astana', 'Almaty (city)', 'Shymkent (city)']);
const W = 800;
const H = 460;
const BUCKETS = [0, 25, 50, 75] as const;

let geoCache: GeoFeature[] | null = null;

export function RegionMap({ rows, selected, onSelect, fallbackRegion, height }: {
  rows: RegionSummary[];
  selected?: string | null;
  onSelect?: (region: string) => void;
  /** Какой регион показать в подписи, пока ничего не выбрано (обычно самый слабый). */
  fallbackRegion?: string | null;
  height?: number;
}) {
  const { t } = useI18n();
  const [features, setFeatures] = useState<GeoFeature[]>(geoCache ?? []);
  const [active, setActive] = useState<string | null>(null);
  const byRegion = useMemo(() => new Map(rows.map(r => [r.region, r])), [rows]);

  useEffect(() => {
    if (geoCache) return;
    fetch(`${import.meta.env.BASE_URL}kz.json`).then(r => r.json()).then(d => { geoCache = d.features; setFeatures(d.features); }).catch(() => {});
  }, []);

  const path = useMemo(() => {
    const proj = geoMercator().fitExtent([[12, 12], [W - 12, H - 12]], { type: 'FeatureCollection', features } as GeoPermissibleObjects);
    return geoPath(proj);
  }, [features]);

  const shown = active ?? selected ?? fallbackRegion ?? null;
  const info = shown ? byRegion.get(shown) : undefined;

  const regionLabel = (r: RegionSummary | undefined, name: string) =>
    r && r.total ? t('map.regionAria', { name, pct: r.pct, done: r.done, total: r.total, overdue: r.overdue }) : `${name}: ${t('map.noData')}`;

  const fillOf = (r: RegionSummary | undefined) => (r && r.total ? `var(--map-${pctBucket(r.pct)})` : 'var(--track)');

  return (
    <div className="st-map">
      <div className="st-map-canvas" style={height ? { height } : undefined}>
        <svg viewBox={`0 0 ${W} ${H}`} role="group" aria-label={t('map.aria')} preserveAspectRatio="xMidYMid meet" onMouseLeave={() => setActive(null)}>
          {features.filter(f => !CITIES.has(f.properties.name)).map(f => {
            const name = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
            const r = byRegion.get(name);
            return (
              <path
                key={f.properties.name}
                d={path(f.geometry) ?? ''}
                className={`st-map-region${selected === name ? ' is-selected' : ''}`}
                style={{ fill: fillOf(r) }}
                tabIndex={0}
                role="button"
                aria-label={regionLabel(r, name)}
                aria-pressed={selected === name}
                onMouseEnter={() => setActive(name)}
                onFocus={() => setActive(name)}
                onBlur={() => setActive(null)}
                onClick={() => onSelect?.(name)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(name); } }}
              />
            );
          })}
          {/* Контур выбранного и наведенного региона поверх соседей. */}
          {features.filter(f => !CITIES.has(f.properties.name)).filter(f => {
            const name = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
            return name === selected || name === active;
          }).map(f => <path key={`o-${f.properties.name}`} d={path(f.geometry) ?? ''} className="st-map-outline" pointerEvents="none" />)}
          {features.filter(f => CITIES.has(f.properties.name)).map(f => {
            const name = KZ_REGION_EN_TO_RU[f.properties.name] ?? f.properties.name;
            const r = byRegion.get(name);
            const [cx, cy] = path.centroid(f.geometry);
            if (Number.isNaN(cx)) return null;
            return (
              <circle
                key={f.properties.name}
                cx={cx} cy={cy} r={8}
                className={`st-map-city${selected === name ? ' is-selected' : ''}`}
                style={{ fill: fillOf(r) }}
                tabIndex={0}
                role="button"
                aria-label={regionLabel(r, name)}
                aria-pressed={selected === name}
                onMouseEnter={() => setActive(name)}
                onFocus={() => setActive(name)}
                onBlur={() => setActive(null)}
                onClick={() => onSelect?.(name)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(name); } }}
              />
            );
          })}
        </svg>
      </div>
      {/* Сводка по региону строкой под картой, а не поверх нее: на телефоне плашка закрывала юг и запад. */}
      <div className="st-map-info" aria-live="polite">
        {shown ? (
          <>
            <span className="st-map-info-name">
              {!active && !selected && fallbackRegion === shown && <span className="st-map-info-hint">{t('map.lowest')} </span>}
              {shown}
            </span>
            {info && info.total ? (
              <span className="st-map-info-val">
                <b className={info.pct < 25 ? 'is-late' : undefined}>{info.pct}%</b>
                {' · '}{t('map.doneOf', { done: info.done, total: info.total })}
                {' · '}{t('map.overdueN', { n: info.overdue })}
              </span>
            ) : <span className="st-map-info-val">{t('map.noData')}</span>}
          </>
        ) : <span className="st-map-info-val">{t('map.pick')}</span>}
      </div>
      <div className="st-map-legend">
        <ul aria-label={t('map.legend')}>
          {BUCKETS.map(b => (
            <li key={b}><span className={`st-map-sw st-map-sw--${b}`} aria-hidden="true" />{t(`map.bucket${b}` as 'map.bucket0')}</li>
          ))}
        </ul>
        <span className="st-map-cities"><span className="st-map-city-sw" aria-hidden="true" />{t('map.cities')}</span>
      </div>
    </div>
  );
}
