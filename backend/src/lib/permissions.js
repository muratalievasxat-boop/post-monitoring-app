// Роли и права. Единственный источник правил для сервера: маршруты проверяют
// права здесь, а интерфейс только скрывает недоступные кнопки (docs/ROLES.md).
//
// Рабочие роли управления:
//   admin    Администратор: пользователи, импорт свода, эффекты, резервные копии.
//   head     Руководитель управления: видит все, меняет любые статусы,
//            утверждает закрытие, видит журнал действий.
//   analyst  Исполнитель: ведет реестр, закрытие отправляет на утверждение.
//   leadership  Руководство (просмотр): вышестоящее руководство. Видит все
//            разделы и карточки, скачивает выгрузки, оставляет отзывы; ничего
//            не меняет, не видит пользователей, импорт, резервные копии и журнал.
// Прежние роли сохранены без изменений: viewer (просмотр), monitor (только
// реестр, только чтение), td (кейсы своего территориального департамента).

export const ROLES = ['admin', 'head', 'analyst', 'leadership', 'viewer', 'monitor', 'td'];

// Группы ролей для проверок на маршрутах.
export const READERS = ['admin', 'head', 'analyst', 'leadership', 'viewer', 'monitor']; // Обзор, Реестр, Эффекты
export const EDITORS = ['admin', 'head', 'analyst'];                       // статусы, комментарии, документы
export const MANAGERS = ['admin', 'head'];                                 // утверждение закрытия, журнал, удаление документов, отзывы
export const DOWNLOADERS = [...EDITORS, 'leadership'];                    // выгрузки Excel
// Регионы (МИО) и кейсы ТД: все, кроме monitor и td.
export const FULL_READERS = ['admin', 'head', 'analyst', 'leadership', 'viewer'];

// Статусы, которые можно поставить через интерфейс и API. Прочие значения
// приходят только из импорта свода.
export const ALLOWED_STATUSES = [
  'В работе', 'Исполнено', 'Исполнено частично', 'Не исполнено',
  'Не поддерживается', 'Для снятия с контроля', 'Снято с контроля',
];
// Статусы, снимающие рекомендацию с контроля: исполнитель ставит их только
// через утверждение руководителем.
export const CLOSING_STATUSES = ['Исполнено', 'Для снятия с контроля', 'Снято с контроля'];

// Закрепление регионов и циклов за исполнителем. Решение 11.12.2026: пока
// выключено, все исполнители работают со всем реестром. Структура (колонки
// scope_*) сохранена; включается переменной окружения EXECUTOR_SCOPE=1, тогда
// статусы, комментарии и документы исполнитель меняет только в своей области.
export const scopeEnabled = () => ['1', 'true', 'yes'].includes(String(process.env.EXECUTOR_SCOPE || '').toLowerCase());

export function normalizeStatus(raw) {
  const v = String(raw ?? '').trim().replace(/\s+/g, ' ');
  if (!v) return null;
  const lower = v.toLowerCase();
  return ALLOWED_STATUSES.find(s => s.toLowerCase() === lower) || undefined;
}

export const isClosing = (status) => CLOSING_STATUSES.includes(status);
export const isManager = (user) => MANAGERS.includes(user?.role);
export const isEditor = (user) => EDITORS.includes(user?.role);

function list(v) {
  return Array.isArray(v) ? v.map(s => String(s).trim()).filter(Boolean) : [];
}

// Запись входит в закрепленную за исполнителем область, если ее регион или
// цикл есть в списке пользователя. Руководитель и администратор не ограничены.
export function inScope(user, record) {
  if (!user || !record) return false;
  if (isManager(user)) return true;
  if (user.role !== 'analyst') return false;
  const regions = list(user.scope_regions);
  const cycles = list(user.scope_cycles);
  const region = String(record.region ?? '').trim();
  const cycle = String(record.cycle ?? '').trim();
  return (!!region && regions.includes(region)) || (!!cycle && cycles.includes(cycle));
}

/**
 * Может ли пользователь выполнить действие над записью.
 * @param {object} user  req.user (role, scope_regions, scope_cycles)
 * @param {'status'|'comment'|'attach'|'approve'|'detach'} action
 * @param {object} [record]  { region, cycle }
 */
export function canWrite(user, action, record) {
  if (!isEditor(user)) return false;
  if (action === 'approve' || action === 'detach') return isManager(user);
  if (isManager(user)) return true;
  // Исполнитель
  return scopeEnabled() ? inScope(user, record) : true;
}

// Что фактически произойдет при смене статуса: исполнитель, выбравший
// закрывающий статус, создает заявку на утверждение.
export function statusChangeMode(user, status) {
  if (!status) return 'none';
  return !isManager(user) && isClosing(status) ? 'request' : 'apply';
}

// Проверка закрепления, присланного администратором.
export function sanitizeScope(input, { allowedRegions, max = 50 } = {}) {
  if (input == null) return [];
  if (!Array.isArray(input)) throw new Error('Ожидается список');
  const out = [...new Set(input.map(s => String(s).trim()).filter(Boolean))];
  if (out.length > max) throw new Error('Слишком длинный список');
  if (out.some(s => s.length > 100)) throw new Error('Слишком длинное значение');
  if (allowedRegions) {
    const bad = out.filter(s => !allowedRegions.includes(s));
    if (bad.length) throw new Error(`Неизвестный регион: ${bad[0]}`);
  }
  return out;
}
