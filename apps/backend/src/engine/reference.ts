import { randomInt } from 'node:crypto';

/** Crockford base32: no I, L, O or U. */
export const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const BODY_LENGTH = 8;
const REFERENCE = /^STL-[0-9A-HJKMNP-TV-Z]{9}$/;

export type MatchMethod = 'exact' | 'normalized';

export function randomCode(length: number): string {
  let code = '';
  for (let i = 0; i < length; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

/** Luhn mod 32. Catches every wrong character and nearly every swap of neighbours. */
export function checkCharacter(body: string): string {
  let factor = 2;
  let sum = 0;
  for (let i = body.length - 1; i >= 0; i--) {
    const product = ALPHABET.indexOf(body[i]!) * factor;
    sum += Math.floor(product / 32) + (product % 32);
    factor = 3 - factor;
  }
  return ALPHABET[(32 - (sum % 32)) % 32]!;
}

export function newReference(): string {
  const body = randomCode(BODY_LENGTH);
  return `STL-${body}${checkCharacter(body)}`;
}

export const newOrderId = () => `ORD-${randomCode(10)}`;

/** Upper-cased body with look-alike letters replaced, or null when it is not shaped like a reference. */
export function referenceBody(memo: string): string | null {
  const text = memo.replace(/\s+/g, '').toUpperCase();
  if (!text.startsWith('STL')) return null;
  return text.slice(3).replaceAll('-', '').replaceAll('O', '0').replace(/[IL]/g, '1');
}

/** The reference a text memo stands for. Never guesses: a failed check character means no match. */
export function readReference(memo: string): { reference: string; method: MatchMethod } | null {
  if (REFERENCE.test(memo)) return { reference: memo, method: 'exact' };
  const body = referenceBody(memo);
  if (!body) return null;
  const reference = `STL-${body}`;
  if (!REFERENCE.test(reference)) return null;
  if (checkCharacter(body.slice(0, BODY_LENGTH)) !== body[BODY_LENGTH]) return null;
  return { reference, method: 'normalized' };
}

/** Number of single-character edits between two strings. Used for suggestions only. */
export function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    row = next;
  }
  return row[b.length]!;
}
