import { Body, Controller, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { adjustQrRequest, bindQrRequest, BindQrRequest, createQrBatchRequest, qrListQuery, voidQrRequest } from '@wholesaleos/contracts';
import { z } from 'zod';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { ZodPipe } from '../common/zod.pipe';
import { InventoryModule } from '../inventory/inventory.module';
import { QrService } from './qr.service';

const orderQuery = z.object({ orderId: z.string().uuid().optional() });
const reconQuery = z.object({ search: z.string().optional(), onlyUnstickered: z.coerce.boolean().default(false) });

@Controller('qr')
export class QrController {
  constructor(private readonly qr: QrService) {}

  @Post('batches') @RequirePermissions('inventory.adjust')
  createBatch(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createQrBatchRequest)) body: z.infer<typeof createQrBatchRequest>) { return this.qr.createBatch(ctx, body.count); }

  @Get('batches') @RequirePermissions('inventory.read')
  batches(@Ctx() ctx: RequestContext) { return this.qr.listBatches(ctx); }

  @Get('batches/:id/codes') @RequirePermissions('inventory.adjust')
  batchCodes(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.qr.batchCodes(ctx, id); }

  @Get('reconciliation') @RequirePermissions('inventory.read')
  reconciliation(@Ctx() ctx: RequestContext, @Query(new ZodPipe(reconQuery)) q: z.infer<typeof reconQuery>) { return this.qr.reconciliation(ctx, q.search, q.onlyUnstickered); }

  @Get() @RequirePermissions('inventory.read')
  list(@Ctx() ctx: RequestContext, @Query(new ZodPipe(qrListQuery)) q: z.infer<typeof qrListQuery>) { return this.qr.list(ctx, q); }

  @Get(':code') @RequirePermissions('inventory.read')
  get(@Ctx() ctx: RequestContext, @Param('code') code: string, @Query(new ZodPipe(orderQuery)) q: z.infer<typeof orderQuery>) { return this.qr.get(ctx, code, q.orderId); }

  @Post(':code/bind') @HttpCode(200) @RequirePermissions('inventory.add')
  bind(@Ctx() ctx: RequestContext, @Param('code') code: string, @Body(new ZodPipe(bindQrRequest)) body: BindQrRequest, @Headers('idempotency-key') key?: string) {
    return this.qr.bind(ctx, code, body, key);
  }

  @Post(':code/void') @HttpCode(200) @RequirePermissions('inventory.add')
  void(@Ctx() ctx: RequestContext, @Param('code') code: string, @Body(new ZodPipe(voidQrRequest)) body: z.infer<typeof voidQrRequest>) { return this.qr.void(ctx, code, body); }

  @Post(':code/adjust') @HttpCode(200) @RequirePermissions('inventory.adjust')
  adjust(@Ctx() ctx: RequestContext, @Param('code') code: string, @Body(new ZodPipe(adjustQrRequest)) body: z.infer<typeof adjustQrRequest>) { return this.qr.adjust(ctx, code, body.quantity, body.reason); }
}

@Module({ imports: [InventoryModule], controllers: [QrController], providers: [QrService], exports: [QrService] })
export class QrModule {}
