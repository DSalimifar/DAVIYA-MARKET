/** JSON bodies carry money and quantities as decimal strings; these patterns are shared by DTOs. */
export const MINOR_PATTERN = /^\d{1,15}$/;
export const QTY_PATTERN = /^\d{1,9}(\.\d{1,3})?$/;
export const IDEMPOTENCY_LENGTH = { min: 8, max: 80 };
export const MINOR_MESSAGE = 'مبلغ باید عدد صحیح و بر حسب ریال (واحد خرد) باشد.';
export const QTY_MESSAGE = 'تعداد باید عدد مثبت با حداکثر ۳ رقم اعشار باشد.';
