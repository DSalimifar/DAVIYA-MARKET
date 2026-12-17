import { describe, expect, it } from 'vitest';
import { lineTotal, normalizeDigits, qtyToScaled, scaledToQtyInput, tomanInput, tomanToMinor } from './format';

describe('money and quantity input helpers', () => {
  it('converts Persian digits and toman input to minor units', () => {
    expect(normalizeDigits('۱۲۳۴۵۶۷۸۹۰')).toBe('1234567890');
    expect(tomanToMinor('85,000')).toBe('850000');
    expect(tomanToMinor('۸۵۰۰۰')).toBe('850000');
    expect(tomanToMinor('12.5')).toBeNull();
    expect(tomanToMinor('')).toBeNull();
  });

  it('formats minor units back into a toman input value', () => {
    expect(tomanInput('850000')).toBe('85000');
  });

  it('parses decimal quantities into scaled BigInt and back', () => {
    expect(qtyToScaled('1.5')).toBe(1500n);
    expect(qtyToScaled('۲٫۲۵')).toBe(2250n);
    expect(qtyToScaled('0')).toBe(0n);
    expect(qtyToScaled('1.2345')).toBeNull();
    expect(scaledToQtyInput(1500n)).toBe('1.5');
    expect(scaledToQtyInput(2250n)).toBe('2.25');
  });

  it('rounds line totals the same way as the API', () => {
    expect(lineTotal('850000', '1')).toBe(850000n);
    expect(lineTotal('333', '1.5')).toBe(500n); // 333 × 1.5 = 499.5 → 500
    expect(lineTotal('333', '0.5')).toBe(167n); // 166.5 → 167
  });
});
