import { describe, expect, it } from 'vitest';
import { AccountingRuleError, buildSaleJournalDraft } from './journal-builder';

const defaultMapping = {
  cashAccountCode: '1101',
  bankPosAccountCode: '1102',
  kalabargReceivableCode: '1305',
  customerCreditReceivableCode: '1301',
  salesRevenueCode: '4101',
  cogsExpenseCode: '5101',
  inventoryAssetCode: '1401',
};

describe('Accounting Engine - Double Entry Journal Builder', () => {
  it('creates a balanced journal entry for split payments (Kalabarg + POS + Cash) + COGS', () => {
    // Example from ACCOUNTING_RULES.md Section 3: 1,200,000 Toman (12,000,000 Rials)
    const draft = buildSaleJournalDraft({
      saleId: 'sale-1001',
      receiptNo: 'DM-1001',
      soldAt: new Date('2026-12-15T12:00:00Z'),
      totalMinor: 12_000_000n,
      cogsTotalMinor: 9_500_000n,
      payments: [
        { methodCode: 'KALABARG', status: 'CONFIRMED', allocatedMinor: 8_000_000n, providerRef: 'KB-9988' },
        { methodCode: 'POS_CARD', status: 'CONFIRMED', allocatedMinor: 3_000_000n, providerRef: 'POS-7766' },
        { methodCode: 'CASH', status: 'CONFIRMED', allocatedMinor: 1_000_000n },
      ],
      accountMapping: defaultMapping,
    });

    const totalDebit = draft.lines.reduce((acc, l) => acc + l.debitMinor, 0n);
    const totalCredit = draft.lines.reduce((acc, l) => acc + l.creditMinor, 0n);

    expect(totalDebit).toBe(21_500_000n);
    expect(totalCredit).toBe(21_500_000n);
    expect(totalDebit).toBe(totalCredit);
    expect(draft.lines).toHaveLength(6);
  });

  it('rejects posting when an external payment status is UNKNOWN (timeout)', () => {
    expect(() =>
      buildSaleJournalDraft({
        saleId: 'sale-1002',
        receiptNo: 'DM-1002',
        soldAt: new Date(),
        totalMinor: 5_000_000n,
        cogsTotalMinor: 0n,
        payments: [{ methodCode: 'KALABARG', status: 'UNKNOWN', allocatedMinor: 5_000_000n }],
        accountMapping: defaultMapping,
      })
    ).toThrow(AccountingRuleError);
  });

  it('rejects posting when payment allocations do not match sale total', () => {
    expect(() =>
      buildSaleJournalDraft({
        saleId: 'sale-1003',
        receiptNo: 'DM-1003',
        soldAt: new Date(),
        totalMinor: 5_000_000n,
        cogsTotalMinor: 0n,
        payments: [{ methodCode: 'CASH', status: 'CONFIRMED', allocatedMinor: 4_900_000n }],
        accountMapping: defaultMapping,
      })
    ).toThrow(AccountingRuleError);
  });
});
