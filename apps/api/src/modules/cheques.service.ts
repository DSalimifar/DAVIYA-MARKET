import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ACC, postJournal } from '../common/ledger';
import { parseMinor } from '../common/money';
import { SALE_BALANCE_INCLUDE, saleOutstanding } from '../common/receivables';
import { runSerializable } from '../common/transaction';
import type { AuthUser } from '../common/auth-user';
import type { CreateChequeDto } from './cheques.dto';

const CHEQUE_INCLUDE = {
  customer: { select: { name: true } },
  sale: { select: { receiptNo: true } },
} satisfies Prisma.ChequeInclude;

type ChequeWithRefs = Prisma.ChequeGetPayload<{ include: typeof CHEQUE_INCLUDE }>;

function chequeDto(cheque: ChequeWithRefs) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return {
    id: cheque.id,
    chequeNo: cheque.chequeNo,
    bankName: cheque.bankName,
    amountMinor: cheque.amountMinor.toString(),
    dueDate: cheque.dueDate,
    status: cheque.status,
    overdue: cheque.status === 'PENDING' && cheque.dueDate < today,
    customerId: cheque.customerId,
    customerName: cheque.customer.name,
    saleId: cheque.saleId,
    saleReceiptNo: cheque.sale?.receiptNo ?? null,
    createdAt: cheque.createdAt,
  };
}

/** Parse YYYY-MM-DD as a local-time date (so "due today" matches the store timezone). */
function parseDueDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (Number.isNaN(date.getTime()) || date.getMonth() !== month - 1 || date.getDate() !== day) {
    throw new BadRequestException('تاریخ سررسید چک نامعتبر است.');
  }
  return date;
}

@Injectable()
export class ChequesService {
  constructor(private readonly db: PrismaService) {}

  async list(user: AuthUser, status?: string, customerId?: string) {
    const where: Prisma.ChequeWhereInput = { tenantId: user.tenantId, storeId: user.storeId ?? '__none__' };
    if (status === 'PENDING' || status === 'CLEARED' || status === 'BOUNCED') where.status = status;
    if (customerId) where.customerId = customerId;
    const rows = await this.db.cheque.findMany({
      where,
      include: CHEQUE_INCLUDE,
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
      take: 300,
    });
    return rows.map(chequeDto);
  }

  async create(user: AuthUser, dto: CreateChequeDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const chequeNo = dto.chequeNo.trim();
    if (!chequeNo) throw new BadRequestException('شماره چک الزامی است.');
    const amountMinor = parseMinor(dto.amountMinor, 'مبلغ چک');
    if (amountMinor <= 0n) throw new BadRequestException('مبلغ چک باید بزرگ‌تر از صفر باشد.');
    const dueDate = parseDueDate(dto.dueDate);

    const replay = await this.db.cheque.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } }, include: CHEQUE_INCLUDE });
    if (replay) return chequeDto(replay);

    return runSerializable(this.db, async (tx) => {
      const duplicate = await tx.cheque.findUnique({ where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } }, include: CHEQUE_INCLUDE });
      if (duplicate) return chequeDto(duplicate);

      const sale = await tx.sale.findFirst({
        where: { id: dto.saleId, tenantId, storeId },
        select: { id: true, receiptNo: true, paymentMethod: true, customerId: true, customerName: true, totalMinor: true, settledMinor: true, ...SALE_BALANCE_INCLUDE },
      });
      if (!sale) throw new NotFoundException('فاکتور نسیه یافت نشد.');
      if (sale.paymentMethod !== 'CREDIT' || !sale.customerId) throw new BadRequestException('چک فقط برای فاکتور نسیه‌ای که به پرونده مشتری متصل است قابل ثبت است.');
      const outstanding = saleOutstanding(sale);
      if (outstanding <= 0n) throw new BadRequestException('این فاکتور تسویه شده و مانده بدهی ندارد.');
      if (amountMinor > outstanding) throw new BadRequestException('مبلغ چک بیشتر از مانده بدهی این فاکتور است.');

      const cheque = await tx.cheque.create({
        data: {
          tenantId,
          storeId,
          customerId: sale.customerId,
          saleId: sale.id,
          chequeNo,
          bankName: dto.bankName?.trim() || null,
          amountMinor,
          dueDate,
          idempotencyKey: dto.idempotencyKey,
          createdBy: user.userId,
        },
        include: CHEQUE_INCLUDE,
      });
      // Cheque received: it settles the customer's debt but is not cash yet.
      const entry = await postJournal(tx, {
        tenantId,
        storeId,
        entryNo: `J-CHQ-${cheque.id}`,
        description: `ثبت چک ${chequeNo} از ${sale.customerName ?? 'مشتری'} بابت فاکتور ${sale.receiptNo}`,
        sourceType: 'CHEQUE_RECEIVED',
        sourceId: cheque.id,
        subjectId: sale.id,
        lines: [
          { accountCode: ACC.CHEQUES, debit: amountMinor },
          { accountCode: ACC.RECEIVABLE, credit: amountMinor },
        ],
      });
      await tx.outboxEvent.create({
        data: {
          tenantId,
          eventType: 'CHEQUE_REGISTERED',
          aggregateId: cheque.id,
          idempotencyKey: `cheque:${dto.idempotencyKey}`,
          payload: { chequeId: cheque.id, saleId: sale.id, amountMinor: amountMinor.toString(), dueDate: dto.dueDate, journalEntryId: entry?.id ?? null },
        },
      });
      return chequeDto(cheque);
    });
  }

  private async transition(user: AuthUser, id: string, target: 'CLEARED' | 'BOUNCED') {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;

    return runSerializable(this.db, async (tx) => {
      const cheque = await tx.cheque.findFirst({ where: { id, tenantId, storeId }, include: CHEQUE_INCLUDE });
      if (!cheque) throw new NotFoundException('چک یافت نشد.');
      if (cheque.status !== 'PENDING') throw new ConflictException('این چک قبلاً تعیین وضعیت شده است.');

      const updated = await tx.cheque.update({ where: { id: cheque.id }, data: { status: target } });
      const sale = cheque.saleId ? await tx.sale.findFirst({ where: { id: cheque.saleId, tenantId, storeId } }) : null;

      const lines =
        target === 'CLEARED'
          ? [
              { accountCode: ACC.BANK, debit: cheque.amountMinor },
              { accountCode: ACC.CHEQUES, credit: cheque.amountMinor },
            ]
          : [
              { accountCode: ACC.RECEIVABLE, debit: cheque.amountMinor },
              { accountCode: ACC.CHEQUES, credit: cheque.amountMinor },
            ];
      const entry = await postJournal(tx, {
        tenantId,
        storeId,
        entryNo: `J-CHQ-${target === 'CLEARED' ? 'CLR' : 'BNC'}-${cheque.id}`,
        description:
          target === 'CLEARED'
            ? `وصول چک ${cheque.chequeNo}${sale ? ` بابت فاکتور ${sale.receiptNo}` : ''}`
            : `برگشت چک ${cheque.chequeNo}${sale ? ` بابت فاکتور ${sale.receiptNo}` : ''} و برگشت به حساب دریافتنی`,
        sourceType: target === 'CLEARED' ? 'CHEQUE_CLEARED' : 'CHEQUE_BOUNCED',
        sourceId: cheque.id,
        subjectId: cheque.saleId ?? undefined,
        lines,
      });

      if (target === 'CLEARED' && sale) {
        // Cleared cheque becomes cash collected on the sale; a bounced cheque re-opens the receivable automatically.
        await tx.sale.update({ where: { id: sale.id }, data: { settledMinor: { increment: cheque.amountMinor } } });
      }

      await tx.outboxEvent.create({
        data: {
          tenantId,
          eventType: target === 'CLEARED' ? 'CHEQUE_CLEARED' : 'CHEQUE_BOUNCED',
          aggregateId: cheque.id,
          idempotencyKey: `cheque-${target.toLowerCase()}:${cheque.id}`,
          payload: { chequeId: cheque.id, saleId: cheque.saleId, amountMinor: cheque.amountMinor.toString(), journalEntryId: entry?.id ?? null },
        },
      });
      return chequeDto({ ...cheque, status: updated.status });
    });
  }

  clear(user: AuthUser, id: string) {
    return this.transition(user, id, 'CLEARED');
  }

  bounce(user: AuthUser, id: string) {
    return this.transition(user, id, 'BOUNCED');
  }
}
