import { useEffect, useState, type FormEvent } from 'react';
import { disable, enable, isEnabled } from '@tauri-apps/plugin-autostart';
import { usePrefs } from '../prefs';
import { changePassword, getUserName } from '../services/authService';
import { backupDb, exportAll, getConfig, pickBackupDir, runAutoBackup, setConfig } from '../services/dataService';
import { useAppStore } from '../store/useAppStore';
import RestoreSheet from './RestoreSheet';
import { ask, notify } from '../dialog';
import { Segmented, Sheet } from './ui';

const ACCENTS = [
  ['#007aff', 'Azul'], ['#5856d6', 'Índigo'], ['#af52de', 'Morado'], ['#ff2d55', 'Rosa'],
  ['#ff9500', 'Naranja'], ['#28a745', 'Verde'], ['#0e8fa8', 'Turquesa'],
] as const;

function Autostart() {
  const [on, setOn] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { isEnabled().then(setOn).catch((e) => setError(String(e))); }, []);

  const toggle = async (next: boolean) => {
    setError(null);
    try {
      await (next ? enable() : disable());
      setOn(await isEnabled());
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <label className="row">
      <span>
        Abrir al encender el computador
        <span className="block text-xs text-label2">LifeOS arranca bloqueada: pide tu contraseña.</span>
        {error && <span role="alert" className="block text-xs text-red">{error}</span>}
      </span>
      <input type="checkbox" role="switch" className="switch" checked={on ?? false} disabled={on === null}
        onChange={(e) => toggle(e.target.checked)} />
    </label>
  );
}

function Account() {
  const [name, setName] = useState('');
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ current: '', next: '', confirm: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { getUserName().then(setName).catch(() => {}); }, []);

  const close = () => { setOpen(false); setForm({ current: '', next: '', confirm: '' }); setError(null); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (form.next.length < 8) return setError('La nueva contraseña debe tener al menos 8 caracteres');
    if (form.next !== form.confirm) return setError('Las contraseñas no coinciden');
    setBusy(true);
    setError(null);
    try {
      await changePassword(form.current, form.next);
      close();
      notify('Contraseña cambiada. Los respaldos anteriores siguen usando la contraseña vieja.');
    } catch (err: any) {
      // La contraseña cambió pero la base quedó cerrada: hay que volver a entrar.
      if (err.message.includes('vuelve a desbloquear')) useAppStore.getState().forget();
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="row">Usuario<span className="selectable text-label2 truncate">{name}</span></div>
      <div className="row">Contraseña<button onClick={() => setOpen(true)} className="btn">Cambiar…</button></div>
      <Sheet open={open} onClose={close} title="Cambiar contraseña">
        <form onSubmit={submit} className="space-y-3">
          {([['current', 'Contraseña actual'], ['next', 'Nueva contraseña'], ['confirm', 'Repite la nueva']] as const).map(([key, label]) => (
            <input key={key} type="password" required value={form[key]} placeholder={label} aria-label={label} className="field"
              onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} />
          ))}
          {error && <p role="alert" className="text-sm text-red">{error}</p>}
          <div className="flex gap-3 pt-1">
            <button type="button" onClick={close} disabled={busy} className="btn flex-1">Cancelar</button>
            <button type="submit" disabled={busy} className="btn btn-primary flex-1">{busy ? 'Cifrando…' : 'Cambiar'}</button>
          </div>
        </form>
      </Sheet>
    </>
  );
}

function Backups() {
  const [config, setState] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const reload = () => getConfig().then(setState);

  useEffect(() => { reload().catch((e) => notify(e.message)); }, []);

  const act = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await reload();
    } catch (e: any) {
      notify(e.message);
    } finally {
      setBusy(false);
    }
  };
  // Tras cambiar un ajuste se intenta la copia, para saber ya si la carpeta sirve.
  const update = (action: () => Promise<unknown>) => act(async () => { await action(); await runAutoBackup(); });

  return (
    <>
      <div className="row">
        Copia manual
        <button disabled={busy} className="btn" onClick={() => act(async () => {
          const path = await backupDb();
          if (path) notify(`Copia cifrada guardada en ${path} (guarda también el archivo .salt.json).`);
        })}>Guardar copia…</button>
      </div>
      <label className="row">
        Copia automática
        <select value={config.backup_freq ?? 'off'} disabled={busy} className="field !w-40"
          onChange={(e) => update(() => setConfig('backup_freq', e.target.value))}>
          <option value="off">Desactivada</option>
          <option value="daily">Diaria</option>
          <option value="weekly">Semanal</option>
        </select>
      </label>
      <div className="row">
        <span className="min-w-0">
          Carpeta
          <span className="selectable block text-xs text-label2 truncate">{config.backup_dir ?? 'Sin elegir (necesaria para la copia automática)'}</span>
        </span>
        <button disabled={busy} className="btn shrink-0" onClick={() => update(pickBackupDir)}>Elegir…</button>
      </div>
      <label className="row">
        Copias que se conservan
        <input type="number" min="1" max="100" value={config.backup_keep ?? '7'} disabled={busy} className="field !w-20"
          onChange={(e) => e.target.value && act(() => setConfig('backup_keep', e.target.value))} />
      </label>
      {config.last_backup && <div className="row text-sm text-label2">Última copia automática: {config.last_backup}</div>}
      <div className="row">Restaurar<button disabled={busy} className="btn" onClick={() => setRestoring(true)}>Desde copia…</button></div>
      <div className="row">
        <span>Llevarme todo<span className="block text-xs text-label2">Notas .md, tareas JSON y movimientos CSV, sin cifrar.</span></span>
        <button disabled={busy} className="btn shrink-0" onClick={async () => {
          if (!(await ask('Los archivos exportados quedan en texto claro: cualquiera con acceso a la carpeta podrá leerlos. ¿Continuar?', 'Exportar'))) return;
          act(async () => { const path = await exportAll(); if (path) notify(`Exportado en ${path}`); });
        }}>Exportar…</button>
      </div>
      <RestoreSheet open={restoring} onClose={() => setRestoring(false)} />
    </>
  );
}

export default function Settings() {
  const p = usePrefs();
  const heading = 'text-xs font-semibold text-label2 px-4 mb-1.5';

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-xl mx-auto space-y-6">
        <h2 className="title">Ajustes</h2>

        <section>
          <h3 className={heading}>Cuenta y datos</h3>
          <div className="card"><Account /></div>
        </section>

        <section>
          <h3 className={heading}>Respaldos y datos</h3>
          <div className="card"><Backups /></div>
        </section>

        <section>
          <h3 className={heading}>Seguridad</h3>
          <div className="card">
            <label className="row">
              Bloquear tras inactividad
              <select value={p.autoLock} onChange={(e) => p.set({ autoLock: +e.target.value })} className="field !w-40">
                <option value={0}>Nunca</option>
                <option value={5}>5 minutos</option>
                <option value={15}>15 minutos</option>
                <option value={30}>30 minutos</option>
              </select>
            </label>
            <label className="row">
              Bloquear al minimizar
              <input type="checkbox" role="switch" className="switch" checked={p.lockOnMinimize} onChange={(e) => p.set({ lockOnMinimize: e.target.checked })} />
            </label>
          </div>
        </section>

        <section>
          <h3 className={heading}>Sistema</h3>
          <div className="card">
            <Autostart />
            <label className="row">
              <span>Avisos de tareas<span className="block text-xs text-label2">Solo con LifeOS abierta y desbloqueada. El título aparece en la notificación.</span></span>
              <input type="checkbox" role="switch" className="switch" checked={p.notify} onChange={(e) => p.set({ notify: e.target.checked })} />
            </label>
            <label className="row">
              Moneda
              <select value={p.currency} onChange={(e) => p.set({ currency: e.target.value })} className="field !w-40">
                {['COP', 'USD', 'EUR', 'MXN', 'ARS', 'CLP', 'PEN', 'BRL', 'GBP'].map((c) => <option key={c}>{c}</option>)}
              </select>
            </label>
          </div>
        </section>

        <section>
          <h3 className={heading}>Apariencia</h3>
          <div className="card">
            <div className="row">
              Tema
              <Segmented label="Tema" value={p.theme} onChange={(theme) => p.set({ theme })}
                options={[['auto', 'Automático'], ['light', 'Claro'], ['dark', 'Oscuro']]} />
            </div>
            <div className="row flex-wrap">
              Color
              <div className="flex gap-2 items-center">
                {ACCENTS.map(([color, name]) => (
                  <button key={color} onClick={() => p.set({ accent: color })} title={name} aria-label={name}
                    aria-pressed={p.accent === color} className="icon-btn !w-7 !h-7"
                    style={{ background: color, boxShadow: p.accent === color ? `0 0 0 2px var(--surface), 0 0 0 4px ${color}` : 'none' }} />
                ))}
                <input type="color" value={p.accent} onChange={(e) => p.set({ accent: e.target.value })}
                  title="Color personalizado" aria-label="Color personalizado" className="w-8 h-8 bg-transparent cursor-pointer" />
              </div>
            </div>
            <label className="row">
              Esquinas
              <input type="range" min="4" max="24" value={p.radius} onChange={(e) => p.set({ radius: +e.target.value })}
                className="w-48 accent-[var(--accent)]" />
            </label>
            <label className="row">
              Translucidez
              <input type="checkbox" role="switch" className="switch" checked={p.blur} onChange={(e) => p.set({ blur: e.target.checked })} />
            </label>
          </div>
        </section>

        <section>
          <h3 className={heading}>Animaciones</h3>
          <div className="card">
            <div className="row">
              Estilo
              <Segmented label="Estilo de animación" value={p.motion} onChange={(motion) => p.set({ motion })}
                options={[['spring', 'Resorte'], ['smooth', 'Suave'], ['off', 'Ninguna']]} />
            </div>
            <label className="row">
              Velocidad ({p.speed}×)
              <input type="range" min="0.5" max="2" step="0.25" value={p.speed} disabled={p.motion === 'off'}
                onChange={(e) => p.set({ speed: +e.target.value })} className="w-48 accent-[var(--accent)]" />
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}
