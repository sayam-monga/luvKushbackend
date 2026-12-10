import { Injectable, Logger } from '@nestjs/common';
import type { OrderEventName, RealtimeOrderEvent } from '@wholesaleos/contracts';
import { PrismaService } from '../prisma/prisma.service';
import { EventsGateway, rooms, WAREHOUSE_ROLES } from './events.gateway';
import { PushMessage, PushService } from './push.service';

// Android channel ids the apps create (loud, high importance); must match the worker app
export const CHANNEL_NEW_ORDER = 'new-orders';
export const CHANNEL_GENERAL = 'general';

export interface OrderNotice {
  tenantId: string;
  event: OrderEventName;
  order: { id: string; number: string; customerName: string; status: RealtimeOrderEvent['status']; isUrgent: boolean; itemCount: number; createdBy: string };
  actorUserId: string;
  /** Extra detail for the message body, e.g. who finished packing */
  actorName?: string;
}

/**
 * Turns business events into: a live socket event, an inbox row and a push
 * notification for the right people. Always call AFTER the transaction committed;
 * failures here are swallowed so they can never undo or fail a business action.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger('Notifications');
  constructor(private readonly prisma: PrismaService, private readonly gateway: EventsGateway, private readonly push: PushService) {}

  private async usersWhere(tenantId: string, roleFilter: { in?: string[] }) {
    return this.prisma.tenantUser.findMany({
      where: { tenantId, isActive: true, user: { isActive: true }, role: { name: roleFilter } },
      select: { userId: true },
    });
  }

  async orderEvent(n: OrderNotice) {
    try {
      const payload: RealtimeOrderEvent = {
        event: n.event, orderId: n.order.id, number: n.order.number, customerName: n.order.customerName,
        status: n.order.status, isUrgent: n.order.isUrgent, itemCount: n.order.itemCount,
      };
      this.gateway.emit(rooms.tenant(n.tenantId), n.event, payload);

      // Who gets an inbox entry + push, and what it says
      let recipients: string[] = [];
      let title = ''; let body = ''; let channelId = CHANNEL_GENERAL;
      const label = `${n.order.number} · ${n.order.customerName}`;
      if (n.event === 'order.created') {
        recipients = (await this.usersWhere(n.tenantId, { in: WAREHOUSE_ROLES })).map((u) => u.userId);
        title = n.order.isUrgent ? 'URGENT new order' : 'New order';
        body = `${label} · ${n.order.itemCount} item${n.order.itemCount === 1 ? '' : 's'}`;
        channelId = CHANNEL_NEW_ORDER;
      } else if (n.event === 'order.cancelled') {
        recipients = (await this.usersWhere(n.tenantId, { in: WAREHOUSE_ROLES })).map((u) => u.userId);
        title = 'Order cancelled'; body = `${label} was cancelled. Stop packing it.`; channelId = CHANNEL_NEW_ORDER;
      } else if (n.event === 'order.ready') {
        const owners = await this.usersWhere(n.tenantId, { in: ['BUSINESS_OWNER', 'ADMIN'] });
        recipients = [...new Set([n.order.createdBy, ...owners.map((u) => u.userId)])];
        title = 'Order ready'; body = `${label} is packed${n.actorName ? ` by ${n.actorName}` : ''} and ready to dispatch`;
      }
      recipients = recipients.filter((id) => id !== n.actorUserId);
      if (!recipients.length || !title) return;

      await this.prisma.notification.createMany({
        data: recipients.map((userId) => ({ tenantId: n.tenantId, userId, type: n.event, title, body, data: { orderId: n.order.id, number: n.order.number } })),
      });
      for (const userId of recipients) this.gateway.emit(rooms.user(userId), 'notification.created', { type: n.event, title, body, orderId: n.order.id });

      const devices = await this.prisma.deviceRegistration.findMany({ where: { tenantId: n.tenantId, userId: { in: recipients } }, select: { pushToken: true } });
      const messages: PushMessage[] = devices.map((d) => ({
        to: d.pushToken, title, body, channelId, data: { type: n.event, orderId: n.order.id, number: n.order.number, urgent: n.order.isUrgent, customerName: n.order.customerName, itemCount: n.order.itemCount },
      }));
      await this.push.send(messages);
    } catch (e) {
      this.logger.error(`Notification failed for ${n.event}: ${e instanceof Error ? e.stack : e}`);
    }
  }
}
