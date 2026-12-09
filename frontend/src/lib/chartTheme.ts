import { useState, useEffect } from 'react';

export function withAlpha(hslColor: string, alpha: number): string {
  // "hsl(213 94% 38%)" → "hsl(213 94% 38% / 0.13)"
  return hslColor.replace(/\)$/, ` / ${alpha})`);
}

// Значения совпадают с токенами design-system.css (canvas не читает CSS-переменные).
export function getChartTheme() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';

  return {
    // Backgrounds
    cardBg:   isDark ? 'hsl(222 47% 8%)'   : 'hsl(0 0% 100%)',
    elevated: isDark ? 'hsl(222 47% 11%)'  : 'hsl(220 20% 96%)',

    // Text
    muted: isDark ? 'hsl(215 15% 62%)' : 'hsl(222 13% 42%)',
    body:  isDark ? 'hsl(215 30% 84%)' : 'hsl(222 30% 18%)',

    // Status
    statusDone:     isDark ? 'hsl(150 58% 45%)' : 'hsl(152 62% 32%)',
    statusActive:   isDark ? 'hsl(35 90% 55%)'  : 'hsl(33 92% 42%)',
    statusExcluded: isDark ? 'hsl(217 16% 62%)' : 'hsl(217 14% 52%)',
    statusOverdue:  isDark ? 'hsl(0 75% 60%)'   : 'hsl(0 70% 47%)',

    // Grid
    grid: isDark ? 'rgba(148,163,184,0.08)' : 'rgba(100,116,139,0.10)',

    // Accent
    accent:     isDark ? 'hsl(212 92% 66%)' : 'hsl(212 80% 40%)',
    analiz:     isDark ? 'hsl(212 92% 66%)' : 'hsl(212 80% 45%)',
    monitoring: isDark ? 'hsl(228 70% 72%)' : 'hsl(228 62% 52%)',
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
