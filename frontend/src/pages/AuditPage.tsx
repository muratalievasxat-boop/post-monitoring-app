import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ScrollText, Download } from 'lucide-react';
import { downloadWithAuth } from '@/lib/download';

interface AuditItem {
  id: string;
  at: string;
  user_email: string | null;
  user_role: string | null;
  ip: string | null;
  action: string;
  object_type: string | null;
  object_id: string | null;
  result: string;
  details: Record<string, unknown> | null;
}

interface AuditResponse {
  items: AuditItem[];
  total: number;
  stats: { failed_logins_24h: number; lockouts_7d: number; denied_7d: number };
}

// Понятные названия частых событий; остальные показываются как есть.
const ACTION_LABELS: Record<string, string> = {
  'auth.login': 'Вход',
  'auth.password_ok': 'Пароль верен, ожидается код',
  'auth.mfa': 'Ввод кода второго фактора',
  'auth.logout': 'Выход',
  'auth.password_change': 'Смена пароля',
  'auth.mfa_setup': 'Начало подключения 2FA',
  'auth.mfa_enable': 'Подключение 2FA',
  'auth.mfa_disable': 'Отключение 2FA',
  'auth.mfa_recovery_regenerate': 'Новые резервные коды',
  'auth.recovery_code_used': 'Вход по резервному коду',
  'user.create': 'Создание пользователя',
  'user.change': 'Изменение пользователя',
  'user.delete': 'Удаление пользователя',
  'data.export': 'Выгрузка данных',
  'file.download': 'Скачивание вложения',
  'audit.export': 'Выгрузка журнала',
  'recommendations.status.update': 'Смена статуса рекомендации',
  'recommendations.bulk.status.update': 'Массовая смена статусов',
  'admin.registry.import.create': 'Загрузка свода в реестр',
  'mio.import.create': 'Загрузка плана МИО',
  'mio.transfer.create': 'Перенос рекомендаций МИО',
  'mio.dedupe.create': 'Объединение дублей МИО',
};

const RESULT_STYLE: Record<string, { label: string; color: string }> = {
  ok: { label: 'успешно', color: '#059669' },
  fail: { label: 'ошибка ввода', color: '#d97706' },
  locked: { label: 'блокировка', color: '#dc2626' },
  denied: { label: 'отказ в доступе', color: '#dc2626' },
  error: { label: 'сбой', color: '#64748b' },
};

const PAGE = 50;

function buildQuery(f: Record<string, string>, extra: Record<string, string> = {}) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries({ ...f, ...extra })) if (v) p.set(k, v);
  return p.toString();
}

function describe(d: Record<string, unknown> | null): string {
  if (!d) return '';
  const parts: string[] = [];
  if (d.target) parts.push(String(d.target));
  if (d.reason) parts.push(String(d.reason));
  if (d.method && typeof d.method === 'string' && d.method.length < 20 && !d.path) parts.push(`способ: ${d.method}`);
  if (d.locked_minutes) parts.push(`блокировка ${d.locked_minutes} мин`);
  if (d.status && typeof d.status === 'string') parts.push(`статус: ${d.status}`);
  if (d.role && typeof d.role === 'object') parts.push(`роль: ${JSON.stringify(d.role)}`);
  if (d.file && typeof d.file === 'object') parts.push(`файл: ${(d.file as { name?: string }).name}`);
  if (d.path) parts.push(String(d.path));
  for (const k of ['mfa_reset', 'unlock', 'password_reset', 'sessions_revoked']) if (d[k]) parts.push(k);
  return parts.join(' · ');
}

export default function AuditPage() {
  const [filters, setFilters] = useState({ user: '', action: '', result: '', from: '', to: '', security: '' });
  const [offset, setOffset] = useState(0);

  const q = buildQuery(filters, { limit: String(PAGE), offset: String(offset) });
  const { data, isLoading, error } = useQuery<AuditResponse>({
    queryKey: ['/api/audit', q],
    queryFn: async () => {
      const res = await fetch(`/api/audit?${q}`);
      if (!res.ok) throw new Error('Ошибка загрузки журнала');
      return res.json();
    },
  });

  function set(k: keyof typeof filters) {
    return (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
      setOffset(0);
      setFilters(f => ({ ...f, [k]: e.target.type === 'checkbox' ? ((e.target as HTMLInputElement).checked ? '1' : '') : e.target.value }));
    };
  }

  const inp: React.CSSProperties = {
    padding: '6px 10px', borderRadius: 8, fontSize: 13, border: '1px solid hsl(var(--border))',
    background: 'hsl(var(--background))', color: 'hsl(var(--foreground))',
  };

  return (
    <div className="content" style={{ gap: 16 }}>
      {data && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          {[
            ['Неудачных входов за сутки', data.stats.failed_logins_24h],
            ['Блокировок за неделю', data.stats.lockouts_7d],
            ['Отказов в доступе за неделю', data.stats.denied_7d],
          ].map(([label, n]) => (
            <div key={label as string} className="card" style={{ padding: '14px 16px' }}>
              <div style={{ fontSize: 12, color: 'hsl(var(--muted-foreground))' }}>{label}</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: Number(n) > 0 ? '#dc2626' : 'hsl(var(--foreground))' }}>{n}</div>
            </div>
          ))}
        </div>
      )}

      <div className="card" style={{ padding: '18px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
          <ScrollText size={16} style={{ color: 'hsl(var(--muted-foreground))' }} />
          <span style={{ fontWeight: 700, fontSize: 15 }}>Журнал действий</span>
          {data && <span style={{ fontSize: 12, color: 'hsl(var(--muted-foreground))' }}>Записей: {data.total}</span>}
          <button type="button" onClick={() => { downloadWithAuth(`/api/audit/export.csv?${buildQuery(filters)}`, 'audit.csv').catch(e => alert(e.message)); }}
            style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6, padding: '6px 12px', borderRadius: 8, border: '1px solid hsl(var(--border))', background: 'none', color: 'hsl(var(--foreground))', fontSize: 13, cursor: 'pointer' }}>
            <Download size={14} /> Выгрузить CSV
          </button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
          <input placeholder="Пользователь (email)" value={filters.user} onChange={set('user')} style={{ ...inp, minWidth: 200 }} aria-label="Пользователь" />
          <select value={filters.action} onChange={set('action')} style={inp} aria-label="Действие">
            <option value="">Все действия</option>
            <option value="auth.">Вход и учетные записи</option>
            <option value="user.">Управление пользователями</option>
            <option value="recommendations.">Рекомендации</option>
            <option value="mio.">МИО</option>
            <option value="cases.">Кейсы ТД</option>
            <option value="data.export">Выгрузки</option>
          </select>
          <select value={filters.result} onChange={set('result')} style={inp} aria-label="Результат">
            <option value="">Любой результат</option>
            {Object.entries(RESULT_STYLE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
          <input type="date" value={filters.from} onChange={set('from')} style={inp} aria-label="С даты" />
          <input type="date" value={filters.to} onChange={set('to')} style={inp} aria-label="По дату" />
          <label style={{ fontSize: 13, display: 'flex', gap: 6, alignItems: 'center' }}>
            <input type="checkbox" checked={filters.security === '1'} onChange={set('security')} /> Только безопасность
          </label>
        </div>

        {error ? <div style={{ color: '#dc2626', fontSize: 13 }}>Не удалось загрузить журнал</div>
        : isLoading || !data ? <div style={{ padding: 24, textAlign: 'center', color: 'hsl(var(--muted-foreground))', fontSize: 13 }}>Загрузка...</div>
        : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ borderBottom: '1px solid hsl(var(--border))' }}>
                  {['Время', 'Пользователь', 'Действие', 'Результат', 'Подробности', 'IP'].map(h => (
                    <th key={h} style={{ padding: '6px 8px', textAlign: 'left', fontWeight: 600, fontSize: 11, color: 'hsl(var(--muted-foreground))', whiteSpace: 'nowrap' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.items.map(i => {
                  const r = RESULT_STYLE[i.result] ?? { label: i.result, color: '#64748b' };
                  return (
                    <tr key={i.id} style={{ borderBottom: '1px solid hsl(var(--border))', verticalAlign: 'top' }}>
                      <td style={{ padding: '7px 8px', whiteSpace: 'nowrap' }}>{new Date(i.at).toLocaleString('ru')}</td>
                      <td style={{ padding: '7px 8px' }}>{i.user_email ?? '—'}{i.user_role && <div style={{ fontSize: 11, color: 'hsl(var(--muted-foreground))' }}>{i.user_role}</div>}</td>
                      <td style={{ padding: '7px 8px' }}>{ACTION_LABELS[i.action] ?? i.action}{i.object_id && <span style={{ color: 'hsl(var(--muted-foreground))' }}> #{i.object_id}</span>}</td>
                      <td style={{ padding: '7px 8px', color: r.color, fontWeight: 600, whiteSpace: 'nowrap' }}>{r.label}</td>
                      <td style={{ padding: '7px 8px', color: 'hsl(var(--muted-foreground))', maxWidth: 380, wordBreak: 'break-word' }}>{describe(i.details)}</td>
                      <td style={{ padding: '7px 8px', color: 'hsl(var(--muted-foreground))', whiteSpace: 'nowrap' }}>{i.ip}</td>
                    </tr>
                  );
                })}
                {data.items.length === 0 && (
                  <tr><td colSpan={6} style={{ padding: 24, textAlign: 'center', color: 'hsl(var(--muted-foreground))' }}>Записей нет</td></tr>
                )}
              </tbody>
            </table>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end', marginTop: 12, alignItems: 'center', fontSize: 13 }}>
              <span style={{ color: 'hsl(var(--muted-foreground))' }}>{data.total ? `${offset + 1}–${Math.min(offset + PAGE, data.total)} из ${data.total}` : ''}</span>
              <button type="button" disabled={offset === 0} onClick={() => setOffset(o => Math.max(0, o - PAGE))} style={{ ...inp, cursor: 'pointer' }}>Назад</button>
              <button type="button" disabled={offset + PAGE >= data.total} onClick={() => setOffset(o => o + PAGE)} style={{ ...inp, cursor: 'pointer' }}>Далее</button>
            </div>
          </div>
        )}
        <div style={{ fontSize: 12, color: 'hsl(var(--muted-foreground))', marginTop: 12 }}>
          Записи журнала нельзя изменить или удалить средствами системы. Пароли и коды в журнал не попадают.
        </div>
      </div>
    </div>
  );
}
