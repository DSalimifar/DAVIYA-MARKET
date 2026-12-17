import { IsIn, IsString, Length, Matches } from 'class-validator';
import { IDEMPOTENCY_LENGTH, MINOR_MESSAGE, MINOR_PATTERN } from '../common/patterns';
import type { TreasuryAccount } from '@prisma/client';

export class CreateExpenseDto {
  @IsString()
  @Length(1, 120, { message: 'عنوان هزینه الزامی است (حداکثر ۱۲۰ کاراکتر).' })
  title!: string;

  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  amountMinor!: string;

  @IsIn(['CASH', 'BANK'], { message: 'محل پرداخت هزینه نامعتبر است.' })
  paidFrom!: TreasuryAccount;

  @IsString()
  @Length(IDEMPOTENCY_LENGTH.min, IDEMPOTENCY_LENGTH.max)
  idempotencyKey!: string;
}
