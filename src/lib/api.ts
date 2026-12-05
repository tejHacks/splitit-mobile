import Constants from 'expo-constants';
import type { Bank, Basket, User, Wallet } from './types';

// In development the API runs on the same computer as Metro, so reuse Metro's host:
// the simulator gets localhost, a phone on Wi-Fi gets the laptop's LAN address.
const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? `http://${devHost ?? 'localhost'}:4000`;

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let token: string | null = null;
let onUnauthorized: () => void = () => {};
export const setToken = (t: string | null) => void (token = t);
export const setOnUnauthorized = (fn: () => void) => void (onUnauthorized = fn);

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Can't reach SplitIt. Check your connection.");
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && token) onUnauthorized();
    throw new ApiError(res.status, json?.error ?? `Something went wrong (${res.status}).`);
  }
  return json as T;
}

type Session = { user: User; token: string };

export const api = {
  health: () => request<{ ok: boolean; payments: 'paystack' | 'mock' }>('GET', '/health'),
  signup: (b: { fullName: string; email: string; phone: string; password: string }) => request<Session>('POST', '/auth/signup', b),
  login: (b: { identifier: string; password: string }) => request<Session>('POST', '/auth/login', b),
  me: () => request<User>('GET', '/me'),
  findUser: (tag: string) => request<{ fullName: string; tag: string }>('GET', `/users/${encodeURIComponent(tag)}`),

  wallet: () => request<Wallet>('GET', '/wallet'),
  startTopup: (amountKobo: number) =>
    request<{ reference: string; authorizationUrl: string; amountKobo: number; feeKobo: number; chargeKobo: number }>('POST', '/wallet/topups', { amountKobo }),
  confirmTopup: (reference: string) =>
    request<{ reference: string; status: 'pending' | 'success' | 'failed'; amountKobo: number; balanceKobo: number }>('POST', `/wallet/topups/${encodeURIComponent(reference)}/confirm`),
  banks: () => request<Bank[]>('GET', '/banks'),
  resolveAccount: (bankCode: string, accountNumber: string) =>
    request<{ bankName: string; accountName: string }>('POST', '/banks/resolve', { bankCode, accountNumber }),
  withdraw: (b: { amountKobo: number; bankCode: string; accountNumber: string }) =>
    request<{ status: 'pending' | 'success' | 'failed'; amountKobo: number; feeKobo: number; bankName: string; accountName: string }>('POST', '/wallet/withdrawals', b),

  baskets: () => request<Basket[]>('GET', '/baskets'),
  basket: (id: string) => request<Basket>('GET', `/baskets/${encodeURIComponent(id)}`),
  basketByCode: (code: string) => request<Basket>('GET', `/baskets/code/${encodeURIComponent(code)}`),
  createBasket: (b: { title: string; totalKobo: number; items: { name: string; amountKobo: number }[]; shares: { label: string; tag?: string; amountKobo: number }[] }) =>
    request<Basket>('POST', '/baskets', b),
  claimShare: (id: string, shareId: string) => request<Basket>('POST', `/baskets/${id}/shares/${shareId}/claim`),
  payShare: (id: string, shareId: string) => request<Basket>('POST', `/baskets/${id}/shares/${shareId}/pay`),
  markCash: (id: string, shareId: string) => request<Basket>('POST', `/baskets/${id}/shares/${shareId}/cash`),
  release: (id: string) => request<Basket>('POST', `/baskets/${id}/release`),
  cancel: (id: string) => request<Basket>('POST', `/baskets/${id}/cancel`),
};
