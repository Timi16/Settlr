'use client';
import { Columns3, List } from 'lucide-react';
import { Board, orderChip } from '@/components/board';
import { ClearFilters, CsvLink, Pager, RowLink, Tabs, useFilters } from '@/components/list';
import { PageHead, useNewOrder } from '@/components/shell';
import { Empty, LoadError, Rows, Status } from '@/components/ui';
import { useLive, type Order, type Overview, type Page } from '@/lib/api';
import { assetCode, day, money } from '@/lib/format';

export default function OrdersPage() {
  const f = useFilters();
  const newOrder = useNewOrder();
  const tab = f.get('view') || f.get('status') || 'all';
  const filtered = tab !== 'all' || !!f.get('q');
  // The board shows everything, so any filter means the table.
  const board = f.get('as') !== 'table' && !filtered;
  const page = Number(f.get('page') || 1);
  const query = new URLSearchParams();
  for (const k of ['q', 'status', 'view']) if (f.get(k)) query.set(k, f.get(k));
  const list = useLive<Page<Order>>(board ? null : `/orders?${query}&page=${page}&pageSize=25`);
  const c = useLive<Overview>('/reports/overview', { every: 10_000 }).data?.orders;
  const tabs = [
    { id: 'all', label: 'All' }, { id: 'pending', label: 'Waiting', count: c?.pending }, { id: 'needs_review', label: 'On hold', count: c?.needsReview },
    { id: 'paid', label: 'Paid', count: c?.paid }, { id: 'overdue', label: 'Overdue', count: c?.overdue }, { id: 'closed', label: 'Closed by you', count: c?.closedWithException }, { id: 'cancelled', label: 'Cancelled', count: c?.cancelled },
  ];
  const pick = (id: string) => f.set(id === 'all' ? { status: undefined, view: undefined, as: 'table' } : id === 'overdue' || id === 'closed' ? { view: id, status: undefined } : { status: id, view: undefined });
  return (
    <>
      <PageHead title="Orders" line="What you have asked customers to pay.">
        <div role="group" aria-label="Layout" className="flex rounded-lg border border-line p-0.5">
          {([['board', 'Board', Columns3], ['table', 'Table', List]] as const).map(([id, label, Icon]) => {
            const on = board === (id === 'board');
            return <button key={id} type="button" aria-pressed={on} onClick={() => f.set({ as: id === 'table' ? 'table' : undefined, status: undefined, view: undefined, q: undefined })} className={`flex min-h-7 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium ${on ? 'bg-sunk text-ink' : 'text-faint hover:text-ink'}`}><Icon size={14} aria-hidden="true" />{label}</button>;
          })}
        </div>
        <CsvLink path="/exports/orders.csv" params={query} />
      </PageHead>
      {board ? <Board limit={10} /> : (
        <div className="card overflow-hidden">
          <div className="flex items-center gap-2 border-b border-line px-2"><Tabs label="Filter by status" items={tabs} active={tab} onPick={pick} /><span className="ml-auto"><ClearFilters show={filtered} onClear={() => f.set({ q: undefined, status: undefined, view: undefined, as: 'table' })} /></span></div>
          {f.get('q') && <p className="border-b border-line px-4 py-2 text-[12.5px] text-faint">Results for <span className="text-ink">{f.get('q')}</span></p>}
          {list.error && !list.data ? <LoadError error={list.error} retry={() => list.mutate()} /> : !list.data ? <Rows /> : list.data.items.length === 0 ? (
            list.data.total > 0 ? <Empty title="Nothing on this page" line="There are fewer orders than before." action={<button className="btn btn-quiet" onClick={() => f.set({ page: undefined })}>First page</button>} />
              : tab === 'overdue' ? <Empty title="Nothing overdue" line="Waiting orders past their due date appear here." />
                : filtered ? <Empty title="No results" line="Nothing matches these filters." action={<button className="btn btn-quiet" onClick={() => f.set({ q: undefined, status: undefined, view: undefined, as: 'table' })}>Clear filters</button>} />
                  : <Empty title="No orders yet" line="Create one and send the payment link to your customer." action={<button className="btn btn-primary" onClick={() => newOrder()}>New order</button>} />
          ) : <><OrderTable orders={list.data.items} /><Pager page={page} pageSize={25} total={list.data.total} onPage={(p) => f.set({ page: String(p) })} /></>}
        </div>
      )}
    </>
  );
}

function OrderTable({ orders }: { orders: Order[] }) {
  return (
    <table role="table" className="w-full table-fixed text-[13px]">
      <thead className="border-b border-line text-left max-md:sr-only">
        <tr><th className="th px-4 py-2">Order</th><th className="th w-[150px] px-3">Status</th><th className="th w-[140px] px-3">Account</th><th className="th w-[120px] px-3 text-right">Asked for</th><th className="th w-[120px] px-3 text-right">Arrived</th><th className="th w-[70px] px-3">Asset</th><th className="th w-[90px] px-4 text-right">Created</th></tr>
      </thead>
      <tbody className="divide-y divide-line">
        {orders.map((o) => {
          const chip = orderChip(o);
          return (
            <tr key={o.id} role="row" className="relative hover:bg-hover max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-x-3 max-md:px-4 max-md:py-2.5">
              <td role="cell" className="min-w-0 md:px-4 md:py-2"><RowLink href={`/app/orders/${o.id}`} className="block truncate font-medium">{o.label ?? o.reference}</RowLink><span className="block truncate font-mono text-[11.5px] text-faint">{o.id}</span></td>
              <td role="cell" className="max-md:order-3 max-md:mt-1.5 md:px-3"><Status tone={chip.tone}>{chip.label}</Status>{o.status === 'paid' && o.openExceptions > 0 && <span className="ml-1"><Status tone="review">+{o.openExceptions}</Status></span>}</td>
              <td role="cell" className="truncate text-soft max-md:hidden md:px-3">{o.accountLabel}</td>
              <td role="cell" className="num text-right font-medium md:px-3">{money(o.expectedAmount)}<span className="text-faint md:hidden"> {assetCode(o.assetKey)}</span></td>
              <td role="cell" className={`num text-right max-md:hidden md:px-3 ${o.receivedAmount === o.expectedAmount ? 'text-soft' : o.receivedAmount === '0.0000000' ? 'text-faint' : 'text-review-ink'}`}>{money(o.receivedAmount)}</td>
              <td role="cell" className="text-faint max-md:hidden md:px-3">{assetCode(o.assetKey)}</td>
              <td role="cell" className="num text-right text-faint max-md:order-4 max-md:mt-1.5 md:px-4">{o.status !== 'paid' && o.receivedAmount !== '0.0000000' && <span className="md:hidden">{money(o.receivedAmount)} in · </span>}{day(o.createdAt)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
