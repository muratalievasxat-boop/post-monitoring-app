// Простое ограничение попыток в памяти процесса (достаточно для одного экземпляра).
export function rateLimit({ windowMs, max, key = req => req.ip }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const k = key(req);
    const now = Date.now();
    let v = hits.get(k);
    if (!v || v.reset <= now) { v = { count: 0, reset: now + windowMs }; hits.set(k, v); }
    v.count += 1;
    if (v.count > max) {
      res.setHeader('Retry-After', Math.ceil((v.reset - now) / 1000));
      return res.status(429).json({ error: 'Слишком много попыток, повторите позже' });
    }
    next();
  };
}
