import { usePrefs } from './prefs';

/** YYYY-MM-DD en hora local (no UTC). */
export const localDay = (d = new Date()) => d.toLocaleDateString('sv');
export const money = (v: number) =>
  new Intl.NumberFormat('es-CO', { style: 'currency', currency: usePrefs.getState().currency }).format(v);
/** Las marcas de SQLite vienen en UTC sin zona. */
export const shortDate = (utc: string) => new Date(utc.replace(' ', 'T') + 'Z').toLocaleDateString('es-CO');
export const dayLabel = (day: string) =>
  new Date(`${day}T00:00`).toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' });
