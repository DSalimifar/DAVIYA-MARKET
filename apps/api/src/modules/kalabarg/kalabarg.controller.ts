import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth.guard';
import { RolesGuard } from '../roles.guard';
import { Roles } from '../roles.decorator';
import { CurrentUser, type AuthUser } from '../../common/auth-user';
import { KalabargService } from './kalabarg.service';
import { CreateSettlementDto } from './kalabarg.dto';

@Controller('kalabarg')
@UseGuards(JwtAuthGuard)
export class KalabargController {
  constructor(private readonly service: KalabargService) {}

  @Get('status')
  status() {
    return this.service.status();
  }

  @Get('receivable')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT')
  receivable(@CurrentUser() user: AuthUser) {
    return this.service.receivable(user);
  }

  @Post('settlements')
  @UseGuards(RolesGuard)
  @Roles('OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT')
  settle(@CurrentUser() user: AuthUser, @Body() dto: CreateSettlementDto) {
    return this.service.settle(user, dto);
  }
}
