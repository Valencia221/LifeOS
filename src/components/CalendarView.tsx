import { useState, useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import TaskPanel from './TaskPanel';
import { Icon } from './ui';

const MONTHS = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const dateKey = (year: number, month: number, day: number) =>
  `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

export default function CalendarView() {
  const today = new Date();
  const [shown, setShown] = useState({ year: today.getFullYear(), month: today.getMonth() });
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const tasks = useAppStore((s) => s.tasks);
  const tasksError = useAppStore((s) => s.tasksError);
  const loadTasks = useAppStore((s) => s.loadTasks);

  const { year, month } = shown;
  const days = new Date(year, month + 1, 0).getDate();
  const firstDay = new Date(year, month, 1).getDay();
  const todayKey = today.toLocaleDateString('sv'); // YYYY-MM-DD en hora local

  useEffect(() => { loadTasks(); }, []);

  const move = (delta: number) => {
    const d = new Date(year, month + delta, 1);
    setShown({ year: d.getFullYear(), month: d.getMonth() });
    setSelectedDay(null);
  };

  return (
    <div className="flex flex-1 overflow-hidden">
      <div className="flex-1 p-6 overflow-y-auto">
        <div className="flex items-center gap-2 mb-5">
          <h2 className="title mr-auto">{MONTHS[month]} {year}</h2>
          <button onClick={() => move(-1)} className="icon-btn" aria-label="Mes anterior"><Icon name="left" /></button>
          <button onClick={() => move(1)} className="icon-btn" aria-label="Mes siguiente"><Icon name="right" /></button>
        </div>
        {tasksError && <p role="alert" className="text-sm text-red mb-3">{tasksError}</p>}
        <div className="card p-3">
          <div className="grid grid-cols-7 gap-1 mb-1">
            {['Dom','Lun','Mar','Mié','Jue','Vie','Sáb'].map((d) => (
              <div key={d} className="text-center text-xs font-semibold py-1 text-label2">{d}</div>
            ))}
          </div>
          <div key={`${year}-${month}`} className="anim-slide grid grid-cols-7 gap-1">
            {Array.from({ length: firstDay }).map((_, i) => <div key={`empty-${i}`} />)}
            {Array.from({ length: days }).map((_, i) => {
              const day = i + 1;
              const key = dateKey(year, month, day);
              const dayTasks = tasks.filter((t) => t.due_date?.startsWith(key));
              const isToday = key === todayKey;
              const isSelected = selectedDay === day;
              return (
                <button key={day} onClick={() => setSelectedDay(isSelected ? null : day)} aria-pressed={isSelected}
                  className={`btn !flex-col !items-stretch !justify-start !gap-1 !p-1.5 min-h-[76px] min-w-0 text-left !text-label ${isSelected ? '!bg-tint ring-2 ring-inset ring-[var(--accent)]' : '!bg-transparent hover:!bg-fill'}`}>
                  <span className={`self-start text-sm w-6 h-6 grid place-items-center rounded-full ${isToday ? 'bg-accent text-[var(--on-accent)]' : ''}`}>{day}</span>
                  {dayTasks.slice(0, 2).map((t) => (
                    <span key={t.id} className="text-xs font-medium truncate px-1.5 rounded bg-tint text-accent">{t.title}</span>
                  ))}
                  {dayTasks.length > 2 && <span className="text-xs text-label2">+{dayTasks.length - 2}</span>}
                </button>
              );
            })}
          </div>
        </div>
      </div>
      {selectedDay && (
        <TaskPanel date={dateKey(year, month, selectedDay)} onClose={() => setSelectedDay(null)} />
      )}
    </div>
  );
}
