import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  addressInput, createCustomerCategoryRequest, createCustomerRequest, CreateCustomerRequest, customerListQuery,
  updateCustomerRequest, UpdateCustomerRequest,
} from '@wholesaleos/contracts';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { dec, s4 } from '../common/decimal';
import { StaleVersionException } from '../common/errors';
import { assertTenantRefs } from '../common/tenant';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const include = { addresses: true, category: true } satisfies Prisma.CustomerInclude;
type Full = Prisma.CustomerGetPayload<{ include: typeof include }>;
const view = (c: Full) => ({
  id: c.id, code: c.code, name: c.name, gstin: c.gstin, phone: c.phone, email: c.email,
  category: c.category ? { id: c.category.id, name: c.category.name } : null,
  priceListId: c.priceListId, creditLimit: s4(c.creditLimit), paymentTermsDays: c.paymentTermsDays,
  isActive: c.isActive, version: c.version, updatedAt: c.updatedAt,
  addresses: c.addresses.map(({ tenantId: _t, customerId: _c, ...a }) => a),
});

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(tenantId: string, q: z.infer<typeof customerListQuery>) {
    const where: Prisma.CustomerWhereInput = {
      tenantId, categoryId: q.categoryId,
      ...(q.includeInactive ? {} : { isActive: true }),
      ...(q.search ? { OR: [
        { name: { contains: q.search, mode: 'insensitive' } },
        { code: { contains: q.search, mode: 'insensitive' } },
        { phone: { contains: q.search } },
        { gstin: { contains: q.search, mode: 'insensitive' } },
      ] } : {}),
    };
    const [items, total] = await Promise.all([
      this.prisma.customer.findMany({ where, include, orderBy: { name: 'asc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.customer.count({ where }),
    ]);
    return { items: items.map(view), page: q.page, pageSize: q.pageSize, total };
  }

  async get(tenantId: string, id: string) {
    const c = await this.prisma.customer.findFirst({ where: { tenantId, id }, include });
    if (!c) throw new NotFoundException('Customer not found');
    return view(c);
  }

  async create(ctx: RequestContext, input: CreateCustomerRequest) {
    return this.prisma.$transaction(async (tx) => {
      await assertTenantRefs(tx, ctx.tenantId, { customerCategoryId: input.categoryId, priceListId: input.priceListId });
      // Sequential human-friendly code; the (tenant, code) unique index turns a race into a 409 retry
      const code = input.code ?? `C${String((await tx.customer.count({ where: { tenantId: ctx.tenantId } })) + 1).padStart(5, '0')}`;
      const c = await tx.customer.create({
        data: {
          tenantId: ctx.tenantId, code, name: input.name, gstin: input.gstin, phone: input.phone, email: input.email,
          categoryId: input.categoryId, priceListId: input.priceListId,
          creditLimit: input.creditLimit ? dec(input.creditLimit) : null, paymentTermsDays: input.paymentTermsDays,
          addresses: { create: input.addresses.map((a) => ({ ...a, tenantId: ctx.tenantId })) },
        },
        include,
      });
      await this.audit.record(tx, ctx, { action: 'customer.created', entityType: 'customer', entityId: c.id, after: view(c) });
      return view(c);
    });
  }

  async update(ctx: RequestContext, id: string, input: UpdateCustomerRequest) {
    return this.prisma.$transaction(async (tx) => {
      const current = await tx.customer.findFirst({ where: { tenantId: ctx.tenantId, id }, include });
      if (!current) throw new NotFoundException('Customer not found');
      await assertTenantRefs(tx, ctx.tenantId, { customerCategoryId: input.categoryId, priceListId: input.priceListId });
      const { version, creditLimit, ...rest } = input;
      const res = await tx.customer.updateMany({
        where: { id, tenantId: ctx.tenantId, version },
        data: { ...rest, creditLimit: creditLimit === undefined ? undefined : dec(creditLimit), version: { increment: 1 } },
      });
      if (res.count !== 1) throw new StaleVersionException('Customer', current.version);
      const after = await tx.customer.findUniqueOrThrow({ where: { id }, include });
      await this.audit.record(tx, ctx, { action: 'customer.updated', entityType: 'customer', entityId: id, before: view(current), after: view(after) });
      return view(after);
    });
  }

  async addAddress(ctx: RequestContext, id: string, input: z.infer<typeof addressInput>) {
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.customer.findFirst({ where: { tenantId: ctx.tenantId, id } });
      if (!c) throw new NotFoundException('Customer not found');
      const a = await tx.customerAddress.create({ data: { ...input, tenantId: ctx.tenantId, customerId: id } });
      await tx.customer.update({ where: { id }, data: { version: { increment: 1 } } });
      await this.audit.record(tx, ctx, { action: 'customer.address_added', entityType: 'customer', entityId: id, after: a });
      return a;
    });
  }
}

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}
  @Get() @RequirePermissions('customer.read')
  list(@Ctx() ctx: RequestContext, @Query(new ZodPipe(customerListQuery)) q: z.infer<typeof customerListQuery>) { return this.customers.list(ctx.tenantId, q); }
  @Get(':id') @RequirePermissions('customer.read')
  get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.customers.get(ctx.tenantId, id); }
  @Post() @RequirePermissions('customer.create')
  create(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createCustomerRequest)) body: CreateCustomerRequest) { return this.customers.create(ctx, body); }
  @Patch(':id') @RequirePermissions('customer.update')
  update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateCustomerRequest)) body: UpdateCustomerRequest) {
    return this.customers.update(ctx, id, body);
  }
  @Post(':id/addresses') @RequirePermissions('customer.update')
  addAddress(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(addressInput)) body: z.infer<typeof addressInput>) {
    return this.customers.addAddress(ctx, id, body);
  }
}

@Controller('customer-categories')
export class CustomerCategoriesController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}
  @Get() @RequirePermissions('customer.read')
  list(@Ctx() ctx: RequestContext) { return this.prisma.customerCategory.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { name: 'asc' } }); }
  @Post() @RequirePermissions('customer.create')
  create(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createCustomerCategoryRequest)) body: z.infer<typeof createCustomerCategoryRequest>) {
    return this.prisma.$transaction(async (tx) => {
      await assertTenantRefs(tx, ctx.tenantId, { priceListId: body.priceListId });
      const c = await tx.customerCategory.create({ data: { tenantId: ctx.tenantId, ...body } });
      await this.audit.record(tx, ctx, { action: 'customer_category.created', entityType: 'customer_category', entityId: c.id, after: c });
      return c;
    });
  }
}

@Module({ controllers: [CustomersController, CustomerCategoriesController], providers: [CustomersService] })
export class CustomersModule {}
