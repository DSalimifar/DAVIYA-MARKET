import { BadRequestException, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ACC } from '../common/ledger';
import { decimalToScaled, lineAmount } from '../common/money';
import type { AuthUser } from '../common/auth-user';

interface TrialRow {
  code: string;
  name: string;
  debitMinor: bigint;
  creditMinor: bigint;
  balanceMinor: bigint;
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

@Injectable()
export class ReportsService {
  constructor(private readonly db: PrismaService) {}

  /** Date-only values (YYYY-MM-DD) are interpreted in the server's local timezone (TZ=Asia/Tehran). */
  private parseDate(value: string, label: string): Date {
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

  private dateFilter(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    const filter: Prisma.DateTimeFilter = {};
    if (from) filter.gte = this.parseDate(from, 'تاریخ شروع');
    if (to) {
      const text = to.trim();
      const end = this.parseDate(text, 'تاریخ پایان');
      if (DATE_ONLY.test(text)) {
        end.setDate(end.getDate() + 1);
        filter.lt = end;
      } else {
        filter.lte = end;
      }
    }
    const hasFilter = filter.gte !== undefined || filter.lt !== undefined || filter.lte !== undefined;
    if (!hasFilter) return undefined;
    if (filter.gte && filter.lt && filter.gte >= filter.lt) throw new BadRequestException('تاریخ شروع باید قبل از تاریخ پایان باشد.');
    if (filter.gte && filter.lte && filter.gte > filter.lte) throw new BadRequestException('تاریخ شروع باید قبل از تاریخ پایان باشد.');
    return filter;
  }

  private async trialBalanceRows(user: AuthUser, from?: string, to?: string): Promise<TrialRow[]> {
    if (!user.storeId) return [];
    const createdAt = this.dateFilter(from, to);
    const [grouped, accounts] = await Promise.all([
      this.db.journalLine.groupBy({
        by: ['accountId'],
        where: {
          entry: {
            tenantId: user.tenantId,
            storeId: user.storeId,
            status: 'POSTED',
            ...(createdAt ? { createdAt } : {}),
          },
        },
        _sum: { debitMinor: true, creditMinor: true },
      }),
      this.db.account.findMany({ where: { tenantId: user.tenantId }, orderBy: { code: 'asc' } }),
    ]);
    const sumsByAccount = new Map(grouped.map((row) => [row.accountId, row._sum]));
    return accounts.map((account) => {
      const sums = sumsByAccount.get(account.id);
      const debitMinor = sums?.debitMinor ?? 0n;
      const creditMinor = sums?.creditMinor ?? 0n;
      return { code: account.code, name: account.name, debitMinor, creditMinor, balanceMinor: debitMinor - creditMinor };
    });
  }

  async summary(user: AuthUser) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const where = { tenantId: user.tenantId, storeId: user.storeId };
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);

    const [products, salesCount, todaySales, todayReturns, rows] = await Promise.all([
      this.db.product.findMany({
        where: { ...where, isActive: true },
        select: { stockQty: true, minStock: true, costMinor: true },
      }),
      this.db.sale.count({ where }),
      this.db.sale.aggregate({
        where: { ...where, createdAt: { gte: start, lt: end }, status: { not: 'VOIDED' } },
        _sum: { totalMinor: true },
      }),
      this.db.saleReturn.aggregate({
        where: { ...where, createdAt: { gte: start, lt: end } },
        _sum: { totalMinor: true },
      }),
      this.trialBalanceRows(user),
    ]);

    let lowStockCount = 0;
    let inventoryValueMinor = 0n;
    for (const product of products) {
      const qty = decimalToScaled(product.stockQty);
      if (qty <= decimalToScaled(product.minStock)) lowStockCount += 1;
      if (qty > 0n) inventoryValueMinor += lineAmount(product.costMinor, qty);
    }
    const balanceByCode = new Map(rows.map((row) => [row.code, row.balanceMinor]));
    const todaySalesMinor = (todaySales._sum.totalMinor ?? 0n) - (todayReturns._sum.totalMinor ?? 0n);

    return {
      productCount: products.length,
      salesCount,
      lowStockCount,
      todaySalesMinor: todaySalesMinor.toString(),
      cashMinor: (balanceByCode.get(ACC.CASH) ?? 0n).toString(),
      bankMinor: (balanceByCode.get(ACC.BANK) ?? 0n).toString(),
      kalabargReceivableMinor: (balanceByCode.get(ACC.KALABARG_RECEIVABLE) ?? 0n).toString(),
      inventoryValueMinor: inventoryValueMinor.toString(),
    };
  }

  async trialBalance(user: AuthUser, from?: string, to?: string) {
    const rows = await this.trialBalanceRows(user, from, to);
    const totalDebitMinor = rows.reduce((sum, row) => sum + row.debitMinor, 0n);
    const totalCreditMinor = rows.reduce((sum, row) => sum + row.creditMinor, 0n);
    return {
      from: from ?? null,
      to: to ?? null,
      balanced: totalDebitMinor === totalCreditMinor,
      totalDebitMinor: totalDebitMinor.toString(),
      totalCreditMinor: totalCreditMinor.toString(),
      rows: rows.map((row) => ({
        code: row.code,
        name: row.name,
        debitMinor: row.debitMinor.toString(),
        creditMinor: row.creditMinor.toString(),
        balanceMinor: row.balanceMinor.toString(),
      })),
    };
  }

  async profitLoss(user: AuthUser, from?: string, to?: string) {
    const rows = await this.trialBalanceRows(user, from, to);
    let revenueMinor = 0n;
    let salesReturnMinor = 0n;
    let cogsMinor = 0n;
    let operatingExpensesMinor = 0n;
    const pnlRows: Array<{ code: string; name: string; amountMinor: string }> = [];

    for (const row of rows) {
      if (row.debitMinor === 0n && row.creditMinor === 0n) continue;
      if (row.code.startsWith('4')) {
        if (row.code === ACC.SALES_RETURN) {
          const amount = row.debitMinor - row.creditMinor;
          salesReturnMinor += amount;
          pnlRows.push({ code: row.code, name: row.name, amountMinor: (-amount).toString() });
        } else {
          const amount = row.creditMinor - row.debitMinor;
          revenueMinor += amount;
          pnlRows.push({ code: row.code, name: row.name, amountMinor: amount.toString() });
        }
      } else if (row.code.startsWith('5') || row.code.startsWith('6')) {
        const amount = row.debitMinor - row.creditMinor;
        if (row.code === ACC.COGS) cogsMinor += amount;
        else operatingExpensesMinor += amount;
        pnlRows.push({ code: row.code, name: row.name, amountMinor: (-amount).toString() });
      }
    }
    const grossProfitMinor = revenueMinor - salesReturnMinor - cogsMinor;
    const netProfitMinor = grossProfitMinor - operatingExpensesMinor;
    return {
      from: from ?? null,
      to: to ?? null,
      revenueMinor: revenueMinor.toString(),
      salesReturnMinor: salesReturnMinor.toString(),
      cogsMinor: cogsMinor.toString(),
      operatingExpensesMinor: operatingExpensesMinor.toString(),
      grossProfitMinor: grossProfitMinor.toString(),
      netProfitMinor: netProfitMinor.toString(),
      rows: pnlRows,
    };
  }
}
