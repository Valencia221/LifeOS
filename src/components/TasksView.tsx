import { useEffect, useState } from 'react';
import { useAppStore } from '../store/useAppStore';
import { bucketOf, type Bucket } from '../buckets';
import { localDay } from '../format';
import type { TaskInput } from '../types';
import { blankTask, TaskCard, TaskSheet } from './tasks';
import { Icon, Segmented } from './ui';

type Tab = Bucket | 'closed';

export default function TasksView() {
  const tasks = useAppStore((s) => s.tasks);
  const error = useAppStore((s) => s.tasksError);
  const intent = useAppStore((s) => s.intent);
  const [tab, setTab] = useState<Tab>('today');
  const [editing, setEditing] = useState<TaskInput | null>(null);
  const today = localDay();

  useEffect(() => {
    if (intent !== 'task') return;
    setEditing(blankTask(today));
    useAppStore.setState({ intent: null });
  }, [intent]);

  const of = (t: (typeof tasks)[number]): Tab => bucketOf(t, today) ?? 'closed';
  const count = (b: Tab) => tasks.filter((t) => of(t) === b).length;
  const list = tasks.filter((t) => of(t) === tab);
  const tabs = ([['overdue', 'Atrasadas'], ['today', 'Hoy'], ['upcoming', 'Próximas'], ['nodate', 'Sin fecha'], ['closed', 'Cerradas']] as const)
    .map(([v, l]) => [v, v === 'closed' || !count(v) ? l : `${l} ${count(v)}`] as const);

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="title">Tareas</h2>
          <button onClick={() => setEditing(blankTask(tab === 'nodate' ? null : today))} className="btn btn-primary">
            <Icon name="plus" size={16} />Tarea
          </button>
        </div>
        <div className="mb-4"><Segmented<Tab> label="Bandeja" value={tab} onChange={setTab} options={tabs} /></div>
        {error && <p role="alert" className="text-sm text-red mb-3">{error}</p>}
        <div key={tab} className="anim-view">
          {list.length === 0 && <p className="text-sm text-center mt-8 text-label2">Nada por aquí</p>}
          {list.map((t) => <TaskCard key={t.id} task={t} onEdit={setEditing} showDate />)}
        </div>
      </div>
      <TaskSheet value={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
