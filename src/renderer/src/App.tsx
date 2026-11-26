import { useEffect, useState } from 'react'
import { Boxes, FolderKanban, MapPin, Tag, Settings as SettingsIcon } from 'lucide-react'
import { appApi, inv, useQuery, type Settings } from './api'
import { FeedbackProvider, LogoMark } from './ui'
import { InventoryBrowser } from './views/Inventory'
import { ProjectsView } from './views/Projects'
import { TreeView } from './views/TreeView'
import { SettingsView } from './views/Settings'

type View = 'inventory' | 'projects' | 'locations' | 'categories' | 'settings'

const NAV: { id: View; label: string; icon: typeof Boxes }[] = [
  { id: 'inventory', label: 'Envanter', icon: Boxes },
  { id: 'projects', label: 'Projeler', icon: FolderKanban },
  { id: 'locations', label: 'Konumlar', icon: MapPin },
  { id: 'categories', label: 'Kategoriler', icon: Tag }
]

function applyTheme(theme: Settings['theme']) {
  const dark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
}

export function App() {
  const [view, setView] = useState<View>('inventory')
  const [theme, setTheme] = useState<Settings['theme']>('dark')
  const summary = useQuery(() => inv.summary(), [])

  useEffect(() => {
    appApi.getSettings().then((s) => { setTheme(s.theme); applyTheme(s.theme) })
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setTheme((t) => { applyTheme(t); return t })
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Ctrl+1..5 ile ekranlar arası geçiş
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.ctrlKey || document.querySelector('.overlay')) return
      const n = Number(e.key)
      const all: View[] = ['inventory', 'projects', 'locations', 'categories', 'settings']
      if (n >= 1 && n <= 5) { e.preventDefault(); setView(all[n - 1]) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const changeTheme = (t: Settings['theme']) => {
    setTheme(t)
    applyTheme(t)
    appApi.setTheme(t)
  }
  const low = summary.data?.low_stock || 0
  const current = [...NAV, { id: 'settings' as View, label: 'Ayarlar' }].find((n) => n.id === view)

  return (
    <FeedbackProvider>
      <div className="app">
        <header className="titlebar">
          <span className="logo"><LogoMark /></span>
          <span className="title">Elektronik Envanter</span>
          <span className="crumb">/ {current?.label}</span>
        </header>
        <div className="shell">
          <nav className="rail" aria-label="Ana menü">
            {NAV.map((n, i) => (
              <button key={n.id} className={`rail-btn${view === n.id ? ' on' : ''}`} onClick={() => setView(n.id)} aria-label={n.label} aria-current={view === n.id ? 'page' : undefined}>
                <n.icon size={20} strokeWidth={1.8} />
                {n.id === 'inventory' && low ? <span className="dot" title={`${low} kayıt az kaldı`}>{low}</span> : null}
                <span className="tip">{n.label} <span className="faint mono">Ctrl {i + 1}</span></span>
              </button>
            ))}
            <span className="spacer" />
            <button className={`rail-btn${view === 'settings' ? ' on' : ''}`} onClick={() => setView('settings')} aria-label="Ayarlar">
              <SettingsIcon size={20} strokeWidth={1.8} />
              <span className="tip">Ayarlar <span className="faint mono">Ctrl 5</span></span>
            </button>
          </nav>
          <main className="view">
            {/* Envanter ekranı gizlense de açık kalır; arama ve seçim kaybolmaz */}
            <div className="view" style={{ display: view === 'inventory' ? 'grid' : 'none' }}>
              <InventoryBrowser active={view === 'inventory'} />
            </div>
            {view === 'projects' ? <ProjectsView /> : null}
            {view === 'locations' ? <TreeView key="loc" mode="locations" /> : null}
            {view === 'categories' ? <TreeView key="cat" mode="categories" /> : null}
            {view === 'settings' ? <SettingsView theme={theme} onTheme={changeTheme} /> : null}
          </main>
        </div>
      </div>
    </FeedbackProvider>
  )
}
