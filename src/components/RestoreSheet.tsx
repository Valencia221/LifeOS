import { useState, type FormEvent } from 'react';
import { restoreBackup } from '../services/dataService';
import { flushSave } from '../services/autosave';
import { useAppStore } from '../store/useAppStore';
import { notify } from '../dialog';
import { Sheet } from './ui';

export default function RestoreSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const close = () => { setPassword(''); setError(null); onClose(); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await flushSave();
      if (await restoreBackup(password)) {
        close();
        useAppStore.getState().setFirstRun(false);
        useAppStore.getState().forget();
        notify('Copia restaurada. Desbloquea con la contraseña de esa copia.');
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onClose={close} title="Restaurar desde copia">
      <form onSubmit={submit} className="space-y-3">
        <p className="text-sm text-label2">
          Escribe la contraseña de la copia y elige el archivo .db (su .salt.json debe estar al lado). Los datos actuales
          se reemplazan; antes se guarda una copia de seguridad en la carpeta de LifeOS.
        </p>
        <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder="Contraseña de la copia" aria-label="Contraseña de la copia" className="field" />
        {error && <p role="alert" className="text-sm text-red">{error}</p>}
        <div className="flex gap-3">
          <button type="button" onClick={close} disabled={busy} className="btn flex-1">Cancelar</button>
          <button type="submit" disabled={busy} className="btn btn-primary flex-1">{busy ? 'Restaurando…' : 'Elegir archivo'}</button>
        </div>
      </form>
    </Sheet>
  );
}
