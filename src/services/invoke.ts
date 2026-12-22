import { invoke } from '@tauri-apps/api/core';

/** invoke, pero los errores de Rust llegan como Error normal. */
export async function call<T = void>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw new Error(e && typeof e === 'object' && 'message' in e ? String(e.message) : String(e));
  }
}
