// Форма кейса раздела «Кейсы»: добавление, правка, удаление. Пишут admin и analyst.
import { useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/i18n';
import { Dialog, Button, Field } from '@/components/ui';

export interface StoryInput {
  seq_no: number | null;
  title: string;
  problem: string;
  facts: { value: string; label: string }[];
  proposal: string;
  effect_value: string;
  effect_label: string;
  effect_kind: 'budget' | 'staff' | 'visits' | 'term' | 'docs' | 'time' | 'other';
  effect_period: 'year' | 'once' | 'each' | 'none';
  extra_value: string | null;
  extra_label: string | null;
  source: string | null;
  sort_order: number;
  published: boolean;
}

const KINDS: StoryInput['effect_kind'][] = ['budget', 'staff', 'visits', 'term', 'docs', 'time', 'other'];
const PERIODS: StoryInput['effect_period'][] = ['year', 'once', 'each', 'none'];
const EMPTY: StoryInput = {
  seq_no: null, title: '', problem: '', facts: [], proposal: '', effect_value: '', effect_label: '',
  effect_kind: 'other', effect_period: 'none', extra_value: '', extra_label: '', source: '', sort_order: 100, published: true,
};

interface Prefill {
  rec: { proposal_text: string | null; status: string | null; org: string | null };
  effects: { case_title: string | null; type_raw: string | null; value: number | null; unit_raw: string | null; source_quote: string | null }[];
}

export function StoryForm({ initial, onClose, onSaved, onDeleted }: {
  initial: (StoryInput & { id: number }) | null; onClose: () => void; onSaved: () => void; onDeleted: () => void;
}) {
  const { t } = useI18n();
  const [f, setF] = useState<StoryInput>(() => ({ ...EMPTY, ...(initial ?? {}), facts: [...(initial?.facts ?? [])] }));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pre, setPre] = useState<string | null>(null);
  const set = <K extends keyof StoryInput>(k: K, v: StoryInput[K]) => setF(x => ({ ...x, [k]: v }));
  const facts = [...f.facts, ...Array(Math.max(0, 3 - f.facts.length)).fill({ value: '', label: '' })].slice(0, 3);
  const setFact = (i: number, k: 'value' | 'label', v: string) => {
    const next = facts.map((x, j) => (j === i ? { ...x, [k]: v } : x));
    set('facts', next);
  };

  const prefill = async () => {
    if (!f.seq_no) return;
    setErr(null); setPre(null);
    try {
      const r = await api<Prefill>(`/api/case-stories/prefill/${f.seq_no}`);
      if (!f.proposal && r.rec.proposal_text) set('proposal', r.rec.proposal_text);
      const lines = [t('stories.form.prefillFound', { status: r.rec.status ?? '—', org: r.rec.org ?? '—' })];
      const e = r.effects[0];
      if (e) {
        if (!f.title && e.case_title) set('title', e.case_title.replace(/^[\d.\s]+/, ''));
        lines.push(t('stories.form.prefillEffect', { text: [e.type_raw, e.value != null ? e.value.toLocaleString('ru-RU') : null, e.unit_raw].filter(Boolean).join(' ') }));
        if (!f.source && e.source_quote) set('source', e.source_quote);
      }
      setPre(lines.join(' '));
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const body = { ...f, facts: f.facts.filter(x => x.value.trim() && x.label.trim()) };
      if (initial) await api(`/api/case-stories/${initial.id}`, 'PUT', body);
      else await api('/api/case-stories', 'POST', body);
      onSaved();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!initial || !window.confirm(t('stories.removeConfirm', { title: initial.title }))) return;
    setBusy(true);
    try { await api(`/api/case-stories/${initial.id}`, 'DELETE'); onDeleted(); } catch (e) { setErr((e as Error).message); setBusy(false); }
  };

  const txt = (k: 'title' | 'problem' | 'proposal' | 'effect_value' | 'effect_label' | 'extra_value' | 'extra_label' | 'source', label: string, area = false, hint?: string) => (
    <Field label={label} hint={hint}>{(id, d) => area
      ? <textarea id={id} aria-describedby={d} className="st-input" value={f[k] ?? ''} onChange={e => set(k, e.target.value)} />
      : <input id={id} aria-describedby={d} className="st-input" value={f[k] ?? ''} onChange={e => set(k, e.target.value)} />}
    </Field>
  );

  return (
    <Dialog size="lg" title={initial ? t('stories.form.titleEdit') : t('stories.form.titleNew')} onClose={onClose}
      footer={<>
        {initial && <Button variant="danger" onClick={remove} disabled={busy} className="sx-form-del">{t('stories.remove')}</Button>}
        <Button onClick={onClose}>{t('stories.form.cancel')}</Button>
        <Button variant="primary" onClick={save} disabled={busy}>{busy ? t('common.saving') : t('stories.form.save')}</Button>
      </>}>
      <div className="sx-form">
        <div className="sx-form-row">
          <Field label={t('stories.form.seq')} hint={t('stories.form.seqHint')}>{(id, d) => (
            <input id={id} aria-describedby={d} className="st-input" inputMode="numeric" value={f.seq_no ?? ''}
              onChange={e => set('seq_no', e.target.value.trim() ? Number(e.target.value.replace(/\D/g, '')) || null : null)} />
          )}</Field>
          <Button onClick={prefill} disabled={!f.seq_no}>{t('stories.form.prefill')}</Button>
        </div>
        {pre && <div className="sx-note">{pre}</div>}
        {txt('title', t('stories.form.name'))}
        {txt('problem', t('stories.form.problem'), true)}
        <fieldset className="sx-fs">
          <legend>{t('stories.form.facts')}</legend>
          {facts.map((x, i) => (
            <div className="sx-form-fact" key={i}>
              <input className="st-input" aria-label={`${t('stories.form.factValue')} ${i + 1}`} placeholder={t('stories.form.factValue')} value={x.value} onChange={e => setFact(i, 'value', e.target.value)} />
              <input className="st-input" aria-label={`${t('stories.form.factLabel')} ${i + 1}`} placeholder={t('stories.form.factLabel')} value={x.label} onChange={e => setFact(i, 'label', e.target.value)} />
            </div>
          ))}
        </fieldset>
        {txt('proposal', t('stories.form.proposal'), true)}
        <div className="sx-form-2">
          {txt('effect_value', t('stories.form.effectValue'))}
          {txt('effect_label', t('stories.form.effectLabel'))}
        </div>
        <div className="sx-form-2">
          <Field label={t('stories.form.kind')}>{id => (
            <select id={id} className="st-select" value={f.effect_kind} onChange={e => set('effect_kind', e.target.value as StoryInput['effect_kind'])}>
              {KINDS.map(k => <option key={k} value={k}>{t(`stories.kinds.${k}` as never)}</option>)}
            </select>
          )}</Field>
          <Field label={t('stories.form.period')} hint={t('stories.form.periodHint')}>{(id, d) => (
            <select id={id} aria-describedby={d} className="st-select" value={f.effect_period} onChange={e => set('effect_period', e.target.value as StoryInput['effect_period'])}>
              {PERIODS.map(p => <option key={p} value={p}>{t(`stories.periods.${p}` as never) || '—'}</option>)}
            </select>
          )}</Field>
        </div>
        <div className="sx-form-2">
          {txt('extra_value', t('stories.form.extraValue'))}
          {txt('extra_label', t('stories.form.extraLabel'))}
        </div>
        {txt('source', t('stories.form.source'), true)}
        <div className="sx-form-2">
          <Field label={t('stories.form.order')}>{id => (
            <input id={id} className="st-input" inputMode="numeric" value={f.sort_order} onChange={e => set('sort_order', Number(e.target.value.replace(/[^\d-]/g, '')) || 0)} />
          )}</Field>
          <label className="sx-check"><input type="checkbox" checked={f.published} onChange={e => set('published', e.target.checked)} /> {t('stories.form.published')}</label>
        </div>
        {err && <div className="st-field-error" role="alert">{err}</div>}
      </div>
    </Dialog>
  );
}
