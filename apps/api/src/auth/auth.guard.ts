import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { CLIENT_PLATFORMS } from '@wholesaleos/contracts';
import { IS_PUBLIC, PERMISSIONS_KEY, RequestContext } from '../common/context';
import { PrismaService } from '../prisma/prisma.service';
import { AccessTokenPayload } from './tokens';

export const platformOf = (header: unknown) =>
  (CLIENT_PLATFORMS as readonly string[]).includes(String(header)) ? String(header) : 'other';

/**
 * Global guard: authenticates the JWT, re-checks session + membership in the DB
 * (so logout/deactivation take effect immediately), builds the tenant context,
 * and enforces @RequirePermissions server-side.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector, private readonly jwt: JwtService, private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException({ code: 'UNAUTHENTICATED', message: 'Missing access token' });

    let payload: AccessTokenPayload;
    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(header.slice(7));
    } catch {
      throw new UnauthorizedException({ code: 'TOKEN_EXPIRED', message: 'Access token invalid or expired' });
    }

    const [session, membership] = await Promise.all([
      this.prisma.userSession.findUnique({ where: { id: payload.sid }, select: { revokedAt: true, expiresAt: true, userId: true, tenantId: true } }),
      this.prisma.tenantUser.findUnique({
        where: { tenantId_userId: { tenantId: payload.tid, userId: payload.sub } },
        select: {
          isActive: true,
          user: { select: { isActive: true } },
          tenant: { select: { isActive: true } },
          role: { select: { name: true, permissions: { select: { permission: { select: { code: true } } } } } },
        },
      }),
    ]);
    if (!session || session.revokedAt || session.expiresAt < new Date() || session.userId !== payload.sub || session.tenantId !== payload.tid) {
      throw new UnauthorizedException({ code: 'SESSION_EXPIRED', message: 'Session expired, please log in again' });
    }
    if (!membership || !membership.isActive || !membership.user.isActive || !membership.tenant.isActive) {
      throw new UnauthorizedException({ code: 'ACCESS_REVOKED', message: 'Access to this business has been revoked' });
    }

    const ctx: RequestContext = {
      userId: payload.sub,
      tenantId: payload.tid,
      sessionId: payload.sid,
      role: membership.role.name,
      permissions: new Set(membership.role.permissions.map((p) => p.permission.code)),
      platform: platformOf(req.headers['x-client-platform']),
      requestId: req.requestId,
      ipAddress: req.ip,
    };
    req.ctx = ctx;

    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, targets) ?? [];
    const missing = required.filter((p) => !ctx.permissions.has(p));
    if (missing.length) throw new ForbiddenException({ code: 'PERMISSION_DENIED', message: 'You do not have permission for this action', missing });
    return true;
  }
}
