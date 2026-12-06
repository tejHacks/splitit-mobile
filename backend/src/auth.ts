import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { SignJWT, jwtVerify } from 'jose';
import { HttpError } from './errors.ts';

const KEYLEN = 64;
const scryptAsync = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, KEYLEN, { N: 16384, r: 8, p: 1 }, (err, key) => (err ? reject(err) : resolve(key))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, salt, hash] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'));
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export interface Claims {
  userId: string;
  sessionId: string;
}

export interface Tokens {
  sign(claims: Claims): Promise<string>;
  verify(token: string): Promise<Claims>;
}

export function makeTokens(secret: string): Tokens {
  const key = new TextEncoder().encode(secret);
  return {
    sign: ({ userId, sessionId }) =>
      new SignJWT({ sid: sessionId })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(userId)
        .setAudience('splitit-app')
        .setIssuedAt()
        .setExpirationTime('30d')
        .sign(key),
    async verify(token) {
      const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'], audience: 'splitit-app' });
      if (!payload.sub || typeof payload.sid !== 'string') throw new Error('incomplete token');
      return { userId: payload.sub, sessionId: payload.sid };
    },
  };
}

/** Valid signature isn't enough: the session must still be live, so signing out really ends it. */
export function requireAuth(tokens: Tokens, sessionIsLive: (sessionId: string, userId: string) => Promise<boolean>) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) return next(new HttpError(401, 'Sign in to continue'));
    let claims: Claims;
    try {
      claims = await tokens.verify(header.slice(7));
    } catch {
      return next(new HttpError(401, 'Your session has expired. Sign in again.'));
    }
    try {
      if (!(await sessionIsLive(claims.sessionId, claims.userId))) return next(new HttpError(401, 'You were signed out. Sign in again.'));
    } catch (err) {
      return next(err);
    }
    res.locals.userId = claims.userId;
    res.locals.sessionId = claims.sessionId;
    next();
  };
}

export const userId = (res: Response): string => res.locals.userId as string;
export const sessionId = (res: Response): string => res.locals.sessionId as string;
