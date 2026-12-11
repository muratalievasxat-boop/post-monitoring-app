// Отзыв о системе: окно из верхней панели (любая страница) и из карточки записи.
// Сохраняется с автором, страницей, записью и временем (backend/src/routes/feedback.js).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquarePlus } from 'lucide-react';
import { api } from '@/lib/api';
import { useI18n, formatDate } from '@/i18n';
import { Button, Dialog, Field } from '@/components/ui';

export interface FeedbackContext {
  /** Раздел (хэш без #), например registry. */
  page: string;
  /** Название страницы для людей, например «Реестр». */
  pageLabel: string;
  /** Адрес внутри приложения, например #registry. */
  url?: string;
  recordId?: number | string | null;
  /** Подпись записи, например «Рекомендация № 12». */
  recordLabel?: string | null;
}

export interface FeedbackItem {
  id: number;
  created_at: string;
  user_name: string | null;
  user_email?: string | null;
  user_role: string | null;
  page: string | null;
  page_label: string | null;
  url: string | null;
  record_id: number | null;
  record_label: string | null;
  text: string;
  processed_at: string | null;
  processed_by_name: string | null;
  note: string | null;
}

export function formatDateTime(d: string | null | undefined): string {
  if (!d) return '';
  const x = new Date(d);
  if (Number.isNaN(x.getTime())) return '';
  return `${formatDate(x)} ${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`;
}

export function FeedbackDialog({ context, onClose }: { context: FeedbackContext; onClose: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [showMine, setShowMine] = useState(false);
  const mine = useQuery<FeedbackItem[]>({
    queryKey: ['/api/feedback/mine'],
    queryFn: () => api<FeedbackItem[]>('/api/feedback/mine'),
    enabled: showMine,
  });

  const about = context.recordLabel
    ? t('feedback.aboutRecord', { record: context.recordLabel, page: context.pageLabel })
    : t('feedback.aboutPage', { page: context.pageLabel });

  async function send() {
    setError(null);
    setBusy(true);
    try {
      await api('/api/feedback', 'POST', {
        text, page: context.page, page_label: context.pageLabel, url: context.url ?? `#${context.page}`,
        record_id: context.recordId ?? null, record_label: context.recordLabel ?? null,
      });
      setSent(true);
      setText('');
      qc.invalidateQueries({ queryKey: ['/api/feedback/mine'] });
      qc.invalidateQueries({ queryKey: ['/api/feedback'] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={t('feedback.title')}
      onClose={onClose}
      footer={sent ? <>
        <Button onClick={() => setSent(false)}>{t('feedback.another')}</Button>
        <Button variant="primary" onClick={onClose}>{t('common.close')}</Button>
      </> : <>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        <Button variant="primary" disabled={busy || text.trim().length < 3} onClick={send}>{busy ? t('feedback.sending') : t('feedback.send')}</Button>
      </>}
    >
      <div className="st-fb">
        <div className="st-fb-about"><span className="st-muted">{t('feedback.about')}:</span> {about}</div>
        {sent ? (
          <div className="st-msg st-msg--ok" role="status">{t('feedback.sent')}</div>
        ) : (
          <Field label={t('feedback.text')} error={error}>
            {(id, d) => (
              <textarea id={id} aria-describedby={d} className="st-input" rows={5} maxLength={4000} value={text}
                placeholder={t('feedback.placeholder')} onChange={e => setText(e.target.value)} />
            )}
          </Field>
        )}
        <button type="button" className="st-link-btn" aria-expanded={showMine} onClick={() => setShowMine(v => !v)}>{t('feedback.mine')}</button>
        {showMine && (
          <ul className="st-fb-mine">
            {mine.isLoading && <li className="st-muted">{t('common.loading')}</li>}
            {mine.data && !mine.data.length && <li className="st-muted">{t('feedback.mineEmpty')}</li>}
            {mine.data?.map(f => (
              <li key={f.id}>
                <div className="st-fb-mine-head">
                  <span className="st-muted">{formatDateTime(f.created_at)} · {f.record_label ? `${f.record_label}, ` : ''}{f.page_label}</span>
                  <span className={`st-fb-state${f.processed_at ? ' is-done' : ''}`}>{f.processed_at ? t('feedback.stDone') : t('feedback.stOpen')}</span>
                </div>
                <div className="st-fb-text">{f.text}</div>
                {f.note && <div className="st-fb-note">{t('feedback.answer', { note: f.note })}</div>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/** Кнопка «Оставить отзыв» с окном. */
export function FeedbackButton({ context, compact, className = '' }: { context: () => FeedbackContext; compact?: boolean; className?: string }) {
  const { t } = useI18n();
  const [ctx, setCtx] = useState<FeedbackContext | null>(null);
  return (
    <>
      <button type="button" className={`st-btn st-btn--secondary st-fb-btn${compact ? ' st-fb-btn--compact' : ''} ${className}`}
        onClick={() => setCtx(context())} aria-label={t('feedback.button')} title={t('feedback.button')}>
        <MessageSquarePlus size={16} aria-hidden="true" />
        <span className="st-fb-btn-label">{compact ? t('feedback.buttonShort') : t('feedback.button')}</span>
      </button>
      {ctx && <FeedbackDialog context={ctx} onClose={() => setCtx(null)} />}
    </>
  );
}
