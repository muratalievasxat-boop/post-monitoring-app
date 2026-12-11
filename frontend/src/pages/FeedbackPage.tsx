// Отзывы пользователей (администратор и руководитель управления): новые,
// обработанные, все; отметка «обработано» с необязательным ответом автору.
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { useI18n, type TKey } from '@/i18n';
import { PageHeader, Card, Button, LoadingBlock, ErrorBlock, EmptyBlock } from '@/components/ui';
import { formatDateTime, type FeedbackItem } from '@/components/feedback/FeedbackDialog';

type Filter = 'open' | 'done' | 'all';
interface FeedbackResponse { items: FeedbackItem[]; counts: { open: number; done: number } }

function Item({ f }: { f: FeedbackItem }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [note, setNote] = useState(f.note ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const done = !!f.processed_at;
  const roleKey = `roles.${f.user_role}` as TKey;

  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/feedback/${f.id}`, 'PATCH', done ? { processed: false } : { processed: true, note });
      await qc.invalidateQueries({ queryKey: ['/api/feedback'] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className={`st-fb-item${done ? ' is-done' : ''}`}>
      <div className="st-fb-meta">
        <b>{f.user_name ?? f.user_email ?? t('common.dash')}</b>
        <span className="st-muted">{f.user_role ? t(roleKey) : ''}</span>
        <span className="st-muted">{formatDateTime(f.created_at)}</span>
      </div>
      <div className="st-fb-main">
        <div className="st-fb-where">
          <span>{f.page_label ?? f.page ?? t('common.dash')}</span>
          {f.record_label && <span>{t('feedback.record', { record: f.record_label })}</span>}
          {f.url && <a href={f.url}>{t('feedback.openPlace')}</a>}
        </div>
        <div className="st-fb-text">{f.text}</div>
        {done && f.note && <div className="st-fb-note">{t('feedback.answer', { note: f.note })}</div>}
        {error && <div className="st-field-error" role="alert">{error}</div>}
      </div>
      <div className="st-fb-side">
        <span className={`st-fb-state${done ? ' is-done' : ''}`}>{done ? t('feedback.stDone') : t('feedback.stOpen')}</span>
        {done && f.processed_by_name && <span className="st-muted st-fb-by">{t('feedback.doneBy', { who: f.processed_by_name, when: formatDateTime(f.processed_at) })}</span>}
        {!done && (
          <textarea className="st-input" rows={2} maxLength={2000} value={note} aria-label={t('feedback.note')}
            placeholder={t('feedback.notePh')} onChange={e => setNote(e.target.value)} />
        )}
        <Button size="sm" variant={done ? 'secondary' : 'primary'} disabled={busy} onClick={toggle}>
          {done ? t('feedback.markOpen') : t('feedback.markDone')}
        </Button>
      </div>
    </li>
  );
}

export default function FeedbackPage() {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>('open');
  const { data, isLoading, error, refetch } = useQuery<FeedbackResponse>({
    queryKey: ['/api/feedback', filter],
    queryFn: () => api<FeedbackResponse>(`/api/feedback?status=${filter}`),
  });
  const labels: Record<Filter, TKey> = { open: 'feedback.fOpen', done: 'feedback.fDone', all: 'feedback.fAll' };

  return (
    <div className="st-page">
      <PageHeader title={t('feedback.pageTitle')}
        subtitle={data ? t('feedback.count', { open: data.counts.open, done: data.counts.done }) : t('feedback.pageSub')}
        actions={
          <div className="st-seg st-seg--fb" role="group" aria-label={t('feedback.pageTitle')}>
            {(['open', 'done', 'all'] as Filter[]).map(f => (
              <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>{t(labels[f])}</button>
            ))}
          </div>
        } />
      <Card>
        {isLoading ? <LoadingBlock /> : error ? <ErrorBlock onRetry={() => refetch()} /> : !data?.items.length ? <EmptyBlock>{t('feedback.empty')}</EmptyBlock> : (
          <ul className="st-fb-list" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {data.items.map(f => <Item key={`${f.id}-${f.processed_at ?? ''}`} f={f} />)}
          </ul>
        )}
      </Card>
    </div>
  );
}
