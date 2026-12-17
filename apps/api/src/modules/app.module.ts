import '../env';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { JWT_SECRET } from '../env';
import { PrismaService } from '../prisma.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtStrategy } from './jwt.strategy';
import { RolesGuard } from './roles.guard';
import { HealthController } from './health.controller';
import { ProductsController } from './products.controller';
import { ProductsService } from './products.service';
import { PurchasesController } from './purchases.controller';
import { PurchasesService } from './purchases.service';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';
import { KalabargController } from './kalabarg/kalabarg.controller';
import { KalabargService } from './kalabarg/kalabarg.service';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { ChequesController } from './cheques.controller';
import { ChequesService } from './cheques.service';

@Module({
  imports: [
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.register({
      secret: JWT_SECRET,
      signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN || '8h') as never },
    }),
  ],
  controllers: [
    HealthController,
    AuthController,
    ProductsController,
    PurchasesController,
    SalesController,
    ExpensesController,
    ReportsController,
    KalabargController,
    CustomersController,
    ChequesController,
  ],
  providers: [
    PrismaService,
    AuthService,
    JwtStrategy,
    RolesGuard,
    ProductsService,
    PurchasesService,
    SalesService,
    ExpensesService,
    ReportsService,
    KalabargService,
    CustomersService,
    ChequesService,
  ],
})
export class AppModule {}
