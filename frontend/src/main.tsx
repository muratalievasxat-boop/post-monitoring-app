import React from 'react'
import ReactDOM from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import './styles.css'
import { App } from './App'
import { queryClient } from './lib/queryClient'

// Если сервер отклонил токен (истек, отозван, учетная запись отключена),
// сессия завершается и показывается форма входа.
const nativeFetch = window.fetch.bind(window)
window.fetch = async (input, init) => {
  const res = await nativeFetch(input, init)
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  if (res.status === 401 && url.includes('/api/') && !url.includes('/api/auth/login') && localStorage.getItem('jwt')) {
    localStorage.removeItem('jwt')
    localStorage.removeItem('user')
    window.location.reload()
  }
  return res
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </React.StrictMode>,
)
