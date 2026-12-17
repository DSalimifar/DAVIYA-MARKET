import { ExecutionContext, createParamDecorator } from '@nestjs/common';
import type { Role } from '@prisma/client';

/** Shape attached to the request by JwtStrategy.validate. */
export interface AuthUser {
  userId: string;
  tenantId: string;
  storeId: string | null;
  role: Role;
  email: string;
}

/** Authenticated user resolved from the JWT. */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext): AuthUser => {
  const request = ctx.switchToHttp().getRequest();
  return request.user as AuthUser;
});
