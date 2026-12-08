/** A core screen opens to `requiresPermission` (`venue.view` when unset) or to `orPermission`. */
export type AccessRule = { requiresPermission?: string; orPermission?: string };

export const mayOpenRule = (permissions: readonly string[], rule: AccessRule): boolean =>
  permissions.includes(rule.requiresPermission ?? "venue.view") ||
  (rule.orPermission !== undefined && permissions.includes(rule.orPermission));
