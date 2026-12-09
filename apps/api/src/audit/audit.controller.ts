import { Controller, Get, Query } from '@nestjs/common';
import { paginationQuery } from '@wholesaleos/contracts';
import { z } from 'zod';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { ZodPipe } from '../common/zod.pipe';
import { AuditService } from './audit.service';

const auditQuery = paginationQuery.extend({ entityType: z.string().optional(), entityId: z.string().optional() });

@Controller('audit-logs')
export class AuditController {
  constructor(private readonly audit: AuditService) {}
  @Get() @RequirePermissions('audit.read')
  async list(@Ctx() ctx: RequestContext, @Query(new ZodPipe(auditQuery)) q: z.infer<typeof auditQuery>) {
    const [items, total] = await this.audit.list(ctx.tenantId, q);
    return { items, page: q.page, pageSize: q.pageSize, total };
  }
}
