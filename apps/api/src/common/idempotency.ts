import { BadRequestException, ConflictException, Global, Injectable, Module } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { createHash } from 'crypto';
import { PrismaService, Tx } from '../prisma/prisma.service';

/**
 * Runs `fn` exactly once per (tenant, scope, key). The key row is inserted first
 * inside the same transaction: a concurrent duplicate blocks on the unique index
 * until the first commits, then fails and replays the stored result.
 */
@Injectable()
export class IdempotencyService {
  constructor(private readonly prisma: PrismaService) {}

  async run<T>(
    tenantId: string,
    scope: string,
    key: string | undefined,
    request: unknown,
    fn: (tx: Tx) => Promise<T>,
  ): Promise<T> {
    // 20s: posting a long invoice locks many stock rows; Prisma's 5s default is too tight
    const opts = { timeout: 20000 };
    if (!key) return this.prisma.$transaction(fn, opts);
    // 200 chars is ample for a UUID/ULID key and bounds index size
    if (key.length > 200) throw new BadRequestException('Idempotency-Key too long');
    const requestHash = createHash('sha256').update(JSON.stringify(request ?? null)).digest('hex');
    try {
      return await this.prisma.$transaction(async (tx) => {
        const row = await tx.idempotencyKey.create({ data: { tenantId, scope, key, requestHash } });
        const result = await fn(tx);
        await tx.idempotencyKey.update({
          where: { id: row.id },
          data: { response: JSON.parse(JSON.stringify(result ?? null)) as Prisma.InputJsonValue },
        });
        return result;
      }, opts);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const existing = await this.prisma.idempotencyKey.findUnique({ where: { tenantId_scope_key: { tenantId, scope, key } } });
        if (!existing) throw e;
        if (existing.requestHash !== requestHash) {
          throw new ConflictException({ code: 'IDEMPOTENCY_KEY_REUSED', message: 'Idempotency-Key was used with a different request' });
        }
        return existing.response as T;
      }
      throw e;
    }
  }
}

@Global()
@Module({ providers: [IdempotencyService], exports: [IdempotencyService] })
export class IdempotencyModule {}
