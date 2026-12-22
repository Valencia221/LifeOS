import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { onColor } from './color';

export interface Prefs {
  theme: 'auto' | 'light' | 'dark';
  accent: string;
  motion: 'spring' | 'smooth' | 'off';
  speed: number;
  radius: number;
  blur: boolean;
  autoLock: number; // minutos; 0 = nunca
  lockOnMinimize: boolean;
  notify: boolean;
  currency: string;
  noteSort: 'updated' | 'created' | 'title';
}

export const usePrefs = create<Prefs & { set: (p: Partial<Prefs>) => void }>()(
  persist(
    (set) => ({
      theme: 'auto',
      accent: '#007aff',
      motion: 'spring',
      speed: 1,
      radius: 14,
      blur: true,
      autoLock: 5,
      lockOnMinimize: false,
      notify: true,
      currency: 'COP',
      noteSort: 'updated',
      set: (p) => set(p),
    }),
    { name: 'lifeos-prefs' },
  ),
);

// Las preferencias se reflejan en <html>; index.css hace el resto.
function apply(p: Prefs) {
  const root = document.documentElement;
  root.dataset.theme = p.theme;
  root.dataset.motion = p.motion;
  root.dataset.blur = String(p.blur);
  root.style.setProperty('--accent', p.accent);
  root.style.setProperty('--on-accent', onColor(p.accent));
  root.style.setProperty('--speed', String(p.speed));
  root.style.setProperty('--radius', `${p.radius}px`);
}
apply(usePrefs.getState());
usePrefs.subscribe(apply);
