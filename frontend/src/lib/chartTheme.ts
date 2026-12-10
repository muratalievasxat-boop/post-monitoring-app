import { useState, useEffect } from 'react';

// Цвета для canvas (chart.js) берутся из CSS-токенов (styles/tokens.css):
// один источник для CSS и графиков, отдельной копии значений нет.

/** Значение CSS-переменной с <html> (уже с учетом темы). */
export function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/** Цвет токена с прозрачностью. Понимает #rgb, #rrggbb и rgb()/rgba(). */
export function withAlpha(color: string, alpha: number): string {
  const c = color.trim();
  const hex = c.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map(x => x + x).join('');
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }
  const rgb = c.match(/^rgba?\(([^)]+)\)$/i);
  if (rgb) {
    const [r, g, b] = rgb[1].split(/[\s,/]+/).filter(Boolean);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return c;
}

export function getChartTheme() {
  return {
    cardBg:   token('--surface'),
    elevated: token('--surface-2'),
    muted:    token('--muted'),
    body:     token('--text'),

    statusDone:     token('--st-done'),
    statusActive:   token('--st-work'),
    statusExcluded: token('--st-review'),
    statusOverdue:  token('--late-text'),

    grid: token('--border-row'),

    accent:     token('--primary'),
    analiz:     token('--primary'),
    monitoring: token('--st-review'),
  };
}

export type ChartTheme = ReturnType<typeof getChartTheme>;

export function useChartTheme(): ChartTheme {
  const [theme, setTheme] = useState<ChartTheme>(getChartTheme);

  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(getChartTheme()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  return theme;
}
