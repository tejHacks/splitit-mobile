import type { Deps } from '../deps.ts';
import type { Db } from '../db.ts';
import { badRequest, notFound } from '../errors.ts';
import { newId } from '../ids.ts';
import { DAILY_WITHDRAWAL_LIMIT, MAX_TOPUP, MIN_TOPUP, MIN_WITHDRAWAL, NAIRA, NEW_ACCOUNT_WITHDRAWAL_LIMIT, topupQuote, transferFee } from '../money.ts';
import { PaystackError, type ChargeStatus } from '../paystack.ts';
import { moveMoney } from './ledger.ts';

const naira = (kobo: number) => `₦${(kobo / NAIRA).toLocaleString('en-NG')}`;

export async function walletView(db: Db, userId: string) {
  const [u] = await db.query<{ balance_kobo: number }>('SELECT balance_kobo FROM users WHERE id = $1', [userId]);
  if (!u) throw notFound('Account not found');
  const rows = await db.query<{
    id: number; kind: string; amount_kobo: number; balance_after: number; memo: string; basket_id: string | null; created_at: Date;
  }>('SELECT id, kind, amount_kobo, balance_after, memo, basket_id, created_at FROM ledger WHERE user_id = $1 ORDER BY id DESC LIMIT 100', [userId]);
  const pending = await db.query<{ reference: string; amount_kobo: number; created_at: Date }>(
    `SELECT reference, amount_kobo, created_at FROM withdrawals WHERE user_id = $1 AND status = 'pending' ORDER BY created_at DESC`,
    [userId],
  );
  return {
    balanceKobo: u.balance_kobo,
    activity: rows.map((r) => ({
      id: String(r.id),
      kind: r.kind,
      amountKobo: r.amount_kobo,
      balanceAfterKobo: r.balance_after,
      memo: r.memo,
      basketId: r.basket_id,
      at: r.created_at.toISOString(),
    })),
    pendingWithdrawals: pending.map((w) => ({ reference: w.reference, amountKobo: w.amount_kobo, at: w.created_at.toISOString() })),
  };
}

// ---------- Adding money ----------

function checkTopupAmount(amountKobo: number) {
  if (!Number.isInteger(amountKobo) || amountKobo < MIN_TOPUP || amountKobo > MAX_TOPUP) {
    throw badRequest(`Add between ${naira(MIN_TOPUP)} and ${naira(MAX_TOPUP)}.`);
  }
}

export async function startTopup(deps: Deps, userId: string, amountKobo: number) {
  checkTopupAmount(amountKobo);
  const [user] = await deps.db.query<{ email: string }>('SELECT email FROM users WHERE id = $1', [userId]);
  if (!user) throw notFound('Account not found');

  const quote = topupQuote(amountKobo);
  const reference = newId('tp');
  await deps.db.query('INSERT INTO topups (reference, user_id, amount_kobo, fee_kobo) VALUES ($1, $2, $3, $4)', [
    reference, userId, quote.amountKobo, quote.feeKobo,
  ]);
  try {
    const { authorizationUrl } = await deps.payments.initialize({
      email: user.email,
      amountKobo: quote.chargeKobo,
      reference,
      callbackUrl: `${deps.config.publicUrl}/paystack/callback`,
      metadata: { purpose: 'wallet_topup', userId },
    });
    return { reference, authorizationUrl, ...quote };
  } catch (err) {
    await deps.db.query(`UPDATE topups SET status = 'failed', completed_at = now() WHERE reference = $1`, [reference]);
    throw err;
  }
}

/**
 * Applies a charge result from Paystack (a signed webhook, or our own verify call).
 * Credits the wallet at most once, and only for the full amount in Naira.
 */
export async function completeTopup(
  deps: Deps,
  reference: string,
  charge: { status: ChargeStatus; amountKobo: number; currency: string },
) {
  return deps.db.tx(async (sql) => {
    const [t] = await sql.query<{ user_id: string; amount_kobo: number; fee_kobo: number; status: string }>(
      'SELECT user_id, amount_kobo, fee_kobo, status FROM topups WHERE reference = $1 FOR UPDATE',
      [reference],
    );
    if (!t || t.status !== 'pending') return t?.status ?? null;

    if (charge.status === 'success') {
      if (charge.currency !== 'NGN' || charge.amountKobo < t.amount_kobo + t.fee_kobo) {
        deps.log('topup amount mismatch, left pending for review', { reference, paid: charge.amountKobo, expected: t.amount_kobo + t.fee_kobo });
        return 'pending';
      }
      await sql.query(`UPDATE topups SET status = 'success', completed_at = now() WHERE reference = $1`, [reference]);
      await moveMoney(sql, { userId: t.user_id, deltaKobo: t.amount_kobo, kind: 'topup', reference, memo: 'Added money' });
      return 'success';
    }
    if (charge.status === 'failed') {
      await sql.query(`UPDATE topups SET status = 'failed', completed_at = now() WHERE reference = $1`, [reference]);
      return 'failed';
    }
    return 'pending'; // abandoned or still processing: the user may still finish paying
  });
}

/** Called by the app when it returns from checkout. Never trusts the app: asks Paystack. */
export async function confirmTopup(deps: Deps, userId: string, reference: string) {
  const [t] = await deps.db.query<{ status: string; amount_kobo: number }>(
    'SELECT status, amount_kobo FROM topups WHERE reference = $1 AND user_id = $2',
    [reference, userId],
  );
  if (!t) throw notFound('Top-up not found');
  let status = t.status;
  if (status === 'pending') status = (await completeTopup(deps, reference, await deps.payments.verify(reference))) ?? status;
  const [u] = await deps.db.query<{ balance_kobo: number }>('SELECT balance_kobo FROM users WHERE id = $1', [userId]);
  return { reference, status, amountKobo: t.amount_kobo, balanceKobo: u!.balance_kobo };
}

// ---------- Withdrawing to a bank ----------

export async function resolveBankAccount(deps: Deps, bankCode: string, accountNumber: string) {
  if (!/^\d{10}$/.test(accountNumber)) throw badRequest('Account numbers are 10 digits.');
  const bank = (await deps.payments.listBanks()).find((b) => b.code === bankCode);
  if (!bank) throw badRequest('Pick a bank from the list.');
  const { accountName } = await deps.payments.resolveAccount(accountNumber, bankCode);
  return { bankName: bank.name, bankCode, accountNumber, accountName };
}

export async function withdraw(deps: Deps, userId: string, input: { amountKobo: number; bankCode: string; accountNumber: string }) {
  const { amountKobo } = input;
  if (!Number.isInteger(amountKobo) || amountKobo < MIN_WITHDRAWAL) throw badRequest(`The smallest withdrawal is ${naira(MIN_WITHDRAWAL)}.`);
  const account = await resolveBankAccount(deps, input.bankCode, input.accountNumber);
  const feeKobo = transferFee(amountKobo);
  const reference = newId('wd');
  const memo = `To ${account.bankName} ••${account.accountNumber.slice(-4)}`;

  await deps.db.tx(async (sql) => {
    // Lock the user first so two withdrawals at once can't both slip under the limit.
    const [u] = await sql.query<{ is_new: boolean }>(
      `SELECT created_at > now() - interval '24 hours' AS is_new FROM users WHERE id = $1 FOR UPDATE`,
      [userId],
    );
    const [{ sent }] = (await sql.query<{ sent: number }>(
      `SELECT COALESCE(SUM(amount_kobo), 0)::bigint AS sent FROM withdrawals
        WHERE user_id = $1 AND status IN ('pending', 'success') AND created_at > now() - interval '24 hours'`,
      [userId],
    )) as [{ sent: number }];
    const limit = u?.is_new ? NEW_ACCOUNT_WITHDRAWAL_LIMIT : DAILY_WITHDRAWAL_LIMIT;
    if (sent + amountKobo > limit) {
      const left = Math.max(0, limit - sent);
      throw badRequest(
        u?.is_new
          ? `New accounts can send up to ${naira(limit)} to banks in their first day. You can send ${naira(left)} more today.`
          : `You can send up to ${naira(limit)} to banks in 24 hours. You can send ${naira(left)} more today.`,
      );
    }
    await moveMoney(sql, { userId, deltaKobo: -(amountKobo + feeKobo), kind: 'withdrawal', reference, memo });
    await sql.query(
      `INSERT INTO withdrawals (reference, user_id, amount_kobo, fee_kobo, bank_name, account_number, account_name)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [reference, userId, amountKobo, feeKobo, account.bankName, account.accountNumber, account.accountName],
    );
  });

  // The wallet is debited first, so money can't be spent twice while the transfer runs.
  // If Paystack clearly refuses, the money goes straight back.
  try {
    const { status } = await deps.payments.transfer({ ...account, amountKobo, reference, reason: 'SplitIt withdrawal' });
    if (status !== 'pending') await settleWithdrawal(deps, reference, status);
  } catch (err) {
    if (err instanceof PaystackError) await settleWithdrawal(deps, reference, 'failed');
    else deps.log('transfer outcome unknown; waiting for webhook', { reference, error: String(err) });
  }

  const [w] = await deps.db.query<{ status: string }>('SELECT status FROM withdrawals WHERE reference = $1', [reference]);
  return { reference, status: w!.status, amountKobo, feeKobo, ...account };
}

/** Final word on a transfer (from Paystack or our own call). Refunds a failed one exactly once. */
export async function settleWithdrawal(deps: Deps, reference: string, outcome: 'success' | 'failed' | 'reversed') {
  await deps.db.tx(async (sql) => {
    const [w] = await sql.query<{ user_id: string; amount_kobo: number; fee_kobo: number; status: string }>(
      'SELECT user_id, amount_kobo, fee_kobo, status FROM withdrawals WHERE reference = $1 FOR UPDATE',
      [reference],
    );
    if (!w) return;
    if (outcome === 'success') {
      if (w.status === 'pending') await sql.query(`UPDATE withdrawals SET status = 'success', completed_at = now() WHERE reference = $1`, [reference]);
      return;
    }
    if (w.status === 'failed' || w.status === 'reversed') return;
    await sql.query('UPDATE withdrawals SET status = $2, completed_at = now() WHERE reference = $1', [reference, outcome]);
    await moveMoney(sql, {
      userId: w.user_id,
      deltaKobo: w.amount_kobo + w.fee_kobo,
      kind: 'withdrawal_reversal',
      reference: `${reference}_back`,
      memo: 'Withdrawal returned to wallet',
    });
  });
}
