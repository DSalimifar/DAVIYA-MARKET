import { BadRequestException } from '@nestjs/common';

/** Quantities are stored with three decimal places. All stock math uses scaled BigInt values. */
export const QTY_SCALE = 1000n;

const MINOR_RE = /^\d{1,15}$/;
const QTY_RE = /^\d{1,9}(\.\d{1,3})?$/;

/** Parses a non-negative integer amount in minor units (1 toman = 10 minor units). */
export function parseMinor(value: unknown, field = 'مبلغ'): bigint {
  const text = typeof value === 'number' && Number.isInteger(value) ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (!MINOR_RE.test(text)) throw new BadRequestException(`${field} نامعتبر است.`);
  return BigInt(text);
}

/** Parses a non-negative decimal quantity (up to 3 decimals) into a scaled BigInt. */
export function parseQtyScaled(value: unknown, field = 'تعداد'): bigint {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' ? value.trim() : '';
  if (!QTY_RE.test(text)) throw new BadRequestException(`${field} نامعتبر است.`);
  const [whole, frac = ''] = text.split('.');
  return BigInt(whole) * QTY_SCALE + BigInt((frac + '000').slice(0, 3));
}

/** Converts a Prisma Decimal / string / number (possibly negative) to a scaled BigInt. */
export function decimalToScaled(value: { toString(): string } | string | number): bigint {
  let text = value.toString().trim();
  const negative = text.startsWith('-');
  if (negative) text = text.slice(1);
  const [whole = '0', frac = ''] = text.split('.');
  const scaled = BigInt(whole || '0') * QTY_SCALE + BigInt((frac + '000').slice(0, 3));
  return negative ? -scaled : scaled;
}

/** Formats a scaled BigInt as a Prisma Decimal string with exactly 3 decimals. */
export function scaledToDecimal(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const frac = (abs % QTY_SCALE).toString().padStart(3, '0');
  return `${negative ? '-' : ''}${abs / QTY_SCALE}.${frac}`;
}

/** Human-friendly quantity, e.g. 12.5 instead of 12.500. */
export function formatScaledQty(scaled: bigint): string {
  return scaledToDecimal(scaled).replace(/\.?0+$/, '');
}

/** Exact integer division with round-half-away-from-zero. Throws on division by zero. */
export function mulDivRound(amount: bigint, numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) throw new Error('Division by zero');
  const sign = (amount < 0n ? -1n : 1n) * (numerator < 0n ? -1n : 1n) * (denominator < 0n ? -1n : 1n);
  const a = amount < 0n ? -amount : amount;
  const b = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  return ((a * b + d / 2n) / d) * sign;
}

/** Line total for `qtyScaled` units at `unitMinor` each. */
export function lineAmount(unitMinor: bigint, qtyScaled: bigint): bigint {
  return mulDivRound(unitMinor, qtyScaled, QTY_SCALE);
}

/** Positive integer amount from a decimal string inside a JSON body; returns 0n for undefined. */
export function optionalMinor(value: unknown, field: string): bigint {
  return value === undefined || value === null || value === '' ? 0n : parseMinor(value, field);
}
