import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, X } from 'lucide-react';
import { RegionMap } from '@/components/map/RegionMap';
import RegistryPage from '@/pages/RegistryPage';
import { isDownloaderRole } from '@/lib/routes';
import { apiRequest } from '@/lib/queryClient';
import { downloadWithAuth } from '@/lib/download';
import { pctBucket, toRegionSummaries, type MioSummary, type RegionSummary } from '@/lib/debureau';
import { useI18n, type TKey } from '@/i18n';
import { PageHeader, Card, CardHead, Kpi, Progress, Button, Field, LoadingBlock, ErrorBlock, InfoHint } from '@/components/ui';
import { TransferDialog, DedupeDialog, ImportPlansDialog } from '@/components/regions/MioTools';
import type { AuthUser } from '@/pages/LoginPage';
import type { RegistryDrillDown, RegionsIntent } from '@/App';

export type SortKey = 'low' | 'overdue' | 'open' | 'top';
type Mode = 'map' | 'tiles' | 'list';

// Осталось исполнить: все, кроме исполненных и не поддерживаемых.
const openOf = (r: RegionSummary) => Math.max(0, r.total - r.done - r.excluded);
const SORTS: [SortKey, TKey][] = [['low', 'regions.sortLow'], ['overdue', 'regions.sortOverdue'], ['open', 'regions.sortOpen'], ['top', 'regions.sortTop']];
const SORT_FN: Record<SortKey, (a: RegionSummary, b: RegionSummary) => number> = {
  low: (a, b) => a.pct - b.pct || b.overdue - a.overdue,
  overdue: (a, b) => b.overdue - a.overdue || a.pct - b.pct,
  open: (a, b) => openOf(b) - openOf(a) || a.pct - b.pct,
  top: (a, b) => b.pct - a.pct || openOf(a) - openOf(b),
};
const TOP = 10;
const PHONE = '(max-width: 767px)';

// Плитки: одинаковые квадраты, расположение примерно как на карте (4 × 5).
const TILE_ORDER: [string, string][] = [
  ['Западно-Казахстанская область', 'ЗКО'], ['Актюбинская область', 'Актюб.'], ['Костанайская область', 'Кост.'], ['Северо-Казахстанская область', 'СКО'],
  ['Атырауская область', 'Атырау'], ['Область Ұлытау', 'Ұлытау'], ['Акмолинская область', 'Акмол.'], ['Павлодарская область', 'Павл.'],
  ['Мангистауская область', 'Манг.'], ['Карагандинская область', 'Караг.'], ['город Астана', 'Астана'], ['Восточно-Казахстанская область', 'ВКО'],
  ['Кызылординская область', 'Кызыл.'], ['Туркестанская область', 'Турк.'], ['Жамбылская область', 'Жамб.'], ['Область Абай', 'Абай'],
  ['город Шымкент', 'Шымкент'], ['Алматинская область', 'Алмат.'], ['город Алматы', 'Алматы'], ['Область Жетісу', 'Жетісу'],
];

function useMedia(q: string) {
  const [m, setM] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

const pctOf = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);

/** Регионы: карта, плитки или список; сравнение регионов; статусы; таблица рекомендаций МИО. */
export default function DebureauPage({ user, intent, onIntentApplied }: { user: AuthUser; intent?: RegionsIntent | null; onIntentApplied?: () => void }) {
  const { t } = useI18n();
  const isPhone = useMedia(PHONE);
  const [region, setRegion] = useState('');
  const [mode, setMode] = useState<Mode>(() => (typeof window !== 'undefined' && window.matchMedia(PHONE).matches ? 'list' : 'map'));
  const [sort, setSort] = useState<SortKey>(intent?.sort ?? 'low');
  const [tableDrill, setTableDrill] = useState<RegistryDrillDown | null>(null);
  const [dialog, setDialog] = useState<'transfer' | 'import' | 'dedupe' | null>(null);
  const [exportError, setExportError] = useState('');
  const isAdmin = user.role === 'admin';
  const canExport = isDownloaderRole(user.role);

  const { data: summary, isLoading, error, refetch } = useQuery<MioSummary>({ queryKey: ['/api/mio/summary'], queryFn: () => apiRequest('GET', '/api/mio/summary').then(r => r.json()) });
  const rows = useMemo(() => toRegionSummaries(summary), [summary]);
  const withData = rows.filter(r => r.total > 0);
  const sum = (k: 'total' | 'done' | 'inWork' | 'overdue' | 'excluded') => withData.reduce((a, r) => a + r[k], 0);
  const total = sum('total');
  const done = sum('done');
  const inWork = sum('inWork');
  const overdue = sum('overdue');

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

  function goToTable() { document.getElementById('mio-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  function openOverdue() { setTableDrill({ overdue: true }); requestAnimationFrame(goToTable); }
  const toggle = (r: string) => setRegion(cur => (cur === r ? '' : r));

  async function exportExcel() {
    setExportError('');
    const qs = new URLSearchParams({ section: 'mio' });
    if (region) qs.set('region', region);
    try { await downloadWithAuth(`/api/admin/registry/export?${qs}`, 'mio_export.xlsx'); }
    catch (e) { setExportError((e as Error).message); }
  }

  const header = (
    <PageHeader title={t('regions.title')} subtitle={summary ? t('regions.subtitle', { n: withData.length }) : undefined}
      actions={<>
        <div className="st-seg st-seg--view" role="group" aria-label={t('regions.view')}>
          {(['map', 'tiles', 'list'] as Mode[]).map(m => (
            <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{t(m === 'map' ? 'regions.viewMap' : m === 'tiles' ? 'regions.viewTiles' : 'regions.viewList')}</button>
          ))}
        </div>
        {canExport && <DataMenu isAdmin={isAdmin} region={region} onPick={k => (k === 'export' ? exportExcel() : setDialog(k))} />}
      </>} />
  );

  if (isLoading) return <div className="st-page">{header}<Card><LoadingBlock /></Card></div>;
  if (error || !summary) return <div className="st-page">{header}<Card><ErrorBlock message={t('regions.loadError')} onRetry={() => refetch()} /></Card></div>;

  const compare = <Compare rows={rows} selected={region} onSelect={toggle} sort={sort} onSort={setSort} full={mode === 'list'} />;
  const selectedRow = rows.find(r => r.region === region);

  return (
    <div className="st-page">
      {header}
      {exportError && <div className="st-field-error" role="alert">{exportError}</div>}

      <Card className="st-kpis">
        <Kpi label={t('regions.kpiTotal')} value={total} />
        <Kpi label={t('regions.kpiDone')} value={done} extra={`${pctOf(done, total)}%`} />
        <Kpi label={t('regions.kpiInWork')} value={inWork} extra={`${pctOf(inWork, total)}%`} />
        <button type="button" className="st-kpi st-kpi--late st-kpi-btn" onClick={openOverdue} disabled={!overdue} aria-label={t('regions.kpiOverdueOpen', { n: overdue })}>
          <div className="st-label">{t('regions.kpiOverdue')}</div>
          <div className="st-kpi-value">{overdue}<span className="st-kpi-extra">{pctOf(overdue, total)}%</span></div>
        </button>
      </Card>

      {selectedRow && !isPhone && (
        <div className="st-selected" role="status">
          <span>{t('regions.selected', { region: selectedRow.region })}</span>
          <span className="st-muted">{t('regions.sheetSummary', { done: selectedRow.done, total: selectedRow.total, pct: selectedRow.pct, overdue: selectedRow.overdue })}</span>
          <span className="st-grow" />
          <Button size="sm" onClick={goToTable}>{t('regions.toTable')} <ArrowRight size={14} aria-hidden="true" /></Button>
          <Button size="sm" variant="ghost" onClick={() => setRegion('')}><X size={14} aria-hidden="true" />{t('regions.reset')}</Button>
        </div>
      )}

      {mode === 'list' ? (
        <>
          {compare}
          <StatusCard rows={rows} region={region} />
        </>
      ) : (
        <div className="st-regions-grid">
          <div className="st-regions-col">
            <Card className="st-card-pad st-card-pad--b">
              {mode === 'map' ? (
                <>
                  <CardHead title={t('regions.mapTitle')} subtitle={t('regions.mapSub')} />
                  <RegionMap rows={rows} selected={region || null} onSelect={toggle} fallbackRegion={[...withData].sort(SORT_FN.low)[0]?.region} />
                </>
              ) : (
                <>
                  <CardHead title={t('regions.tilesTitle')} subtitle={t('regions.tilesSub')} />
                  <Tiles rows={rows} selected={region} onSelect={toggle} />
                </>
              )}
            </Card>
            <StatusCard rows={rows} region={region} />
          </div>
          {compare}
        </div>
      )}

      <div id="mio-table" className="st-anchor">
        <RegistryPage user={user} section="mio" region={region} regions={summary.regions} onRegionChange={setRegion}
          drillDown={tableDrill} onDrillDownApplied={() => setTableDrill(null)} />
      </div>

      {isPhone && selectedRow && (
        <div className="st-sheet" role="region" aria-label={selectedRow.region}>
          <div className="st-sheet-text">
            <b>{selectedRow.region}</b>
            <span>{selectedRow.total ? t('regions.sheetSummary', { done: selectedRow.done, total: selectedRow.total, pct: selectedRow.pct, overdue: selectedRow.overdue }) : t('regions.noData')}</span>
          </div>
          <Button size="sm" onClick={goToTable}>{t('regions.toTable')}</Button>
          <button type="button" className="st-icon-btn" onClick={() => setRegion('')} aria-label={t('common.close')}><X size={18} aria-hidden="true" /></button>
        </div>
      )}

      {dialog === 'import' && <ImportPlansDialog regions={summary.regions} initialRegion={region} onClose={() => setDialog(null)} />}
      {dialog === 'dedupe' && <DedupeDialog onClose={() => setDialog(null)} />}
      {dialog === 'transfer' && <TransferDialog regions={summary.regions} onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Меню «Действия с данными»: служебные операции свернуты, чтобы не занимать первый экран. */
function DataMenu({ isAdmin, region, onPick }: { isAdmin: boolean; region: string; onPick: (k: 'import' | 'transfer' | 'dedupe' | 'export') => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDetailsElement>(null);
  const pick = (k: 'import' | 'transfer' | 'dedupe' | 'export') => { ref.current?.removeAttribute('open'); onPick(k); };
  return (
    <details className="st-dd" ref={ref}>
      <summary className="st-btn st-btn--secondary">{t('regions.actions')}<ChevronDown size={16} aria-hidden="true" /></summary>
      <div className="st-menu" role="menu">
        {isAdmin && <button type="button" role="menuitem" className="st-menu-item" onClick={() => pick('import')}>{t('regions.actImport')}</button>}
        {isAdmin && <button type="button" role="menuitem" className="st-menu-item" onClick={() => pick('transfer')}>{t('regions.actTransfer')}</button>}
        {isAdmin && <button type="button" role="menuitem" className="st-menu-item" onClick={() => pick('dedupe')}>{t('regions.actDedupe')}</button>}
        <button type="button" role="menuitem" className="st-menu-item" onClick={() => pick('export')}>{region ? t('regions.actExportRegion') : t('regions.actExport')}</button>
      </div>
    </details>
  );
}

/** Сравнение регионов: таблица служит и текстовой альтернативой карте. */
function Compare({ rows, selected, onSelect, sort, onSort, full }: { rows: RegionSummary[]; selected: string; onSelect: (r: string) => void; sort: SortKey; onSort: (s: SortKey) => void; full: boolean }) {
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const sorted = useMemo(() => [...rows.filter(r => r.total > 0)].sort(SORT_FN[sort]), [rows, sort]);
  const empty = rows.filter(r => r.total === 0);
  const showAll = all || full;
  // Выбранный регион всегда виден, даже если он за пределами первых десяти.
  const shown = showAll ? sorted : sorted.filter((r, i) => i < TOP || r.region === selected);
  const count = sorted.length + empty.length;

  return (
    <Card className="st-card--flush st-compare">
      <div className="st-card-pad st-compare-head">
        <CardHead title={t('regions.compareTitle')} subtitle={t('regions.compareSub')} />
        <Field label={t('regions.sort')}>
          {id => (
            <select id={id} className="st-select" value={sort} onChange={e => onSort(e.target.value as SortKey)}>
              {SORTS.map(([k, label]) => <option key={k} value={k}>{t(label)}</option>)}
            </select>
          )}
        </Field>
      </div>
      {sorted.length === 0 ? <p className="st-card-pad st-muted">{t('regions.noMio')}</p> : (
        <div className="st-table-wrap">
          <table className="st-table st-compare-table">
            <thead>
              <tr>
                <th scope="col">{t('regions.colRegion')}</th>
                <th scope="col" className="col-share">{t('regions.colShare')}</th>
                <th scope="col" className="num">{t('regions.colDone')}</th>
                {full && <th scope="col" className="num col-open">{t('regions.colOpen')}</th>}
                <th scope="col" className="num">{t('regions.colOverdue')}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(r => (
                <tr key={r.region} className={selected === r.region ? 'is-selected' : undefined}>
                  <th scope="row">
                    <button type="button" className="st-row-link" aria-pressed={selected === r.region} onClick={() => onSelect(r.region)}
                      aria-label={t('map.regionAria', { name: r.region, pct: r.pct, done: r.done, total: r.total, overdue: r.overdue })}>{r.region}</button>
                  </th>
                  <td className="col-share"><Progress value={r.pct} label={t('overview.progressLabel', { pct: r.pct })} tone={pctBucket(r.pct) === 0 ? 'late' : pctBucket(r.pct) === 25 ? 'warn' : undefined} /></td>
                  <td className="num st-nowrap"><b>{r.pct}%</b> <span className="st-muted">{t('map.doneOf', { done: r.done, total: r.total })}</span></td>
                  {full && <td className="num col-open">{openOf(r)}</td>}
                  <td className="num">{r.overdue > 0 ? <span className="st-badge-late">{r.overdue}</span> : <span className="st-muted">0</span>}</td>
                </tr>
              ))}
              {showAll && empty.map(r => (
                <tr key={r.region}>
                  <th scope="row"><button type="button" className="st-row-link" onClick={() => onSelect(r.region)}>{r.region}</button></th>
                  <td colSpan={full ? 4 : 3} className="st-muted">{t('regions.noData')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!full && count > TOP && (
        <div className="st-compare-foot">
          <button type="button" className="st-link st-low-all" onClick={() => setAll(v => !v)} aria-expanded={all}>
            {all ? t('regions.showTop') : t('regions.showAll', { n: count })} <ArrowRight size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </Card>
  );
}

/** Статусы по всем регионам или по выбранному. Просроченные входят в «В работе» и «Без статуса». */
function StatusCard({ rows, region }: { rows: RegionSummary[]; region: string }) {
  const { t } = useI18n();
  const list = region ? rows.filter(r => r.region === region) : rows;
  const s = (k: 'total' | 'done' | 'inWork' | 'excluded' | 'overdue' | 'overdueInWork') => list.reduce((a, r) => a + r[k], 0);
  const total = s('total');
  if (!total) return null;
  const inWork = s('inWork');
  const none = Math.max(0, total - s('done') - inWork - s('excluded'));
  const odWork = Math.min(s('overdueInWork'), inWork);
  const odNone = Math.max(0, s('overdue') - odWork);
  const items: { label: string; n: number; tone: 'done' | 'work' | 'removed' | 'draft'; od?: number }[] = [
    { label: t('regions.statusDone'), n: s('done'), tone: 'done' },
    { label: t('regions.statusInWork'), n: inWork, tone: 'work', od: odWork },
    { label: t('regions.statusExcluded'), n: s('excluded'), tone: 'removed' },
    { label: t('regions.statusNone'), n: none, tone: 'draft', od: odNone },
  ];
  return (
    <Card className="st-card-pad st-card-pad--b">
      <CardHead title={<>{region ? t('regions.statusTitleRegion', { region }) : t('regions.statusTitle')}<InfoHint text={t('regions.statusSub')} /></>} />
      <div className="st-bars">
        {items.map(x => (
          <div key={x.label} className="st-bar-row st-bar-row--pct">
            <span className="st-bar-label">{x.label}{x.od ? <span className="st-late st-bar-od">{t('regions.statusOverdueOf', { n: x.od })}</span> : null}</span>
            <span className="st-bar-track" aria-hidden="true"><span className={`st-bar-fill st-bar-fill--${x.tone}`} style={{ width: `${(x.n / total) * 100}%` }} /></span>
            <span className="st-bar-value"><b>{x.n}</b> <span className="st-muted">{pctOf(x.n, total)}%</span></span>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Tiles({ rows, selected, onSelect }: { rows: RegionSummary[]; selected: string; onSelect: (r: string) => void }) {
  const { t } = useI18n();
  const by = new Map(rows.map(r => [r.region, r]));
  return (
    <div className="st-tiles">
      {TILE_ORDER.map(([region, abbr]) => {
        const r = by.get(region);
        const has = !!r && r.total > 0;
        return (
          <button key={region} type="button" aria-pressed={selected === region} onClick={() => onSelect(region)}
            className={`st-tile${has ? ` st-tile--b${pctBucket(r!.pct)}` : ''}`} title={region}
            aria-label={has ? t('map.regionAria', { name: region, pct: r!.pct, done: r!.done, total: r!.total, overdue: r!.overdue }) : `${region}: ${t('map.noData')}`}>
            <span className="st-tile-abbr">{abbr}</span>
            {has ? <><b className="st-tile-pct">{r!.pct}%</b><span className="st-tile-of">{t('map.doneOf', { done: r!.done, total: r!.total })}</span></> : <span className="st-tile-of">{t('map.noData')}</span>}
          </button>
        );
      })}
    </div>
  );
}
