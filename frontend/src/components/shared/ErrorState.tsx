import { AlertOctagon, RefreshCw } from 'lucide-react';

interface Props {
  title?: string;
  description?: string;
  onRetry?: () => void;
}

export default function ErrorState({
  title = 'Не удалось загрузить',
  description,
  onRetry,
}: Props) {
  return (
    <div style={{
      display: 'flex',
      alignItems: 'flex-start',
      gap: 12,
      padding: '14px 16px',
      borderRadius: 10,
      background: 'var(--surface)',
      border: '1px solid var(--border)',
      borderLeft: '3px solid var(--status-overdue)',
    }}>
      <div style={{ flexShrink: 0, marginTop: 1, color: 'var(--status-overdue)' }}>
        <AlertOctagon size={18} strokeWidth={1.8} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', marginBottom: description ? 2 : 0 }}>
          {title}
        </div>
        {description && (
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{description}</div>
        )}
      </div>
      {onRetry && (
        <button
          onClick={onRetry}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 5,
            padding: '5px 12px',
            borderRadius: 6,
            flexShrink: 0,
            border: '1px solid var(--border)',
            background: 'none',
            cursor: 'pointer',
            fontSize: 12,
            fontWeight: 500,
            color: 'var(--text)',
          }}
        >
          <RefreshCw size={12} />
          Повторить
        </button>
      )}
    </div>
  );
}
