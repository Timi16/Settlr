'use client';
import { CalendarDays, CheckCheck, CircleDashed, OctagonPause, XCircle, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useLive, type Order, type Page } from '@/lib/api';
import { assetCode, day, isZero, money } from '@/lib/format';
import { holdReason, orderBadge, type Tone } from '@/lib/words';
import { RowLink } from './list';
import { Status } from './ui';

const COLUMNS: { title: string; path: string; icon: LucideIcon; tone: string; empty: string }[] = [
  { title: 'Waiting', path: 'status=pending', icon: CircleDashed, tone: 'text-faint', empty: 'Nothing is waiting' },
  { title: 'On hold', path: 'status=needs_review', icon: OctagonPause, tone: 'text-review', empty: 'Nothing is on hold' },
  { title: 'Paid', path: 'status=paid', icon: CheckCheck, tone: 'text-paid', empty: 'No paid orders yet' },
  { title: 'Cancelled', path: 'status=cancelled', icon: XCircle, tone: 'text-faint', empty: 'None cancelled' },
];

export function orderChip(o: Order): { label: string; tone: Tone } {
  if (o.status === 'needs_review' && !o.closedByMerchant) return { label: holdReason(o), tone: 'review' };
  return orderBadge(o);
}

/** Where every order stands. Cards cannot be dragged: only a payment can move an order. */
export function Board({ limit = 12 }: { limit?: number }) {
  return <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">{COLUMNS.map((c) => <Column key={c.title} limit={limit} {...c} />)}</div>;
}

function Column({ title, path, icon: Icon, tone, empty, limit }: (typeof COLUMNS)[number] & { limit: number }) {
  const list = useLive<Page<Order>>(`/orders?${path}&pageSize=${limit}`);
  return (
    <section aria-label={title} className="flex min-w-0 flex-col rounded-xl border border-line p-1.5">
      <h3 className="flex h-8 items-center gap-2 px-1.5 text-[13px] font-medium">
        <Icon size={15} className={tone} aria-hidden="true" /> {title}
        <span className="num rounded-[6px] bg-sunk px-1.5 text-[11.5px] leading-5 text-soft">{list.data?.total ?? '·'}</span>
      </h3>
      <div className="mt-1 space-y-1.5">
        {!list.data ? [0, 1, 2].map((i) => <div key={i} className="skeleton h-[104px]" />) : list.data.items.length === 0 ? <p className="rounded-lg border border-dashed border-line py-8 text-center text-[12.5px] text-faint">{empty}</p> : list.data.items.map((o) => <Card key={o.id} o={o} />)}
      </div>
      {list.data && list.data.total > limit && <Link href={`/app/orders?${path}`} className="mt-1.5 flex min-h-8 items-center justify-center rounded-lg border border-dashed border-line text-[12.5px] text-soft hover:bg-hover hover:text-ink">{list.data.total - limit} more</Link>}
    </section>
  );
}

function Card({ o }: { o: Order }) {
  const chip = orderChip(o);
  return (
    <article className="relative rounded-lg border border-line bg-raised p-3 transition-colors hover:bg-hover">
      <div className="flex items-center justify-between gap-2"><span className="truncate font-mono text-[11.5px] text-faint">{o.id.slice(4)}</span><Status tone={chip.tone}>{chip.label}</Status></div>
      <RowLink href={`/app/orders/${o.id}`} className="mt-2 block truncate text-[13px] text-soft">{o.label ?? o.reference}</RowLink>
      <p className="num text-[17px] font-semibold tracking-[-0.02em]">{money(o.expectedAmount)} <span className="text-[12px] font-medium text-faint">{assetCode(o.assetKey)}</span></p>
      <p className="num mt-2.5 flex items-center justify-between gap-2 border-t border-line pt-2 text-[12px] text-faint">
        <span className="flex items-center gap-1.5"><CalendarDays size={12} aria-hidden="true" />{o.dueAt && o.status === 'pending' ? `Due ${day(o.dueAt)}` : day(o.createdAt)}</span>
        <span className="truncate">{o.status !== 'paid' && !isZero(o.receivedAmount) ? `${money(o.receivedAmount)} in` : o.accountLabel}</span>
      </p>
    </article>
  );
}
