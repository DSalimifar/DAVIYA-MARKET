import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsIn, IsNotEmpty, IsOptional, IsString, Length, Matches, ValidateNested } from 'class-validator';
import { IDEMPOTENCY_LENGTH, MINOR_MESSAGE, MINOR_PATTERN, QTY_MESSAGE, QTY_PATTERN } from '../common/patterns';
import type { PurchasePaymentMethod } from '@prisma/client';

export class PurchaseItemDto {
  @IsString()
  @IsNotEmpty({ message: 'کالای ردیف خرید مشخص نیست.' })
  productId!: string;

  @Matches(QTY_PATTERN, { message: QTY_MESSAGE })
  quantity!: string;

  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  unitCostMinor!: string;
}

export class CreatePurchaseDto {
  @IsOptional()
  @IsString()
  @Length(1, 120, { message: 'نام تأمین‌کننده حداکثر ۱۲۰ کاراکتر است.' })
  supplierName?: string;

  @IsIn(['CASH', 'BANK', 'CREDIT'], { message: 'روش پرداخت خرید نامعتبر است.' })
  paymentMethod!: PurchasePaymentMethod;

  @IsString()
  @Length(IDEMPOTENCY_LENGTH.min, IDEMPOTENCY_LENGTH.max)
  idempotencyKey!: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'فاکتور خرید باید حداقل یک ردیف داشته باشد.' })
  @ValidateNested({ each: true })
  @Type(() => PurchaseItemDto)
  items!: PurchaseItemDto[];
}

export class PayPayableDto {
  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  amountMinor!: string;

  @IsIn(['CASH', 'BANK'], { message: 'محل پرداخت نامعتبر است.' })
  paidFrom!: 'CASH' | 'BANK';

  @IsString()
  @Length(IDEMPOTENCY_LENGTH.min, IDEMPOTENCY_LENGTH.max)
  idempotencyKey!: string;
}
