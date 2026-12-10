// Блоки эффекта рекомендаций на Обзоре (макет v5, 10.12):
// баннер «Реализовано / Ожидается / Всего», «Крупнейшие эффекты», «Заметно людям», «Время, возвращенное людям».
// Цвета только из токенов (классы в styles/ui.css). Цифры только из API /api/dashboard/effects.
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { apiRequest } from '@/lib/queryClient';
import { useI18n } from '@/i18n';
import { Card, CardHead, InfoHint } from '@/components/ui';
import type { RegistryDrillDown } from '@/App';

type Grp = 'done' | 'work' | 'other';
interface Part { value: number; n: number; avg_days?: number | null }
type TileKey = 'budget_year' | 'staff' | 'visits' | 'term' | 'docs' | 'budget_once';
interface RecLink { seq_no: number; rec_id: number | null; cycle: string | null; title: string | null; status: Grp }
export interface EffectsOverview {
  available: boolean;
  cycles?: string[];
  kinds?: Record<string, { done: Part; work: Part }>;
  largest?: (RecLink & { value: number; period: 'year' | 'once' })[];
  people?: (RecLink & { kind: 'visits' | 'term'; value?: number; cso?: boolean; before?: number; after?: number; unit?: 'work' | 'cal' | 'days' })[];
  time?: {
    citizen: (RecLink & { per_day: number }) | null;
    staff: { per_year: number; n: number; status: Grp } | null;
    reports: { value: number; n: number; status: Grp } | null;
  };
}

export function useEffectsOverview() {
  return useQuery<EffectsOverview>({
    queryKey: ['/api/dashboard/effects'],
    queryFn: () => apiRequest('GET', '/api/dashboard/effects').then(r => r.json()),
  });
}

const nf = (n: number, d = 0) => n.toLocaleString('ru-RU', { maximumFractionDigits: d, minimumFractionDigits: d });

/** Русское склонение: 1 рекомендация, 2 рекомендации, 5 рекомендаций. */
export function plural(n: number, forms: readonly string[]) {
  const a = Math.abs(n) % 100, b = a % 10;
  return forms[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b >= 2 && b <= 4 ? 1 : 2];
}

export function cyclesLabel(cycles: string[] | undefined) {
  if (!cycles?.length) return '';
  return cycles.length === 1 ? cycles[0] : `${cycles[0]}–${cycles[cycles.length - 1]}`;
}

/** Деньги из млн тенге: «3,1 млрд ₸», «397 млн ₸», «47 тыс. ₸». */
export function useMoney() {
  const { t } = useI18n();
  return (mln: number): [string, string] => {
    if (mln >= 1000) return [nf(mln / 1000, mln >= 10000 ? 1 : 1), t('effects.uBln')];
    if (mln >= 1) return [nf(mln, mln < 10 ? 1 : 0), t('effects.uMln')];
    return [nf(Math.max(mln * 1000, mln > 0 ? 1 : 0)), t('effects.uThs')];
  };
}

/** Тысячи: «210 тыс.» для больших потоков. */
function thousands(n: number): [string, string] {
  return n >= 10000 ? [nf(Math.round(n / 1000)), 'тыс.'] : [nf(n), ''];
}

const TILES: TileKey[] = ['budget_year', 'staff', 'visits', 'term', 'docs', 'budget_once'];
const TILE_FILTER: Record<TileKey, string> = { budget_year: 'budget', budget_once: 'budget', staff: 'staff', visits: 'visits', term: 'term', docs: 'docs' };

/** Баннер: шесть видов эффекта плитками 3×2. Крупно реализованное, под ним ожидаемое и итог. */
export function EffectsBanner({ data, onDrillDown, onOpenEffects }: {
  data: EffectsOverview; onDrillDown: (f: RegistryDrillDown) => void; onOpenEffects?: () => void;
}) {
  const { t, dict } = useI18n();
  const money = useMoney();
  const kinds = data.kinds ?? {};
  const recs = (n: number) => `${nf(n)} ${plural(n, dict.effects.recsForms)}`;

  const show = (key: TileKey, p: Part): [string, string] => {
    if (key === 'budget_year' || key === 'budget_once') return money(p.value);
    if (key === 'visits') return thousands(p.value);
    if (key === 'term') return [nf(p.n), t('effects.uServices')];
    if (key === 'docs') return [nf(p.value), t('effects.uDocs')];
    return [nf(p.value), ''];
  };
  const plain = ([v, u]: [string, string]) => (u ? `${v} ${u}` : v);

  const tiles = TILES.map(key => ({ key, k: kinds[key] })).filter(x => x.k && x.k.done.n + x.k.work.n > 0);
  if (!tiles.length) return null;

  return (
    <section className="st-fx-hero" aria-labelledby="st-fx-hero-title">
      <div className="st-fx-hero-head">
        <div>
          <h2 id="st-fx-hero-title" className="st-fx-hero-title">{t('effects.title')}<InfoHint text={t('effects.hint')} /></h2>
          <p className="st-fx-hero-sub">
            {t('effects.scope', { cycles: cyclesLabel(data.cycles) })}
            <span className="st-fx-lg"><i className="st-fx-lg-done" aria-hidden="true" />{t('effects.legendDone')}</span>
            <span className="st-fx-lg"><i className="st-fx-lg-work" aria-hidden="true" />{t('effects.legendWork')}</span>
          </p>
        </div>
        {onOpenEffects && <button type="button" className="st-fx-hero-btn" onClick={onOpenEffects}>{t('effects.all')} <ArrowRight size={14} aria-hidden="true" /></button>}
      </div>
      <div className="st-fx-tiles">
        {tiles.map(({ key, k }) => {
          const total: Part = { value: k.done.value + k.work.value, n: k.done.n + k.work.n };
          const done = show(key, k.done), work = show(key, k.work), all = show(key, total);
          const pct = key === 'term' ? (total.n ? k.done.n / total.n : 0) : (total.value ? k.done.value / total.value : 0);
          const note = key === 'term'
            ? (k.done.n ? t('effects.termAvg', { n: nf(Math.round(k.done.avg_days ?? 0)) }) : recs(0))
            : recs(k.done.n);
          return (
            <button key={key} type="button" className="st-fx-tile" onClick={() => onDrillDown({ effect: TILE_FILTER[key] })}
              aria-label={t('effects.tileOpen', { kind: `${t(`effects.k_${key}`)}, ${t(`effects.s_${key}`)}`, done: plain(done), work: plain(work), total: plain(all) })}>
              <span className="st-fx-tile-k"><b>{t(`effects.k_${key}`)}</b> {t(`effects.s_${key}`)}</span>
              <span className="st-fx-tile-v">{done[0]}{done[1] && <small>{done[1]}</small>}</span>
              <span className="st-fx-tile-n">{note}</span>
              <span className="st-fx-tile-bar" aria-hidden="true"><i style={{ width: `${Math.max(pct * 100, pct > 0 ? 1 : 0)}%` }} /></span>
              <span className="st-fx-tile-e">
                {k.work.n > 0 ? <span>{t('effects.expected')} <b>+{plain(work)}</b></span> : <span />}
                <span>{t('effects.total')} <b>{plain(all)}</b></span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function StatusChip({ s }: { s: Grp }) {
  const { t } = useI18n();
  if (s === 'other') return null;
  return <span className={`st-fx-chip st-fx-chip--${s}`}>{t(s === 'done' ? 'effects.statusDone' : 'effects.statusWork')}</span>;
}

function openRec(onDrillDown: (f: RegistryDrillDown) => void, r: RecLink) {
  onDrillDown(r.rec_id != null ? { open: { id: r.rec_id, seq_no: r.seq_no } } : { search: String(r.seq_no) });
}

export function LargestCard({ data, onDrillDown }: { data: EffectsOverview; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const money = useMoney();
  const list = data.largest ?? [];
  if (!list.length) return null;
  return (
    <Card className="st-fx-card">
      <CardHead title={t('effects.largestTitle')} subtitle={t('effects.largestSub')}
        action={<button type="button" className="st-link st-ov-more" onClick={() => onDrillDown({ effect: 'budget' })}>{t('effects.toRegistry')} <ArrowRight size={14} aria-hidden="true" /></button>} />
      <ul className="st-fx-list">
        {list.map(r => {
          const [v, u] = money(r.value);
          return (
            <li key={r.seq_no}>
              <button type="button" className="st-fx-row" onClick={() => openRec(onDrillDown, r)} aria-label={t('effects.open', { title: `${v} ${u}: ${r.title ?? ''}` })}>
                <span className="st-fx-row-v">{v} {u}<small>{t(r.period === 'year' ? 'effects.perYear' : 'effects.once')}</small></span>
                <span className="st-fx-row-t">{r.title}<span className="st-fx-meta">{r.cycle ? t('effects.cycleNo', { c: r.cycle, no: r.seq_no }) : t('effects.no', { no: r.seq_no })} <StatusChip s={r.status} /></span></span>
                <ChevronRight size={16} className="st-fx-chev" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

export function PeopleCard({ data, onDrillDown }: { data: EffectsOverview; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const list = data.people ?? [];
  if (!list.length) return null;
  const head = (p: NonNullable<EffectsOverview['people']>[number]) => {
    if (p.kind === 'visits') {
      const [v, u] = thousands(p.value ?? 0);
      return t(p.cso ? 'effects.visitsCso' : 'effects.visitsAny', { n: u ? `${v} ${u}` : v });
    }
    return t('effects.termFrom', { b: nf(p.before ?? 0), a: nf(p.after ?? 0), unit: t(p.unit === 'cal' ? 'effects.unitCal' : p.unit === 'work' ? 'effects.unitWork' : 'effects.unitDays') });
  };
  return (
    <Card className="st-fx-card">
      <CardHead title={t('effects.peopleTitle')} subtitle={t('effects.peopleSub')} />
      <ul className="st-fx-list">
        {list.map(p => (
          <li key={`${p.kind}-${p.seq_no}`}>
            <button type="button" className="st-fx-row st-fx-row--people" onClick={() => openRec(onDrillDown, p)} aria-label={t('effects.open', { title: `${head(p)}: ${p.title ?? ''}` })}>
              <span className="st-fx-row-t"><b className="st-fx-people-v">{head(p)}</b>{p.title}
                <span className="st-fx-meta">{p.cycle ? t('effects.cycleNo', { c: p.cycle, no: p.seq_no }) : t('effects.no', { no: p.seq_no })} <StatusChip s={p.status} /></span></span>
              <ChevronRight size={16} className="st-fx-chev" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** «Время, возвращенное людям»: три карточки, одно число в каждой. Зеленым достигнутое, нейтрально ожидаемое. */
export function TimeBlock({ data, onDrillDown }: { data: EffectsOverview; onDrillDown: (f: RegistryDrillDown) => void }) {
  const { t } = useI18n();
  const tm = data.time;
  if (!tm || (!tm.citizen && !tm.staff && !tm.reports)) return null;
  const round = (n: number) => (n >= 1000 ? Math.round(n / 100) * 100 : Math.round(n));
  const card = (key: string, status: Grp, title: string, value: string, sub: string, desc: string | null, onClick: () => void) => (
    <button key={key} type="button" className={`st-fx-time${status === 'done' ? ' st-fx-time--done' : ''}`} onClick={onClick}>
      <span className="st-fx-time-h"><b>{title}</b><StatusChip s={status} /></span>
      <span className="st-fx-time-v">{value}</span>
      <span className="st-fx-time-s">{sub}</span>
      {desc && <span className="st-fx-time-d">{desc}</span>}
    </button>
  );
  return (
    <section className="st-fx-timeblock" aria-labelledby="st-fx-time-title">
      <h2 id="st-fx-time-title" className="st-h2">{t('effects.timeTitle')}</h2>
      <div className="st-fx-times">
        {tm.citizen && card('c', tm.citizen.status, t('effects.citizenTitle'), t('effects.citizenValue', { n: nf(round(tm.citizen.per_day)) }),
          t('effects.citizenSub'), tm.citizen.title, () => openRec(onDrillDown, tm.citizen!))}
        {tm.staff && card('s', tm.staff.status, t('effects.staffTitle'), t('effects.staffValue', { n: nf(round(tm.staff.per_year)) }),
          t('effects.staffSub'), t('effects.staffDesc'), () => onDrillDown({ effect: 'time' }))}
        {tm.reports && card('r', tm.reports.status, t('effects.reportsTitle'), t('effects.reportsValue', { n: nf(tm.reports.value) }),
          t('effects.reportsSub'), t('effects.reportsDesc'), () => onDrillDown({ effect: 'reports' }))}
      </div>
    </section>
  );
}
