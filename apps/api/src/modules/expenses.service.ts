import { BadRequestException, Injectable } from '@nestjs/common';
import type { Expense } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ACC, postJournal } from '../common/ledger';
import { parseMinor } from '../common/money';
import { nextDocumentNo } from '../common/sequence';
import { runSerializable } from '../common/transaction';
import type { AuthUser } from '../common/auth-user';
import type { CreateExpenseDto } from './expenses.dto';

function expenseDto(e: Expense) {
  return {
    id: e.id,
    expenseNo: e.expenseNo,
    title: e.title,
    amountMinor: e.amountMinor.toString(),
    paidFrom: e.paidFrom,
    createdAt: e.createdAt,
  };
}

@Injectable()
export class ExpensesService {
  constructor(private readonly db: PrismaService) {}

  async list(user: AuthUser) {
    const rows = await this.db.expense.findMany({
      where: { tenantId: user.tenantId, storeId: user.storeId ?? '__none__' },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map(expenseDto);
  }

  async create(user: AuthUser, dto: CreateExpenseDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const title = dto.title.trim();
    if (!title) throw new BadRequestException('عنوان هزینه الزامی است.');
    const amountMinor = parseMinor(dto.amountMinor, 'مبلغ هزینه');
    if (amountMinor <= 0n) throw new BadRequestException('مبلغ هزینه باید بزرگ‌تر از صفر باشد.');

    const existing = await this.db.expense.findUnique({
      where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
    });
    if (existing) return expenseDto(existing);

    return runSerializable(this.db, async (tx) => {
      const duplicate = await tx.expense.findUnique({
        where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
      });
      if (duplicate) return expenseDto(duplicate);

      const { no: expenseNo } = await nextDocumentNo(tx, tenantId, storeId, 'E');
      const expense = await tx.expense.create({
        data: {
          tenantId,
          storeId,
          expenseNo,
          title,
          amountMinor,
          paidFrom: dto.paidFrom,
          idempotencyKey: dto.idempotencyKey,
          createdBy: user.userId,
        },
      });
      await postJournal(tx, {
        tenantId,
        storeId,
        entryNo: `J-${expenseNo}`,
        description: `ثبت هزینه: ${title}`,
        sourceType: 'EXPENSE',
        sourceId: expense.id,
        lines: [
          { accountCode: ACC.EXPENSE, debit: amountMinor },
          { accountCode: dto.paidFrom === 'CASH' ? ACC.CASH : ACC.BANK, credit: amountMinor },
        ],
      });
      await tx.outboxEvent.create({
        data: {
          tenantId,
          eventType: 'EXPENSE_RECORDED',
          aggregateId: expense.id,
          idempotencyKey: `expense:${dto.idempotencyKey}`,
          payload: { expenseId: expense.id, expenseNo, amountMinor: amountMinor.toString() },
        },
      });
      return expenseDto(expense);
    });
  }
}
