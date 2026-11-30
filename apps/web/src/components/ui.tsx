'use client';
import { Ban, Check, CheckCircle2, Circle, CircleSlash, Copy, ExternalLink, TriangleAlert, X, XCircle, type LucideIcon } from 'lucide-react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { explain, type Tone } from '@/lib/words';

const TONES: Record<Tone, { icon: LucideIcon; text: string; wash: string }> = {
  paid: { icon: CheckCircle2, text: 'text-paid-ink', wash: 'bg-paid-wash' },
  review: { icon: TriangleAlert, text: 'text-review-ink', wash: 'bg-review-wash' },
  wait: { icon: Circle, text: 'text-soft', wash: 'bg-sunk' },
  off: { icon: CircleSlash, text: 'text-faint', wash: 'bg-sunk' },
  bad: { icon: XCircle, text: 'text-bad-ink', wash: 'bg-bad-wash' },
};

/** Status is always a word. Colour only supports it. */
export function Status({ tone, children, chip = true }: { tone: Tone; children: ReactNode; chip?: boolean }) {
  const t = TONES[tone];
  return <span className={`inline-flex items-center whitespace-nowrap text-[12px] font-medium leading-[20px] ${t.text} ${chip ? `${t.wash} rounded-[6px] px-1.5` : ''}`}>{children}</span>;
}
export const toneIcon = (tone: Tone) => TONES[tone].icon;
export const toneClass = (tone: Tone) => `${TONES[tone].wash} ${TONES[tone].text}`;

/** A small square that says what kind of thing a row is. */
export function Tile({ icon: Icon, tone, size = 28 }: { icon: LucideIcon; tone: Tone; size?: number }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-lg ${toneClass(tone)}`} style={{ width: size, height: size }} aria-hidden="true">
      <Icon size={size * 0.54} strokeWidth={2} />
    </span>
  );
}

/** Opens the public record. The page it opens is outside Settlr. */
export function ProofLink({ href, className = '' }: { href: string; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-6 items-center gap-1 text-[13px] font-medium text-blue-ink underline-offset-4 hover:underline ${className}`}>
      View proof <ExternalLink size={13} aria-hidden="true" />
      <span className="sr-only">(opens the public record in a new tab)</span>
    </a>
  );
}

export function CopyButton({ value, label, done = 'Copied', className = 'btn btn-quiet', icon = true, onFail }: { value: string; label: string; done?: string; className?: string; icon?: boolean; onFail?: () => void }) {
  const [copied, setCopied] = useState(false);
  const toast = useToast();
  return (
    <button
      type="button"
      className={className}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1800);
        } catch {
          onFail?.();
          toast('Could not copy. Select the text and copy it yourself.', 'bad');
        }
      }}
    >
      {icon && (copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />)}
      <span aria-live="polite">{copied ? done : label}</span>
    </button>
  );
}

export function Modal({ open, onClose, title, children, width = 440, side = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; width?: number; side?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      // A dialog opened from inside this one also reports its close here. Only our own counts.
      onClose={(e) => e.target === e.currentTarget && onClose()}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      style={{ maxWidth: `min(${width}px, calc(100vw - 16px))` }}
      className={`w-full border border-line bg-panel p-0 text-ink shadow-[0_24px_80px_rgb(0_0_0/0.5)] ${side ? 'mb-2 ml-auto mr-2 mt-2 h-[calc(100dvh-16px)] max-h-none rounded-xl motion-safe:animate-[slide_0.18s_ease-out]' : 'm-auto rounded-xl'}`}
    >
      {open && (
        <div className="flex min-h-full flex-col">
          <div className={`flex items-center justify-between gap-4 border-b border-line px-4 py-2.5 ${side ? 'sticky top-0 z-10 bg-panel' : ''}`}>
            <h2 id={id} className="text-[14px] font-semibold">{title}</h2>
            <button type="button" aria-label="Close" className="btn btn-bare -mr-1.5 !px-1.5" onClick={onClose}><X size={16} /></button>
          </div>
          <div className="flex-1 p-4">{children}</div>
        </div>
      )}
    </dialog>
  );
}

/** Every merchant decision needs a note and says plainly what it will and will not do. */
export function NoteDialog({ open, onClose, title, body, confirm, back = 'Go back', onSubmit }: {
  open: boolean; onClose: () => void; title: string; body: string; confirm: string; back?: string; onSubmit: (note: string) => Promise<unknown>;
}) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = useId();
  useEffect(() => {
    if (open) { setNote(''); setError(null); }
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <p className="mb-4 text-[13.5px] leading-relaxed text-soft">{body}</p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (!note.trim()) return setError('Add a note to continue.');
          setBusy(true);
          setError(null);
          try {
            await onSubmit(note.trim().replace(/\s+/g, ' '));
            onClose();
          } catch (err) {
            setError(explain(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="label" htmlFor={id}>Note</label>
        <textarea id={id} className="field min-h-[84px]" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} aria-invalid={!!error} aria-describedby={`${id}-h`} data-autofocus />
        <p id={`${id}-h`} className="help">Required. Saved with the time and the person who made the decision.</p>
        {error && <ErrorLine>{error}</ErrorLine>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn btn-quiet" onClick={onClose}>{back}</button>
          <button className="btn btn-primary" disabled={busy}>{confirm}</button>
        </div>
      </form>
    </Modal>
  );
}

export function ErrorLine({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="mt-3 flex gap-2 rounded-lg bg-bad-wash px-3 py-2 text-[13px] leading-snug text-bad-ink">
      <TriangleAlert size={16} className="mt-px shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

export function Empty({ title, line, action }: { title: string; line: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-16 text-center">
      <p className="text-[14px] font-medium">{title}</p>
      <p className="mt-1 max-w-sm text-[13px] text-faint">{line}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Rows({ n = 6 }: { n?: number }) {
  return (
    <div className="space-y-2 p-4" role="status" aria-label="Loading">
      {Array.from({ length: n }, (_, i) => <div key={i} className="skeleton h-8" />)}
    </div>
  );
}

export function LoadError({ error, retry }: { error: unknown; retry: () => void }) {
  return <Empty title="We could not load this" line={explain(error)} action={<button className="btn btn-quiet" onClick={retry}>Try again</button>} />;
}

type Toast = { id: number; text: string; tone: Tone };
const ToastContext = createContext<(text: string, tone?: Tone) => void>(() => undefined);
export const useToast = () => useContext(ToastContext);
export function Toaster({ children }: { children: ReactNode }) {
  const [list, setList] = useState<Toast[]>([]);
  const add = useCallback((text: string, tone: Tone = 'paid') => {
    const id = Date.now() + Math.random();
    setList((l) => [...l.slice(-2), { id, text, tone }]);
    setTimeout(() => setList((l) => l.filter((t) => t.id !== id)), 6000);
  }, []);
  return (
    <ToastContext.Provider value={add}>
      {children}
      <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4">
        {list.map((t) => {
          const Icon = t.tone === 'bad' ? Ban : TONES[t.tone].icon;
          return (
            <div key={t.id} className="rise pointer-events-auto flex max-w-md items-center gap-2.5 rounded-lg border border-line bg-raised px-3.5 py-2 text-[13px] shadow-[0_12px_40px_rgb(0_0_0/0.45)]">
              <Icon size={16} aria-hidden="true" />
              {t.text}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}
