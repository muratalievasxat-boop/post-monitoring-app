// Базовые элементы «Степь»: заголовок страницы, карточка, KPI, кнопки, поля, статус.
// Стили в styles/ui.css, цвета только из токенов.
import React, { useId } from 'react';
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

export type StatusKind = 'done' | 'work' | 'review' | 'none';

/** Класс статуса по нормализованному тексту из базы. */
export function statusKind(status: string | null | undefined): StatusKind {
  const s = (status ?? '').trim().toLowerCase();
  if (!s) return 'none';
  if (s.startsWith('исполнено') && !s.includes('частично')) return 'done';
  if (s === 'для снятия с контроля' || s === 'снято с контроля' || s.startsWith('не поддерживается')) return 'review';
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
