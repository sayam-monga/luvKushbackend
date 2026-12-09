import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { RequestContext } from '../common/context';
import { dec } from '../common/decimal';
import { Tx } from '../prisma/prisma.service';
import { SYSTEM_ACCOUNTS, SystemAccountKey } from './accounts';
import { nextDocumentNumber } from './sequence';

type Dec = Prisma.Decimal;
export interface JournalLineInput { account: SystemAccountKey; debit?: Dec; credit?: Dec; customerId?: string }

/** The only way money moves. Enforces double entry; the DB re-checks balance at commit. */
@Injectable()
export class JournalService {
  async ensureAccounts(tx: Tx, tenantId: string) {
    await tx.account.createMany({
      data: SYSTEM_ACCOUNTS.map((a) => ({ tenantId, code: a.code, name: a.name, type: a.type, systemKey: a.key })),
      skipDuplicates: true,
    });
  }

  private async accountIds(tx: Tx, tenantId: string) {
    let accounts = await tx.account.findMany({ where: { tenantId, systemKey: { not: null } } });
    if (accounts.length < SYSTEM_ACCOUNTS.length) {
      await this.ensureAccounts(tx, tenantId);
      accounts = await tx.account.findMany({ where: { tenantId, systemKey: { not: null } } });
    }
    return new Map(accounts.map((a) => [a.systemKey as SystemAccountKey, a.id]));
  }

  async post(tx: Tx, ctx: Pick<RequestContext, 'tenantId' | 'userId'>, e: {
    date: Date; narration: string; sourceType: string; sourceId?: string; lines: JournalLineInput[]; reversalOfId?: string;
  }) {
    // Drop zero lines (e.g. no IGST on an intra-state bill); a line is one-sided by DB constraint
    const lines = e.lines
      .map((l) => ({ ...l, debit: l.debit ?? dec(0), credit: l.credit ?? dec(0) }))
      .filter((l) => !l.debit.isZero() || !l.credit.isZero());
    const debit = lines.reduce((s, l) => s.add(l.debit), dec(0));
    const credit = lines.reduce((s, l) => s.add(l.credit), dec(0));
    if (!debit.equals(credit)) throw new Error(`Unbalanced journal: debit ${debit} credit ${credit}`);
    if (lines.length === 0) return null;
    for (const l of lines) {
      if (l.debit.isNegative() || l.credit.isNegative() || (!l.debit.isZero() && !l.credit.isZero())) throw new Error('Journal line must be one-sided and non-negative');
    }
    const ids = await this.accountIds(tx, ctx.tenantId);
    const number = await nextDocumentNumber(tx, ctx.tenantId, 'JV', e.date);
    return tx.journalEntry.create({
      data: {
        tenantId: ctx.tenantId, number, entryDate: e.date, narration: e.narration, sourceType: e.sourceType, sourceId: e.sourceId,
        reversalOfId: e.reversalOfId, userId: ctx.userId,
        lines: { create: lines.map((l) => ({ tenantId: ctx.tenantId, accountId: ids.get(l.account)!, customerId: l.customerId, debit: l.debit, credit: l.credit, entryDate: e.date })) },
      },
    });
  }

  /** Posts the mirror image of every entry for a source document. */
  async reverseSource(tx: Tx, ctx: Pick<RequestContext, 'tenantId' | 'userId'>, sourceType: string, sourceId: string, date: Date, narration: string, newSourceType: string) {
    const entries = await tx.journalEntry.findMany({
      where: { tenantId: ctx.tenantId, sourceType, sourceId, reversedBy: null },
      include: { lines: { include: { account: true } } },
    });
    for (const entry of entries) {
      await this.post(tx, ctx, {
        date, narration, sourceType: newSourceType, sourceId, reversalOfId: entry.id,
        lines: entry.lines.map((l) => ({ account: l.account.systemKey as SystemAccountKey, debit: l.credit, credit: l.debit, customerId: l.customerId ?? undefined })),
      });
    }
  }

  /** Receivable balance (debit minus credit) per customer, optionally before a date. */
  async customerBalance(tx: Tx, tenantId: string, customerId: string, before?: Date): Promise<Dec> {
    const ids = await this.accountIds(tx, tenantId);
    const agg = await tx.journalLine.aggregate({
      where: { tenantId, customerId, accountId: ids.get('AR'), ...(before ? { entryDate: { lt: before } } : {}) },
      _sum: { debit: true, credit: true },
    });
    return dec(agg._sum.debit ?? 0).sub(dec(agg._sum.credit ?? 0));
  }

  async arAccountId(tx: Tx, tenantId: string) { return (await this.accountIds(tx, tenantId)).get('AR')!; }
}
