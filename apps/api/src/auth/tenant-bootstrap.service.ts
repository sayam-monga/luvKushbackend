import { Injectable } from '@nestjs/common';
import { DEFAULT_ROLE_PERMISSIONS, PERMISSIONS, SYSTEM_ROLES } from '@wholesaleos/contracts';
import { Tx } from '../prisma/prisma.service';

/** Units a hardware/home-decor distributor needs on day one; tenants can add more. */
const DEFAULT_UNITS: [string, string][] = [
  ['PCS', 'Piece'], ['BOX', 'Box'], ['PKT', 'Packet'], ['SET', 'Set'], ['DZN', 'Dozen'],
  ['KG', 'Kilogram'], ['MTR', 'Metre'], ['ROLL', 'Roll'], ['LTR', 'Litre'],
];

@Injectable()
export class TenantBootstrapService {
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
    await tx.warehouse.create({ data: { tenantId, code: 'MAIN', name: 'Main Warehouse', isDefault: true } });
    await tx.unit.createMany({ data: DEFAULT_UNITS.map(([code, name]) => ({ tenantId, code, name })) });
    await tx.tenantSetting.createMany({
      data: [
        // Invoice posting point is a CA decision (SDD §12); default to manual until configured
        { tenantId, key: 'invoice.postingPoint', value: 'MANUAL' },
      ],
    });
    return roleIds;
  }
}
