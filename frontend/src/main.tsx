import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles.css'
import './styles/base.css'
import './styles/ui.css'
import { App } from './App'
import { I18nProvider } from './i18n'
import { queryClient } from './lib/queryClient'

// Все запросы к /api получают токен автоматически (часть страниц вызывает fetch
// без заголовка). Если сервер отклонил переданный токен (истек, отозван,
// учетная запись отключена), сессия завершается и показывается форма входа.
const nativeFetch = window.fetch.bind(window)
window.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const token = localStorage.getItem('jwt')
  const isApi = url.includes('/api/')
  if (isApi && token) {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
    if (!headers.has('Authorization')) headers.set('Authorization', `Bearer ${token}`)
    init = { ...init, headers }
  }
  const res = await nativeFetch(input, init)
  if (res.status === 401 && isApi && token && !url.includes('/api/auth/login')) {
    localStorage.removeItem('jwt')
    localStorage.removeItem('user')
    window.location.reload()
  }
  return res
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <App />
      </I18nProvider>
    </QueryClientProvider>
  </React.StrictMode>,
)
