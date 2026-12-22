import { useAppStore } from '../store/useAppStore';
import { Icon } from './ui';

export const NAV = [
  { view: 'today', label: 'Hoy' },
  { view: 'notes', label: 'Notas' },
  { view: 'tasks', label: 'Tareas' },
  { view: 'calendar', label: 'Calendario' },
  { view: 'finance', label: 'Finanzas' },
  { view: 'trash', label: 'Papelera' },
  { view: 'settings', label: 'Ajustes' },
] as const;

export default function Sidebar() {
  const activeView = useAppStore((s) => s.activeView);
  const collapsed = useAppStore((s) => s.sidebarCollapsed);
  const { setView, toggleSidebar, lock } = useAppStore.getState();
  const index = NAV.findIndex((n) => n.view === activeView);
  const item = 'flex items-center gap-3 w-full h-11 px-3 text-sm font-medium whitespace-nowrap overflow-hidden shrink-0';

  return (
    <aside className="flex flex-col h-full shrink-0 bg-surface border-r border-sep p-2"
      style={{ width: collapsed ? 60 : 200, transition: 'width var(--dur) var(--ease)' }}>
      <div className="flex items-center justify-between h-11 mb-2">
        {!collapsed && <span className="font-bold text-lg px-3">LifeOS</span>}
        <button onClick={toggleSidebar} className="icon-btn ml-auto mr-0.5"
          aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}>
          <Icon name={collapsed ? 'right' : 'left'} size={18} />
        </button>
      </div>
      <button onClick={() => useAppStore.setState({ paletteOpen: true })} className={`${item} text-label2`} title="Buscar (Ctrl+K)">
        <span className="shrink-0"><Icon name="search" /></span>
        {!collapsed && <>Buscar<span className="ml-auto text-xs">Ctrl+K</span></>}
      </button>
      <nav className="relative flex flex-col flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
        {/* píldora de selección que se desliza entre opciones */}
        <span aria-hidden="true" className="absolute inset-x-0 top-0 h-11 bg-tint"
          style={{ borderRadius: 'var(--radius)', transform: `translateY(${index * 100}%)`, transition: 'transform var(--dur) var(--ease)' }} />
        {NAV.map(({ view, label }) => (
          <button key={view} onClick={() => setView(view)} title={label}
            aria-current={view === activeView ? 'page' : undefined}
            className={`relative ${item} ${view === activeView ? 'text-accent' : ''}`}>
            <span className="shrink-0"><Icon name={view} /></span>
            {!collapsed && label}
          </button>
        ))}
      </nav>
      <button onClick={lock} className={`${item} text-red`} title="Bloquear (Ctrl+L)">
        <span className="shrink-0"><Icon name="lock" /></span>
        {!collapsed && 'Bloquear'}
      </button>
    </aside>
  );
}
