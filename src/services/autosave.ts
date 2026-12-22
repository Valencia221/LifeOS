// Un solo guardado pendiente; se fuerza al cambiar de nota, al bloquear y al cerrar.
let pending: (() => Promise<unknown>) | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

export function scheduleSave(save: () => Promise<unknown>, ms = 800) {
  clearTimeout(timer);
  pending = save;
  timer = setTimeout(() => void flushSave().catch(() => {}), ms);
}

export async function flushSave() {
  clearTimeout(timer);
  const save = pending;
  pending = null;
  try {
    await save?.();
  } catch (e) {
    pending ??= save; // se conserva para reintentar
    throw e;
  }
}

/** Descarta lo pendiente (la nota se va a borrar de todas formas). */
export function discardSave() {
  clearTimeout(timer);
  pending = null;
}
