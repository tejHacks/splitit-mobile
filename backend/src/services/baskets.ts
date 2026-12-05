import type { Db, Sql } from '../db.ts';
import { badRequest, conflict, forbidden, notFound } from '../errors.ts';
import { newBasketCode, newId } from '../ids.ts';
import { NAIRA } from '../money.ts';
import { moveMoney } from './ledger.ts';
import { normalizeTag } from './users.ts';

export const MAX_BASKET = 50_000_000 * NAIRA;

export interface NewBasket {
  title: string;
  totalKobo: number;
  items: { name: string; amountKobo: number }[];
  shares: { label: string; tag?: string; amountKobo: number }[];
}

interface BasketRow {
  id: string; code: string; organizer_id: string; title: string; items: { name: string; amountKobo: number }[];
  total_kobo: number; held_kobo: number; status: string; created_at: Date; closed_at: Date | null;
}
interface ShareRow {
  id: string; position: number; label: string; user_id: string | null; amount_kobo: number; status: string;
  paid_at: Date | null; full_name: string | null; tag: string | null;
}

export async function createBasket(db: Db, organizerId: string, input: NewBasket) {
  const { totalKobo, items, shares } = input;
  if (!Number.isInteger(totalKobo) || totalKobo <= 0 || totalKobo > MAX_BASKET) throw badRequest('Enter the basket total.');
  if (items.length && items.reduce((s, i) => s + i.amountKobo, 0) !== totalKobo) throw badRequest('Item prices must add up to the total.');
  if (!shares.length) throw badRequest('Add at least one person.');
  if (shares.reduce((s, p) => s + p.amountKobo, 0) !== totalKobo) throw badRequest('Shares must add up to the total.');

  // Resolve @tags to accounts; each person can hold one share per basket.
  const userIds: (string | null)[] = [];
  for (const s of shares) {
    if (!s.tag) { userIds.push(null); continue; }
    const [u] = await db.query<{ id: string }>('SELECT id FROM users WHERE tag = $1', [normalizeTag(s.tag)]);
    if (!u) throw badRequest(`No one on SplitIt is ${normalizeTag(s.tag)}.`);
    if (userIds.includes(u.id)) throw badRequest(`${normalizeTag(s.tag)} is in the list twice.`);
    userIds.push(u.id);
  }

  const id = newId('bsk');
  return db.tx(async (sql) => {
    let code = newBasketCode();
    while ((await sql.query('SELECT 1 FROM baskets WHERE code = $1', [code])).length) code = newBasketCode();
    await sql.query(
      'INSERT INTO baskets (id, code, organizer_id, title, items, total_kobo) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, code, organizerId, input.title.trim(), JSON.stringify(items), totalKobo],
    );
    for (const [i, s] of shares.entries()) {
      await sql.query(
        'INSERT INTO shares (id, basket_id, position, label, user_id, amount_kobo) VALUES ($1, $2, $3, $4, $5, $6)',
        [newId('shr'), id, i, s.label.trim(), userIds[i], s.amountKobo],
      );
    }
    return basketView(sql, id, organizerId);
  });
}

export async function basketView(sql: Sql, basketId: string, viewerId: string) {
  const [b] = await sql.query<BasketRow & { organizer_name: string; organizer_tag: string }>(
    `SELECT b.*, u.full_name AS organizer_name, u.tag AS organizer_tag
       FROM baskets b JOIN users u ON u.id = b.organizer_id WHERE b.id = $1`,
    [basketId],
  );
  if (!b) throw notFound('Basket not found.');
  const shares = await sql.query<ShareRow>(
    `SELECT s.*, u.full_name, u.tag FROM shares s LEFT JOIN users u ON u.id = s.user_id
      WHERE s.basket_id = $1 ORDER BY s.position`,
    [basketId],
  );
  const mine = shares.find((s) => s.user_id === viewerId);
  return {
    id: b.id,
    code: b.code,
    title: b.title,
    items: b.items,
    totalKobo: b.total_kobo,
    heldKobo: b.held_kobo,
    collectedKobo: shares.filter((s) => s.status !== 'unpaid').reduce((n, s) => n + s.amount_kobo, 0),
    status: b.status,
    createdAt: b.created_at.toISOString(),
    closedAt: b.closed_at?.toISOString() ?? null,
    organizer: { fullName: b.organizer_name, tag: b.organizer_tag },
    isOrganizer: b.organizer_id === viewerId,
    myShareId: mine?.id ?? null,
    // Account ids never leave the server; people are identified by name and @tag.
    shares: shares.map((s) => ({
      id: s.id,
      label: s.label,
      amountKobo: s.amount_kobo,
      status: s.status,
      paidAt: s.paid_at?.toISOString() ?? null,
      person: s.user_id ? { fullName: s.full_name!, tag: s.tag! } : null,
      isMe: s.user_id === viewerId,
    })),
  };
}

export type BasketView = Awaited<ReturnType<typeof basketView>>;

export async function listBaskets(db: Db, userId: string) {
  const rows = await db.query<{ id: string }>(
    `SELECT DISTINCT b.id, b.created_at FROM baskets b LEFT JOIN shares s ON s.basket_id = b.id
      WHERE b.organizer_id = $1 OR s.user_id = $1 ORDER BY b.created_at DESC LIMIT 100`,
    [userId],
  );
  const out: BasketView[] = [];
  for (const r of rows) out.push(await basketView(db, r.id, userId));
  return out;
}

export function normalizeCode(raw: string) {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^SP/, '');
  return `SP-${c}`;
}

export async function findByCode(db: Db, raw: string, viewerId: string) {
  const [b] = await db.query<{ id: string }>('SELECT id FROM baskets WHERE code = $1', [normalizeCode(raw)]);
  if (!b) throw notFound('No basket has that code. Check it and try again.');
  return basketView(db, b.id, viewerId);
}

async function lockBasket(sql: Sql, basketId: string) {
  const [b] = await sql.query<BasketRow>('SELECT * FROM baskets WHERE id = $1 FOR UPDATE', [basketId]);
  if (!b) throw notFound('Basket not found.');
  return b;
}

async function lockShare(sql: Sql, basketId: string, shareId: string) {
  const [s] = await sql.query<ShareRow>('SELECT * FROM shares WHERE id = $1 AND basket_id = $2 FOR UPDATE', [shareId, basketId]);
  if (!s) throw notFound('That share is not in this basket.');
  return s;
}

async function claimInto(sql: Sql, basketId: string, share: ShareRow, userId: string) {
  if (share.user_id === userId) return;
  if (share.user_id) throw forbidden('Someone else already took this share.');
  const [existing] = await sql.query('SELECT 1 FROM shares WHERE basket_id = $1 AND user_id = $2', [basketId, userId]);
  if (existing) throw conflict('You already have a share in this basket.');
  await sql.query('UPDATE shares SET user_id = $2 WHERE id = $1', [share.id, userId]);
}

async function refreshFunded(sql: Sql, basketId: string) {
  const [{ unpaid }] = (await sql.query<{ unpaid: number }>(
    `SELECT count(*)::int AS unpaid FROM shares WHERE basket_id = $1 AND status = 'unpaid'`,
    [basketId],
  )) as [{ unpaid: number }];
  if (unpaid === 0) await sql.query(`UPDATE baskets SET status = 'funded' WHERE id = $1 AND status = 'collecting'`, [basketId]);
}

/** "That's me": attach an unnamed share to your account without paying yet. */
export async function claimShare(db: Db, userId: string, basketId: string, shareId: string) {
  return db.tx(async (sql) => {
    const b = await lockBasket(sql, basketId);
    if (b.status !== 'collecting') throw conflict('This basket is closed.');
    await claimInto(sql, basketId, await lockShare(sql, basketId, shareId), userId);
    return basketView(sql, basketId, userId);
  });
}

/** Pays a share from the wallet into the basket, where it's held until release or refund. */
export async function payShare(db: Db, userId: string, basketId: string, shareId: string) {
  return db.tx(async (sql) => {
    const b = await lockBasket(sql, basketId);
    if (b.status !== 'collecting') throw conflict('This basket is no longer collecting money.');
    const share = await lockShare(sql, basketId, shareId);
    if (share.status !== 'unpaid') throw conflict('This share is already paid.');
    await claimInto(sql, basketId, share, userId);

    await moveMoney(sql, {
      userId,
      deltaKobo: -share.amount_kobo,
      kind: 'share_payment',
      reference: `pay_${share.id}`,
      memo: `Paid share · ${b.title}`,
      basketId,
    });
    await sql.query(`UPDATE shares SET status = 'paid', paid_at = now() WHERE id = $1`, [share.id]);
    await sql.query('UPDATE baskets SET held_kobo = held_kobo + $2 WHERE id = $1', [basketId, share.amount_kobo]);
    await refreshFunded(sql, basketId);
    return basketView(sql, basketId, userId);
  });
}

/** Organizer only: someone paid by hand. No wallet money moves. */
export async function markCash(db: Db, userId: string, basketId: string, shareId: string) {
  return db.tx(async (sql) => {
    const b = await lockBasket(sql, basketId);
    if (b.organizer_id !== userId) throw forbidden('Only the organizer can do that.');
    if (b.status !== 'collecting') throw conflict('This basket is closed.');
    const share = await lockShare(sql, basketId, shareId);
    if (share.status !== 'unpaid') throw conflict('This share is already paid.');
    await sql.query(`UPDATE shares SET status = 'cash', paid_at = now() WHERE id = $1`, [share.id]);
    await refreshFunded(sql, basketId);
    return basketView(sql, basketId, userId);
  });
}

/** Organizer only, once everyone has paid: the held money moves to their wallet to go shopping. */
export async function releaseBasket(db: Db, userId: string, basketId: string) {
  return db.tx(async (sql) => {
    const b = await lockBasket(sql, basketId);
    if (b.organizer_id !== userId) throw forbidden('Only the organizer can do that.');
    if (b.status !== 'funded') throw conflict(b.status === 'collecting' ? 'Wait until everyone has paid.' : 'This basket is closed.');
    if (b.held_kobo > 0) {
      await moveMoney(sql, { userId, deltaKobo: b.held_kobo, kind: 'basket_release', reference: `rel_${b.id}`, memo: `Collected · ${b.title}`, basketId });
    }
    await sql.query(`UPDATE baskets SET status = 'released', held_kobo = 0, closed_at = now() WHERE id = $1`, [basketId]);
    return basketView(sql, basketId, userId);
  });
}

/** Organizer only, before release: everyone who paid from their wallet gets it back. */
export async function cancelBasket(db: Db, userId: string, basketId: string) {
  return db.tx(async (sql) => {
    const b = await lockBasket(sql, basketId);
    if (b.organizer_id !== userId) throw forbidden('Only the organizer can do that.');
    if (b.status === 'released' || b.status === 'cancelled') throw conflict('This basket is already closed.');
    const paid = await sql.query<{ id: string; user_id: string; amount_kobo: number }>(
      `SELECT id, user_id, amount_kobo FROM shares WHERE basket_id = $1 AND status = 'paid'`,
      [basketId],
    );
    for (const s of paid) {
      await moveMoney(sql, { userId: s.user_id, deltaKobo: s.amount_kobo, kind: 'refund', reference: `rfd_${s.id}`, memo: `Refund · ${b.title}`, basketId });
    }
    await sql.query(`UPDATE baskets SET status = 'cancelled', held_kobo = 0, closed_at = now() WHERE id = $1`, [basketId]);
    return basketView(sql, basketId, userId);
  });
}
