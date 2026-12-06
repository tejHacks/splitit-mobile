import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { PIN, startApi } from './helpers.ts';

let api: Awaited<ReturnType<typeof startApi>>;
before(async () => { api = await startApi(); });
after(() => api.close());

const login = (identifier: string, password: string) => api.call('POST', '/auth/login', { identifier, password });

async function account(email: string, phone: string) {
  const r = await api.call('POST', '/auth/signup', { fullName: 'Sade Musa', email, phone, password: 'longenough1' });
  assert.equal(r.status, 201);
  return r.body.token as string;
}

describe('sessions', () => {
  test('signing out kills the token on the server, not just on the phone', async () => {
    const token = await account('out@example.com', '08055550001');
    assert.equal((await api.call('GET', '/wallet', undefined, token)).status, 200);
    assert.equal((await api.call('POST', '/auth/logout', undefined, token)).status, 200);
    const after = await api.call('GET', '/wallet', undefined, token);
    assert.equal(after.status, 401);
    assert.match(after.body.error, /signed out/);
  });

  test('"sign out other phones" ends every session but this one', async () => {
    const lost = await account('lost@example.com', '08055550002');
    const other = (await login('lost@example.com', 'longenough1')).body.token;
    const here = (await api.call('POST', '/auth/login', { identifier: 'lost@example.com', password: 'longenough1' }, undefined, { 'x-device': 'iPhone 16' })).body.token;

    const list = await api.call('GET', '/sessions', undefined, here);
    assert.equal(list.body.length, 3);
    assert.equal(list.body.filter((s: { current: boolean }) => s.current).length, 1);
    assert.ok(list.body.some((s: { device: string }) => s.device === 'iPhone 16'));

    assert.equal((await api.call('POST', '/auth/logout-others', undefined, here)).body.signedOut, 2);
    assert.equal((await api.call('GET', '/wallet', undefined, lost)).status, 401);
    assert.equal((await api.call('GET', '/wallet', undefined, other)).status, 401);
    assert.equal((await api.call('GET', '/wallet', undefined, here)).status, 200);
  });
});

describe('password guessing', () => {
  test('five wrong passwords lock the account, even against the right one', async () => {
    await account('guess@example.com', '08055550003');
    for (let i = 0; i < 5; i++) assert.equal((await login('guess@example.com', `wrong${i}`)).status, 401);
    const locked = await login('guess@example.com', 'longenough1');
    assert.equal(locked.status, 429);
    assert.equal(locked.body.code, 'login_locked');
    assert.match(locked.body.error, /Try again in 15 minutes/);
  });

  test('a right password clears earlier mistakes', async () => {
    await account('slip@example.com', '08055550004');
    for (let i = 0; i < 4; i++) await login('slip@example.com', 'wrong');
    assert.equal((await login('slip@example.com', 'longenough1')).status, 200);
    for (let i = 0; i < 4; i++) await login('slip@example.com', 'wrong');
    assert.equal((await login('slip@example.com', 'longenough1')).status, 200);
  });
});

describe('transaction PIN', () => {
  test('money cannot leave the wallet until a PIN is set', async () => {
    const me = await api.user('No Pin', { pin: false });
    await api.fund(me.token, 5_000_00);
    const r = await api.call('POST', '/wallet/withdrawals', { amountKobo: 1_000_00, bankCode: '058', accountNumber: '0123456789' }, me.token);
    assert.equal(r.status, 403);
    assert.equal(r.body.code, 'pin_not_set');
    assert.equal((await api.call('GET', '/me', undefined, me.token)).body.hasPin, false);
  });

  test('setting a PIN needs the password and refuses easy PINs', async () => {
    const me = await api.user('Pin Setter', { pin: false });
    assert.equal((await api.call('PUT', '/me/pin', { password: 'not-it', pin: '4826' }, me.token)).body.code, 'password_wrong');
    for (const pin of ['1234', '0000', '9876', '7777', '12a4', '123']) {
      assert.equal((await api.call('PUT', '/me/pin', { password: 'longenough1', pin }, me.token)).status, 400, pin);
    }
    const ok = await api.call('PUT', '/me/pin', { password: 'longenough1', pin: '3917' }, me.token);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.hasPin, true);
  });

  test('wrong PINs count down, then lock; nothing moves', async () => {
    const me = await api.user();
    await api.fund(me.token, 5_000_00);
    const body = (pin?: string) => ({ amountKobo: 1_000_00, bankCode: '058', accountNumber: '0123456789', ...(pin ? { pin } : {}) });

    assert.equal((await api.call('POST', '/wallet/withdrawals', body(), me.token)).body.code, 'pin_required');
    for (let left = 4; left >= 1; left--) {
      const r = await api.call('POST', '/wallet/withdrawals', body('9999'), me.token);
      assert.equal(r.body.code, 'pin_wrong');
      assert.match(r.body.error, new RegExp(`${left} tr(y|ies) left`));
    }
    const fifth = await api.call('POST', '/wallet/withdrawals', body('9999'), me.token);
    assert.equal(fifth.status, 429);
    assert.equal(fifth.body.code, 'pin_locked');
    // Locked now, even with the right PIN.
    assert.equal((await api.call('POST', '/wallet/withdrawals', body(PIN), me.token)).body.code, 'pin_locked');
    assert.equal((await api.call('GET', '/wallet', undefined, me.token)).body.balanceKobo, 5_000_00);
  });

  test('checking a PIN uses the same lockout', async () => {
    const me = await api.user();
    assert.equal((await api.call('POST', '/me/pin/verify', { pin: PIN }, me.token)).status, 200);
    for (let i = 0; i < 4; i++) assert.equal((await api.call('POST', '/me/pin/verify', { pin: '5555' }, me.token)).body.code, 'pin_wrong');
    assert.equal((await api.call('POST', '/me/pin/verify', { pin: '5555' }, me.token)).body.code, 'pin_locked');
    assert.equal((await api.call('POST', '/me/pin/verify', { pin: PIN }, me.token)).body.code, 'pin_locked');
  });

  test('paying a share needs the PIN too', async () => {
    const ada = await api.user();
    await api.fund(ada.token, 5_000_00);
    const basket = (await api.call('POST', '/baskets', { title: 'Garri', totalKobo: 2_000_00, shares: [{ label: 'Ada', tag: ada.tag, amountKobo: 2_000_00 }] }, ada.token)).body;
    const share = basket.shares[0];
    const none = await api.call('POST', `/baskets/${basket.id}/shares/${share.id}/pay`, undefined, ada.token);
    assert.equal(none.body.code, 'pin_required');
    assert.equal((await api.call('POST', `/baskets/${basket.id}/shares/${share.id}/pay`, { pin: '1111' }, ada.token)).body.code, 'pin_wrong');
    assert.equal((await api.call('GET', '/wallet', undefined, ada.token)).body.balanceKobo, 5_000_00);
    assert.equal((await api.call('POST', `/baskets/${basket.id}/shares/${share.id}/pay`, { pin: PIN }, ada.token)).status, 200);
  });
});

describe('withdrawal limits', () => {
  test('accounts under a day old can send at most ₦20,000 to banks', async () => {
    const me = await api.user();
    await api.fund(me.token, 50_000_00);
    const send = (amountKobo: number) => api.call('POST', '/wallet/withdrawals', { amountKobo, bankCode: '058', accountNumber: '0123456789', pin: PIN }, me.token);
    assert.equal((await send(15_000_00)).status, 201);
    const over = await send(6_000_00);
    assert.equal(over.status, 400);
    assert.match(over.body.error, /₦5,000 more today/);
    assert.equal((await send(5_000_00)).status, 201);
  });
});

describe('deleting an account', () => {
  test('refused while money is in the wallet; afterwards nobody can sign in', async () => {
    const token = await account('bye@example.com', '08055550005');
    await api.call('PUT', '/me/pin', { password: 'longenough1', pin: PIN }, token);
    await api.fund(token, 1_000_00);
    assert.equal((await api.call('DELETE', '/me', { password: 'longenough1' }, token)).status, 409);

    const empty = await api.call('POST', '/auth/signup', { fullName: 'Empty Wallet', email: 'empty@example.com', phone: '08055550006', password: 'longenough1' });
    assert.equal((await api.call('DELETE', '/me', { password: 'wrong' }, empty.body.token)).status, 403);
    assert.equal((await api.call('DELETE', '/me', { password: 'longenough1' }, empty.body.token)).status, 200);
    assert.equal((await api.call('GET', '/me', undefined, empty.body.token)).status, 401);
    assert.equal((await login('empty@example.com', 'longenough1')).status, 401);
    // The email is free to use again.
    assert.equal((await api.call('POST', '/auth/signup', { fullName: 'Empty Again', email: 'empty@example.com', phone: '08055550006', password: 'longenough1' })).status, 201);
  });
});

describe('web hardening', () => {
  test('no CORS access for other websites, security headers on', async () => {
    const r = await api.call('GET', '/health', undefined, undefined, { origin: 'https://evil.example' });
    assert.equal(r.headers.get('access-control-allow-origin'), null);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-powered-by'), null);
  });
});
