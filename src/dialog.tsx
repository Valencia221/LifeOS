import { create } from 'zustand';
import { Sheet } from './components/ui';

// El plugin de diálogos de Tauri vuelve asíncrono window.confirm, así que usamos uno propio.
interface Request { message: string; ok: string; cancel: boolean; resolve: (v: boolean) => void; }
const useDialog = create<{ request: Request | null }>(() => ({ request: null }));

function open(message: string, ok: string, cancel: boolean) {
  useDialog.getState().request?.resolve(false);
  return new Promise<boolean>((resolve) => useDialog.setState({ request: { message, ok, cancel, resolve } }));
}
export const ask = (message: string, ok = 'Aceptar') => open(message, ok, true);
export const notify = (message: string) => open(message, 'Entendido', false);

export function Dialogs() {
  const request = useDialog((s) => s.request);
  const answer = (value: boolean) => {
    request?.resolve(value);
    useDialog.setState({ request: null });
  };
  return (
    <Sheet open={!!request} onClose={() => answer(false)} title="LifeOS">
      <p className="text-sm text-label2 mb-4 break-words">{request?.message}</p>
      <div className="flex gap-3">
        {request?.cancel && <button type="button" autoFocus onClick={() => answer(false)} className="btn flex-1">Cancelar</button>}
        <button type="button" onClick={() => answer(true)} className="btn btn-primary flex-1">{request?.ok}</button>
      </div>
    </Sheet>
  );
}
