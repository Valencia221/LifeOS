import { useEffect, useState, type FormEvent } from 'react';
import { useAppStore } from '../store/useAppStore';
import { ask, notify } from '../dialog';
import { dayLabel } from '../format';
import type { Priority, Recurrence, Task, TaskInput, TaskStatus } from '../types';
import { Icon, Segmented, Sheet } from './ui';

export const blankTask = (due_date: string | null = null): TaskInput => ({
  id: null, title: '', description: null, due_date, due_time: null,
  status: 'pending', priority: 'medium', note_id: null, recurrence: null,
});

const STATUS: Record<TaskStatus, string> = { pending: 'Pendiente', in_progress: 'En curso', done: 'Hecho', cancelled: 'Cancelada' };
const REPEAT = { daily: 'Cada día', weekly: 'Cada semana', monthly: 'Cada mes' };

export const run = (action: Promise<unknown>) => action.catch((e: any) => notify(e.message));

export function TaskCard({ task, onEdit, showDate }: { task: Task; onEdit: (t: Task) => void; showDate?: boolean }) {
  const { setStatus, removeTask, openNote } = useAppStore.getState();
  const closed = task.status === 'done' || task.status === 'cancelled';
  const remove = async () => {
    if (await ask(`¿Mover a la papelera "${task.title}"?`, 'Eliminar')) run(removeTask(task.id));
  };
  return (
    <div className="card row !items-start !justify-start !gap-3 mb-2">
      <button onClick={() => run(setStatus(task.id, closed ? 'pending' : 'done'))} aria-pressed={closed}
        aria-label={closed ? `Reabrir ${task.title}` : `Completar ${task.title}`}
        className="shrink-0 mt-0.5 w-5 h-5 rounded-full border-2 grid place-items-center transition-colors"
        style={{ borderColor: closed ? 'var(--accent)' : 'var(--label2)', background: closed ? 'var(--accent)' : 'transparent', color: 'var(--on-accent)' }}>
        {closed && <Icon name={task.status === 'done' ? 'check' : 'close'} size={12} />}
      </button>
      <div className="flex-1 min-w-0">
        <button onClick={() => onEdit(task)} title="Editar" className="block w-full text-left">
          <span className={`block text-sm break-words ${closed ? 'line-through text-label2' : ''}`}>{task.title}</span>
          {task.description && <span className="block text-xs text-label2 truncate">{task.description}</span>}
        </button>
        <div className="flex flex-wrap items-center gap-x-2 text-xs text-label2">
          {showDate && task.due_date && <span>{dayLabel(task.due_date)}</span>}
          {task.due_time && <span>{task.due_time}</span>}
          {task.status !== 'pending' && <span>{STATUS[task.status]}</span>}
          {task.priority === 'high' && <span className="text-red">Prioridad alta</span>}
          {task.recurrence && <span className="inline-flex items-center gap-1"><Icon name="repeat" size={12} />{REPEAT[task.recurrence]}</span>}
          {task.note_id && <button onClick={() => openNote(task.note_id!)} className="text-accent">Ver nota</button>}
        </div>
      </div>
      <button onClick={remove} className="icon-btn !w-7 !h-7 !text-red" aria-label={`Eliminar ${task.title}`}>
        <Icon name="trash" size={14} />
      </button>
    </div>
  );
}

/** Crear o editar: abierta cuando `value` no es null. */
export function TaskSheet({ value, onClose }: { value: TaskInput | null; onClose: () => void }) {
  const [draft, setDraft] = useState<TaskInput>(blankTask());
  const notes = useAppStore((s) => s.notes);
  const { saveTask, loadNotes } = useAppStore.getState();

  useEffect(() => {
    if (!value) return;
    setDraft(value);
    if (notes.length === 0) loadNotes();
  }, [value]);

  const change = (patch: Partial<TaskInput>) => setDraft((t) => ({ ...t, ...patch }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!draft.title.trim()) return;
    try {
      await saveTask({
        ...draft,
        title: draft.title.trim(),
        description: draft.description || null,
        // sin fecha no hay hora ni repetición
        due_time: draft.due_date ? draft.due_time || null : null,
        recurrence: draft.due_date ? draft.recurrence : null,
      });
      onClose();
    } catch (err: any) {
      notify(err.message);
    }
  };

  return (
    <Sheet open={!!value} onClose={onClose} title={value?.id ? 'Editar tarea' : 'Nueva tarea'}>
      <form onSubmit={submit} className="space-y-3">
        <input required autoFocus value={draft.title} onChange={(e) => change({ title: e.target.value })}
          placeholder="Título" aria-label="Título" className="field" />
        <textarea rows={2} value={draft.description ?? ''} onChange={(e) => change({ description: e.target.value })}
          placeholder="Descripción" aria-label="Descripción" className="field" />
        <div className="flex gap-2">
          <input type="date" value={draft.due_date ?? ''} onChange={(e) => change({ due_date: e.target.value || null })} aria-label="Fecha" className="field" />
          <input type="time" value={draft.due_time ?? ''} disabled={!draft.due_date}
            onChange={(e) => change({ due_time: e.target.value || null })} aria-label="Hora" className="field" />
        </div>
        <Segmented<Priority> label="Prioridad" value={draft.priority} onChange={(priority) => change({ priority })}
          options={[['low', 'Baja'], ['medium', 'Media'], ['high', 'Alta']]} />
        <select value={draft.status} onChange={(e) => change({ status: e.target.value as TaskStatus })} aria-label="Estado" className="field">
          {Object.entries(STATUS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={draft.recurrence ?? ''} disabled={!draft.due_date} aria-label="Repetición" className="field"
          onChange={(e) => change({ recurrence: (e.target.value || null) as Recurrence })}>
          <option value="">No se repite</option>
          {Object.entries(REPEAT).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
        <select value={draft.note_id ?? ''} onChange={(e) => change({ note_id: e.target.value || null })} aria-label="Nota vinculada" className="field">
          <option value="">Sin nota vinculada</option>
          {notes.map((n) => <option key={n.id} value={n.id}>{n.title || 'Sin título'}</option>)}
          {draft.note_id && !notes.some((n) => n.id === draft.note_id) && <option value={draft.note_id}>Nota en la papelera</option>}
        </select>
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn flex-1">Cancelar</button>
          <button type="submit" className="btn btn-primary flex-1">Guardar</button>
        </div>
      </form>
    </Sheet>
  );
}
