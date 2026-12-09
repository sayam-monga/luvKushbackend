import { Controller, Get, Global, Module, Query } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { Ctx, RequestContext, RequirePermissions } from '../common/context';
import { toBusinessDate } from '../common/dates';
import { dec } from '../common/decimal';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { JournalService } from './journal.service';

const tbQuery = z.object({ asOf: z.coerce.date().optional() });

@Controller('accounting')
export class AccountingController {
  constructor(private readonly prisma: PrismaService, private readonly journal: JournalService) {}

  @Get('accounts') @RequirePermissions('accounting.read')
  async accounts(@Ctx() ctx: RequestContext) {
    await this.journal.ensureAccounts(this.prisma, ctx.tenantId);
    return this.prisma.account.findMany({ where: { tenantId: ctx.tenantId }, orderBy: { code: 'asc' } });
  }

  @Get('trial-balance') @RequirePermissions('accounting.read')
  async trialBalance(@Ctx() ctx: RequestContext, @Query(new ZodPipe(tbQuery)) q: z.infer<typeof tbQuery>) {
    const asOf = q.asOf ? toBusinessDate(q.asOf) : undefined;
    const rows = await this.prisma.$queryRaw<{ code: string; name: string; type: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[]>`
      SELECT a.code, a.name, a.type::text AS type, COALESCE(SUM(l.debit),0) AS debit, COALESCE(SUM(l.credit),0) AS credit
      FROM accounts a LEFT JOIN journal_lines l ON l.account_id = a.id ${asOf ? Prisma.sql`AND l.entry_date <= ${asOf}` : Prisma.empty}
      WHERE a.tenant_id = ${ctx.tenantId}::uuid
      GROUP BY a.code, a.name, a.type ORDER BY a.code`;
    let totalDebit = dec(0), totalCredit = dec(0);
    const accounts = rows.map((r) => {
      const net = dec(r.debit).sub(dec(r.credit));
      const debit = net.greaterThan(0) ? net : dec(0), credit = net.isNegative() ? net.neg() : dec(0);
      totalDebit = totalDebit.add(debit); totalCredit = totalCredit.add(credit);
      return { code: r.code, name: r.name, type: r.type, debit: debit.toFixed(4), credit: credit.toFixed(4) };
    });
    return { asOf: asOf ?? null, accounts, totalDebit: totalDebit.toFixed(4), totalCredit: totalCredit.toFixed(4), balanced: totalDebit.equals(totalCredit) };
  }
}

@Global()
@Module({ controllers: [AccountingController], providers: [JournalService], exports: [JournalService] })
export class AccountingModule {}
