import { hashPassword, verifyPassword } from '../auth.ts';
import type { Db, Sql } from '../db.ts';
import { HttpError, badRequest, forbidden, tooMany } from '../errors.ts';
import { newId } from '../ids.ts';

export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_LOCK_MINUTES = 15;
export const PIN_MAX_FAILURES = 5;
export const PIN_LOCK_MINUTES = 30;

const minutesLeft = (until: Date) => Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60_000));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

// ---------------------------------------------------------------- sessions

export async function startSession(db: Sql, userId: string, device: string): Promise<string> {
  const id = newId('ses');
  await db.query('INSERT INTO sessions (id, user_id, device) VALUES ($1, $2, $3)', [id, userId, device.slice(0, 120)]);
  return id;
}

/** True if the session exists, belongs to the user and hasn't been signed out. */
export async function sessionIsLive(db: Sql, sessionId: string, userId: string): Promise<boolean> {
  const rows = await db.query<{ id: string }>(
    `UPDATE sessions SET last_seen_at = now()
      WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
      RETURNING id`,
    [sessionId, userId],
  );
  return rows.length === 1;
}

export async function revokeSession(db: Sql, sessionId: string) {
  await db.query('UPDATE sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [sessionId]);
}

/** Signs out every device (optionally keeping this one). Returns how many were signed out. */
export async function revokeAllSessions(db: Sql, userId: string, keep?: string): Promise<number> {
  const rows = await db.query(
    `UPDATE sessions SET revoked_at = now()
      WHERE user_id = $1 AND revoked_at IS NULL AND ($2::text IS NULL OR id <> $2)
      RETURNING id`,
    [userId, keep ?? null],
  );
  return rows.length;
}

export async function listSessions(db: Sql, userId: string, current: string) {
  const rows = await db.query<{ id: string; device: string; created_at: Date; last_seen_at: Date }>(
    `SELECT id, device, created_at, last_seen_at FROM sessions
      WHERE user_id = $1 AND revoked_at IS NULL ORDER BY last_seen_at DESC LIMIT 20`,
    [userId],
  );
  return rows.map((s) => ({
    id: s.id,
    device: s.device || 'Unknown device',
    signedInAt: s.created_at.toISOString(),
    lastSeenAt: s.last_seen_at.toISOString(),
    current: s.id === current,
  }));
}

// ---------------------------------------------------------------- login lockout

/** Throws if too many wrong passwords were tried recently. Call before checking the password. */
export function assertLoginAllowed(lockedUntil: Date | null) {
  if (lockedUntil && lockedUntil.getTime() > Date.now()) {
    throw tooMany(`Too many wrong passwords. Try again in ${plural(minutesLeft(lockedUntil), 'minute')}.`, 'login_locked');
  }
}

export async function recordLoginFailure(db: Sql, userId: string) {
  await db.query(
    `UPDATE users SET
       login_failures = CASE WHEN login_failures + 1 >= $2 THEN 0 ELSE login_failures + 1 END,
       login_locked_until = CASE WHEN login_failures + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE login_locked_until END
     WHERE id = $1`,
    [userId, LOGIN_MAX_FAILURES, LOGIN_LOCK_MINUTES],
  );
}

export async function recordLoginSuccess(db: Sql, userId: string) {
  await db.query('UPDATE users SET login_failures = 0, login_locked_until = NULL WHERE id = $1', [userId]);
}

// ---------------------------------------------------------------- transaction PIN

const WEAK_PINS = new Set(['1234', '4321', '0000', '1212', '2580', '0852', '1122', '6969', '1004', '2000', '2468', '1357']);

export function checkPinStrength(pin: string) {
  if (!/^\d{4}$/.test(pin)) throw badRequest('Your PIN is 4 digits.');
  const d = [...pin].map(Number);
  const same = d.every((x) => x === d[0]);
  const up = d.every((x, i) => i === 0 || x === d[i - 1]! + 1);
  const down = d.every((x, i) => i === 0 || x === d[i - 1]! - 1);
  if (same || up || down || WEAK_PINS.has(pin)) throw badRequest('That PIN is too easy to guess. Pick another.');
}

/** Set or change the PIN. Needs the account password, so a stolen session alone can't set one. */
export async function setPin(db: Db, userId: string, password: string, pin: string) {
  checkPinStrength(pin);
  const [u] = await db.query<{ password_hash: string; login_locked_until: Date | null }>(
    'SELECT password_hash, login_locked_until FROM users WHERE id = $1',
    [userId],
  );
  if (!u) throw new HttpError(401, 'Account not found. Sign in again.');
  assertLoginAllowed(u.login_locked_until);
  if (!(await verifyPassword(password, u.password_hash))) {
    await recordLoginFailure(db, userId);
    throw forbidden('That password is wrong.', 'password_wrong');
  }
  await db.query('UPDATE users SET pin_hash = $2, pin_failures = 0, pin_locked_until = NULL WHERE id = $1', [userId, await hashPassword(pin)]);
}

/**
 * Checks the PIN before money leaves the wallet. Runs outside the payment's
 * transaction so a wrong guess is counted even though the payment rolls back.
 */
export async function requirePin(db: Sql, userId: string, pin: string | undefined) {
  const [u] = await db.query<{ pin_hash: string | null; pin_locked_until: Date | null }>(
    'SELECT pin_hash, pin_locked_until FROM users WHERE id = $1',
    [userId],
  );
  if (!u) throw new HttpError(401, 'Account not found. Sign in again.');
  if (!u.pin_hash) throw forbidden('Set a transaction PIN first. It keeps your wallet safe if someone gets your phone.', 'pin_not_set');
  if (u.pin_locked_until && u.pin_locked_until.getTime() > Date.now()) {
    throw tooMany(`Too many wrong PINs. Try again in ${plural(minutesLeft(u.pin_locked_until), 'minute')}.`, 'pin_locked');
  }
  if (!pin) throw forbidden('Enter your PIN.', 'pin_required');
  if (await verifyPassword(pin, u.pin_hash)) {
    await db.query('UPDATE users SET pin_failures = 0 WHERE id = $1 AND pin_failures <> 0', [userId]);
    return;
  }
  const [r] = await db.query<{ pin_failures: number; pin_locked_until: Date | null }>(
    `UPDATE users SET
       pin_failures = CASE WHEN pin_failures + 1 >= $2 THEN 0 ELSE pin_failures + 1 END,
       pin_locked_until = CASE WHEN pin_failures + 1 >= $2 THEN now() + make_interval(mins => $3) ELSE pin_locked_until END
     WHERE id = $1 RETURNING pin_failures, pin_locked_until`,
    [userId, PIN_MAX_FAILURES, PIN_LOCK_MINUTES],
  );
  if (r!.pin_locked_until && r!.pin_locked_until.getTime() > Date.now()) {
    throw tooMany(`Too many wrong PINs. Try again in ${plural(PIN_LOCK_MINUTES, 'minute')}.`, 'pin_locked');
  }
  const left = PIN_MAX_FAILURES - r!.pin_failures;
  throw forbidden(`Wrong PIN. ${plural(left, 'try')} left before it locks.`.replace('trys', 'tries'), 'pin_wrong');
}
