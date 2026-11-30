'use client';
import { Search } from 'lucide-react';
import { useState } from 'react';
import { call, refreshAll, useLive, type Order, type OrderStatus, type Page, type Payment, type Suggestion } from '@/lib/api';
import { assetCode, money } from '@/lib/format';
import { nextStep } from '@/lib/words';
import { useNewOrder } from './shell';
import { Modal, NoteDialog, useToast } from './ui';

const REASONS: Record<string, string> = { similar_reference: 'Close reference', same_account_asset_amount: 'Same account and amount' };

/** The advice and the buttons for it, together. Nothing here can make an order Paid. */
export function NextStep({ p, status, onClose }: { p: Payment; status?: OrderStatus; onClose?: () => void }) {
  const toast = useToast();
  const newOrder = useNewOrder();
  const [dialog, setDialog] = useState<'dismiss' | 'reopen' | 'close' | null>(null);
  const [linking, setLinking] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const open = p.successful && p.outcome !== 'verified' && !p.dismissed;
  const canLink = open && !p.order;
  const undo = p.dismissed || p.order?.linkedBy === 'merchant';
  const suggestions = useLive<Suggestion[]>(canLink ? `/transactions/${p.id}/suggestions` : null);
  const send = async (path: string, body: object, message: string) => { await call(path, body); toast(message); await refreshAll(); };
  if (!open && !undo) return null;
  const held = open && status === 'needs_review' && p.order;
  return (
    <section aria-label="What to do" className="rounded-lg border border-line bg-panel">
      <div className="p-3">
        <p className="text-[13px]"><span className="font-medium">What to do. </span><span className="text-soft">{open ? nextStep(p, status) : 'You have made a decision about this payment.'}</span></p>
        {open && <p className="mt-1 text-[12.5px] text-faint">Nothing here marks an order as Paid. Only a payment that passes every check does.</p>}
      </div>
      {canLink && suggestions.data && suggestions.data.length > 0 && (
        <ul className="border-t border-line">
          {suggestions.data.slice(0, 3).map((s) => (
            <li key={s.orderId} className="flex items-center gap-3 border-b border-line px-3 py-2 last:border-0">
              <div className="min-w-0 flex-1"><p className="truncate text-[13px] font-medium">{s.label ?? s.orderId}</p><p className="num truncate text-[12px] text-faint">{money(s.expectedAmount)} {assetCode(s.assetKey)} · {s.reasons.map((r) => REASONS[r]).join(', ')}</p></div>
              <button className="btn btn-quiet" onClick={() => setLinking(s.orderId)}>Link</button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2 border-t border-line p-3">
        {held && p.outcome === 'underpaid' && p.difference && <button className="btn btn-primary" onClick={() => newOrder({ amount: p.difference!.replace('-', '').replace(/\.?0+$/, ''), assetKey: p.assetKey, accountId: p.accountId, label: p.order!.label ? `${p.order!.label}, balance` : undefined })}>New order for {money(p.difference.replace('-', ''))}</button>}
        {held && <button className={`btn ${p.outcome === 'underpaid' ? 'btn-quiet' : 'btn-primary'}`} onClick={() => setDialog('close')}>Close with a note</button>}
        {canLink && <button className={`btn ${suggestions.data?.length ? 'btn-quiet' : 'btn-primary'}`} onClick={() => setPicking(true)}>Link to an order</button>}
        {open && <button className="btn btn-quiet" onClick={() => setDialog('dismiss')} title="Keeps the money in your totals and takes this off your list">Dismiss</button>}
        {undo && <button className="btn btn-quiet" onClick={() => setDialog('reopen')}>Undo decision</button>}
      </div>
      <PickOrder open={picking} onClose={() => setPicking(false)} onPick={(id) => { setPicking(false); setLinking(id); }} />
      <NoteDialog open={!!linking} onClose={() => setLinking(null)} title={`Link this payment to ${linking}?`} body="A waiting order will move to On hold. Linking does not make it Paid. If the order was closed, it will open again." confirm="Link payment" onSubmit={(note) => send(`/transactions/${p.id}/link`, { orderId: linking, note }, `Payment linked to ${linking}.`)} />
      <NoteDialog open={dialog === 'dismiss'} onClose={() => setDialog(null)} title="Dismiss this payment?" body={`It will leave your review list and stay in your totals.${p.order && status !== 'paid' && status !== 'cancelled' ? ' If nothing else on the order needs review and it has not been paid, the order goes back to Waiting.' : ''}`} confirm="Dismiss payment" onSubmit={(note) => send(`/transactions/${p.id}/dismiss`, { note }, 'Payment dismissed. It stays in your totals.').then(onClose)} />
      <NoteDialog open={dialog === 'reopen'} onClose={() => setDialog(null)} title="Undo this decision?" body="This removes the dismissal and any link you made to an order." confirm="Undo decision" onSubmit={(note) => send(`/transactions/${p.id}/reopen`, { note }, 'Decision undone.')} />
      <NoteDialog open={dialog === 'close'} onClose={() => setDialog(null)} title="Close this order?" body="It will leave your review list and show as Closed by you. It will not count as Paid, and the money received stays in your totals. A correct payment later will still make it Paid." confirm="Close order" onSubmit={(note) => send(`/orders/${p.order!.id}/close`, { note }, 'Order closed.')} />
    </section>
  );
}

function PickOrder({ open, onClose, onPick }: { open: boolean; onClose: () => void; onPick: (id: string) => void }) {
  const [q, setQ] = useState('');
  const list = useLive<Page<Order>>(open ? `/orders?q=${encodeURIComponent(q.trim())}&pageSize=8` : null);
  const items = (list.data?.items ?? []).filter((o) => o.status !== 'cancelled');
  return (
    <Modal open={open} onClose={onClose} title="Link to an order">
      <label className="relative block"><span className="sr-only">Search orders</span><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-faint" aria-hidden="true" /><input type="search" className="field !pl-8" placeholder="Name, order or reference" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} data-autofocus /></label>
      <ul className="mt-3 max-h-72 divide-y divide-line overflow-auto rounded-lg border border-line">
        {items.map((o) => <li key={o.id}><button type="button" className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-hover" onClick={() => onPick(o.id)}><span className="min-w-0 flex-1"><span className="block truncate text-[13px] font-medium">{o.label ?? o.reference}</span><span className="block font-mono text-[11.5px] text-faint">{o.id}</span></span><span className="num text-[13px]">{money(o.expectedAmount)} <span className="text-faint">{assetCode(o.assetKey)}</span></span></button></li>)}
        {list.data && items.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-faint">No order matches.</li>}
      </ul>
    </Modal>
  );
}

export function History({ items }: { items: { action: string; note: string; actor: string; at: string }[] }) {
  if (!items.length) return null;
  const words: Record<string, string> = { linked: 'Linked to an order', dismissed: 'Dismissed', closed_with_exception: 'Closed with a note', reopened: 'Reopened', cancelled: 'Cancelled' };
  return (
    <div>
      <h3 className="mb-2 text-[13px] font-medium">Decisions</h3>
      <ol className="space-y-2.5 border-l border-line pl-3.5">
        {items.map((h) => <li key={h.at + h.action} className="relative text-[13px] before:absolute before:-left-[18px] before:top-[7px] before:size-[7px] before:rounded-full before:bg-line-strong"><span className="font-medium">{words[h.action] ?? h.action}</span> <span className="num text-[12px] text-faint">{new Date(h.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })} · {h.actor === 'system' ? 'Settlr' : 'You'}</span><span className="block break-words text-soft">{h.note}</span></li>)}
      </ol>
    </div>
  );
}
