import { IsEmail, IsString, MinLength } from 'class-validator';

export class LoginDto {
  @IsEmail({}, { message: 'ایمیل معتبر وارد کنید.' })
  email!: string;

  @IsString()
  @MinLength(8, { message: 'رمز عبور حداقل ۸ کاراکتر است.' })
  password!: string;
}
