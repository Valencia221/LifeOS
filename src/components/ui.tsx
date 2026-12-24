import { useEffect, useRef, type ReactNode } from 'react';

const ICONS = {
  notes: 'M6 3h9l4 4v14H6z M15 3v4h4 M9 12h7 M9 16h7',
  calendar: 'M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5',
  finance: 'M5 20v-8 M12 20V4 M19 20v-11',
  settings: 'M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4',
  lock: 'M6 11h12v10H6z M9 11V8a3 3 0 0 1 6 0v3',
  plus: 'M12 5v14 M5 12h14',
  close: 'M6 6l12 12 M18 6L6 18',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  today: 'M12 3v2 M12 19v2 M3 12h2 M19 12h2 M5.6 5.6L7 7 M17 17l1.4 1.4 M5.6 18.4L7 17 M17 7l1.4-1.4 M8 12a4 4 0 1 0 8 0 4 4 0 0 0-8 0',
  tasks: 'M4 7l2 2 3-4 M12 7h8 M4 17l2 2 3-4 M12 17h8',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14 M16 16l5 5',
  pin: 'M9 4h6l-1 6 3 4H7l3-4z M12 14v6',
  check: 'M5 12l5 5 9-10',
  repeat: 'M5 11V9a3 3 0 0 1 3-3h11 M16 3l3 3-3 3 M19 13v2a3 3 0 0 1-3 3H5 M8 21l-3-3 3-3',
  upload: 'M12 16V5 M7 9l5-5 5 5 M5 20h14',
  receipt: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  trash: 'M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13',
  edit: 'M4 20h4L19 9l-4-4L4 16z M13 7l4 4',
  download: 'M12 4v11 M7 11l5 5 5-5 M5 20h14',
};

export function Icon({ name, size = 20 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}

export function Segmented<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void;
}) {
  const index = options.findIndex(([v]) => v === value);
  return (
    <div className="segmented" role="group" aria-label={label}>
      <span className="thumb" aria-hidden="true"
        style={{ width: `calc((100% - 4px) / ${options.length})`, transform: `translateX(${index * 100}%)` }} />
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

/** <dialog> nativo: atrapa el foco y cierra con Esc sin código extra. */
export function Sheet({ open, onClose, title, children, wide }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`sheet ${wide ? 'wide' : ''}`} onClose={onClose} aria-label={title}>
      <h3 className="text-lg font-bold mb-4">{title}</h3>
      {children}
    </dialog>
  );
}
