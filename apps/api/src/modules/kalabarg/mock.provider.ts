import type { BenefitProvider, BenefitRequest, BenefitResponse } from './provider';

/**
 * Development-only provider that never contacts a real payment network.
 *
 * Test codes (10 digits):
 *  - starts with 0000  -> DECLINED
 *  - 9999999999        -> UNKNOWN (simulates a timeout)
 *  - anything else     -> CONFIRMED with a MOCK- transaction id
 */
export class MockKalabargProvider implements BenefitProvider {
  readonly providerCode = 'mock';
  readonly productionReady = false;

  async authorize(request: BenefitRequest): Promise<BenefitResponse> {
    if (!/^\d{10}$/.test(request.customerCode)) {
      return { state: 'DECLINED', responseCode: '12', messageFa: 'کد کالابرگ باید ۱۰ رقم باشد.' };
    }
    if (request.customerCode.startsWith('0000')) {
      return { state: 'DECLINED', responseCode: '05', messageFa: 'اعتبار کالابرگ کافی نیست (پاسخ آزمایشی).' };
    }
    if (request.customerCode === '9999999999') {
      return { state: 'UNKNOWN', responseCode: '99', messageFa: 'پاسخ درگاه کالابرگ دریافت نشد (شبیه‌سازی قطعی).' };
    }
    return {
      state: 'CONFIRMED',
      providerTransactionId: `MOCK-${request.idempotencyKey.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toUpperCase()}`,
      responseCode: '00',
      messageFa: 'تأیید آزمایشی کالابرگ؛ اتصال واقعی فعال نیست.',
    };
  }

  async inquire(_idempotencyKey: string): Promise<BenefitResponse> {
    return { state: 'UNKNOWN', responseCode: '99', messageFa: 'استعلام تراکنش در حالت آزمایشی پشتیبانی نمی‌شود.' };
  }

  async reverse(providerTransactionId: string, _idempotencyKey: string, _amountMinor: string): Promise<BenefitResponse> {
    if (!providerTransactionId.startsWith('MOCK-')) {
      return { state: 'DECLINED', responseCode: '14', messageFa: 'شناسه تراکنش آزمایشی معتبر نیست.' };
    }
    return {
      state: 'CONFIRMED',
      providerTransactionId,
      responseCode: '00',
      messageFa: 'برگشت آزمایشی کالابرگ انجام شد.',
    };
  }
}
