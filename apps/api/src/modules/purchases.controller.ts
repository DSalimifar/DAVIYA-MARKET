import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { CurrentUser, type AuthUser } from '../common/auth-user';
import { PurchasesService } from './purchases.service';
import { CreatePurchaseDto, PayPayableDto } from './purchases.dto';

@Controller('purchases')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT')
export class PurchasesController {
  constructor(private readonly service: PurchasesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user);
  }

  @Post()
  @Roles('OWNER', 'ADMIN', 'MANAGER')
  create(@CurrentUser() user: AuthUser, @Body() dto: CreatePurchaseDto) {
    return this.service.create(user, dto);
  }

  @Post(':id/payments')
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT')
  pay(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: PayPayableDto) {
    return this.service.pay(user, id, dto);
  }
}
