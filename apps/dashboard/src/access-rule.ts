/**
 * A core screen opens to `requiresPermission` (`venue.view` when unset) or to `orPermission`.
 * Unlike a module's `readPermission`, `orPermission` does not open the screen read-only: the
 * screen decides what each permission may do there.
 */
export type AccessRule = { requiresPermission?: string; orPermission?: string };

export const mayOpenRule = (permissions: readonly string[], rule: AccessRule): boolean =>
  permissions.includes(rule.requiresPermission ?? "venue.view") ||
  (rule.orPermission !== undefined && permissions.includes(rule.orPermission));
