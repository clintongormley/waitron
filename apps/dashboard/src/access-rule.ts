/**
 * A core screen opens to `requiresPermission` (`venue.view` when unset) or to `orPermission`.
 * Unlike a module's `readPermission`, `orPermission` does not open the screen read-only: the
 * screen decides what each permission may do there. `everyone` opens it to any session but one that
 * holds `invoice.inspect` alone, whatever its permissions.
 */
export type AccessRule = { requiresPermission?: string; orPermission?: string; everyone?: true };

export const mayOpenRule = (permissions: readonly string[], rule: AccessRule): boolean =>
  (rule.everyone && !(permissions.length === 1 && permissions[0] === "invoice.inspect")) ||
  permissions.includes(rule.requiresPermission ?? "venue.view") ||
  (rule.orPermission !== undefined && permissions.includes(rule.orPermission));
