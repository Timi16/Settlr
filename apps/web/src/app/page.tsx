import { ArrowRight, CalendarDays, Check, CheckCheck, CircleDashed, KeyRound, Lock, OctagonPause, Plus, TriangleAlert } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { Checker } from '@/components/landing/checker';
import { Logo } from '@/components/logo';

const NAV = [['#checks', 'How it checks'], ['#product', 'Product'], ['#start', 'Get started'], ['#questions', 'Questions']] as const;
const WRAP = 'mx-auto w-full max-w-[1200px] px-5 sm:px-8';
const H2 = 'text-balance text-[clamp(30px,4vw,48px)] font-medium leading-[1.08] tracking-[-0.045em]';

export default function Landing() {
  return (
    <div className="overflow-x-clip bg-[#080809] text-ink">
      <a href="#main" className="btn btn-primary fixed left-3 top-3 z-50 -translate-y-20 focus:translate-y-0">Skip to content</a>
      <header className="absolute inset-x-0 top-0 z-30">
        <div className={`${WRAP} grid h-[72px] grid-cols-[1fr_auto] items-center md:grid-cols-[1fr_auto_1fr]`}>
          <Link href="/" className="w-fit"><Logo size={24} className="!text-[18px]" /></Link>
          <nav aria-label="Main" className="hidden gap-1 md:flex">{NAV.map(([href, label]) => <a key={href} href={href} className="rounded-lg px-3 py-2 text-[14px] text-white/85 hover:text-white">{label}</a>)}</nav>
          <div className="flex items-center justify-end gap-1.5">
            <Link href="/signin" className="inline-flex min-h-9 items-center rounded-full px-3.5 text-[14px] text-white/90 hover:text-white">Sign in</Link>
            <Link href="/signup" className="inline-flex min-h-9 items-center rounded-full bg-white px-4 text-[14px] font-medium text-black hover:bg-white/90">Create account</Link>
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1} className="outline-none">
        {/* Hero: the product stands in the valley, and the grass closes over its base. */}
        <section className="relative isolate">
          <div className="absolute inset-x-0 top-0 -z-20 h-[1060px] bg-[#0a1018] max-md:h-[900px]" aria-hidden="true"><Image src="/scene.webp" quality={92} alt="" fill priority sizes="100vw" className="object-cover object-[50%_30%]" /></div>
          <div className={`${WRAP} pt-36 text-center sm:pt-44`}>
            <h1 className="rise mx-auto text-[clamp(36px,6.2vw,76px)] font-medium leading-[1.02] tracking-[-0.055em] text-white">Know it’s paid <span className="block text-white/65">before it leaves the shop.</span></h1>
            <p className="rise mx-auto mt-5 max-w-[46ch] text-pretty md:max-w-none text-[17px] leading-relaxed text-white/85" style={{ animationDelay: '80ms' }}>Settlr checks every payment to your Stellar account against the order it belongs to.</p>
            <div className="rise mt-8 flex flex-wrap items-center justify-center gap-2.5" style={{ animationDelay: '160ms' }}>
              <Link href="/signup" className="inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 text-[15px] font-medium text-black hover:bg-white/90">Create account <ArrowRight size={16} aria-hidden="true" /></Link>
              <a href="#checks" className="inline-flex min-h-12 items-center rounded-full border border-white/25 bg-black/25 px-6 text-[15px] font-medium text-white backdrop-blur-sm hover:bg-black/40">See a payment checked</a>
            </div>
          </div>
          <div className="relative mt-14 sm:mt-16">
            <div className={`${WRAP} relative`}>
              <div className="rise mx-auto overflow-hidden rounded-[14px] border border-white/12 bg-canvas shadow-[0_40px_120px_-20px_rgb(0_0_0/0.9)] max-md:mx-[-4px] max-md:h-[420px]" style={{ animationDelay: '240ms' }}>
                <Image src="/shot-overview.webp" quality={92} alt="The Settlr overview: money received, money matched, payments that need a decision, and a board of orders. Sample data." width={2720} height={1700} priority sizes="(max-width: 768px) 900px, 1140px" className="block h-auto w-full max-md:h-[420px] max-md:w-auto max-md:max-w-none" />
              </div>
            </div>
            {/* The meadow keeps its own proportions so the valley stays under the panel at every width. */}
            <div className="pointer-events-none relative z-10 -mt-[21vw] w-full max-md:-mt-[34vw]" aria-hidden="true"><Image src="/grass.webp" quality={92} alt="" width={2880} height={900} sizes="100vw" className="block h-auto w-full max-md:w-[180%] max-md:max-w-none max-md:-translate-x-[22%]" /></div>
          </div>
        </section>

        <section aria-label="At a glance" className={`${WRAP} relative z-20 -mt-[7vw] pb-24 sm:pb-32`}>
          <dl className="grid grid-cols-2 border-t border-white/12 lg:grid-cols-4">
            {[['9 checks', 'on every payment'], ['7 decimals', 'matched exactly'], ['0 keys', 'and none of your money held'], ['1 click', 'to the public proof']].map(([a, b], i) => <div key={a} className={`border-white/12 py-6 pr-4 max-lg:border-b ${i % 2 ? 'max-lg:border-l max-lg:pl-5' : ''} ${i ? 'lg:border-l lg:pl-6' : ''}`}><dt className="num text-[26px] font-medium tracking-[-0.04em]">{a}</dt><dd className="text-[14px] text-faint">{b}</dd></div>)}
          </dl>
        </section>

        <section id="checks" className={`${WRAP} scroll-mt-8 pb-28 sm:pb-36`}>
          <h2 className={`${H2} text-center`}>A screenshot isn’t proof. <span className="block text-faint">Six payments. Only one is right.</span></h2>
          <div className="mt-12"><Checker /></div>
        </section>

        <section id="product" className={`${WRAP} scroll-mt-8 pb-28 sm:pb-36`}>
          <h2 className={`${H2} `}>Built for the counter. <span className="block text-faint">And for whoever does the books.</span></h2>
          <div className="mt-12 grid gap-4 lg:grid-cols-12">
            <Cell className="lg:col-span-7" title="Orders move on their own" line="Only a payment can move a card. Nobody drags anything to Paid."><MiniBoard /></Cell>
            <Cell className="lg:col-span-5" title="The reason, and what to do" line="You see how much is missing and the next step."><MiniHold /></Cell>
            <Cell className="lg:col-span-5" title="Nothing to forget" line="The payment page puts the reference where it can’t be missed."><MiniPay /></Cell>
            <Cell className="lg:col-span-7" title="Books that add up" line="Every payment lands in one group. The groups must equal the total."><MiniBooks /></Cell>
            <Cell className="lg:col-span-6" title="No “mark as paid” button" line="For you, your staff, or us. Paid means nine checks passed."><MiniLog /></Cell>
            <Cell className="lg:col-span-6" title="Your keys stay with you" line="Settlr needs a public address. It refuses anything else."><MiniKey /></Cell>
          </div>
        </section>

        <section id="start" className={`${WRAP} scroll-mt-8 pb-28 sm:pb-36`}>
          <h2 className={`${H2} `}>Three steps. <span className="block text-faint">Then it watches for you.</span></h2>
          <ol className="mt-12 grid border-t border-line md:grid-cols-3">
            {[['Add your account', 'Paste the public address your customers pay. Nothing to install.'], ['Create an order', 'Amount, asset, done. Settlr makes the reference and the link.'], ['Send the link', 'Your customer pays from their own wallet. The money goes straight to you.']].map(([t, d], i) => (
              <li key={t} className={`border-line py-7 max-md:border-b md:pr-8 ${i ? 'md:border-l md:pl-8' : ''}`}><span className="num text-[14px] text-review-ink">{i + 1}</span><h3 className="mt-6 text-[19px] font-medium tracking-[-0.03em]">{t}</h3><p className="mt-1.5 max-w-[34ch] text-[15px] leading-relaxed text-faint">{d}</p></li>
            ))}
          </ol>
        </section>

        <section id="questions" className={`${WRAP} grid scroll-mt-8 gap-10 pb-28 sm:pb-36 lg:grid-cols-12`}>
          <h2 className={`${H2} lg:col-span-4`}>Questions</h2>
          <div className="border-t border-line lg:col-span-8">
            {[
              ['Can I take real payments with it today?', 'Not yet. Settlr is in early access, for trying the full flow with test payments. It does not read bank transfers, cards or cash.'],
              ['Does Settlr touch my money?', 'No. Your customer pays your Stellar account directly. Settlr only reads the public record, so it cannot move, return or stop a payment.'],
              ['What does my customer need?', 'A Stellar wallet that holds the asset you asked for. They do not need a Settlr account.'],
              ['How soon does a payment show up?', 'Usually within seconds if the account has open orders. Accounts with none, or only orders more than a week old, are checked about every five minutes.'],
              ['What if my customer forgets the reference?', 'The payment still shows up, in Review. You can link it to an order with a note. The order does not become Paid, because the payment itself did not name it.'],
              ['What can Settlr not see?', 'Accounts you have not added, payments from before you added one, payments rejected before they reached the public record, and a few rarer ways of receiving money, such as trades.'],
            ].map(([q, a]) => (
              <details key={q} className="group border-b border-line">
                <summary className="flex min-h-[60px] list-none items-center justify-between gap-6 py-3 text-[16px] [&::-webkit-details-marker]:hidden">{q}<Plus size={18} className="shrink-0 text-faint transition-transform group-open:rotate-45" aria-hidden="true" /></summary>
                <p className="max-w-[62ch] pb-6 text-[15px] leading-relaxed text-soft">{a}</p>
              </details>
            ))}
          </div>
        </section>

        <section className="relative isolate overflow-hidden">
          <Image src="/scene.webp" quality={92} alt="" fill sizes="100vw" className="-z-10 object-cover object-[50%_35%]" aria-hidden="true" />
          <div className="absolute inset-0 -z-10 bg-gradient-to-b from-[#080809] via-[#080809]/10 to-[#080809]" aria-hidden="true" />
          <div className={`${WRAP} py-40 text-center sm:py-52`}>
            <h2 className="mx-auto max-w-[16ch] text-balance text-[clamp(36px,5.2vw,64px)] font-medium leading-[1.04] tracking-[-0.05em] text-white">Try it on one order.</h2>
            <p className="mx-auto mt-4 max-w-[40ch] text-[17px] text-white/85">Pay it with a test wallet and watch the nine checks.</p>
            <Link href="/signup" className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 text-[15px] font-medium text-black hover:bg-white/90">Create account <ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </section>
      </main>

      <footer className={`${WRAP} flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-line py-8 text-[14px] text-faint`}>
        <Logo className="text-ink" />
        <p>Checks Stellar payments against your orders.</p>
        <p className="sm:ml-auto">Early access · © 2026 Settlr</p>
      </footer>
    </div>
  );
}

function Cell({ title, line, children, className }: { title: string; line: string; children: React.ReactNode; className: string }) {
  return (
    <div className={`flex flex-col overflow-hidden rounded-2xl border border-line bg-panel ${className}`}>
      <div className="relative flex min-h-[270px] flex-1 items-center justify-center overflow-hidden border-b border-line bg-canvas p-6 sm:p-8">{children}</div>
      <div className="p-6"><h3 className="text-[17px] font-medium tracking-[-0.025em]">{title}</h3><p className="mt-0.5 text-[14.5px] text-faint">{line}</p></div>
    </div>
  );
}

const chip = { paid: 'bg-paid-wash text-paid-ink', review: 'bg-review-wash text-review-ink', wait: 'bg-sunk text-soft' };

function MiniBoard() {
  const columns = [
    { title: 'Waiting', n: 3, icon: CircleDashed, tone: 'text-faint', cards: [['Silk, ivory 3 yards', '94.00', 'Waiting', 'wait'], ['Head wrap bundle', '36.00', 'Waiting', 'wait']] },
    { title: 'On hold', n: 2, icon: OctagonPause, tone: 'text-review', cards: [['Adire bedding set', '86.00', '6.00 short', 'review'], ['Beaded gele', '40.00', 'Wrong asset', 'review']] },
    { title: 'Paid', n: 28, icon: CheckCheck, tone: 'text-paid', cards: [['Choir robes x15', '720.00', 'Paid', 'paid'], ['Agbada set', '310.00', 'Paid', 'paid']] },
  ] as const;
  return (
    <div className="grid w-full min-w-[520px] grid-cols-3 gap-2.5 max-sm:translate-x-[18%]" aria-hidden="true">
      {columns.map((c) => (
        <div key={c.title} className="rounded-xl border border-line p-1.5">
          <p className="flex h-8 items-center gap-2 px-1.5 text-[13px] font-medium"><c.icon size={15} className={c.tone} />{c.title}<span className="num rounded-[6px] bg-sunk px-1.5 text-[11.5px] leading-5 text-soft">{c.n}</span></p>
          <div className="mt-1 space-y-1.5">
            {c.cards.map(([name, amount, label, tone]) => (
              <div key={name} className="rounded-lg border border-line bg-raised p-3">
                <div className="flex items-center justify-between gap-2"><span className="truncate text-[12.5px] text-soft">{name}</span></div>
                <p className="num mt-1 text-[16px] font-semibold tracking-[-0.02em]">{amount} <span className="text-[11.5px] font-medium text-faint">USDC</span></p>
                <div className="mt-2 flex items-center justify-between border-t border-line pt-2"><span className="flex items-center gap-1 text-[11.5px] text-faint"><CalendarDays size={11} />30 Nov</span><span className={`rounded-[6px] px-1.5 text-[11.5px] font-medium leading-5 ${chip[tone]}`}>{label}</span></div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function MiniHold() {
  return (
    <div className="w-full max-w-[360px] space-y-2.5" aria-hidden="true">
      <div className="flex items-start gap-3 rounded-xl bg-review-wash p-4 text-review-ink"><TriangleAlert size={20} className="mt-0.5" /><div><p className="text-[16px] font-semibold tracking-[-0.02em]">Do not release yet</p><p className="text-[13.5px]">6.00 USDC less than the order asked for.</p></div></div>
      <div className="rounded-xl border border-line bg-panel">
        <p className="p-3.5 text-[13px] text-soft"><span className="font-medium text-ink">What to do. </span>Ask for the rest with a new order, then close this one.</p>
        <div className="flex gap-2 border-t border-line p-3"><span className="btn btn-primary">New order for 6.00</span><span className="btn btn-quiet">Close with a note</span></div>
      </div>
    </div>
  );
}

function MiniPay() {
  return (
    <div data-theme="light" className="w-full max-w-[320px] translate-y-6 rounded-2xl bg-panel p-5 shadow-[0_30px_80px_rgb(0_0_0/0.6)]" aria-hidden="true">
      <p className="text-[13px] text-faint">Pay Amara Fabrics</p>
      <p className="num text-[30px] font-semibold tracking-[-0.04em]">48.00 <span className="text-[14px] font-medium tracking-normal text-faint">USDC</span></p>
      <p className="mt-3 text-[12.5px] text-faint">Reference, goes in the memo field</p>
      <div className="mt-1 flex items-center justify-between rounded-lg border border-line px-3 py-2.5"><span className="font-mono text-[16px] font-medium tracking-wide">STL-7K3QM9XW4</span><span className="text-[12.5px] font-medium text-blue-ink">Copy</span></div>
      <p className="mt-2 rounded-lg bg-review-wash px-3 py-2 text-[12.5px] text-review-ink">Without it, the payment cannot be matched.</p>
    </div>
  );
}

function MiniBooks() {
  const rows = [['Matched', 36, '4,704.95', 'var(--paid)'], ['Underpaid', 2, '130.00', 'var(--review)'], ['Overpaid', 1, '185.00', 'var(--review)'], ['No matching order', 2, '116.00', 'var(--review)']] as const;
  return (
    <div className="num w-full max-w-[560px]" aria-hidden="true">
      <div className="flex h-2.5 gap-[3px]">{rows.map(([l, , a, c]) => <span key={l} className="rounded-[3px]" style={{ flex: Number(a.replace(',', '')), background: c }} />)}</div>
      <ul className="mt-4 text-[14px]">
        {rows.map(([l, n, a, c]) => <li key={l} className="grid grid-cols-[16px_1fr_60px_110px] items-center border-b border-line py-2"><span className="size-2 rounded-[2px]" style={{ background: c }} /><span className="text-soft">{l}</span><span className="text-right text-faint">{n}</span><span className="text-right">{a}</span></li>)}
        <li className="grid grid-cols-[16px_1fr_60px_110px] items-center py-2.5 font-medium"><Check size={14} className="text-paid" /><span>Total received</span><span className="text-right text-faint">41</span><span className="text-right">5,135.95</span></li>
      </ul>
    </div>
  );
}

function MiniLog() {
  return (
    <ol className="w-full max-w-[400px] space-y-4 border-l border-line pl-5 text-[14px]" aria-hidden="true">
      {[['Order created', 'You', '01:12', 'bg-line-strong'], ['Payment found, 9 of 9 passed', 'Settlr', '01:14', 'bg-paid'], ['Paid', 'Settlr', '01:14', 'bg-paid']].map(([t, who, at, dot]) => <li key={t} className={`relative flex items-baseline justify-between gap-3 before:absolute before:-left-[24.5px] before:top-[7px] before:size-2 before:rounded-full ${dot === 'bg-paid' ? 'before:bg-paid' : 'before:bg-line-strong'}`}><span className="font-medium">{t}</span><span className="num text-[12.5px] text-faint">{who} · {at}</span></li>)}
    </ol>
  );
}

function MiniKey() {
  return (
    <div className="w-full max-w-[400px]" aria-hidden="true">
      <p className="mb-1.5 text-[13px] font-medium">Public address</p>
      <div className="flex items-center gap-2 rounded-lg border border-bad px-3 py-2.5 font-mono text-[13px] text-faint"><KeyRound size={14} />S•••••••••••••••••••••••••</div>
      <div className="mt-2.5 flex gap-3 rounded-lg bg-bad-wash p-3.5 text-bad-ink"><Lock size={16} className="mt-0.5 shrink-0" /><p className="text-[13px]"><span className="block font-medium">That is a secret key</span>It has not been sent or saved. Enter the address that starts with G.</p></div>
    </div>
  );
}
