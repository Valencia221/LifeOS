import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useAppStore } from '../store/useAppStore';
import { exportTransactionsCsv, getReceipts, importTransactionsCsv } from '../services/financeService';
import { setConfig } from '../services/dataService';
import { ask, notify } from '../dialog';
import { localDay, money } from '../format';
import { toDataUrl } from '../images';
import { usePrefs } from '../prefs';
import type { Recurrence, Transaction, TransactionInput, TxType } from '../types';
import { Icon, Segmented, Sheet } from './ui';

const blank = (month: string, category: string): TransactionInput => {
  const today = localDay();
  return {
    id: null, note_id: null, recurrence: null, amount: 0, type: 'expense', category, description: '', receipts: [],
    // Si miras otro mes, la fecha empieza en ese mes.
    date: today.startsWith(month) ? today : `${month}-01`,
  };
};

export default function FinanceDashboard() {
  const { month, transactions, summary, trend, financeLoading, financeError, categories, budgets, notes, intent } = useAppStore();
  const { loadMonth, setMonth, saveTx, removeTx, loadConfig, loadNotes, openNote } = useAppStore.getState();
  usePrefs((p) => p.currency); // vuelve a pintar al cambiar de moneda
  const [form, setForm] = useState<TransactionInput | null>(null);
  // `src` se conserva al cerrar para que la imagen no desaparezca durante la animación.
  const [viewer, setViewer] = useState({ open: false, src: '' });
  const closeViewer = () => setViewer((v) => ({ ...v, open: false }));
  const openedId = useRef<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [managing, setManaging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | TxType>('all');

  useEffect(() => { loadMonth(month); }, [month]);
  useEffect(() => { loadConfig().catch((e) => notify(e.message)); loadNotes(); }, []);
  useEffect(() => {
    if (intent !== 'expense') return;
    openForm();
    useAppStore.setState({ intent: null });
  }, [intent]);

  const openForm = (tx?: Transaction) => {
    // Hasta que carguen, `receipts: null` evita que guardar borre las facturas existentes.
    setForm(tx ? { ...tx, receipts: null } : blank(month, categories[0] ?? 'Otro'));
    setFormError(null);
    openedId.current = tx?.id ?? null;
    if (tx) {
      getReceipts(tx.id)
        .then((receipts) => { if (openedId.current === tx.id) change({ receipts }); })
        .catch((e) => setFormError(e.message));
    }
  };

  const addReceipts = async (files: File[]) => {
    const target = openedId.current;
    try {
      // Más resolución que en las notas: la letra pequeña debe leerse.
      const images = await Promise.all(files.map((f) => toDataUrl(f, 2200)));
      if (openedId.current !== target) return;
      setForm((f) => f && { ...f, receipts: [...(f.receipts ?? []), ...images] });
    } catch (e: any) {
      setFormError(e.name === 'InvalidStateError' ? 'Ese archivo no es una imagen compatible' : e.message);
    }
  };
  const change = (patch: Partial<TransactionInput>) => setForm((f) => f && { ...f, ...patch });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    if (!Number.isFinite(form.amount) || form.amount <= 0) { setFormError('Escribe un monto mayor que cero'); return; }
    try {
      await saveTx(form);
      setForm(null);
    } catch (err: any) {
      setFormError(err.message);
    }
  };

  const withBusy = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try { await action(); } catch (e: any) { notify(e.message); } finally { setBusy(false); }
  };

  const handleImport = () => withBusy(async () => {
    const count = await importTransactionsCsv();
    if (count === null) return;
    await loadMonth(month);
    notify(`Se importaron ${count} movimientos.`);
  });

  const handleRemove = async (tx: Transaction) => {
    if (!(await ask(`¿Mover a la papelera ${tx.category} por ${money(tx.amount)}?`, 'Eliminar'))) return;
    removeTx(tx.id).catch((e: any) => notify(e.message));
  };

  const needle = query.trim().toLowerCase();
  const rows = transactions.filter((t) =>
    (kind === 'all' || t.type === kind) && `${t.category} ${t.description ?? ''}`.toLowerCase().includes(needle));
  const spent = new Map(summary?.by_category.filter((c) => c.type === 'expense').map((c) => [c.category, c.total]));
  const expenseRows = [...new Set([...spent.keys(), ...Object.keys(budgets)])];
  const trendMax = Math.max(1, ...trend.flatMap((m) => [m.income, m.expense]));
  const max = Math.max(summary?.total_income ?? 0, summary?.total_expenses ?? 0, 1);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="bar sticky top-0 z-10 flex flex-wrap items-center gap-2 px-6 py-4">
        <h2 className="title mr-1">Finanzas</h2>
        <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="Mes" className="field !w-auto" />
        <button onClick={() => setManaging(true)} className="btn ml-auto">Presupuestos</button>
        <button onClick={handleImport} disabled={busy} className="icon-btn" title="Importar CSV" aria-label="Importar CSV"><Icon name="upload" /></button>
        <button onClick={() => withBusy(() => exportTransactionsCsv(month))} disabled={busy} className="icon-btn" title="Exportar CSV del mes" aria-label="Exportar CSV"><Icon name="download" /></button>
        <button onClick={() => openForm()} className="btn btn-primary"><Icon name="plus" size={16} />Transacción</button>
      </div>

      <div className="px-6 pb-6 space-y-4">
        {financeLoading && !summary && <p className="text-label2">Cargando…</p>}
        {financeError && <p role="alert" className="text-red">{financeError}</p>}

        {summary && (
          <>
            <div className="grid grid-cols-3 gap-4">
              {[
                { label: 'Ingresos', value: summary.total_income, color: 'text-green' },
                { label: 'Gastos', value: summary.total_expenses, color: 'text-red' },
                { label: 'Balance', value: summary.balance, color: summary.balance >= 0 ? 'text-green' : 'text-red' },
              ].map(({ label, value, color }) => (
                <div key={label} className="card anim-view p-4 min-w-0">
                  <p className="text-sm mb-1 text-label2">{label}</p>
                  <p className={`selectable text-xl font-bold truncate ${color}`} title={money(value)}>{money(value)}</p>
                </div>
              ))}
            </div>

            <div className="card p-4 space-y-3">
              <h3 className="text-sm font-semibold text-label2">Ingresos vs Gastos</h3>
              {[
                { label: 'Ingresos', value: summary.total_income, color: 'var(--green)' },
                { label: 'Gastos', value: summary.total_expenses, color: 'var(--red)' },
              ].map(({ label, value, color }) => (
                <div key={label} className="flex items-center gap-3 text-sm">
                  <span className="w-16 shrink-0">{label}</span>
                  <div className="flex-1 h-3 rounded-full bg-fill">
                    <div key={`${month}-${value}`} className="anim-grow h-full rounded-full" style={{ width: `${(value / max) * 100}%`, background: color }} />
                  </div>
                </div>
              ))}
            </div>

            <div className="card p-4">
              <h3 className="text-sm font-semibold text-label2 mb-3">Últimos 12 meses</h3>
              <div className="flex items-end gap-2 h-32">
                {trend.map((m) => (
                  <button key={m.month} onClick={() => setMonth(m.month)} className="flex-1 h-full flex flex-col justify-end items-center gap-1 min-w-0"
                    title={`${m.month}\nIngresos ${money(m.income)}\nGastos ${money(m.expense)}`}
                    aria-label={`${m.month}: ingresos ${money(m.income)}, gastos ${money(m.expense)}`}>
                    <span className="flex items-end gap-0.5 w-full flex-1">
                      <span className="flex-1 rounded-t" style={{ height: `${(m.income / trendMax) * 100}%`, background: 'var(--green)' }} />
                      <span className="flex-1 rounded-t" style={{ height: `${(m.expense / trendMax) * 100}%`, background: 'var(--red)' }} />
                    </span>
                    <span className={`text-[10px] ${m.month === month ? 'text-accent font-bold' : 'text-label2'}`}>
                      {new Date(`${m.month}-01T00:00`).toLocaleDateString('es-CO', { month: 'short' })}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {expenseRows.length > 0 && (
              <div className="card p-4 space-y-2">
                <h3 className="text-sm font-semibold text-label2">Gastos por categoría</h3>
                {expenseRows.map((category) => {
                  const total = spent.get(category) ?? 0;
                  const budget = budgets[category];
                  const ratio = budget ? total / budget : total / (summary.total_expenses || 1);
                  const color = !budget ? 'var(--accent)' : ratio >= 1 ? 'var(--red)' : ratio >= 0.8 ? 'var(--orange)' : 'var(--green)';
                  return (
                    <div key={category} className="text-sm">
                      <div className="flex justify-between gap-2">
                        <span className="truncate">{category}</span>
                        <span className="text-label2 tabular-nums">{money(total)}{budget ? ` de ${money(budget)}` : ''}</span>
                      </div>
                      <div className="h-1.5 rounded-full bg-fill mt-1">
                        <div className="anim-grow h-full rounded-full" style={{ width: `${Math.min(ratio, 1) * 100}%`, background: color }} />
                      </div>
                      {budget && ratio >= 0.8 && (
                        <p className="text-xs mt-0.5" style={{ color }}>{ratio >= 1 ? 'Superaste el presupuesto' : 'Cerca del límite'}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        <div className="flex gap-2">
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filtrar por categoría o descripción…" aria-label="Filtrar" className="field" />
          <div className="shrink-0">
            <Segmented label="Tipo" value={kind} onChange={setKind} options={[['all', 'Todo'], ['income', 'Ingresos'], ['expense', 'Gastos']]} />
          </div>
        </div>

        <div className="card overflow-x-auto">
          <table className="selectable w-full text-sm">
            <thead>
              <tr className="border-b border-sep">
                {['Fecha','Categoría','Descripción','Monto',''].map((h) => (
                  <th key={h} className="text-left px-4 py-3 font-semibold text-label2">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id} className="border-b border-sep last:border-0">
                  <td className="px-4 py-3 whitespace-nowrap">{t.date}</td>
                  <td className="px-4 py-3">{t.category}</td>
                  <td className="px-4 py-3 text-label2">
                    {t.recurrence && <span className="inline-block mr-1 align-middle" title="Se repite"><Icon name="repeat" size={12} /></span>}
                    {t.description || '-'}
                    {t.receipt_count > 0 && (
                      <button onClick={() => openForm(t)} className="ml-2 text-accent inline-flex items-center gap-1 align-middle"
                        title="Ver facturas" aria-label={`Ver ${t.receipt_count} factura(s) de ${t.category}`}>
                        <Icon name="receipt" size={14} />{t.receipt_count}
                      </button>
                    )}
                    {t.note_id && <button onClick={() => openNote(t.note_id!)} className="ml-2 text-accent">Ver nota</button>}
                  </td>
                  <td className={`px-4 py-3 font-semibold tabular-nums whitespace-nowrap ${t.type === 'income' ? 'text-green' : 'text-red'}`}>
                    {t.type === 'income' ? '+' : '−'}{money(t.amount)}
                  </td>
                  <td className="px-2 whitespace-nowrap text-right">
                    <button onClick={() => openForm(t)} className="icon-btn !w-8 !h-8" aria-label="Editar transacción"><Icon name="edit" size={16} /></button>
                    <button onClick={() => handleRemove(t)} className="icon-btn !w-8 !h-8 !text-red" aria-label="Eliminar transacción"><Icon name="trash" size={16} /></button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5} className="text-center py-8 text-label2">Sin transacciones</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <Sheet open={!!form} onClose={() => setForm(null)} title={form?.id ? 'Editar transacción' : 'Nueva transacción'}>
        {form && (
          <form onSubmit={submit} className="space-y-3">
            <Segmented<TxType> label="Tipo" value={form.type} onChange={(type) => change({ type })} options={[['expense', 'Gasto'], ['income', 'Ingreso']]} />
            <select value={form.category} aria-label="Categoría" className="field" onChange={(e) => change({ category: e.target.value })}>
              {[...new Set([...categories, form.category])].map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <input type="number" min="0" step="any" autoFocus value={form.amount || ''} placeholder="Monto" aria-label="Monto" className="field"
              onChange={(e) => change({ amount: parseFloat(e.target.value) || 0 })} />
            <input type="date" required value={form.date} aria-label="Fecha" className="field" onChange={(e) => change({ date: e.target.value })} />
            <input value={form.description ?? ''} placeholder="Descripción (opcional)" aria-label="Descripción" className="field"
              onChange={(e) => change({ description: e.target.value })} />
            <select value={form.recurrence ?? ''} aria-label="Repetición" className="field"
              onChange={(e) => change({ recurrence: (e.target.value || null) as Recurrence })}>
              <option value="">No se repite</option>
              <option value="weekly">Cada semana</option>
              <option value="monthly">Cada mes</option>
            </select>
            <select value={form.note_id ?? ''} aria-label="Nota vinculada" className="field" onChange={(e) => change({ note_id: e.target.value || null })}>
              <option value="">Sin nota vinculada</option>
              {notes.map((n) => <option key={n.id} value={n.id}>{n.title || 'Sin título'}</option>)}
              {form.note_id && !notes.some((n) => n.id === form.note_id) && <option value={form.note_id}>Nota en la papelera</option>}
            </select>
            <div className="flex flex-wrap items-center gap-2">
              {form.receipts?.map((src, i) => (
                <span key={i} className="relative">
                  <button type="button" onClick={() => setViewer({ open: true, src })} aria-label={`Ampliar factura ${i + 1}`}>
                    <img src={src} alt="" className="w-14 h-14 object-cover rounded-lg" />
                  </button>
                  <button type="button" onClick={() => change({ receipts: form.receipts!.filter((_, j) => j !== i) })}
                    className="absolute -top-1.5 -right-1.5 grid place-items-center w-5 h-5 rounded-full bg-red text-white" aria-label={`Quitar factura ${i + 1}`}>
                    <Icon name="close" size={12} />
                  </button>
                </span>
              ))}
              {form.receipts && form.receipts.length < 10 && (
                <label className="btn cursor-pointer focus-within:ring-2">
                  <Icon name="receipt" size={16} />Adjuntar factura
                  <input type="file" accept="image/*" multiple className="sr-only"
                    onChange={(e) => { addReceipts([...(e.target.files ?? [])]); e.target.value = ''; }} />
                </label>
              )}
            </div>
            {formError && <p role="alert" className="text-sm text-red">{formError}</p>}
            <div className="flex gap-3 pt-1">
              <button type="button" onClick={() => setForm(null)} className="btn flex-1">Cancelar</button>
              <button type="submit" className="btn btn-primary flex-1">Guardar</button>
            </div>
          </form>
        )}
      </Sheet>

      <Sheet open={viewer.open} onClose={closeViewer} title="Factura" wide>
        {viewer.src && <img src={viewer.src} alt="Factura ampliada" className="mx-auto" />}
        <button type="button" onClick={closeViewer} className="btn w-full mt-4">Cerrar</button>
      </Sheet>

      <Categories open={managing} onClose={() => setManaging(false)} />
    </div>
  );
}

function Categories({ open, onClose }: { open: boolean; onClose: () => void }) {
  const categories = useAppStore((s) => s.categories);
  const budgets = useAppStore((s) => s.budgets);
  const [list, setList] = useState<{ name: string; budget: string }[]>([]);
  const [name, setName] = useState('');

  useEffect(() => {
    if (open) setList(categories.map((c) => ({ name: c, budget: budgets[c] ? String(budgets[c]) : '' })));
  }, [open]);

  const add = () => {
    const clean = name.trim().slice(0, 40);
    if (clean && !list.some((c) => c.name === clean)) setList([...list, { name: clean, budget: '' }]);
    setName('');
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const names = list.map((c) => c.name);
    const limits = Object.fromEntries(list.filter((c) => Number(c.budget) > 0).map((c) => [c.name, Number(c.budget)]));
    try {
      await setConfig('categories', JSON.stringify(names));
      await setConfig('budgets', JSON.stringify(limits));
      useAppStore.setState({ categories: names, budgets: limits });
      onClose();
    } catch (err: any) {
      notify(err.message);
    }
  };

  return (
    <Sheet open={open} onClose={onClose} title="Categorías y presupuestos">
      <form onSubmit={save} className="space-y-2">
        <p className="text-xs text-label2">El presupuesto es el límite mensual de gasto (opcional).</p>
        <div className="max-h-64 overflow-y-auto space-y-2">
          {list.map((c, i) => (
            <div key={c.name} className="flex items-center gap-2">
              <span className="flex-1 text-sm truncate">{c.name}</span>
              <input type="number" min="0" step="any" value={c.budget} placeholder="Sin límite" aria-label={`Presupuesto de ${c.name}`} className="field !w-32"
                onChange={(e) => setList(list.map((x, j) => (j === i ? { ...x, budget: e.target.value } : x)))} />
              <button type="button" onClick={() => setList(list.filter((_, j) => j !== i))} className="icon-btn !w-7 !h-7 !text-red" aria-label={`Quitar ${c.name}`}>
                <Icon name="close" size={14} />
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nueva categoría" aria-label="Nueva categoría" className="field"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          <button type="button" onClick={add} className="btn" aria-label="Agregar categoría"><Icon name="plus" size={16} /></button>
        </div>
        <div className="flex gap-3 pt-1">
          <button type="button" onClick={onClose} className="btn flex-1">Cancelar</button>
          <button type="submit" disabled={list.length === 0} className="btn btn-primary flex-1">Guardar</button>
        </div>
      </form>
    </Sheet>
  );
}
