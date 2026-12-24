import { call } from './invoke';
import type { MonthTotal, MonthlySummary, Transaction, TransactionInput } from '../types';

export const saveTransaction = (tx: TransactionInput) => call<Transaction>('save_transaction', { tx });
export const deleteTransaction = (id: string) => call('delete_transaction', { id });
export const getReceipts = (id: string) => call<string[]>('get_receipts', { id });
export const getTransactions = (month: string) => call<Transaction[]>('get_transactions', { month });
export const getMonthlySummary = (month: string) => call<MonthlySummary>('get_monthly_summary', { month });
export const getTrend = (month: string, months: number) => call<MonthTotal[]>('get_trend', { month, months });
export const searchTransactions = (query: string) => call<Transaction[]>('search_transactions', { query });
export const runRecurring = () => call<number>('run_recurring');
export const exportTransactionsCsv = (month: string) => call<string | null>('export_transactions_csv', { month });
export const importTransactionsCsv = () => call<number | null>('import_transactions_csv');
