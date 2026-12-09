// Заголовки безопасности HTTP. Действуют и на Render, и в локальной сети
// (nginx может добавлять свои, они совпадают по смыслу).
const isProd = process.env.NODE_ENV === 'production';

// Внешние шрифты разрешены, пока index.html подключает Google Fonts.
// После встраивания шрифтов (развертывание в локальной сети) список можно убрать.
const FONT_HOSTS = (process.env.CSP_FONT_HOSTS ?? 'https://fonts.googleapis.com https://fonts.gstatic.com')
  .split(/\s+/).filter(Boolean);
const styleHosts = FONT_HOSTS.filter(h => h.includes('googleapis')).join(' ');
const fontHosts = FONT_HOSTS.filter(h => h.includes('gstatic')).join(' ');

export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  // Встроенные стили (атрибут style) широко используются в интерфейсе.
  `style-src 'self' 'unsafe-inline'${styleHosts ? ' ' + styleHosts : ''}`,
  `font-src 'self' data:${fontHosts ? ' ' + fontHosts : ''}`,
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isProd ? ['upgrade-insecure-requests'] : []),
].join('; ');

export function securityHeaders(req, res, next) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', CSP);
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  // Ответы API содержат служебные данные: не кэшировать ни в браузере, ни в прокси.
  if (req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
  }
  next();
}
