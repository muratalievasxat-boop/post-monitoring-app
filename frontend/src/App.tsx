import { useState, useEffect, useCallback } from 'react'
import './styles.css'
import OverviewPage from './pages/OverviewPage'
import EffectsPage from './pages/EffectsPage'
import RegistryPage from './pages/RegistryPage'
import UpdatePage from './pages/UpdatePage'
import ExportPage from './pages/ExportPage'
import CasesPage from './pages/CasesPage'
import CasesDashboardPage from './pages/CasesDashboardPage'
import CyclesPage from './pages/CyclesPage'
import UsersPage from './pages/UsersPage'
import DebureauPage from './pages/DebureauPage'
import LoginPage, { type AuthUser } from './pages/LoginPage'
import ChangePasswordPage from './pages/ChangePasswordPage'
import MfaRequiredPage from './pages/MfaRequiredPage'
import SecurityPage from './pages/SecurityPage'
import AuditPage from './pages/AuditPage'
import FeedbackPage from './pages/FeedbackPage'
import { Sidebar } from './components/layout/Sidebar'
import { Topbar } from './components/layout/Topbar'
import { BottomNav } from './components/layout/BottomNav'
import { useI18n } from './i18n'
import { canOpen, defaultTab, hashFor, isDownloaderRole, routeById, tabFromHash, type TabId } from './lib/routes'
import { useDemo } from './lib/useDemo'
import { PageHeader } from './components/ui'

export function initialTheme(): 'light' | 'dark' {
  const saved = localStorage.getItem('theme')
  if (saved === 'light' || saved === 'dark') return saved
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

// Разделы, которые уже рисуют свой заголовок по макету.
const OWN_HEADER = new Set<TabId>(['feedback', 'registry', 'dashboard', 'effects', 'update', 'cycles', 'users', 'cases', 'cases-dashboard', 'export', 'debureau', 'security', 'audit'])

export interface RegistryDrillDown {
  cycle?: string
  status?: string
  sphere?: string
  search?: string
  /** Тип рекомендации: «Анализ» или «Мониторинг». */
  type?: string
  /** Только просроченные: в работе и срок истек. */
  overdue?: boolean
  /** Есть эффект по анализу: any или вид (budget, staff, labor, term). */
  effect?: string
  /** Ответственное ведомство, без соисполнителей (как в рейтинге ведомств). */
  org?: string
  /** Сразу открыть карточку рекомендации. */
  open?: { id: string | number; seq_no?: string | number | null }
}

/** Переход в раздел регионов: какой регион выбрать и как отсортировать рейтинг. */
export interface RegionsIntent {
  region?: string
  sort?: 'low' | 'overdue'
  /** Сразу открыть список рекомендаций раздела с фильтром. */
  overdue?: boolean
  status?: string
}

// Прокрутка страницы в начало. На компьютере прокручивается контейнер раздела
// (main.page-content), на телефоне окно; сбрасываем все три.
function scrollToTop() {
  for (const el of document.querySelectorAll<HTMLElement>('.st-content')) el.scrollTop = 0
  window.scrollTo({ top: 0 })
}

function loadAuth(): { token: string; user: AuthUser } | null {
  const token = localStorage.getItem('jwt')
  const raw = localStorage.getItem('user')
  if (!token || !raw) return null
  try { return { token, user: JSON.parse(raw) } } catch { return null }
}


export function App() {
  const [auth, setAuth] = useState<{ token: string; user: AuthUser } | null>(loadAuth)
  const { t } = useI18n()
  const demo = useDemo()
  // Раздел берется из адреса (#overview, #registry ...); недоступный роли раздел не открывается.
  const [tab, setTabState] = useState<TabId>(() => {
    const role = loadAuth()?.user.role
    const fromHash = tabFromHash(window.location.hash)
    return fromHash && canOpen(role, fromHash) ? fromHash : defaultTab(role)
  })
  const setTab = useCallback((next: TabId) => {
    setTabState(next)
    if (window.location.hash !== hashFor(next)) window.history.pushState(null, '', hashFor(next))
  }, [])
  // Тема: по умолчанию как в системе; ручной выбор в меню профиля запоминается.
  const [theme, setTheme] = useState<'light' | 'dark'>(initialTheme)
  const [drillDown, setDrillDown] = useState<RegistryDrillDown | null>(null)
  const [regionsIntent, setRegionsIntent] = useState<RegionsIntent | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  // Пока тема не выбрана вручную, она следует за настройкой системы.
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => { if (!localStorage.getItem('theme')) setTheme(mq.matches ? 'dark' : 'light') }
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const toggleTheme = useCallback(() => setTheme(th => {
    const next = th === 'light' ? 'dark' : 'light'
    localStorage.setItem('theme', next)
    return next
  }), [])

  useEffect(() => {
    document.body.classList.toggle('sidebar-lock', sidebarOpen)
    return () => { document.body.classList.remove('sidebar-lock') }
  }, [sidebarOpen])

  const closeSidebar = useCallback(() => setSidebarOpen(false), [])

  // Назад/вперед в браузере и ручной ввод адреса.
  useEffect(() => {
    const onHash = () => {
      const next = tabFromHash(window.location.hash)
      const role = auth?.user.role
      if (next && canOpen(role, next)) { setTabState(next); requestAnimationFrame(scrollToTop) }
    }
    window.addEventListener('popstate', onHash)
    window.addEventListener('hashchange', onHash)
    return () => { window.removeEventListener('popstate', onHash); window.removeEventListener('hashchange', onHash) }
  }, [auth?.user.role])

  // Роль и закрепленные регионы могли измениться у администратора: берем свежие с сервера.
  useEffect(() => {
    const token = auth?.token
    if (!token) return
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => (r.ok ? r.json() : null))
      .then((me: AuthUser | null) => {
        if (!me) return
        setAuth(prev => {
          if (!prev || prev.token !== token) return prev
          const user = { ...prev.user, role: me.role, td_name: me.td_name, scope_regions: me.scope_regions, scope_cycles: me.scope_cycles, scope_enabled: me.scope_enabled }
          localStorage.setItem('user', JSON.stringify(user))
          return { ...prev, user }
        })
      })
      .catch(() => {})
  }, [auth?.token])

  // Закрыть выдвижное меню клавишей Escape.
  useEffect(() => {
    if (!sidebarOpen) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setSidebarOpen(false) }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [sidebarOpen])

  function handleLogin(token: string, user: AuthUser) {
    localStorage.setItem('jwt', token)
    localStorage.setItem('user', JSON.stringify(user))
    setAuth({ token, user })
    const fromHash = tabFromHash(window.location.hash)
    setTab(fromHash && canOpen(user.role, fromHash) ? fromHash : defaultTab(user.role))
  }

  function handleUserChange(patch: Partial<AuthUser>) {
    setAuth(a => {
      if (!a) return a
      const user = { ...a.user, ...patch }
      localStorage.setItem('user', JSON.stringify(user))
      return { ...a, user }
    })
  }

  function handleLogout() {
    // Сервер аннулирует все токены пользователя; ошибка сети не мешает выйти локально.
    const token = localStorage.getItem('jwt')
    if (token) fetch('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {})
    localStorage.removeItem('jwt')
    localStorage.removeItem('user')
    setAuth(null)
    setTabState('dashboard')
    window.history.replaceState(null, '', window.location.pathname)
  }

  function handleTabChange(newTab: TabId) {
    if (!canOpen(auth?.user.role, newTab)) return;
    setTab(newTab);
    setSidebarOpen(false);
    // Переход через меню открывает раздел с начала, а не с места прокрутки прошлого раздела.
    requestAnimationFrame(scrollToTop);
  }

  function handleOpenRegions(intent: RegionsIntent) {
    if (auth?.user.role === 'td' || auth?.user.role === 'monitor') return;
    setRegionsIntent(intent)
    setTab('debureau')
    requestAnimationFrame(scrollToTop)
  }

  function handleDrillDown(filter: RegistryDrillDown) {
    if (auth?.user.role === 'td') return;
    setDrillDown(filter)
    setTab('registry')
    requestAnimationFrame(scrollToTop)
  }

  if (!auth) {
    return <LoginPage onLogin={handleLogin} />
  }

  if (auth.user.must_change_password) {
    return <ChangePasswordPage user={auth.user} onChanged={handleLogin} onLogout={handleLogout} />
  }

  if (auth.user.mfa_setup_required) {
    return <MfaRequiredPage user={auth.user} onEnabled={u => handleUserChange({ ...u, mfa_setup_required: false })} onLogout={handleLogout} />
  }

  const route = routeById(tab)
  const groupKey = route ? (`nav.groups.${route.group}` as const) : undefined
  const pageKey = route?.label ?? 'nav.overview'

  return (
    <div className="st-shell">
      <a className="st-skip" href="#st-content" onClick={e => { e.preventDefault(); document.getElementById('st-content')?.focus() }}>{t('app.skipToContent')}</a>
      <div className={`st-backdrop${sidebarOpen ? ' is-visible' : ''}`} onClick={closeSidebar} aria-hidden="true" />
      <Sidebar current={tab} onChange={handleTabChange} user={auth.user} isOpen={sidebarOpen} onClose={closeSidebar} demo={demo} />
      {auth.user.role !== 'td' && (
        <BottomNav
          current={tab}
          onChange={handleTabChange}
          user={auth.user}
          onOpenMore={() => setSidebarOpen(true)}
          isDrawerOpen={sidebarOpen}
        />
      )}
      <section className="st-main">
        <Topbar
          group={groupKey}
          page={pageKey}
          theme={theme}
          onToggleTheme={toggleTheme}
          onMenuToggle={() => setSidebarOpen(o => !o)}
          menuOpen={sidebarOpen}
          user={auth.user}
          onLogout={handleLogout}
          onOpenSecurity={() => handleTabChange('security')}
          demo={demo}
          pageId={route?.hash}
        />
        <main className="st-content" id="st-content" tabIndex={-1}>
          {/* Пока раздел не переведен на новый макет, заголовок страницы ставит каркас. */}
          {!OWN_HEADER.has(tab) && <div className="st-page st-page--legacy-head"><PageHeader title={t(pageKey)} /></div>}
          {tab === 'dashboard' && auth.user.role !== 'td' && (
            <OverviewPage
              onDrillDown={handleDrillDown}
              onOpenRegions={auth.user.role === 'monitor' ? undefined : handleOpenRegions}
              showRegions={auth.user.role !== 'monitor'}
              canExport={isDownloaderRole(auth.user.role)}
              onOpenEffects={() => handleTabChange('effects')}
            />
          )}
          {tab === 'effects' && auth.user.role !== 'td' && <EffectsPage user={auth.user} onDrillDown={handleDrillDown} />}
          {tab === 'registry' && auth.user.role !== 'td' && (
            <RegistryPage
              drillDown={drillDown}
              onDrillDownApplied={() => setDrillDown(null)}
              user={auth.user}
            />
          )}
          {tab === 'update' && auth.user.role !== 'td' && <UpdatePage />}
          {tab === 'export' && auth.user.role !== 'td' && <ExportPage user={auth.user} />}
          {tab === 'cases' && <CasesPage user={auth.user} />}
          {tab === 'cases-dashboard' && auth.user.role !== 'td' && <CasesDashboardPage user={auth.user} />}
          {tab === 'cycles' && canOpen(auth.user.role, 'cycles') && <CyclesPage />}
          {tab === 'users' && canOpen(auth.user.role, 'users') && <UsersPage />}
          {tab === 'security' && <SecurityPage onUserChange={handleUserChange} />}
          {tab === 'audit' && canOpen(auth.user.role, 'audit') && <AuditPage />}
          {tab === 'feedback' && canOpen(auth.user.role, 'feedback') && <FeedbackPage />}
          {tab === 'debureau' && auth.user.role !== 'td' && <DebureauPage user={auth.user} intent={regionsIntent} onIntentApplied={() => setRegionsIntent(null)} />}
        </main>
      </section>
    </div>
  )
}
