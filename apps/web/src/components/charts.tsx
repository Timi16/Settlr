'use client';
import { useState } from 'react';
import type { Activity } from '@/lib/api';

const COLORS = { verified: 'var(--paid)', review: 'var(--review)', failed: 'var(--line-strong)' } as const;
const NAMES = { verified: 'Matched', review: 'Not matched', failed: 'Failed' } as const;
type Key = keyof typeof COLORS;
const KEYS: Key[] = ['verified', 'review', 'failed'];
const sum = (d: Activity[number]) => d.verified + d.review + d.failed;

export function slotLabel(at: string, unit: 'day' | 'hour'): string {
  const d = new Date(`${at}:00Z`);
  return new Intl.DateTimeFormat('en-GB', unit === 'day' ? { day: 'numeric', month: 'short', timeZone: 'UTC' } : { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' }).format(d);
}

/** Payments over time. A lit square is one payment, or more when the key says so. */
export function Matrix({ data, unit, rows = 10 }: { data: Activity; unit: 'day' | 'hour'; rows?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(...data.map(sum), 1);
  const per = Math.ceil(max / rows);
  const top = per * rows;
  const total = (k: Key) => data.reduce((n, d) => n + d[k], 0);
  const active = hover === null ? null : data[hover]!;
  const every = Math.ceil(data.length / 8);
  const W = data.length * 12;
  const H = rows * 12;
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-soft">
          {KEYS.map((k) => <li key={k} className="flex items-center gap-1.5"><span className="size-2 rounded-[2px]" style={{ background: COLORS[k] }} aria-hidden="true" />{NAMES[k]} <span className="num text-faint">{(active ?? { verified: total('verified'), review: total('review'), failed: total('failed') })[k]}</span></li>)}
        </ul>
        <span className="flex items-center gap-3 text-[12px] text-faint">
          {active ? <span className="num text-ink">{slotLabel(active.at, unit)}</span> : per > 1 ? `1 square = up to ${per}` : '1 square = 1 payment'}
          <button type="button" className="min-h-6 font-medium text-blue-ink hover:underline" onClick={() => setTable(!table)}>{table ? 'Chart' : 'Table'}</button>
        </span>
      </div>
      {table ? (
        <div className="mt-3 max-h-48 overflow-auto rounded-lg border border-line" tabIndex={0}>
          <table className="num w-full text-[12.5px]">
            <thead className="sticky top-0 bg-sunk text-left"><tr><th className="th px-3 py-1.5">{unit === 'day' ? 'Day' : 'Hour'}</th>{KEYS.map((k) => <th key={k} className="th px-3 text-right">{NAMES[k]}</th>)}</tr></thead>
            <tbody>{[...data].reverse().map((d) => <tr key={d.at} className="border-t border-line"><td className="px-3 py-1">{slotLabel(d.at, unit)}</td>{KEYS.map((k) => <td key={k} className="px-3 text-right">{d[k]}</td>)}</tr>)}</tbody>
          </table>
        </div>
      ) : (
        <div className="mt-3 grid grid-cols-[auto_1fr] gap-x-2">
          <div className="num flex flex-col justify-between py-px text-right text-[11px] leading-none text-faint" aria-hidden="true"><span>{top}</span><span>{Math.round(top / 2)}</span><span>0</span></div>
          <div className="relative" role="img" aria-label={`Payments per ${unit}: ${total('verified')} matched, ${total('review')} not matched, ${total('failed')} failed. The table has every ${unit}.`} onMouseLeave={() => setHover(null)}>
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-[148px] w-full">
              {data.map((d, i) => {
                const stack: Key[] = KEYS.flatMap((k) => Array<Key>(Math.ceil(d[k] / per)).fill(k));
                return (
                  <g key={d.at} opacity={hover !== null && hover !== i ? 0.55 : 1}>
                    {Array.from({ length: rows }, (_, r) => <rect key={r} x={i * 12 + 1.4} y={H - (r + 1) * 12 + 1.4} width="9.2" height="9.2" rx="2" fill={stack[r] ? COLORS[stack[r]!] : 'var(--sunk)'} />)}
                  </g>
                );
              })}
            </svg>
            <div className="absolute inset-0 flex" aria-hidden="true">{data.map((d, i) => <div key={d.at} className="flex-1" onMouseEnter={() => setHover(i)} />)}</div>
          </div>
          <span />
          <div className="relative mt-1.5 h-4 text-[11px] text-faint" aria-hidden="true">{data.map((d, i) => (i % every === 0 ? <span key={d.at} className="num absolute whitespace-nowrap" style={{ left: `${((i + 0.5) / data.length) * 100}%`, transform: i === 0 ? 'translateX(-6px)' : 'translateX(-50%)' }}>{slotLabel(d.at, unit)}</span> : null))}</div>
        </div>
      )}
    </div>
  );
}

/** Decoration-free trend for a stat card: the shape of recent payments. */
export function Spark({ data, color = 'var(--paid)' }: { data: number[]; color?: string }) {
  const rows = 4;
  const max = Math.max(...data, 1);
  return (
    <svg viewBox={`0 0 ${data.length * 7} ${rows * 7}`} className="h-7 w-full" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
      {data.map((v, i) => Array.from({ length: rows }, (_, r) => <circle key={`${i}.${r}`} cx={i * 7 + 3.5} cy={(rows - r) * 7 - 3.5} r="1.9" fill={r < Math.ceil((v / max) * rows) && v > 0 ? color : 'var(--sunk)'} />))}
    </svg>
  );
}

/** A share, drawn as ticks. */
export function Ticks({ percent, color = 'var(--paid)', n = 44 }: { percent: number; color?: string; n?: number }) {
  const lit = Math.round((Math.min(100, Math.max(0, percent)) / 100) * n);
  return <div className="flex h-7 items-end justify-between" aria-hidden="true">{Array.from({ length: n }, (_, i) => <span key={i} className="w-[3px] rounded-full" style={{ height: i === lit - 1 ? '100%' : '62%', background: i < lit ? color : 'var(--sunk)' }} />)}</div>;
}

/** Parts of a whole in one bar, with gaps between. */
export function Split({ parts }: { parts: { label: string; value: number; color: string }[] }) {
  const total = parts.reduce((n, p) => n + p.value, 0) || 1;
  return <div className="flex h-2 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={parts.map((p) => `${p.label} ${Math.round((p.value / total) * 100)}%`).join(', ')}>{parts.filter((p) => p.value > 0).map((p) => <span key={p.label} className="min-w-1 rounded-[2px]" style={{ flex: p.value, background: p.color }} />)}</div>;
}
