const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Converts Persian/Arabic digits to ASCII digits (does not strip other characters). */
export function normalizeDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
}

const tomanFormatter = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });

/** Formats a minor-unit amount (1 toman = 10 minor units) as Persian toman text. */
export function toman(value: string | number | bigint | null | undefined): string {
  if (value === null || value === undefined || value === '') return '۰ تومان';
  const amount = Number(value);
  if (!Number.isFinite(amount)) return '۰ تومان';
  return `${tomanFormatter.format(amount / 10)} تومان`;
}

/** Toman amount as an ASCII string suitable for an <input> value. */
export function tomanInput(value: string | number | bigint | null | undefined): string {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? String(Math.trunc(amount / 10)) : '';
}

/** Converts a toman input (Persian or ASCII digits) to a minor-unit string. Returns null when invalid. */
export function tomanToMinor(input: string): string | null {
  const text = normalizeDigits(input).replace(/[,\s٬،]/g, '').trim();
  if (!/^\d{1,14}$/.test(text)) return null;
  return (BigInt(text) * 10n).toString();
}

/** Parses a positive decimal quantity (up to 3 decimals) into a scaled BigInt (×1000). */
export function qtyToScaled(input: string): bigint | null {
  const text = normalizeDigits(input).trim().replace('٫', '.');
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(text)) return null;
  const [whole, frac = ''] = text.split('.');
  return BigInt(whole) * 1000n + BigInt((frac + '000').slice(0, 3));
}

/** Same rounding as the API: (unitMinor × qtyScaled + 500) / 1000. */
export function lineTotal(priceMinor: string, qty: string): bigint {
  const scaled = qtyToScaled(qty);
  if (scaled === null) return 0n;
  return (BigInt(priceMinor) * scaled + 500n) / 1000n;
}

/** Formats a scaled BigInt (×1000) as a compact ASCII quantity for inputs and API payloads. */
export function scaledToQtyInput(scaled: bigint): string {
  const negative = scaled < 0n;
  const abs = negative ? -scaled : scaled;
  const frac = (abs % 1000n).toString().padStart(3, '0').replace(/0+$/, '');
  return `${negative ? '-' : ''}${abs / 1000n}${frac ? `.${frac}` : ''}`;
}

const qtyFormatter = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 });

export function formatQty(value: string | number): string {
  const amount = Number(value);
  return Number.isFinite(amount) ? qtyFormatter.format(amount) : '۰';
}

const dateFormatter = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium', timeStyle: 'short' });

export function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateFormatter.format(date);
}

/** Idempotency key that also works on plain-HTTP LAN addresses where crypto.randomUUID is unavailable. */
export function newKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export const paymentLabel: Record<string, string> = {
  CASH: 'نقدی',
  POS_CARD: 'کارت‌خوان',
  CREDIT: 'نسیه',
  KALABARG: 'کالابرگ',
  BANK: 'بانک',
};

export const saleStatusLabel: Record<string, string> = {
  POSTED: 'ثبت‌شده',
  PARTIALLY_RETURNED: 'مرجوعی جزئی',
  FULLY_RETURNED: 'کاملاً مرجوع‌شده',
  VOIDED: 'باطل‌شده',
};

export const chequeStatusLabel: Record<string, string> = {
  PENDING: 'در جریان',
  CLEARED: 'وصول‌شده',
  BOUNCED: 'برگشتی',
};

const dayFormatter = new Intl.DateTimeFormat('fa-IR', { dateStyle: 'medium' });

export function formatDay(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dayFormatter.format(date);
}

export const roleLabel: Record<string, string> = {
  OWNER: 'مالک',
  ADMIN: 'مدیر',
  MANAGER: 'سرپرست',
  CASHIER: 'صندوق‌دار',
  ACCOUNTANT: 'حسابدار',
};
