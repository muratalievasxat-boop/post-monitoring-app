import { useState, useEffect, useCallback } from 'react'
import './styles.css'
import DashboardPage from './pages/DashboardPage'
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
import { Sidebar, type TabId } from './components/layout/Sidebar'
import { Topbar } from './components/layout/Topbar'
import { BottomNav } from './components/layout/BottomNav'

export interface RegistryDrillDown {
  cycle?: string
  status?: string
  sphere?: string
  search?: string
  /** Только просроченные: в работе и срок истек. */
  overdue?: boolean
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
  for (const el of document.querySelectorAll<HTMLElement>('.page-content, .main')) el.scrollTop = 0
  window.scrollTo({ top: 0 })
}

function loadAuth(): { token: string; user: AuthUser } | null {
  const token = localStorage.getItem('jwt')
  const raw = localStorage.getItem('user')
  if (!token || !raw) return null
  try { return { token, user: JSON.parse(raw) } } catch { return null }
}

const TD_ALLOWED_TABS: TabId[] = ['cases', 'security'];
const MONITOR_ALLOWED_TABS: TabId[] = ['dashboard', 'registry', 'security'];

export function App() {
  const [auth, setAuth] = useState<{ token: string; user: AuthUser } | null>(loadAuth)
  const [tab, setTab] = useState<TabId>(() => {
    const a = loadAuth();
    return a?.user.role === 'td' ? 'cases' : 'dashboard';
  })
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('theme') as 'light' | 'dark') || 'light'
  })
  const [drillDown, setDrillDown] = useState<RegistryDrillDown | null>(null)
  const [regionsIntent, setRegionsIntent] = useState<RegionsIntent | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('theme', theme)
  }, [theme])

  useEffect(() => {
    document.body.classList.toggle('sidebar-lock', sidebarOpen)
    return () => { document.body.classList.remove('sidebar-lock') }
  }, [sidebarOpen])

  const closeSidebar = useCallback(() => setSidebarOpen(false), [])

  function handleLogin(token: string, user: AuthUser) {
    localStorage.setItem('jwt', token)
    localStorage.setItem('user', JSON.stringify(user))
    setAuth({ token, user })
    if (user.role === 'td') setTab('cases')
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
    setTab('dashboard')
  }

  function handleTabChange(newTab: TabId) {
    if (auth?.user.role === 'td' && !TD_ALLOWED_TABS.includes(newTab)) return;
    if (auth?.user.role === 'monitor' && !MONITOR_ALLOWED_TABS.includes(newTab)) return;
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

  const title =
    tab === 'dashboard' ? 'Дашборд'
    : tab === 'registry' ? 'Реестр'
    : tab === 'update' ? 'История изменений'
    : tab === 'cases' ? 'Кейсы ТД'
    : tab === 'cases-dashboard' ? 'Аналитика кейсов'
    : tab === 'cycles' ? 'Циклы кейсов'
    : tab === 'users' ? 'Пользователи'
    : tab === 'debureau' ? 'Дебюрократизация МИО'
    : tab === 'security' ? 'Безопасность входа'
    : tab === 'audit' ? 'Журнал действий'
    : 'Импорт и экспорт'

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop${sidebarOpen ? ' sidebar-backdrop--visible' : ''}`}
        onClick={closeSidebar}
      />
      <Sidebar current={tab} onChange={handleTabChange} user={auth.user} onLogout={handleLogout} isOpen={sidebarOpen} />
      {auth.user.role !== 'td' && (
        <BottomNav
          current={tab}
          onChange={handleTabChange}
          user={auth.user}
          onOpenMore={() => setSidebarOpen(true)}
          isDrawerOpen={sidebarOpen}
        />
      )}
      <section className="main">
        <Topbar title={title} theme={theme} onToggleTheme={() => setTheme(t => t === 'light' ? 'dark' : 'light')} onMenuToggle={() => setSidebarOpen(o => !o)} user={auth.user} />
        <main className="page-content">
          {tab === 'dashboard' && auth.user.role !== 'td' && (
            <DashboardPage
              onDrillDown={handleDrillDown}
              onOpenRegions={auth.user.role === 'monitor' ? undefined : handleOpenRegions}
              role={(auth.user.role === 'monitor' ? 'viewer' : auth.user.role) as 'admin' | 'analyst' | 'viewer'}
            />
          )}
          {tab === 'registry' && auth.user.role !== 'td' && (
            <RegistryPage
              drillDown={drillDown}
              onDrillDownApplied={() => setDrillDown(null)}
              user={auth.user}
            />
          )}
          {tab === 'update' && auth.user.role !== 'td' && <UpdatePage />}
          {tab === 'export' && auth.user.role !== 'td' && <ExportPage />}
          {tab === 'cases' && <CasesPage user={auth.user} />}
          {tab === 'cases-dashboard' && auth.user.role !== 'td' && <CasesDashboardPage />}
          {tab === 'cycles' && (auth.user.role === 'admin' || auth.user.role === 'analyst') && <CyclesPage />}
          {tab === 'users' && auth.user.role !== 'td' && <UsersPage />}
          {tab === 'security' && <SecurityPage onUserChange={handleUserChange} />}
          {tab === 'audit' && auth.user.role === 'admin' && <AuditPage />}
          {tab === 'debureau' && auth.user.role !== 'td' && <DebureauPage user={auth.user} intent={regionsIntent} onIntentApplied={() => setRegionsIntent(null)} />}
        </main>
      </section>
    </div>
  )
}
