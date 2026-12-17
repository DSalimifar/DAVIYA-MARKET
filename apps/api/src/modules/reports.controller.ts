import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { CurrentUser, type AuthUser } from '../common/auth-user';
import { ReportsService } from './reports.service';

const ACCOUNTING_ROLES = ['OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT'] as const;

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(private readonly service: ReportsService) {}

  @Get('summary')
  summary(@CurrentUser() user: AuthUser) {
    return this.service.summary(user);
  }

  @Get('trial-balance')
  @UseGuards(RolesGuard)
  @Roles(...ACCOUNTING_ROLES)
  trialBalance(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.trialBalance(user, from, to);
  }

  @Get('profit-loss')
  @UseGuards(RolesGuard)
  @Roles(...ACCOUNTING_ROLES)
  profitLoss(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.service.profitLoss(user, from, to);
  }
}
