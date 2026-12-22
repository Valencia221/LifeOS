import { useEffect, useState, type KeyboardEvent } from 'react';
import { useAppStore, type View } from '../store/useAppStore';
import { searchNotes } from '../services/notesService';
import { searchTransactions } from '../services/financeService';
import { usePrefs } from '../prefs';
import { money } from '../format';
import type { NotePreview, Transaction } from '../types';
import { Sheet } from './ui';

interface Command { label: string; hint: string; run: () => void; }

export default function CommandPalette() {
  const open = useAppStore((s) => s.paletteOpen);
  const tasks = useAppStore((s) => s.tasks);
  const [query, setQuery] = useState('');
  const [index, setIndex] = useState(0);
  const [found, setFound] = useState<{ notes: NotePreview[]; txs: Transaction[] }>({ notes: [], txs: [] });
  const close = () => useAppStore.setState({ paletteOpen: false });
  const q = query.trim().toLowerCase();

  useEffect(() => { if (open) { setQuery(''); setIndex(0); } }, [open]);

  useEffect(() => {
    setFound({ notes: [], txs: [] });
    if (!open || !q) return;
    let stale = false;
    const t = setTimeout(async () => {
      try {
        const [notes, txs] = await Promise.all([searchNotes(q), searchTransactions(q)]);
        if (!stale) setFound({ notes, txs });
      } catch { /* la búsqueda es opcional */ }
    }, 200);
    return () => { stale = true; clearTimeout(t); };
  }, [q, open]);

  const s = useAppStore.getState();
  const go = (view: View) => () => s.setView(view);
  const actions: Command[] = [
    { label: 'Nueva nota', hint: 'Ctrl+N', run: s.newNote },
    { label: 'Nueva tarea', hint: 'Ctrl+Shift+T', run: () => useAppStore.setState({ activeView: 'tasks', intent: 'task' }) },
    { label: 'Nuevo gasto', hint: 'Ctrl+Shift+G', run: () => useAppStore.setState({ activeView: 'finance', intent: 'expense' }) },
    { label: 'Ir a Hoy', hint: 'Ctrl+1', run: go('today') },
    { label: 'Ir a Notas', hint: 'Ctrl+2', run: go('notes') },
    { label: 'Ir a Tareas', hint: 'Ctrl+3', run: go('tasks') },
    { label: 'Ir a Calendario', hint: 'Ctrl+4', run: go('calendar') },
    { label: 'Ir a Finanzas', hint: 'Ctrl+5', run: go('finance') },
    { label: 'Ir a Papelera', hint: 'Ctrl+6', run: go('trash') },
    { label: 'Ir a Ajustes', hint: 'Ctrl+7', run: go('settings') },
    { label: 'Cambiar tema claro/oscuro', hint: '', run: () => {
      const dark = getComputedStyle(document.documentElement).colorScheme === 'dark' ||
        (usePrefs.getState().theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      usePrefs.getState().set({ theme: dark ? 'light' : 'dark' });
    } },
    { label: 'Bloquear', hint: 'Ctrl+L', run: s.lock },
  ];

  const results: Command[] = [
    ...actions.filter((a) => a.label.toLowerCase().includes(q)),
    ...(q ? [
      ...found.notes.slice(0, 8).map((n) => ({ label: n.title || 'Sin título', hint: 'Nota', run: () => s.openNote(n.id) })),
      ...tasks.filter((t) => `${t.title} ${t.description ?? ''}`.toLowerCase().includes(q)).slice(0, 8)
        .map((t) => ({ label: t.title, hint: 'Tarea', run: () => useAppStore.setState({ activeView: t.due_date ? 'calendar' : 'tasks' }) })),
      ...found.txs.slice(0, 8).map((x) => ({
        label: `${x.category} ${x.description ?? ''}`.trim(), hint: `${x.date} · ${money(x.amount)}`,
        run: () => useAppStore.setState({ activeView: 'finance', month: x.date.slice(0, 7) }),
      })),
    ] : []),
  ];
  const selected = Math.min(index, results.length - 1);

  const pick = (c?: Command) => { if (c) { close(); c.run(); } };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(Math.min(selected + 1, results.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(Math.max(selected - 1, 0)); }
    if (e.key === 'Enter') { e.preventDefault(); pick(results[selected]); }
  };

  return (
    <Sheet open={open} onClose={close} title="Buscar y ejecutar">
      <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setIndex(0); }} onKeyDown={onKey}
        placeholder="Nota, tarea, gasto o acción…" aria-label="Buscar o ejecutar" className="field" />
      <div className="mt-2 max-h-72 overflow-y-auto" role="listbox">
        {results.length === 0 && <p className="text-sm text-label2 p-2">Sin resultados</p>}
        {results.map((c, i) => (
          <button key={`${c.hint}-${c.label}-${i}`} role="option" aria-selected={i === selected}
            ref={i === selected ? (el) => el?.scrollIntoView({ block: 'nearest' }) : undefined}
            onClick={() => pick(c)} onMouseMove={() => setIndex(i)}
            className={`flex w-full justify-between gap-3 px-3 py-2 text-sm rounded-lg text-left ${i === selected ? 'bg-tint text-accent' : ''}`}>
            <span className="truncate">{c.label}</span>
            <span className="text-xs text-label2 shrink-0">{c.hint}</span>
          </button>
        ))}
      </div>
    </Sheet>
  );
}
