import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Permission } from '@wholesaleos/contracts';

/** Authenticated tenant context attached to every request by AuthGuard. */
export interface RequestContext {
  userId: string;
  tenantId: string;
  sessionId: string;
  role: string;
  permissions: Set<string>;
  platform: string;
  requestId: string;
  ipAddress?: string;
}

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);

export const PERMISSIONS_KEY = 'permissions';
/** All listed permissions are required. */
export const RequirePermissions = (...perms: Permission[]) => SetMetadata(PERMISSIONS_KEY, perms);

export const Ctx = createParamDecorator((_: unknown, host: ExecutionContext): RequestContext => {
  const req = host.switchToHttp().getRequest();
  return req.ctx;
});
