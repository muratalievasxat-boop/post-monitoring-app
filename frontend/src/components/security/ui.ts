// Общие стили и запросы для экранов безопасности входа.
import type React from 'react';
export const inputStyle: React.CSSProperties = {
  width: '100%', padding: '8px 12px', borderRadius: 8,
  border: '1px solid hsl(var(--border))', background: 'hsl(var(--background))',
  color: 'hsl(var(--foreground))', fontSize: 14, boxSizing: 'border-box',
};
export const labelStyle: React.CSSProperties = {
  fontSize: 12, fontWeight: 600, color: 'hsl(var(--muted-foreground))', display: 'block', marginBottom: 5,
};
export const primaryBtn = (busy = false): React.CSSProperties => ({
  padding: '10px 16px', borderRadius: 8, border: 'none', background: '#2563eb', color: '#fff',
  fontWeight: 700, fontSize: 14, cursor: busy ? 'not-allowed' : 'pointer', opacity: busy ? 0.7 : 1,
});
export const secondaryBtn: React.CSSProperties = {
  padding: '8px 14px', borderRadius: 8, border: '1px solid hsl(var(--border))', background: 'none',
  color: 'hsl(var(--foreground))', fontSize: 13, cursor: 'pointer',
};

export async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* пустой ответ */ }
  return { ok: res.ok, status: res.status, data };
}

