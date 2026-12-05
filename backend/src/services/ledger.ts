import type { Sql } from '../db.ts';
import { HttpError, notFound } from '../errors.ts';

export type LedgerKind = 'topup' | 'share_payment' | 'basket_release' | 'refund' | 'withdrawal' | 'withdrawal_reversal';

/**
 * The only way a balance changes. Must run inside a transaction: it locks the
 * user's row, refuses to go below zero, and writes the ledger entry. The ledger
 * reference is unique, so the same movement can never be applied twice.
 */
export async function moveMoney(
  sql: Sql,
  m: { userId: string; deltaKobo: number; kind: LedgerKind; reference: string; memo: string; basketId?: string },
): Promise<number> {
  const [u] = await sql.query<{ balance_kobo: number }>('SELECT balance_kobo FROM users WHERE id = $1 FOR UPDATE', [m.userId]);
  if (!u) throw notFound('Account not found');
  const after = u.balance_kobo + m.deltaKobo;
  if (after < 0) throw new HttpError(402, 'Not enough money in your wallet. Add money first.');
  await sql.query('UPDATE users SET balance_kobo = $2 WHERE id = $1', [m.userId, after]);
  await sql.query(
    `INSERT INTO ledger (user_id, kind, amount_kobo, balance_after, reference, basket_id, memo)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [m.userId, m.kind, m.deltaKobo, after, m.reference, m.basketId ?? null, m.memo],
  );
  return after;
}
