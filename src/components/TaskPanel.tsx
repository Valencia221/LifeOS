import { useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import type { TaskInput } from '../types';
import { dayLabel } from '../format';
import { blankTask, TaskCard, TaskSheet } from './tasks';
import { Icon } from './ui';

export default function TaskPanel({ date, onClose }: { date: string; onClose: () => void }) {
  const tasks = useAppStore((s) => s.tasks);
  const [editing, setEditing] = useState<TaskInput | null>(null);
  const dayTasks = tasks.filter((t) => t.due_date === date);

  return (
    <div className="anim-slide flex flex-col h-full shrink-0 border-l border-sep" style={{ width: 300 }}>
      <div className="flex items-center justify-between p-4 border-b border-sep">
        <h3 className="font-semibold">{dayLabel(date)}</h3>
        <button onClick={onClose} className="icon-btn" aria-label="Cerrar"><Icon name="close" size={18} /></button>
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {dayTasks.length === 0 && <p className="text-sm text-center mt-4 text-label2">Sin tareas para este día</p>}
        {dayTasks.map((t) => <TaskCard key={t.id} task={t} onEdit={setEditing} />)}
      </div>
      <div className="p-3 border-t border-sep">
        <button onClick={() => setEditing(blankTask(date))} className="btn btn-primary w-full"><Icon name="plus" size={16} />Nueva tarea</button>
      </div>
      <TaskSheet value={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
