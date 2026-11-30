'use client';
import { AlertTriangle, Check, Minus, X } from 'lucide-react';
import { useState } from 'react';
import { CHECKS } from '@/lib/words';

type Case = { id: string; name: string; from: string; sent: string; asset: string; memo: string; fail: string[]; skip?: string[]; result: string; order: string; tone: 'paid' | 'review' | 'bad' };
const ORDER = ['tx_successful', 'type_supported', 'reference_found', 'account_match', 'single_transfer', 'order_open', 'asset_match', 'not_already_paid', 'amount_match'];
const REF = 'STL-7K3QM9XW4';
const CASES: Case[] = [
  { id: 'exact', name: 'Exact', from: 'GDHOT…C6U2H', sent: '48.00', asset: 'USDC', memo: REF, fail: [], result: 'Matched', order: 'The order is now Paid.', tone: 'paid' },
  { id: 'under', name: 'Three short', from: 'GBNSC…S3JZK', sent: '45.00', asset: 'USDC', memo: REF, fail: ['amount_match'], result: 'Underpaid', order: 'On hold. 3.00 short.', tone: 'review' },
  { id: 'asset', name: 'Look-alike USDC', from: 'GCCAR…7XD7B', sent: '48.00', asset: 'USDC', memo: REF, fail: ['asset_match'], result: 'Wrong asset', order: 'On hold. Same name, different issuer.', tone: 'review' },
  { id: 'memo', name: 'No reference', from: 'GA4UN…M6FJV', sent: '48.00', asset: 'USDC', memo: 'None', fail: ['reference_found'], skip: ['account_match', 'order_open', 'asset_match', 'not_already_paid', 'amount_match'], result: 'No matching order', order: 'The order stays Waiting. The payment goes to Review.', tone: 'review' },
  { id: 'twice', name: 'Sent twice', from: 'GDHOT…C6U2H', sent: '48.00', asset: 'USDC', memo: REF, fail: ['not_already_paid'], result: 'Extra payment', order: 'The order stays Paid. The extra goes to Review.', tone: 'review' },
  { id: 'failed', name: 'Failed', from: 'GBNSC…S3JZK', sent: '48.00', asset: 'USDC', memo: REF, fail: ['tx_successful'], result: 'Failed', order: 'Nothing arrived. The order stays Waiting.', tone: 'bad' },
];
const WASH = { paid: 'bg-paid-wash text-paid-ink', review: 'bg-review-wash text-review-ink', bad: 'bg-bad-wash text-bad-ink' };
const ICON = { paid: Check, review: AlertTriangle, bad: X };

/** The real rules, on sample payments. */
export function Checker() {
  const [id, setId] = useState('asset');
  const c = CASES.find((x) => x.id === id)!;
  const Icon = ICON[c.tone];
  const passed = ORDER.filter((n) => !c.fail.includes(n) && !c.skip?.includes(n)).length;
  return (
    <div className="grid overflow-hidden rounded-2xl border border-line bg-panel lg:grid-cols-[380px_1fr]">
      <div className="border-line lg:border-r">
        <p className="flex items-center justify-between border-b border-line px-5 py-3 text-[13px]"><span className="font-medium">Order for 48.00 USDC</span><span className="text-faint">Sample payments</span></p>
        <ul role="group" aria-label="Choose a sample payment" className="max-lg:flex max-lg:overflow-x-auto">
          {CASES.map((x) => {
            const I = ICON[x.tone];
            const on = x.id === id;
            return (
              <li key={x.id} className="shrink-0 border-line lg:border-b lg:last:border-0">
                <button type="button" aria-pressed={on} onClick={() => setId(x.id)} className={`flex w-full items-center gap-3 px-5 py-3 text-left ${on ? 'bg-sunk' : 'hover:bg-hover'}`}>
                  <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${WASH[x.tone]}`}><I size={15} aria-hidden="true" /></span>
                  <span className="min-w-0 flex-1"><span className="block whitespace-nowrap text-[14px] font-medium">{x.name}</span><span className="block font-mono text-[12px] text-faint">{x.from}</span></span>
                  <span className="num text-[14px] max-lg:hidden">{x.sent} <span className="text-[12px] text-faint">{x.asset}</span></span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className="p-5 sm:p-8">
        <div className="flex flex-wrap items-start gap-4">
          <span className={`grid size-11 place-items-center rounded-xl ${WASH[c.tone]}`}><Icon size={20} aria-hidden="true" /></span>
          <div className="min-w-0 flex-1" role="status"><p className="text-[22px] font-semibold tracking-[-0.03em]">{c.result}</p><p className="text-[15px] text-soft">{c.order}</p></div>
          <p className="text-right text-[13px] text-faint">Reference<span className={`block text-[13px] text-ink ${c.memo === 'None' ? '' : 'font-mono'}`}>{c.memo}</span></p>
        </div>
        <div className="mt-6 flex items-center gap-4"><div className="flex flex-1 gap-1" aria-hidden="true">{ORDER.map((n) => <span key={n} className="h-1.5 flex-1 rounded-full transition-colors duration-300" style={{ background: c.fail.includes(n) ? 'var(--review)' : c.skip?.includes(n) ? 'var(--sunk)' : 'var(--paid)' }} />)}</div><span className="num text-[13px] text-faint">{passed} of 9</span></div>
        <ol className="mt-6 grid gap-x-8 gap-y-3 sm:grid-flow-col sm:grid-cols-2 sm:grid-rows-5">
          {ORDER.map((name) => {
            const state = c.fail.includes(name) ? 'fail' : c.skip?.includes(name) ? 'skip' : 'pass';
            const w = CHECKS[name]!;
            const I = state === 'pass' ? Check : state === 'fail' ? X : Minus;
            return (
              <li key={name} className="flex items-start gap-3">
                <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${state === 'pass' ? 'bg-paid-wash text-paid-ink' : state === 'fail' ? 'bg-review-wash text-review-ink' : 'bg-sunk text-faint'}`}><I size={12} strokeWidth={2.8} aria-hidden="true" /></span>
                <p className="text-[14px] leading-snug"><span className={state === 'fail' ? 'font-medium' : 'text-soft'}>{w.label}</span><span className="block text-[13px] text-faint">{state === 'pass' ? w.pass : state === 'fail' ? w.fail : 'Not checked. No order was found.'}</span></p>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
