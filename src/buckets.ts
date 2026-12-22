import type { Task } from './types';

export type Bucket = 'overdue' | 'today' | 'upcoming' | 'nodate';

/** En qué bandeja va una tarea abierta; `null` si ya está cerrada. */
export function bucketOf(t: Pick<Task, 'due_date' | 'status'>, today: string): Bucket | null {
  if (t.status === 'done' || t.status === 'cancelled') return null;
  if (!t.due_date) return 'nodate';
  return t.due_date < today ? 'overdue' : t.due_date === today ? 'today' : 'upcoming';
}
