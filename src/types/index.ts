export type TaskStatus = 'pending' | 'in_progress' | 'done' | 'cancelled';
export type Priority   = 'low' | 'medium' | 'high';
export type TxType     = 'income' | 'expense';
export type Recurrence = 'daily' | 'weekly' | 'monthly' | null;

export interface Note {
  id: string; title: string; content_md: string; content_json: string | null;
  tags: string[]; is_deleted: boolean; created_at: string; updated_at: string; pinned: boolean;
}
export interface NotePreview { id: string; title: string; snippet: string; updated_at: string; }
export interface NoteInput { id: string | null; title: string; content_md: string; content_json: string | null; tags: string[]; }
export interface Task {
  id: string; title: string; description: string | null; due_date: string | null; due_time: string | null;
  status: TaskStatus; priority: Priority; note_id: string | null; recurrence: Recurrence;
}
export type TaskInput = Omit<Task, 'id'> & { id: string | null };
export interface Transaction {
  id: string; amount: number; type: TxType; category: string;
  description: string | null; date: string; note_id: string | null; recurrence: Recurrence;
  receipt_count: number;
}
/** `receipts: null` deja las facturas guardadas como están. */
export type TransactionInput = Omit<Transaction, 'id' | 'receipt_count'> & { id: string | null; receipts: string[] | null };
export interface MonthlySummary { month: string; total_income: number; total_expenses: number; balance: number; by_category: { category: string; total: number; type: TxType }[]; }
export interface MonthTotal { month: string; income: number; expense: number; }
export interface TrashItem { kind: 'note' | 'task' | 'transaction'; id: string; title: string; deleted_at: string; }
export interface Links { tasks: [string, string][]; transactions: [string, string][]; }
