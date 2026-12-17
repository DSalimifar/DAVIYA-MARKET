import { Body, Controller, Get, Param, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { CurrentUser, type AuthUser } from '../common/auth-user';
import { SalesService } from './sales.service';
import { CheckoutDto, CreateReturnDto, SettleReceivableDto } from './sales.dto';

@Controller('sales')
@UseGuards(JwtAuthGuard)
export class SalesController {
  constructor(private readonly service: SalesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.service.list(user);
  }

  @Post('checkout')
  checkout(@CurrentUser() user: AuthUser, @Body() dto: CheckoutDto) {
    return this.service.checkout(user, dto);
  }

  @Post(':id/returns')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'ADMIN', 'MANAGER')
  createReturn(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: CreateReturnDto) {
    return this.service.createReturn(user, id, dto);
  }

  @Post(':id/settle')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT')
  settleReceivable(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() dto: SettleReceivableDto) {
    return this.service.settleReceivable(user, id, dto);
  }
}
