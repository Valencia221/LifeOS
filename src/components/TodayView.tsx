import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { getMonthlySummary } from '../services/financeService';
import { bucketOf } from '../buckets';
import { localDay, money, shortDate } from '../format';
import type { MonthlySummary, TaskInput } from '../types';
import { TaskCard, TaskSheet } from './tasks';

export default function TodayView() {
  const tasks = useAppStore((s) => s.tasks);
  const notes = useAppStore((s) => s.notes);
  const { loadNotes, loadTasks, openNote, setView } = useAppStore.getState();
  const [summary, setSummary] = useState<MonthlySummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<TaskInput | null>(null);
  const today = localDay();

  useEffect(() => {
    loadNotes();
    loadTasks();
    getMonthlySummary(today.slice(0, 7)).then(setSummary).catch((e) => setError(e.message));
  }, []);

  const due = tasks.filter((t) => ['overdue', 'today'].includes(bucketOf(t, today) ?? ''));
  const recent = [...notes].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 5);
  const heading = 'text-xs font-semibold text-label2 px-4 mb-1.5';

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-3xl mx-auto space-y-6">
        <h2 className="title first-letter:uppercase">
          {new Date().toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long' })}
        </h2>
        {error && <p role="alert" className="text-sm text-red">{error}</p>}

        <button onClick={() => setView('finance')} className="card w-full p-4 grid grid-cols-3 gap-4 text-left">
          {[
            { label: 'Balance del mes', value: summary?.balance, color: (summary?.balance ?? 0) >= 0 ? 'text-green' : 'text-red' },
            { label: 'Ingresos', value: summary?.total_income, color: '' },
            { label: 'Gastos', value: summary?.total_expenses, color: '' },
          ].map(({ label, value, color }) => (
            <span key={label} className="min-w-0">
              <span className="block text-xs text-label2">{label}</span>
              <span className={`block text-lg font-bold truncate ${color}`}>{value === undefined ? '—' : money(value)}</span>
            </span>
          ))}
        </button>

        <section>
          <h3 className={heading}>Para hoy y atrasadas</h3>
          {due.length === 0 && <p className="card p-4 text-sm text-label2">No tienes tareas pendientes para hoy.</p>}
          {due.map((t) => <TaskCard key={t.id} task={t} onEdit={setEditing} showDate />)}
        </section>

        <section>
          <h3 className={heading}>Notas recientes</h3>
          <div className="card overflow-hidden">
            {recent.length === 0 && <p className="p-4 text-sm text-label2">Aún no hay notas.</p>}
            {recent.map((n) => (
              <button key={n.id} onClick={() => openNote(n.id)} className="row w-full text-left hover:bg-fill">
                <span className="text-sm truncate">{n.title || 'Sin título'}</span>
                <span className="text-xs text-label2 shrink-0">{shortDate(n.updated_at)}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
      <TaskSheet value={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
