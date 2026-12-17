import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ACC } from '../common/ledger';
import { optionalMinor, parseMinor } from '../common/money';
import { SALE_BALANCE_INCLUDE, saleOutstanding } from '../common/receivables';
import type { AuthUser } from '../common/auth-user';
import type { CreateCustomerDto, UpdateCustomerDto } from './customers.dto';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function parseDate(value: string, label: string): Date {
  const text = value.trim();
  let date: Date;
  if (DATE_ONLY.test(text)) {
    const [year, month, day] = text.split('-').map(Number);
    date = new Date(year, month - 1, day);
  } else {
    date = new Date(text);
  }
  if (Number.isNaN(date.getTime())) throw new BadRequestException(`${label} نامعتبر است.`);
  return date;
}

/** YYYY-MM-DD range filter; date-only end is inclusive. */
export function rangeFilter(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
  const filter: Prisma.DateTimeFilter = {};
  if (from) filter.gte = parseDate(from, 'تاریخ شروع');
  if (to) {
    const text = to.trim();
    const end = parseDate(text, 'تاریخ پایان');
    if (DATE_ONLY.test(text)) {
      end.setDate(end.getDate() + 1);
      filter.lt = end;
    } else {
      filter.lte = end;
    }
  }
  const has = filter.gte !== undefined || filter.lt !== undefined || filter.lte !== undefined;
  if (!has) return undefined;
  if (filter.gte && filter.lt && filter.gte >= filter.lt) throw new BadRequestException('تاریخ شروع باید قبل از تاریخ پایان باشد.');
  if (filter.gte && filter.lte && filter.gte > filter.lte) throw new BadRequestException('تاریخ شروع باید قبل از تاریخ پایان باشد.');
  return filter;
}

@Injectable()
export class CustomersService {
  constructor(private readonly db: PrismaService) {}

  private todayStart(): Date {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return start;
  }

  private async balanceSummary(tenantId: string, storeId: string, customerId: string) {
    const [sales, cheques] = await Promise.all([
      this.db.sale.findMany({
        where: { tenantId, storeId, customerId, paymentMethod: 'CREDIT' },
        select: { totalMinor: true, settledMinor: true, ...SALE_BALANCE_INCLUDE },
      }),
      this.db.cheque.findMany({ where: { tenantId, storeId, customerId }, select: { amountMinor: true, status: true, dueDate: true } }),
    ]);
    const outstandingMinor = sales.reduce((sum, sale) => sum + saleOutstanding(sale), 0n);
    const pendingChequesMinor = cheques.reduce((sum, c) => (c.status === 'PENDING' ? sum + c.amountMinor : sum), 0n);
    const today = this.todayStart();
    const overdueChequesCount = cheques.filter((c) => c.status === 'PENDING' && c.dueDate < today).length;
    return { outstandingMinor, pendingChequesMinor, overdueChequesCount };
  }

  private async toDto(customer: {
    id: string;
    name: string;
    phone: string | null;
    creditLimitMinor: bigint;
    isActive: boolean;
    createdAt: Date;
    tenantId: string;
    storeId: string;
  }) {
    const summary = await this.balanceSummary(customer.tenantId, customer.storeId, customer.id);
    return {
      id: customer.id,
      name: customer.name,
      phone: customer.phone,
      creditLimitMinor: customer.creditLimitMinor.toString(),
      isActive: customer.isActive,
      createdAt: customer.createdAt,
      outstandingMinor: summary.outstandingMinor.toString(),
      pendingChequesMinor: summary.pendingChequesMinor.toString(),
      overdueChequesCount: summary.overdueChequesCount,
    };
  }

  async list(user: AuthUser) {
    const rows = await this.db.customer.findMany({
      where: { tenantId: user.tenantId, storeId: user.storeId ?? '__none__' },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return Promise.all(rows.map((row) => this.toDto({ ...row, tenantId: user.tenantId, storeId: user.storeId ?? '__none__' })));
  }

  async create(user: AuthUser, dto: CreateCustomerDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const name = dto.name.trim();
    if (!name) throw new BadRequestException('نام مشتری الزامی است.');
    const creditLimitMinor = optionalMinor(dto.creditLimitMinor, 'سقف اعتبار');
    const duplicate = await this.db.customer.findUnique({ where: { tenantId_storeId_name: { tenantId, storeId, name } } });
    if (duplicate) throw new ConflictException('مشتری‌ای با این نام از قبل ثبت شده است.');
    const customer = await this.db.customer.create({
      data: { tenantId, storeId, name, phone: dto.phone?.trim() || null, creditLimitMinor },
    });
    return this.toDto(customer);
  }

  async update(user: AuthUser, id: string, dto: UpdateCustomerDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const customer = await this.db.customer.findFirst({ where: { id, tenantId, storeId } });
    if (!customer) throw new NotFoundException('مشتری یافت نشد.');
    const data: Prisma.CustomerUpdateInput = {};
    if (dto.name !== undefined) {
      const name = dto.name.trim();
      if (!name) throw new BadRequestException('نام مشتری الزامی است.');
      const duplicate = await this.db.customer.findUnique({ where: { tenantId_storeId_name: { tenantId, storeId, name } } });
      if (duplicate && duplicate.id !== customer.id) throw new ConflictException('مشتری‌ای با این نام از قبل ثبت شده است.');
      data.name = name;
    }
    if (dto.phone !== undefined) data.phone = dto.phone.trim() || null;
    if (dto.creditLimitMinor !== undefined) data.creditLimitMinor = parseMinor(dto.creditLimitMinor, 'سقف اعتبار');
    if (dto.isActive !== undefined) data.isActive = dto.isActive;
    const updated = await this.db.customer.update({ where: { id: customer.id }, data });
    return this.toDto(updated);
  }

  /** Consolidated statement: credit sales, returns, cash collections and cheques for a period plus the overall balance. */
  async statement(user: AuthUser, id: string, from?: string, to?: string) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const customer = await this.db.customer.findFirst({ where: { id, tenantId, storeId } });
    if (!customer) throw new NotFoundException('مشتری یافت نشد.');

    const createdAt = rangeFilter(from, to);
    const overallSummary = await this.balanceSummary(tenantId, storeId, customer.id);

    const allCreditSales = await this.db.sale.findMany({
      where: { tenantId, storeId, customerId: customer.id, paymentMethod: 'CREDIT' },
      select: { id: true, receiptNo: true },
    });
    const receiptById = new Map(allCreditSales.map((sale) => [sale.id, sale.receiptNo]));
    const saleIds = allCreditSales.map((sale) => sale.id);

    const [sales, collections, cheques] = await Promise.all([
      this.db.sale.findMany({
        where: { tenantId, storeId, customerId: customer.id, paymentMethod: 'CREDIT', ...(createdAt ? { createdAt } : {}) },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          receiptNo: true,
          createdAt: true,
          totalMinor: true,
          settledMinor: true,
          status: true,
          returns: { select: { receivableReducedMinor: true } },
          cheques: { select: { amountMinor: true, status: true } },
        },
      }),
      saleIds.length
        ? this.db.journalEntry.findMany({
            where: { tenantId, storeId, sourceType: 'RECEIVABLE_SETTLEMENT', subjectId: { in: saleIds }, ...(createdAt ? { createdAt } : {}) },
            orderBy: { createdAt: 'desc' },
            include: { lines: { include: { account: { select: { code: true } } } } },
          })
        : Promise.resolve([]),
      this.db.cheque.findMany({
        where: { tenantId, storeId, customerId: customer.id, ...(createdAt ? { createdAt } : {}) },
        orderBy: { dueDate: 'asc' },
        include: { sale: { select: { receiptNo: true } } },
      }),
    ]);

    const today = this.todayStart();
    const saleRows = sales.map((sale) => {
      const returnedMinor = sale.returns.reduce((sum, r) => sum + r.receivableReducedMinor, 0n);
      const pendingChequesMinor = sale.cheques.reduce((sum, c) => (c.status === 'PENDING' ? sum + c.amountMinor : sum), 0n);
      return {
        id: sale.id,
        receiptNo: sale.receiptNo,
        createdAt: sale.createdAt,
        status: sale.status,
        totalMinor: sale.totalMinor.toString(),
        cashCollectedMinor: sale.settledMinor.toString(),
        returnedMinor: returnedMinor.toString(),
        pendingChequesMinor: pendingChequesMinor.toString(),
        outstandingMinor: saleOutstanding(sale).toString(),
      };
    });

    const collectionRows = collections.map((entry) => {
      const debitLine = entry.lines.find((line) => line.account.code === ACC.CASH || line.account.code === ACC.BANK);
      return {
        id: entry.id,
        entryNo: entry.entryNo,
        amountMinor: (debitLine?.debitMinor ?? 0n).toString(),
        receivedTo: debitLine?.account.code === ACC.CASH ? 'CASH' : 'BANK',
        createdAt: entry.createdAt,
        saleReceiptNo: entry.subjectId ? (receiptById.get(entry.subjectId) ?? null) : null,
      };
    });

    const chequeRows = cheques.map((cheque) => ({
      id: cheque.id,
      chequeNo: cheque.chequeNo,
      bankName: cheque.bankName,
      amountMinor: cheque.amountMinor.toString(),
      dueDate: cheque.dueDate,
      status: cheque.status,
      overdue: cheque.status === 'PENDING' && cheque.dueDate < today,
      saleReceiptNo: cheque.sale?.receiptNo ?? null,
      createdAt: cheque.createdAt,
    }));

    const sum = (list: string[]) => list.reduce((total, value) => total + BigInt(value), 0n);
    return {
      customer: {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        creditLimitMinor: customer.creditLimitMinor.toString(),
        isActive: customer.isActive,
      },
      period: { from: from ?? null, to: to ?? null },
      overall: {
        outstandingMinor: overallSummary.outstandingMinor.toString(),
        pendingChequesMinor: overallSummary.pendingChequesMinor.toString(),
        overdueChequesCount: overallSummary.overdueChequesCount,
      },
      totals: {
        salesMinor: sum(saleRows.map((row) => row.totalMinor)).toString(),
        returnsMinor: sum(saleRows.map((row) => row.returnedMinor)).toString(),
        cashCollectedMinor: sum(collectionRows.map((row) => row.amountMinor)).toString(),
        chequesMinor: sum(chequeRows.filter((row) => row.status !== 'BOUNCED').map((row) => row.amountMinor)).toString(),
      },
      sales: saleRows,
      collections: collectionRows,
      cheques: chequeRows,
    };
  }
}
