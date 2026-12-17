import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { JWT_SECRET } from '../env';
import type { AuthUser } from '../common/auth-user';
import type { Role } from '@prisma/client';

interface JwtPayload {
  sub?: string;
  tenantId?: string;
  storeId?: string | null;
  role?: Role;
  email?: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor() {
    super({ jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: JWT_SECRET });
  }

  validate(payload: JwtPayload): AuthUser {
    if (!payload.sub || !payload.tenantId || !payload.role) throw new UnauthorizedException();
    return {
      userId: payload.sub,
      tenantId: payload.tenantId,
      storeId: payload.storeId ?? null,
      role: payload.role,
      email: payload.email ?? '',
    };
  }
}
