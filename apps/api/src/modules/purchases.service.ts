import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, Purchase, PurchaseItem } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { ACC, postJournal } from '../common/ledger';
import { decimalToScaled, lineAmount, mulDivRound, parseMinor, parseQtyScaled, scaledToDecimal } from '../common/money';
import { nextDocumentNo } from '../common/sequence';
import { runSerializable } from '../common/transaction';
import type { AuthUser } from '../common/auth-user';
import type { CreatePurchaseDto, PayPayableDto } from './purchases.dto';

type PurchaseWithItems = Purchase & { items: PurchaseItem[] };

function purchaseDto(p: PurchaseWithItems) {
  return {
    id: p.id,
    purchaseNo: p.purchaseNo,
    supplierName: p.supplierName,
    totalMinor: p.totalMinor.toString(),
    paidMinor: p.paidMinor.toString(),
    paymentMethod: p.paymentMethod,
    createdAt: p.createdAt,
    items: p.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      name: item.nameSnapshot,
      qty: item.qty.toString(),
      unitCostMinor: item.unitCostMinor.toString(),
      lineTotalMinor: item.lineTotalMinor.toString(),
    })),
  };
}

@Injectable()
export class PurchasesService {
  constructor(private readonly db: PrismaService) {}

  async list(user: AuthUser) {
    const rows = await this.db.purchase.findMany({
      where: { tenantId: user.tenantId, storeId: user.storeId ?? '__none__' },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { items: true },
    });
    return rows.map(purchaseDto);
  }

  async create(user: AuthUser, dto: CreatePurchaseDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const supplierName = dto.supplierName?.trim() || null;

    const existing = await this.db.purchase.findUnique({
      where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
      include: { items: true },
    });
    if (existing) return purchaseDto(existing);

    return runSerializable(this.db, async (tx) => {
      const duplicate = await tx.purchase.findUnique({
        where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: dto.idempotencyKey } },
        include: { items: true },
      });
      if (duplicate) return purchaseDto(duplicate);

      const lines: Array<{ productId: string; name: string; qtyScaled: bigint; unitCostMinor: bigint; lineTotalMinor: bigint }> = [];
      for (const item of dto.items) {
        const qtyScaled = parseQtyScaled(item.quantity, 'تعداد خرید');
        if (qtyScaled <= 0n) throw new BadRequestException('تعداد خرید باید بزرگ‌تر از صفر باشد.');
        const unitCostMinor = parseMinor(item.unitCostMinor, 'قیمت خرید');
        const product = await tx.product.findFirst({
          where: { id: item.productId, tenantId, storeId, isActive: true },
          select: { id: true, name: true },
        });
        if (!product) throw new BadRequestException('کالای انتخاب‌شده یافت نشد.');
        const lineTotalMinor = lineAmount(unitCostMinor, qtyScaled);
        if (lineTotalMinor <= 0n) throw new BadRequestException('مبلغ ردیف خرید باید بزرگ‌تر از صفر باشد.');
        lines.push({ productId: product.id, name: product.name, qtyScaled, unitCostMinor, lineTotalMinor });
      }
      const totalMinor = lines.reduce((sum, line) => sum + line.lineTotalMinor, 0n);
      const paidMinor = dto.paymentMethod === 'CREDIT' ? 0n : totalMinor;
      const { no: purchaseNo } = await nextDocumentNo(tx, tenantId, storeId, 'P');

      const purchase = await tx.purchase.create({
        data: {
          tenantId,
          storeId,
          purchaseNo,
          supplierName,
          totalMinor,
          paidMinor,
          paymentMethod: dto.paymentMethod,
          idempotencyKey: dto.idempotencyKey,
          createdBy: user.userId,
          items: {
            create: lines.map((line) => ({
              productId: line.productId,
              nameSnapshot: line.name,
              qty: scaledToDecimal(line.qtyScaled),
              unitCostMinor: line.unitCostMinor,
              lineTotalMinor: line.lineTotalMinor,
            })),
          },
        },
        include: { items: true },
      });

      for (const line of lines) {
        // Re-read each product so two rows of the same product in one invoice compound correctly.
        const current = await tx.product.findUniqueOrThrow({ where: { id: line.productId } });
        const oldQty = decimalToScaled(current.stockQty);
        const newQty = oldQty + line.qtyScaled;
        let newCost = current.costMinor;
        if (newQty > 0n) {
          // Weighted average cost: (old stock value + purchased value) / new quantity.
          newCost =
            oldQty <= 0n
              ? line.unitCostMinor
              : mulDivRound(current.costMinor * oldQty + line.unitCostMinor * line.qtyScaled, 1n, newQty);
        }
        await tx.product.update({
          where: { id: line.productId },
          data: { stockQty: { increment: scaledToDecimal(line.qtyScaled) }, costMinor: newCost },
        });
        await tx.inventoryMovement.create({
          data: {
            tenantId,
            storeId,
            productId: line.productId,
            type: 'PURCHASE',
            qtyDelta: scaledToDecimal(line.qtyScaled),
            unitCostMinor: line.unitCostMinor,
            sourceId: purchase.id,
          },
        });
      }

      const linesForJournal = [
        { accountCode: ACC.INVENTORY, debit: totalMinor },
        ...(dto.paymentMethod === 'CASH' ? [{ accountCode: ACC.CASH, credit: paidMinor }] : []),
        ...(dto.paymentMethod === 'BANK' ? [{ accountCode: ACC.BANK, credit: paidMinor }] : []),
        { accountCode: ACC.PAYABLE, credit: totalMinor - paidMinor },
      ];
      const entry = await postJournal(tx, {
        tenantId,
        storeId,
        entryNo: `J-${purchaseNo}`,
        description: `ثبت فاکتور خرید ${purchaseNo}${supplierName ? ` از ${supplierName}` : ''}`,
        sourceType: 'PURCHASE',
        sourceId: purchase.id,
        lines: linesForJournal,
      });
      await tx.outboxEvent.create({
        data: {
          tenantId,
          eventType: 'PURCHASE_POSTED',
          aggregateId: purchase.id,
          idempotencyKey: `purchase:${dto.idempotencyKey}`,
          payload: { purchaseId: purchase.id, purchaseNo, totalMinor: totalMinor.toString(), journalEntryId: entry?.id ?? null },
        },
      });
      return purchaseDto(purchase);
    });
  }

  /** Pays part or all of an unpaid purchase to the supplier: Dr payable / Cr treasury. */
  async pay(user: AuthUser, purchaseId: string, dto: PayPayableDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const amountMinor = parseMinor(dto.amountMinor, 'مبلغ پرداختی');
    if (amountMinor <= 0n) throw new BadRequestException('مبلغ پرداختی باید بزرگ‌تر از صفر باشد.');

    const replay = await this.db.journalEntry.findFirst({
      where: { tenantId, sourceType: 'PAYABLE_SETTLEMENT', sourceId: dto.idempotencyKey },
    });
    if (replay) return { id: replay.id, entryNo: replay.entryNo, purchaseId, amountMinor: amountMinor.toString(), paidFrom: dto.paidFrom, createdAt: replay.createdAt };

    return runSerializable(this.db, async (tx) => {
      const duplicate = await tx.journalEntry.findFirst({
        where: { tenantId, sourceType: 'PAYABLE_SETTLEMENT', sourceId: dto.idempotencyKey },
      });
      if (duplicate) {
        return { id: duplicate.id, entryNo: duplicate.entryNo, purchaseId, amountMinor: amountMinor.toString(), paidFrom: dto.paidFrom, createdAt: duplicate.createdAt };
      }

      const purchase = await tx.purchase.findFirst({ where: { id: purchaseId, tenantId, storeId } });
      if (!purchase) throw new NotFoundException('فاکتور خرید یافت نشد.');
      const remaining = purchase.totalMinor - purchase.paidMinor;
      if (remaining <= 0n) throw new BadRequestException('این فاکتور خرید تسویه شده است.');
      if (amountMinor > remaining) throw new BadRequestException('مبلغ پرداختی بیشتر از مانده بدهی این فاکتور خرید است.');

      const { no } = await nextDocumentNo(tx, tenantId, storeId, 'PP');
      const entry = await postJournal(tx, {
        tenantId,
        storeId,
        entryNo: `J-${no}`,
        description: `پرداخت به تأمین‌کننده بابت فاکتور خرید ${purchase.purchaseNo} (${no})`,
        sourceType: 'PAYABLE_SETTLEMENT',
        sourceId: dto.idempotencyKey,
        subjectId: purchase.id,
        lines: [
          { accountCode: ACC.PAYABLE, debit: amountMinor },
          { accountCode: dto.paidFrom === 'CASH' ? ACC.CASH : ACC.BANK, credit: amountMinor },
        ],
      });
      await tx.purchase.update({ where: { id: purchase.id }, data: { paidMinor: { increment: amountMinor } } });
      await tx.outboxEvent.create({
        data: {
          tenantId,
          eventType: 'PAYABLE_SETTLED',
          aggregateId: purchase.id,
          idempotencyKey: `payable-settlement:${dto.idempotencyKey}`,
          payload: { purchaseId: purchase.id, entryNo: `J-${no}`, amountMinor: amountMinor.toString(), paidFrom: dto.paidFrom },
        },
      });
      return {
        id: entry?.id ?? '',
        entryNo: `J-${no}`,
        purchaseId: purchase.id,
        amountMinor: amountMinor.toString(),
        paidFrom: dto.paidFrom,
        createdAt: entry?.createdAt ?? new Date(),
      };
    });
  }
}
