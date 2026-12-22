import { call } from './invoke';

export const isFirstRun = () => call<boolean>('is_first_run');
export const setupDb = (name: string, password: string) => call('setup_db', { name, password });
export const unlockDb = (password: string) => call('unlock_db', { password });
export const lockDb = () => call('lock_db');
export const getUserName = () => call<string>('get_user_name');
export const changePassword = (current: string, next: string) => call('change_password', { current, new: next });
