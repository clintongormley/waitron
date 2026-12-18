import type { DashboardPermissionContinuation } from "@waitron/dashboard-kit";

export function dashboardPermissions(permissions: string[]): DashboardPermissionContinuation {
  return {
    snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions }),
    subscribe: () => () => {},
    signIn: async () => "stopped",
    takeHandOver: () => undefined,
  };
}
