import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { paystack, type Payments } from '../src/paystack.ts';
import { sign, startApi } from './helpers.ts';

const SECRET = 'sk_test_fake_for_tests';

// A fake Paystack that records every request.
const sent: { url: string; method: string; auth: string | null; body: any }[] = [];
const fakeFetch = async (url: string, init?: RequestInit) => {
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  sent.push({ url, method: init?.method ?? 'GET', auth: new Headers(init?.headers).get('authorization'), body });
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify({ status: status < 400, message: 'msg', data }), { status });
  if (url.endsWith('/transaction/initialize')) return reply({ authorization_url: 'https://checkout.paystack.com/abc' });
  if (url.includes('/transaction/verify/')) return reply({ status: 'success', amount: 9_999_999_99, currency: 'NGN' });
  if (url.includes('/bank/resolve')) return reply(null, 422);
  if (url.includes('/bank?')) return reply([{ name: 'GTBank', code: '058', active: true }, { name: 'Old Bank', code: '000', active: false }]);
  return reply({});
};

let api: Awaited<ReturnType<typeof startApi>>;
let client: Payments;
before(async () => {
  client = paystack(SECRET, fakeFetch);
  api = await startApi({ payments: () => client });
});
after(() => api.close());

test('initialize sends kobo, our reference, the callback and the secret key', async () => {
  const me = await api.user();
  const r = await api.call('POST', '/wallet/topups', { amountKobo: 5_000_00 }, me.token);
  assert.equal(r.body.authorizationUrl, 'https://checkout.paystack.com/abc');
  const req = sent.find((s) => s.url.endsWith('/transaction/initialize'))!;
  assert.equal(req.auth, `Bearer ${SECRET}`);
  assert.equal(req.body.amount, r.body.chargeKobo);
  assert.equal(req.body.currency, 'NGN');
  assert.equal(req.body.reference, r.body.reference);
  assert.equal(req.body.callback_url, 'http://api.test/paystack/callback');
});

test('webhook: unsigned or wrongly signed events are rejected', async () => {
  const body = JSON.stringify({ event: 'charge.success', data: { reference: 'tp_x', amount: 1, currency: 'NGN' } });
  assert.equal((await api.call('POST', '/webhooks/paystack', body)).status, 401);
  assert.equal((await api.call('POST', '/webhooks/paystack', body, undefined, { 'x-paystack-signature': sign('wrong', body) })).status, 401);
});

test('webhook: a signed charge.success credits once, even if Paystack retries', async () => {
  const me = await api.user();
  const t = await api.call('POST', '/wallet/topups', { amountKobo: 2_000_00 }, me.token);
  const body = JSON.stringify({ event: 'charge.success', data: { reference: t.body.reference, status: 'success', amount: t.body.chargeKobo, currency: 'NGN' } });
  for (let i = 0; i < 3; i++) {
    const r = await api.call('POST', '/webhooks/paystack', body, undefined, { 'x-paystack-signature': sign(SECRET, body) });
    assert.equal(r.status, 200);
  }
  const w = await api.call('GET', '/wallet', undefined, me.token);
  assert.equal(w.body.balanceKobo, 2_000_00);
  assert.equal(w.body.activity.length, 1);
});

test('webhook: an underpaid charge is not credited', async () => {
  const me = await api.user();
  const t = await api.call('POST', '/wallet/topups', { amountKobo: 2_000_00 }, me.token);
  const body = JSON.stringify({ event: 'charge.success', data: { reference: t.body.reference, status: 'success', amount: 100, currency: 'NGN' } });
  await api.call('POST', '/webhooks/paystack', body, undefined, { 'x-paystack-signature': sign(SECRET, body) });
  assert.equal((await api.call('GET', '/wallet', undefined, me.token)).body.balanceKobo, 0);
  assert.ok(api.logs.includes('topup amount mismatch, left pending for review'));
});

test('webhook: transfer.reversed returns the money', async () => {
  const me = await api.user();
  const t = await api.call('POST', '/wallet/topups', { amountKobo: 3_000_00 }, me.token);
  const charge = JSON.stringify({ event: 'charge.success', data: { reference: t.body.reference, amount: t.body.chargeKobo, currency: 'NGN' } });
  await api.call('POST', '/webhooks/paystack', charge, undefined, { 'x-paystack-signature': sign(SECRET, charge) });

  // Withdraw directly through the DB-backed service (the fake can't resolve names), then reverse.
  const { withdraw } = await import('../src/services/wallet.ts');
  const deps = { config: {} as any, db: api.db, payments: { ...client, resolveAccount: async () => ({ accountName: 'ADA OBI' }), listBanks: async () => [{ name: 'GTBank', code: '058' }], transfer: async () => ({ status: 'pending' as const }) }, log: () => {} };
  const [u] = await api.db.query<{ id: string }>('SELECT id FROM users WHERE tag = $1', [me.tag]);
  const w = await withdraw(deps, u!.id, { amountKobo: 1_000_00, bankCode: '058', accountNumber: '0123456789' });
  assert.equal(w.status, 'pending');

  const rev = JSON.stringify({ event: 'transfer.reversed', data: { reference: w.reference } });
  await api.call('POST', '/webhooks/paystack', rev, undefined, { 'x-paystack-signature': sign(SECRET, rev) });
  await api.call('POST', '/webhooks/paystack', rev, undefined, { 'x-paystack-signature': sign(SECRET, rev) });
  assert.equal((await api.call('GET', '/wallet', undefined, me.token)).body.balanceKobo, 3_000_00);
});

test('a refused account lookup comes back as a clear 400, not a crash', async () => {
  const me = await api.user();
  const r = await api.call('POST', '/banks/resolve', { bankCode: '058', accountNumber: '0123456789' }, me.token);
  assert.equal(r.status, 400);
});
