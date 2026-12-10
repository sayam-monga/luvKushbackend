import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  createBrandRequest, createCategoryRequest, createProductRequest, CreateProductRequest, createUnitRequest,
  productListQuery, updateProductRequest, UpdateProductRequest,
} from '@wholesaleos/contracts';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { assertTenantRefs } from '../common/tenant';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { ProductsService } from './products.service';

@Controller('products')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  @Get() @RequirePermissions('product.read')
  list(@Ctx() ctx: RequestContext, @Query(new ZodPipe(productListQuery)) q: z.infer<typeof productListQuery>) { return this.products.list(ctx.tenantId, q, ctx.permissions.has('pricing.read')); }

  @Get('by-code/:code') @RequirePermissions('product.read')
  byCode(@Ctx() ctx: RequestContext, @Param('code') code: string) { return this.products.byCode(ctx.tenantId, code, ctx.permissions.has('pricing.read')); }

  @Get(':id') @RequirePermissions('product.read')
  get(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.products.get(ctx.tenantId, id, ctx.permissions.has('pricing.read')); }

  @Post() @RequirePermissions('product.create')
  create(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createProductRequest)) body: CreateProductRequest) { return this.products.create(ctx, body); }

  @Patch(':id') @RequirePermissions('product.update')
  update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateProductRequest)) body: UpdateProductRequest) {
    return this.products.update(ctx, id, body);
  }
}

/** Small reference-data endpoints: units, categories, brands. */
@Controller()
export class CatalogueController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  @Get('units') @RequirePermissions('product.read')
  units(@Ctx() ctx: RequestContext) { return this.prisma.unit.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { code: 'asc' } }); }

  @Post('units') @RequirePermissions('product.create')
  createUnit(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createUnitRequest)) body: z.infer<typeof createUnitRequest>) {
    return this.prisma.$transaction(async (tx) => {
      const u = await tx.unit.create({ data: { tenantId: ctx.tenantId, ...body } });
      await this.audit.record(tx, ctx, { action: 'unit.created', entityType: 'unit', entityId: u.id, after: u });
      return u;
    });
  }

  @Get('categories') @RequirePermissions('product.read')
  categories(@Ctx() ctx: RequestContext) { return this.prisma.productCategory.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { name: 'asc' } }); }

  @Post('categories') @RequirePermissions('product.create')
  createCategory(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createCategoryRequest)) body: z.infer<typeof createCategoryRequest>) {
    return this.prisma.$transaction(async (tx) => {
      if (body.parentId) await assertTenantRefs(tx, ctx.tenantId, { categoryId: body.parentId });
      const c = await tx.productCategory.create({ data: { tenantId: ctx.tenantId, ...body } });
      await this.audit.record(tx, ctx, { action: 'category.created', entityType: 'product_category', entityId: c.id, after: c });
      return c;
    });
  }

  @Get('brands') @RequirePermissions('product.read')
  brands(@Ctx() ctx: RequestContext) { return this.prisma.brand.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { name: 'asc' } }); }

  @Post('brands') @RequirePermissions('product.create')
  createBrand(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createBrandRequest)) body: z.infer<typeof createBrandRequest>) {
    return this.prisma.$transaction(async (tx) => {
      const b = await tx.brand.create({ data: { tenantId: ctx.tenantId, ...body } });
      await this.audit.record(tx, ctx, { action: 'brand.created', entityType: 'brand', entityId: b.id, after: b });
      return b;
    });
  }
}

@Module({ controllers: [ProductsController, CatalogueController], providers: [ProductsService], exports: [ProductsService] })
export class ProductsModule {}
