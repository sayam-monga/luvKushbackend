import { Body, Controller, Get, Headers, Module, Post, Query } from '@nestjs/common';
import { movementQuery, stockAdjustmentRequest, StockAdjustmentRequest, stockQuery } from '@wholesaleos/contracts';
import { z } from 'zod';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { InventoryService } from './inventory.service';
import { ForbiddenException } from '@nestjs/common';

@Controller('inventory')
export class InventoryController {
  constructor(private readonly inventory: InventoryService) {}

  @Get('stock') @RequirePermissions('inventory.read')
  stock(@Ctx() ctx: RequestContext, @Query(new ZodPipe(stockQuery)) q: z.infer<typeof stockQuery>) { return this.inventory.listStock(ctx.tenantId, q); }

  @Get('movements') @RequirePermissions('inventory.read')
  movements(@Ctx() ctx: RequestContext, @Query(new ZodPipe(movementQuery)) q: z.infer<typeof movementQuery>) { return this.inventory.listMovements(ctx.tenantId, q); }

  /** Additions need inventory.add; anything that can reduce stock needs inventory.adjust. */
  @Post('adjustments') @RequirePermissions('inventory.add')
  adjust(@Ctx() ctx: RequestContext, @Body(new ZodPipe(stockAdjustmentRequest)) body: StockAdjustmentRequest, @Headers('idempotency-key') key?: string) {
    const additive = body.operation === 'OPENING' || body.operation === 'STOCK_ADD';
    if (!additive && !ctx.permissions.has('inventory.adjust')) {
      throw new ForbiddenException({ code: 'PERMISSION_DENIED', message: 'You do not have permission for this action', missing: ['inventory.adjust'] });
    }
    return this.inventory.adjust(ctx, body, key);
  }
}

@Controller('warehouses')
export class WarehousesController {
  constructor(private readonly prisma: PrismaService) {}
  @Get() @RequirePermissions('inventory.read')
  list(@Ctx() ctx: RequestContext) { return this.prisma.warehouse.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { code: 'asc' } }); }
}

@Module({ controllers: [InventoryController, WarehousesController], providers: [InventoryService], exports: [InventoryService] })
export class InventoryModule {}
