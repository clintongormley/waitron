import type { DashboardPermissionContinuation } from "@waitron/dashboard-kit";
import type { CertificateCardView } from "../src/dashboard/client.js";

export const savedCard: CertificateCardView = {
  filing: true,
  revision: "revision-1",
  timeZone: "Europe/Madrid",
  installed: null,
};
export function held<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
export function permission(permissions = ["system.manage"]) {
  let value = { accountGeneration: 1, authenticated: true, permissions };
  const listeners = new Set<(next: typeof value) => void>();
  const hook: DashboardPermissionContinuation = {
    snapshot: () => value,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    signIn: async () => "stopped",
    takeHandOver: () => undefined,
  };
  return {
    hook,
    change(next = permissions) {
      value = { ...value, accountGeneration: value.accountGeneration + 1, permissions: next };
      for (const fn of listeners) fn(value);
    },
  };
}

export const openedFile = {
  outcome: "read",
  holder: { kind: "company", legalName: "Bar Ltd", taxId: "B12345674" },
  validUntil: "2027-06-30T10:00:00Z",
  fingerprint: "ab12",
  installed: false,
  nameDiffers: true,
} as const;

export async function taxWindow(): Promise<import("@waitron/dashboard-kit").TaxWindow> {
  return {
    saved: { legalName: "Bar", taxId: openedFile.holder.taxId },
    mode: "preparation",
    labels: { name: "Legal name", live: "Locked", note: "Register", continue: "Continue" },
    save: async () => {},
  };
}
