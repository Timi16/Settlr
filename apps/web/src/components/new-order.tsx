'use client';
import Link from 'next/link';
import { useEffect, useId, useMemo, useState } from 'react';
import { call, refreshAll, useLive, type Account, type AccountAsset, type OrderDetail } from '@/lib/api';
import { assetCode, assetIssuer, money, short } from '@/lib/format';
import { explain } from '@/lib/words';
import { CopyButton, ErrorLine, Modal, useToast } from './ui';

export type Prefill = { amount?: string; assetKey?: string; accountId?: string; label?: string };

export function NewOrder({ prefill, onClose }: { prefill: Prefill | null; onClose: () => void }) {
  const open = prefill !== null;
  const toast = useToast();
  const [made, setMade] = useState<OrderDetail | null>(null);
  useEffect(() => { if (open) setMade(null); }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={made ? 'Order created' : 'New order'}>
      {made ? <Made order={made} onClose={onClose} /> : <Form prefill={prefill ?? {}} onMade={(o) => { setMade(o); toast('Order created.'); refreshAll(); }} onClose={onClose} />}
    </Modal>
  );
}

function Form({ prefill, onMade, onClose }: { prefill: Prefill; onMade: (o: OrderDetail) => void; onClose: () => void }) {
  const id = useId();
  const accounts = useLive<Account[]>('/accounts', { refreshInterval: 0 });
  const usable = (accounts.data ?? []).filter((a) => !a.archived && !a.networkReset);
  const [accountId, setAccountId] = useState(prefill.accountId ?? '');
  const chosen = accountId || usable[0]?.id || '';
  const assets = useLive<AccountAsset[]>(chosen ? `/accounts/${chosen}/assets` : null, { refreshInterval: 0 });
  const list = (assets.data ?? []).filter((a) => a.canReceive).sort((a, b) => Number(a.assetKey === 'XLM') - Number(b.assetKey === 'XLM'));
  const [assetKey, setAssetKey] = useState(prefill.assetKey ?? '');
  const asset = list.some((a) => a.assetKey === assetKey) ? assetKey : list[0]?.assetKey ?? '';
  const [amount, setAmount] = useState(prefill.amount ?? '');
  const [label, setLabel] = useState(prefill.label ?? '');
  const [due, setDue] = useState('');
  // Same terms, same key: sending twice cannot make two orders. Changing a field makes it a new request.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const key = useMemo(() => crypto.randomUUID(), [chosen, asset, amount, label, due]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (accounts.data && usable.length === 0) {
    return (
      <div>
        <p className="mb-5 text-[13px] text-faint">An order needs an account to be paid into.</p>
        <Link href="/app/accounts?add=1" className="btn btn-primary" onClick={onClose}>Add account</Link>
      </div>
    );
  }
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (/[,\s]/.test(amount.trim())) return setError('Use digits and a point only, such as 1000.50.');
        if (!/^\d+(\.\d{1,7})?$/.test(amount.trim()) || !/[1-9]/.test(amount)) return setError('Enter an amount above zero, with no more than 7 decimal places.');
        if (!asset) return setError('Choose an asset.');
        setBusy(true);
        setError(null);
        try {
          onMade(await call<OrderDetail>('/orders', {
            accountId: chosen, assetKey: asset, amount: amount.trim(),
            ...(label.trim() ? { label: label.trim() } : {}),
            // The end of the chosen day, where the merchant is.
            ...(due ? { dueAt: new Date(`${due}T23:59:59`).toISOString() } : {}),
          }, { key }));
        } catch (err) {
          setError(explain(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="mb-4 text-[13px] text-faint">Your customer must send exactly this amount, in one payment.</p>
      <div className="grid gap-4">
        <div className="grid grid-cols-[1fr_130px] gap-3">
          <div>
            <label className="label" htmlFor={`${id}-a`}>Amount</label>
            <input id={`${id}-a`} className="field num" inputMode="decimal" autoComplete="off" placeholder="0.00" value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!error} aria-describedby={error ? `${id}-e` : undefined} data-autofocus />
          </div>
          <div>
            <label className="label" htmlFor={`${id}-s`}>Asset</label>
            <select id={`${id}-s`} className="field" value={asset} onChange={(e) => setAssetKey(e.target.value)} disabled={!assets.data}>
              {!assets.data && <option>Loading</option>}
              {assets.data && list.length === 0 && <option value="">None</option>}
              {list.map((a) => <option key={a.assetKey} value={a.assetKey}>{assetCode(a.assetKey)}{list.filter((x) => assetCode(x.assetKey) === assetCode(a.assetKey)).length > 1 && assetIssuer(a.assetKey) ? ` (${short(assetIssuer(a.assetKey)!)})` : ''}</option>)}
            </select>
          </div>
          <p className="help col-span-2 !mt-[-6px]">
            {asset && assetIssuer(asset) ? <>Only {assetCode(asset)} issued by <span className="font-mono">{short(assetIssuer(asset)!)}</span>{list.find((a) => a.assetKey === asset)?.circleUsdc ? ' (Circle)' : ''} will match. Assets can share a name.</> : 'The amount must arrive exactly, up to 7 decimal places.'}
          </p>
        </div>
        <div>
          <label className="label" htmlFor={`${id}-l`}>Label <span className="font-normal text-faint">(optional)</span></label>
          <input id={`${id}-l`} className="field" maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Two yards of lace" />
          <p className="help">Your customer sees this on the payment page.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor={`${id}-r`}>Receiving account</label>
            <select id={`${id}-r`} className="field" value={chosen} onChange={(e) => setAccountId(e.target.value)}>{usable.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}</select>
          </div>
          <div>
            <label className="label" htmlFor={`${id}-d`}>Due date <span className="font-normal text-faint">(optional)</span></label>
            <input id={`${id}-d`} type="date" className="field" value={due} min={new Date().toLocaleDateString('en-CA')} onChange={(e) => setDue(e.target.value)} />
          </div>
        </div>
      </div>
      <div id={`${id}-e`}>{(error || assets.error || accounts.error) && <ErrorLine>{error ?? explain(assets.error ?? accounts.error)}</ErrorLine>}</div>
      <div className="mt-6 flex justify-end gap-2">
        <button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" disabled={busy || !assets.data}>{busy ? 'Creating order' : 'Create order'}</button>
      </div>
    </form>
  );
}

function Made({ order, onClose }: { order: OrderDetail; onClose: () => void }) {
  return (
    <div>
      <p className="text-[13px] text-faint">Send this link to your customer. It includes the reference they need.</p>
      <div className="my-4 rounded-lg bg-sunk p-4">
        <p className="num text-[24px] font-semibold tracking-tight">{money(order.expectedAmount)} <span className="text-[16px] font-medium text-soft">{assetCode(order.assetKey)}</span></p>
        <p className="text-[14px] text-soft">{order.label ?? order.id}</p>
        <p className="mt-3 break-all rounded-lg border border-line bg-panel px-3 py-2 font-mono text-[12.5px]">{order.payUrl}</p>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Link href={`/app/orders/${order.id}`} className="btn btn-quiet" onClick={onClose}>View order</Link>
        <CopyButton value={order.payUrl} label="Copy payment link" done="Payment link copied" className="btn btn-primary" />
      </div>
    </div>
  );
}
