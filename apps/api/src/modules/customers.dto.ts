import { IsBoolean, IsOptional, IsString, Length, Matches } from 'class-validator';
import { MINOR_MESSAGE, MINOR_PATTERN } from '../common/patterns';

export class CreateCustomerDto {
  @IsString()
  @Length(1, 120, { message: 'نام مشتری الزامی است (حداکثر ۱۲۰ کاراکتر).' })
  name!: string;

  @IsOptional()
  @IsString()
  @Length(1, 30, { message: 'شماره تماس حداکثر ۳۰ کاراکتر است.' })
  phone?: string;

  @IsOptional()
  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  creditLimitMinor?: string;
}

export class UpdateCustomerDto {
  @IsOptional()
  @IsString()
  @Length(1, 120, { message: 'نام مشتری باید بین ۱ تا ۱۲۰ کاراکتر باشد.' })
  name?: string;

  @IsOptional()
  @IsString()
  @Length(1, 30, { message: 'شماره تماس حداکثر ۳۰ کاراکتر است.' })
  phone?: string;

  @IsOptional()
  @Matches(MINOR_PATTERN, { message: MINOR_MESSAGE })
  creditLimitMinor?: string;

  @IsOptional()
  @IsBoolean({ message: 'وضعیت مشتری نامعتبر است.' })
  isActive?: boolean;
}
