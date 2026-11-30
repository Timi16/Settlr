'use client';
import { CheckCircle2, CircleSlash, Info, Loader, TriangleAlert, Wallet } from 'lucide-react';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { useLive } from '@/lib/api';
import { markSent, payWithWallet, sentAt, WalletError, walletPresent } from '@/lib/wallet';
import { explain } from '@/lib/words';
import { dayTime, money } from '@/lib/format';
import { Mark } from './logo';
import { CopyButton, ErrorLine, ProofLink, Toaster } from './ui';

type Pay = {
  merchant: string; orderId: string; label: string | null; status: 'pending' | 'paid' | 'needs_review' | 'cancelled'; payable: boolean;
  assetCode: string; assetIssuer: string | null; amount: string; dueAt: string | null; explorerUrl: string | null;
  instructions: { destination: string; memo: string; sep7Uri: string } | null;
};

export function PayView({ token }: { token: string }) {
  const { data: p, error, mutate } = useLive<Pay>(`/pay/${token}`, { refreshInterval: 4000 });
  const missing = error && (error.status === 404 || error.status === 422);
  useEffect(() => { if (p) document.title = `Pay ${p.merchant}`; }, [p]);
  return (
    <Toaster>
      <div data-theme="light" className="min-h-dvh bg-canvas px-3 py-5 text-ink sm:py-10">
        <main className="mx-auto w-full max-w-[460px]">
          {/* Customers are not told about the product's status anywhere else, so this line stays. */}
          <p className="mb-3 flex items-center gap-2 rounded-xl bg-[#fff3d6] px-4 py-2.5 text-[14px] font-medium text-[#6b4700]"><Info size={17} className="shrink-0" aria-hidden="true" />This is a test payment page. Do not send real money.</p>
          {/* One region that always exists, so a change of state is announced once. */}
          <p className="sr-only" role="status">{p ? { pending: p.payable ? 'Waiting for payment' : 'This order can no longer be paid', paid: 'Paid', needs_review: 'Under review', cancelled: 'Order cancelled' }[p.status] : ''}</p>
          <div className="overflow-hidden rounded-2xl border border-line bg-white shadow-[0_1px_3px_rgb(16_20_40/0.06),0_16px_40px_-20px_rgb(16_20_60/0.25)]">
            {!p ? (
              missing ? <State page icon={CircleSlash} title="Payment page not found" line="Check the link, or ask the business to send it again. Do not pay until you have the right page." />
                : error ? <State page icon={TriangleAlert} title="Cannot check right now" line={error.status === 429 ? 'This page was opened too many times. Wait a minute and reload.' : 'We could not reach Settlr. This page will try again. If you have already paid, do not pay again.'} />
                  : <div className="space-y-3 p-6" role="status" aria-label="Loading"><div className="skeleton h-6 w-40" /><div className="skeleton h-12" /><div className="skeleton h-40" /></div>
            ) : (
              <>
                <header className="border-b border-line px-6 pb-5 pt-6">
                  <h1 className="text-[17px] font-semibold">Pay {p.merchant}</h1>
                  <p className="text-[14px] text-soft">{p.label ?? `Order ${p.orderId}`}</p>
                  <p className="num mt-3 text-[40px] font-semibold leading-none tracking-tight">{money(p.amount)} <span className="text-[20px] font-medium text-soft">{p.assetCode}</span></p>
                  {p.dueAt && p.payable && <p className="mt-2 text-[14px] text-soft">{new Date(p.dueAt) < new Date() ? `This was due ${dayTime(p.dueAt)}. You can still pay it.` : `Due ${dayTime(p.dueAt)}`}</p>}
                </header>
                {p.payable && p.instructions ? <Instructions token={token} p={p} i={p.instructions} stale={!!error} refresh={mutate} /> : <Settled p={p} token={token} />}
              </>
            )}
          </div>
          <p className="mt-5 flex items-center justify-center gap-2 text-center text-[13px] text-soft"><Mark size={18} />Settlr checks this payment{p ? ` for ${p.merchant}` : ''}. It never holds your money.</p>
        </main>
      </div>
    </Toaster>
  );
}

function Settled({ p, token }: { p: Pay; token: string }) {
  if (p.status === 'paid') return <State good icon={CheckCircle2} title="Paid" line={`${p.merchant} has received ${money(p.amount)} ${p.assetCode} for this order. Nothing more to pay.`}>{p.explorerUrl && <ProofLink href={`/api/pay/${token}/proof`} />}</State>;
  if (p.status === 'needs_review') return <State icon={TriangleAlert} title="Under review" line={`A payment for this order did not match exactly. ${p.merchant} needs to check it. Please do not pay again. Contact them if you have questions.`} />;
  if (p.status === 'cancelled') return <State icon={CircleSlash} title="Order cancelled" line={`${p.merchant} cancelled this order. Please do not pay it. If you have already paid, contact them.`} />;
  return <State icon={CircleSlash} title="This order can no longer be paid" line={`Ask ${p.merchant} for a new payment link.`} />;
}

function State({ icon: Icon, title, line, good, page, children }: { icon: typeof Info; title: string; line: string; good?: boolean; page?: boolean; children?: React.ReactNode }) {
  return (
    <div className="px-6 py-10 text-center">
      <Icon size={44} strokeWidth={1.6} className={`mx-auto mb-3 ${good ? 'text-paid' : 'text-review'}`} aria-hidden="true" />
      {page ? <h1 className="text-[22px] font-semibold tracking-tight">{title}</h1> : <p className="text-[22px] font-semibold tracking-tight">{title}</p>}
      <p className="mx-auto mt-1.5 max-w-sm text-[15px] leading-relaxed text-soft">{line}</p>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

const STEPS = { connect: 'Connecting to your wallet', approve: 'Approve the payment in your wallet', send: 'Sending' } as const;

function Instructions({ token, p, i, stale, refresh }: { token: string; p: Pay; i: NonNullable<Pay['instructions']>; stale: boolean; refresh: () => void }) {
  const [qr, setQr] = useState('');
  const [wallet, setWallet] = useState(false);
  const [step, setStep] = useState<keyof typeof STEPS | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  useEffect(() => { walletPresent().then(setWallet, () => undefined); setSent(sentAt(token) !== null); }, [token]);
  const pay = async () => {
    setFailed(null);
    try {
      await payWithWallet(token, setStep);
      markSent(token);
      setSent(true);
      refresh();
    } catch (e) {
      setFailed(e instanceof WalletError ? e.message : explain(e));
    } finally {
      setStep(null);
    }
  };
  useEffect(() => { QRCode.toString(i.sep7Uri, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }).then(setQr, () => setQr('')); }, [i.sep7Uri]);
  return (
    <div className="px-6 py-5">
      <p className={`flex items-center gap-2 text-[14.5px] font-medium ${stale ? 'text-review-ink' : 'text-soft'}`}>
        {stale ? <><TriangleAlert size={17} aria-hidden="true" />Cannot check right now. If you have already paid, do not pay again.</> : <><Loader size={17} className="motion-safe:animate-spin [animation-duration:3s]" aria-hidden="true" />Waiting for payment. This page updates by itself.</>}
      </p>
      {sent ? (
        <div className="mt-4 rounded-xl border border-line p-5 text-center" role="status">
          <Loader size={28} className="mx-auto text-blue motion-safe:animate-spin [animation-duration:2s]" aria-hidden="true" />
          <p className="mt-3 text-[17px] font-semibold tracking-[-0.02em]">Payment sent. Checking it now.</p>
          <p className="mt-1 text-[14px] text-soft">This usually takes a few seconds. Keep this page open and do not send it again.</p>
        </div>
      ) : (
        <>
          {wallet && (
            <div className="mt-4">
              <button type="button" className="btn btn-primary !min-h-12 w-full !text-[15px]" disabled={step !== null} onClick={pay}>{step ? <Loader size={17} className="motion-safe:animate-spin" aria-hidden="true" /> : <Wallet size={17} aria-hidden="true" />}{step ? STEPS[step] : `Pay ${money(p.amount)} ${p.assetCode} with Freighter`}</button>
              <p className="mt-2 text-center text-[13px] text-faint">The reference is filled in for you.</p>
            </div>
          )}
          {failed && <ErrorLine>{failed}</ErrorLine>}
          <div className="mt-4 flex items-center gap-4 rounded-xl border border-line p-4">
            {qr && <div role="img" aria-label={`Payment code for ${money(p.amount)} ${p.assetCode} to ${p.merchant}`} className="w-[112px] shrink-0 [&_svg]:block" dangerouslySetInnerHTML={{ __html: qr }} />}
            <div className="min-w-0"><p className="text-[14px] text-soft">{wallet ? 'Or scan with a Stellar wallet on your phone.' : 'Scan with a Stellar wallet, or open it here.'} Check the amount, issuer and memo before you send.</p><a href={i.sep7Uri} className={`btn mt-3 ${wallet ? 'btn-quiet' : 'btn-primary'}`}>Open in wallet</a></div>
          </div>
          <p className="mb-4 mt-6 text-[14px] font-medium">Or pay by hand</p>
      <ol className="space-y-5">
        <Step n={1} title="Copy the address"><Field value={i.destination} label="Copy address" done="Address copied" /></Step>
        <Step n={2} title="Copy the reference into the memo field">
          <Field value={i.memo} label="Copy reference" done="Reference copied" big />
          <p className="mt-2 rounded-lg bg-review-wash px-3 py-2 text-[13.5px] text-review-ink"><b>Do not leave it out.</b> Without it, {p.merchant} cannot match your payment to this order. If your wallet asks for a memo type, choose Text.</p>
        </Step>
        <Step n={3} title={<>Send exactly <span className="num">{money(p.amount)}</span> {p.assetCode}, in one payment</>}>
          <CopyButton value={p.amount.replace(/\.?0+$/, '')} label="Copy amount" done="Amount copied" />
          <p className="mt-2 text-[13.5px] text-soft">{p.assetIssuer ? <>Assets can share a name. Pay only with {p.assetCode} from issuer <span className="break-all font-mono text-[12.5px]">{p.assetIssuer}</span></> : 'Your wallet pays any network fee on top of this amount.'}</p>
        </Step>
      </ol>
        </>
      )}
      {!sent && <p className="mt-5 border-t border-line pt-4 text-[14px] text-soft">Sent it? Keep this page open and do not send again. It changes by itself when the payment has been checked.</p>}
    </div>
  );
}

const Step = ({ n, title, children }: { n: number; title: React.ReactNode; children: React.ReactNode }) => (
  <li className="grid grid-cols-[26px_1fr] gap-3"><span className="num grid size-[26px] place-items-center rounded-full bg-sunk text-[13px] font-semibold" aria-hidden="true">{n}</span><div className="min-w-0"><p className="mb-2 text-[15px] font-semibold leading-[26px]">{title}</p>{children}</div></li>
);
const Field = ({ value, label, done, big }: { value: string; label: string; done: string; big?: boolean }) => (
  <div className="rounded-xl border border-line p-3"><p className={`break-all font-mono ${big ? 'text-[18px] font-medium tracking-wide' : 'text-[13px] leading-relaxed'}`}>{value}</p><CopyButton value={value} label={label} done={done} className="btn btn-quiet mt-2.5" /></div>
);
