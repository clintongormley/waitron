import { vi } from "vitest";
import { userEvent } from "vitest/browser";
import type {
  DashboardHandOver,
  DashboardPermissionContinuation,
  TableCodesLimits,
  TableCodesPayment,
  TableCodesProvider,
  TableCodesSettings,
  TableCodesZone,
} from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget, type Theme } from "../widgets/test-helpers.js";
import type { TableCodesPage } from "./table-codes-page.js";
import "./table-codes-page.js";

export const words = (element: Element) => element.textContent!.replace(/\s+/g, " ").trim();

export const zone = (name: string, more: Partial<TableCodesZone> = {}): TableCodesZone => ({
  id: name.toLowerCase(),
  name,
  mode: "once_seated",
  paidBeforeSending: false,
  tableCount: 3,
  hours: [],
  devices: [],
  deviceId: null,
  settingsHref: "/venue-operations",
  floorPlanHref: "/floor-plans",
  ...more,
});

export const settings = (
  payment: Partial<TableCodesPayment> = {},
  limits: Partial<TableCodesLimits> = {},
): TableCodesSettings => ({
  limits: { dishes: 40, cents: 40000, revision: 0, ...limits },
  payment: { phonePayment: false, card: true, email: true, revision: 0, ...payment },
});

export const holding = (
  payment?: Partial<TableCodesPayment>,
): Pick<TableCodesProvider, "watchSettings"> => ({
  watchSettings(publish) {
    publish(settings(payment));
    return () => {};
  },
});

/** The page with Bar and Terrace on, Garden off and Kiosk paid first, over a box holding `codes`. */
export async function openPaper({
  codes = { bar: ["1", "2", "3"], terrace: ["20", "21"] } as Record<string, string[]>,
  lastSavedZoneId = null as string | null,
  permissionContinuation = undefined as DashboardPermissionContinuation | undefined,
  zoneId = null as string | null,
  theme = undefined as Theme | undefined,
  ...calls
}: Partial<TableCodesProvider> & {
  codes?: Record<string, string[]>;
  lastSavedZoneId?: string | null;
  permissionContinuation?: DashboardPermissionContinuation;
  zoneId?: string | null;
  theme?: Theme;
} = {}) {
  const provider: TableCodesProvider = {
    watch(publish) {
      const zones = [
        zone("Bar"),
        zone("Terrace"),
        zone("Garden", {
          mode: "off",
          devices: [
            { id: "counter", name: "Counter till", profile: "Restaurant till" },
            { id: "waiter", name: "Waiter tablet", profile: "Waiter" },
          ],
        }),
        zone("Kiosk", { paidBeforeSending: true }),
      ];
      publish({ address: "ready", zones });
      return () => {};
    },
    save: async () => {},
    readCodes: async (ids) => ids.map((zoneId) => ({ zoneId, tables: codes[zoneId] ?? [] })),
    print: async () => "printed",
    replace: async () => {},
    watchSettings: () => () => {},
    readSettings: async () => settings(),
    saveLimits: async (limits) => limits,
    savePayment: async (payment) => ({ card: true, email: true, ...payment }),
    ...calls,
  };
  const { el, host } = await mountWidget<TableCodesPage>(
    "dashboard-table-codes-page",
    {
      provider,
      lastSavedZoneId,
      permissionContinuation,
      zoneId,
    },
    theme,
  );
  await el.updateComplete;
  const root = el.shadowRoot!;
  const pageButton = (label: string) =>
    [...root.querySelectorAll("wt-button")].find((button) => words(button) === label)!;
  const shadow = (tag: string) => root.querySelector(tag)?.shadowRoot;
  const paper = (tag: string) => {
    const modal = () => shadow(tag)?.querySelector("wt-dialog");
    const buttons = () => [...(modal()?.querySelectorAll("wt-form-actions wt-button") ?? [])];
    return {
      modal,
      buttons: () => buttons().map(words),
      button: (label: string) =>
        buttons().find((button) => words(button) === label) as
          HTMLElementTagNameMap["wt-button"] | undefined,
      press: (label: string) =>
        userEvent.click(buttons().find((button) => words(button) === label)!),
      refusal: () => modal()?.shadowRoot!.querySelector("[data-error]")?.textContent?.trim(),
    };
  };
  return { el, host, root, pageButton, paper };
}

/** A person who lost a right. Their sign-in is stopped until `let` is called; after that it succeeds,
 *  and with `replaced` it takes the page off the screen, as the shell does for the new account. */
export function lostRight(replaced: boolean) {
  let handOver: DashboardHandOver | undefined;
  let stopped = true;
  const signIn = vi.fn(async (input: Parameters<DashboardPermissionContinuation["signIn"]>[0]) => {
    if (stopped) return "stopped" as const;
    handOver = input.handOver;
    if (replaced) cleanupWidgets();
    return "signed-in" as const;
  });
  const continuation: DashboardPermissionContinuation = {
    snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions: [] }),
    subscribe: () => () => {},
    signIn,
    takeHandOver: (key) => {
      if (handOver?.key !== key) return undefined;
      const { value } = handOver;
      handOver = undefined;
      return value;
    },
  };
  return { continuation, signIn, let: () => (stopped = false) };
}

export const NOT_PERMITTED = {
  code: "authorization.not_permitted",
  params: { permission: "venue.configure" },
};
