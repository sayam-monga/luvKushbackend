import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { OnGatewayConnection, WebSocketGateway, WebSocketServer } from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { AccessTokenPayload } from '../auth/tokens';
import { PrismaService } from '../prisma/prisma.service';

/** Roles that work the warehouse queue and get new-order alerts. */
export const WAREHOUSE_ROLES = ['WAREHOUSE_WORKER', 'WAREHOUSE_MANAGER'];

export const rooms = {
  tenant: (tenantId: string) => `tenant:${tenantId}`,
  warehouse: (tenantId: string) => `tenant:${tenantId}:warehouse`,
  user: (userId: string) => `user:${userId}`,
};

/**
 * Live updates (LLD §12). Clients connect with `auth: { token: <access token> }`.
 * Events are hints to refetch; the REST API stays the source of truth, and
 * everything is emitted only after the database transaction has committed.
 */
// Same allowed origins as the REST API; mobile apps send no Origin header and are unaffected
@WebSocketGateway({ cors: { origin: (process.env.CORS_ORIGINS ?? 'http://localhost:3000').split(','), credentials: true } })
export class EventsGateway implements OnGatewayConnection {
  private readonly logger = new Logger('Realtime');
  @WebSocketServer() server!: Server;

  constructor(private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async handleConnection(client: Socket) {
    try {
      const token = client.handshake.auth?.token as string | undefined;
      if (!token) throw new Error('missing token');
      const p = await this.jwt.verifyAsync<AccessTokenPayload>(token);
      const [session, m] = await Promise.all([
        this.prisma.userSession.findUnique({ where: { id: p.sid }, select: { revokedAt: true, expiresAt: true } }),
        this.prisma.tenantUser.findUnique({ where: { tenantId_userId: { tenantId: p.tid, userId: p.sub } }, select: { isActive: true, role: { select: { name: true } } } }),
      ]);
      if (!session || session.revokedAt || session.expiresAt < new Date() || !m?.isActive) throw new Error('session invalid');
      await client.join([rooms.tenant(p.tid), rooms.user(p.sub)]);
      if (WAREHOUSE_ROLES.includes(m.role.name)) await client.join(rooms.warehouse(p.tid));
    } catch (e) {
      this.logger.debug(`Rejected socket: ${e instanceof Error ? e.message : e}`);
      client.emit('error', { code: 'UNAUTHENTICATED' });
      client.disconnect(true);
    }
  }

  emit(room: string, event: string, payload: unknown) {
    this.server?.to(room).emit(event, payload);
  }
}
