'use client';
import { ArrowLeft, Inbox } from 'lucide-react';
import Link from 'next/link';
import { useFilters } from '@/components/list';
import { CheckList, outcomeIcon, PaymentSummary } from '@/components/payment';
import { History, NextStep } from '@/components/review-actions';
import { PageHead } from '@/components/shell';
import { Empty, LoadError, Rows, Status, Tile } from '@/components/ui';
import { useLive, type Order, type Page, type Payment, type PaymentDetail } from '@/lib/api';
import { ago, assetCode, money, short } from '@/lib/format';
import { OUTCOME } from '@/lib/words';

export default function ReviewPage() {
  const f = useFilters();
  const list = useLive<Page<Payment>>('/transactions?group=review&oldest=true&pageSize=100');
  const head = <PageHead title="Review" line="Money that arrived but did not pass every check. Oldest first." />;
  if (list.error && !list.data) return <>{head}<LoadError error={list.error} retry={() => list.mutate()} /></>;
  if (!list.data) return <>{head}<Rows /></>;
  const items = list.data.items;
  const openId = f.get('open');
  if (!items.length && !openId) return <>{head}<div className="card"><Empty title="Nothing to review" line="When a payment does not match, it appears here with the reason." action={<Link href="/app/payments" className="btn btn-quiet">View payments</Link>} /></div></>;
  // A chosen payment stays on screen even after it leaves the list, so a half-written note is never lost.
  const currentId = openId || items[0]!.id;
  return (
    <>
      {head}
      <div className="card grid min-h-[620px] overflow-hidden lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className={`border-line lg:border-r ${openId ? 'max-lg:hidden' : ''}`}>
          <p className="flex items-center gap-2 border-b border-line px-4 py-2.5 text-[13px] font-medium"><Inbox size={15} className="text-faint" aria-hidden="true" />To decide <span className="num text-faint">{list.data.total}</span>{list.data.total > items.length && <span className="ml-auto text-[12px] font-normal text-faint">oldest {items.length} shown</span>}</p>
          <ul className="divide-y divide-line">
            {items.map((p) => {
              const on = p.id === currentId;
              return (
                <li key={p.id}>
                  <button type="button" aria-current={on ? 'true' : undefined} onClick={() => f.set({ open: p.id })} className={`flex w-full items-start gap-3 px-4 py-3 text-left ${on ? 'lg:bg-sunk' : 'hover:bg-hover'}`}>
                    <Tile icon={outcomeIcon(p.outcome)} tone={OUTCOME[p.outcome].tone} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-2"><span className="truncate text-[13px] font-medium">{p.order?.label ?? p.order?.id ?? `From ${p.from ? short(p.from) : 'unknown'}`}</span><span className="num shrink-0 text-[13px] font-medium">{money(p.receivedAmount)} <span className="text-[12px] font-normal text-faint">{assetCode(p.assetKey)}</span></span></span>
                      <span className="mt-1 flex items-center justify-between gap-2"><Status tone={OUTCOME[p.outcome].tone}>{OUTCOME[p.outcome].label}</Status><span className="num text-[12px] text-faint">{ago(p.closedAt)}</span></span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
        <div className={`min-w-0 p-4 sm:p-5 ${openId ? '' : 'max-lg:hidden'}`}>
          {openId && <button className="btn btn-quiet mb-3 lg:hidden" onClick={() => f.set({ open: undefined })}><ArrowLeft size={14} aria-hidden="true" /> Back to the list</button>}
          <Detail key={currentId} id={currentId} />
        </div>
      </div>
    </>
  );
}

function Detail({ id }: { id: string }) {
  const { data: p, error, mutate } = useLive<PaymentDetail>(`/transactions/${id}`);
  const order = useLive<Order>(p?.order ? `/orders/${p.order.id}` : null);
  if (error && !p) return <LoadError error={error} retry={() => mutate()} />;
  if (!p) return <Rows n={7} />;
  return (
    <article className="grid gap-5 2xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-4">
        {!p.needsReview && <p role="status" className="rounded-lg bg-sunk px-3 py-2 text-[13px]">This payment no longer needs review.</p>}
        <PaymentSummary p={p} />
        <NextStep p={p} status={order.data?.status} />
        <History items={p.history} />
      </div>
      <CheckList checks={p.verifications.at(-1)!.checks} />
    </article>
  );
}
