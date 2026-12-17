import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PaymentMethod, Prisma, type Product, type SaleReturn, type SaleStatus } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ACC, postJournal } from '../common/ledger';
import {
  decimalToScaled,
  formatScaledQty,
  lineAmount,
  mulDivRound,
  parseMinor,
  parseQtyScaled,
  scaledToDecimal,
} from '../common/money';
import { nextDocumentNo } from '../common/sequence';
import { runSerializable } from '../common/transaction';
import { SALE_BALANCE_INCLUDE, customerCreditUsage, saleOutstanding } from '../common/receivables';
import type { AuthUser } from '../common/auth-user';
import { KalabargService } from './kalabarg/kalabarg.service';
import type { CheckoutDto, CheckoutItemDto, ReturnItemDto, SettleReceivableDto } from './sales.dto';

const SALE_INCLUDE = {
  items: {
    orderBy: { id: 'asc' },
    include: { returnItems: { select: { qty: true, lineTotalMinor: true } } },
  },
  returns: {
    orderBy: { createdAt: 'desc' },
    select: { id: true, returnNo: true, totalMinor: true, cogsMinor: true, receivableReducedMinor: true, createdAt: true },
  },
  cheques: { select: { amountMinor: true, status: true } },
  customer: { select: { name: true } },
} satisfies Prisma.SaleInclude;

type SaleWithDetails = Prisma.SaleGetPayload<{ include: typeof SALE_INCLUDE }>;

interface ReturnItemAmounts {
  qty: Prisma.Decimal;
  lineTotalMinor: bigint;
}

interface SaleItemForReturn {
  id: string;
  productId: string;
  nameSnapshot: string;
  qty: Prisma.Decimal;
  unitPriceMinor: bigint;
  lineTotalMinor: bigint;
  costSnapshotMinor: bigint;
  returnItems: ReturnItemAmounts[];
}

interface SaleForReturn {
  id: string;
  receiptNo: string;
  paymentMethod: PaymentMethod;
  kalabargTxnId: string | null;
  items: SaleItemForReturn[];
}

interface SaleLine {
  product: Product;
  qtyScaled: bigint;
  lineTotalMinor: bigint;
  costMinor: bigint;
}

function mapSale(sale: SaleWithDetails) {
  // Outstanding credit = total − cash collections − returns applied to the receivable − cheques still pending.
  const outstanding = saleOutstanding(sale);
  const pendingCheques = sale.cheques.reduce((sum, c) => (c.status === 'PENDING' ? sum + c.amountMinor : sum), 0n);
  return {
    id: sale.id,
    receiptNo: sale.receiptNo,
    totalMinor: sale.totalMinor.toString(),
    settledMinor: sale.settledMinor.toString(),
    pendingChequesMinor: pendingCheques.toString(),
    receivableRemainingMinor: outstanding.toString(),
    status: sale.status,
    paymentMethod: sale.paymentMethod,
    customerId: sale.customerId,
    customerName: sale.customer?.name ?? sale.customerName,
    kalabargTxnId: sale.kalabargTxnId,
    createdAt: sale.createdAt,
    items: sale.items.map((item) => {
      const sold = decimalToScaled(item.qty);
      const returned = item.returnItems.reduce((sum, r) => sum + decimalToScaled(r.qty), 0n);
      const remaining = sold - returned;
      return {
        id: item.id,
        productId: item.productId,
        name: item.nameSnapshot,
        qty: item.qty.toString(),
        unitPriceMinor: item.unitPriceMinor.toString(),
        lineTotalMinor: item.lineTotalMinor.toString(),
        returnedQty: formatScaledQty(returned),
        refundableQty: formatScaledQty(remaining > 0n ? remaining : 0n),
      };
    }),
    returns: sale.returns.map((r) => ({
      id: r.id,
      returnNo: r.returnNo,
      totalMinor: r.totalMinor.toString(),
      cogsMinor: r.cogsMinor.toString(),
      createdAt: r.createdAt,
    })),
  };
}

@Injectable()
export class SalesService {
  constructor(
    private readonly db: PrismaService,
    private readonly kalabarg: KalabargService,
  ) {}

  async list(user: AuthUser) {
    const rows = await this.db.sale.findMany({
      where: { tenantId: user.tenantId, storeId: user.storeId ?? '__none__' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: SALE_INCLUDE,
    });
    return rows.map(mapSale);
  }

  private async buildLines(db: Prisma.TransactionClient, tenantId: string, storeId: string, items: CheckoutItemDto[]): Promise<SaleLine[]> {
    const lines: SaleLine[] = [];
    const seen = new Set<string>();
    for (const item of items) {
      if (seen.has(item.productId)) throw new BadRequestException('هر کالا فقط یک بار می‌تواند در سبد فروش باشد.');
      seen.add(item.productId);
      const qtyScaled = parseQtyScaled(item.quantity, 'تعداد');
      if (qtyScaled <= 0n) throw new BadRequestException('تعداد کالا باید بزرگ‌تر از صفر باشد.');
      const product = await db.product.findFirst({ where: { id: item.productId, tenantId, storeId, isActive: true } });
      if (!product) throw new BadRequestException('کالا یافت نشد.');
      lines.push({
        product,
        qtyScaled,
        lineTotalMinor: lineAmount(product.priceMinor, qtyScaled),
        costMinor: lineAmount(product.costMinor, qtyScaled),
      });
    }
    return lines;
  }

  private assertStock(lines: SaleLine[]): void {
    for (const line of lines) {
      if (line.qtyScaled > decimalToScaled(line.product.stockQty)) {
        throw new ConflictException(`موجودی ${line.product.name} کافی نیست.`);
      }
    }
  }

  async checkout(user: AuthUser, dto: CheckoutDto) {
    if (!user.storeId) throw new BadRequestException('شعبه کاربر مشخص نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const method = dto.paymentMethod ?? 'CASH';
    if (method === 'CREDIT' && !dto.customerId) {
      throw new BadRequestException('برای فروش نسیه، مشتری را از پرونده مشتریان انتخاب کنید.');
    }

    const replay = await this.db.sale.findUnique({
      where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
      include: SALE_INCLUDE,
    });
    if (replay) return mapSale(replay);

    // Price and validate the basket before asking the provider to authorize a Kalabarg payment.
    const previewLines = await this.buildLines(this.db, tenantId, storeId, dto.items);
    this.assertStock(previewLines);
    const previewTotal = previewLines.reduce((sum, line) => sum + line.lineTotalMinor, 0n);
    if (previewTotal <= 0n) throw new BadRequestException('مبلغ فاکتور نامعتبر است.');

    let kalabargTxnId: string | null = null;
    let saleId: string | undefined;
    if (method === 'KALABARG') {
      if (!dto.kalabargCode) throw new BadRequestException('کد کالابرگ (۱۰ رقمی) را وارد کنید.');
      const ineligible = previewLines.filter((line) => !line.product.kalabargEligible);
      if (ineligible.length) {
        throw new BadRequestException(`این کالاها مشمول کالابرگ نیستند: ${ineligible.map((line) => line.product.name).join('، ')}`);
      }
      saleId = randomUUID();
      const response = await this.kalabarg.authorize({
        tenantId,
        storeId,
        terminalId: 'WEB-POS',
        saleId,
        idempotencyKey: dto.idempotencyKey,
        amountMinor: previewTotal.toString(),
        customerCode: dto.kalabargCode,
        eligibleItems: previewLines.map((line) => ({
          externalProductCode: line.product.barcode,
          quantity: formatScaledQty(line.qtyScaled),
          amountMinor: line.lineTotalMinor.toString(),
        })),
      });
      if (response.state === 'DECLINED') throw new BadRequestException(response.messageFa || 'کالابرگ تأیید نشد.');
      if (response.state !== 'CONFIRMED' || !response.providerTransactionId) {
        throw new ServiceUnavailableException('وضعیت تراکنش کالابرگ نامشخص است؛ فروش ثبت نشد. لطفاً استعلام بگیرید و دوباره تلاش کنید.');
      }
      kalabargTxnId = response.providerTransactionId;
    }

    try {
      return await runSerializable(this.db, async (tx) => {
        const duplicate = await tx.sale.findUnique({
          where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
          include: SALE_INCLUDE,
        });
        if (duplicate) return mapSale(duplicate);

        // Authoritative prices and stock inside the transaction.
        const lines = await this.buildLines(tx, tenantId, storeId, dto.items);
        this.assertStock(lines);
        const totalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0n);
        const cogsMinor = lines.reduce((sum, line) => sum + line.costMinor, 0n);
        if (totalMinor <= 0n) throw new BadRequestException('مبلغ فاکتور نامعتبر است.');
        if (totalMinor !== previewTotal) throw new ConflictException('قیمت کالاها تغییر کرده است؛ لطفاً فروش را دوباره ثبت کنید.');

        // Credit sales must reference an active customer file and respect its credit limit.
        let customerId: string | null = null;
        let customerName: string | null = null;
        if (method === 'CREDIT') {
          const customer = await tx.customer.findFirst({ where: { id: dto.customerId, tenantId, storeId } });
          if (!customer) throw new BadRequestException('مشتری انتخاب‌شده یافت نشد.');
          if (!customer.isActive) throw new BadRequestException('پرونده این مشتری غیرفعال است؛ فروش نسیه مجاز نیست.');
          if (customer.creditLimitMinor > 0n) {
            const usage = await customerCreditUsage(tx, tenantId, storeId, customer.id);
            if (usage + totalMinor > customer.creditLimitMinor) {
              const available = customer.creditLimitMinor > usage ? customer.creditLimitMinor - usage : 0n;
              throw new ConflictException(
                `سقف اعتبار «${customer.name}» تکافوی این فروش را نمی‌دهد. اعتبار قابل استفاده: ${new Intl.NumberFormat('fa-IR').format(Number(available / 10n))} تومان.`,
              );
            }
          }
          customerId = customer.id;
          customerName = customer.name;
        }

        const { no: receiptNo } = await nextDocumentNo(tx, tenantId, storeId, 'S');
        const sale = await tx.sale.create({
          data: {
            id: saleId,
            tenantId,
            storeId,
            receiptNo,
            totalMinor,
            paymentMethod: method,
            idempotencyKey: dto.idempotencyKey,
            kalabargTxnId,
            customerId,
            customerName,
            createdBy: user.userId,
            items: {
              create: lines.map((line) => ({
                productId: line.product.id,
                nameSnapshot: line.product.name,
                qty: scaledToDecimal(line.qtyScaled),
                unitPriceMinor: line.product.priceMinor,
                lineTotalMinor: line.lineTotalMinor,
                costSnapshotMinor: line.product.costMinor,
              })),
            },
          },
        });

        for (const line of lines) {
          await tx.product.update({
            where: { id: line.product.id },
            data: { stockQty: { decrement: scaledToDecimal(line.qtyScaled) } },
          });
          await tx.inventoryMovement.create({
            data: {
              tenantId,
              storeId,
              productId: line.product.id,
              type: 'SALE',
              qtyDelta: scaledToDecimal(-line.qtyScaled),
              unitCostMinor: line.product.costMinor,
              sourceId: sale.id,
            },
          });
        }

        const debitAccount =
          method === 'CASH'
            ? ACC.CASH
            : method === 'POS_CARD'
              ? ACC.BANK
              : method === 'KALABARG'
                ? ACC.KALABARG_RECEIVABLE
                : ACC.RECEIVABLE;
        const entry = await postJournal(tx, {
          tenantId,
          storeId,
          saleId: sale.id,
          entryNo: `J-${receiptNo}`,
          description: `ثبت فروش ${receiptNo}`,
          sourceType: 'SALE',
          sourceId: sale.id,
          lines: [
            { accountCode: debitAccount, debit: totalMinor },
            { accountCode: ACC.SALES, credit: totalMinor },
            { accountCode: ACC.COGS, debit: cogsMinor },
            { accountCode: ACC.INVENTORY, credit: cogsMinor },
          ],
        });
        await tx.outboxEvent.create({
          data: {
            tenantId,
            eventType: 'SALE_POSTED',
            aggregateId: sale.id,
            idempotencyKey: `sale:${dto.idempotencyKey}`,
            payload: {
              saleId: sale.id,
              receiptNo,
              totalMinor: totalMinor.toString(),
              paymentMethod: method,
              journalEntryId: entry?.id ?? null,
            },
          },
        });
        return {
          id: sale.id,
          receiptNo,
          totalMinor: totalMinor.toString(),
          settledMinor: '0',
          receivableRemainingMinor: method === 'CREDIT' ? totalMinor.toString() : '0',
          status: sale.status,
          paymentMethod: method,
          customerId: sale.customerId,
          customerName: sale.customerName,
          pendingChequesMinor: '0',
          kalabargTxnId,
          createdAt: sale.createdAt,
        };
      });
    } catch (error) {
      // A concurrent request with the same idempotency key may have won the race: return its sale.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const done = await this.db.sale.findUnique({
          where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
          include: SALE_INCLUDE,
        });
        if (done) return mapSale(done);
      }
      throw error;
    }
  }

  /** Computes refund and COGS reversal for each returned line, proportional to the remaining sold quantity/amount. */
  private computeReturn(sale: SaleForReturn, items: ReturnItemDto[]) {
    const seen = new Set<string>();
    const lines: Array<{ item: SaleItemForReturn; qtyScaled: bigint; refundMinor: bigint; costMinor: bigint }> = [];
    for (const requestItem of items) {
      if (seen.has(requestItem.saleItemId)) throw new BadRequestException('هر ردیف فاکتور را فقط یک بار می‌توان مرجوع کرد.');
      seen.add(requestItem.saleItemId);
      const item = sale.items.find((candidate) => candidate.id === requestItem.saleItemId);
      if (!item) throw new BadRequestException('ردیف فاکتور یافت نشد.');
      const qtyScaled = parseQtyScaled(requestItem.quantity, 'تعداد مرجوعی');
      if (qtyScaled <= 0n) throw new BadRequestException('تعداد مرجوعی باید بزرگ‌تر از صفر باشد.');

      const sold = decimalToScaled(item.qty);
      const returnedQty = item.returnItems.reduce((sum, r) => sum + decimalToScaled(r.qty), 0n);
      const returnedAmount = item.returnItems.reduce((sum, r) => sum + r.lineTotalMinor, 0n);
      const remainingQty = sold - returnedQty;
      const remainingAmount = item.lineTotalMinor - returnedAmount;
      if (qtyScaled > remainingQty) {
        throw new BadRequestException(`تعداد مرجوعی «${item.nameSnapshot}» بیشتر از باقی‌مانده فاکتور است.`);
      }

      let refundMinor: bigint;
      if (qtyScaled === remainingQty) {
        refundMinor = remainingAmount; // last piece takes the rounding remainder
      } else if (remainingAmount > 0n) {
        const proportional = mulDivRound(remainingAmount, qtyScaled, remainingQty);
        refundMinor = proportional >= remainingAmount ? remainingAmount - 1n : proportional;
      } else {
        refundMinor = 0n;
      }
      lines.push({
        item,
        qtyScaled,
        refundMinor,
        costMinor: lineAmount(item.costSnapshotMinor, qtyScaled),
      });
    }

    const totalMinor = lines.reduce((sum, line) => sum + line.refundMinor, 0n);
    const cogsMinor = lines.reduce((sum, line) => sum + line.costMinor, 0n);
    const returnedNow = new Map(lines.map((line) => [line.item.id, line.qtyScaled]));
    const fullyReturned = sale.items.every((item) => {
      const returned = item.returnItems.reduce((sum, r) => sum + decimalToScaled(r.qty), 0n);
      return returned + (returnedNow.get(item.id) ?? 0n) >= decimalToScaled(item.qty);
    });
    return {
      lines,
      totalMinor,
      cogsMinor,
      nextStatus: (fullyReturned ? 'FULLY_RETURNED' : 'PARTIALLY_RETURNED') as SaleStatus,
    };
  }

  private returnDto(r: SaleReturn, nextStatus?: SaleStatus) {
    return {
      id: r.id,
      returnNo: r.returnNo,
      saleId: r.saleId,
      totalMinor: r.totalMinor.toString(),
      cogsMinor: r.cogsMinor.toString(),
      createdAt: r.createdAt,
      ...(nextStatus ? { nextStatus } : {}),
    };
  }

  async createReturn(user: AuthUser, saleId: string, dto: { items: ReturnItemDto[]; idempotencyKey: string }) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;

    const replay = await this.db.saleReturn.findUnique({
      where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
    });
    if (replay) return this.returnDto(replay);

    const sale = await this.db.sale.findFirst({
      where: { id: saleId, tenantId, storeId },
      include: { items: { include: { returnItems: { select: { qty: true, lineTotalMinor: true } } } } },
    });
    if (!sale) throw new NotFoundException('فاکتور یافت نشد.');
    const preview = this.computeReturn(sale, dto.items);

    let providerReversalRef: string | null = null;
    if (preview.totalMinor > 0n && sale.paymentMethod === 'KALABARG') {
      if (!sale.kalabargTxnId) throw new ConflictException('شناسه تراکنش کالابرگ این فاکتور موجود نیست؛ برگشت خودکار ممکن نیست.');
      const reversed = await this.kalabarg.reverse(sale.kalabargTxnId, `return:${dto.idempotencyKey}`, preview.totalMinor.toString());
      if (reversed.state !== 'CONFIRMED') {
        throw new ServiceUnavailableException(reversed.messageFa || 'برگشت کالابرگ تأیید نشد؛ مرجوعی ثبت نشد.');
      }
      providerReversalRef = reversed.providerTransactionId ?? null;
    }

    return runSerializable(this.db, async (tx) => {
      const duplicate = await tx.saleReturn.findUnique({
        where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
      });
      if (duplicate) return this.returnDto(duplicate);

      const current = await tx.sale.findFirst({
        where: { id: saleId, tenantId, storeId },
        include: {
          items: { include: { returnItems: { select: { qty: true, lineTotalMinor: true } } } },
          returns: { select: { receivableReducedMinor: true } },
          cheques: { select: { amountMinor: true, status: true } },
        },
      });
      if (!current) throw new NotFoundException('فاکتور یافت نشد.');
      const computed = this.computeReturn(current, dto.items);
      if (computed.totalMinor !== preview.totalMinor) throw new ConflictException('مبلغ مرجوعی تغییر کرده است؛ لطفاً دوباره تلاش کنید.');

      // Credit sale: a return first cancels the customer's unpaid debt (cash collections, returns and pending cheques included);
      // anything beyond the remaining debt is paid back in cash.
      let receivableReduced = 0n;
      if (current.paymentMethod === 'CREDIT') {
        const outstanding = saleOutstanding(current);
        if (outstanding > 0n) receivableReduced = computed.totalMinor < outstanding ? computed.totalMinor : outstanding;
      }
      const cashRefund = computed.totalMinor - receivableReduced;

      const { no: returnNo } = await nextDocumentNo(tx, tenantId, storeId, 'R');
      const saleReturn = await tx.saleReturn.create({
        data: {
          tenantId,
          storeId,
          saleId: current.id,
          returnNo,
          totalMinor: computed.totalMinor,
          cogsMinor: computed.cogsMinor,
          receivableReducedMinor: receivableReduced,
          refundMethod: current.paymentMethod,
          idempotencyKey: dto.idempotencyKey,
          createdBy: user.userId,
          items: {
            create: computed.lines.map((line) => ({
              saleItemId: line.item.id,
              productId: line.item.productId,
              qty: scaledToDecimal(line.qtyScaled),
              lineTotalMinor: line.refundMinor,
              costMinor: line.costMinor,
            })),
          },
        },
      });

      for (const line of computed.lines) {
        await tx.product.update({
          where: { id: line.item.productId },
          data: { stockQty: { increment: scaledToDecimal(line.qtyScaled) } },
        });
        await tx.inventoryMovement.create({
          data: {
            tenantId,
            storeId,
            productId: line.item.productId,
            type: 'SALE_RETURN',
            qtyDelta: scaledToDecimal(line.qtyScaled),
            unitCostMinor: line.item.costSnapshotMinor,
            sourceId: saleReturn.id,
          },
        });
      }
      await tx.sale.update({ where: { id: current.id }, data: { status: computed.nextStatus } });

      const creditLines =
        current.paymentMethod === 'CREDIT'
          ? [
              ...(receivableReduced > 0n ? [{ accountCode: ACC.RECEIVABLE, credit: receivableReduced }] : []),
              ...(cashRefund > 0n ? [{ accountCode: ACC.CASH, credit: cashRefund }] : []),
            ]
          : [
              {
                accountCode:
                  current.paymentMethod === 'KALABARG' ? ACC.KALABARG_RECEIVABLE : current.paymentMethod === 'POS_CARD' ? ACC.BANK : ACC.CASH,
                credit: computed.totalMinor,
              },
            ];
      const entry = await postJournal(tx, {
        tenantId,
        storeId,
        entryNo: `J-${returnNo}`,
        description: `ثبت مرجوعی ${returnNo} از فاکتور ${current.receiptNo}`,
        sourceType: 'SALE_RETURN',
        sourceId: saleReturn.id,
        lines: [
          { accountCode: ACC.SALES_RETURN, debit: computed.totalMinor },
          ...creditLines,
          { accountCode: ACC.INVENTORY, debit: computed.cogsMinor },
          { accountCode: ACC.COGS, credit: computed.cogsMinor },
        ],
      });
      await tx.outboxEvent.create({
        data: {
          tenantId,
          eventType: 'SALE_RETURNED',
          aggregateId: saleReturn.id,
          idempotencyKey: `sale-return:${dto.idempotencyKey}`,
          payload: {
            returnId: saleReturn.id,
            saleId: current.id,
            returnNo,
            totalMinor: computed.totalMinor.toString(),
            receivableReducedMinor: receivableReduced.toString(),
            cashRefundMinor: cashRefund.toString(),
            journalEntryId: entry?.id ?? null,
            providerReversalRef,
          },
        },
      });
      return this.returnDto(saleReturn, computed.nextStatus);
    });
  }

  /** Collects part or all of a credit sale from the customer: Dr treasury / Cr customer receivable. */
  async settleReceivable(user: AuthUser, saleId: string, dto: SettleReceivableDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const amountMinor = parseMinor(dto.amountMinor, 'مبلغ دریافت‌شده');
    if (amountMinor <= 0n) throw new BadRequestException('مبلغ دریافت‌شده باید بزرگ‌تر از صفر باشد.');

    const replay = await this.db.journalEntry.findFirst({
      where: { tenantId, sourceType: 'RECEIVABLE_SETTLEMENT', sourceId: dto.idempotencyKey },
    });
    if (replay) return { id: replay.id, entryNo: replay.entryNo, saleId, amountMinor: amountMinor.toString(), receivedTo: dto.receivedTo, createdAt: replay.createdAt };

    const sale = await this.db.sale.findFirst({
      where: { id: saleId, tenantId, storeId },
      include: { returns: { select: { receivableReducedMinor: true } } },
    });
    if (!sale) throw new NotFoundException('فاکتور یافت نشد.');
    if (sale.paymentMethod !== 'CREDIT') throw new BadRequestException('این فاکتور نسیه نیست و مانده دریافتنی ندارد.');

    return runSerializable(this.db, async (tx) => {
      const duplicate = await tx.journalEntry.findFirst({
        where: { tenantId, sourceType: 'RECEIVABLE_SETTLEMENT', sourceId: dto.idempotencyKey },
      });
      if (duplicate) {
        return { id: duplicate.id, entryNo: duplicate.entryNo, saleId, amountMinor: amountMinor.toString(), receivedTo: dto.receivedTo, createdAt: duplicate.createdAt };
      }

      const current = await tx.sale.findFirst({
        where: { id: saleId, tenantId, storeId },
        include: { returns: { select: { receivableReducedMinor: true } } },
      });
      if (!current) throw new NotFoundException('فاکتور یافت نشد.');
      const reduced = current.returns.reduce((sum, r) => sum + r.receivableReducedMinor, 0n);
      const outstanding = current.totalMinor - current.settledMinor - reduced;
      if (amountMinor > outstanding) {
        throw new BadRequestException('مبلغ دریافتی بیشتر از مانده بدهی این فاکتور است.');
      }

      const { no } = await nextDocumentNo(tx, tenantId, storeId, 'RC');
      const entry = await postJournal(tx, {
        tenantId,
        storeId,
        entryNo: `J-${no}`,
        description: `وصول مطالبات فاکتور ${current.receiptNo} (${no})`,
        sourceType: 'RECEIVABLE_SETTLEMENT',
        sourceId: dto.idempotencyKey,
        subjectId: current.id,
        lines: [
          { accountCode: dto.receivedTo === 'CASH' ? ACC.CASH : ACC.BANK, debit: amountMinor },
          { accountCode: ACC.RECEIVABLE, credit: amountMinor },
        ],
      });
      await tx.sale.update({ where: { id: current.id }, data: { settledMinor: { increment: amountMinor } } });
      await tx.outboxEvent.create({
        data: {
          tenantId,
          eventType: 'RECEIVABLE_SETTLED',
          aggregateId: current.id,
          idempotencyKey: `receivable-settlement:${dto.idempotencyKey}`,
          payload: { saleId: current.id, entryNo: `J-${no}`, amountMinor: amountMinor.toString(), receivedTo: dto.receivedTo },
        },
      });
      return {
        id: entry?.id ?? '',
        entryNo: `J-${no}`,
        saleId: current.id,
        amountMinor: amountMinor.toString(),
        receivedTo: dto.receivedTo,
        createdAt: entry?.createdAt ?? new Date(),
      };
    });
  }
}
