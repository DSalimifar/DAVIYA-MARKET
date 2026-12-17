import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@prisma/client';

/** Translates common Prisma errors into readable HTTP responses instead of generic 500s. */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter implements ExceptionFilter {
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse();
    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'خطای پایگاه داده رخ داد.';
    if (error.code === 'P2002') {
      status = HttpStatus.CONFLICT;
      message = 'این رکورد از قبل ثبت شده است (مقدار تکراری).';
    } else if (error.code === 'P2003') {
      status = HttpStatus.CONFLICT;
      message = 'این رکورد در جای دیگری استفاده شده و قابل حذف یا تغییر نیست.';
    } else if (error.code === 'P2025') {
      status = HttpStatus.NOT_FOUND;
      message = 'رکورد مورد نظر یافت نشد.';
    }
    const body: Record<string, unknown> = { statusCode: status, message };
    if (status === HttpStatus.INTERNAL_SERVER_ERROR) {
      console.error(error);
      if (process.env.NODE_ENV !== 'production') body.detail = error.message;
    }
    response.status(status).json(body);
  }
}

export type HttpErrorBody = { statusCode?: number; message?: string | string[] } & HttpException;
