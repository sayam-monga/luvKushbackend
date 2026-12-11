import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { randomUUID } from 'crypto';
import { AccountingModule } from './accounting/accounting.module';
import { BillingModule } from './billing/billing.module';
import { AuditController } from './audit/audit.controller';
import { AuditModule } from './audit/audit.service';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { AuthService } from './auth/auth.service';
import { TenantBootstrapService } from './auth/tenant-bootstrap.service';
import { AllExceptionsFilter } from './common/errors';
import { IdempotencyModule } from './common/idempotency';
import { CustomersModule } from './customers/customers.module';
import { HealthController } from './health/health.controller';
import { InventoryModule } from './inventory/inventory.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrdersModule } from './orders/orders.module';
import { QrModule } from './qr/qr.module';
import { PricingModule } from './pricing/pricing.module';
import { PrismaModule } from './prisma/prisma.service';
import { ProductsModule } from './products/products.module';
import { UsersModule } from './users/users.module';

function requiredSecret(name: string) {
  const v = process.env[name];
  // 32 chars ≈ 192 bits of entropy for random secrets; shorter is brute-forceable for HS256
  if (!v || v.length < 32) throw new Error(`${name} must be set to at least 32 characters`);
  return v;
}

@Module({
  imports: [
    PrismaModule, AuditModule, IdempotencyModule,
    JwtModule.register({ global: true, secret: requiredSecret('JWT_ACCESS_SECRET') }),
    // 300 req/min per IP general ceiling: generous for a busy owner, stops runaway scripts
    ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: Number(process.env.RATE_LIMIT_PER_MIN ?? 300) }]),
    UsersModule, ProductsModule, CustomersModule, PricingModule, InventoryModule, AccountingModule, BillingModule, NotificationsModule, QrModule, OrdersModule,
  ],
  controllers: [HealthController, AuthController, AuditController],
  providers: [
    AuthService, TenantBootstrapService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply((req: any, res: any, next: () => void) => {
      const incoming = req.headers['x-request-id'];
      req.requestId = typeof incoming === 'string' && incoming.length <= 100 ? incoming : randomUUID();
      res.setHeader('x-request-id', req.requestId);
      next();
    }).forRoutes('*');
  }
}
