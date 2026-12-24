import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  DashboardPermissionContinuation,
  TableCodesAddress,
  TableCodesProvider,
  TableCodesView,
  TableCodesZone,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { UrlStateController } from "@waitron/ui";
import { en, es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TableCodesPage } from "./table-codes-page.js";
import "./table-codes-page.js";

const PAGE = "/ways-to-order/way/tables";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  await page.viewport(1280, 800);
});

const zone = (name: string, more: Partial<TableCodesZone> = {}): TableCodesZone => ({
  id: name.toLowerCase().replaceAll(" ", "-"),
  name,
  departmentName: "Restaurant",
  mode: "off",
  paidBeforeSending: false,
  tableCount: 8,
  hours: [],
  settingsHref: `/venue-operations/${name}`,
  floorPlanHref: `/floor-plan/set/main/zone/${name}?back=${encodeURIComponent(PAGE)}`,
  ...more,
});
const off = zone("Terrace");
const on = zone("Dining room", { mode: "once_seated" });
const noTables = zone("Garden", { tableCount: 0 });
const addedToday = zone("Marquee", { mode: "once_seated", tableCount: 0 });
const paidFirst = zone("Bar", { paidBeforeSending: true });

type Publish = Parameters<TableCodesProvider["watch"]>[0];

function sessionWith(permissions: string[], signedIn: string[] | null = null) {
  let held = permissions;
  const signIn = vi.fn(async () => {
    if (!signedIn) return "stopped" as const;
    held = signedIn;
    return "signed-in" as const;
  });
  const continuation: DashboardPermissionContinuation = {
    snapshot: () => ({ accountGeneration: 1, authenticated: true, permissions: held }),
    subscribe: () => () => {},
    signIn,
    takeHandOver: () => undefined,
  };
  return { continuation, signIn };
}

async function openPage(
  view: TableCodesView | null,
  { path = PAGE, width = 1280, continuation = sessionWith(["system.manage"]).continuation } = {},
) {
  await page.viewport(width, 800);
  history.replaceState(null, "", path);
  let publish!: Publish;
  const watch = vi.fn((send: Publish) => {
    publish = send;
    return vi.fn();
  });
  const provider: TableCodesProvider = {
    watch,
    save: vi.fn(),
    readCodes: vi.fn(),
    print: vi.fn(),
    replace: vi.fn(),
  };
  const { el } = await mountWidget<TableCodesPage>("dashboard-table-codes-page", {
    provider,
    permissionContinuation: continuation,
  });
  const address = new UrlStateController(
    el,
    () => {
      el.zoneId = el.address?.read("orderingZone") ?? null;
    },
    {
      ...dashboardPath,
      leave: {
        isDirty: () => false,
        request: async (proceed) => {
          await proceed();
          return "proceeded";
        },
      },
    },
  );
  el.address = address;
  el.zoneId = address.read("orderingZone");
  await el.updateComplete;
  const root = el.shadowRoot!;
  const table = root.querySelector("wt-data-table")!;
  const send = async (...args: Parameters<Publish>) => {
    publish(...args);
    await el.updateComplete;
    await table?.updateComplete;
  };
  if (view) await send(view);
  const rows = () => [...table.shadowRoot!.querySelectorAll("tbody tr")];
  return {
    el,
    root,
    table,
    watch,
    send,
    rows,
    row: (name: string) => rows().find((row) => row.textContent!.includes(name))!,
    text: (selector: string) =>
      root.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim(),
  };
}
const words = (element: Element) => element.textContent!.replace(/\s+/g, " ").trim();
const tone = (row: Element) => row.querySelector("dashboard-status-dot")!.getAttribute("tone");
const link = (row: Element) => row.querySelector("a")!.getAttribute("href");
const view = (zones: TableCodesZone[], address: TableCodesAddress = "ready"): TableCodesView => ({
  address,
  zones,
});

it.each([
  ["Off", off, "Off", "muted", `${PAGE}/zone/terrace`],
  ["on", on, "Once a waiter seats them", "success", `${PAGE}/zone/dining-room`],
  ["paid before sending", paidFirst, "Paid before sending", "hollow", `${PAGE}/zone/bar`],
  ["without tables", noTables, "No tables", "hollow", noTables.floorPlanHref],
  [
    "on with no planned tables",
    addedToday,
    "Once a waiter seats them",
    "success",
    `${PAGE}/zone/marquee`,
  ],
])(
  "a zone that is %s says so and opens its window or floor plan",
  async (_, shown, state, dot, href) => {
    const { row } = await openPage(view([shown]));
    const cells = row(shown.name).querySelectorAll("td");
    expect(words(cells[0]!)).toContain(shown.name);
    expect(words(cells[1]!)).toBe(state);
    expect(tone(row(shown.name))).toBe(dot);
    expect(link(row(shown.name))).toBe(href);
  },
);

it("a phone's row ends in On, Off or what is missing, with the choice beneath", async () => {
  const { rows } = await openPage(view([on, off, paidFirst, noTables]), { width: 390 });
  const parts = (part: string) =>
    rows().map((row) => {
      const found = row.querySelector(`[part=phone-row-${part}]`);
      return found && words(found);
    });
  await expect.poll(() => parts("end")).toEqual(["On", "Off", "Paid before sending", "No tables"]);
  expect(parts("detail")).toEqual(["Once a waiter seats them", null, null, null]);
});

it.each(["disconnected", "not_ready"] as const)(
  "a zone that is on needs Cloud and keeps its choice in small grey while the address is %s",
  async (address) => {
    const { row, table } = await openPage(view([on, off], address));
    const choice = row("Dining room").querySelector('[part~="choice"]')!;
    expect(words(row("Dining room").querySelectorAll("td")[1]!)).toMatch(/^Needs Cloud/);
    expect(words(choice)).toBe("Once a waiter seats them");
    expect(tone(row("Dining room"))).toBe("hollow");
    const style = getComputedStyle(choice);
    const status = getComputedStyle(choice.parentElement!);
    expect(parseFloat(style.fontSize)).toBeLessThan(parseFloat(status.fontSize));
    expect(style.color).not.toBe(status.color);
    expect(words(row("Terrace").querySelectorAll("td")[1]!)).toBe("Off");
    await page.viewport(390, 800);
    await expect
      .poll(() => table.shadowRoot!.querySelector("[part=phone-row-end]")?.textContent)
      .toContain("Needs Cloud");
  },
);

it.each<[string, TableCodesView, string | null, string | null]>([
  ["nothing is on", view([off]), null, null],
  ["nothing is on or connected", view([off], "disconnected"), "Connect to Cloud", null],
  ["a zone is on", view([off, on]), "Print codes…", "Replace all codes…"],
  ["the address is unknown", view([on], "unknown"), "Print codes…", "Replace all codes…"],
  ["a zone is on without Cloud", view([on], "disconnected"), "Connect to Cloud", null],
  ["the address is not ready", view([on], "not_ready"), "Cloud services", null],
  ["the zone that is on is paid first", view([{ ...on, paidBeforeSending: true }]), null, null],
])("offers only the paper buttons that work when %s", async (_, shown, title, foot) => {
  const { root, text } = await openPage(shown);
  expect(text(".heading wt-button") ?? null).toBe(title);
  expect(text(".foot wt-button") ?? null).toBe(foot);
  expect(root.querySelector(".heading wt-button")?.getAttribute("variant") ?? null).toBe(
    title && (title === "Print codes…" ? "primary" : "secondary"),
  );
  const toPrint = root.querySelector(".heading")!.textContent!.includes("To print the codes");
  expect(toPrint).toBe(title === "Connect to Cloud" || title === "Cloud services");
});

it("waits for the zones, names a failed read, and Try again reads them", async () => {
  const { table, root, watch, send, rows } = await openPage(null);
  expect(table.loading).toBe(true);
  expect(root.querySelectorAll("wt-button")).toHaveLength(0);
  await send(null, { code: "server.internal" });
  const failure = () => table.shadowRoot!.querySelector("[data-first-read-failed]");
  expect(failure()!.textContent).toContain("Table QR codes could not be loaded.");
  expect(root.querySelector("wt-button")).toBeNull();
  expect(watch).toHaveBeenCalledOnce();
  await userEvent.click(failure()!.querySelector("wt-button")!);
  expect(watch).toHaveBeenCalledTimes(2);
  await send(view([off]));
  expect(failure()).toBeNull();
  expect(rows()).toHaveLength(1);
});

it("keeps the zones under a failed refresh", async () => {
  const { table, send, rows, text } = await openPage(view([on]));
  await send(null, { code: "server.internal" });
  expect(rows()).toHaveLength(1);
  expect(table.readError?.message).toContain("Table QR codes could not be loaded.");
  expect(text(".heading wt-button")).toBe("Print codes…");
});

it("offers Departments and zones when there are no zones", async () => {
  const { root } = await openPage(view([]));
  const button = root.querySelector("wt-data-table wt-button")!;
  expect(words(button)).toBe("Departments and zones");
  expect(button.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe("/venue-operations");
});

it("a row opens its zone, and one without tables its floor plan", async () => {
  const { el, row } = await openPage(view([off, noTables]));
  await userEvent.click(row("Terrace"));
  await expect.poll(() => location.pathname).toBe(`${PAGE}/zone/terrace`);
  expect(el.zoneId).toBe("terrace");
  await userEvent.click(row("Garden"));
  await expect.poll(() => location.pathname + location.search).toBe(noTables.floorPlanHref);
});

it("drops a deleted zone from the address, keeping the page and any zone that is still there", async () => {
  const { el, send } = await openPage(null, { path: `${PAGE}/zone/terrace` });
  expect(location.pathname).toBe(`${PAGE}/zone/terrace`);
  await send(view([off, on]));
  await new Promise(requestAnimationFrame);
  expect(location.pathname).toBe(`${PAGE}/zone/terrace`);
  await send(view([on]));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(el.zoneId).toBeNull();
});

it.each([
  ["opens it for a person who may", sessionWith(["system.manage"]), 0, "/cloud"],
  ["opens it after signing in", sessionWith([], ["system.manage"]), 1, "/cloud"],
  ["stays here when the sign-in is stopped", sessionWith([]), 1, PAGE],
])("Connect to Cloud %s", async (_, { continuation, signIn }, asked, path) => {
  const { root } = await openPage(view([off], "disconnected"), { continuation });
  const button = root.querySelector(".heading wt-button")!;
  expect(button.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe("/cloud");
  await userEvent.click(button);
  await expect.poll(() => location.pathname).toBe(path);
  expect(signIn).toHaveBeenCalledTimes(asked);
  if (asked)
    expect(signIn).toHaveBeenCalledWith(expect.objectContaining({ permission: "system.manage" }));
});

it("shares no word's key with venue-service, whose words would replace it at sign-in", () => {
  const venue = DASHBOARD_MODULES.find(({ module }) => module === "venue-service")!.strings;
  const own = Object.keys({ ...en, ...es }).filter((key) => key.startsWith("table_codes."));
  expect(own).toContain("table_codes.title");
  expect(own.filter((key) => key in venue.en || key in venue.es)).toEqual([]);
});
