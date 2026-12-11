// Кейсы (макет C, 11.12; с 11.12 блок страницы «Эффекты», embedded): список кейсов «проблема → предлагаем → результат»,
// по нажатию кейс открывается слайдом; слайд или все кейсы можно сохранить в PDF через печать.
// Данные: /api/case-stories. Статус, ведомство и цикл приходят из реестра по П/п.
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ChevronLeft, ChevronRight, FileDown, Pencil, Plus, Upload } from 'lucide-react';
import { api } from '@/lib/api';
import { isEditorRole } from '@/lib/routes';
import { useI18n } from '@/i18n';
import { PageHeader, Button, LoadingBlock, ErrorBlock, EmptyBlock, InfoHint } from '@/components/ui';
import { StoryForm, type StoryInput } from '@/components/stories/StoryForm';
import type { AuthUser } from './LoginPage';
import type { RegistryDrillDown } from '@/App';
import '@/styles/stories.css';

export interface Story extends StoryInput {
  id: number;
  rec_id: number | null;
  status: string | null;
  status_group: 'done' | 'work' | 'other' | 'none';
  org: string | null;
  cycle: string | null;
  sphere: string | null;
}

type Filter = 'all' | 'done' | 'work' | StoryInput['effect_kind'];

function StatusPill({ s }: { s: Story }) {
  if (!s.status) return null;
  return <span className={`sx-pill sx-pill--${s.status_group}`}><i aria-hidden="true" />{s.status}</span>;
}

function Meta({ s }: { s: Story }) {
  const { t } = useI18n();
  const parts = [s.seq_no != null ? t('stories.seq', { n: s.seq_no }) : null, s.cycle ? t('stories.cycle', { c: s.cycle }) : null, s.org, s.sphere].filter(Boolean);
  return (
    <div className="sx-meta"><StatusPill s={s} />{parts.map((p, i) => <span key={i}>{p}</span>)}</div>
  );
}

function Step({ n, tone, label }: { n: number; tone: 'pb' | 'sol' | 'fx'; label: string }) {
  return <div className={`sx-lab sx-lab--${tone}`}><b aria-hidden="true">{n}</b>{label}</div>;
}

function Facts({ s }: { s: Story }) {
  if (!s.facts?.length) return null;
  return <div className="sx-facts">{s.facts.map((f, i) => <div key={i}><b>{f.value}</b>{f.label}</div>)}</div>;
}

function EffectLine({ s, big }: { s: Story; big?: boolean }) {
  const { t } = useI18n();
  const period = s.effect_period === 'each' ? '' : t(`stories.periods.${s.effect_period}` as never);
  return (
    <>
      <div className={big ? 'sx-hero-big' : 'sx-big'}>{s.effect_value}</div>
      <div className={big ? 'sx-hero-u' : 'sx-bu'}>
        {s.effect_label}
        {period && !s.effect_label.includes(period) && <span className="sx-period">{period}</span>}
        {s.source && <InfoHint text={<span className="sx-source">{s.source}</span>} label={t('stories.source')} />}
      </div>
      {s.extra_value && <div className={big ? 'sx-hero-s' : 'sx-extra'}><b>{s.extra_value}</b>{s.extra_label}</div>}
    </>
  );
}

/** Карточка в списке (вариант A): три шага слева направо, на телефоне сверху вниз. */
function StoryCard({ s, onOpen, onEdit }: { s: Story; onOpen: () => void; onEdit?: () => void }) {
  const { t } = useI18n();
  return (
    <article className={`st-card sx-card${s.published ? '' : ' sx-card--hidden'}`}>
      <div className="sx-hd">
        <h3 className="sx-h3"><button type="button" className="sx-link" onClick={onOpen}>{s.title}</button></h3>
        <div className="sx-hd-r">
          <Meta s={s} />
          {!s.published && <span className="sx-hiddenmark">{t('stories.hidden')}</span>}
          {onEdit && <button type="button" className="st-icon-btn sx-edit" onClick={onEdit} aria-label={t('stories.edit')}><Pencil size={16} /></button>}
        </div>
      </div>
      <div className="sx-steps" onClick={onOpen} role="presentation">
        <div className="sx-st sx-st--pb"><Step n={1} tone="pb" label={t('stories.problem')} /><p className="sx-t">{s.problem}</p><Facts s={s} /></div>
        <div className="sx-arr" aria-hidden="true">→</div>
        <div className="sx-st sx-st--sol"><Step n={2} tone="sol" label={t('stories.proposal')} /><p className="sx-t">{s.proposal}</p></div>
        <div className="sx-arr" aria-hidden="true">→</div>
        <div className="sx-st sx-st--fx"><Step n={3} tone="fx" label={s.status_group === 'done' ? t('stories.result') : t('stories.expected')} /><EffectLine s={s} /></div>
      </div>
    </article>
  );
}

/** Слайд (вариант C): крупная цифра результата, проблема и предложение. */
export function StorySlide({ s, index, total, actions }: { s: Story; index: number; total: number; actions?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="st-card sx-slide">
      <div className="sx-sh">
        <div><Meta s={s} /><h2 className="sx-h2">{s.title}</h2></div>
        {actions && <div className="sx-actions">{actions}</div>}
      </div>
      <div className={`sx-hero sx-hero--${s.status_group}`}>
        <div className="sx-hero-tag">{s.status_group === 'done' ? t('stories.result') : t('stories.expected')}</div>
        <EffectLine s={s} big />
      </div>
      <div className="sx-cols">
        <div><Step n={1} tone="pb" label={t('stories.problem')} /><p className="sx-t">{s.problem}</p><Facts s={s} /></div>
        <div><Step n={2} tone="sol" label={t('stories.proposal')} /><p className="sx-t">{s.proposal}</p></div>
      </div>
      <div className="sx-foot"><span>{t('stories.caseOf', { i: index + 1, n: total })}</span>{s.source && <span className="sx-foot-src">{t('stories.source')}: {s.source}</span>}</div>
    </section>
  );
}

export default function CaseStoriesPage({ user, onDrillDown, embedded }: { user: AuthUser; onDrillDown: (f: RegistryDrillDown) => void; embedded?: boolean }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const canEdit = isEditorRole(user.role);
  const isAdmin = user.role === 'admin';
  const [filter, setFilter] = useState<Filter>('all');
  const [openId, setOpenId] = useState<number | null>(null);
  const [editing, setEditing] = useState<Story | 'new' | null>(null);
  const [printIds, setPrintIds] = useState<number[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const q = useQuery<Story[]>({
    queryKey: ['/api/case-stories', canEdit],
    queryFn: () => api<Story[]>(`/api/case-stories${canEdit ? '?all=1' : ''}`),
  });
  const all = q.data ?? [];
  const counts = useMemo(() => ({
    done: all.filter(s => s.status_group === 'done').length,
    work: all.filter(s => s.status_group === 'work').length,
    kinds: [...new Set(all.map(s => s.effect_kind))].filter(k => k !== 'other'),
  }), [all]);
  const rows = useMemo(() => all.filter(s =>
    filter === 'all' ? true : filter === 'done' || filter === 'work' ? s.status_group === filter : s.effect_kind === filter), [all, filter]);

  const openIdx = openId == null ? -1 : rows.findIndex(s => s.id === openId);
  const open = openIdx >= 0 ? rows[openIdx] : null;

  // Печать: рисуем слайды в отдельном слое, затем вызываем окно печати (там «Сохранить как PDF»).
  useEffect(() => {
    if (!printIds) return;
    // Слайды печатаются в светлой теме, даже если включена темная.
    const root = document.documentElement;
    const prevTheme = root.getAttribute('data-theme');
    root.setAttribute('data-theme', 'light');
    const done = () => { if (prevTheme) root.setAttribute('data-theme', prevTheme); setPrintIds(null); };
    window.addEventListener('afterprint', done, { once: true });
    const id = window.setTimeout(() => window.print(), 50);
    return () => { window.clearTimeout(id); window.removeEventListener('afterprint', done); };
  }, [printIds]);
  const printList = printIds ? all.filter(s => printIds.includes(s.id)) : [];

  const refresh = () => qc.invalidateQueries({ queryKey: ['/api/case-stories'] });

  const onImport = async (file: File) => {
    setNote(null);
    try {
      const data = JSON.parse(await file.text());
      const r = await api<{ added: number; updated: number }>('/api/case-stories/import', 'POST', data);
      setNote(t('stories.imported', { added: r.added, updated: r.updated }));
      refresh();
    } catch (e) {
      setNote((e as Error).message);
    }
  };

  const chips: { id: Filter; label: string }[] = [
    { id: 'all', label: t('stories.all', { n: all.length }) },
    ...(counts.done ? [{ id: 'done' as Filter, label: t('stories.done', { n: counts.done }) }] : []),
    ...(counts.work ? [{ id: 'work' as Filter, label: t('stories.work', { n: counts.work }) }] : []),
    ...counts.kinds.map(k => ({ id: k as Filter, label: t(`stories.kinds.${k}` as never) })),
  ];

  const actions = (<>
        {all.length > 0 && !open && (
          <Button onClick={() => setPrintIds(rows.map(s => s.id))} title={t('stories.hintPdf')}><FileDown size={16} aria-hidden="true" /> {t('stories.allPdf')}</Button>
        )}
        {isAdmin && (
          <label className="st-btn st-btn--secondary sx-file">
            <Upload size={16} aria-hidden="true" /> {t('stories.importFile')}
            <input type="file" accept="application/json,.json" onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onImport(f); }} />
          </label>
        )}
        {canEdit && <Button variant="primary" className="sx-add" onClick={() => setEditing('new')}><Plus size={16} aria-hidden="true" /> {t('stories.add')}</Button>}
      </>);
  const header = embedded ? (
    <header className="sx-sec-head">
      <div><h2 id="fx-cases-title" className="st-h2 sx-sec-title">{t('stories.title')}</h2><p className="st-card-sub">{t('stories.lead')}</p></div>
      <div className="st-page-actions">{actions}</div>
    </header>
  ) : <PageHeader title={t('stories.title')} subtitle={t('stories.lead')} actions={actions} />;
  // Встроенный блок: section с якорем #fx-cases; отдельная страница: обычный контейнер.
  const wrapProps = (cls = '') => embedded
    ? { id: 'fx-cases', className: `sx-sec ${cls}`.trim(), 'aria-labelledby': 'fx-cases-title' }
    : { className: `st-page ${cls}`.trim() };
  const Wrap = embedded ? 'section' : 'div';
  const toTop = () => {
    if (embedded) requestAnimationFrame(() => document.getElementById('fx-cases')?.scrollIntoView({ block: 'start' }));
    else window.scrollTo?.(0, 0);
  };

  if (q.isLoading) return <Wrap {...wrapProps()}>{header}<LoadingBlock /></Wrap>;
  if (q.error) return <Wrap {...wrapProps()}>{header}<ErrorBlock onRetry={() => q.refetch()} /></Wrap>;

  return (
    <Wrap {...wrapProps('sx-page')}>
      {header}
      {note && <div className="sx-note" role="status">{note}</div>}
      {all.length > 0 && (
        <div className="sx-chips" role="group" aria-label={t('stories.title')}>
          {chips.map(c => (
            <button key={c.id} type="button" className={`sx-chip${filter === c.id ? ' is-on' : ''}`} aria-pressed={filter === c.id}
              onClick={() => { setFilter(c.id); setOpenId(null); }}>{c.label}</button>
          ))}
        </div>
      )}
      {!all.length && <EmptyBlock>{t('stories.empty')}</EmptyBlock>}
      {all.length > 0 && !rows.length && <EmptyBlock>{t('stories.emptyFilter')}</EmptyBlock>}

      {!open && rows.length > 0 && (
        <div className="sx-list">
          {rows.map(s => <StoryCard key={s.id} s={s} onOpen={() => { setOpenId(s.id); toTop(); }} onEdit={canEdit ? () => setEditing(s) : undefined} />)}
        </div>
      )}

      {open && (
        <div className="sx-wrap">
          <aside className="st-card sx-side" aria-label={t('stories.title')}>
            <button type="button" className="sx-back" onClick={() => setOpenId(null)}><ArrowLeft size={16} aria-hidden="true" /> {t('stories.back')}</button>
            {rows.map(x => (
              <button key={x.id} type="button" className={`sx-it${x.id === open.id ? ' is-on' : ''}`} aria-current={x.id === open.id} onClick={() => setOpenId(x.id)}>
                <span className="sx-it-n">{x.title}</span>
                <span className="sx-it-e">{x.effect_value} <small>{x.effect_kind === 'budget' && x.effect_period !== 'none' ? t(`stories.periods.${x.effect_period}` as never) : t(`stories.kinds.${x.effect_kind}` as never).toLowerCase()}</small></span>
                <span className="sx-it-m">{[x.org, x.status].filter(Boolean).join(' · ')}</span>
              </button>
            ))}
          </aside>
          <div>
            <button type="button" className="sx-back sx-back--m" onClick={() => setOpenId(null)}><ArrowLeft size={16} aria-hidden="true" /> {t('stories.back')}</button>
            <StorySlide s={open} index={openIdx} total={rows.length} actions={<>
              {open.rec_id != null && (
                <Button size="sm" onClick={() => onDrillDown({ open: { id: open.rec_id as number, seq_no: open.seq_no } })}>{t('stories.openRegistry')}</Button>
              )}
              {canEdit && <Button size="sm" onClick={() => setEditing(open)}><Pencil size={14} aria-hidden="true" /> {t('stories.edit')}</Button>}
              <Button size="sm" variant="primary" onClick={() => setPrintIds([open.id])} title={t('stories.hintPdf')}><FileDown size={14} aria-hidden="true" /> {t('stories.slidePdf')}</Button>
            </>} />
            <div className="sx-pager">
              <Button size="sm" variant="ghost" disabled={openIdx <= 0} onClick={() => setOpenId(rows[openIdx - 1].id)}><ChevronLeft size={16} aria-hidden="true" /> {t('stories.prev')}</Button>
              <span className="sx-dots" aria-hidden="true">{rows.map(x => <i key={x.id} className={x.id === open.id ? 'is-on' : ''} />)}</span>
              <Button size="sm" variant="ghost" disabled={openIdx >= rows.length - 1} onClick={() => setOpenId(rows[openIdx + 1].id)}>{t('stories.next')} <ChevronRight size={16} aria-hidden="true" /></Button>
            </div>
          </div>
        </div>
      )}

      {editing && (
        <StoryForm initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh(); }}
          onDeleted={() => { setEditing(null); setOpenId(null); refresh(); }} />
      )}

      {printList.length > 0 && createPortal(
        <div className="sx-print-root">
          {printList.map((s, i) => <div className="sx-print-page" key={s.id}><StorySlide s={s} index={i} total={printList.length} /></div>)}
        </div>, document.body)}
    </Wrap>
  );
}
