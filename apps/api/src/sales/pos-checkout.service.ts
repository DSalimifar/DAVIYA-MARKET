import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { Prisma, PrismaClient } from '@prisma/client';
import { buildSaleJournalDraft } from '../../../../packages/accounting/src/journal-builder';

export interface CheckoutItemDto {
  productId: string;
  barcodeSnapshot: string;
  nameSnapshot: string;
  qtyScaled: bigint;
  qtyScale: number;
  unitPriceMinor: bigint;
  discountMinor: bigint;
  taxMinor: bigint;
  costSnapshotMinor: bigint;
}

export interface CheckoutPaymentDto {
  methodCode: 'CASH' | 'POS_CARD' | 'KALABARG' | 'CREDIT';
  status: 'CONFIRMED' | 'PENDING' | 'DECLINED' | 'UNKNOWN';
  amountMinor: bigint;
  providerRef?: string;
  idempotencyKey: string;
}

export interface CreateSaleCommand {
  tenantId: string;
  storeId: string;
  terminalId: string;
  warehouseId: string;
  actorId: string;
  receiptNo: string;
  customerId?: string;
  soldAt: Date;
  idempotencyKey: string;
  correlationId: string;
  items: CheckoutItemDto[];
  payments: CheckoutPaymentDto[];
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

@Injectable()
export class PosCheckoutService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Executes a complete, atomic POS checkout:
   * 1. Enforces idempotency per (tenant, terminal, idempotencyKey)
   * 2. Validates open fiscal period & active terminal/store ownership
   * 3. Calculates exact BigInt line totals, discounts, taxes, and COGS
   * 4. Records immutable Sale, SaleItems, Payments & PaymentAllocations
   * 5. Appends SALE_ISSUE records to InventoryMovement ledger
   * 6. Generates & posts a balanced double-entry JournalEntry
   * 7. Enqueues an OutboxEvent & AuditLog in the exact same DB transaction
   */
  async executeCheckout(cmd: CreateSaleCommand) {
    if (!cmd.items || cmd.items.length === 0) {
      throw new BadRequestException('فاکتور فروش نمی‌تواند بدون کالا ثبت شود.');
    }
    if (!cmd.payments || cmd.payments.length === 0) {
      throw new BadRequestException('حداقل یک روش پرداخت برای ثبت فاکتور الزامی است.');
    }

    // 1. Check idempotency before entering heavy write transaction
    const existingSale = await this.prisma.sale.findUnique({
      where: {
        tenantId_terminalId_idempotencyKey: {
          tenantId: cmd.tenantId,
          terminalId: cmd.terminalId,
          idempotencyKey: cmd.idempotencyKey,
        },
      },
      include: { items: true, allocations: true },
    });

    if (existingSale) {
      return {
        idempotentReplay: true,
        saleId: existingSale.id,
        receiptNo: existingSale.receiptNo,
        totalMinor: existingSale.totalMinor.toString(),
      };
    }

    // 2. Compute exact monetary totals using BigInt (ADR-006)
    let subtotalMinor = 0n;
    let discountTotalMinor = 0n;
    let taxTotalMinor = 0n;
    let cogsTotalMinor = 0n;

    const preparedItems = cmd.items.map((item) => {
      if (item.qtyScaled <= 0n || item.unitPriceMinor < 0n || item.discountMinor < 0n || item.taxMinor < 0n) {
        throw new BadRequestException(`مقادیر عددی ردیف کالای «${item.nameSnapshot}» نامعتبر است.`);
      }

      const scaleFactor = BigInt(item.qtyScale || 1);
      const grossLine = (item.unitPriceMinor * item.qtyScaled) / scaleFactor;
      const lineTotalMinor = grossLine - item.discountMinor + item.taxMinor;

      if (lineTotalMinor < 0n) {
        throw new BadRequestException(`جمع ردیف کالای «${item.nameSnapshot}» نمی‌تواند منفی باشد.`);
      }

      const lineCogsMinor = (item.costSnapshotMinor * item.qtyScaled) / scaleFactor;

      subtotalMinor += grossLine;
      discountTotalMinor += item.discountMinor;
      taxTotalMinor += item.taxMinor;
      cogsTotalMinor += lineCogsMinor;

      return {
        ...item,
        lineTotalMinor,
        lineCogsMinor,
      };
    });

    const totalMinor = subtotalMinor - discountTotalMinor + taxTotalMinor;

    // 3. Validate split payments sum & status
    let paymentsSumMinor = 0n;
    for (const p of cmd.payments) {
      if (p.status !== 'CONFIRMED') {
        throw new BadRequestException(
          `پرداخت ${p.methodCode} در وضعیت ${p.status} است؛ ثبت قطعی فاکتور فقط با تایید قطعی مجاز است.`
        );
      }
      if (p.amountMinor <= 0n) {
        throw new BadRequestException('مبلغ هر پرداخت باید بزرگ‌تر از صفر باشد.');
      }
      paymentsSumMinor += p.amountMinor;
    }

    if (paymentsSumMinor !== totalMinor) {
      throw new BadRequestException(
        `مجموع مبالغ پرداختی (${paymentsSumMinor.toString()}) با مبلغ کل فاکتور (${totalMinor.toString()}) برابر نیست.`
      );
    }

    // 4. Execute atomic database transaction
    return this.prisma.$transaction(
      async (tx) => {
        // Verify open fiscal period covering soldAt
        const openPeriod = await tx.fiscalPeriod.findFirst({
          where: {
            tenantId: cmd.tenantId,
            status: 'OPEN',
            startsOn: { lte: cmd.soldAt },
            endsOn: { gte: cmd.soldAt },
          },
        });

        if (!openPeriod) {
          throw new ConflictException('دوره مالی باز و معتبری برای تاریخ این فاکتور یافت نشد.');
        }

        // Verify store & terminal belong to the tenant
        const terminal = await tx.terminal.findFirst({
          where: {
            id: cmd.terminalId,
            storeId: cmd.storeId,
            tenantId: cmd.tenantId,
            status: 'ACTIVE',
          },
        });

        if (!terminal) {
          throw new BadRequestException('صندوق انتخاب‌شده معتبر یا فعال نیست.');
        }

        // Create immutable Sale record
        const sale = await tx.sale.create({
          data: {
            tenantId: cmd.tenantId,
            storeId: cmd.storeId,
            terminalId: cmd.terminalId,
            receiptNo: cmd.receiptNo,
            status: 'POSTED',
            customerId: cmd.customerId ?? null,
            soldAt: cmd.soldAt,
            subtotalMinor,
            discountMinor: discountTotalMinor,
            taxMinor: taxTotalMinor,
            totalMinor,
            currency: 'IRR',
            syncStatus: 'SYNCED',
            idempotencyKey: cmd.idempotencyKey,
            items: {
              create: preparedItems.map((i) => ({
                productId: i.productId,
                barcodeSnapshot: i.barcodeSnapshot,
                nameSnapshot: i.nameSnapshot,
                qtyScaled: i.qtyScaled,
                qtyScale: i.qtyScale,
                unitPriceMinor: i.unitPriceMinor,
                discountMinor: i.discountMinor,
                taxMinor: i.taxMinor,
                lineTotalMinor: i.lineTotalMinor,
                costSnapshotMinor: i.costSnapshotMinor,
              })),
            },
          },
        });

        // Create Payment & PaymentAllocation records
        for (const p of cmd.payments) {
          const payment = await tx.payment.create({
            data: {
              tenantId: cmd.tenantId,
              storeId: cmd.storeId,
              methodCode: p.methodCode,
              amountMinor: p.amountMinor,
              currency: 'IRR',
              status: 'CONFIRMED',
              providerRef: p.providerRef ?? null,
              idempotencyKey: p.idempotencyKey,
              confirmedAt: cmd.soldAt,
            },
          });

          await tx.paymentAllocation.create({
            data: {
              paymentId: payment.id,
              saleId: sale.id,
              allocatedMinor: p.amountMinor,
            },
          });
        }

        // Record Inventory Movements (SALE_ISSUE -> negative delta)
        await tx.inventoryMovement.createMany({
          data: preparedItems.map((i) => ({
            tenantId: cmd.tenantId,
            storeId: cmd.storeId,
            warehouseId: cmd.warehouseId,
            productId: i.productId,
            movementType: 'SALE_ISSUE',
            qtyDeltaScaled: -i.qtyScaled,
            qtyScale: i.qtyScale,
            unitCostMinor: i.costSnapshotMinor,
            sourceType: 'SALE',
            sourceId: sale.id,
            occurredAt: cmd.soldAt,
          })),
        });

        // Build & validate balanced double-entry Journal Draft
        const journalDraft = buildSaleJournalDraft({
          saleId: sale.id,
          receiptNo: cmd.receiptNo,
          soldAt: cmd.soldAt,
          totalMinor,
          cogsTotalMinor,
          payments: cmd.payments.map((p) => ({
            methodCode: p.methodCode,
            status: p.status,
            allocatedMinor: p.amountMinor,
            providerRef: p.providerRef,
          })),
          accountMapping: cmd.accountMapping,
        });

        // Resolve account codes to tenant-scoped Account IDs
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
            throw new ConflictException(`کد حساب معین «${code}» در کدینگ این سازمان یافت نشد یا قابل ثبت نیست.`);
          }
        }

        const journalEntry = await tx.journalEntry.create({
          data: {
            tenantId: cmd.tenantId,
            storeId: cmd.storeId,
            periodId: openPeriod.id,
            entryNo: `JRN-${cmd.receiptNo}`,
            sourceType: journalDraft.sourceType,
            sourceId: journalDraft.sourceId,
            ruleVersion: journalDraft.ruleVersion,
            status: 'POSTED',
            entryDate: journalDraft.entryDate,
            description: journalDraft.description,
            lines: {
              create: journalDraft.lines.map((line) => ({
                accountId: accountMap.get(line.accountCode)!,
                partyId: line.partyId ?? null,
                debitMinor: line.debitMinor,
                creditMinor: line.creditMinor,
                currency: 'IRR',
                lineDescription: line.lineDescription ?? null,
              })),
            },
          },
        });

        // Enqueue Transactional Outbox event for sync/downstream consumers
        await tx.outboxEvent.create({
          data: {
            tenantId: cmd.tenantId,
            terminalId: cmd.terminalId,
            aggregateType: 'SALE',
            aggregateId: sale.id,
            eventType: 'SALE_POSTED',
            sequenceNo: BigInt(Date.now()),
            idempotencyKey: `outbox_${cmd.idempotencyKey}`,
            status: 'PENDING',
            payload: {
              saleId: sale.id,
              receiptNo: sale.receiptNo,
              totalMinor: sale.totalMinor.toString(),
              journalEntryId: journalEntry.id,
            },
          },
        });

        // Record Immutable Audit Log
        await tx.auditLog.create({
          data: {
            tenantId: cmd.tenantId,
            actorId: cmd.actorId,
            terminalId: cmd.terminalId,
            action: 'SALE_POSTED',
            entityType: 'SALE',
            entityId: sale.id,
            afterJson: {
              receiptNo: sale.receiptNo,
              totalMinor: sale.totalMinor.toString(),
              journalEntryId: journalEntry.id,
            },
            correlationId: cmd.correlationId,
          },
        });

        return {
          idempotentReplay: false,
          saleId: sale.id,
          receiptNo: sale.receiptNo,
          journalEntryId: journalEntry.id,
          totalMinor: sale.totalMinor.toString(),
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
      }
    );
  }
          }
