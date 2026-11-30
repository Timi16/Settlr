'use client';
import { AlertTriangle, Check, Minus, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { CheckResult, Outcome, Payment } from '@/lib/api';
import { assetCode, dayTime, isZero, money, short } from '@/lib/format';
import { CHECKS, OUTCOME, outcomeSentence } from '@/lib/words';
import { ProofLink, Status, Tile } from './ui';

export const outcomeIcon = (o: Outcome): LucideIcon => (o === 'verified' ? Check : o === 'failed' ? X : AlertTriangle);

/** Failures first, spelled out. What passed is listed compactly below. */
export function CheckList({ checks }: { checks: CheckResult[] }) {
  const passed = checks.filter((c) => c.result === 'pass');
  const rest = checks.filter((c) => c.result !== 'pass');
  return (
    <div>
      <p className="mb-2 flex items-center justify-between text-[13px]"><span className="font-medium">Checks</span><span className="num text-faint">{passed.length} of {checks.length} passed</span></p>
      <div className="flex gap-1" aria-hidden="true">{checks.map((c) => <span key={c.name} className="h-1 flex-1 rounded-full" style={{ background: c.result === 'pass' ? 'var(--paid)' : c.result === 'fail' ? 'var(--review)' : 'var(--sunk)' }} />)}</div>
      <ul className="mt-3 space-y-2">
        {rest.map((c) => {
          const fail = c.result === 'fail';
          const Icon = fail ? X : Minus;
          return <li key={c.name} className="flex items-start gap-2.5 text-[13px]"><span className={`mt-px grid size-[18px] shrink-0 place-items-center rounded-full ${fail ? 'bg-review-wash text-review-ink' : 'bg-sunk text-faint'}`}><Icon size={11} strokeWidth={2.8} aria-hidden="true" /></span><span><span className={fail ? 'font-medium' : 'text-faint'}>{CHECKS[c.name]?.label}</span><span className="text-faint">. {fail ? CHECKS[c.name]?.fail : 'Not checked. No order was found.'}</span></span></li>;
        })}
        {passed.map((c) => <li key={c.name} className="flex items-start gap-2.5 text-[13px]"><span className="mt-px grid size-[18px] shrink-0 place-items-center rounded-full bg-paid-wash text-paid-ink"><Check size={11} strokeWidth={2.8} aria-hidden="true" /></span><span><span className="text-soft">{CHECKS[c.name]?.label}</span><span className="text-faint">. {CHECKS[c.name]?.pass}</span></span></li>)}
      </ul>
    </div>
  );
}

/** One payment: what happened, how much, when, from whom, where is the proof. */
export function PaymentSummary({ p, showOrder = true }: { p: Payment; showOrder?: boolean }) {
  const o = OUTCOME[p.outcome];
  const code = assetCode(p.assetKey);
  const row = (label: string, value: React.ReactNode) => <div className="flex items-baseline justify-between gap-4 py-[7px]"><dt className="text-faint">{label}</dt><dd className="min-w-0 text-right">{value}</dd></div>;
  return (
    <div>
      <div className="flex items-start gap-3">
        <Tile icon={outcomeIcon(p.outcome)} tone={o.tone} size={36} />
        <div className="min-w-0 flex-1">
          <p className={`num text-[22px] font-semibold leading-7 tracking-[-0.03em] ${p.successful ? '' : 'text-faint'}`}>{money(p.receivedAmount)} <span className="text-[13px] font-medium tracking-normal text-faint">{code}</span></p>
          <p className="text-[13px] text-soft">{outcomeSentence(p)}</p>
        </div>
        <div className="flex flex-col items-end gap-1"><Status tone={o.tone}>{o.label}</Status>{p.dismissed && <Status tone="off">Dismissed</Status>}</div>
      </div>
      <dl className="mt-3 divide-y divide-line rounded-lg border border-line px-3 text-[13px]">
        {showOrder && row('Order', p.order ? <Link className="text-blue-ink underline-offset-4 hover:underline" href={`/app/orders/${p.order.id}`}>{p.order.label ?? p.order.id}</Link> : <span className="text-faint">None</span>)}
        {p.outcome === 'wrong_account' && p.order && row('Expected in', p.order.accountLabel)}
        {row(p.successful ? 'Arrived in' : 'Sent to', <span title={p.to}>{p.accountLabel}</span>)}
        {p.order && p.difference && !isZero(p.difference) && row('Difference', <span className="num">{money(p.difference)} {code}</span>)}
        {!p.successful && row('Tried to send', <span className="num">{money(p.attemptedAmount)} {code}</span>)}
        {row('Reference', p.memo ? <span className="break-all font-mono text-[12.5px]">{p.memo}</span> : <span className="text-faint">{p.memoType === 'none' ? 'None sent' : 'Not readable text'}</span>)}
        {p.order && row('Found by', p.order.linkedBy === 'reference' ? (p.matchMethod === 'normalized' ? 'Reference, after fixing spaces or capitals' : 'Reference') : 'You linked it')}
        {p.from && row('From', <span className="font-mono text-[12.5px]" title={p.from}>{short(p.from)}</span>)}
        {row('When', <span className="num">{dayTime(p.closedAt)}</span>)}
        {row('Proof', <ProofLink href={`/api/transactions/${p.id}/proof`} />)}
      </dl>
    </div>
  );
}
