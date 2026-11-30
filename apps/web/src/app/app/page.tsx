'use client';
import { ArrowDownLeft, ArrowUpRight, Check, CheckCheck, Hourglass, Inbox, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { Board } from '@/components/board';
import { Matrix, Spark, Split, Ticks } from '@/components/charts';
import { outcomeIcon } from '@/components/payment';
import { PageHead, useNewOrder } from '@/components/shell';
import { Empty, LoadError, Rows, Status, Tile } from '@/components/ui';
import { useLive, type Account, type Activity, type AssetReport, type Overview, type Page, type Payment } from '@/lib/api';
import { ago, assetCode, assetIssuer, dayTime, fromStroops, isZero, money, percent, short, stroops } from '@/lib/format';
import { OUTCOME } from '@/lib/words';

const tzQuery = () => encodeURIComponent(typeof window === 'undefined' ? 'UTC' : Intl.DateTimeFormat().resolvedOptions().timeZone);
const exceptions = (a: AssetReport) => a.buckets.filter((b) => b.outcome !== 'verified');
const notMatched = (a: AssetReport) => fromStroops(stroops(a.received) - stroops(a.verified));

export default function OverviewPage() {
  const overview = useLive<Overview>('/reports/overview', { every: 10_000 });
  const accounts = useLive<Account[]>('/accounts', { every: 30_000 });
  const payments = useLive<Page<Payment>>('/transactions?pageSize=8', { every: 10_000 });
  const oldest = useLive<Page<Payment>>('/transactions?group=review&oldest=true&pageSize=1', { every: 10_000 });
  const [unit, setUnit] = useState<'hour' | 'day'>('hour');
  const activity = useLive<Activity>(`/reports/activity?unit=${unit}&n=${unit === 'hour' ? 48 : 42}&tz=${tzQuery()}`, { every: 30_000 });
  const week = useLive<Activity>(`/reports/activity?unit=hour&n=32&tz=${tzQuery()}`, { every: 60_000 });
  const [picked, setPicked] = useState('');
  const newOrder = useNewOrder();

  const head = <PageHead title="Overview" line={new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())} />;
  if (overview.error && !overview.data) return <LoadError error={overview.error} retry={() => overview.mutate()} />;
  if (!overview.data || !accounts.data) return <>{head}<Rows n={8} /></>;
  const { orders, transactions, assets } = overview.data;
  const active = accounts.data.filter((a) => !a.archived && !a.networkReset);
  if (Object.values(orders).every((n) => n === 0) && payments.data && !payments.data.total) return <Start hasAccount={active.length > 0} onNew={() => newOrder()} />;

  // The asset with the most orders leads. Assets are never added together.
  const ranked = [...assets].sort((a, b) => b.orders.count - a.orders.count);
  const a = ranked.find((x) => x.assetKey === picked) ?? ranked[0];
  const code = a ? assetCode(a.assetKey) : '';
  const share = a ? percent(a.verified, a.received) : 0;

  return (
    <>
      <PageHead title="Overview" line={new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())}>
        {ranked.length > 1 && (
          <div role="group" aria-label="Asset" className="flex rounded-lg border border-line p-0.5">
            {ranked.map((x) => <button key={x.assetKey} type="button" aria-pressed={x === a} title={assetIssuer(x.assetKey) ? `Issued by ${short(assetIssuer(x.assetKey)!)}` : undefined} onClick={() => setPicked(x.assetKey)} className={`min-h-7 rounded-md px-2.5 text-[12.5px] font-medium ${x === a ? 'bg-sunk text-ink' : 'text-faint hover:text-ink'}`}>{assetCode(x.assetKey)}</button>)}
          </div>
        )}
      </PageHead>

      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-4">
        <Stat icon={ArrowDownLeft} tint="#3b82f6" label="Received" href="/app/payments" value={a ? money(a.received) : '0.00'} unit={code} line="Everything that arrived">
          <Spark data={(week.data ?? []).map((d) => d.verified + d.review)} color="var(--blue)" />
        </Stat>
        <Stat icon={CheckCheck} tint="var(--paid)" label="Matched" href="/app/payments?group=matched" value={a ? money(a.verified) : '0.00'} unit={code} line={`${share}% of what arrived`}>
          <Ticks percent={share} />
        </Stat>
        <Stat icon={Hourglass} tint="#8b8b95" label="On open orders" href="/app/orders?status=pending" value={a ? money(a.orders.outstanding) : '0.00'} unit={code} line={orders.overdue ? `${orders.overdue} overdue` : `${orders.pending} waiting, ${orders.needsReview} on hold`} bad={orders.overdue > 0}>
          <Ticks percent={a ? percent(a.orders.outstanding, a.orders.expected) : 0} color="var(--line-strong)" />
        </Stat>
        <Stat icon={Inbox} tint="var(--review)" label="Needs your decision" href="/app/review" value={String(transactions.openExceptions)} unit={transactions.openExceptions === 1 ? 'payment' : 'payments'} line={transactions.openExceptions === 0 ? 'Nothing to review' : oldest.data?.items[0] ? `Oldest came ${ago(oldest.data.items[0].closedAt)}` : 'Open the list'} alert={transactions.openExceptions > 0}>
          {a && exceptions(a).length > 0 ? <div className="flex h-7 items-end"><div className="w-full"><Split parts={exceptions(a).map((b, i) => ({ label: OUTCOME[b.outcome].label, value: b.count, color: `color-mix(in oklab, var(--review), var(--raised) ${i * 14}%)` }))} /></div></div> : <div className="h-7" />}
        </Stat>
      </div>

      <div className="mt-2.5 grid gap-2.5 xl:grid-cols-[1.6fr_1fr] [&>*]:min-w-0">
        <section className="card p-4" aria-labelledby="chart">
          <div className="mb-3 flex items-center justify-between gap-3">
            <h2 id="chart" className="text-[14px] font-semibold">Payments</h2>
            <div role="group" aria-label="Period" className="flex rounded-lg border border-line p-0.5">
              {([['hour', '48 hours'], ['day', '6 weeks']] as const).map(([u, l]) => <button key={u} type="button" aria-pressed={unit === u} onClick={() => setUnit(u)} className={`min-h-7 rounded-md px-2.5 text-[12.5px] font-medium ${unit === u ? 'bg-sunk text-ink' : 'text-faint hover:text-ink'}`}>{l}</button>)}
            </div>
          </div>
          {activity.data ? <Matrix data={activity.data} unit={unit} /> : <div className="skeleton h-[200px]" />}
        </section>
        <section className="card flex flex-col p-4" aria-labelledby="where">
          <div className="flex items-baseline justify-between"><h2 id="where" className="text-[14px] font-semibold">Where it went</h2><Link href="/app/reports" className="inline-flex min-h-6 items-center text-[12.5px] font-medium text-blue-ink hover:underline">Full report</Link></div>
          {a && a.buckets.length > 0 ? (
            <>
              <p className="num mt-1 text-[12.5px] text-faint">{money(a.received)} {code} arrived</p>
              <div className="mt-3"><Split parts={a.buckets.map((b) => ({ label: OUTCOME[b.outcome].label, value: percent(b.amount, a.received), color: b.outcome === 'verified' ? 'var(--paid)' : 'var(--review)' }))} /></div>
              <ul className="num mt-3 divide-y divide-line">
                {a.buckets.slice(0, 6).map((b) => <li key={b.outcome} className="flex items-center gap-2 py-[7px] text-[13px]"><span className="size-2 rounded-[2px]" style={{ background: b.outcome === 'verified' ? 'var(--paid)' : 'var(--review)' }} aria-hidden="true" /><span className="text-soft">{OUTCOME[b.outcome].label}</span><span className="ml-auto text-faint">{b.count}</span><span className="w-24 text-right">{money(b.amount)}</span></li>)}
              </ul>
              {!isZero(notMatched(a)) && <p className="num mt-auto border-t border-line pt-2.5 text-[12.5px] text-faint">{money(notMatched(a))} {code} arrived without matching an order.</p>}
            </>
          ) : <p className="py-10 text-center text-[13px] text-faint">Nothing has arrived in {code || 'any asset'} yet.</p>}
        </section>
      </div>

      <div className="mb-2.5 mt-5 flex items-center justify-between gap-3 border-t border-line pt-4">
        <h2 className="text-[14px] font-semibold">Orders</h2>
        <Link href="/app/orders?as=table" className="btn btn-quiet">See as a table</Link>
      </div>
      <Board limit={4} />

      <section className="card mt-5 overflow-hidden" aria-labelledby="latest">
        <div className="flex items-center justify-between px-4 pb-2 pt-3"><h2 id="latest" className="text-[14px] font-semibold">Latest payments</h2><Link href="/app/payments" className="inline-flex min-h-6 items-center text-[12.5px] font-medium text-blue-ink hover:underline">All payments</Link></div>
        {!payments.data ? <Rows n={5} /> : payments.data.items.length === 0 ? <Empty title="No payments yet" line="Payments appear here from the moment you add an account." /> : <ul className="divide-y divide-line border-t border-line">{payments.data.items.map((p) => <PaymentLine key={p.id} p={p} />)}</ul>}
      </section>
    </>
  );
}

function PaymentLine({ p }: { p: Payment }) {
  const o = OUTCOME[p.outcome];
  return (
    <li>
      <Link href={`/app/payments?open=${p.id}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 px-4 py-2 hover:bg-hover md:grid-cols-[auto_1.4fr_1fr_1fr_auto]">
        <Tile icon={outcomeIcon(p.outcome)} tone={o.tone} />
        <span className="min-w-0"><span className="block truncate text-[13px] font-medium">{p.order?.label ?? p.order?.id ?? 'No matching order'}</span><span className="block truncate text-[12px] text-faint">{p.order ? p.order.id : p.from ? `From ${short(p.from)}` : ''}</span></span>
        <span className="max-md:hidden"><Status tone={o.tone}>{o.label}</Status></span>
        <span className="truncate text-[12.5px] text-faint max-md:hidden">{p.accountLabel}</span>
        <span className="num text-right"><span className={`block text-[13px] font-medium ${p.successful ? '' : 'text-faint'}`}>{money(p.receivedAmount)} <span className="font-normal text-faint">{assetCode(p.assetKey)}</span></span><span className="block text-[12px] text-faint">{dayTime(p.closedAt)}</span></span>
      </Link>
    </li>
  );
}

function Stat({ icon: Icon, tint, label, value, unit, line, href, children, bad, alert }: { icon: LucideIcon; tint: string; label: string; value: string; unit: string; line: string; href: string; children: React.ReactNode; bad?: boolean; alert?: boolean }) {
  return (
    <Link href={href} className="card group flex min-w-0 flex-col p-3 transition-colors sm:p-4 hover:bg-hover">
      <span className="flex items-center gap-2 text-[13px] text-soft"><Icon size={15} style={{ color: tint }} aria-hidden="true" />{label}<ArrowUpRight size={14} className="ml-auto text-faint opacity-0 transition-opacity group-hover:opacity-100" aria-hidden="true" /></span>
      <span className="num mt-2 text-[20px] font-semibold leading-7 tracking-[-0.035em] sm:mt-2.5 sm:text-[26px] sm:leading-8">{value} <span className="text-[13px] font-medium tracking-normal text-faint">{unit}</span></span>
      <span className={`num text-[12.5px] ${bad ? 'text-bad-ink' : alert ? 'text-review-ink' : 'text-faint'}`}>{line}</span>
      <span className="mt-3 block max-sm:hidden">{children}</span>
    </Link>
  );
}

function Start({ hasAccount, onNew }: { hasAccount: boolean; onNew: () => void }) {
  const steps = [
    { done: hasAccount, title: 'Add the account your customers will pay', line: 'Its public address. It starts with G.', action: <Link href="/app/accounts?add=1" className="btn btn-primary">Add account</Link> },
    { done: false, title: 'Create an order', line: 'Choose the amount and the asset.', action: hasAccount ? <button className="btn btn-primary" onClick={onNew}>New order</button> : null },
    { done: false, title: 'Send the payment link', line: 'Settlr watches for the payment and checks it.', action: null },
  ];
  return (
    <>
      <PageHead title="Overview" line="Three steps to your first checked payment." />
      <ol className="card max-w-2xl divide-y divide-line">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-wrap items-center gap-3.5 p-4">
            <span className={`num grid size-7 place-items-center rounded-full text-[12.5px] font-semibold ${s.done ? 'bg-paid-wash text-paid-ink' : 'bg-sunk text-soft'}`} aria-hidden="true">{s.done ? <Check size={14} /> : i + 1}</span>
            <div className="min-w-0 flex-1"><p className="font-medium"><span className="sr-only">Step {i + 1}{s.done ? ', done' : ''}: </span>{s.title}</p><p className="text-[13px] text-faint">{s.line}</p></div>
            {!s.done && s.action}
          </li>
        ))}
      </ol>
    </>
  );
}
