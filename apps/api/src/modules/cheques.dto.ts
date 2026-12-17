import { IsNotEmpty, IsOptional, IsString, Length, Matches } from 'class-validator';
import { IDEMPOTENCY_LENGTH, MINOR_MESSAGE, MINOR_PATTERN } from '../common/patterns';

export class CreateChequeDto {
  @IsString()
  @IsNotEmpty({ message: 'فاکتور نسیه مربوط به چک را انتخاب کنید.' })
  saleId!: string;

  @IsString()
  @Length(1, 40, { message: 'شماره چک الزامی است (حداکثر ۴۰ کاراکتر).' })
  chequeNo!: string;

  @IsOptional()
  @IsString()
  @Length(1, 80, { message: 'نام بانک حداکثر ۸۰ کاراکتر است.' })
  bankName?: string;

  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  amountMinor!: string;

  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'تاریخ سررسید چک باید به شکل YYYY-MM-DD باشد.' })
  dueDate!: string;

  @IsString()
  @Length(IDEMPOTENCY_LENGTH.min, IDEMPOTENCY_LENGTH.max)
  idempotencyKey!: string;
}
