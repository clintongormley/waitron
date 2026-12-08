import type { DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { codeOf } from "./i18n/codes.js";

/** The permission an `authorization.not_permitted` refusal names, if it names one. */
export function refusedPermission(error: unknown): string | undefined {
  const named = (error as { params?: { permission?: unknown } } | null)?.params?.permission;
  return codeOf(error) === "authorization.not_permitted" && typeof named === "string"
    ? named
    : undefined;
}

/**
 * Signs in for `permission` in place. The shell owns the sign-in: submitting it takes the asking
 * screen off the page, so nothing the screen holds may stop it. Answers whether the person signed
 * in and `host` is still on the page.
 */
export async function signInFor(
  continuation: DashboardPermissionContinuation,
  permission: string,
  host: Element,
): Promise<boolean> {
  const outcome = await continuation.signIn({ permission, signal: new AbortController().signal });
  return outcome === "signed-in" && host.isConnected;
}
