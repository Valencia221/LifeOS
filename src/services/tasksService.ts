import { call } from './invoke';
import type { Task, TaskInput } from '../types';

export const getTasks = () => call<Task[]>('get_tasks');
export const saveTask = (task: TaskInput) => call<Task>('save_task', { task });
export const updateTaskStatus = (id: string, status: string) => call('update_task_status', { id, status });
export const deleteTask = (id: string) => call('delete_task', { id });
