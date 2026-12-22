import { lazy, Suspense, useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { ask, Dialogs } from './dialog';
import { useAppStore } from './store/useAppStore';
import { isFirstRun } from './services/authService';
import { flushSave } from './services/autosave';
import { useBackgroundJobs } from './jobs';
import Sidebar, { NAV } from './components/Sidebar';
import LockScreen from './components/LockScreen';
import OnboardingModal from './components/OnboardingModal';
import ErrorBoundary from './components/ErrorBoundary';

// Lo pesado (TipTap y las vistas) se carga al usarlo: la pantalla de bloqueo abre antes.
const TodayView = lazy(() => import('./components/TodayView'));
const NotesList = lazy(() => import('./components/NotesList'));
const NoteEditor = lazy(() => import('./components/NoteEditor'));
const TasksView = lazy(() => import('./components/TasksView'));
const CalendarView = lazy(() => import('./components/CalendarView'));
const FinanceDashboard = lazy(() => import('./components/FinanceDashboard'));
const TrashView = lazy(() => import('./components/TrashView'));
const Settings = lazy(() => import('./components/Settings'));
const CommandPalette = lazy(() => import('./components/CommandPalette'));

function shortcuts(e: KeyboardEvent) {
  const s = useAppStore.getState();
  if (!s.isUnlocked || !e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  const view = NAV[Number(key) - 1]?.view;
  // Con un diálogo abierto solo se permite bloquear.
  if (key !== 'l' && document.querySelector('dialog[open]')) return;
  if (key === 'k') useAppStore.setState({ paletteOpen: true });
  else if (key === 'l') s.lock();
  else if (key === 'n' && !e.shiftKey) s.newNote();
  else if (key === 't' && e.shiftKey) useAppStore.setState({ activeView: 'tasks', intent: 'task' });
  else if (key === 'g' && e.shiftKey) useAppStore.setState({ activeView: 'finance', intent: 'expense' });
  else if (view) s.setView(view);
  else return;
  e.preventDefault();
}

export default function App() {
  const firstRun = useAppStore((s) => s.isFirstRun);
  const isUnlocked = useAppStore((s) => s.isUnlocked);
  const activeView = useAppStore((s) => s.activeView);
  const setFirstRun = useAppStore((s) => s.setFirstRun);

  useBackgroundJobs(isUnlocked);

  useEffect(() => {
    isFirstRun().then(setFirstRun).catch(() => setFirstRun(false));
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, []);

  // Al cerrar, no perder lo que aún no se ha guardado.
  useEffect(() => {
    if (!isTauri()) return;
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      try {
        await flushSave();
      } catch {
        if (!(await ask('No se pudo guardar la última nota. ¿Cerrar de todas formas?', 'Cerrar'))) event.preventDefault();
      }
    });
    return () => { unlisten.then((f) => f()); };
  }, []);

  return (
    <>
      {screen()}
      <Dialogs />
    </>
  );

  function screen() {
    if (firstRun === null) return null;
    if (firstRun) return <OnboardingModal />;
    if (!isUnlocked) return <LockScreen />;
    return (
      <div className="flex h-screen overflow-hidden">
        <Sidebar />
        <main key={activeView} className="anim-view flex flex-1 min-w-0 overflow-hidden">
          <ErrorBoundary>
            <Suspense fallback={null}>
              {activeView === 'today' && <TodayView />}
              {activeView === 'notes' && (
                <>
                  <NotesList />
                  <NoteEditor />
                </>
              )}
              {activeView === 'tasks' && <TasksView />}
              {activeView === 'calendar' && <CalendarView />}
              {activeView === 'finance' && <FinanceDashboard />}
              {activeView === 'trash' && <TrashView />}
              {activeView === 'settings' && <Settings />}
            </Suspense>
          </ErrorBoundary>
        </main>
        <Suspense fallback={null}><CommandPalette /></Suspense>
      </div>
    );
  }
}
