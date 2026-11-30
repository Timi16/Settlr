'use client';
import { Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useFilters } from '@/components/list';
import { PageHead } from '@/components/shell';
import { CopyButton, Empty, ErrorLine, LoadError, Modal, Rows, Status, useToast } from '@/components/ui';
import { call, refreshAll, useLive, type Account, type AccountAsset } from '@/lib/api';
import { ago, assetCode, assetIssuer, plural, short } from '@/lib/format';
import { explain } from '@/lib/words';

export default function AccountsPage() {
  const f = useFilters();
  const { data, error, mutate } = useLive<Account[]>('/accounts');
  const adding = f.get('add') === '1';
  const button = <button className="btn btn-quiet" onClick={() => f.set({ add: '1' })}><Plus size={16} aria-hidden="true" /> Add account</button>;
  return (
    <>
      <PageHead title="Accounts" line="The Stellar accounts Settlr watches for you. It only ever reads them.">{button}</PageHead>
      {error && !data ? <LoadError error={error} retry={() => mutate()} /> : !data ? <Rows n={4} /> : data.length === 0 ? <div className="card"><Empty title="No accounts yet" line="Add the public address of your Stellar account. It starts with G." action={button} /></div> : <div className="grid gap-2.5 xl:grid-cols-2">{data.map((a) => <AccountCard key={a.id} a={a} />)}</div>}
      <AddAccount open={adding} onClose={() => f.set({ add: undefined })} />
    </>
  );
}

function AccountCard({ a }: { a: Account }) {
  const toast = useToast();
  const live = !a.archived && !a.networkReset;
  const assets = useLive<AccountAsset[]>(live ? `/accounts/${a.id}/assets` : null, { refreshInterval: 0 });
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const [bad, setBad] = useState<string | null>(null);
  return (
    <section className={`card p-4 ${live ? '' : '!bg-sunk'}`} aria-label={a.label}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-[14px] font-semibold">{a.label}</h2><Status tone={!live ? 'off' : a.syncProblem ? 'review' : 'paid'}>{a.networkReset ? 'Before the reset' : a.archived ? 'Not watched' : a.syncProblem ? 'Checking problem' : 'Watching'}</Status></div>
      <p className="mt-1 break-all font-mono text-[12px] leading-relaxed text-faint">{a.address}</p>
      <p className="num mt-2 text-[12.5px] text-faint">{a.lastSyncedAt ? `Last checked ${ago(a.lastSyncedAt)}` : 'Not checked yet'}{a.unreadableRecords > 0 && ` · ${plural(a.unreadableRecords, 'unreadable record')}`}</p>
      {live && <p className="mt-2 flex flex-wrap gap-1.5">{assets.data?.filter((x) => x.canReceive).map((x) => <span key={x.assetKey} className="rounded-md bg-sunk px-1.5 text-[12px] leading-5" title={assetIssuer(x.assetKey) ?? undefined}>{assetCode(x.assetKey)}{assetIssuer(x.assetKey) && <span className="font-mono text-[11.5px] text-faint"> {short(assetIssuer(x.assetKey)!)}</span>}</span>)}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {live && <button className="btn btn-quiet" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            const r = await call<{ status: string; recorded: number }>(`/accounts/${a.id}/sync`, {});
            toast(r.status === 'stale' ? 'A check is already running. The result will appear here.' : r.recorded ? `Checked. ${plural(r.recorded, 'new payment')}.` : 'Checked. No new payments.', 'wait');
            await refreshAll();
          } catch (e) { toast(explain(e), 'bad'); } finally { setBusy(false); }
        }}>{busy ? 'Checking' : 'Check now'}</button>}
        <CopyButton value={a.address} label="Copy address" done="Address copied" />
        {live && <button className="btn btn-bare" onClick={() => { setBad(null); setAsk(true); }}>Stop watching</button>}
      </div>
      <Modal open={ask} onClose={() => setAsk(false)} title={`Stop watching ${a.label}?`}>
        <p className="text-[13px] text-soft">Payments to it will no longer be recorded. Past orders and payments stay here. If you add the same address again, Settlr picks up from where it stopped.</p>
        {bad && <ErrorLine>{bad}</ErrorLine>}
        <div className="mt-5 flex justify-end gap-2"><button className="btn btn-quiet" onClick={() => setAsk(false)}>Keep watching</button><button className="btn btn-primary" onClick={async () => { try { await call(`/accounts/${a.id}/archive`, {}); setAsk(false); toast(`Settlr has stopped watching ${a.label}.`, 'off'); await refreshAll(); } catch (e) { setBad(explain(e)); } }}>Stop watching</button></div>
      </Modal>
    </section>
  );
}

function AddAccount({ open, onClose }: { open: boolean; onClose: () => void }) {
  return <Modal open={open} onClose={onClose} title="Add an account"><AddForm onClose={onClose} /></Modal>;
}

function AddForm({ onClose }: { onClose: () => void }) {
  const id = useId();
  const toast = useToast();
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Caught here so a secret key never leaves the browser.
  const secret = /S[A-Z2-7]{55}/.test(address.replace(/\s+/g, '').toUpperCase()) && !/^G/i.test(address.trim());
  return (
    <form noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (secret) return;
      if (!address.trim()) return setError('Enter a Stellar account address. It starts with G.');
      if (!label.trim()) return setError('Give this account a name.');
      setBusy(true);
      setError(null);
      try {
        await call('/accounts', { address: address.trim(), label: label.trim() });
        toast('Account added. Settlr is watching it now.');
        await refreshAll();
        onClose();
      } catch (err) { setError(explain(err)); } finally { setBusy(false); }
    }}>
      <label className="label" htmlFor={`${id}-a`}>Public address</label>
      <input id={`${id}-a`} className="field font-mono !text-[13.5px]" autoComplete="off" spellCheck={false} value={address} onChange={(e) => setAddress(e.target.value)} aria-invalid={secret || undefined} data-autofocus />
      <p className="help">Starts with G. This is the address your customers pay.</p>
      {secret ? (
        <div className="mt-3 rounded-lg bg-bad-wash p-3.5 text-[13px] text-bad-ink" role="alert">
          <p className="font-semibold">That is a secret key</p>
          <p className="mt-1">Settlr never needs it, and it has not been sent or saved. Anyone who has this key can take what is in the account. If you have pasted it anywhere else, move your money to a new account.</p>
          <button type="button" className="btn btn-quiet mt-3" onClick={() => setAddress('')}>Clear the field</button>
        </div>
      ) : (
        <>
          <label className="label mt-4" htmlFor={`${id}-l`}>Name</label>
          <input id={`${id}-l`} className="field" maxLength={60} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Shop account" />
          <p className="help">For your own use. Settlr watches payments from now on; earlier ones are not included.</p>
          {error && <ErrorLine>{error}</ErrorLine>}
          <div className="mt-6 flex justify-end gap-2"><button type="button" className="btn btn-quiet" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Adding' : 'Add account'}</button></div>
        </>
      )}
    </form>
  );
}
