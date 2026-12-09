import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, SYSTEM_ROLES } from '@wholesaleos/contracts';
import { JournalService } from '../accounting/journal.service';
import { PrismaService, Tx } from '../prisma/prisma.service';

/** Units a hardware/home-decor distributor needs on day one; tenants can add more. */
const DEFAULT_UNITS: [string, string][] = [
  ['PCS', 'Piece'], ['BOX', 'Box'], ['PKT', 'Packet'], ['SET', 'Set'], ['DZN', 'Dozen'],
  ['KG', 'Kilogram'], ['MTR', 'Metre'], ['ROLL', 'Roll'], ['LTR', 'Litre'],
];

@Injectable()
export class TenantBootstrapService implements OnApplicationBootstrap {
  private readonly logger = new Logger('TenantBootstrap');
  constructor(private readonly prisma: PrismaService, private readonly journal: JournalService) {}

  /**
   * Brings existing tenants up to date when a release adds permissions or system
   * accounts: grants new default permissions to system roles (additive only).
   * Skipped under test (NODE_ENV=test) because suites create fresh tenants.
   */
  async onApplicationBootstrap() {
    if (process.env.NODE_ENV === 'test') return;
    await this.prisma.$transaction(async (tx) => {
      const perms = await this.ensurePermissions(tx);
      const byCode = new Map(perms.map((p) => [p.code, p.id]));
      const roles = await tx.role.findMany({ where: { isSystem: true } });
      for (const role of roles) {
        const defaults = DEFAULT_ROLE_PERMISSIONS[role.name as keyof typeof DEFAULT_ROLE_PERMISSIONS] ?? [];
        await tx.rolePermission.createMany({ data: defaults.map((c) => ({ roleId: role.id, permissionId: byCode.get(c)! })), skipDuplicates: true });
      }
      const tenants = await tx.tenant.findMany({ select: { id: true } });
      for (const t of tenants) await this.journal.ensureAccounts(tx, t.id);
      this.logger.log(`Synced permissions for ${roles.length} system roles and accounts for ${tenants.length} tenants`);
    }, { timeout: 30000 });
  }

  /** Global permission catalogue is idempotent; safe to call on every tenant creation. */
  async ensurePermissions(tx: Tx) {
    await tx.permission.createMany({ data: PERMISSIONS.map((code) => ({ code })), skipDuplicates: true });
    return tx.permission.findMany();
  }

  /** Seeds system roles, the default warehouse and units. Returns role ids by name. */
  async bootstrap(tx: Tx, tenantId: string) {
    const perms = await this.ensurePermissions(tx);
    const byCode = new Map(perms.map((p) => [p.code, p.id]));
    const roleIds: Record<string, string> = {};
    for (const name of SYSTEM_ROLES) {
      const role = await tx.role.create({ data: { tenantId, name, isSystem: true } });
      roleIds[name] = role.id;
      await tx.rolePermission.createMany({
        data: DEFAULT_ROLE_PERMISSIONS[name].map((code) => ({ roleId: role.id, permissionId: byCode.get(code)! })),
      });
    }
    await this.journal.ensureAccounts(tx, tenantId);
    await tx.warehouse.create({ data: { tenantId, code: 'MAIN', name: 'Main Warehouse', isDefault: true } });
    await tx.unit.createMany({ data: DEFAULT_UNITS.map(([code, name]) => ({ tenantId, code, name })) });
    await tx.tenantSetting.createMany({
      data: [
        // Invoice posting point is a CA decision (SDD §12); default to manual until configured
        { tenantId, key: 'invoice.postingPoint', value: 'MANUAL' },
        // GST is off by default (owner decision 2026-12-09); bills are plain item × rate totals
        { tenantId, key: 'gst.enabled', value: false },
      ],
    });
    return roleIds;
  }
}
