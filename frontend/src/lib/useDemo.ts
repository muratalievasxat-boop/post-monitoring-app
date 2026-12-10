import { useEffect, useState } from 'react';

let cached: boolean | null = null;

/** Демо-режим сервера (/api/health, переменная DEMO_MODE). В рабочей системе false. */
export function useDemo(): boolean {
  const [demo, setDemo] = useState<boolean>(cached ?? false);
  useEffect(() => {
    if (cached !== null) return;
    let alive = true;
    fetch('/api/health').then(r => (r.ok ? r.json() : null)).then(d => {
      cached = !!d?.demo;
      if (alive) setDemo(cached);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);
  return demo;
}
