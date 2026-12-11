// Базовые элементы «Степь»: заголовок страницы, карточка, KPI, кнопки, поля, статус.
// Стили в styles/ui.css, цвета только из токенов.
import React, { useEffect, useId, useRef, useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { useI18n } from '@/i18n';

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="st-page-head">
      <div>
        <h1 className="st-h1">{title}</h1>
        {subtitle && <p className="st-lead">{subtitle}</p>}
      </div>
      {actions && <div className="st-page-actions">{actions}</div>}
    </header>
  );
}

type CardProps = React.HTMLAttributes<HTMLElement> & { tone?: 'default' | 'late' | 'focus'; as?: 'section' | 'div' | 'article' };
export function Card({ tone = 'default', as: Tag = 'section', className = '', ...rest }: CardProps) {
  return <Tag className={`st-card${tone !== 'default' ? ` st-card--${tone}` : ''} ${className}`.trim()} {...rest} />;
}

export function CardHead({ title, subtitle, action }: { title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="st-card-head">
      <div>
        <h2 className="st-h2">{title}</h2>
        {subtitle && <p className="st-card-sub">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

/** KPI-плашка: подпись uppercase 11 px, число Montserrat 700 26. */
export function Kpi({ label, value, extra, tone }: { label: React.ReactNode; value: React.ReactNode; extra?: React.ReactNode; tone?: 'late' }) {
  return (
    <div className={`st-kpi${tone ? ` st-kpi--${tone}` : ''}`}>
      <div className="st-label">{label}</div>
      <div className="st-kpi-value">{value}{extra && <span className="st-kpi-extra">{extra}</span>}</div>
    </div>
  );
}

export function Progress({ value, label, tone }: { value: number; label: string; tone?: 'late' | 'warn' }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="st-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v)} aria-label={label}>
      <div className={`st-progress-bar${tone ? ` st-progress-bar--${tone}` : ''}`} style={{ width: `${v}%` }} />
    </div>
  );
}

type BtnProps = React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; size?: 'md' | 'sm' };
export function Button({ variant = 'secondary', size = 'md', className = '', type = 'button', ...rest }: BtnProps) {
  return <button type={type} className={`st-btn st-btn--${variant}${size === 'sm' ? ' st-btn--sm' : ''} ${className}`.trim()} {...rest} />;
}

/** Поле с видимой подписью. hideLabel оставляет подпись только для экранного диктора. */
export function Field({ label, hint, error, hideLabel, children }: { label: string; hint?: string; error?: string | null; hideLabel?: boolean; children: (id: string, describedBy?: string) => React.ReactNode }) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errId = error ? `${id}-err` : undefined;
  const describedBy = [hintId, errId].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`st-field${error ? ' has-error' : ''}`}>
      <label htmlFor={id} className={hideLabel ? 'st-sr-only' : 'st-field-label'}>{label}</label>
      {children(id, describedBy)}
      {hint && <div id={hintId} className="st-field-hint">{hint}</div>}
      <div id={errId} className="st-field-error" aria-live="polite">{error}</div>
    </div>
  );
}

export type StatusKind = 'done' | 'work' | 'removed' | 'nosup' | 'none';

/** Класс статуса по нормализованному тексту из базы. */
export function statusKind(status: string | null | undefined): StatusKind {
  const s = (status ?? '').trim().toLowerCase();
  if (!s) return 'none';
  if (s.startsWith('исполнено') && !s.includes('частично')) return 'done';
  if (s === 'для снятия с контроля' || s === 'снято с контроля') return 'removed';
  if (s.startsWith('не поддерживается')) return 'nosup';
  return 'work';
}

/** Статус: маркер + подпись, просрочка отдельной строкой «Просрочено +N дн.». */
export function StatusLabel({ status, overdueDays }: { status: string | null | undefined; overdueDays?: number | null }) {
  const { t } = useI18n();
  const kind = statusKind(status);
  return (
    <span className="st-status">
      <span className="st-status-line"><span className={`st-mk st-mk--${kind}`} aria-hidden="true" />{status || t('status.noStatus')}</span>
      {overdueDays != null && overdueDays > 0 && <span className="st-late">{t('status.overdueDays', { n: overdueDays })}</span>}
    </span>
  );
}

export function LoadingBlock() {
  const { t } = useI18n();
  return <div className="st-state" role="status" aria-live="polite"><span className="st-spinner" aria-hidden="true" />{t('common.loading')}</div>;
}

export function ErrorBlock({ onRetry, message }: { onRetry?: () => void; message?: string }) {
  const { t } = useI18n();
  return (
    <div className="st-state st-state--error" role="alert">
      {message ?? t('common.error')}
      {onRetry && <Button size="sm" onClick={onRetry}>{t('common.retry')}</Button>}
    </div>
  );
}

export function EmptyBlock({ children }: { children?: React.ReactNode }) {
  const { t } = useI18n();
  return <div className="st-state">{children ?? t('common.empty')}</div>;
}

/** Диалог: role="dialog", Escape закрывает, фокус переходит внутрь и возвращается обратно. */
// Открытые окна по порядку: клавиши обрабатывает только верхнее (окно отзыва
// поверх карточки записи закрывается по Escape, карточка остается).
const dialogStack: string[] = [];

export function Dialog({ title, onClose, children, footer, size = 'md' }: { title: string; onClose: () => void; children: React.ReactNode; footer?: React.ReactNode; size?: 'md' | 'lg' }) {
  const { t } = useI18n();
  const ref = React.useRef<HTMLDivElement>(null);
  const titleId = useId();
  React.useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input, select, textarea, button:not(.st-dialog-x)');
    (first ?? ref.current)?.focus();
    dialogStack.push(titleId);
    const onKey = (e: KeyboardEvent) => {
      if (dialogStack[dialogStack.length - 1] !== titleId) return;
      if (e.key === 'Escape') { e.stopPropagation(); onClose(); }
      if (e.key === 'Tab' && ref.current) {
        const els = [...ref.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])')];
        if (!els.length) return;
        const a = els[0], z = els[els.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const i = dialogStack.lastIndexOf(titleId);
      if (i >= 0) dialogStack.splice(i, 1);
      prev?.focus?.();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="st-dialog-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`st-dialog st-dialog--${size}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} tabIndex={-1}>
        <div className="st-dialog-head">
          <h2 className="st-h2" id={titleId}>{title}</h2>
          <button type="button" className="st-icon-btn st-dialog-x" onClick={onClose} aria-label={t('common.close')}>×</button>
        </div>
        <div className="st-dialog-body">{children}</div>
        {footer && <div className="st-dialog-foot">{footer}</div>}
      </div>
    </div>
  );
}

/** Пагинация «Страница N из M · Назад / Далее». */
export function Pager({ page, pages, onPage, info }: { page: number; pages: number; onPage: (p: number) => void; info?: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <nav className="st-pager" aria-label={t('common.pagination')}>
      <span className="st-pager-info">{info ?? t('common.pageOf', { page, pages })}</span>
      <span className="st-pager-btns">
        <Button size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>{t('common.prev')}</Button>
        <Button size="sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>{t('common.next')}</Button>
      </span>
    </nav>
  );
}

/** Пояснение по значку «?»: открывается нажатием, наведением и фокусом; Esc и клик мимо закрывают. */
export function InfoHint({ text, label }: { text: React.ReactNode; label?: string }) {
  const { t } = useI18n();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDoc); document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey); };
  }, [open]);
  const shown = open || hover;
  return (
    <span className="st-hint" ref={ref} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <button type="button" className="st-hint-btn" aria-label={label ?? t('common.hint')} aria-expanded={shown} aria-describedby={shown ? id : undefined}
        onClick={() => setOpen(o => !o)} onFocus={() => setHover(true)} onBlur={() => setHover(false)}>
        <CircleHelp size={16} aria-hidden="true" />
      </button>
      {shown && <span role="tooltip" id={id} className="st-hint-pop">{text}</span>}
    </span>
  );
}
