export interface User {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  tag: string;
  balanceKobo: number;
  hasPin: boolean;
}

export type ShareStatus = 'unpaid' | 'paid' | 'cash';
export type BasketStatus = 'collecting' | 'funded' | 'released' | 'cancelled';

export interface Share {
  id: string;
  label: string;
  amountKobo: number;
  status: ShareStatus;
  paidAt: string | null;
  person: { fullName: string; tag: string } | null;
  isMe: boolean;
}

export interface Basket {
  id: string;
  code: string;
  title: string;
  items: { name: string; amountKobo: number }[];
  totalKobo: number;
  heldKobo: number;
  collectedKobo: number;
  status: BasketStatus;
  createdAt: string;
  closedAt: string | null;
  organizer: { fullName: string; tag: string };
  isOrganizer: boolean;
  myShareId: string | null;
  shares: Share[];
}

export type LedgerKind = 'topup' | 'share_payment' | 'basket_release' | 'refund' | 'withdrawal' | 'withdrawal_reversal';

export interface Wallet {
  balanceKobo: number;
  activity: { id: string; kind: LedgerKind; amountKobo: number; balanceAfterKobo: number; memo: string; basketId: string | null; at: string }[];
  pendingWithdrawals: { reference: string; amountKobo: number; at: string }[];
}

export interface Bank {
  name: string;
  code: string;
}

export interface Device {
  id: string;
  device: string;
  signedInAt: string;
  lastSeenAt: string;
  current: boolean;
}
