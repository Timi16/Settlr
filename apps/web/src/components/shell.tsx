'use client';
import { ArrowDownLeft, BarChart3, ChevronDown, Home, Inbox, LogOut, Menu, Moon, PanelLeft, Pause, Play, Plus, ReceiptText, Search, Settings, Sun, TriangleAlert, Wallet, X, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { createContext, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { SWRConfig } from 'swr';
import { call, refreshAll, useHealth, useLive, type Account, type Health, type Me, type Overview, type Page, type Payment } from '@/lib/api';
import { ago, plural } from '@/lib/format';
import { Logo, Mark } from './logo';
import { assetCode, money } from '@/lib/format';
import { OUTCOME } from '@/lib/words';
import { NewOrder, type Prefill } from './new-order';
import { Toaster, useToast } from './ui';

const NewOrderContext = createContext<(prefill?: Prefill) => void>(() => undefined);
export const useNewOrder = () => useContext(NewOrderContext);
const PauseContext = createContext<{ paused: boolean; toggle: () => void }>({ paused: false, toggle: () => undefined });

export function Shell({ children }: { children: ReactNode }) {
  const [paused, setPaused] = useState(false);
  const [failing, setFailing] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    try { if (localStorage.getItem('theme') === 'light') document.documentElement.dataset.theme = 'light'; } catch { /* private window */ }
    return () => { delete document.documentElement.dataset.theme; };
  }, []);
  return (
    <SWRConfig
      value={{
        refreshInterval: paused ? 0 : 5000,
        revalidateOnFocus: !paused,
        onError: (error: { status?: number }, key) => {
          // A full page load, so nothing of this merchant's stays in memory.
          if (error.status === 401) location.assign(`/signin?next=${encodeURIComponent(location.pathname + location.search)}`);
          else if (![404, 422].includes(error.status ?? 0)) setFailing((f) => (f.has(key) ? f : new Set(f).add(key)));
        },
        onSuccess: (_data, key) => setFailing((f) => { if (!f.has(key)) return f; const next = new Set(f); next.delete(key); return next; }),
      }}
    >
      <PauseContext.Provider value={{ paused, toggle: () => setPaused((p) => !p) }}>
        <Toaster>
          <Suspense><Frame stale={failing.size > 0}>{children}</Frame></Suspense>
        </Toaster>
      </PauseContext.Provider>
    </SWRConfig>
  );
}

function Frame({ children, stale }: { children: ReactNode; stale: boolean }) {
  const path = usePathname();
  const query = useSearchParams().toString();
  const me = useLive<Me>('/me', { refreshInterval: 0 });
  const overview = useLive<Overview>(me.data ? '/reports/overview' : null, { every: 10_000 });
  const accounts = useLive<Account[]>(me.data ? '/accounts' : null, { every: 30_000 });
  const health = useHealth(!!me.data);
  const [menu, setMenu] = useState(false);
  const [creating, setCreating] = useState<Prefill | null>(null);
  const aside = useRef<HTMLElement>(null);

  useEffect(() => setMenu(false), [path, query]);
  useEffect(() => {
    if (!menu) return;
    aside.current?.querySelector<HTMLElement>('button, a')?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [menu]);

  if (!me.data) return <div className="grid min-h-dvh place-items-center bg-canvas"><Mark size={30} className="motion-safe:animate-pulse" /><span className="sr-only" role="status">Loading</span></div>;
  return (
    <NewOrderContext.Provider value={(p) => setCreating(p ?? {})}>
      <a href="#main" className="btn btn-primary fixed left-3 top-3 z-50 -translate-y-20 focus:translate-y-0">Skip to content</a>
      <div className="flex min-h-dvh bg-canvas">
        {menu && <button aria-label="Close menu" className="fixed inset-0 z-30 bg-black/60 lg:hidden" onClick={() => setMenu(false)} />}
        <aside ref={aside} className={`fixed inset-y-0 left-0 z-40 flex w-[240px] shrink-0 flex-col bg-canvas transition-transform max-lg:border-r max-lg:border-line lg:sticky lg:top-0 lg:h-dvh lg:translate-x-0 ${menu ? 'translate-x-0' : 'invisible -translate-x-full lg:visible'}`}>
          <div className="flex h-[52px] shrink-0 items-center justify-between px-4">
            <Link href="/app"><Logo size={20} className="!text-[15px]" /></Link>
            <button aria-label="Close menu" className="btn btn-bare !px-1.5 lg:hidden" onClick={() => setMenu(false)}><X size={16} /></button>
          </div>
          <Nav overview={overview.data} accounts={accounts.data} />
          <div className="shrink-0 space-y-2 p-2.5">
            <WatchStatus overview={overview.data} health={health.data} offline={!!overview.error} />
            <UserCard name={me.data.businessName} />
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col lg:py-2 lg:pr-2" inert={menu}>
          <div className="flex min-h-full flex-1 flex-col bg-panel lg:rounded-xl lg:border lg:border-line">
            <TopBar onMenu={() => setMenu(true)} onNew={() => setCreating({})} />
            <Banners overview={overview.data} health={health.data} stale={stale} />
            <main id="main" tabIndex={-1} className="flex-1 px-4 pb-10 pt-5 outline-none sm:px-5">{children}</main>
          </div>
        </div>
      </div>
      <LiveNotices />
      <NewOrder prefill={creating} onClose={() => setCreating(null)} />
    </NewOrderContext.Provider>
  );
}

/** Says so the moment money lands, whatever screen is open. */
function LiveNotices() {
  const toast = useToast();
  const { data } = useLive<Page<Payment>>('/transactions?pageSize=10');
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!data) return;
    const first = seen.current === null;
    const known = (seen.current ??= new Set());
    const fresh = data.items.filter((p) => !known.has(p.id));
    data.items.forEach((p) => known.add(p.id));
    // What was already there when the page opened is not news.
    if (first || !fresh.length) return;
    for (const p of fresh.slice(0, 3).reverse()) {
      const name = p.order?.label ?? p.order?.id;
      const amount = `${money(p.successful ? p.receivedAmount : p.attemptedAmount)} ${assetCode(p.assetKey)}`;
      if (p.outcome === 'verified') toast(`Paid: ${name}, ${amount}.`, 'paid');
      else if (p.outcome === 'failed') toast(`A payment failed${name ? ` for ${name}` : ''}. Nothing arrived.`, 'bad');
      else toast(`${OUTCOME[p.outcome].label}: ${name ? `${name}, ` : ''}${amount}. See Review.`, 'review');
    }
    void refreshAll();
  }, [data, toast]);
  return null;
}

const TILE = ['#2f6bff', '#f26b1d', '#1f9d5b', '#7c5cff', '#0e8fa8', '#c43d7a'];

function Nav({ overview, accounts }: { overview?: Overview; accounts?: Account[] }) {
  const path = usePathname();
  const query = useSearchParams();
  const o = overview?.orders;
  const t = overview?.transactions;
  const here = `${path}?${query.get('status') ?? query.get('view') ?? query.get('group') ?? query.get('accountId') ?? ''}`;
  const row = 'flex min-h-8 items-center gap-2.5 rounded-lg px-2 text-[13px]';
  const on = 'bg-sunk text-ink font-medium';
  const off = 'text-soft hover:bg-hover hover:text-ink';
  const item = (href: string, label: string, Icon: LucideIcon, count?: number) => {
    const active = href === '/app' ? path === '/app' : path.startsWith(href) && here.endsWith('?');
    return (
      <Link href={href} aria-current={active ? 'page' : undefined} className={`${row} ${active ? on : off}`}>
        <Icon size={16} strokeWidth={1.8} aria-hidden="true" /> {label}
        {!!count && <span className="num ml-auto rounded-[6px] bg-review-wash px-1.5 text-[11.5px] font-semibold leading-5 text-review-ink">{count}<span className="sr-only"> to review</span></span>}
      </Link>
    );
  };
  const sub = (href: string, label: string, count?: number) => {
    const active = here === href.replace(/\?\w+=/, '?');
    return (
      <li className="relative pl-[26px] before:absolute before:left-[15px] before:top-0 before:h-4 before:w-2 before:rounded-bl-md before:border-b before:border-l before:border-line after:absolute after:bottom-0 after:left-[15px] after:top-4 after:border-l after:border-line last:after:hidden">
        <Link href={href} aria-current={active ? 'page' : undefined} className={`${row} ${active ? on : off}`}>{label}{count !== undefined && count > 0 && <span className="num ml-auto text-[12px] text-faint">{count}</span>}</Link>
      </li>
    );
  };
  const head = (label: string) => <p className="flex items-center gap-1 px-2 pb-1 pt-4 text-[12px] text-faint">{label} <ChevronDown size={12} aria-hidden="true" /></p>;
  const live = (accounts ?? []).filter((a) => !a.archived && !a.networkReset);
  return (
    <nav aria-label="Main" className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-3">
      {item('/app', 'Overview', Home)}
      {item('/app/review', 'Review', Inbox, t?.openExceptions)}
      {item('/app/reports', 'Reports', BarChart3)}
      {head('Money in')}
      {item('/app/orders', 'Orders', ReceiptText)}
      <ul>
        {sub('/app/orders?status=pending', 'Waiting', o?.pending)}
        {sub('/app/orders?status=needs_review', 'On hold', o?.needsReview)}
        {sub('/app/orders?status=paid', 'Paid', o?.paid)}
        {sub('/app/orders?view=overdue', 'Overdue', o?.overdue)}
      </ul>
      {item('/app/payments', 'Payments', ArrowDownLeft)}
      <ul>
        {sub('/app/payments?group=matched', 'Matched')}
        {sub('/app/payments?group=unmatched', 'No matching order', t?.unmatched)}
        {sub('/app/payments?group=failed', 'Failed', t?.failed)}
      </ul>
      {head('Accounts')}
      {live.slice(0, 5).map((a, i) => (
        <Link key={a.id} href={`/app/payments?accountId=${a.id}`} className={`${row} ${here.endsWith(a.id) ? on : off}`}>
          <span className="grid size-5 shrink-0 place-items-center rounded-[6px] text-[11px] font-semibold text-white" style={{ background: TILE[i % TILE.length] }} aria-hidden="true">{a.label.slice(0, 1).toUpperCase()}</span>
          <span className="truncate">{a.label}</span>
          {a.syncProblem && <span className="ml-auto size-1.5 rounded-full bg-review"><span className="sr-only">Checking problem</span></span>}
        </Link>
      ))}
      {item('/app/accounts', !accounts || live.length ? 'Manage accounts' : 'Add an account', Wallet)}
    </nav>
  );
}

/** Says out loud whether payments are being watched. Silence would look the same as "nobody has paid". */
function WatchStatus({ overview, health, offline }: { overview?: Overview; health?: Health; offline: boolean }) {
  const { paused, toggle } = useContext(PauseContext);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const sync = overview?.sync;
  const bad = offline || (health && !health.worker) || !!sync?.lateAccounts || sync?.networkReset;
  return (
    <div className="flex items-center gap-2.5 rounded-lg border border-line px-2.5 py-2">
      <span className={`size-1.5 shrink-0 rounded-full ${bad ? 'bg-review' : paused || !sync ? 'bg-line-strong' : 'bg-paid'}`} aria-hidden="true" />
      <p className="min-w-0 flex-1 text-[12px] leading-4">
        <span className="block font-medium">{offline ? 'Cannot reach Settlr' : !sync ? 'Loading' : bad ? 'Not watching properly' : !sync.activeAccounts ? 'No accounts yet' : `Watching ${plural(sync.activeAccounts, 'account')}`}</span>
        <span className="num text-faint">{paused ? 'This screen is paused' : !sync ? 'One moment' : sync.lastSyncedAt ? `Checked ${ago(sync.lastSyncedAt)}` : 'Not checked yet'}</span>
      </p>
      <button type="button" className="grid size-6 place-items-center rounded-md text-faint hover:bg-sunk hover:text-ink" aria-label={paused ? 'Resume live updates' : 'Pause live updates'} title={paused ? 'Resume live updates' : 'Pause live updates'} onClick={toggle}>{paused ? <Play size={12} /> : <Pause size={12} />}</button>
    </div>
  );
}

function UserCard({ name }: { name: string }) {
  const [light, setLight] = useState(false);
  useEffect(() => setLight(document.documentElement.dataset.theme === 'light'), []);
  const flip = () => {
    const next = !light;
    setLight(next);
    if (next) document.documentElement.dataset.theme = 'light';
    else delete document.documentElement.dataset.theme;
    try { localStorage.setItem('theme', next ? 'light' : 'dark'); } catch { /* private window */ }
  };
  const icon = 'grid size-7 place-items-center rounded-md text-faint hover:bg-sunk hover:text-ink';
  return (
    <div className="flex items-center gap-2 px-1">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-sunk text-[12px] font-semibold" aria-hidden="true">{name.slice(0, 1).toUpperCase()}</span>
      <Link href="/app/settings" className="flex min-h-7 min-w-0 flex-1 items-center rounded-md px-1 text-[13px] font-medium hover:bg-sunk" title="Settings"><span className="truncate">{name}</span><span className="sr-only">, settings</span></Link>
      <button type="button" aria-label={light ? 'Use dark theme' : 'Use light theme'} className={icon} onClick={flip}>{light ? <Moon size={14} /> : <Sun size={14} />}</button>
      <button type="button" aria-label="Sign out" className={icon} onClick={async () => { await call('/auth/sign-out', {}).catch(() => undefined); location.assign('/signin'); }}><LogOut size={14} /></button>
    </div>
  );
}

const SECTIONS: Record<string, [string, LucideIcon]> = { app: ['Overview', Home], orders: ['Orders', ReceiptText], payments: ['Payments', ArrowDownLeft], review: ['Review', Inbox], reports: ['Reports', BarChart3], accounts: ['Accounts', Wallet], settings: ['Settings', Settings] };

function TopBar({ onMenu, onNew }: { onMenu: () => void; onNew: () => void }) {
  const path = usePathname();
  const router = useRouter();
  const params = useSearchParams();
  const ref = useRef<HTMLInputElement>(null);
  const parts = path.split('/').filter(Boolean);
  const section = parts[1] ?? 'app';
  const [label, Icon] = SECTIONS[section] ?? SECTIONS.app!;
  const onPayments = section === 'payments';
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); ref.current?.focus(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  const q = params.get('q') ?? '';
  useEffect(() => { if (ref.current && document.activeElement !== ref.current) ref.current.value = q; }, [q, path]);
  return (
    <header className="sticky top-0 z-20 flex h-[52px] shrink-0 items-center gap-2 border-b border-line bg-panel px-3 sm:px-5 lg:rounded-t-xl">
      <button className="btn btn-bare !px-1.5 lg:hidden" aria-label="Open menu" onClick={onMenu}><Menu size={18} /></button>
      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-2 text-[13px] sm:flex">
        <PanelLeft size={15} className="text-faint max-lg:hidden" aria-hidden="true" />
        <span className="text-line-strong max-lg:hidden" aria-hidden="true">/</span>
        <Icon size={15} className="text-faint" aria-hidden="true" />
        {parts.length > 2 ? <><Link href={`/app/${section}`} className="inline-flex min-h-6 items-center text-soft hover:text-ink">{label}</Link><span className="text-line-strong" aria-hidden="true">/</span><span className="truncate font-mono text-[12.5px]">{parts[2]}</span></> : <span className="font-medium">{label}</span>}
      </nav>
      <form role="search" className="ml-auto min-w-0 flex-1 sm:max-w-[280px]" onSubmit={(e) => { e.preventDefault(); const v = ref.current!.value.trim(); const base = onPayments ? '/app/payments' : '/app/orders'; router.push(v ? `${base}?q=${encodeURIComponent(v)}` : base); }}>
        <label className="relative block">
          <span className="sr-only">{onPayments ? 'Search payments' : 'Search orders'}</span>
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-faint" aria-hidden="true" />
          <input ref={ref} type="search" defaultValue={q} placeholder={onPayments ? 'Search payments' : 'Search orders'} maxLength={100} className="h-8 w-full rounded-lg border border-line-strong bg-raised pl-8 pr-3 text-[13px] placeholder:text-faint sm:pr-11 pointer-coarse:h-11 pointer-coarse:text-[16px]" />
          <kbd className="pointer-events-none absolute right-1.5 top-1/2 hidden -translate-y-1/2 rounded-[5px] border border-line px-1 font-sans text-[11px] leading-[17px] text-faint sm:block">⌘K</kbd>
        </label>
      </form>
      <button className="btn btn-primary" onClick={onNew}><Plus size={15} aria-hidden="true" /><span className="max-sm:sr-only">New order</span></button>
    </header>
  );
}

function Banners({ overview, health, stale }: { overview?: Overview; health?: Health; stale: boolean }) {
  const messages: string[] = [];
  if (stale) messages.push('We could not refresh this screen. What you see may be out of date, so do not rely on it to hand anything over. Trying again every few seconds.');
  if (overview?.sync.networkReset) messages.push('The payment network was reset, so checking is paused. Your past orders are still here to read. You will need to add your accounts again once checking restarts.');
  else if (overview?.sync.lateAccounts) messages.push(`${plural(overview.sync.lateAccounts, 'account')} ${overview.sync.lateAccounts === 1 ? 'has' : 'have'} not been checked on time. New payments may appear late.`);
  else if (health && !health.worker) messages.push('Payments are not being checked right now. Do not treat a waiting order as unpaid until this clears.');
  if (overview?.unreadableRecords) messages.push(`${plural(overview.unreadableRecords, 'record')} could not be read. They are saved and do not count in your totals.`);
  return messages.map((m) => (
    <p key={m} role="alert" className="flex items-start gap-2.5 border-b border-line bg-review-wash px-4 py-2 text-[13px] text-review-ink sm:px-5">
      <TriangleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" /> {m}
    </p>
  ));
}

export function PageHead({ title, line, children }: { title: string; line: string; children?: ReactNode }) {
  useEffect(() => { document.title = `${title} · Settlr`; }, [title]);
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[18px] font-semibold tracking-[-0.02em]">{title}</h1>
        <p className="text-[13px] text-faint">{line}</p>
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
