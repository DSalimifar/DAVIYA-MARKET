/**
 * DAVIYA MARKET - Double-Entry Accounting Engine
 * Implements ACCOUNTING_RULES.md:
 * - Strict integer arithmetic (BigInt) for Rials
 * - Automated balance verification (Total Debit === Total Credit)
 * - Split-payment accounting (Cash, POS Card, Confirmed Kalabarg, Credit)
 * - COGS & Inventory valuation entries
 */

export interface JournalLineInput {
  accountCode: string;
  partyId?: string;
  debitMinor: bigint;
  creditMinor: bigint;
  lineDescription?: string;
}

export interface BalancedJournalDraft {
  sourceType: 'SALE' | 'SALE_RETURN' | 'PURCHASE' | 'KALABARG_SETTLEMENT';
  sourceId: string;
  ruleVersion: string;
  entryDate: Date;
  description: string;
  lines: JournalLineInput[];
}

export interface SalePostingInput {
  saleId: string;
  receiptNo: string;
  soldAt: Date;
  totalMinor: bigint;
  cogsTotalMinor: bigint;
  payments: Array<{
    methodCode: 'CASH' | 'POS_CARD' | 'KALABARG' | 'CREDIT';
    status: 'CONFIRMED' | 'PENDING' | 'DECLINED' | 'UNKNOWN';
    allocatedMinor: bigint;
    providerRef?: string;
  }>;
  accountMapping: {
    cashAccountCode: string;
    bankPosAccountCode: string;
    kalabargReceivableCode: string;
    customerCreditReceivableCode: string;
    salesRevenueCode: string;
    cogsExpenseCode: string;
    inventoryAssetCode: string;
  };
}

export class AccountingRuleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountingRuleError';
  }
}

/**
 * Validates that a journal entry satisfies all fundamental accounting invariants.
 */
export function assertJournalBalanced(lines: JournalLineInput[]): void {
  if (!lines || lines.length < 2) {
    throw new AccountingRuleError('سند حسابداری قطعی باید حداقل دو ردیف داشته باشد.');
  }

  let totalDebit = 0n;
  let totalCredit = 0n;

  for (const line of lines) {
    if (line.debitMinor < 0n || line.creditMinor < 0n) {
      throw new AccountingRuleError('مبالغ بدهکار و بستانکار نمی‌توانند منفی باشند.');
    }
    if (line.debitMinor > 0n && line.creditMinor > 0n) {
      throw new AccountingRuleError(`در ردیف حساب ${line.accountCode} هر دو طرف بدهکار و بستانکار هم‌زمان مقداردهی شده‌اند.`);
    }
    if (line.debitMinor === 0n && line.creditMinor === 0n) {
      throw new AccountingRuleError(`ردیف حساب ${line.accountCode} دارای مبلغ صفر است.`);
    }

    totalDebit += line.debitMinor;
    totalCredit += line.creditMinor;
  }

  if (totalDebit !== totalCredit) {
    throw new AccountingRuleError(
      `سند تراز نیست! جمع بدهکار (${totalDebit.toString()}) با جمع بستانکار (${totalCredit.toString()}) برابر نیست.`
    );
  }
}

/**
 * Builds a balanced double-entry journal draft from a posted POS sale.
 * Enforces ACCOUNTING_RULES.md Sections 2, 3, 4 & 8.
 */
export function buildSaleJournalDraft(input: SalePostingInput): BalancedJournalDraft {
  const lines: JournalLineInput[] = [];
  let confirmedPaymentSum = 0n;

  for (const payment of input.payments) {
    // Rule 8: Never post unconfirmed/unknown external transactions
    if (payment.status !== 'CONFIRMED') {
      throw new AccountingRuleError(
        `پرداخت با روش ${payment.methodCode} در وضعیت ${payment.status} است و مجاز به صدور سند قطعی نیست.`
      );
    }

    if (payment.allocatedMinor <= 0n) {
      throw new AccountingRuleError('مبلغ تخصیص‌یافته پرداخت باید بزرگ‌تر از صفر باشد.');
    }

    confirmedPaymentSum += payment.allocatedMinor;

    let debitAccount = '';
    switch (payment.methodCode) {
      case 'CASH':
        debitAccount = input.accountMapping.cashAccountCode;
        break;
      case 'POS_CARD':
        debitAccount = input.accountMapping.bankPosAccountCode;
        break;
      case 'KALABARG':
        debitAccount = input.accountMapping.kalabargReceivableCode;
        break;
      case 'CREDIT':
        debitAccount = input.accountMapping.customerCreditReceivableCode;
        break;
      default:
        throw new AccountingRuleError(`روش پرداخت ناشناخته: ${payment.methodCode}`);
    }

    lines.push({
      accountCode: debitAccount,
      debitMinor: payment.allocatedMinor,
      creditMinor: 0n,
      lineDescription: `وصول فاکتور ${input.receiptNo} (${payment.methodCode})`,
    });
  }

  // Rule 3: Sum of payment allocations must equal collectible invoice total
  if (confirmedPaymentSum !== input.totalMinor) {
    throw new AccountingRuleError(
      `مجموع پرداخت‌های تاییدشده (${confirmedPaymentSum.toString()}) با مبلغ کل فاکتور (${input.totalMinor.toString()}) برابر نیست.`
    );
  }

  // Credit: Sales Revenue
  lines.push({
    accountCode: input.accountMapping.salesRevenueCode,
    debitMinor: 0n,
    creditMinor: input.totalMinor,
    lineDescription: `درآمد فروش فاکتور ${input.receiptNo}`,
  });

  // COGS & Inventory reduction (if cost > 0)
  if (input.cogsTotalMinor > 0n) {
    lines.push({
      accountCode: input.accountMapping.cogsExpenseCode,
      debitMinor: input.cogsTotalMinor,
      creditMinor: 0n,
      lineDescription: `بهای تمام‌شده کالای فروش‌رفته - فاکتور ${input.receiptNo}`,
    });

    lines.push({
      accountCode: input.accountMapping.inventoryAssetCode,
      debitMinor: 0n,
      creditMinor: input.cogsTotalMinor,
      lineDescription: `خروج موجودی کالا - فاکتور ${input.receiptNo}`,
    });
  }

  assertJournalBalanced(lines);

  return {
    sourceType: 'SALE',
    sourceId: input.saleId,
    ruleVersion: 'v1.0.0',
    entryDate: input.soldAt,
    description: `سند اتوماتیک فروش صندوق - شماره رسید ${input.receiptNo}`,
    lines,
  };
}

export interface SaleReturnPostingInput {
  saleReturnId: string;
  returnNo: string;
  originalReceiptNo: string;
  returnedAt: Date;
  refundTotalMinor: bigint;
  cogsReversalMinor: bigint;
  refundMethodCode: 'CASH' | 'POS_CARD' | 'KALABARG' | 'CREDIT';
  accountMapping: {
    cashAccountCode: string;
    bankPosAccountCode: string;
    kalabargReceivableCode: string;
    customerCreditReceivableCode: string;
    salesReturnsContraCode: string;
    cogsExpenseCode: string;
    inventoryAssetCode: string;
  };
}

/**
 * Builds a balanced reversal/contra journal draft for a Sale Return.
 * Implements ACCOUNTING_RULES.md Section 6 (Immutable records; separate reversal entry).
 */
export function buildSaleReturnJournalDraft(input: SaleReturnPostingInput): BalancedJournalDraft {
  if (input.refundTotalMinor <= 0n) {
    throw new AccountingRuleError('مبلغ مرجوعی برای صدور سند باید بزرگ‌تر از صفر باشد.');
  }

  let creditSettlementAccount = '';
  switch (input.refundMethodCode) {
    case 'CASH':
      creditSettlementAccount = input.accountMapping.cashAccountCode;
      break;
    case 'POS_CARD':
      creditSettlementAccount = input.accountMapping.bankPosAccountCode;
      break;
    case 'KALABARG':
      creditSettlementAccount = input.accountMapping.kalabargReceivableCode;
      break;
    case 'CREDIT':
      creditSettlementAccount = input.accountMapping.customerCreditReceivableCode;
      break;
    default:
      throw new AccountingRuleError(`روش استرداد نامعتبر است: ${input.refundMethodCode}`);
  }

  const lines: JournalLineInput[] = [
    {
      accountCode: input.accountMapping.salesReturnsContraCode,
      debitMinor: input.refundTotalMinor,
      creditMinor: 0n,
      lineDescription: `برگشت از فروش - برگه مرجوعی ${input.returnNo} (عطف به فاکتور ${input.originalReceiptNo})`,
    },
    {
      accountCode: creditSettlementAccount,
      debitMinor: 0n,
      creditMinor: input.refundTotalMinor,
      lineDescription: `استرداد وجه مرجوعی ${input.returnNo} (${input.refundMethodCode})`,
    },
  ];

  if (input.cogsReversalMinor > 0n) {
    lines.push(
      {
        accountCode: input.accountMapping.inventoryAssetCode,
        debitMinor: input.cogsReversalMinor,
        creditMinor: 0n,
        lineDescription: `بازگشت کالا به انبار - مرجوعی ${input.returnNo}`,
      },
      {
        accountCode: input.accountMapping.cogsExpenseCode,
        debitMinor: 0n,
        creditMinor: input.cogsReversalMinor,
        lineDescription: `برگشت بهای تمام‌شده کالای مرجوعی - ${input.returnNo}`,
      }
    );
  }

  assertJournalBalanced(lines);

  return {
    sourceType: 'SALE_RETURN',
    sourceId: input.saleReturnId,
    ruleVersion: 'v1.0.0',
    entryDate: input.returnedAt,
    description: `سند اتوماتیک برگشت از فروش - شماره مرجوعی ${input.returnNo}`,
    lines,
  };
      }
