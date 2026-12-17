import { BadRequestException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { IS_PRODUCTION } from '../../env';
import { PrismaService } from '../../prisma.service';
import { ACC, postJournal } from '../../common/ledger';
import { parseMinor } from '../../common/money';
import { nextDocumentNo } from '../../common/sequence';
import { runSerializable } from '../../common/transaction';
import type { AuthUser } from '../../common/auth-user';
import type { BenefitProvider, BenefitRequest, BenefitResponse } from './provider';
import { MockKalabargProvider } from './mock.provider';
import type { CreateSettlementDto } from './kalabarg.dto';

const tomanText = (minor: bigint) => `${new Intl.NumberFormat('fa-IR').format(Number(minor / 10n))} تومان`;

@Injectable()
export class KalabargService {
  private readonly provider: BenefitProvider | null;

  constructor(private readonly db: PrismaService) {
    const mode = (process.env.KALABARG_PROVIDER || '').toLowerCase();
    // The mock provider is a testing tool only: never enabled in production unless explicitly forced for staging.
    if (mode === 'mock' && (!IS_PRODUCTION || process.env.KALABARG_ALLOW_MOCK === 'true')) {
      this.provider = new MockKalabargProvider();
    } else {
      this.provider = null;
    }
  }

  status() {
    if (!this.provider) {
      return {
        configured: false,
        providerCode: null,
        mode: 'disabled' as const,
        productionReady: false,
        message: 'اتصال کالابرگ فعال نیست؛ فروش با کالابرگ در صندوق غیرفعال است. برای اتصال واقعی، قرارداد پذیرندگی و اطلاعات درگاه لازم است.',
      };
    }
    if (!this.provider.productionReady) {
      return {
        configured: true,
        providerCode: this.provider.providerCode,
        mode: 'mock' as const,
        productionReady: false,
        message: 'درگاه آزمایشی کالابرگ فعال است و هیچ تراکنش واقعی انجام نمی‌شود. هر کد ۱۰ رقمی (به‌جز کدهای شروع‌شده با 0000) پذیرفته می‌شود.',
      };
    }
    return {
      configured: true,
      providerCode: this.provider.providerCode,
      mode: 'live' as const,
      productionReady: true,
      message: 'درگاه کالابرگ فعال است.',
    };
  }

  private requireProvider(): BenefitProvider {
    if (!this.provider) {
      throw new ServiceUnavailableException(
        'اتصال کالابرگ فعال نیست. برای اتصال واقعی، قرارداد پذیرندگی و اطلاعات درگاه لازم است.',
      );
    }
    return this.provider;
  }

  authorize(request: BenefitRequest): Promise<BenefitResponse> {
    return this.requireProvider().authorize(request);
  }

  reverse(providerTransactionId: string, idempotencyKey: string, amountMinor: string): Promise<BenefitResponse> {
    return this.requireProvider().reverse(providerTransactionId, idempotencyKey, amountMinor);
  }

  private async receivableBalance(db: Prisma.TransactionClient, tenantId: string, storeId: string): Promise<bigint> {
    const where: Prisma.JournalLineWhereInput = {
      entry: { tenantId, storeId, status: 'POSTED' },
      account: { tenantId, code: ACC.KALABARG_RECEIVABLE },
    };
    const [debit, credit] = await Promise.all([
      db.journalLine.aggregate({ where, _sum: { debitMinor: true } }),
      db.journalLine.aggregate({ where, _sum: { creditMinor: true } }),
    ]);
    return (debit._sum.debitMinor ?? 0n) - (credit._sum.creditMinor ?? 0n);
  }

  async receivable(user: AuthUser) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const balance = await this.receivableBalance(this.db, user.tenantId, user.storeId);
    return { balanceMinor: balance.toString() };
  }

  async settle(user: AuthUser, dto: CreateSettlementDto) {
    if (!user.storeId) throw new BadRequestException('کاربر به شعبه متصل نیست.');
    const tenantId = user.tenantId;
    const storeId = user.storeId;
    const reference = dto.reference.trim();
    if (!reference) throw new BadRequestException('شماره پیگیری تسویه الزامی است.');
    const amountMinor = parseMinor(dto.amountMinor, 'مبلغ تسویه');
    if (amountMinor <= 0n) throw new BadRequestException('مبلغ تسویه باید بزرگ‌تر از صفر باشد.');

    const existing = await this.findSettlement(tenantId, dto.idempotencyKey);
    if (existing) return existing;

    return runSerializable(this.db, async (tx) => {
      const duplicate = await this.findSettlement(tenantId, dto.idempotencyKey, tx);
      if (duplicate) return duplicate;

      const balance = await this.receivableBalance(tx, tenantId, storeId);
      if (amountMinor > balance) {
        throw new BadRequestException(`مبلغ تسویه بیشتر از مانده دریافتنی کالابرگ (${tomanText(balance)}) است.`);
      }
      const { no } = await nextDocumentNo(tx, tenantId, storeId, 'KS');
      const treasury = dto.receivedTo === 'CASH' ? ACC.CASH : ACC.BANK;
      const entry = await postJournal(tx, {
        tenantId,
        storeId,
        entryNo: `J-${no}`,
        description: `تسویه کالابرگ ${no} - پیگیری ${reference}`,
        sourceType: 'KALABARG_SETTLEMENT',
        sourceId: dto.idempotencyKey,
        lines: [
          { accountCode: treasury, debit: amountMinor },
          { accountCode: ACC.KALABARG_RECEIVABLE, credit: amountMinor },
        ],
      });
      await tx.outboxEvent.create({
        data: {
          tenantId,
          eventType: 'KALABARG_SETTLED',
          aggregateId: entry?.id ?? dto.idempotencyKey,
          idempotencyKey: `kalabarg-settlement:${dto.idempotencyKey}`,
          payload: { entryNo: `J-${no}`, amountMinor: amountMinor.toString(), receivedTo: dto.receivedTo, reference },
        },
      });
      return {
        id: entry?.id ?? '',
        entryNo: `J-${no}`,
        amountMinor: amountMinor.toString(),
        receivedTo: dto.receivedTo,
        reference,
        createdAt: entry?.createdAt ?? new Date(),
      };
    });
  }

  /** Replays an already-posted settlement (idempotent request). */
  private async findSettlement(tenantId: string, idempotencyKey: string, db: Prisma.TransactionClient = this.db) {
    const entry = await db.journalEntry.findFirst({
      where: { tenantId, sourceType: 'KALABARG_SETTLEMENT', sourceId: idempotencyKey },
      include: { lines: { include: { account: { select: { code: true } } } } },
    });
    if (!entry) return null;
    const creditLine = entry.lines.find((line) => line.account.code === ACC.KALABARG_RECEIVABLE);
    const treasuryLine = entry.lines.find((line) => line.account.code === ACC.CASH || line.account.code === ACC.BANK);
    const reference = entry.description.split('پیگیری ')[1] ?? '';
    return {
      id: entry.id,
      entryNo: entry.entryNo,
      amountMinor: (creditLine?.creditMinor ?? 0n).toString(),
      receivedTo: treasuryLine?.account.code === ACC.CASH ? ('CASH' as const) : ('BANK' as const),
      reference,
      createdAt: entry.createdAt,
    };
  }
}
