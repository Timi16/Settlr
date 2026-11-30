/** Amounts stay as decimal strings end to end. Nothing here converts money to a float. */
export function money(amount: string): string {
  const negative = amount.startsWith('-');
  const [whole = '0', fraction = ''] = amount.replace('-', '').split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const trimmed = fraction.replace(/0+$/, '').padEnd(2, '0');
  return `${negative ? '−' : ''}${grouped}.${trimmed}`;
}

const SCALE = 10_000_000n;
export function stroops(amount: string): bigint {
  const negative = amount.startsWith('-');
  const [w = '0', f = ''] = amount.replace('-', '').split('.');
  const value = BigInt(w) * SCALE + BigInt(f.padEnd(7, '0').slice(0, 7));
  return negative ? -value : value;
}
export function fromStroops(value: bigint): string {
  const abs = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${abs / SCALE}.${(abs % SCALE).toString().padStart(7, '0')}`;
}
export const isZero = (amount: string) => stroops(amount) === 0n;
/** Share of a total, 0 to 100, for drawing only. */
export const percent = (part: string, whole: string) => (stroops(whole) === 0n ? 0 : Number((stroops(part) * 1000n) / stroops(whole)) / 10);

export const assetCode = (key: string) => key.split(':')[0]!;
export const assetIssuer = (key: string) => key.split(':')[1] ?? null;
export const short = (address: string) => `${address.slice(0, 5)}…${address.slice(-5)}`;

const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const dateYear = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
export const day = (iso: string) => (new Date(iso).getFullYear() === new Date().getFullYear() ? date : dateYear).format(new Date(iso));
export const clock = (iso: string) => time.format(new Date(iso));
export const dayTime = (iso: string) => `${day(iso)}, ${clock(iso)}`;

export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s} ${s === 1 ? 'second' : 'seconds'} ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'day' : 'days'} ago`;
}
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
