export const OWNER_HEADER = "X-Waitron-Setup-Owner";
/** Any page request to the repair page's old recovery from backup. */
export const OLD_RECOVERY_ROUTE = /\/resolution\/backup\//;
export const oldRecoveryRequests = (requests: { path: string }[]) =>
  requests.filter((r) => OLD_RECOVERY_ROUTE.test(r.path)).map((r) => r.path);
