import { useState, type FormEvent } from 'react';
import { useAppStore } from '../store/useAppStore';
import { unlockDb } from '../services/authService';
import { Icon } from './ui';

export default function LockScreen() {
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const setUnlocked = useAppStore((s) => s.setUnlocked);

  const handleUnlock = async (e: FormEvent) => {
    e.preventDefault();
    if (!password || loading) return;
    setLoading(true);
    setError(null);
    try {
      await unlockDb(password);
      setUnlocked(true);
    } catch (err: any) {
      setError(err.message ?? 'Contraseña incorrecta');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="h-screen flex items-center justify-center p-4">
      <form onSubmit={handleUnlock} className="card anim-view w-full max-w-sm p-8 flex flex-col items-center gap-3">
        <span className="text-accent bg-tint rounded-full p-4"><Icon name="lock" size={32} /></span>
        <h1 className="title">LifeOS</h1>
        <p className="text-sm text-label2 mb-2">Ingresa tu contraseña para desbloquear</p>
        <input type="password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder="Contraseña" aria-label="Contraseña" className="field" />
        {error && <p role="alert" className="text-sm text-red">{error}</p>}
        <button type="submit" disabled={loading} className="btn btn-primary w-full">
          {loading ? 'Desbloqueando…' : 'Desbloquear'}
        </button>
      </form>
    </div>
  );
}
