import { createHmac } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { makeTokens } from '../src/auth.ts';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { connectPglite } from '../src/db.ts';
import { mockPayments, type Payments } from '../src/paystack.ts';

export async function startApi(opts: { payments?: (publicUrl: string) => Payments } = {}) {
  const config = loadConfig({ NODE_ENV: 'test', PUBLIC_URL: 'http://api.test' } as NodeJS.ProcessEnv);
  const db = await connectPglite();
  const payments = opts.payments?.(config.publicUrl) ?? mockPayments(config.publicUrl);
  const logs: string[] = [];
  const app = createApp({ config, db, payments, log: (m) => logs.push(m) }, makeTokens(config.jwtSecret), { relaxLimits: true });
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(method: string, path: string, body?: unknown, token?: string, headers: Record<string, string> = {}) {
    const res = await fetch(base + path, {
      method,
      redirect: 'manual',
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let json: any = null;
    try { json = JSON.parse(text); } catch { /* html or empty */ }
    return { status: res.status, body: json, text, headers: res.headers };
  }

  let n = 0;
  async function user(name = 'Ada Obi', opts: { pin?: boolean } = {}) {
    n++;
    const r = await call('POST', '/auth/signup', { fullName: name, email: `u${n}@example.com`, phone: `0803000${String(n).padStart(4, '0')}`, password: 'longenough1' });
    if (r.status !== 201) throw new Error(JSON.stringify(r.body));
    const token = r.body.token as string;
    if (opts.pin !== false) {
      const p = await call('PUT', '/me/pin', { password: 'longenough1', pin: PIN }, token);
      if (p.status !== 200) throw new Error(JSON.stringify(p.body));
    }
    return { token, tag: r.body.user.tag as string };
  }

  /** Tops up through the fake checkout, the same way the app does. */
  async function fund(token: string, amountKobo: number) {
    const t = await call('POST', '/wallet/topups', { amountKobo }, token);
    const pay = await fetch(t.body.authorizationUrl.replace('http://api.test', base), { method: 'POST', redirect: 'manual' });
    if (pay.status !== 303) throw new Error('fake checkout failed');
    return call('POST', `/wallet/topups/${t.body.reference}/confirm`, undefined, token);
  }

  return { call, user, fund, db, logs, close: () => new Promise<void>((r) => server.close(() => db.close().then(r))) };
}

/** Transaction PIN every test user gets unless asked not to. */
export const PIN = '4826';

export const sign = (secret: string, body: string) => createHmac('sha512', secret).update(body).digest('hex');
