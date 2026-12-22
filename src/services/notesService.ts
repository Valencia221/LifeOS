import { call } from './invoke';
import type { Links, Note, NoteInput, NotePreview } from '../types';

export const getNotes = () => call<Note[]>('get_notes');
export const saveNote = (note: NoteInput) => call<Note>('save_note', { note });
export const deleteNote = (id: string) => call('delete_note', { id });
export const searchNotes = (query: string) => call<NotePreview[]>('search_notes', { query });
export const setPinned = (id: string, pinned: boolean) => call('set_pinned', { id, pinned });
export const getLinks = (noteId: string) => call<Links>('get_links', { noteId });
export const importNotes = () => call<number>('import_notes');
export const exportNote = (id: string) => call<string | null>('export_note', { id });
