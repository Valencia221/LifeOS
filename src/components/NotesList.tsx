import { useState, useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import { importNotes, searchNotes } from '../services/notesService';
import { usePrefs, type Prefs } from '../prefs';
import { notify } from '../dialog';
import { shortDate } from '../format';
import type { Note, NotePreview } from '../types';
import { Icon } from './ui';

const SORTS: Record<Prefs['noteSort'], (a: Note, b: Note) => number> = {
  updated: (a, b) => b.updated_at.localeCompare(a.updated_at),
  created: (a, b) => b.created_at.localeCompare(a.created_at),
  title: (a, b) => a.title.localeCompare(b.title, 'es'),
};

// El backend rodea cada coincidencia con \u0002 … \u0003.
function Snippet({ text }: { text: string }) {
  return (
    <p className="text-xs mt-0.5 text-label2 line-clamp-2">
      {text.split(/[\u0002\u0003]/).map((part, i) =>
        i % 2 ? <mark key={i} className="bg-tint text-accent rounded">{part}</mark> : part)}
    </p>
  );
}

export default function NotesList() {
  const { notes, activeNoteId, setActiveNoteId, loadNotes, newNote, notesLoading, notesError } = useAppStore();
  const sort = usePrefs((p) => p.noteSort);
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [results, setResults] = useState<NotePreview[] | null>(null);

  useEffect(() => { loadNotes(); }, []);

  useEffect(() => {
    if (!query.trim()) { setResults(null); return; }
    const t = setTimeout(async () => {
      try {
        setResults(await searchNotes(query));
      } catch (e: any) {
        setResults([]);
        notify(e.message);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  const handleImport = async () => {
    try {
      if (await importNotes()) await loadNotes();
    } catch (e: any) {
      notify(e.message);
      await loadNotes();
    }
  };

  const tags = [...new Set(notes.flatMap((n) => n.tags))].sort();
  const activeTag = tag && tags.includes(tag) ? tag : null;
  const snippets = new Map(results?.map((r) => [r.id, r.snippet]));
  // Fijadas primero; después, el orden elegido.
  const list = notes
    .filter((n) => (results === null || snippets.has(n.id)) && (!activeTag || n.tags.includes(activeTag)))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || SORTS[sort](a, b));

  return (
    <div className="flex flex-col h-full shrink-0 border-r border-sep" style={{ width: 260 }}>
      <div className="flex items-center gap-1 px-4 pt-4">
        <h2 className="title mr-auto">Notas</h2>
        <button onClick={handleImport} className="icon-btn" title="Importar .md" aria-label="Importar Markdown"><Icon name="upload" size={18} /></button>
        <button onClick={newNote} className="icon-btn" title="Nueva nota (Ctrl+N)" aria-label="Nueva nota"><Icon name="plus" /></button>
      </div>
      <div className="p-3 space-y-2">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Buscar notas…" aria-label="Buscar notas" className="field" />
        <select value={sort} onChange={(e) => usePrefs.getState().set({ noteSort: e.target.value as Prefs['noteSort'] })}
          aria-label="Orden" className="field !py-1 !text-xs">
          <option value="updated">Editadas recientemente</option>
          <option value="created">Creadas recientemente</option>
          <option value="title">Por título</option>
        </select>
        {tags.length > 0 && (
          <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
            {tags.map((t) => (
              <button key={t} onClick={() => setTag(activeTag === t ? null : t)} aria-pressed={activeTag === t}
                className={`btn !px-2 !py-0.5 !text-xs ${activeTag === t ? 'btn-primary' : ''}`}>#{t}</button>
            ))}
          </div>
        )}
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-3">
        {notesLoading && notes.length === 0 && <p className="text-xs text-center p-4 text-label2">Cargando…</p>}
        {notesError && <p role="alert" className="text-xs text-center p-4 text-red">{notesError}</p>}
        {!notesLoading && list.length === 0 && <p className="text-xs text-center p-4 text-label2">Sin notas</p>}
        {list.length > 0 && (
          <div className="card anim-view overflow-hidden">
            {list.map((n) => (
              <button key={n.id} onClick={() => setActiveNoteId(n.id)}
                className={`row !block w-full text-left transition-colors ${activeNoteId === n.id ? 'bg-tint' : 'hover:bg-fill'}`}>
                <p className="flex items-center gap-1 text-sm font-semibold">
                  {n.pinned && <span className="text-accent shrink-0"><Icon name="pin" size={12} /></span>}
                  <span className="truncate">{n.title || 'Sin título'}</span>
                </p>
                {snippets.get(n.id) && <Snippet text={snippets.get(n.id)!} />}
                <p className="text-xs mt-0.5 text-label2 truncate">
                  {[shortDate(n.updated_at), ...n.tags.map((t) => `#${t}`)].join('  ')}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
