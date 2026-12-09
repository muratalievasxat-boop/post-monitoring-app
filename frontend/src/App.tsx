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
import { Sidebar, type TabId } from './components/layout/Sidebar'
import { Topbar } from './components/layout/Topbar'
import { BottomNav } from './components/layout/BottomNav'

export interface RegistryDrillDown {
  cycle?: string
  status?: string
  sphere?: string
  search?: string
}

function loadAuth(): { token: string; user: AuthUser } | null {
  const token = localStorage.getItem('jwt')
  const raw = localStorage.getItem('user')
  if (!token || !raw) return null
  try { return { token, user: JSON.parse(raw) } } catch { return null }
}

const TD_ALLOWED_TABS: TabId[] = ['cases'];
const MONITOR_ALLOWED_TABS: TabId[] = ['dashboard', 'registry'];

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

  function handleLogout() {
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
  }

  function handleDrillDown(filter: RegistryDrillDown) {
    if (auth?.user.role === 'td') return;
    setDrillDown(filter)
    setTab('registry')
  }

  if (!auth) {
    return <LoginPage onLogin={handleLogin} />
  }

  if (auth.user.must_change_password) {
    return <ChangePasswordPage user={auth.user} onChanged={handleLogin} onLogout={handleLogout} />
  }

  const title =
    tab === 'dashboard' ? 'Дашборд'
    : tab === 'registry' ? 'Реестр'
    : tab === 'update' ? 'Обновление'
    : tab === 'cases' ? 'Кейсы ТД'
    : tab === 'cases-dashboard' ? 'Аналитика кейсов'
    : tab === 'cycles' ? 'Циклы кейсов'
    : tab === 'users' ? 'Пользователи'
    : tab === 'debureau' ? 'Дебюрократизация МИО'
    : 'Администрирование'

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
            <DashboardPage onDrillDown={handleDrillDown} role={(auth.user.role === 'monitor' ? 'viewer' : auth.user.role) as 'admin' | 'analyst' | 'viewer'} />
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
          {tab === 'debureau' && auth.user.role !== 'td' && <DebureauPage user={auth.user} />}
        </main>
      </section>
    </div>
  )
}
