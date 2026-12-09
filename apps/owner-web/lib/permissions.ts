import type { Permission } from '@wholesaleos/contracts';

/** UI-only gate: hides actions the user cannot perform. The API is the real enforcer. */
export function hasPermission(perms: readonly string[] | undefined, p: Permission | Permission[]): boolean {
  if (!perms) return false;
  const need = Array.isArray(p) ? p : [p];
  return need.every((x) => perms.includes(x));
}
