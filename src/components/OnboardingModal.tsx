import { useState, type FormEvent } from 'react';
import { useAppStore } from '../store/useAppStore';
import { setupDb } from '../services/authService';
import RestoreSheet from './RestoreSheet';

export default function OnboardingModal() {
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const setUnlocked = useAppStore((s) => s.setUnlocked);
  const setFirstRun = useAppStore((s) => s.setFirstRun);

  const handleSetup = async (e: FormEvent) => {
    e.preventDefault();
    if (loading) return;
    if (!name.trim()) { setError('Ingresa tu nombre'); return; }
    if (password.length < 8) { setError('La contraseña debe tener al menos 8 caracteres'); return; }
    if (password !== confirm) { setError('Las contraseñas no coinciden'); return; }
    setLoading(true);
    setError(null);
    try {
      await setupDb(name.trim(), password);
      setFirstRun(false);
      setUnlocked(true);
    } catch (err: any) {
      setError(err.message ?? 'Error al configurar la base de datos');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen flex items-center justify-center p-4">
      <form onSubmit={handleSetup} className="card anim-view w-full max-w-sm p-8">
        <h1 className="title mb-1">Bienvenido a LifeOS</h1>
        <p className="text-sm text-label2 mb-6">
          Tu contraseña encripta todos tus datos. No se puede recuperar si la pierdes.
        </p>
        {[
          { label: 'Tu nombre', value: name, set: setName, type: 'text', placeholder: 'Nombre' },
          { label: 'Contraseña', value: password, set: setPassword, type: 'password', placeholder: 'Mínimo 8 caracteres' },
          { label: 'Confirmar contraseña', value: confirm, set: setConfirm, type: 'password', placeholder: 'Repítela' },
        ].map(({ label, value, set, type, placeholder }) => (
          <label key={label} className="block text-sm text-label2 mb-3">
            {label}
            <input type={type} value={value} onChange={(e) => set(e.target.value)} placeholder={placeholder} className="field mt-1" />
          </label>
        ))}
        {error && <p role="alert" className="text-sm text-red mb-3">{error}</p>}
        <button type="submit" disabled={loading} className="btn btn-primary w-full mt-2">
          {loading ? 'Configurando…' : 'Crear LifeOS'}
        </button>
        <button type="button" onClick={() => setRestoring(true)} className="btn w-full mt-2">Restaurar desde copia…</button>
      </form>
      <RestoreSheet open={restoring} onClose={() => setRestoring(false)} />
    </div>
  );
}
