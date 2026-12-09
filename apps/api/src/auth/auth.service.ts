import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthTokens, LoginRequest, LoginResponse, RegisterTenantRequest } from '@wholesaleos/contracts';
import * as argon2 from 'argon2';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { TenantBootstrapService } from './tenant-bootstrap.service';
import { ACCESS_TOKEN_TTL_SECONDS, AccessTokenPayload, newRefreshToken, REFRESH_TOKEN_TTL_MS, sessionIdFromRefresh, sha256 } from './tokens';

interface ClientInfo { platform: string; ipAddress?: string; deviceName?: string; requestId: string }

@Injectable()
export class AuthService {
  // Verified against when the email is unknown so response time does not reveal which emails exist
  private dummyHash = argon2.hash('timing-equaliser-not-a-real-password');

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly bootstrap: TenantBootstrapService,
    private readonly audit: AuditService,
  ) {}

  async registerTenant(input: RegisterTenantRequest, client: ClientInfo): Promise<AuthTokens> {
    if (await this.prisma.user.findUnique({ where: { email: input.email } })) {
      throw new ConflictException({ code: 'EMAIL_IN_USE', message: 'An account with this email already exists' });
    }
    const passwordHash = await argon2.hash(input.password);
    const { tenantId, userId } = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: { name: input.businessName, slug: input.slug, gstin: input.gstin, stateCode: input.stateCode },
      });
      const roles = await this.bootstrap.bootstrap(tx, tenant.id);
      const user = await tx.user.create({
        data: { email: input.email, name: input.ownerName, phone: input.phone, passwordHash },
      });
      await tx.tenantUser.create({ data: { tenantId: tenant.id, userId: user.id, roleId: roles.BUSINESS_OWNER } });
      await this.audit.record(tx, { tenantId: tenant.id, userId: user.id, ...client }, {
        action: 'tenant.created', entityType: 'tenant', entityId: tenant.id, after: { name: tenant.name, slug: tenant.slug },
      });
      return { tenantId: tenant.id, userId: user.id };
    }, { timeout: 15000 });
    return this.issueSession(userId, tenantId, client);
  }

  async login(input: LoginRequest, client: ClientInfo): Promise<LoginResponse> {
    const user = await this.prisma.user.findUnique({
      where: { email: input.email },
      include: { memberships: { where: { isActive: true, tenant: { isActive: true } }, include: { tenant: true, role: true } } },
    });
    const ok = user
      ? await argon2.verify(user.passwordHash, input.password)
      : (await argon2.verify(await this.dummyHash, input.password), false);
    if (!user || !ok || !user.isActive) throw new UnauthorizedException({ code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' });
    if (user.memberships.length === 0) throw new ForbiddenException({ code: 'NO_ACTIVE_BUSINESS', message: 'No active business for this account' });

    let membership = input.tenantId ? user.memberships.find((m) => m.tenantId === input.tenantId) : undefined;
    if (input.tenantId && !membership) throw new ForbiddenException({ code: 'TENANT_ACCESS_DENIED', message: 'No access to this business' });
    if (!membership && user.memberships.length === 1) membership = user.memberships[0];
    if (!membership) {
      return {
        status: 'tenant_selection_required',
        tenants: user.memberships.map((m) => ({ tenantId: m.tenantId, name: m.tenant.name, slug: m.tenant.slug, role: m.role.name })),
      };
    }
    const tokens = await this.issueSession(user.id, membership.tenantId, { ...client, deviceName: input.deviceName });
    await this.prisma.$transaction((tx) =>
      this.audit.record(tx, { tenantId: membership!.tenantId, userId: user.id, ...client }, { action: 'auth.login', entityType: 'user', entityId: user.id }),
    );
    return { status: 'authenticated', ...tokens };
  }

  async refresh(refreshToken: string, client: ClientInfo): Promise<AuthTokens> {
    const sessionId = sessionIdFromRefresh(refreshToken);
    const session = /^[0-9a-f-]{36}$/.test(sessionId) ? await this.prisma.userSession.findUnique({ where: { id: sessionId } }) : null;
    if (!session || session.revokedAt || session.expiresAt < new Date()) {
      throw new UnauthorizedException({ code: 'SESSION_EXPIRED', message: 'Session expired, please log in again' });
    }
    if (session.refreshTokenHash !== sha256(refreshToken)) {
      // A rotated-out token was replayed: assume theft and kill the session (RFC 6819 §5.2.2.3)
      await this.prisma.userSession.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
      throw new UnauthorizedException({ code: 'REFRESH_TOKEN_REUSED', message: 'Session revoked, please log in again' });
    }
    await this.assertMembership(session.userId, session.tenantId);
    const next = newRefreshToken(session.id);
    // Conditional update makes rotation atomic: two concurrent refreshes cannot both win
    const updated = await this.prisma.userSession.updateMany({
      where: { id: session.id, refreshTokenHash: session.refreshTokenHash, revokedAt: null },
      data: { refreshTokenHash: sha256(next), lastUsedAt: new Date(), ipAddress: client.ipAddress },
    });
    if (updated.count !== 1) throw new UnauthorizedException({ code: 'SESSION_EXPIRED', message: 'Session expired, please log in again' });
    return this.buildTokens(session.userId, session.tenantId, session.id, next);
  }

  async logout(sessionId: string) {
    await this.prisma.userSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  listSessions(userId: string, tenantId: string) {
    return this.prisma.userSession.findMany({
      where: { userId, tenantId, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, platform: true, deviceName: true, ipAddress: true, lastUsedAt: true, createdAt: true },
      orderBy: { lastUsedAt: 'desc' },
    });
  }

  async revokeSession(userId: string, sessionId: string) {
    await this.prisma.userSession.updateMany({ where: { id: sessionId, userId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async me(userId: string, tenantId: string) {
    const m = await this.assertMembership(userId, tenantId);
    return {
      user: { id: m.user.id, name: m.user.name, email: m.user.email },
      tenant: { id: m.tenant.id, name: m.tenant.name, slug: m.tenant.slug },
      role: m.role.name,
      permissions: m.role.permissions.map((p) => p.permission.code).sort(),
      features: { gst: await this.gstEnabled(tenantId) },
    };
  }

  async gstEnabled(tenantId: string) {
    const s = await this.prisma.tenantSetting.findUnique({ where: { tenantId_key: { tenantId, key: 'gst.enabled' } } });
    return s?.value === true;
  }

  private async assertMembership(userId: string, tenantId: string) {
    const m = await this.prisma.tenantUser.findUnique({
      where: { tenantId_userId: { tenantId, userId } },
      include: { user: true, tenant: true, role: { include: { permissions: { include: { permission: true } } } } },
    });
    if (!m || !m.isActive || !m.user.isActive || !m.tenant.isActive) {
      throw new UnauthorizedException({ code: 'ACCESS_REVOKED', message: 'Access to this business has been revoked' });
    }
    return m;
  }

  private async issueSession(userId: string, tenantId: string, client: ClientInfo): Promise<AuthTokens> {
    const session = await this.prisma.userSession.create({
      data: {
        userId, tenantId, refreshTokenHash: 'pending', platform: client.platform, deviceName: client.deviceName,
        ipAddress: client.ipAddress, expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
      },
    });
    const refreshToken = newRefreshToken(session.id);
    await this.prisma.userSession.update({ where: { id: session.id }, data: { refreshTokenHash: sha256(refreshToken) } });
    return this.buildTokens(userId, tenantId, session.id, refreshToken);
  }

  private async buildTokens(userId: string, tenantId: string, sessionId: string, refreshToken: string): Promise<AuthTokens> {
    const me = await this.me(userId, tenantId);
    const payload: AccessTokenPayload = { sub: userId, tid: tenantId, sid: sessionId };
    const accessToken = await this.jwt.signAsync(payload, { expiresIn: ACCESS_TOKEN_TTL_SECONDS });
    return { accessToken, refreshToken, accessTokenExpiresIn: ACCESS_TOKEN_TTL_SECONDS, ...me };
  }
}
