import { call } from './invoke';
import type { TrashItem } from '../types';

export const listTrash = () => call<TrashItem[]>('list_trash');
export const restoreItem = (kind: string, id: string) => call('restore_item', { kind, id });
export const purgeItem = (kind: string, id: string) => call('purge_item', { kind, id });
export const emptyTrash = () => call('empty_trash');
export const getConfig = () => call<Record<string, string>>('get_config');
export const setConfig = (key: string, value: string) => call('set_config', { key, value });
export const pickBackupDir = () => call<string | null>('pick_backup_dir');
export const backupDb = () => call<string | null>('backup_db');
export const runAutoBackup = () => call<string | null>('run_auto_backup');
export const restoreBackup = (password: string) => call<boolean>('restore_backup', { password });
export const exportAll = () => call<string | null>('export_all');
