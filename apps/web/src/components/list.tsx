'use client';
import { X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';

/** Filters live in the address bar, so a filtered list can be shared and the CSV is exactly what is on screen. */
export function useFilters() {
  const params = useSearchParams();
  const path = usePathname();
  const router = useRouter();
  const set = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
    if (!('page' in changes)) next.delete('page');
    router.replace(`${path}${next.size ? `?${next}` : ''}`, { scroll: false });
  };
  return { get: (k: string) => params.get(k) ?? '', set, clear: () => router.replace(path, { scroll: false }), params };
}

export function Tabs({ items, active, onPick, label }: { items: { id: string; label: string; count?: number }[]; active: string; onPick: (id: string) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [active]);
  return (
    <div ref={ref} role="group" aria-label={label} className="flex min-w-0 gap-1 overflow-x-auto">
      {items.map((t) => (
        <button key={t.id} type="button" aria-pressed={active === t.id} onClick={() => onPick(t.id)} className={`relative flex min-h-10 items-center gap-1.5 whitespace-nowrap px-2.5 text-[13px] ${active === t.id ? 'font-medium text-ink after:absolute after:inset-x-2.5 after:bottom-0 after:h-[2px] after:rounded-full after:bg-ink' : 'text-faint hover:text-ink'}`}>
          {t.label}
          {!!t.count && <span className="num rounded-[5px] bg-sunk px-1 text-[11.5px] leading-[18px] text-soft">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function ClearFilters({ show, onClear }: { show: boolean; onClear: () => void }) {
  return show ? <button type="button" className="btn btn-bare" onClick={onClear}><X size={14} aria-hidden="true" /> Clear</button> : null;
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2 text-[12.5px] text-faint">
      <p className="num" role="status">{total === 0 ? 'No results' : `${(page - 1) * pageSize + 1} to ${Math.min(page * pageSize, total)} of ${total}`}</p>
      {last > 1 && <div className="flex gap-2"><button className="btn btn-quiet" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button><button className="btn btn-quiet" disabled={page >= last} onClick={() => onPage(page + 1)}>Next</button></div>}
    </div>
  );
}

export function CsvLink({ path, params }: { path: string; params: URLSearchParams }) {
  const q = new URLSearchParams(params.toString());
  for (const k of ['page', 'open', 'as']) q.delete(k);
  return <a className="btn btn-quiet" href={`/api${path}?${q}`} download>Download CSV</a>;
}

export const RowLink = ({ href, children, className = '' }: { href: string; children: ReactNode; className?: string }) => (
  <Link href={href} className={`after:absolute after:inset-0 ${className}`}>{children}</Link>
);
