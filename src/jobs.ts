import { useEffect } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isPermissionGranted, requestPermission, sendNotification } from '@tauri-apps/plugin-notification';
import { useAppStore } from './store/useAppStore';
import { usePrefs } from './prefs';
import { runRecurring } from './services/financeService';
import { runAutoBackup } from './services/dataService';
import { localDay } from './format';
import { notify } from './dialog';

const SEEN = 'lifeos-notified'; // solo ids y fechas, ningún contenido

async function notifyDueTasks() {
  if (!usePrefs.getState().notify) return;
  const now = new Date();
  const today = localDay(now);
  const time = now.toTimeString().slice(0, 5);
  const seen: string[] = JSON.parse(localStorage.getItem(SEEN) ?? '[]');
  const due = useAppStore.getState().tasks.filter((t) =>
    t.due_date === today && (t.status === 'pending' || t.status === 'in_progress') &&
    (t.due_time || '09:00') <= time && !seen.includes(`${t.id}|${t.due_date}|${t.due_time}`));
  if (!due.length) return;
  if (!(await isPermissionGranted()) && (await requestPermission()) !== 'granted') return;
  for (const t of due) sendNotification({ title: 'LifeOS', body: t.title });
  localStorage.setItem(SEEN, JSON.stringify([...seen, ...due.map((t) => `${t.id}|${t.due_date}|${t.due_time}`)].slice(-200)));
}

/** Recurrentes y respaldo automático. */
async function maintenance() {
  try {
    if ((await runRecurring()) > 0) await useAppStore.getState().loadMonth(useAppStore.getState().month);
    await runAutoBackup();
  } catch (e: any) {
    if (useAppStore.getState().isUnlocked) notify(`Tareas automáticas: ${e.message}`);
  }
}

/** Trabajos que solo corren con la app desbloqueada. */
export function useBackgroundJobs(unlocked: boolean) {
  useEffect(() => {
    if (!unlocked) return;
    useAppStore.getState().loadTasks().then(() => notifyDueTasks()).catch(() => {});
    useAppStore.getState().loadConfig().catch(() => {});
    maintenance();

    // Auto-bloqueo: se compara la hora, así también funciona después de suspender el equipo.
    let last = Date.now();
    const touch = () => { last = Date.now(); };
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    let locking = false;
    const lock = async () => {
      if (locking) return;
      locking = true;
      try { await useAppStore.getState().lock(); } finally { locking = false; }
    };
    const idle = setInterval(() => {
      const minutes = usePrefs.getState().autoLock;
      if (minutes && Date.now() - last >= minutes * 60_000) lock();
    }, 5_000);

    const reminders = setInterval(() => notifyDueTasks().catch(() => {}), 30_000);
    const upkeep = setInterval(maintenance, 10 * 60_000);

    const resize = isTauri()
      ? getCurrentWindow().onResized(async () => {
          if (usePrefs.getState().lockOnMinimize && (await getCurrentWindow().isMinimized())) lock();
        })
      : null;

    return () => {
      events.forEach((e) => window.removeEventListener(e, touch));
      clearInterval(idle);
      clearInterval(reminders);
      clearInterval(upkeep);
      resize?.then((off) => off());
    };
  }, [unlocked]);
}
