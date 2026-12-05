import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evenSplit, paystackChargeFee, topupQuote, transferFee } from '../src/money.ts';

test('even split always adds back up to the total', () => {
  assert.deepEqual(evenSplit(1000, 3), [334, 333, 333]);
  for (const [total, n] of [[1, 1], [100_00, 7], [4_567_891, 13], [999_999_99, 50]] as const) {
    const parts = evenSplit(total, n);
    assert.equal(parts.length, n);
    assert.equal(parts.reduce((a, b) => a + b, 0), total);
    assert.ok(Math.max(...parts) - Math.min(...parts) <= 1);
  }
  assert.throws(() => evenSplit(10.5, 2));
  assert.throws(() => evenSplit(100, 0));
});

test("Paystack's local fee: 1.5%, +₦100 from ₦2,500, capped at ₦2,000", () => {
  assert.equal(paystackChargeFee(1_000_00), 15_00);
  assert.equal(paystackChargeFee(2_500_00), 37_50 + 100_00);
  assert.equal(paystackChargeFee(500_000_00), 2_000_00);
});

test('top-up quote: the wallet gets exactly what the user asked for', () => {
  for (const amount of [100_00, 2_000_00, 2_400_00, 2_500_00, 10_000_00, 126_000_00, 1_000_000_00]) {
    const q = topupQuote(amount);
    assert.equal(q.chargeKobo - q.feeKobo, amount);
    assert.ok(q.chargeKobo - paystackChargeFee(q.chargeKobo) >= amount, `short for ${amount}`);
    assert.ok(q.chargeKobo - paystackChargeFee(q.chargeKobo) - amount <= 2, `overcharged for ${amount}`);
  }
  assert.equal(topupQuote(1_000_000_00).feeKobo, 2_000_00);
});

test('transfer fee tiers', () => {
  assert.equal(transferFee(5_000_00), 10_00);
  assert.equal(transferFee(5_000_01), 25_00);
  assert.equal(transferFee(50_001_00), 50_00);
});
