import { Body, Controller, Delete, Get, Headers, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  allocatePaymentRequest, cancelInvoiceRequest, clearChequeRequest, depositChequeRequest, createInvoiceRequest, CreateInvoiceRequest, invoiceListQuery, ledgerQuery,
  openingBalanceRequest, paymentListQuery, recordPaymentRequest, RecordPaymentRequest, reversePaymentRequest, updateInvoiceRequest, UpdateInvoiceRequest,
} from '@wholesaleos/contracts';
import { z } from 'zod';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { ZodPipe } from '../common/zod.pipe';
import { InventoryModule } from '../inventory/inventory.module';
import { PricingModule } from '../pricing/pricing.module';
import { AllocationService } from './allocation.service';
import { InvoicesService } from './invoices.service';
import { LedgerService } from './ledger.service';
import { PaymentsService } from './payments.service';

@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}
  @Get() @RequirePermissions('invoice.read')
  list(@Ctx() ctx: RequestContext, @Query(new ZodPipe(invoiceListQuery)) q: z.infer<typeof invoiceListQuery>) { return this.invoices.list(ctx.tenantId, q); }
  @Get(':id') @RequirePermissions('invoice.read')
  get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.invoices.get(ctx.tenantId, id); }
  @Post() @RequirePermissions('invoice.create')
  create(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createInvoiceRequest)) body: CreateInvoiceRequest, @Headers('idempotency-key') key?: string) {
    return this.invoices.create(ctx, body, key);
  }
  @Put(':id') @RequirePermissions('invoice.create')
  update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateInvoiceRequest)) body: UpdateInvoiceRequest) {
    return this.invoices.updateDraft(ctx, id, body);
  }
  @Delete(':id') @HttpCode(204) @RequirePermissions('invoice.create')
  remove(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.invoices.deleteDraft(ctx, id); }
  @Post(':id/post') @HttpCode(200) @RequirePermissions('invoice.post')
  post(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.invoices.post(ctx, id); }
  @Post(':id/cancel') @HttpCode(200) @RequirePermissions('invoice.cancel')
  cancel(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(cancelInvoiceRequest)) body: z.infer<typeof cancelInvoiceRequest>) {
    return this.invoices.cancel(ctx, id, body.reason);
  }
}

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}
  @Get() @RequirePermissions('payment.read')
  list(@Ctx() ctx: RequestContext, @Query(new ZodPipe(paymentListQuery)) q: z.infer<typeof paymentListQuery>) { return this.payments.list(ctx.tenantId, q); }
  @Get(':id') @RequirePermissions('payment.read')
  get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.payments.get(ctx.tenantId, id); }
  @Post() @RequirePermissions('payment.create')
  record(@Ctx() ctx: RequestContext, @Body(new ZodPipe(recordPaymentRequest)) body: RecordPaymentRequest, @Headers('idempotency-key') key?: string) {
    return this.payments.record(ctx, body, key);
  }
  @Post(':id/allocate') @HttpCode(200) @RequirePermissions('payment.create')
  allocate(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(allocatePaymentRequest)) body: z.infer<typeof allocatePaymentRequest>) {
    return this.payments.allocate(ctx, id, body.allocations);
  }
  @Post(':id/deposit') @HttpCode(200) @RequirePermissions('payment.create')
  deposit(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(depositChequeRequest)) body: z.infer<typeof depositChequeRequest>) {
    return this.payments.deposit(ctx, id, body.date);
  }
  @Post(':id/clear') @HttpCode(200) @RequirePermissions('payment.create')
  clear(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(clearChequeRequest)) body: z.infer<typeof clearChequeRequest>) {
    return this.payments.clear(ctx, id, body.date);
  }
  @Post(':id/reverse') @HttpCode(200) @RequirePermissions('payment.reverse')
  reverse(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(reversePaymentRequest)) body: z.infer<typeof reversePaymentRequest>) {
    return this.payments.reverse(ctx, id, body.reason, body.bounced);
  }
}

@Controller()
export class LedgerController {
  constructor(private readonly ledger: LedgerService) {}
  @Get('customers/:id/ledger') @RequirePermissions('invoice.read', 'payment.read')
  get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Query(new ZodPipe(ledgerQuery)) q: z.infer<typeof ledgerQuery>) {
    return this.ledger.ledger(ctx.tenantId, id, q);
  }
  @Get('customers/:id/outstanding') @RequirePermissions('invoice.read')
  outstanding(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.ledger.outstanding(ctx.tenantId, id); }
  @Post('customers/:id/opening-balance') @RequirePermissions('accounting.manage')
  opening(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(openingBalanceRequest)) body: z.infer<typeof openingBalanceRequest>) {
    return this.ledger.setOpeningBalance(ctx, id, body);
  }
  @Get('reports/outstanding') @RequirePermissions('report.read')
  report(@Ctx() ctx: RequestContext) { return this.ledger.outstandingReport(ctx.tenantId); }
  @Get('dashboard/summary') @RequirePermissions('report.read')
  dashboard(@Ctx() ctx: RequestContext) { return this.ledger.dashboard(ctx.tenantId); }
}

@Module({
  imports: [InventoryModule, PricingModule],
  controllers: [InvoicesController, PaymentsController, LedgerController],
  providers: [InvoicesService, PaymentsService, LedgerService, AllocationService],
  exports: [InvoicesService],
})
export class BillingModule {}
