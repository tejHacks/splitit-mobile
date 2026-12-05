// Money is integer kobo everywhere. Mirrors backend/src/money.ts for previews;
// the server's numbers are the ones that count.

export const NAIRA = 100;

const grouped = new Intl.NumberFormat('en-NG', { maximumFractionDigits: 0 });

/** 4250050 → { whole: "₦42,500", kobo: ".50" } so the kobo can be set smaller. */
export function splitNaira(kobo: number) {
  const sign = kobo < 0 ? '−' : '';
  const abs = Math.abs(kobo);
  return { whole: `${sign}₦${grouped.format(Math.floor(abs / NAIRA))}`, kobo: `.${String(abs % NAIRA).padStart(2, '0')}` };
}

/** Plain text, for messages and labels. Drops ".00". */
export function naira(kobo: number) {
  const { whole, kobo: k } = splitNaira(kobo);
  return k === '.00' ? whole : whole + k;
}

/** What someone typed ("12,500.5") → kobo, or null if it isn't an amount. */
export function parseNaira(text: string): number | null {
  const clean = text.replace(/[₦,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return null;
  const [w, f = ''] = clean.split('.');
  return Number(w) * NAIRA + Number(f.padEnd(2, '0'));
}

export function evenSplit(totalKobo: number, n: number): number[] {
  if (n <= 0 || totalKobo <= 0) return [];
  const base = Math.floor(totalKobo / n);
  const extra = totalKobo - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < extra ? 1 : 0));
}

function paystackChargeFee(chargeKobo: number) {
  const flat = chargeKobo >= 2_500 * NAIRA ? 100 * NAIRA : 0;
  return Math.min(Math.ceil(chargeKobo * 0.015) + flat, 2_000 * NAIRA);
}

export function topupQuote(amountKobo: number) {
  let charge = amountKobo;
  for (let i = 0; i < 20; i++) {
    const next = amountKobo + paystackChargeFee(charge);
    if (next === charge) break;
    charge = next;
  }
  return { amountKobo, feeKobo: charge - amountKobo, chargeKobo: charge };
}

export function transferFee(amountKobo: number) {
  if (amountKobo <= 5_000 * NAIRA) return 10 * NAIRA;
  if (amountKobo <= 50_000 * NAIRA) return 25 * NAIRA;
  return 50 * NAIRA;
}
