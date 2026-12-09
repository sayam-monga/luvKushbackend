import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { loginRequest, LoginRequest, refreshRequest, RefreshRequest, registerTenantRequest, RegisterTenantRequest } from '@wholesaleos/contracts';
import type { Request } from 'express';
import { Ctx, Public, RequestContext } from '../common/context';
import { ZodPipe } from '../common/zod.pipe';
import { platformOf } from './auth.guard';
import { AuthService } from './auth.service';

const clientOf = (req: Request) => ({
  platform: platformOf(req.headers['x-client-platform']),
  ipAddress: req.ip,
  requestId: (req as Request & { requestId: string }).requestId,
});

// 10/minute per IP on credential endpoints slows password guessing without hurting real users.
// Overridable only so the e2e suite (hundreds of logins from one IP) can run.
const AUTH_THROTTLE = { default: { limit: Number(process.env.AUTH_RATE_LIMIT_PER_MIN ?? 10), ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @Throttle(AUTH_THROTTLE) @Post('register-tenant')
  register(@Body(new ZodPipe(registerTenantRequest)) body: RegisterTenantRequest, @Req() req: Request) {
    return this.auth.registerTenant(body, clientOf(req));
  }

  @Public() @Throttle(AUTH_THROTTLE) @Post('login') @HttpCode(200)
  login(@Body(new ZodPipe(loginRequest)) body: LoginRequest, @Req() req: Request) {
    return this.auth.login(body, clientOf(req));
  }

  @Public() @Throttle(AUTH_THROTTLE) @Post('refresh') @HttpCode(200)
  refresh(@Body(new ZodPipe(refreshRequest)) body: RefreshRequest, @Req() req: Request) {
    return this.auth.refresh(body.refreshToken, clientOf(req));
  }

  @Post('logout') @HttpCode(204)
  logout(@Ctx() ctx: RequestContext) { return this.auth.logout(ctx.sessionId); }

  @Get('me')
  me(@Ctx() ctx: RequestContext) { return this.auth.me(ctx.userId, ctx.tenantId); }

  @Get('sessions')
  sessions(@Ctx() ctx: RequestContext) { return this.auth.listSessions(ctx.userId, ctx.tenantId); }

  @Delete('sessions/:id') @HttpCode(204)
  revoke(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string) { return this.auth.revokeSession(ctx.userId, id); }
}
