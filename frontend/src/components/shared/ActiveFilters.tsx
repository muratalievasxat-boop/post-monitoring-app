// Примененные фильтры над результатами: каждый можно снять, все сразу сбросить.
// Один вид для реестра, раздела регионов и дашборда.

export interface ActiveFilter {
  key: string;
  label: string;
  onRemove: () => void;
}

export default function ActiveFilters({ items, onReset }: { items: ActiveFilter[]; onReset?: () => void }) {
  if (items.length === 0) return null;
  return (
    <div className="filter-chip-bar active-filters" aria-label="Примененные фильтры">
      <span className="active-filters-label">Применено:</span>
      {items.map(({ key, label, onRemove }) => (
        <span key={key} className={`filter-chip${key === 'overdue' ? ' filter-chip--overdue' : ''}`}>
          <span>{label}</span>
          <button type="button" className="filter-chip-close" onClick={onRemove} aria-label={`Убрать фильтр ${label}`}>✕</button>
        </span>
      ))}
      {onReset && items.length > 1 && (
        <button type="button" className="filter-chip-reset" onClick={onReset}>Сбросить все</button>
      )}
    </div>
  );
}
