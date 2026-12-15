import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { buildSaleReturnJournalDraft } from '../../../../packages/accounting/src/journal-builder';

export interface ReturnLineDto {
  originalSaleItemId: string;
  qtyScaled: bigint;
}

export interface CreateSaleReturnCommand {
  tenantId: string;
  storeId: string;
  terminalId: string;
  warehouseId: string;
  actorId: string;
  originalSaleId: string;
  returnNo: string;
  reason: string;
  returnedAt: Date;
  refundMethodCode: 'CASH' | 'POS_CARD' | 'KALABARG' | 'CREDIT';
  idempotencyKey: string;
  correlationId: string;
  items: ReturnLineDto[];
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

@Injectable()
export class SaleReturnService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Processes an immutable Sale Return:
   * 1. Verifies original sale exists & prevents over-returning quantities
   * 2. Restores inventory via positive SALE_RETURN InventoryMovement entries
   * 3. Updates original Sale status (PARTIALLY_RETURNED / FULLY_RETURNED)
   * 4. Generates a separate balanced reversal JournalEntry
   * 5. Enqueues OutboxEvent & AuditLog atomically
   */
  async processReturn(cmd: CreateSaleReturnCommand) {
    if (!cmd.items || cmd.items.length === 0) {
      throw new BadRequestException('حداقل یک ردیف کالا برای ثبت مرجوعی الزامی است.');
    }
    if (!cmd.reason || !cmd.reason.trim()) {
      throw new BadRequestException('ذکر دلیل مرجوعی الزامی است.');
    }

    return this.prisma.$transaction(
      async (tx) => {
        const originalSale = await tx.sale.findFirst({
          where: {
            id: cmd.originalSaleId,
            tenantId: cmd.tenantId,
            storeId: cmd.storeId,
          },
          include: {
            items: true,
            returns: {
              include: { items: true },
            },
          },
        });

        if (!originalSale) {
          throw new NotFoundException('فاکتور اصلی مورد نظر یافت نشد.');
        }
        if (originalSale.status === 'VOIDED' || originalSale.status === 'FULLY_RETURNED') {
          throw new ConflictException('این فاکتور قبلاً ابطال یا به‌طور کامل مرجوع شده است.');
        }

        const openPeriod = await tx.fiscalPeriod.findFirst({
          where: {
            tenantId: cmd.tenantId,
            status: 'OPEN',
            startsOn: { lte: cmd.returnedAt },
            endsOn: { gte: cmd.returnedAt },
          },
        });

        if (!openPeriod) {
          throw new ConflictException('دوره مالی باز برای تاریخ ثبت مرجوعی وجود ندارد.');
        }

        // Calculate previously returned quantities per original sale item
        const alreadyReturnedMap = new Map<string, bigint>();
        for (const prevRet of originalSale.returns) {
          for (const prevItem of prevRet.items) {
            alreadyReturnedMap.set(
              prevItem.originalSaleItemId,
              (alreadyReturnedMap.get(prevItem.originalSaleItemId) || 0n) + prevItem.qtyScaled
            );
          }
        }

        const saleItemMap = new Map(originalSale.items.map((i) => [i.id, i]));
        let refundTotalMinor = 0n;
        let cogsReversalMinor = 0n;

        const preparedReturnLines = cmd.items.map((reqLine) => {
          const origItem = saleItemMap.get(reqLine.originalSaleItemId);
          if (!origItem) {
            throw new BadRequestException(`ردیف فاکتور ${reqLine.originalSaleItemId} متعلق به این فاکتور نیست.`);
          }
          if (reqLine.qtyScaled <= 0n) {
            throw new BadRequestException('مقدار مرجوعی باید بزرگ‌تر از صفر باشد.');
          }

          const previouslyReturned = alreadyReturnedMap.get(origItem.id) || 0n;
          const remainingReturnable = origItem.qtyScaled - previouslyReturned;

          if (reqLine.qtyScaled > remainingReturnable) {
            throw new BadRequestException(
              `مقدار مرجوعی برای کالای «${origItem.nameSnapshot}» بیش از مقدار قابل برگشت است.`
            );
          }

          // Proportional refund & COGS calculation in BigInt
          const lineRefundMinor = (origItem.lineTotalMinor * reqLine.qtyScaled) / origItem.qtyScaled;
          const scaleFactor = BigInt(origItem.qtyScale || 1);
          const lineCogsMinor = (origItem.costSnapshotMinor * reqLine.qtyScaled) / scaleFactor;

          refundTotalMinor += lineRefundMinor;
          cogsReversalMinor += lineCogsMinor;

          alreadyReturnedMap.set(origItem.id, previouslyReturned + reqLine.qtyScaled);

          return {
            origItem,
            qtyScaled: reqLine.qtyScaled,
            amountMinor: lineRefundMinor,
          };
        });

        // Determine if the entire original sale is now fully returned
        const isFullyReturned = originalSale.items.every(
          (item) => (alreadyReturnedMap.get(item.id) || 0n) === item.qtyScaled
        );

        const saleReturn = await tx.saleReturn.create({
          data: {
            tenantId: cmd.tenantId,
            storeId: cmd.storeId,
            originalSaleId: originalSale.id,
            returnNo: cmd.returnNo,
            reason: cmd.reason.trim(),
            totalMinor: refundTotalMinor,
            createdBy: cmd.actorId,
            items: {
              create: preparedReturnLines.map((l) => ({
                originalSaleItemId: l.origItem.id,
                qtyScaled: l.qtyScaled,
                amountMinor: l.amountMinor,
              })),
            },
          },
        });

        await tx.sale.update({
          where: { id: originalSale.id },
          data: {
            status: isFullyReturned ? 'FULLY_RETURNED' : 'PARTIALLY_RETURNED',
          },
        });

        // Record positive InventoryMovements (SALE_RETURN)
        await tx.inventoryMovement.createMany({
          data: preparedReturnLines.map((l) => ({
            tenantId: cmd.tenantId,
            storeId: cmd.storeId,
            warehouseId: cmd.warehouseId,
            productId: l.origItem.productId,
            movementType: 'SALE_RETURN',
            qtyDeltaScaled: l.qtyScaled,
            qtyScale: l.origItem.qtyScale,
            unitCostMinor: l.origItem.costSnapshotMinor,
            sourceType: 'SALE_RETURN',
            sourceId: saleReturn.id,
            occurredAt: cmd.returnedAt,
          })),
        });

        // Build & post balanced reversal JournalEntry
        const journalDraft = buildSaleReturnJournalDraft({
          saleReturnId: saleReturn.id,
          returnNo: cmd.returnNo,
          originalReceiptNo: originalSale.receiptNo,
          returnedAt: cmd.returnedAt,
          refundTotalMinor,
          cogsReversalMinor,
          refundMethodCode: cmd.refundMethodCode,
          accountMapping: cmd.accountMapping,
        });

        const requiredCodes = [...new Set(journalDraft.lines.map((l) => l.accountCode))];
        const accounts = await tx.account.findMany({
          where: {
            tenantId: cmd.tenantId,
            code: { in: requiredCodes },
            isPostable: true,
          },
        });
        const accountMap = new Map(accounts.map((a) => [a.code, a.id]));

        for (const code of requiredCodes) {
          if (!accountMap.has(code)) {
            throw new ConflictException(`کد حساب معین «${code}» در کدینگ سازمان یافت نشد.`);
          }
        }

        const journalEntry = await tx.journalEntry.create({
          data: {
            tenantId: cmd.tenantId,
            storeId: cmd.storeId,
            periodId: openPeriod.id,
            entryNo: `JRN-RET-${cmd.returnNo}`,
            sourceType: journalDraft.sourceType,
            sourceId: journalDraft.sourceId,
            ruleVersion: journalDraft.ruleVersion,
            status: 'POSTED',
            entryDate: journalDraft.entryDate,
            description: journalDraft.description,
            lines: {
              create: journalDraft.lines.map((line) => ({
                accountId: accountMap.get(line.accountCode)!,
                debitMinor: line.debitMinor,
                creditMinor: line.creditMinor,
                currency: 'IRR',
                lineDescription: line.lineDescription ?? null,
              })),
            },
          },
        });

        await tx.outboxEvent.create({
          data: {
            tenantId: cmd.tenantId,
            terminalId: cmd.terminalId,
            aggregateType: 'SALE_RETURN',
            aggregateId: saleReturn.id,
            eventType: 'SALE_RETURN_POSTED',
            sequenceNo: BigInt(Date.now()),
            idempotencyKey: `outbox_ret_${cmd.idempotencyKey}`,
            status: 'PENDING',
            payload: {
              saleReturnId: saleReturn.id,
              originalSaleId: originalSale.id,
              returnNo: saleReturn.returnNo,
              totalMinor: refundTotalMinor.toString(),
              journalEntryId: journalEntry.id,
            },
          },
        });

        await tx.auditLog.create({
          data: {
            tenantId: cmd.tenantId,
            actorId: cmd.actorId,
            terminalId: cmd.terminalId,
            action: 'SALE_RETURN_POSTED',
            entityType: 'SALE_RETURN',
            entityId: saleReturn.id,
            afterJson: {
              returnNo: saleReturn.returnNo,
              originalSaleId: originalSale.id,
              totalMinor: refundTotalMinor.toString(),
              journalEntryId: journalEntry.id,
            },
            correlationId: cmd.correlationId,
          },
        });

        return {
          saleReturnId: saleReturn.id,
          returnNo: saleReturn.returnNo,
          saleStatus: isFullyReturned ? 'FULLY_RETURNED' : 'PARTIALLY_RETURNED',
          refundTotalMinor: refundTotalMinor.toString(),
          journalEntryId: journalEntry.id,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }
    );
  }
            }
