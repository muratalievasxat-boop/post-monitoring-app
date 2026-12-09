import { useEffect, useState } from 'react'

// Пометка демо-копии. Сервер сообщает о демо-режиме в /api/health
// (переменная DEMO_MODE), поэтому одна и та же сборка работает и как рабочая
// система, и как демо: в рабочей системе пометка не появляется.
export function DemoBanner() {
  const [demo, setDemo] = useState<{ readonly: boolean } | null>(null)

  useEffect(() => {
    let alive = true
    fetch('/api/health')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!alive || !d?.demo) return
        setDemo({ readonly: !!d.readonly })
        document.documentElement.classList.add('demo-mode')
        if (!document.title.startsWith('Демо')) document.title = `Демо · ${document.title}`
      })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  if (!demo) return null
  return (
    <div className="demo-banner" role="note" aria-label="Демо-версия, данные условные">
      Демо, данные условные{demo.readonly ? ' · только просмотр' : ''}
    </div>
  )
}
