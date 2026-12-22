import { create } from 'zustand';
import * as authService from '../services/authService';
import * as notesService from '../services/notesService';
import * as tasksService from '../services/tasksService';
import * as financeService from '../services/financeService';
import * as dataService from '../services/dataService';
import { discardSave, flushSave } from '../services/autosave';
import { ask, notify } from '../dialog';
import { localDay } from '../format';
import type { MonthTotal, MonthlySummary, Note, NoteInput, TaskInput, Task, Transaction, TransactionInput } from '../types';

export type View = 'today' | 'notes' | 'tasks' | 'calendar' | 'finance' | 'trash' | 'settings';
export type Intent = 'task' | 'expense' | null;

export const DEFAULT_CATEGORIES = ['Alimentación','Transporte','Vivienda','Salud','Educación','Entretenimiento','Salario','Freelance','Inversiones','Otro'];

function parse<T>(text: string | undefined, fallback: T): T {
  try { return text ? JSON.parse(text) : fallback; } catch { return fallback; }
}

/** Todo lo que sale de la base cifrada: se borra al bloquear. */
const emptyData = () => ({
  notes: [] as Note[], activeNoteId: null as string | null, notesLoading: false, notesError: null as string | null,
  tasks: [] as Task[], tasksError: null as string | null,
  month: localDay().slice(0, 7), transactions: [] as Transaction[], summary: null as MonthlySummary | null,
  trend: [] as MonthTotal[], financeLoading: false, financeError: null as string | null,
  categories: DEFAULT_CATEGORIES, budgets: {} as Record<string, number>,
  intent: null as Intent, paletteOpen: false,
});

type Data = ReturnType<typeof emptyData>;

interface AppState extends Data {
  isFirstRun: boolean | null; // null: aún no se sabe
  isUnlocked: boolean;
  setFirstRun: (v: boolean) => void;
  setUnlocked: (v: boolean) => void;
  lock: () => Promise<void>;
  forget: () => void;

  activeView: View;
  sidebarCollapsed: boolean;
  setView: (v: View) => void;
  toggleSidebar: () => void;

  setActiveNoteId: (id: string | null) => void;
  openNote: (id: string) => void;
  loadNotes: () => Promise<void>;
  upsertNote: (note: NoteInput) => Promise<Note>;
  removeNote: (id: string) => Promise<void>;
  newNote: () => Promise<void>;
  pinNote: (id: string, pinned: boolean) => Promise<void>;

  loadTasks: () => Promise<void>;
  saveTask: (task: TaskInput) => Promise<void>;
  setStatus: (id: string, status: string) => Promise<void>;
  removeTask: (id: string) => Promise<void>;

  setMonth: (m: string) => void;
  loadMonth: (month: string) => Promise<void>;
  saveTx: (tx: TransactionInput) => Promise<void>;
  removeTx: (id: string) => Promise<void>;
  loadConfig: () => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  ...emptyData(),
  isFirstRun: null,
  isUnlocked: false,
  setFirstRun: (v) => set({ isFirstRun: v }),
  setUnlocked: (v) => set({ isUnlocked: v, activeView: 'today' }),
  // Bloqueado = sin datos descifrados en memoria de la interfaz.
  forget: () => set({ ...emptyData(), isUnlocked: false }),
  lock: async () => {
    try {
      await flushSave();
    } catch {
      if (!(await ask('No se pudo guardar la última nota. ¿Bloquear de todas formas?', 'Bloquear'))) return;
      discardSave();
    }
    await authService.lockDb();
    get().forget();
  },

  activeView: 'today',
  sidebarCollapsed: false,
  setView: (v) => set({ activeView: v }),
  toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),

  setActiveNoteId: (id) => set({ activeNoteId: id }),
  openNote: (id) => set({ activeView: 'notes', activeNoteId: id }),
  loadNotes: async () => {
    set({ notesLoading: true, notesError: null });
    try {
      set({ notes: await notesService.getNotes(), notesLoading: false });
    } catch (e: any) {
      set({ notesLoading: false, notesError: e.message });
    }
  },
  upsertNote: async (note) => {
    // Se refleja ya en memoria para no reabrir una versión vieja mientras se escribe en disco.
    const { id } = note;
    if (id) set((s) => ({ notes: s.notes.map((n) => (n.id === id ? { ...n, ...note, id } : n)) }));
    const saved = await notesService.saveNote(note);
    if (!get().isUnlocked) return saved;
    set((s) => ({
      notes: s.notes.some((n) => n.id === saved.id)
        ? s.notes.map((n) => (n.id === saved.id ? saved : n))
        : [saved, ...s.notes],
    }));
    return saved;
  },
  removeNote: async (id) => {
    // Si el último autoguardado falló, igual se puede borrar.
    try { await flushSave(); } catch { discardSave(); }
    await notesService.deleteNote(id);
    set((s) => ({
      notes: s.notes.filter((n) => n.id !== id),
      activeNoteId: s.activeNoteId === id ? null : s.activeNoteId,
    }));
  },
  newNote: async () => {
    try {
      const n = await get().upsertNote({ id: null, title: 'Nueva nota', content_md: '', content_json: null, tags: [] });
      get().openNote(n.id);
    } catch (e: any) {
      notify(e.message);
    }
  },
  pinNote: async (id, pinned) => {
    await notesService.setPinned(id, pinned);
    set((s) => ({ notes: s.notes.map((n) => (n.id === id ? { ...n, pinned } : n)) }));
  },

  loadTasks: async () => {
    try {
      set({ tasks: await tasksService.getTasks(), tasksError: null });
    } catch (e: any) {
      set({ tasksError: e.message });
    }
  },
  // Se recarga porque completar una recurrente crea la siguiente.
  saveTask: async (task) => { await tasksService.saveTask(task); await get().loadTasks(); },
  setStatus: async (id, status) => { await tasksService.updateTaskStatus(id, status); await get().loadTasks(); },
  removeTask: async (id) => { await tasksService.deleteTask(id); await get().loadTasks(); },

  setMonth: (m) => set({ month: m }),
  loadMonth: async (month) => {
    set({ financeLoading: true, financeError: null, month });
    try {
      const [transactions, summary, trend] = await Promise.all([
        financeService.getTransactions(month),
        financeService.getMonthlySummary(month),
        financeService.getTrend(month, 12),
      ]);
      if (get().isUnlocked && get().month === month) set({ transactions, summary, trend, financeLoading: false });
    } catch (e: any) {
      set({ financeLoading: false, financeError: e.message });
    }
  },
  saveTx: async (tx) => { await financeService.saveTransaction(tx); await get().loadMonth(get().month); },
  removeTx: async (id) => { await financeService.deleteTransaction(id); await get().loadMonth(get().month); },
  loadConfig: async () => {
    const config = await dataService.getConfig();
    set({
      categories: parse(config.categories, DEFAULT_CATEGORIES),
      budgets: parse(config.budgets, {}),
    });
  },
}));
