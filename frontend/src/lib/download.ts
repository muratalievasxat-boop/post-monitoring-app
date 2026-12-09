// Скачивание файла с API с заголовком авторизации.
// Прямая ссылка или window.location не передают токен и получают 401.
export async function downloadWithAuth(url: string, fallbackName = 'download'): Promise<void> {
  const token = localStorage.getItem('jwt');
  const res = await fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  if (!res.ok) {
    let msg = `Ошибка ${res.status}`;
    try { msg = (await res.json()).error || msg; } catch { /* не JSON */ }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const name = fileNameFromDisposition(res.headers.get('Content-Disposition')) || fallbackName;
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

function fileNameFromDisposition(h: string | null): string | null {
  if (!h) return null;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(h);
  if (star) { try { return decodeURIComponent(star[1].trim()); } catch { /* ignore */ } }
  const plain = /filename="?([^";]+)"?/i.exec(h);
  if (plain) { try { return decodeURIComponent(plain[1].trim()); } catch { return plain[1].trim(); } }
  return null;
}
