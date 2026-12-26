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

/** A zone's tables as the box answers them: table 2 of Bar has the id `bar-2`. */
export const tablesOf = (zoneId: string, labels: readonly string[] = []) => ({
  zoneId,
  tables: labels.map((label) => ({ id: `${zoneId}-${label}`, label })),
});

export const readPrinters: TableCodesProvider["readPrinters"] = async () => [
  { id: "p-bar", name: "Bar", paperWidth: "80mm" },
  { id: "p-counter", name: "Counter", paperWidth: "58mm" },
];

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
    readCodes: async (ids) => ids.map((id) => tablesOf(id, codes[id])),
    print: async () => "printed",
    readPrinters: async () => [],
    printOn: async (_, tables) => tables.length,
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
      /** The words on the button that opens the list of printers. */
      menu: () => {
        const words = modal()?.querySelector("wt-row-actions [slot=trigger]")?.textContent;
        return words?.trim();
      },
      refusal: () => modal()?.shadowRoot!.querySelector("[data-error]")?.textContent?.trim(),
    };
  };
  return { el, host, root, pageButton, paper };
}

/** The zones the page shows, which `send` changes as a live update does. */
export function live(...zones: TableCodesZone[]) {
  let publish!: Parameters<TableCodesProvider["watch"]>[0];
  const send = (...next: TableCodesZone[]) => publish({ address: "ready", zones: (zones = next) });
  const watch: TableCodesProvider["watch"] = (to) => {
    publish = to;
    send(...zones);
    return () => {};
  };
  return { watch, send };
}

/** The window that prints or replaces codes; its heading says which. */
export function paperWindow(opened: Awaited<ReturnType<typeof openPaper>>) {
  const dialog = opened.paper("dashboard-table-codes-paper-dialog");
  const zones = () => dialog.modal()!.querySelector("wt-combobox")!;
  const pills = () => [...dialog.modal()!.querySelectorAll<HTMLElement>(".toggle-pill")];
  return {
    ...opened,
    ...dialog,
    heading: () => dialog.modal()?.heading,
    zones,
    chosen: () => zones().options.find(({ value }) => value === zones().value)?.label,
    choose: async (label: string) => {
      await userEvent.click(zones().shadowRoot!.querySelector("[role=combobox]")!);
      const options = [...zones().shadowRoot!.querySelectorAll("[role=option]")];
      await userEvent.click(options.find((option) => words(option) === label)!);
    },
    /** `*` marks a table picked by hand or All, `+` one that is on because All is. */
    pills: () =>
      pills().map((pill) => {
        if (pill.getAttribute("aria-pressed") !== "true") return words(pill);
        return words(pill) + (pill.classList.contains("derived") ? "+" : "*");
      }),
    pick: (label: string) => userEvent.click(pills().find((pill) => words(pill) === label)!),
  };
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
