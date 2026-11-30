/** Stellar amounts as whole stroops. 1 unit = 10,000,000 stroops. No floating point anywhere. */
const SCALE = 10_000_000n;
export const MAX_STROOPS = 9_223_372_036_854_775_807n;
const AMOUNT = /^(\d{1,12})(?:\.(\d{1,7}))?$/;

export function parseAmount(text: string): bigint {
  const match = AMOUNT.exec(text);
  if (!match) throw new Error('Amount must be a number with at most 7 decimal places.');
  const stroops = BigInt(match[1]!) * SCALE + BigInt((match[2] ?? '').padEnd(7, '0'));
  if (stroops > MAX_STROOPS) throw new Error('Amount is too large.');
  return stroops;
}

/** Always 7 decimal places, the way Stellar prints amounts. */
export function formatAmount(stroops: bigint): string {
  const sign = stroops < 0n ? '-' : '';
  const value = stroops < 0n ? -stroops : stroops;
  return `${sign}${value / SCALE}.${(value % SCALE).toString().padStart(7, '0')}`;
}
