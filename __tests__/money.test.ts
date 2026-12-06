/// <reference types="jest" />
import { evenSplit, naira, parseNaira, splitNaira, topupQuote, transferFee } from '@/lib/money';

describe('money', () => {
  it('formats kobo as naira, with kobo only when there are some', () => {
    expect(naira(4_250_000)).toBe('₦42,500');
    expect(naira(4_250_050)).toBe('₦42,500.50');
    expect(naira(-1_000)).toBe('−₦10');
    expect(splitNaira(105)).toEqual({ whole: '₦1', kobo: '.05' });
  });

  it('reads what people type', () => {
    expect(parseNaira('12,500')).toBe(1_250_000);
    expect(parseNaira('₦ 12,500.5')).toBe(1_250_050);
    expect(parseNaira('0.07')).toBe(7);
    expect(parseNaira('')).toBeNull();
    expect(parseNaira('1.234')).toBeNull();
    expect(parseNaira('abc')).toBeNull();
  });

  it('even split adds up exactly', () => {
    const parts = evenSplit(1_000_00, 3);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(1_000_00);
    expect(parts).toEqual([33_334, 33_333, 33_333]);
  });

  // Same cases the backend tests check, so the preview and the server agree.
  it('top-up preview matches the server rules', () => {
    expect(topupQuote(10_000_00)).toEqual({ amountKobo: 10_000_00, feeKobo: 253_81, chargeKobo: 10_253_81 });
    expect(topupQuote(1_000_000_00).feeKobo).toBe(2_000_00);
    expect(transferFee(5_000_01)).toBe(25_00);
  });
});
