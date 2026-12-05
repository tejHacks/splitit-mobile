import { randomInt } from 'node:crypto';
import { hashPassword, verifyPassword } from '../auth.ts';
import type { Db } from '../db.ts';
import { HttpError, badRequest, conflict, notFound } from '../errors.ts';
import { newId } from '../ids.ts';

export function normalizePhone(raw: string): string {
  let p = raw.replace(/[\s()-]/g, '');
  if (/^0\d{10}$/.test(p)) p = `+234${p.slice(1)}`; // 0803… → +234803…
  else if (/^234\d{10}$/.test(p)) p = `+${p}`;
  if (!/^\+\d{10,15}$/.test(p)) throw badRequest('Enter a valid phone number, e.g. 0803 123 4567.');
  return p;
}

export const normalizeTag = (raw: string) => {
  const t = raw.trim().toLowerCase().replace(/^@/, '');
  return `@${t}`;
};

interface UserRow {
  id: string; full_name: string; email: string; phone: string; tag: string; balance_kobo: number; password_hash: string;
}

export const publicUser = (u: Omit<UserRow, 'password_hash'>) => ({
  id: u.id, fullName: u.full_name, email: u.email, phone: u.phone, tag: u.tag, balanceKobo: u.balance_kobo,
});

export async function signup(db: Db, input: { fullName: string; email: string; phone: string; password: string }) {
  const email = input.email.trim().toLowerCase();
  const phone = normalizePhone(input.phone);
  const fullName = input.fullName.trim().replace(/\s+/g, ' ');
  const passwordHash = await hashPassword(input.password);
  const base = (fullName.split(' ')[0] ?? 'user').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'user';

  for (let attempt = 0; attempt < 8; attempt++) {
    const tag = `@${base}${randomInt(10, attempt < 4 ? 1000 : 100000)}`;
    try {
      const [row] = await db.query<UserRow>(
        `INSERT INTO users (id, full_name, email, phone, tag, password_hash) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
        [newId('usr'), fullName, email, phone, tag, passwordHash],
      );
      return publicUser(row!);
    } catch (err) {
      const e = err as { code?: string; constraint?: string; message?: string };
      if (e.code !== '23505') throw err;
      const which = `${e.constraint ?? ''} ${e.message ?? ''}`;
      if (which.includes('email')) throw conflict('That email already has an account. Sign in instead.');
      if (which.includes('phone')) throw conflict('That phone number already has an account. Sign in instead.');
      // tag clash: try another number
    }
  }
  throw new HttpError(500, 'Could not create your account. Try again.');
}

export async function login(db: Db, identifier: string, password: string) {
  const id = identifier.trim();
  let column = 'email', value = id.toLowerCase();
  if (id.startsWith('@')) [column, value] = ['tag', normalizeTag(id)];
  else if (!id.includes('@')) {
    try { [column, value] = ['phone', normalizePhone(id)]; } catch { /* fall through to a generic failure */ }
  }
  const [u] = await db.query<UserRow>(`SELECT * FROM users WHERE ${column} = $1`, [value]);
  // Same message and similar timing whether the account exists or not.
  const ok = await verifyPassword(password, u?.password_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$AAAA');
  if (!u || !ok) throw new HttpError(401, 'Wrong email/phone or password.');
  return publicUser(u);
}

export async function me(db: Db, userId: string) {
  const [u] = await db.query<UserRow>('SELECT * FROM users WHERE id = $1', [userId]);
  if (!u) throw new HttpError(401, 'Account not found. Sign in again.');
  return publicUser(u);
}

/** For adding friends to a basket by @tag. Only name and tag are public. */
export async function findByTag(db: Db, raw: string) {
  const [u] = await db.query<{ full_name: string; tag: string }>('SELECT full_name, tag FROM users WHERE tag = $1', [normalizeTag(raw)]);
  if (!u) throw notFound(`No one on SplitIt is ${normalizeTag(raw)}.`);
  return { fullName: u.full_name, tag: u.tag };
}
