import { useEffect, useRef, useState } from 'react';
import { useEditor, EditorContent, type Editor as TipTap } from '@tiptap/react';
import Image from '@tiptap/extension-image';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from 'tiptap-markdown';
import { useAppStore } from '../store/useAppStore';
import { flushSave, scheduleSave } from '../services/autosave';
import { ask, notify } from '../dialog';
import { exportNote, getLinks } from '../services/notesService';
import { toDataUrl } from '../images';
import type { Links, Note } from '../types';
import { Icon } from './ui';

export default function NoteEditor() {
  const note = useAppStore((s) => s.notes.find((n) => n.id === s.activeNoteId));
  if (!note) {
    return <div className="flex-1 flex items-center justify-center text-label2">Selecciona o crea una nota</div>;
  }
  // key: cada nota tiene su propio editor; sin esto el texto de una se guardaba sobre otra.
  return <Editor key={note.id} note={note} />;
}

// Si el JSON guardado está dañado, se recupera el texto en Markdown.
function initialContent(note: Note) {
  try {
    if (note.content_json) return JSON.parse(note.content_json);
  } catch { /* se usa content_md */ }
  return note.content_md;
}

function Editor({ note }: { note: Note }) {
  const upsertNote = useAppStore((s) => s.upsertNote);
  const removeNote = useAppStore((s) => s.removeNote);
  const [title, setTitle] = useState(note.title);
  const [tags, setTags] = useState(note.tags);
  const [status, setStatus] = useState('Guardado');
  const [, setSelection] = useState(0);
  const [links, setLinks] = useState<Links>({ tasks: [], transactions: [] });
  const pinNote = useAppStore((s) => s.pinNote);
  const titleRef = useRef(note.title);
  const tagsRef = useRef(note.tags);

  const queueSave = (editor: TipTap) => {
    // La copia se toma ahora: al desmontar, el editor ya no existe.
    const input = {
      id: note.id,
      title: titleRef.current,
      content_md: editor.storage.markdown.getMarkdown() as string,
      content_json: JSON.stringify(editor.getJSON()),
      tags: tagsRef.current,
    };
    setStatus('Guardando…');
    scheduleSave(async () => {
      try {
        await upsertNote(input);
        setStatus('Guardado');
      } catch (e) {
        setStatus('Sin guardar: error al escribir');
        throw e;
      }
    });
  };

  const editorRef = useRef<TipTap | null>(null);
  const insertImages = (files: FileList | undefined) => {
    const images = [...(files ?? [])].filter((f) => f.type.startsWith('image/'));
    for (const file of images) {
      toDataUrl(file)
        .then((src) => { editorRef.current?.chain().focus().setImage({ src }).run(); })
        .catch((e) => notify(e.message));
    }
    return images.length > 0; // true: ya se manejó, ProseMirror no hace nada más
  };

  const editor = useEditor({
    extensions: [StarterKit, Markdown, TaskList, TaskItem.configure({ nested: true }), Image.configure({ allowBase64: true })],
    content: initialContent(note),
    editorProps: {
      attributes: { class: 'editor outline-none min-h-[300px] px-8 py-4', 'aria-label': 'Contenido de la nota' },
      handlePaste: (_view, event) => insertImages(event.clipboardData?.files),
      handleDrop: (_view, event) => {
        const handled = insertImages(event.dataTransfer?.files);
        if (handled) event.preventDefault();
        return handled;
      },
    },
    onUpdate: ({ editor }) => queueSave(editor),
    // Para que la barra refleje siempre el formato real.
    onTransaction: () => setSelection((n) => n + 1),
  });
  editorRef.current = editor;

  useEffect(() => { getLinks(note.id).then(setLinks).catch(() => {}); }, []);

  const handleExport = async () => {
    try {
      await flushSave();
      await exportNote(note.id);
    } catch (e: any) {
      notify(e.message);
    }
  };

  useEffect(() => () => { flushSave().catch(() => notify('No se pudo guardar la nota.')); }, []);

  const changeTags = (next: string[]) => {
    setTags(next);
    tagsRef.current = next;
    if (editor) queueSave(editor);
  };

  const handleDelete = async () => {
    if (!(await ask(`¿Mover a la papelera "${titleRef.current || 'Sin título'}"?`, 'Eliminar'))) return;
    try {
      await removeNote(note.id);
    } catch (e: any) {
      notify(e.message);
    }
  };

  const tools = [
    { label: 'B', name: 'Negrita', run: () => editor?.chain().focus().toggleBold().run(), active: editor?.isActive('bold') },
    { label: 'I', name: 'Cursiva', run: () => editor?.chain().focus().toggleItalic().run(), active: editor?.isActive('italic') },
    { label: 'H1', name: 'Título 1', run: () => editor?.chain().focus().toggleHeading({ level: 1 }).run(), active: editor?.isActive('heading', { level: 1 }) },
    { label: 'H2', name: 'Título 2', run: () => editor?.chain().focus().toggleHeading({ level: 2 }).run(), active: editor?.isActive('heading', { level: 2 }) },
    { label: '• —', name: 'Lista', run: () => editor?.chain().focus().toggleBulletList().run(), active: editor?.isActive('bulletList') },
    { label: '1.', name: 'Lista numerada', run: () => editor?.chain().focus().toggleOrderedList().run(), active: editor?.isActive('orderedList') },
    { label: '☑', name: 'Lista de verificación', run: () => editor?.chain().focus().toggleTaskList().run(), active: editor?.isActive('taskList') },
    { label: '<>', name: 'Código', run: () => editor?.chain().focus().toggleCodeBlock().run(), active: editor?.isActive('codeBlock') },
  ];

  return (
    <div className="anim-view flex-1 flex flex-col overflow-hidden bg-surface">
      <div className="flex-1 overflow-y-auto">
        <div className="bar sticky top-0 z-10 flex flex-wrap items-center gap-1 px-4 py-2 border-b border-sep">
          {tools.map(({ label, name, run, active }) => (
            <button key={name} onClick={run} title={name} aria-label={name} aria-pressed={!!active}
              className={`btn !px-2.5 !py-1 min-w-8 ${active ? 'btn-primary' : ''}`}>
              {label}
            </button>
          ))}
          <span className="ml-auto text-xs text-label2" role="status">{status}</span>
          <button onClick={() => pinNote(note.id, !note.pinned).catch((e) => notify(e.message))} aria-pressed={note.pinned}
            className={`icon-btn ${note.pinned ? 'bg-tint' : ''}`} title={note.pinned ? 'Desfijar' : 'Fijar arriba'} aria-label="Fijar nota">
            <Icon name="pin" size={18} />
          </button>
          <button onClick={handleExport} className="icon-btn" title="Exportar .md" aria-label="Exportar Markdown">
            <Icon name="download" size={18} />
          </button>
          <button onClick={handleDelete} className="icon-btn !text-red" title="Eliminar nota" aria-label="Eliminar nota">
            <Icon name="trash" size={18} />
          </button>
        </div>
        <input value={title} placeholder="Título de la nota" aria-label="Título de la nota"
          onChange={(e) => {
            setTitle(e.target.value);
            titleRef.current = e.target.value;
            if (editor) queueSave(editor);
          }}
          className="title w-full px-8 pt-6 pb-2 outline-none bg-transparent" />
        <div className="flex flex-wrap items-center gap-1.5 px-8">
          {tags.map((tag) => (
            <button key={tag} onClick={() => changeTags(tags.filter((t) => t !== tag))}
              className="btn !px-2 !py-0.5 !text-xs" aria-label={`Quitar etiqueta ${tag}`}>
              #{tag}<Icon name="close" size={12} />
            </button>
          ))}
          <input placeholder="+ etiqueta (Enter)" aria-label="Nueva etiqueta" maxLength={30}
            className="bg-transparent outline-none text-xs py-1"
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              const tag = e.currentTarget.value.trim().replace(/^#+/, '');
              e.currentTarget.value = '';
              if (tag && !tags.includes(tag)) changeTags([...tags, tag]);
            }} />
        </div>
        <EditorContent editor={editor} />
        {links.tasks.length + links.transactions.length > 0 && (
          <div className="mx-8 mb-8 pt-3 border-t border-sep text-sm">
            <h3 className="text-xs font-semibold text-label2 mb-1">Vinculado a esta nota</h3>
            {links.tasks.map(([id, text]) => (
              <button key={id} onClick={() => useAppStore.getState().setView('tasks')} className="block text-accent">Tarea · {text}</button>
            ))}
            {links.transactions.map(([id, text]) => (
              <button key={id} onClick={() => useAppStore.getState().setView('finance')} className="block text-accent">Gasto/ingreso · {text}</button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
