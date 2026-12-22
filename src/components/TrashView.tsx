import { useEffect, useState } from 'react';
import { emptyTrash, listTrash, purgeItem, restoreItem } from '../services/dataService';
import { ask, notify } from '../dialog';
import { shortDate } from '../format';
import { useAppStore } from '../store/useAppStore';
import type { TrashItem } from '../types';

const KIND = { note: 'Nota', task: 'Tarea', transaction: 'Transacción' };

export default function TrashView() {
  const [items, setItems] = useState<TrashItem[] | null>(null);

  const load = () => listTrash().then(setItems).catch((e) => notify(e.message));
  useEffect(() => { load(); }, []);

  const act = async (action: () => Promise<unknown>) => {
    try {
      await action();
    } catch (e: any) {
      notify(e.message);
    }
    await load();
    useAppStore.getState().loadTasks();
  };

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-between mb-4">
          <h2 className="title">Papelera</h2>
          <button disabled={!items?.length} className="btn !text-red" onClick={async () => {
            if (await ask('¿Vaciar la papelera? No se puede deshacer.', 'Vaciar')) act(emptyTrash);
          }}>Vaciar</button>
        </div>
        {items?.length === 0 && <p className="text-sm text-center mt-8 text-label2">La papelera está vacía</p>}
        {!!items?.length && (
          <div className="card overflow-hidden">
            {items.map((i) => (
              <div key={`${i.kind}-${i.id}`} className="row">
                <span className="min-w-0">
                  <span className="block text-sm truncate">{i.title || 'Sin título'}</span>
                  <span className="block text-xs text-label2">{KIND[i.kind]} · {shortDate(i.deleted_at)}</span>
                </span>
                <span className="flex gap-2 shrink-0">
                  <button className="btn !py-1" onClick={() => act(() => restoreItem(i.kind, i.id))}>Restaurar</button>
                  <button className="btn !py-1 !text-red" onClick={async () => {
                    if (await ask('¿Eliminar definitivamente? No se puede deshacer.', 'Eliminar')) act(() => purgeItem(i.kind, i.id));
                  }}>Eliminar</button>
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
