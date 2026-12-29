import { roleHasPermission } from "@waitron/identity/src/permissions.js";
import { fill, t } from "./i18n/t.js";
import { isDashboardPath } from "@waitron/shared";
import type {
  DashboardHandOver,
  DashboardPermissionContinuation,
  PermissionSignInTitle,
} from "@waitron/dashboard-kit";
import type { SessionEpoch } from "./session-signals.js";

export const ORDER_SETTLEMENT = "orders.settlement";
const RETURN_KEY = "waitron-permission-return";
const surfacePath = (path: unknown): path is string =>
  typeof path === "string" && isDashboardPath(path) && !/[?#]/.test(path);

export function preparePermissionReturn(path: string): void {
  try {
    sessionStorage.removeItem(RETURN_KEY);
    if (surfacePath(path)) sessionStorage.setItem(RETURN_KEY, JSON.stringify({ path }));
  } catch {
    // Returning to a surface is optional; authentication still uses its existing redirect.
  }
}

export function consumePermissionReturn(googleCallback: boolean): string | undefined {
  try {
    const saved = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    if (!googleCallback || saved === null) return undefined;
    const descriptor: unknown = JSON.parse(saved);
    return typeof descriptor === "object" &&
      descriptor !== null &&
      "path" in descriptor &&
      surfacePath(descriptor.path)
      ? descriptor.path
      : undefined;
  } catch {
    return undefined;
  }
}

type Snapshot = ReturnType<DashboardPermissionContinuation["snapshot"]>;
type Outcome = "signed-in" | "stopped";
interface Pending {
  permission: string;
  signal: AbortSignal;
  abort: () => void;
  resolve: (outcome: Outcome) => void;
  started: boolean;
  handOver?: DashboardHandOver;
  title: PermissionSignInTitle;
}

export class PermissionContinuation implements DashboardPermissionContinuation {
  #listeners = new Set<(snapshot: Snapshot) => void>();
  #pending?: Pending;
  #settlements = new Set<Promise<unknown>>();
  #needsReconciliation = false;
  #reconciling = false;
  #completed?: Pending;
  #handOver?: { permission: string; value: DashboardHandOver };
  #path?: string;

  constructor(
    private readonly host: {
      epoch: () => SessionEpoch;
      identity: () => Omit<Snapshot, "accountGeneration">;
      prepare: (draft?: object) => Promise<boolean>;
      open: () => void;
      close: () => void;
      suspend: () => void;
      reconcile: (generation: number) => Promise<void>;
      changed: () => void;
    },
  ) {}

  get open(): boolean {
    return this.#pending?.started === true;
  }
  get title() {
    if (!this.#pending) return undefined;
    const { permission, title } = this.#pending;
    const manager = roleHasPermission("manager", permission);
    const key = manager ? "permission_sign_in.manager" : "permission_sign_in.admin";
    return fill(key, { action: t(title) });
  }
  get unresolved(): boolean {
    return this.#needsReconciliation || this.#reconciling;
  }

  snapshot(): Snapshot {
    const identity = this.host.identity();
    return {
      accountGeneration: this.host.epoch().current(),
      authenticated: identity.authenticated,
      permissions: [...identity.permissions],
    };
  }
  subscribe(listener: (snapshot: Snapshot) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
  notify(): void {
    for (const listener of this.#listeners) listener(this.snapshot());
    this.host.changed();
  }
  #advance(): void {
    this.host.epoch().advance();
    this.notify();
  }

  signIn({
    permission,
    signal,
    handOver,
    title,
  }: {
    permission: string;
    signal: AbortSignal;
    handOver?: DashboardHandOver;
    title: PermissionSignInTitle;
  }): Promise<Outcome> {
    if (signal.aborted || this.#pending !== undefined || this.unresolved)
      return Promise.resolve("stopped");
    this.#handOver = undefined;
    return new Promise<Outcome>((resolve) => {
      const pending: Pending = {
        permission,
        signal,
        abort: () => this.stop(),
        resolve,
        started: false,
        handOver,
        title,
      };
      this.#pending = pending;
      signal.addEventListener("abort", pending.abort, { once: true });
      void this.host.prepare(handOver?.draft).then(
        (allowed) => {
          if (this.#pending !== pending) return;
          if (!allowed || signal.aborted) {
            this.stop();
            return;
          }
          pending.started = true;
          this.#advance();
          this.host.open();
        },
        () => this.stop(),
      );
    });
  }

  trackAuthentication(settlement: Promise<unknown>): void {
    if (!this.open) return;
    this.#needsReconciliation = true;
    this.#settlements.add(settlement);
    this.host.suspend();
    this.notify();
    const settled = () => {
      this.#settlements.delete(settlement);
      if (!this.open) void this.readAgain();
    };
    void settlement.then(settled, settled);
  }

  complete(): void {
    const pending = this.#pending;
    if (pending === undefined) return;
    this.#pending = undefined;
    pending.signal.removeEventListener("abort", pending.abort);
    this.#completed = pending;
    this.#handOver = pending.handOver && {
      permission: pending.permission,
      value: pending.handOver,
    };
    this.#needsReconciliation = true;
    this.#advance();
    this.host.close();
    void this.readAgain();
  }

  stop(): void {
    const pending = this.#pending;
    if (pending === undefined) return;
    this.#pending = undefined;
    pending.signal.removeEventListener("abort", pending.abort);
    if (pending.started) {
      this.#advance();
      this.host.close();
    }
    pending.resolve("stopped");
    if (this.#needsReconciliation) void this.readAgain();
  }

  async readAgain(): Promise<void> {
    if (
      !this.#needsReconciliation ||
      this.#settlements.size !== 0 ||
      this.#reconciling ||
      this.open
    )
      return;
    this.#reconciling = true;
    const generation = this.host.epoch().current();
    try {
      await this.host.reconcile(generation);
      this.#needsReconciliation = false;
    } catch {
      // Only a fresh session read can restore access after a submitted authentication.
    } finally {
      this.#reconciling = false;
      const completed = this.#completed;
      this.#completed = undefined;
      const authenticated = this.snapshot().authenticated;
      if (completed !== undefined && !this.#holds(completed.permission)) this.#handOver = undefined;
      completed?.resolve(authenticated ? "signed-in" : "stopped");
      this.notify();
    }
  }

  #holds(permission: string): boolean {
    const { authenticated, permissions } = this.snapshot();
    return authenticated && permissions.includes(permission);
  }

  takeHandOver(key: string): unknown {
    const handOver = this.#handOver;
    if (handOver?.value.key !== key || !this.#holds(handOver.permission)) return undefined;
    this.#handOver = undefined;
    return handOver.value.value;
  }

  /** A move to another path leaves the page that offered the hand-over, so no later screen may
   * take it. */
  follow(address: URL): void {
    if (address.pathname !== this.#path) {
      this.#handOver = undefined;
      if (this.#pending !== undefined) this.#pending.handOver = undefined;
    }
    this.#path = address.pathname;
  }

  reset(): void {
    this.#handOver = undefined;
    this.#needsReconciliation = false;
    this.stop();
    this.#completed?.resolve("stopped");
    this.#completed = undefined;
    this.notify();
  }

  disconnect(): void {
    this.reset();
    this.#listeners.clear();
  }
}
