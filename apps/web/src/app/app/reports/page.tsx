'use client';
import { CheckCircle2, TriangleAlert } from 'lucide-react';
import { useFilters, Tabs } from '@/components/list';
import { Split } from '@/components/charts';
import { PageHead } from '@/components/shell';
import { Empty, LoadError, Rows } from '@/components/ui';
import { useLive, type AssetReport, type Reconciliation } from '@/lib/api';
import { assetCode, assetIssuer, isZero, money, percent, plural, short } from '@/lib/format';
import { OUTCOME } from '@/lib/words';

const PERIODS = [{ id: 'today', label: 'Today' }, { id: '7', label: '7 days' }, { id: '30', label: '30 days' }, { id: 'month', label: 'This month' }, { id: 'all', label: 'All time' }, { id: 'custom', label: 'Choose dates' }];
const iso = (d: Date) => d.toISOString();
function range(id: string, from: string, to: string): { from?: string; to?: string } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (id === 'today') return { from: iso(start) };
  if (id === '7' || id === '30') { start.setDate(start.getDate() - Number(id) + 1); return { from: iso(start) }; }
  if (id === 'month') { start.setDate(1); return { from: iso(start) }; }
  if (id === 'custom') {
    const end = to ? new Date(`${to}T00:00:00`) : null;
    end?.setDate(end.getDate() + 1);
    return { ...(from ? { from: iso(new Date(`${from}T00:00:00`)) } : {}), ...(end ? { to: iso(end) } : {}) };
  }
  return {};
}

export default function ReportsPage() {
  const f = useFilters();
  const period = f.get('period') || 'all';
  const r = range(period, f.get('start'), f.get('end'));
  const query = new URLSearchParams(r as Record<string, string>);
  const { data, error, mutate } = useLive<Reconciliation>(`/reports/reconciliation?${query}`);
  const tz = typeof window === 'undefined' ? '' : Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <>
      <PageHead title="Reports" line="Every payment that arrived, sorted by result.">
        <a className="btn btn-quiet" href={`/api/exports/orders.csv?${query}`} download>Orders CSV</a>
        <a className="btn btn-quiet" href={`/api/exports/transactions.csv?${query}`} download>Payments CSV</a>
      </PageHead>
      <div className="card mb-2.5 flex flex-wrap items-center gap-3 px-2">
        <Tabs label="Period" items={PERIODS} active={period} onPick={(id) => f.set({ period: id === 'all' ? undefined : id, ...(id === 'custom' ? {} : { start: undefined, end: undefined }) })} />
        {period === 'custom' && (
          <div className="flex gap-2">
            <label className="flex items-center gap-2 py-1.5 text-[12.5px] text-faint">From<input type="date" className="field" value={f.get('start')} max={f.get('end') || undefined} onChange={(e) => f.set({ start: e.target.value || undefined })} /></label>
            <label className="flex items-center gap-2 py-1.5 text-[12.5px] text-faint">To<input type="date" className="field" value={f.get('end')} min={f.get('start') || undefined} onChange={(e) => f.set({ end: e.target.value || undefined })} /></label>
          </div>
        )}
        {tz && <p className="px-2 text-[12.5px] text-faint sm:ml-auto">Days in {tz.replace('_', ' ')} time</p>}
      </div>
      {error && !data ? <LoadError error={error} retry={() => mutate()} /> : !data ? <Rows /> : data.assets.length === 0 ? <div className="card"><Empty title="No figures for this period" line="Choose other dates, or wait for a payment." /></div> : (
        <>
          <p className={`card mb-2.5 flex items-start gap-2.5 px-4 py-3 text-[13px] ${data.balanced ? '' : '!bg-bad-wash text-bad-ink'}`}>
            {data.balanced ? <><CheckCircle2 size={16} className="mt-px shrink-0 text-paid" aria-hidden="true" /> It adds up. Every payment that arrived is in exactly one group, and matched payments equal the orders they paid.</> : <><TriangleAlert size={16} className="mt-px shrink-0" aria-hidden="true" /> These figures do not agree. This is a fault in Settlr. Do not rely on this report until it is fixed.</>}
          </p>
          <div className="space-y-2.5">{[...data.assets].sort((x, y) => y.orders.count - x.orders.count).map((a) => <AssetCard key={a.assetKey} a={a} />)}</div>
          <p className="mt-4 text-[13.5px] text-faint">Each asset is reported separately. They are never added together.</p>
        </>
      )}
    </>
  );
}

function AssetCard({ a }: { a: AssetReport }) {
  const issuer = assetIssuer(a.assetKey);
  const dismissed = a.buckets.filter((b) => !isZero(b.dismissed));
  return (
    <section className="card overflow-hidden" aria-label={assetCode(a.assetKey)}>
      <div className="flex flex-wrap items-baseline gap-x-3 px-4 pt-3.5"><h2 className="text-[15px] font-semibold">{assetCode(a.assetKey)}</h2>{issuer && <span className="font-mono text-[12.5px] text-faint" title={issuer}>issued by {short(issuer)}</span>}</div>
      {a.buckets.length > 0 && <div className="px-4 pt-3"><Split parts={a.buckets.map((b) => ({ label: OUTCOME[b.outcome].label, value: percent(b.amount, a.received), color: b.outcome === 'verified' ? 'var(--paid)' : 'var(--review)' }))} /></div>}
      <div className="grid gap-x-10 gap-y-4 p-4 pt-2 lg:grid-cols-[1.5fr_1fr]">
        <table className="w-full text-[13px]">
          <caption className="sr-only">Payments received in {assetCode(a.assetKey)} by result</caption>
          <thead className="text-left text-[12px] text-faint"><tr><th className="pb-1.5 font-medium">Result</th><th className="pb-1.5 text-right font-medium">Payments</th><th className="pb-1.5 text-right font-medium">Amount</th></tr></thead>
          <tbody className="num divide-y divide-line border-y border-line">
            {a.buckets.map((b) => (
              <tr key={b.outcome}>
                <td className="py-[7px]"><span className="flex items-center gap-2"><span className={`size-2 rounded-[2px] ${b.outcome === 'verified' ? 'bg-paid' : 'bg-review'}`} aria-hidden="true" />{OUTCOME[b.outcome].label}</span><span className="mt-1 block h-1 rounded-full bg-sunk" aria-hidden="true"><span className={`block h-full rounded-full ${b.outcome === 'verified' ? 'bg-paid' : 'bg-review'}`} style={{ width: `${Math.max(1, percent(b.amount, a.received))}%` }} /></span></td>
                <td className="text-right">{b.count}</td><td className="text-right">{money(b.amount)}</td>
              </tr>
            ))}
            {a.buckets.length === 0 && <tr><td className="py-3 text-faint" colSpan={3}>Nothing arrived in this asset.</td></tr>}
          </tbody>
          <tfoot className="num font-semibold"><tr><td className="pt-2.5">Total received</td><td className="pt-2.5 text-right">{a.buckets.reduce((n, b) => n + b.count, 0)}</td><td className="pt-2.5 text-right">{money(a.received)}</td></tr></tfoot>
        </table>
        <dl className="h-fit space-y-2 text-[13px]">
          <Line label={`Asked for, ${plural(a.orders.count, 'order')}`} value={money(a.orders.expected)} />
          <Line label="Matched" value={money(a.verified)} />
          <Line label="On open orders" value={money(a.orders.outstanding)} />
          <Line label="Closed by you, not paid" value={money(a.orders.closedWithException)} />
          {a.failedCount > 0 && <Line label="Failed, nothing arrived" value={String(a.failedCount)} />}
          {dismissed.length > 0 && <p className="border-t border-line pt-2.5 text-[13.5px] text-soft">Dismissed payments stay in the totals: {dismissed.map((b) => `${OUTCOME[b.outcome].label.toLowerCase()} ${money(b.dismissed)}`).join(', ')}.</p>}
        </dl>
      </div>
    </section>
  );
}
const Line = ({ label, value }: { label: string; value: string }) => <div className="flex justify-between gap-4"><dt className="text-soft">{label}</dt><dd className="num font-medium">{value}</dd></div>;
