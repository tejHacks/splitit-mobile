import { randomBytes, randomInt } from 'node:crypto';

/** e.g. usr_3f9c0a1b2c3d4e5f6a7b. Paystack references must be 16–50 chars of [a-z0-9_-]. */
export const newId = (prefix: string) => `${prefix}_${randomBytes(10).toString('hex')}`;

// No 0/O, 1/I/L, so a code read aloud or off a screenshot is typed right.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export function newBasketCode(): string {
  let s = '';
  for (let i = 0; i < 6; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `SP-${s}`;
}
