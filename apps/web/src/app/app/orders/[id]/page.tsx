'use client';
import { ExternalLink } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CheckList, PaymentSummary } from '@/components/payment';
import { History, NextStep } from '@/components/review-actions';
import { CopyButton, Empty, LoadError, NoteDialog, ProofLink, Rows, Status, toneClass, toneIcon, useToast } from '@/components/ui';
import { call, refreshAll, useLive, type Account, type OrderDetail, type OrderStatus, type Payment, type PaymentDetail } from '@/lib/api';
import { ago, assetCode, assetIssuer, dayTime, money, percent, short } from '@/lib/format';
import { orderBadge, verdict } from '@/lib/words';

export default function OrderPage() {
  const { id } = useParams<{ id: string }>();
  const { data: o, error, mutate } = useLive<OrderDetail>(`/orders/${id}`);
  const accounts = useLive<Account[]>('/accounts');
  const toast = useToast();
  useEffect(() => { document.title = `${o?.label ?? id} · Settlr`; }, [o?.label, id]);
  const [dialog, setDialog] = useState<'cancel' | 'reopen' | null>(null);
  if (error && !o) return error.status === 404 || error.status === 422 ? <Empty title="We could not find that order" line="It may belong to another business, or the link is wrong." action={<Link href="/app/orders" className="btn btn-quiet">All orders</Link>} /> : <LoadError error={error} retry={() => mutate()} />;
  if (!o) return <Rows n={8} />;
  const checked = accounts.data?.find((a) => a.id === o.accountId && !a.archived && !a.networkReset)?.lastSyncedAt;
  const v = verdict(o);
  const Icon = toneIcon(v.tone);
  const badge = orderBadge(o);
  const code = assetCode(o.assetKey);
  const issuer = assetIssuer(o.assetKey);
  const share = percent(o.receivedAmount, o.expectedAmount);
  const paidBy = o.transactions.find((p) => p.outcome === 'verified');
  const act = async (action: string, note: string, message: string) => { await call(`/orders/${o.id}/${action}`, { note }); toast(message); await refreshAll(); };
  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h1 className="text-[18px] font-semibold tracking-[-0.02em]">{o.label ?? o.reference}</h1><p className="text-[13px] text-faint">Created {dayTime(o.createdAt)}{o.dueAt && ` · Due ${dayTime(o.dueAt)}`}</p></div>
          <div className="flex flex-wrap gap-2">
            {o.status === 'pending' && !o.networkReset && <><button className="btn btn-quiet" onClick={() => setDialog('cancel')}>Cancel order</button><CopyButton value={o.payUrl} label="Copy payment link" done="Copied" className="btn btn-primary" /></>}
            {o.closedByMerchant && <button className="btn btn-quiet" onClick={() => setDialog('reopen')}>Reopen order</button>}
          </div>
        </div>
        <section className={`flex items-start gap-3.5 rounded-xl p-4 ${toneClass(v.tone)}`}>
          <Icon size={22} strokeWidth={2} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1"><p className="text-[16px] font-semibold tracking-[-0.015em]">{v.title}</p><p className="text-[13.5px]">{v.line}</p></div>
          {paidBy && <ProofLink href={`/api/transactions/${paidBy.id}/proof`} className="!text-current" />}
        </section>
        {o.transactions.length === 0 ? <section className="card"><Empty title="No payments yet" line="When one arrives it is checked and shown here." /></section> : o.transactions.map((p) => <PaymentCard key={p.id} p={p} status={o.status} />)}
        {o.history.length > 0 && <section className="card p-4"><History items={o.history} /></section>}
      </div>
      <aside className="card h-fit p-4 max-lg:order-first">
        <p className="text-[12.5px] text-faint">Asked for</p>
        <p className="num text-[26px] font-semibold leading-8 tracking-[-0.035em]">{money(o.expectedAmount)} <span className="text-[13px] font-medium tracking-normal text-faint">{code}</span></p>
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-sunk" aria-hidden="true"><div className="h-full rounded-full" style={{ width: `${Math.min(100, share)}%`, background: o.status === 'paid' ? 'var(--paid)' : 'var(--review)' }} /></div>
        <p className="num mt-1.5 flex justify-between text-[12.5px] text-faint"><span>{money(o.receivedAmount)} arrived</span><span>{share}%</span></p>
        <dl className="mt-3 space-y-2 border-t border-line pt-3 text-[13px]">
          <Item label="Status"><Status tone={badge.tone}>{badge.label}</Status></Item>
          <Item label="Pay into">{o.accountLabel}</Item>
          <Item label="Asset">{code}</Item>
          {issuer && <Item label="Issuer"><span className="font-mono text-[12px]" title={issuer}>{short(issuer)}</span></Item>}
          <Item label="Reference"><span className="font-mono text-[12px]">{o.reference}</span></Item>
          <Item label="Order ID"><span className="font-mono text-[12px]">{o.id}</span></Item>
          {checked && <Item label="Last checked"><span className="num">{ago(checked)}</span></Item>}
        </dl>
        <div className="mt-4 grid gap-2 border-t border-line pt-4">
          <CopyButton value={o.reference} label="Copy reference" done="Copied" className="btn btn-quiet" />
          <a className="btn btn-quiet" href={new URL(o.payUrl).pathname} target="_blank" rel="noreferrer">Payment page <ExternalLink size={13} aria-hidden="true" /></a>
        </div>
      </aside>
      <NoteDialog open={dialog === 'cancel'} onClose={() => setDialog(null)} title="Cancel this order?" body="Settlr will check for a payment first. Payments sent after you cancel will go to Review. A payment made before you cancelled can still make the order Paid. You cannot reopen a cancelled order." confirm="Cancel order" back="Keep order" onSubmit={(n) => act('cancel', n, 'Order cancelled.')} />
      <NoteDialog open={dialog === 'reopen'} onClose={() => setDialog(null)} title="Reopen this order?" body="It will return to your review list." confirm="Reopen order" onSubmit={(n) => act('reopen', n, 'Order reopened.')} />
    </div>
  );
}

const Item = ({ label, children }: { label: string; children: React.ReactNode }) => <div className="flex items-baseline justify-between gap-4"><dt className="text-faint">{label}</dt><dd className="min-w-0 text-right">{children}</dd></div>;

function PaymentCard({ p, status }: { p: Payment; status: OrderStatus }) {
  const [open, setOpen] = useState(p.needsReview || p.outcome === 'verified');
  const detail = useLive<PaymentDetail>(open ? `/transactions/${p.id}` : null);
  return (
    <section className="card space-y-3.5 p-4" aria-label="Payment">
      <NextStep p={p} status={status} />
      <PaymentSummary p={p} showOrder={false} />
      {open ? detail.data ? <CheckList checks={detail.data.verifications.at(-1)!.checks} /> : <Rows n={3} /> : <button className="btn btn-quiet" onClick={() => setOpen(true)}>Show the nine checks</button>}
    </section>
  );
}
