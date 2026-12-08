import type { ReactiveController, ReactiveControllerHost } from "lit";
import type { DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import { codeOf } from "../i18n/codes.js";

/** The permission an `authorization.not_permitted` refusal names, if it names one. */
export function refusedPermission(error: unknown): string | undefined {
  const named = (error as { params?: { permission?: unknown } } | null)?.params?.permission;
  return codeOf(error) === "authorization.not_permitted" && typeof named === "string"
    ? named
    : undefined;
}

/** An in-place sign-in that counts only while its host stays on the page. */
export class PermissionSignIn implements ReactiveController {
  #lifetime = new AbortController();

  constructor(host: ReactiveControllerHost) {
    host.addController(this);
  }

  hostConnected(): void {
    this.#lifetime = new AbortController();
  }

  hostDisconnected(): void {
    this.#lifetime.abort();
  }

  /** Whether the person signed in for `permission` while the host stayed on the page. */
  async signIn(
    continuation: DashboardPermissionContinuation,
    permission: string,
  ): Promise<boolean> {
    const signal = this.#lifetime.signal;
    const result = await continuation.signIn({ permission, signal });
    return result === "signed-in" && !signal.aborted;
  }
}
