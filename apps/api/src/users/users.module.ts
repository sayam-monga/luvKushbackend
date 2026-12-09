import { Body, Controller, Get, Injectable, Module, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, BadRequestException } from '@nestjs/common';
import { createUserRequest, CreateUserRequest, updateGstSettingRequest, updateUserRequest, UpdateUserRequest } from '@wholesaleos/contracts';
import * as argon2 from 'argon2';
import { AuditService } from '../audit/audit.service';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const view = (m: { id: string; isActive: boolean; createdAt: Date; role: { name: string }; user: { id: string; name: string; email: string; phone: string | null } }) => ({
  membershipId: m.id, userId: m.user.id, name: m.user.name, email: m.user.email, phone: m.user.phone,
  role: m.role.name, isActive: m.isActive, createdAt: m.createdAt,
});
const include = { user: true, role: true } as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(tenantId: string) {
    const rows = await this.prisma.tenantUser.findMany({ where: { tenantId }, include, orderBy: { createdAt: 'asc' } });
    return rows.map(view);
  }

  async create(ctx: RequestContext, input: CreateUserRequest) {
    const passwordHash = await argon2.hash(input.password);
    return this.prisma.$transaction(async (tx) => {
      const role = await tx.role.findUniqueOrThrow({ where: { tenantId_name: { tenantId: ctx.tenantId, name: input.role } } });
      // An existing account (e.g. staff of another business) is linked rather than duplicated;
      // its password is NOT changed by another tenant's admin.
      const user = (await tx.user.findUnique({ where: { email: input.email } }))
        ?? (await tx.user.create({ data: { email: input.email, name: input.name, phone: input.phone, passwordHash } }));
      const m = await tx.tenantUser.create({ data: { tenantId: ctx.tenantId, userId: user.id, roleId: role.id }, include });
      await this.audit.record(tx, ctx, { action: 'user.added', entityType: 'user', entityId: user.id, after: { role: input.role } });
      return view(m);
    });
  }

  async update(ctx: RequestContext, userId: string, input: UpdateUserRequest) {
    return this.prisma.$transaction(async (tx) => {
      const m = await tx.tenantUser.findUnique({ where: { tenantId_userId: { tenantId: ctx.tenantId, userId } }, include });
      if (!m) throw new NotFoundException('User not found');
      if (userId === ctx.userId && (input.isActive === false || (input.role && input.role !== m.role.name))) {
        throw new BadRequestException({ code: 'SELF_LOCKOUT', message: 'You cannot deactivate yourself or change your own role' });
      }
      const roleId = input.role ? (await tx.role.findUniqueOrThrow({ where: { tenantId_name: { tenantId: ctx.tenantId, name: input.role } } })).id : undefined;
      const updated = await tx.tenantUser.update({ where: { id: m.id }, data: { roleId, isActive: input.isActive }, include });
      // Name/phone are global to the account; only update them if the user belongs solely to this tenant
      if (input.name !== undefined || input.phone !== undefined) {
        const memberships = await tx.tenantUser.count({ where: { userId } });
        if (memberships === 1) await tx.user.update({ where: { id: userId }, data: { name: input.name, phone: input.phone } });
      }
      if (input.isActive === false) {
        await tx.userSession.updateMany({ where: { userId, tenantId: ctx.tenantId, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      await this.audit.record(tx, ctx, {
        action: input.role ? 'user.permissions_changed' : 'user.updated', entityType: 'user', entityId: userId,
        before: { role: m.role.name, isActive: m.isActive }, after: { role: updated.role.name, isActive: updated.isActive },
      });
      return view(await tx.tenantUser.findUniqueOrThrow({ where: { id: m.id }, include }));
    });
  }
}

@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}
  @Get() @RequirePermissions('user.manage') list(@Ctx() ctx: RequestContext) { return this.users.list(ctx.tenantId); }
  @Post() @RequirePermissions('user.manage')
  create(@Ctx() ctx: RequestContext, @Body(new ZodPipe(createUserRequest)) body: CreateUserRequest) { return this.users.create(ctx, body); }
  @Patch(':id') @RequirePermissions('user.manage')
  update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(updateUserRequest)) body: UpdateUserRequest) {
    return this.users.update(ctx, id, body);
  }
}

@Controller('roles')
export class RolesController {
  constructor(private readonly prisma: PrismaService) {}
  @Get() @RequirePermissions('user.manage')
  async list(@Ctx() ctx: RequestContext) {
    const roles = await this.prisma.role.findMany({ where: { tenantId: ctx.tenantId }, include: { permissions: { include: { permission: true } } }, orderBy: { name: 'asc' } });
    return roles.map((r) => ({ id: r.id, name: r.name, isSystem: r.isSystem, permissions: r.permissions.map((p) => p.permission.code).sort() }));
  }
}

@Controller('settings')
export class SettingsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  /** Switch GST on or off for future bills. Posted bills keep the tax they were issued with. */
  @Put('gst') @RequirePermissions('settings.manage')
  setGst(@Ctx() ctx: RequestContext, @Body(new ZodPipe(updateGstSettingRequest)) body: { enabled: boolean }) {
    return this.prisma.$transaction(async (tx) => {
      const key = { tenantId_key: { tenantId: ctx.tenantId, key: 'gst.enabled' } };
      const before = (await tx.tenantSetting.findUnique({ where: key }))?.value === true;
      await tx.tenantSetting.upsert({ where: key, update: { value: body.enabled }, create: { tenantId: ctx.tenantId, key: 'gst.enabled', value: body.enabled } });
      await this.audit.record(tx, ctx, { action: 'settings.gst_changed', entityType: 'tenant_setting', entityId: 'gst.enabled', before: { enabled: before }, after: { enabled: body.enabled } });
      return { gst: body.enabled };
    });
  }
}

@Module({ controllers: [UsersController, RolesController, SettingsController], providers: [UsersService] })
export class UsersModule {}
