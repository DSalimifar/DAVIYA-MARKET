import { IsBoolean, IsOptional, IsString, Length, Matches } from 'class-validator';
import { MINOR_MESSAGE, MINOR_PATTERN, QTY_MESSAGE, QTY_PATTERN } from '../common/patterns';

export class CreateProductDto {
  @IsString({ message: 'نام کالا الزامی است.' })
  @Length(1, 120, { message: 'نام کالا باید بین ۱ تا ۱۲۰ کاراکتر باشد.' })
  name!: string;

  @IsString({ message: 'بارکد الزامی است.' })
  @Length(1, 64, { message: 'بارکد باید بین ۱ تا ۶۴ کاراکتر باشد.' })
  barcode!: string;

  @IsOptional()
  @IsString()
  @Length(1, 20, { message: 'واحد کالا حداکثر ۲۰ کاراکتر است.' })
  unit?: string;

  @IsString({ message: 'قیمت فروش الزامی است.' })
  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  priceMinor!: string;

  @IsOptional()
  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  costMinor?: string;

  @IsOptional()
  @Matches(QTY_PATTERN, { message: QTY_MESSAGE })
  stockQty?: string;

  @IsOptional()
  @Matches(QTY_PATTERN, { message: QTY_MESSAGE })
  minStock?: string;

  @IsOptional()
  @IsBoolean({ message: 'وضعیت مشمول کالابرگ نامعتبر است.' })
  kalabargEligible?: boolean;
}
