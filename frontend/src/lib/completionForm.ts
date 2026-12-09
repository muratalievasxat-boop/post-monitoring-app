// Форма закрытия рекомендации в реестре записана свободным текстом: сотни вариантов
// («Информация об исполнении в АДГС», «Проект приказа Министра ... „О внесении ...“»).
// Для графика сводим их в несколько понятных категорий по ключевым словам.
// Данные не меняются, группировка только для отображения.

export const COMPLETION_CATEGORIES = [
  'Информация в АДГС',
  'Информация в АПР',
  'Информация в Аппарат Правительства',
  'Предложения в госорганы',
  'Проект закона',
  'Проект приказа',
  'Проект постановления или указа',
  'Прочее',
] as const;

export type CompletionCategory = (typeof COMPLETION_CATEGORIES)[number];

// В JS \w и \b не работают с кириллицей, поэтому окончания и границы слов заданы явно.
const W = '[а-яё]*';
const word = (w: string) => new RegExp(`(^|[^а-яёa-z])${w}([^а-яёa-z]|$)`);

export function completionCategory(raw: string): CompletionCategory {
  const s = raw.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  if (new RegExp(`проект${W} закон`).test(s) || /^закон/.test(s) || (/закон/.test(s) && /изменен/.test(s))) return 'Проект закона';
  if (/^проект постановлени|^проект указа/.test(s)) return 'Проект постановления или указа';
  if (/приказ/.test(s)) return 'Проект приказа';
  if (/постановлени|указ[а-я]* президента/.test(s)) return 'Проект постановления или указа';
  if (/^предложени/.test(s)) return 'Предложения в госорганы';
  if (/информаци/.test(s)) {
    // Адресат: Администрация Президента важнее, затем Аппарат Правительства, затем АДГС.
    if (word('апр').test(s) || new RegExp(`администраци${W} президента`).test(s)) return 'Информация в АПР';
    if (new RegExp(`аппарат${W} правительства`).test(s)) return 'Информация в Аппарат Правительства';
    if (word('адгс').test(s) || /по делам государственной службы/.test(s)) return 'Информация в АДГС';
  }
  return 'Прочее';
}

export interface CompletionFormRow { completion_form: string; total: number; done: number }
export interface CompletionGroup {
  category: CompletionCategory;
  total: number;
  done: number;
  /** Исходные формулировки, от частых к редким. */
  variants: { text: string; total: number }[];
}

export function groupCompletionForms(rows: CompletionFormRow[]): CompletionGroup[] {
  const by = new Map<CompletionCategory, CompletionGroup>();
  for (const r of rows) {
    const category = completionCategory(r.completion_form);
    const g = by.get(category) ?? { category, total: 0, done: 0, variants: [] };
    g.total += r.total;
    g.done += r.done;
    g.variants.push({ text: r.completion_form.replace(/\s+/g, ' ').trim(), total: r.total });
    by.set(category, g);
  }
  const groups = [...by.values()];
  for (const g of groups) g.variants.sort((a, b) => b.total - a.total);
  // «Прочее» всегда последним.
  return groups.sort((a, b) => (a.category === 'Прочее' ? 1 : b.category === 'Прочее' ? -1 : b.total - a.total));
}
