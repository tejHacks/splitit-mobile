// Money is integer kobo everywhere (₦1 = 100 kobo).

export const NAIRA = 100;
export const MIN_TOPUP = 100 * NAIRA;
export const MAX_TOPUP = 1_000_000 * NAIRA;
export const MIN_WITHDRAWAL = 100 * NAIRA;
/** Most that can leave the wallet for banks in any 24 hours. */
export const DAILY_WITHDRAWAL_LIMIT = 500_000 * NAIRA;
/** Lower cap for accounts under a day old: slows down "top up with a stolen card, cash out at once". */
export const NEW_ACCOUNT_WITHDRAWAL_LIMIT = 20_000 * NAIRA;

/**
 * Paystack's fee for a local Naira charge of `chargeKobo`:
 * 1.5% + ₦100, the ₦100 waived under ₦2,500, capped at ₦2,000.
 */
export function paystackChargeFee(chargeKobo: number): number {
  const flat = chargeKobo >= 2_500 * NAIRA ? 100 * NAIRA : 0;
  return Math.min(Math.ceil(chargeKobo * 0.015) + flat, 2_000 * NAIRA);
}

/**
 * What to charge the card so the wallet receives exactly `amountKobo` after
 * Paystack takes its fee. The user sees and pays the fee; SplitIt adds nothing.
 */
export function topupQuote(amountKobo: number): { amountKobo: number; feeKobo: number; chargeKobo: number } {
  let charge = amountKobo;
  // charge = amount + fee(charge). fee() only grows, so this climbs to the smallest
  // charge that works, in a few steps.
  for (let i = 0; i < 20; i++) {
    const next = amountKobo + paystackChargeFee(charge);
    if (next === charge) break;
    charge = next;
  }
  return { amountKobo, feeKobo: charge - amountKobo, chargeKobo: charge };
}

/** Paystack transfer fee: ₦10 up to ₦5,000, ₦25 up to ₦50,000, ₦50 above. */
export function transferFee(amountKobo: number): number {
  if (amountKobo <= 5_000 * NAIRA) return 10 * NAIRA;
  if (amountKobo <= 50_000 * NAIRA) return 25 * NAIRA;
  return 50 * NAIRA;
}

/** Splits a total across n people; the leftover kobo go to the first few, so shares always add up. */
export function evenSplit(totalKobo: number, n: number): number[] {
  if (!Number.isInteger(totalKobo) || totalKobo <= 0) throw new Error('total must be a positive whole number of kobo');
  if (!Number.isInteger(n) || n <= 0) throw new Error('need at least one person');
  const base = Math.floor(totalKobo / n);
  const extra = totalKobo - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}
