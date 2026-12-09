import { Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestContext } from '../common/context';
import { PrismaService, Tx } from '../prisma/prisma.service';

const toJson = (v: unknown) =>
  v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue);

/** Writes audit records inside the caller's transaction so audit and change commit together. */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  record(
    tx: Tx,
    ctx: Pick<RequestContext, 'tenantId' | 'userId' | 'platform' | 'requestId' | 'ipAddress'>,
    entry: { action: string; entityType: string; entityId?: string; before?: unknown; after?: unknown },
  ) {
    return tx.auditLog.create({
      data: {
        tenantId: ctx.tenantId,
        userId: ctx.userId,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId,
        before: toJson(entry.before),
        after: toJson(entry.after),
        platform: ctx.platform,
        requestId: ctx.requestId,
        ipAddress: ctx.ipAddress,
      },
    });
  }

  list(tenantId: string, q: { entityType?: string; entityId?: string; page: number; pageSize: number }) {
    const where = { tenantId, entityType: q.entityType, entityId: q.entityId };
    return this.prisma.$transaction([
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
      this.prisma.auditLog.count({ where }),
    ]);
  }
}

@Global()
@Module({ providers: [AuditService], exports: [AuditService] })
export class AuditModule {}
