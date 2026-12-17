import { ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Stable chart-of-accounts codes. Every posting routine refers to these constants. */
export const ACC = {
  CASH: '1001',
  BANK: '1101',
  CHEQUES: '1151',
  RECEIVABLE: '1201',
  KALABARG_RECEIVABLE: '1202',
  INVENTORY: '1301',
  PAYABLE: '2101',
  CAPITAL: '3101',
  SALES: '4001',
  SALES_RETURN: '4101',
  COGS: '5001',
  EXPENSE: '6101',
} as const;

export interface LedgerLineInput {
  accountCode: string;
  debit?: bigint;
  credit?: bigint;
}

export interface JournalInput {
  tenantId: string;
  storeId: string;
  entryNo: string;
  description: string;
  sourceType: string;
  sourceId: string;
  /** Related business document (sale / purchase) for collections and payments. */
  subjectId?: string;
  saleId?: string;
  lines: LedgerLineInput[];
}

export interface BalancedLine {
  accountCode: string;
  debit: bigint;
  credit: bigint;
}

/** Double-entry guard: at least two lines, each single-sided and non-negative, total debit == total credit. */
export function assertBalanced(lines: BalancedLine[]): void {
  if (lines.length < 2) throw new Error('سند باید حداقل دو ردیف داشته باشد.');
  let debit = 0n;
  let credit = 0n;
  for (const line of lines) {
    if (!line.accountCode || line.debit < 0n || line.credit < 0n) throw new Error('ردیف سند نامعتبر است.');
    if ((line.debit > 0n && line.credit > 0n) || (line.debit === 0n && line.credit === 0n)) throw new Error('ردیف سند نامعتبر است.');
    debit += line.debit;
    credit += line.credit;
  }
  if (debit !== credit) throw new Error(`سند تراز نیست: بدهکار ${debit}، بستانکار ${credit}`);
}

/**
 * Posts a balanced journal entry inside the caller's transaction.
 * Zero-value lines are dropped; if nothing remains the function returns null (nothing to post).
 */
export async function postJournal(tx: Prisma.TransactionClient, input: JournalInput) {
  const lines: BalancedLine[] = input.lines
    .map((line) => ({ accountCode: line.accountCode, debit: line.debit ?? 0n, credit: line.credit ?? 0n }))
    .filter((line) => line.debit !== 0n || line.credit !== 0n);
  if (lines.length === 0) return null;
  assertBalanced(lines);

  const codes = [...new Set(lines.map((line) => line.accountCode))];
  const accounts = await tx.account.findMany({ where: { tenantId: input.tenantId, code: { in: codes } }, select: { id: true, code: true } });
  const accountIdByCode = new Map(accounts.map((account) => [account.code, account.id]));
  const missing = codes.filter((code) => !accountIdByCode.has(code));
  if (missing.length) throw new ConflictException(`کدینگ حساب‌ها ناقص است (${missing.join('، ')}). ابتدا seed را اجرا کنید.`);

  return tx.journalEntry.create({
    data: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      entryNo: input.entryNo,
      description: input.description,
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      subjectId: input.subjectId,
      saleId: input.saleId,
      lines: {
        create: lines.map((line) => ({
          accountId: accountIdByCode.get(line.accountCode) as string,
          debitMinor: line.debit,
          creditMinor: line.credit,
        })),
      },
    },
  });
}
