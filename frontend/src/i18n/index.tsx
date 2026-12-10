import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { ru, type Dict } from './ru';

export type Lang = 'ru' | 'kk';

// Казахских текстов пока нет: словарь kk пустой, строки берутся из русского.
const kk: Partial<Dict> = {};
export const KK_READY = Object.keys(kk).length > 0;

type Path<T> = T extends string ? '' : { [K in keyof T & string]: T[K] extends string ? K : T[K] extends readonly string[] ? K : `${K}.${Path<T[K]>}` }[keyof T & string];
export type TKey = Path<Dict>;

function lookup(dict: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), dict);
}

export function translate(lang: Lang, key: TKey, params?: Record<string, string | number>): string {
  const raw = (lang === 'kk' ? lookup(kk, key) : undefined) ?? lookup(ru, key);
  let s = typeof raw === 'string' ? raw : key;
  if (params) for (const [k, v] of Object.entries(params)) s = s.replace(`{${k}}`, String(v));
  return s;
}

interface I18nValue { lang: Lang; setLang: (l: Lang) => void; t: (key: TKey, params?: Record<string, string | number>) => string; dict: Dict }
const I18nContext = createContext<I18nValue>({ lang: 'ru', setLang: () => {}, t: (k, p) => translate('ru', k, p), dict: ru });

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (KK_READY && localStorage.getItem('lang') === 'kk' ? 'kk' : 'ru'));
  const value = useMemo<I18nValue>(() => ({
    lang,
    setLang: l => { localStorage.setItem('lang', l); document.documentElement.lang = l === 'kk' ? 'kk' : 'ru'; setLangState(l); },
    t: (k, p) => translate(lang, k, p),
    dict: ru,
  }), [lang]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() { return useContext(I18nContext); }

/** «9 декабря 2026» */
export function formatLongDate(d: Date, dict: Dict = ru): string {
  return `${d.getDate()} ${dict.months[d.getMonth()]} ${d.getFullYear()}`;
}

/** ДД.ММ.ГГГГ */
export function formatDate(d: Date | string | null | undefined): string {
  if (!d) return '';
  const x = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(x.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(x.getDate())}.${p(x.getMonth() + 1)}.${x.getFullYear()}`;
}
