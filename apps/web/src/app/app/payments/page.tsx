'use client';
import { useEffect } from 'react';
import { ClearFilters, CsvLink, Pager, Tabs, useFilters } from '@/components/list';
import { CheckList, outcomeIcon, PaymentSummary } from '@/components/payment';
import { History, NextStep } from '@/components/review-actions';
import { PageHead } from '@/components/shell';
import { Empty, LoadError, Modal, Rows, Status, Tile } from '@/components/ui';
import { useLive, type Account, type Order, type Page, type Payment, type PaymentDetail } from '@/lib/api';
import { assetCode, dayTime, money, short } from '@/lib/format';
import { OUTCOME } from '@/lib/words';

const GROUPS = [{ id: 'all', label: 'All' }, { id: 'matched', label: 'Matched' }, { id: 'review', label: 'To review' }, { id: 'unmatched', label: 'No matching order' }, { id: 'failed', label: 'Failed' }];

export default function PaymentsPage() {
  const f = useFilters();
  const page = Number(f.get('page') || 1);
  const query = new URLSearchParams();
  for (const k of ['q', 'group', 'accountId']) if (f.get(k)) query.set(k, f.get(k));
  const list = useLive<Page<Payment>>(`/transactions?${query}&page=${page}&pageSize=25`);
  const account = useLive<Account[]>(f.get('accountId') ? '/accounts' : null).data?.find((a) => a.id === f.get('accountId'));
  const filtered = query.size > 0;
  return (
    <>
      <PageHead title={account ? account.label : 'Payments'} line={account ? `Payments into ${short(account.address)}` : 'Every payment recorded on your accounts, including failed ones.'}><CsvLink path="/exports/transactions.csv" params={query} /></PageHead>
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line px-2"><Tabs label="Filter payments" items={GROUPS} active={f.get('group') || 'all'} onPick={(id) => f.set({ group: id === 'all' ? undefined : id })} /><span className="ml-auto"><ClearFilters show={filtered} onClear={f.clear} /></span></div>
        {f.get('q') && <p className="border-b border-line px-4 py-2 text-[12.5px] text-faint">Results for <span className="text-ink">{f.get('q')}</span></p>}
        {list.error && !list.data ? <LoadError error={list.error} retry={() => list.mutate()} /> : !list.data ? <Rows /> : list.data.items.length === 0 ? (
          list.data.total > 0 ? <Empty title="Nothing on this page" line="There are fewer payments than before." action={<button className="btn btn-quiet" onClick={() => f.set({ page: undefined })}>First page</button>} /> : filtered ? <Empty title="No results" line="Nothing matches these filters." action={<button className="btn btn-quiet" onClick={f.clear}>Clear filters</button>} /> : <Empty title="No payments yet" line="Payments to your accounts appear here from the moment you add them. Earlier ones are not included." />
        ) : (
          <>
            <table role="table" className="w-full table-fixed text-[13px]">
              <thead className="border-b border-line text-left max-md:sr-only"><tr><th className="th px-4 py-2">Payment</th><th className="th w-[170px] px-3">Result</th><th className="th w-[140px] px-3">Account</th><th className="th w-[130px] px-3">From</th><th className="th w-[130px] px-3 text-right">Arrived</th><th className="th w-[70px] px-3">Asset</th><th className="th w-[130px] px-4 text-right">When</th></tr></thead>
              <tbody className="divide-y divide-line">
                {list.data.items.map((p) => {
                  const o = OUTCOME[p.outcome];
                  return (
                    <tr key={p.id} role="row" className="relative hover:bg-hover max-md:grid max-md:grid-cols-[1fr_auto] max-md:gap-x-3 max-md:px-4 max-md:py-2.5">
                      <td role="cell" className="min-w-0 md:px-4 md:py-2"><button type="button" className="flex w-full min-w-0 items-center gap-3 text-left after:absolute after:inset-0" onClick={() => f.set({ open: p.id, page: f.get('page') || undefined })}><Tile icon={outcomeIcon(p.outcome)} tone={o.tone} /><span className="min-w-0"><span className="block truncate font-medium">{p.order?.label ?? p.order?.id ?? 'No matching order'}</span><span className="block truncate font-mono text-[11.5px] text-faint">{p.order?.id ?? p.memo ?? 'No reference'}</span></span></button></td>
                      <td role="cell" className="max-md:order-3 max-md:mt-1.5 max-md:pl-10 md:px-3"><Status tone={o.tone}>{o.label}</Status>{p.dismissed && <span className="ml-1"><Status tone="off">Dismissed</Status></span>}</td>
                      <td role="cell" className="truncate text-soft max-md:hidden md:px-3">{p.accountLabel}</td>
                      <td role="cell" className="truncate font-mono text-[12px] text-faint max-md:hidden md:px-3">{p.from ? short(p.from) : ''}</td>
                      <td role="cell" className="num text-right md:px-3">{p.successful ? <span className="font-medium">{money(p.receivedAmount)}</span> : <span className="text-faint">0.00<span className="block text-[11.5px]">tried {money(p.attemptedAmount)}</span></span>}<span className="text-faint md:hidden"> {assetCode(p.assetKey)}</span></td>
                      <td role="cell" className="text-faint max-md:hidden md:px-3">{assetCode(p.assetKey)}</td>
                      <td role="cell" className="num text-right text-faint max-md:order-4 max-md:mt-1.5 md:px-4">{dayTime(p.closedAt)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Pager page={page} pageSize={25} total={list.data.total} onPage={(n) => f.set({ page: String(n) })} />
          </>
        )}
      </div>
      <PaymentPanel id={f.get('open')} onClose={() => f.set({ open: undefined, page: f.get('page') || undefined })} />
    </>
  );
}

function PaymentPanel({ id, onClose }: { id: string; onClose: () => void }) {
  const { data: p, error, mutate } = useLive<PaymentDetail>(id ? `/transactions/${id}` : null);
  const order = useLive<Order>(p?.order ? `/orders/${p.order.id}` : null);
  useEffect(() => { if (id) document.title = 'Payment · Settlr'; }, [id]);
  return (
    <Modal open={!!id} onClose={onClose} title="Payment" width={460} side>
      {error && !p ? <LoadError error={error} retry={() => mutate()} /> : !p ? <Rows n={6} /> : (
        <div className="space-y-4">
          <PaymentSummary p={p} />
          <NextStep p={p} status={order.data?.status} />
          <CheckList checks={p.verifications.at(-1)!.checks} />
          <History items={p.history} />
        </div>
      )}
    </Modal>
  );
}
