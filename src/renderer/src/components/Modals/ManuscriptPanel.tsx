import React, { useEffect } from 'react';

interface ManuscriptPanelProps {
  title: string;
  note: string;
  controls: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
}

/** 「劇情線索」和「角色台詞」共用的視窗外框 */
export const ManuscriptPanel: React.FC<ManuscriptPanelProps> = ({ title, note, controls, onClose, children }) => {
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div role="dialog" aria-modal="true" aria-label={title} className="flex h-[85vh] w-full max-w-4xl flex-col rounded-lg border border-warm-gold/30 bg-bg-dark shadow-2xl">
        <header className="border-b border-warm-gold/10 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-2xl font-serif-tc text-warm-gold">{title}</h2>
            <button type="button" onClick={onClose} aria-label="關閉" className="px-2 text-xl text-text-secondary hover:text-white">✕</button>
          </div>
          <p className="mt-1 text-sm text-text-secondary">{note}</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">{controls}</div>
        </header>
        <div className="flex-1 space-y-6 overflow-y-auto p-6 text-white">{children}</div>
      </div>
    </div>
  );
};

interface ChoicesProps<T extends string> {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

export function Choices<T extends string>({ label, options, value, onChange }: ChoicesProps<T>) {
  return (
    <div role="group" aria-label={label} className="flex overflow-hidden rounded border border-warm-gold/20">
      {options.map(option => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
          className={`px-3 py-2 text-sm ${option.value === value ? 'bg-warm-gold text-bg-dark' : 'text-white hover:bg-bg-light/50'}`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export type Scope = 'chapter' | 'book';

export const SCOPES: { value: Scope; label: string }[] = [
  { value: 'chapter', label: '這一章' },
  { value: 'book', label: '整本書' },
];
