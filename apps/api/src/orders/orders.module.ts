import { Body, Controller, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  cancelOrderRequest, createOrderRequest, CreateOrderRequest, invoiceFromOrderRequest, orderListQuery, reportShortRequest, scanItemRequest,
  ScanItemRequest, setPickedRequest,
} from '@wholesaleos/contracts';
import { z } from 'zod';
import { BillingModule } from '../billing/billing.module';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { ZodPipe } from '../common/zod.pipe';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { QrModule } from '../qr/qr.module';
import { OrdersService } from './orders.service';

const startRequest = z.object({ takeover: z.boolean().default(false) });

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get() @RequirePermissions('order.read')
  list(@Ctx() ctx: RequestContext, @Query(new ZodPipe(orderListQuery)) q: z.infer<typeof orderListQuery>) { return this.orders.list(ctx, q); }

  @Get(':id') @RequirePermissions('order.read')
  get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.orders.get(ctx, id); }

  @Post() @RequirePermissions('order.create')
  create(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createOrderRequest)) body: CreateOrderRequest, @Headers('idempotency-key') key?: string) {
    return this.orders.create(ctx, body, key);
  }

  @Post(':id/cancel') @HttpCode(200) @RequirePermissions('order.cancel')
  cancel(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelOrderRequest)) body: z.infer<typeof cancelOrderRequest>) {
    return this.orders.cancel(ctx, id, body.reason);
  }

  @Post(':id/start') @HttpCode(200) @RequirePermissions('warehouse.pick')
  start(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(startRequest)) body: z.infer<typeof startRequest>) {
    return this.orders.start(ctx, id, body.takeover);
  }

  @Post(':id/scan') @HttpCode(200) @RequirePermissions('warehouse.pick')
  scan(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(scanItemRequest)) body: ScanItemRequest) {
    return this.orders.scan(ctx, id, body);
  }

  @Post(':id/items/:itemId/picked') @HttpCode(200) @RequirePermissions('warehouse.pick')
  setPicked(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Body(new ZodPipe(setPickedRequest)) body: z.infer<typeof setPickedRequest>) {
    return this.orders.setPicked(ctx, id, itemId, body.quantity);
  }

  @Post(':id/picks/:pickId/undo') @HttpCode(200) @RequirePermissions('warehouse.pick')
  undoPick(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Param('pickId', ParseUUIDPipe) pickId: string) { return this.orders.undoPick(ctx, id, pickId); }

  @Post(':id/items/:itemId/short') @HttpCode(200) @RequirePermissions('warehouse.pick')
  short(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Param('itemId', ParseUUIDPipe) itemId: string, @Body(new ZodPipe(reportShortRequest)) body: z.infer<typeof reportShortRequest>) {
    return this.orders.reportShort(ctx, id, itemId, body.reason);
  }

  @Post(':id/ready') @HttpCode(200) @RequirePermissions('warehouse.pick')
  ready(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.orders.ready(ctx, id); }

  @Post(':id/invoice') @HttpCode(200) @RequirePermissions('invoice.create')
  invoice(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(invoiceFromOrderRequest)) body: z.infer<typeof invoiceFromOrderRequest>) {
    return this.orders.createInvoice(ctx, id, body.post);
  }
}

@Module({ imports: [BillingModule, InventoryModule, PricingModule, QrModule], controllers: [OrdersController], providers: [OrdersService] })
export class OrdersModule {}
