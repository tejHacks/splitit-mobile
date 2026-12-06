import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { PIN, startApi } from './helpers.ts';

let api: Awaited<ReturnType<typeof startApi>>;
before(async () => { api = await startApi(); });
after(() => api.close());

describe('accounts', () => {
  test('sign up, sign in by email, phone or tag; wrong password is refused', async () => {
    const r = await api.call('POST', '/auth/signup', { fullName: 'Tolu  Ade', email: 'TOLU@Example.com', phone: '0812 345 6789', password: 'longenough1' });
    assert.equal(r.status, 201);
    assert.equal(r.body.user.email, 'tolu@example.com');
    assert.equal(r.body.user.phone, '+2348123456789');
    assert.match(r.body.user.tag, /^@tolu\d+$/);
    assert.equal(r.body.user.passwordHash, undefined);

    for (const identifier of ['tolu@example.com', '+2348123456789', '08123456789', r.body.user.tag]) {
      assert.equal((await api.call('POST', '/auth/login', { identifier, password: 'longenough1' })).status, 200, identifier);
    }
    const bad = await api.call('POST', '/auth/login', { identifier: 'tolu@example.com', password: 'nope' });
    assert.equal(bad.status, 401);
    assert.equal((await api.call('POST', '/auth/login', { identifier: 'ghost@example.com', password: 'nope' })).body.error, bad.body.error);

    const dup = await api.call('POST', '/auth/signup', { fullName: 'X Y', email: 'tolu@example.com', phone: '08000000000', password: 'longenough1' });
    assert.equal(dup.status, 409);
  });

  test('everything but sign-up needs a valid token', async () => {
    assert.equal((await api.call('GET', '/wallet')).status, 401);
    assert.equal((await api.call('GET', '/wallet', undefined, 'not.a.token')).status, 401);
  });

  test('short passwords and bad emails get a readable message', async () => {
    const r = await api.call('POST', '/auth/signup', { fullName: 'Ab Cd', email: 'x@y.co', phone: '08011112222', password: 'short' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Use at least 8 characters');
  });
});

describe('adding money', () => {
  test('top-up credits the wallet once, after checkout, for the amount asked', async () => {
    const me = await api.user();
    const start = await api.call('POST', '/wallet/topups', { amountKobo: 10_000_00 }, me.token);
    assert.equal(start.status, 201);
    assert.equal(start.body.amountKobo, 10_000_00);
    assert.equal(start.body.chargeKobo, 10_000_00 + start.body.feeKobo);

    // Not paid yet: confirm says pending, balance untouched.
    const early = await api.call('POST', `/wallet/topups/${start.body.reference}/confirm`, undefined, me.token);
    assert.equal(early.body.status, 'pending');
    assert.equal(early.body.balanceKobo, 0);

    const page = await api.call('GET', new URL(start.body.authorizationUrl).pathname);
    assert.match(page.text, /TEST MODE/);
    await api.call('POST', new URL(start.body.authorizationUrl).pathname);

    const done = await api.call('POST', `/wallet/topups/${start.body.reference}/confirm`, undefined, me.token);
    assert.equal(done.body.status, 'success');
    assert.equal(done.body.balanceKobo, 10_000_00);
    // Confirming again changes nothing.
    assert.equal((await api.call('POST', `/wallet/topups/${start.body.reference}/confirm`, undefined, me.token)).body.balanceKobo, 10_000_00);

    const w = await api.call('GET', '/wallet', undefined, me.token);
    assert.equal(w.body.activity.length, 1);
    assert.equal(w.body.activity[0].kind, 'topup');
  });

  test("you can't confirm someone else's top-up", async () => {
    const a = await api.user();
    const b = await api.user();
    const t = await api.call('POST', '/wallet/topups', { amountKobo: 500_00 }, a.token);
    assert.equal((await api.call('POST', `/wallet/topups/${t.body.reference}/confirm`, undefined, b.token)).status, 404);
  });

  test('amount limits', async () => {
    const me = await api.user();
    assert.equal((await api.call('POST', '/wallet/topups', { amountKobo: 50_00 }, me.token)).status, 400);
    assert.equal((await api.call('POST', '/wallet/topups', { amountKobo: 10.5 }, me.token)).status, 400);
  });

  test('checkout callback bounces back into the app with a clean reference', async () => {
    const r = await api.call('GET', '/paystack/callback?trxref=tp_abc&reference=tp_abc%22%3E%3Cscript%3E');
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'splitit://wallet?reference=tp_abcscript');
  });
});

describe('baskets', () => {
  async function setup() {
    const org = await api.user('Chioma Eze');
    const ada = await api.user('Ada Obi');
    const bayo = await api.user('Bayo Lawal');
    const create = await api.call('POST', '/baskets', {
      title: 'December rice + oil',
      totalKobo: 90_000_00,
      items: [{ name: '50kg rice', amountKobo: 75_000_00 }, { name: '5L oil', amountKobo: 15_000_00 }],
      shares: [
        { label: 'Chioma', tag: org.tag, amountKobo: 30_000_00 },
        { label: 'Ada', tag: ada.tag, amountKobo: 30_000_00 },
        { label: 'Bayo', amountKobo: 30_000_00 },
      ],
    }, org.token);
    assert.equal(create.status, 201, JSON.stringify(create.body));
    return { org, ada, bayo, basket: create.body };
  }

  test('create: codes look right, shares must add up, user ids stay private', async () => {
    const { basket, org } = await setup();
    assert.match(basket.code, /^SP-[2-9A-HJ-NP-Z]{6}$/);
    assert.equal(basket.status, 'collecting');
    assert.equal(basket.isOrganizer, true);
    assert.ok(!JSON.stringify(basket).includes('usr_'));

    const bad = await api.call('POST', '/baskets', { title: 'Oops', totalKobo: 100_00, shares: [{ label: 'A', amountKobo: 99_00 }] }, org.token);
    assert.equal(bad.status, 400);
    const ghost = await api.call('POST', '/baskets', { title: 'Oops', totalKobo: 100_00, shares: [{ label: 'A', tag: '@nobody1', amountKobo: 100_00 }] }, org.token);
    assert.equal(ghost.body.error, 'No one on SplitIt is @nobody1.');
  });

  test('full round: join by code, pay from wallet, cash, release to organizer', async () => {
    const { org, ada, bayo, basket } = await setup();
    await api.fund(ada.token, 40_000_00);
    await api.fund(bayo.token, 30_000_00);

    const found = await api.call('GET', `/baskets/code/${basket.code.toLowerCase().replace('-', ' ')}`, undefined, bayo.token);
    assert.equal(found.body.id, basket.id);
    const open = found.body.shares.find((s: any) => !s.person);

    const adaShare = basket.shares.find((s: any) => s.label === 'Ada');
    // Bayo can't pay Ada's share; Ada can.
    assert.equal((await api.call('POST', `/baskets/${basket.id}/shares/${adaShare.id}/pay`, { pin: PIN }, bayo.token)).status, 403);
    const paidAda = await api.call('POST', `/baskets/${basket.id}/shares/${adaShare.id}/pay`, { pin: PIN }, ada.token);
    assert.equal(paidAda.body.heldKobo, 30_000_00);
    assert.equal((await api.call('POST', `/baskets/${basket.id}/shares/${adaShare.id}/pay`, { pin: PIN }, ada.token)).status, 409);

    // Bayo takes the open share and pays; can't take a second one.
    const paidBayo = await api.call('POST', `/baskets/${basket.id}/shares/${open.id}/pay`, { pin: PIN }, bayo.token);
    assert.equal(paidBayo.status, 200);
    assert.equal(paidBayo.body.myShareId, open.id);

    // Release is blocked until everyone's in; the organizer's own share was cash.
    assert.equal((await api.call('POST', `/baskets/${basket.id}/release`, undefined, org.token)).status, 409);
    const orgShare = basket.shares.find((s: any) => s.label === 'Chioma');
    assert.equal((await api.call('POST', `/baskets/${basket.id}/shares/${orgShare.id}/cash`, undefined, ada.token)).status, 403);
    const funded = await api.call('POST', `/baskets/${basket.id}/shares/${orgShare.id}/cash`, undefined, org.token);
    assert.equal(funded.body.status, 'funded');
    assert.equal(funded.body.collectedKobo, 90_000_00);

    assert.equal((await api.call('POST', `/baskets/${basket.id}/release`, undefined, ada.token)).status, 403);
    const released = await api.call('POST', `/baskets/${basket.id}/release`, undefined, org.token);
    assert.equal(released.body.status, 'released');
    assert.equal(released.body.heldKobo, 0);

    assert.equal((await api.call('GET', '/wallet', undefined, org.token)).body.balanceKobo, 60_000_00);
    assert.equal((await api.call('GET', '/wallet', undefined, ada.token)).body.balanceKobo, 10_000_00);
    assert.equal((await api.call('GET', '/wallet', undefined, bayo.token)).body.balanceKobo, 0);
    assert.equal((await api.call('POST', `/baskets/${basket.id}/cancel`, undefined, org.token)).status, 409);

    const mine = await api.call('GET', '/baskets', undefined, bayo.token);
    assert.deepEqual(mine.body.map((b: any) => b.id), [basket.id]);
  });

  test('not enough money: nothing moves', async () => {
    const { ada, basket } = await setup();
    await api.fund(ada.token, 100_00);
    const share = basket.shares.find((s: any) => s.label === 'Ada');
    const r = await api.call('POST', `/baskets/${basket.id}/shares/${share.id}/pay`, { pin: PIN }, ada.token);
    assert.equal(r.status, 402);
    assert.equal((await api.call('GET', `/baskets/${basket.id}`, undefined, ada.token)).body.heldKobo, 0);
    assert.equal((await api.call('GET', '/wallet', undefined, ada.token)).body.balanceKobo, 100_00);
  });

  test('cancel refunds everyone who paid', async () => {
    const { org, ada, basket } = await setup();
    await api.fund(ada.token, 30_000_00);
    const share = basket.shares.find((s: any) => s.label === 'Ada');
    await api.call('POST', `/baskets/${basket.id}/shares/${share.id}/pay`, { pin: PIN }, ada.token);
    assert.equal((await api.call('GET', '/wallet', undefined, ada.token)).body.balanceKobo, 0);

    const c = await api.call('POST', `/baskets/${basket.id}/cancel`, undefined, org.token);
    assert.equal(c.body.status, 'cancelled');
    const w = await api.call('GET', '/wallet', undefined, ada.token);
    assert.equal(w.body.balanceKobo, 30_000_00);
    assert.equal(w.body.activity[0].kind, 'refund');
    assert.equal((await api.call('POST', `/baskets/${basket.id}/shares/${share.id}/pay`, { pin: PIN }, ada.token)).status, 409);
  });

  test('two payments racing for the same share: only one goes through', async () => {
    const { ada, basket } = await setup();
    await api.fund(ada.token, 90_000_00);
    const share = basket.shares.find((s: any) => s.label === 'Ada');
    const results = await Promise.all(Array.from({ length: 5 }, () => api.call('POST', `/baskets/${basket.id}/shares/${share.id}/pay`, { pin: PIN }, ada.token)));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal((await api.call('GET', '/wallet', undefined, ada.token)).body.balanceKobo, 60_000_00);
  });
});

describe('withdrawals', () => {
  test('resolves the name, charges the fee, pays out', async () => {
    const me = await api.user();
    await api.fund(me.token, 20_000_00);
    const banks = await api.call('GET', '/banks', undefined, me.token);
    const gtb = banks.body.find((b: any) => b.name === 'GTBank');
    const resolved = await api.call('POST', '/banks/resolve', { bankCode: gtb.code, accountNumber: '0123456789' }, me.token);
    assert.equal(resolved.body.accountName, 'TEST ACCOUNT 6789');

    const w = await api.call('POST', '/wallet/withdrawals', { amountKobo: 10_000_00, bankCode: gtb.code, accountNumber: '0123456789', pin: PIN }, me.token);
    assert.equal(w.status, 201);
    assert.equal(w.body.status, 'success');
    assert.equal(w.body.feeKobo, 25_00);
    assert.equal((await api.call('GET', '/wallet', undefined, me.token)).body.balanceKobo, 20_000_00 - 10_000_00 - 25_00);
  });

  test('a failed transfer puts the money back', async () => {
    const me = await api.user();
    await api.fund(me.token, 5_000_00);
    const w = await api.call('POST', '/wallet/withdrawals', { amountKobo: 1_000_00, bankCode: '058', accountNumber: '1234560000', pin: PIN }, me.token);
    assert.equal(w.body.status, 'failed');
    const wallet = await api.call('GET', '/wallet', undefined, me.token);
    assert.equal(wallet.body.balanceKobo, 5_000_00);
    assert.deepEqual(wallet.body.activity.map((a: any) => a.kind), ['withdrawal_reversal', 'withdrawal', 'topup']);
  });

  test("can't withdraw more than you have", async () => {
    const me = await api.user();
    await api.fund(me.token, 1_000_00);
    const r = await api.call('POST', '/wallet/withdrawals', { amountKobo: 1_000_00, bankCode: '058', accountNumber: '0123456789', pin: PIN }, me.token);
    assert.equal(r.status, 402); // ₦1,000 + ₦10 fee > ₦1,000
  });
});
