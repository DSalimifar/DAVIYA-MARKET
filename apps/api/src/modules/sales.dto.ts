import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsNotEmpty, IsOptional, IsString, Length, Matches, ValidateNested } from 'class-validator';
import { IDEMPOTENCY_LENGTH, MINOR_MESSAGE, MINOR_PATTERN, QTY_MESSAGE, QTY_PATTERN } from '../common/patterns';

export class CheckoutItemDto {
  @IsString()
  @IsNotEmpty({ message: 'کالای سبد فروش مشخص نیست.' })
  productId!: string;

  @Matches(QTY_PATTERN, { message: QTY_MESSAGE })
  quantity!: string;
}

export class CheckoutDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'سبد فروش خالی است.' })
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items!: CheckoutItemDto[];

  @IsOptional()
  @IsIn(['CASH', 'POS_CARD', 'KALABARG', 'CREDIT'], {
    message: 'روش پرداخت نامعتبر است.',
  })
  paymentMethod?: 'CASH' | 'POS_CARD' | 'KALABARG' | 'CREDIT';

  @IsString()
  @Length(IDEMPOTENCY_LENGTH.min, IDEMPOTENCY_LENGTH.max)
  idempotencyKey!: string;

  @IsOptional()
  @Matches(/^\d{10}$/, { message: 'کد کالابرگ باید ۱۰ رقم باشد.' })
  kalabargCode?: string;

  @IsOptional()
  @IsString()
  @Length(1, 120, { message: 'نام مشتری حداکثر ۱۲۰ کاراکتر است.' })
  customerName?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  customerId?: string;
}

export class ReturnItemDto {
  @IsString()
  @IsNotEmpty({ message: 'ردیف فاکتور برای مرجوعی مشخص نیست.' })
  saleItemId!: string;

  @Matches(QTY_PATTERN, { message: QTY_MESSAGE })
  quantity!: string;
}

export class CreateReturnDto {
  @IsArray()
  @ArrayMinSize(1, { message: 'حداقل یک ردیف برای مرجوعی انتخاب کنید.' })
  @ValidateNested({ each: true })
  @Type(() => ReturnItemDto)
  items!: ReturnItemDto[];

  @IsString()
  @Length(IDEMPOTENCY_LENGTH.min, IDEMPOTENCY_LENGTH.max)
  idempotencyKey!: string;
}

export class SettleReceivableDto {
  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  amountMinor!: string;

  @IsIn(['CASH', 'BANK'], { message: 'محل دریافت مبلغ نامعتبر است.' })
  receivedTo!: 'CASH' | 'BANK';

  @IsString()
  @Length(IDEMPOTENCY_LENGTH.min, IDEMPOTENCY_LENGTH.max)
  idempotencyKey!: string;
}
