import { IsIn, IsString, Length, Matches } from 'class-validator';
import { IDEMPOTENCY_LENGTH, MINOR_MESSAGE, MINOR_PATTERN } from '../../common/patterns';
import type { TreasuryAccount } from '@prisma/client';

export class CreateSettlementDto {
  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  amountMinor!: string;

  @IsString()
  @Length(1, 80, { message: 'شماره پیگیری تسویه الزامی است (حداکثر ۸۰ کاراکتر).' })
  reference!: string;

  @IsIn(['CASH', 'BANK'], { message: 'محل واریز تسویه نامعتبر است.' })
  receivedTo!: TreasuryAccount;

  @IsString()
  @Length(IDEMPOTENCY_LENGTH.min, IDEMPOTENCY_LENGTH.max)
  idempotencyKey!: string;
}
