import { createHmac, timingSafeEqual } from 'node:crypto';
import { HttpError } from './errors.ts';

export type ChargeStatus = 'success' | 'failed' | 'abandoned' | 'pending';

export interface Bank {
  name: string;
  code: string;
}

/** Everything SplitIt needs from a payment provider. */
export interface Payments {
  readonly live: boolean;
  initialize(input: {
    email: string;
    amountKobo: number;
    reference: string;
    callbackUrl: string;
    metadata: Record<string, string>;
  }): Promise<{ authorizationUrl: string }>;
  verify(reference: string): Promise<{ status: ChargeStatus; amountKobo: number; currency: string }>;
  listBanks(): Promise<Bank[]>;
  resolveAccount(accountNumber: string, bankCode: string): Promise<{ accountName: string }>;
  transfer(input: {
    amountKobo: number;
    reference: string;
    accountNumber: string;
    bankCode: string;
    accountName: string;
    reason: string;
  }): Promise<{ status: 'success' | 'pending' | 'failed' }>;
  verifyWebhook(rawBody: Buffer, signature: string | undefined): boolean;
}

/** Paystack said no (4xx): safe to treat as a definite failure. */
export class PaystackError extends HttpError {}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function paystack(secretKey: string, fetchImpl: FetchLike = fetch): Payments {
  const base = 'https://api.paystack.co';

  async function call<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const res = await fetchImpl(`${base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as { status?: boolean; message?: string; data?: T };
    if (res.status === 401) throw new HttpError(502, 'Payments are not set up correctly on the server.');
    if (res.status >= 400 && res.status < 500) throw new PaystackError(400, json.message ?? 'Paystack refused the request');
    if (!res.ok || !json.status) throw new HttpError(502, 'Paystack is not responding. Try again shortly.');
    return json.data as T;
  }

  let banks: Bank[] | undefined;

  return {
    live: true,
    async initialize({ email, amountKobo, reference, callbackUrl, metadata }) {
      const data = await call<{ authorization_url: string }>('POST', '/transaction/initialize', {
        email,
        amount: amountKobo,
        currency: 'NGN',
        reference,
        callback_url: callbackUrl,
        channels: ['card', 'bank_transfer', 'ussd', 'bank'],
        metadata,
      });
      return { authorizationUrl: data.authorization_url };
    },
    async verify(reference) {
      const data = await call<{ status: string; amount: number; currency: string }>(
        'GET',
        `/transaction/verify/${encodeURIComponent(reference)}`,
      );
      const status = (['success', 'failed', 'abandoned'].includes(data.status) ? data.status : 'pending') as ChargeStatus;
      return { status, amountKobo: data.amount, currency: data.currency };
    },
    async listBanks() {
      banks ??= (await call<{ name: string; code: string; active: boolean }[]>('GET', '/bank?country=nigeria&currency=NGN'))
        .filter((b) => b.active)
        .map((b) => ({ name: b.name, code: b.code }));
      return banks;
    },
    async resolveAccount(accountNumber, bankCode) {
      const q = new URLSearchParams({ account_number: accountNumber, bank_code: bankCode });
      const data = await call<{ account_name: string }>('GET', `/bank/resolve?${q}`);
      return { accountName: data.account_name };
    },
    async transfer({ amountKobo, reference, accountNumber, bankCode, accountName, reason }) {
      const recipient = await call<{ recipient_code: string }>('POST', '/transferrecipient', {
        type: 'nuban',
        name: accountName,
        account_number: accountNumber,
        bank_code: bankCode,
        currency: 'NGN',
      });
      const data = await call<{ status: string }>('POST', '/transfer', {
        source: 'balance',
        amount: amountKobo,
        recipient: recipient.recipient_code,
        reference,
        reason,
      });
      return { status: data.status === 'success' ? 'success' : data.status === 'failed' ? 'failed' : 'pending' };
    },
    verifyWebhook(rawBody, signature) {
      if (!signature) return false;
      const expected = createHmac('sha512', secretKey).update(rawBody).digest();
      const given = Buffer.from(signature, 'hex');
      return given.length === expected.length && timingSafeEqual(given, expected);
    },
  };
}

/**
 * No keys? Payments still work end to end against a fake checkout page served
 * by this API (/dev/checkout/:reference). No real money moves.
 */
export function mockPayments(publicUrl: string): Payments & { markPaid(reference: string, amountKobo: number): void } {
  const paid = new Map<string, number>();
  const banks: Bank[] = [
    { name: 'Access Bank', code: '044' },
    { name: 'First Bank of Nigeria', code: '011' },
    { name: 'GTBank', code: '058' },
    { name: 'Kuda Bank', code: '50211' },
    { name: 'Moniepoint MFB', code: '50515' },
    { name: 'OPay', code: '999992' },
    { name: 'United Bank For Africa', code: '033' },
    { name: 'Zenith Bank', code: '057' },
  ];
  return {
    live: false,
    markPaid: (reference, amountKobo) => void paid.set(reference, amountKobo),
    async initialize({ reference }) {
      return { authorizationUrl: `${publicUrl}/dev/checkout/${reference}` };
    },
    async verify(reference) {
      const amount = paid.get(reference);
      return amount === undefined
        ? { status: 'pending', amountKobo: 0, currency: 'NGN' }
        : { status: 'success', amountKobo: amount, currency: 'NGN' };
    },
    listBanks: async () => banks,
    async resolveAccount(accountNumber, bankCode) {
      if (!/^\d{10}$/.test(accountNumber) || !banks.some((b) => b.code === bankCode)) {
        throw new PaystackError(400, 'Could not resolve account name. Check the number and bank.');
      }
      return { accountName: `TEST ACCOUNT ${accountNumber.slice(-4)}` };
    },
    // Test-mode convention: an account number ending in 0000 fails, so the reversal path can be shown.
    transfer: async ({ accountNumber }) => ({ status: accountNumber.endsWith('0000') ? 'failed' : 'success' }),
    verifyWebhook: () => false,
  };
}
