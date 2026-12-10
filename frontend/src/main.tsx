import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles.css'
import './styles/base.css'
import './styles/ui.css'
import { App, initialTheme } from './App'
import { I18nProvider } from './i18n'
import { queryClient } from './lib/queryClient'

// Тема ставится до первой отрисовки, чтобы экран входа не мигал светлым.
document.documentElement.setAttribute('data-theme', initialTheme())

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
  // Сервер требует сменить пароль или подключить второй фактор (например,
  // администратор включил обязательный 2FA для роли): показать нужный экран.
  if (res.status === 403 && isApi && token) {
    try {
      const body = await res.clone().json()
      if (body?.mfa_setup_required || body?.must_change_password) {
        const user = JSON.parse(localStorage.getItem('user') || '{}')
        if (body.mfa_setup_required && !user.mfa_setup_required) {
          localStorage.setItem('user', JSON.stringify({ ...user, mfa_setup_required: true }))
          window.location.reload()
        } else if (body.must_change_password && !user.must_change_password) {
          localStorage.setItem('user', JSON.stringify({ ...user, must_change_password: true }))
          window.location.reload()
        }
      }
    } catch { /* не JSON */ }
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
