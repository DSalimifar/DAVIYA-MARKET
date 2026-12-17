import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from './auth.guard';
import { RolesGuard } from './roles.guard';
import { Roles } from './roles.decorator';
import { CurrentUser, type AuthUser } from '../common/auth-user';
import { ChequesService } from './cheques.service';
import { CreateChequeDto } from './cheques.dto';

@Controller('cheques')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('OWNER', 'ADMIN', 'MANAGER', 'ACCOUNTANT')
export class ChequesController {
  constructor(private readonly service: ChequesService) {}

  @Get()
  list(@CurrentUser() user: AuthUser, @Query('status') status?: string, @Query('customerId') customerId?: string) {
    return this.service.list(user, status, customerId);
  }

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateChequeDto) {
    return this.service.create(user, dto);
  }

  @Post(':id/clear')
  clear(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.clear(user, id);
  }

  @Post(':id/bounce')
  bounce(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.service.bounce(user, id);
  }
}
