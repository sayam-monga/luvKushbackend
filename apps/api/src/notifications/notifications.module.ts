import { BadRequestException, Body, Controller, Delete, Get, Global, HttpCode, Module, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { paginationQuery, registerDeviceRequest, unregisterDeviceRequest } from '@wholesaleos/contracts';
import { z } from 'zod';
import { Ctx, RequestContext } from '../common/context';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway } from './events.gateway';
import { NotificationsService } from './notifications.service';
import { PushService } from './push.service';

@Controller()
export class NotificationsController {
  constructor(private readonly prisma: PrismaService) {}

  /** Phones register their Expo push token after login so they can be alerted when the app is closed. */
  @Post('devices') @HttpCode(204)
  async register(@Ctx() ctx: RequestContext, @Body(new ZodPipe(registerDeviceRequest)) body: z.infer<typeof registerDeviceRequest>) {
    if (!/^(Expo|Exponent)PushToken\[.+\]$/.test(body.pushToken)) throw new BadRequestException({ code: 'INVALID_PUSH_TOKEN', message: 'Not an Expo push token' });
    // A phone handed to another employee must stop alerting the previous user
    await this.prisma.deviceRegistration.deleteMany({ where: { pushToken: body.pushToken, NOT: { userId: ctx.userId } } });
    await this.prisma.deviceRegistration.upsert({
      where: { userId_pushToken: { userId: ctx.userId, pushToken: body.pushToken } },
      update: { platform: body.platform, tenantId: ctx.tenantId },
      create: { tenantId: ctx.tenantId, userId: ctx.userId, platform: body.platform, pushToken: body.pushToken },
    });
  }

  @Delete('devices') @HttpCode(204)
  async unregister(@Ctx() ctx: RequestContext, @Body(new ZodPipe(unregisterDeviceRequest)) body: z.infer<typeof unregisterDeviceRequest>) {
    await this.prisma.deviceRegistration.deleteMany({ where: { userId: ctx.userId, pushToken: body.pushToken } });
  }

  @Get('notifications')
  async list(@Ctx() ctx: RequestContext, @Query(new ZodPipe(paginationQuery)) q: z.infer<typeof paginationQuery>) {
    const where = { tenantId: ctx.tenantId, userId: ctx.userId };
    const [items, total, unread] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.notification.count({ where }),
      this.prisma.notification.count({ where: { ...where, readAt: null } }),
    ]);
    return { items, page: q.page, pageSize: q.pageSize, total, unread };
  }

  @Post('notifications/read-all') @HttpCode(204)
  async readAll(@Ctx() ctx: RequestContext) {
    await this.prisma.notification.updateMany({ where: { tenantId: ctx.tenantId, userId: ctx.userId, readAt: null }, data: { readAt: new Date() } });
  }

  @Post('notifications/:id/read') @HttpCode(204)
  async read(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.prisma.notification.updateMany({ where: { id, tenantId: ctx.tenantId, userId: ctx.userId, readAt: null }, data: { readAt: new Date() } });
  }
}

@Global()
@Module({ controllers: [NotificationsController], providers: [EventsGateway, NotificationsService, PushService], exports: [NotificationsService, PushService, EventsGateway] })
export class NotificationsModule {}
