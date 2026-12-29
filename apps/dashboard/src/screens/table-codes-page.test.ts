import { afterEach, expect, it, vi, type Mock } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  DashboardPermissionContinuation,
  TableCodesAddress,
  TableCodesProvider,
  TableCodesView,
  TableCodesZone,
} from "@waitron/dashboard-kit";
import { DASHBOARD_MODULES } from "@waitron/dashboard-modules";
import { EMPTY_REQUIRED, UrlStateController } from "@waitron/ui";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { en, es } from "../i18n/strings.js";
import { fill, setLocale, t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TableCodesPage } from "./table-codes-page.js";
import {
  holding,
  lostRight,
  NOT_PERMITTED,
  openPaper,
  settings,
  words,
  zone,
} from "./table-codes-page.test-helpers.js";

const PAGE = "/ways-to-order/way/tables";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  await page.viewport(1280, 800);
});

const off = zone("Terrace", {
  mode: "off",
  devices: [{ id: "counter", name: "Counter till", profile: "Counter" }],
});
const on = zone("Dining room", { id: "dining-room" });
const noTables = zone("Garden", {
  mode: "off",
  tableCount: 0,
  floorPlanHref: `/floor-plan/set/main/zone/garden?back=${encodeURIComponent(PAGE)}`,
});
const addedToday = zone("Marquee", { tableCount: 0 });
const paidFirst = zone("Bar", { mode: "off", paidBeforeSending: true });

type Publish = Parameters<TableCodesProvider["watch"]>[0];

function sessionWith(permissions: string[], signedIn: string[] | null = null) {
  let held = permissions;
  const signIn = vi.fn<DashboardPermissionContinuation["signIn"]>(async () => {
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
  {
    path = PAGE,
    width = 1280,
    continuation = sessionWith(["system.manage"]).continuation,
    save = vi.fn<TableCodesProvider["save"]>(async () => {}),
    ...calls
  }: Partial<Omit<TableCodesProvider, "save">> & {
    save?: Mock<TableCodesProvider["save"]>;
    path?: string;
    width?: number;
    continuation?: DashboardPermissionContinuation;
  } = {},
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
    save,
    readCodes: vi.fn(),
    print: vi.fn(),
    readPrinters: vi.fn(),
    printOn: vi.fn(),
    replace: vi.fn(),
    ...holding(),
    readSettings: vi.fn(),
    saveLimits: vi.fn(),
    savePayment: vi.fn(),
    ...calls,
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
    save,
    send,
    rows,
    note: () => root.querySelector("wt-banner")?.message,
    row: (name: string) => rows().find((row) => row.textContent!.includes(name))!,
    text: (selector: string) =>
      root.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim(),
  };
}
const tone = (row: Element) => row.querySelector("dashboard-status-dot")!.getAttribute("tone");
const link = (row: Element) => row.querySelector("a")!.getAttribute("href");
const view = (zones: TableCodesZone[], address: TableCodesAddress = "ready"): TableCodesView => ({
  address,
  zones,
});

it.each([
  ["Off", off, "Off", "muted", `${PAGE}/zone/terrace`],
  ["on", on, "On", "success", `${PAGE}/zone/dining-room`],
  ["paid before sending", paidFirst, "Needs phone payment", "hollow", `${PAGE}/zone/bar`],
  ["without tables", noTables, "No tables", "hollow", noTables.floorPlanHref],
  ["on with no planned tables", addedToday, "On", "success", `${PAGE}/zone/marquee`],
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

it("a phone's row ends in On, Off or what is missing, with the receiving till beneath", async () => {
  const devices = [{ id: "counter", name: "Counter till", profile: "Counter tills" }];
  const chosen = zone("Hall", { devices, deviceId: "counter" });
  const zones = [on, chosen, off, paidFirst, noTables];
  const { rows } = await openPage(view(zones), { width: 390 });
  const parts = (part: string) =>
    rows().map((row) => {
      const found = row.querySelector(`[part=phone-row-${part}]`);
      return found && words(found);
    });
  await expect
    .poll(() => parts("end"))
    .toEqual(["On", "On", "Off", "Needs phone payment", "No tables"]);
  expect(parts("detail")).toEqual([
    "First orders: Any till, alert after 90 seconds",
    "First orders: Counter till",
    null,
    null,
    null,
  ]);
});

it("names where orders are accepted, and only when a zone is on", async () => {
  const till = { id: "counter", name: "Counter till", profile: "Counter tills" };
  const devices = [{ id: "bar", name: "Bar till", profile: "Counter tills" }, till];
  const seated = zone("Hall", { devices, deviceId: till.id });
  const kept = zone("Patio", { mode: "off", devices, deviceId: till.id });
  const paid = zone("Kiosk", { paidBeforeSending: true, devices, deviceId: till.id });
  const { table, send, row } = await openPage(view([kept, paid]));
  const headings = () =>
    [...table.shadowRoot!.querySelectorAll("thead th")].slice(0, -1).map(words);
  expect(headings()).toEqual(["Zone", "Guests can order"]);
  await send(view([seated, on, kept, paid]));
  expect(headings()).toEqual(["Zone", "Guests can order", "Orders to accept"]);
  const accepts = (name: string) => words(row(name).querySelectorAll("td")[2]!);
  expect(["Hall", "Dining room", "Patio", "Kiosk"].map(accepts)).toEqual([
    "Counter till",
    "Any till, alert after 90 seconds",
    "—",
    "—",
  ]);
});

it.each(["disconnected", "not_ready"] as const)(
  "a zone that is on needs Cloud and shows only its device while the address is %s",
  async (address) => {
    const { row, table } = await openPage(view([on, off], address));
    const cells = row("Dining room").querySelectorAll("td");
    expect(words(cells[1]!)).toBe("Needs Cloud");
    expect(words(cells[2]!)).toBe("Any till, alert after 90 seconds");
    expect(tone(row("Dining room"))).toBe("hollow");
    expect(words(row("Terrace").querySelectorAll("td")[1]!)).toBe("Off");
    await page.viewport(390, 800);
    await expect
      .poll(() => table.shadowRoot!.querySelector("[part=phone-row-end]")?.textContent)
      .toContain("Needs Cloud");
    expect(words(row("Dining room").querySelector("[part=phone-row-detail]")!)).toBe(
      "First orders: Any till, alert after 90 seconds",
    );
  },
);

it.each<[string, TableCodesView, string | null, string | null]>([
  ["nothing is on", view([off]), null, null],
  ["nothing is on or connected", view([off], "disconnected"), "Connect to Cloud", null],
  ["a zone is on", view([off, on]), "Print codes…", "Replace codes…"],
  ["the address is unknown", view([on], "unknown"), "Print codes…", "Replace codes…"],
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
  const toPrint = root.querySelector(".heading")!.textContent!.includes("To let guests order");
  expect(toPrint).toBe(title === "Connect to Cloud" || title === "Cloud services");
});

it("resumes the saved zone and printing when receipt email comes back", async () => {
  const listeners = new Set<Parameters<TableCodesProvider["watchSettings"]>[0]>();
  const { row, text, send, save } = await openPage(view([{ ...paidFirst, mode: "on" }]), {
    watchSettings(publish) {
      listeners.add(publish);
      return () => listeners.delete(publish);
    },
  });
  const state = () => words(row("Bar").querySelectorAll("td")[1]!);
  const print = () => text(".heading wt-button");
  const payment = (email: boolean) => {
    for (const publish of listeners) publish(settings({ phonePayment: true, email }));
  };
  payment(true);
  await expect.poll(state).toBe("On");
  expect(print()).toBe("Print codes…");
  for (const publish of listeners) publish(null, { code: "connection.failed" });
  await expect.element(page.getByText("Can't reach the box.")).toBeVisible();
  expect(state()).toBe("On");
  payment(false);
  await expect.poll(state).toBe("Needs phone payment");
  expect(print()).toBeUndefined();
  payment(true);
  await expect.poll(state).toBe("On");
  expect(print()).toBe("Print codes…");
  expect(save).not.toHaveBeenCalled();
  await send(view([{ ...paidFirst, mode: "on" }], "disconnected"));
  expect(print()).toBe("Connect to Cloud");
});

it("keeps off zones visible when the first payment read fails", async () => {
  const { row } = await openPage(view([paidFirst, off]), {
    watchSettings(publish) {
      publish(null, { code: "connection.failed" });
      return () => {};
    },
  });
  expect(words(row("Terrace"))).toContain("Off");
  expect(words(row("Bar"))).not.toContain("Needs phone payment");
});

it("shows the card only when a zone is on, also without Cloud", async () => {
  const { root, send } = await openPage(view([off, paidFirst]));
  const card = () => root.querySelector("dashboard-table-codes-limits-card");
  expect(card()).toBeNull();
  await send(view([on]));
  expect(card()).toBeTruthy();
  await send(view([on], "disconnected"));
  expect(card()).toBeTruthy();
});

it("keeps the card while a limit is unsaved when no zone is left on, until it is saved", async () => {
  const { root, send } = await openPage(view([on]), {
    ...holding(),
    saveLimits: async (limits) => limits,
  });
  const card = () => root.querySelector("dashboard-table-codes-limits-card");
  const dishes = page.getByRole("textbox", { name: "Dishes and drinks" });
  await dishes.fill("30");
  await send(view([off]));
  await expect.element(dishes).toHaveValue("30");
  await page.getByRole("button", { name: "Save" }).click();
  await expect.poll(card).toBeNull();
  await send(view([on]));
  expect(card()).toBeTruthy();
  await send(view([off]));
  expect(card()).toBeNull();
});

it("shows one panel when neither the zones nor the card can reach the box, and one press reads both", async () => {
  const offline = { code: "connection.failed" };
  let publish!: Parameters<TableCodesProvider["watchSettings"]>[0];
  const watchSettings = vi.fn<TableCodesProvider["watchSettings"]>((send) => {
    publish = send;
    return () => {};
  });
  const { root, watch, send } = await openPage(view([on]), { watchSettings });
  const panels = page.getByText("Can't reach the box.");
  const card = root.querySelector("dashboard-table-codes-limits-card")!;
  publish(null, offline);
  await expect.poll(() => panels.elements().length).toBe(1);
  await send(null, offline);
  await expect.poll(() => card.shadowRoot!.textContent!.trim()).toBe("");
  expect(panels.elements()).toHaveLength(1);
  const again = page.getByRole("button", { name: "Try again" });
  await again.click();
  expect(watch).toHaveBeenCalledTimes(2);
  expect(watchSettings).toHaveBeenCalledTimes(2);
  expect(card.shadowRoot!.textContent!.trim()).toBe("");
  await send(null, offline);
  // Long enough for a button that did not wait for the card to stop being busy.
  await new Promise((resolve) => setTimeout(resolve, 50));
  await expect.element(again).toHaveAttribute("aria-busy", "true");
  await send(view([on]));
  expect(panels.elements()).toHaveLength(1);
  publish(settings());
  await expect.element(page.getByRole("textbox", { name: "Amount" })).toBeVisible();
  expect(panels.elements()).toHaveLength(0);
  await expect.poll(() => root.querySelector("h1")!.matches(":focus")).toBe(true);
  publish(null, { code: "server.internal" });
  await send(null, offline);
  await expect.poll(() => card.shadowRoot!.textContent).toContain("could not be loaded");
  publish(null, offline);
  await expect.poll(() => card.shadowRoot!.textContent).not.toContain("could not be loaded");
  expect(panels.elements()).toHaveLength(1);
  await expect.element(page.getByRole("textbox", { name: "Amount" })).toBeVisible();
  await send(null, { code: "server.internal" });
  await expect.element(again).toBeVisible();
  expect(panels.elements()).toHaveLength(1);
  expect(card.shadowRoot!.textContent).not.toContain("Can't reach the box.");
});

it("shows the page's panel when only the card cannot reach the box, reads only the card again, and keeps what was typed", async () => {
  const offline = { code: "connection.failed" };
  let publish!: Parameters<TableCodesProvider["watchSettings"]>[0];
  const watchSettings = vi.fn<TableCodesProvider["watchSettings"]>((send) => {
    publish = send;
    return () => {};
  });
  const { root, table, watch, send } = await openPage(view([on, paidFirst]), { watchSettings });
  const card = () => root.querySelector("dashboard-table-codes-limits-card");
  const panel = page.getByText("Can't reach the box.");
  const again = page.getByRole("button", { name: "Try again" });
  const dishes = page.getByRole("textbox", { name: "Dishes and drinks" });
  publish(settings());
  await dishes.fill("30");
  publish(null, offline);
  await expect.element(panel).toBeVisible();
  expect(card()!.shadowRoot!.textContent).not.toContain("Can't reach the box.");
  expect(table.readError).toBeUndefined();
  await expect.element(dishes).toHaveValue("30");
  await send(view([on, paidFirst, off]));
  await expect.element(page.getByText("Terrace", { exact: true })).toBeVisible();
  await again.click();
  expect(watchSettings).toHaveBeenCalledTimes(2);
  expect(watch).toHaveBeenCalledOnce();
  await expect.element(again).toHaveAttribute("aria-busy", "true");
  publish(settings());
  await expect.poll(() => panel.query()).toBeNull();
  await expect.element(dishes).toHaveValue("30");
  await dishes.fill("40");
  publish(null, offline);
  await expect.element(panel).toBeVisible();
  await send(view([off]));
  await expect.poll(card).toBeNull();
  await expect.poll(() => panel.query()).toBeNull();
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

it("says there are no zones yet, and offers Departments", async () => {
  const { root, table } = await openPage(view([]));
  expect(words(table.shadowRoot!.querySelector(".empty")!)).toBe("No zones yet.");
  const button = root.querySelector("wt-data-table wt-button")!;
  expect(words(button)).toBe("Departments");
  expect(button.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe("/venue-operations");
});

it("a row opens its zone, and one without tables its floor plan", async () => {
  const { el, row } = await openPage(view([off, noTables]));
  await userEvent.click(row("Terrace"));
  await expect.poll(() => location.pathname).toBe(`${PAGE}/zone/terrace`);
  expect(el.zoneId).toBe("terrace");
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe(PAGE);
  await userEvent.click(row("Garden"));
  await expect.poll(() => location.pathname + location.search).toBe(noTables.floorPlanHref);
});

it("drops a deleted zone from the address and says so, keeping the page and any zone that is still there", async () => {
  const { el, send, note, row } = await openPage(null, { path: `${PAGE}/zone/terrace` });
  expect(note()).toBeUndefined();
  expect(location.pathname).toBe(`${PAGE}/zone/terrace`);
  await send(view([off, on]));
  await new Promise(requestAnimationFrame);
  expect(location.pathname).toBe(`${PAGE}/zone/terrace`);
  expect(note()).toBeUndefined();
  await send(view([on, paidFirst]));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(el.zoneId).toBeNull();
  await expect.poll(note).toBe("This zone is no longer available.");
  await userEvent.click(row("Bar"));
  await expect.poll(note).toBeUndefined();
});

it.each(["Print codes…", "Replace codes…"])(
  "forgets the deleted zone when Print or Replace opens, by %s",
  async (label) => {
    const { el, root, pageButton } = await openPaper({ zoneId: "patio" });
    const note = () => root.querySelector("wt-banner")?.message;
    el.zoneId = null;
    await expect.poll(note).toBe("This zone is no longer available.");
    await userEvent.click(pageButton(label));
    await expect.poll(note).toBeUndefined();
  },
);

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
    expect(signIn).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "permission_sign_in.open_page",
        permission: "system.manage",
      }),
    );
});

it.each([
  [
    "Connect SumUp",
    [],
    ["hardware.manage"],
    ["hardware.manage"],
    "/modules/view/card-providers/state/all",
  ],
  [
    "Set up email",
    ["system.manage"],
    ["person.manage", "system.manage"],
    ["person.manage"],
    "/email",
  ],
  ["Set up email", [], ["person.manage"], ["person.manage", "system.manage"], "/email"],
])("%s with %j signs in for each missing right", async (label, held, signedIn, asked, path) => {
  const { continuation, signIn } = sessionWith(held, signedIn);
  await openPage(view([on]), { continuation, ...holding({ card: false, email: false }) });
  await page.getByRole("link", { name: label }).click({ timeout: 2000 });
  await expect.poll(() => location.pathname).toBe(path);
  expect(signIn.mock.calls.map(([{ permission }]) => permission)).toEqual(asked);
});

it("shares no word's key with venue-service, whose words would replace it at sign-in", () => {
  const venue = DASHBOARD_MODULES.find(({ module }) => module === "venue-service")!.strings;
  const own = Object.keys({ ...en, ...es }).filter((key) => key.startsWith("table_codes."));
  expect(own).toContain("table_codes.title");
  expect(own.filter((key) => key in venue.en || key in venue.es)).toEqual([]);
});

type OpenedPage = Awaited<ReturnType<typeof openPage>>;

const MENU_ONLY = "Codes on these tables only open the menu.";
const ON = "on";
const ANY_TILL = "Any till, alert after 90 seconds";
const barTill = { id: "bar-till", name: "Bar till", profile: "Counter" };
const handheld = { id: "handheld", name: "Handheld 1", profile: "Waiter" };
const both = [barTill, handheld];

function zoneWindow({ root }: OpenedPage) {
  const editor = () => root.querySelector("dashboard-table-codes-zone-dialog")?.shadowRoot;
  const modal = () => editor()?.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[open]");
  const buttons = () => [...(modal()?.querySelectorAll("wt-button") ?? [])];
  return {
    modal,
    buttons,
    button: (label: string) => buttons().find((button) => words(button) === label)!,
    choice: () => modal()!.querySelector("wt-segmented-control")!,
    choose: async (value: string) => {
      const control = modal()!.querySelector("wt-segmented-control")!;
      await userEvent.click(control.shadowRoot!.querySelector(`button[value=${value}]`)!);
    },
    refusal: () => modal()?.shadowRoot!.querySelector("[data-error]")?.textContent?.trim(),
    devices: () => modal()?.querySelector("wt-combobox"),
    /** What the closed list shows; empty while nothing is chosen. */
    accepts: () => {
      const list = modal()!.querySelector("wt-combobox")!;
      const shown = words(list.shadowRoot!.querySelector(".trigger")!);
      return shown === list.label ? "" : shown;
    },
  };
}

async function openZone(
  shown: TableCodesZone,
  more: Parameters<typeof openPage>[1] = {},
  others = [zone("Patio", { mode: "off" })],
) {
  const opened = await openPage(view([shown, ...others]), {
    path: `${PAGE}/zone/${shown.id}`,
    ...more,
  });
  const dialog = zoneWindow(opened);
  await expect.poll(dialog.modal).toBeTruthy();
  return { ...opened, ...dialog };
}

const focusedRow = ({ table }: OpenedPage) =>
  table.shadowRoot!.activeElement?.closest("tr")?.dataset.rowKey;

it("saves one zone's choice once it has changed, and goes back to its row", async () => {
  const opened = await openZone(off);
  const { el, modal, choice, choose, button, save } = opened;
  expect(modal()!.heading).toBe("Terrace");
  expect(choice().label).toBe("Guests can order");
  expect(choice().options.map(({ label }) => label)).toEqual(["Off", "On"]);
  expect(choice().value).toBe("off");
  expect(button("Save").disabled).toBe(true);
  await choose(ON);
  expect(button("Save").disabled).toBe(false);
  await choose("off");
  expect(button("Save").disabled).toBe(true);
  await choose(ON);
  await userEvent.click(button("Save"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(save.mock.calls).toEqual([["terrace", ON, "counter"]]);
  expect(modal()).toBeFalsy();
  expect(el.lastSavedZoneId).toBe("terrace");
  await expect.poll(() => focusedRow(opened)).toBe("terrace");
});

it("says the codes only open the menu while Off is chosen", async () => {
  const already = await openZone(off);
  expect(already.modal()!.textContent).toContain(MENU_ONLY);
  await already.choose(ON);
  expect(already.modal()!.textContent).not.toContain(MENU_ONLY);
  cleanupWidgets();
  const now = await openZone(on);
  expect(now.modal()!.textContent).not.toContain(MENU_ONLY);
  await now.choose("off");
  expect(now.modal()!.textContent).toContain(MENU_ONLY);
});

it("keeps the choice under a refusal in red, which goes when the choice changes", async () => {
  const save = vi.fn<TableCodesProvider["save"]>(() =>
    Promise.reject({ code: "connection.failed" }),
  );
  const { el, choice, choose, button, refusal } = await openZone(off, { save });
  await choose(ON);
  await userEvent.click(button("Save"));
  await expect.poll(refusal).toBe("This browser could not connect to Waitron.");
  expect(choice().value).toBe(ON);
  expect(button("Save").disabled).toBe(false);
  expect(location.pathname).toBe(`${PAGE}/zone/terrace`);
  expect(el.lastSavedZoneId).toBeNull();
  await choose("off");
  await expect.poll(refusal).toBeUndefined();
});

it.each(["Cancel", "Save", "the browser's Back"])(
  "%s closes the zone's window, the keyboard returns to its row and one Back leaves the page",
  async (by) => {
    history.replaceState(null, "", "/ways-to-order");
    history.pushState(null, "", PAGE);
    const opened = await openPage(view([on, off]));
    const { modal, button, choose } = zoneWindow(opened);
    await userEvent.click(opened.row("Terrace"));
    await expect.poll(modal).toBeTruthy();
    if (by === "Save") await choose(ON);
    if (by === "the browser's Back") history.back();
    else await userEvent.click(button(by));
    await expect.poll(() => location.pathname).toBe(PAGE);
    await expect.poll(modal).toBeFalsy();
    await expect.poll(() => focusedRow(opened)).toBe("terrace");
    expect(opened.save).toHaveBeenCalledTimes(by === "Save" ? 1 : 0);
    expect(opened.note()).toBeUndefined();
    history.back();
    await expect.poll(() => location.pathname).toBe("/ways-to-order");
  },
);

it("turns on payment from the first zone and leaves its order choice to the person", async () => {
  const savePayment = vi.fn<TableCodesProvider["savePayment"]>(
    async (choice) => settings({ ...choice, revision: 8 }).payment,
  );
  const { button, choice, save } = await openZone(paidFirst, {
    ...holding({ revision: 7 }),
    savePayment,
  });
  await userEvent.click(button("Turn on phone payment in every zone"));
  await expect.poll(() => choice()?.value).toBe("off");
  expect(savePayment).toHaveBeenCalledWith({ phonePayment: true, revision: 7 });
  expect(save).not.toHaveBeenCalled();
});

it("names a changed payment setting without offering a nonexistent Save button", async () => {
  const { button, modal } = await openZone(paidFirst, {
    savePayment: vi.fn().mockRejectedValue({ code: "settings.out_of_date" }),
  });
  await userEvent.click(button("Turn on phone payment in every zone"));
  await expect
    .poll(() => modal()?.querySelector("wt-form-actions")?.error)
    .toBe("These settings changed elsewhere.");
});

it("offers the missing setup in a pay-first zone", async () => {
  const { buttons, button, modal } = await openZone(paidFirst, holding({ email: false }));
  expect(modal()!.querySelector(".alternative-divider")?.textContent).toBe("or");
  expect(buttons().map(words)).toContain("Set up email");
  expect(button("Set up email").getAttribute("href")).toBe("/email");
  expect(button("Connect SumUp")).toBeUndefined();
  expect(button("Turn on phone payment in every zone")).toBeUndefined();
});

it("warns only about zones that will stop taking orders", async () => {
  const { root } = await openPage(
    view([on, paidFirst, zone("Patio", { paidBeforeSending: true })]),
    holding({ phonePayment: true }),
  );
  const card = root.querySelector("dashboard-table-codes-limits-card")!.shadowRoot!;
  const live = card.querySelector('[role="status"]')!;
  expect(live).toBeTruthy();
  const warning = () => live.textContent!.includes("Patio will stop taking orders from phones.");
  expect(warning()).toBe(false);
  await page.getByRole("switch", { name: "Guests can pay from their phones" }).click();
  await expect.poll(warning).toBe(true);
  expect(card.textContent).not.toMatch(/(Bar|Dining room) will stop/);
});

it("a zone paid first says why, and offers Back and its settings", async () => {
  const opened = await openZone(paidFirst);
  const { modal, buttons, button, save } = opened;
  expect(modal()!.heading).toBe("Bar");
  expect(words(modal()!.querySelector("p")!)).toBe(
    "Bar is paid before the order is sent. Guests cannot pay from their phones.",
  );
  expect(modal()!.querySelector("wt-segmented-control")).toBeNull();
  expect(buttons().map(words)).toEqual([
    "Turn on phone payment in every zone",
    "Change how Bar is paid",
    "Back",
  ]);
  const settings = button("Change how Bar is paid");
  expect(settings.variant).toBe("secondary");
  expect(settings.shadowRoot!.querySelector("a")!.getAttribute("href")).toBe(
    paidFirst.settingsHref,
  );
  await userEvent.click(button("Back"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  await expect.poll(() => focusedRow(opened)).toBe("bar");
  expect(save).not.toHaveBeenCalled();
});

/** A zone whose guests order `mode`, with both devices offered unless `more` says otherwise. */
const terrace = (mode: TableCodesZone["mode"], more: Partial<TableCodesZone> = {}) =>
  zone("Terrace", { mode, devices: both, ...more });
const bar = (more: Partial<TableCodesZone> = {}) => zone("Bar", { devices: both, ...more });
const patio = (more: Partial<TableCodesZone> = {}) => zone("Patio", { devices: both, ...more });
const onBar = { deviceId: barTill.id };
const onHandheld = { deviceId: handheld.id };

it.each<[string, TableCodesZone, TableCodesZone[], string | null, string]>([
  ["a zone's saved device", terrace(ON, onHandheld), [bar(onBar)], null, "Handheld 1"],
  ["Any till saved with On", terrace(ON), [bar(onBar)], null, ANY_TILL],
  ["the device a zone kept while off", terrace("off", onBar), [bar(onHandheld)], ON, "Bar till"],
  [
    "the device of the zones that are on",
    terrace("off"),
    [
      bar(onBar),
      zone("Hall", { devices: both, ...onBar }),
      patio({ mode: "off", ...onHandheld }),
      zone("Kiosk", { paidBeforeSending: true, devices: both, ...onHandheld }),
    ],
    ON,
    "Bar till",
  ],
  [
    "the only device when the other zones' device is not offered",
    terrace("off", { devices: [handheld] }),
    [bar(onBar)],
    ON,
    "Handheld 1",
  ],
  [
    "the only device when no other zone is on",
    terrace("off", { devices: [handheld] }),
    [],
    ON,
    "Handheld 1",
  ],
  ["nothing On without a device to go by", terrace("off"), [bar()], ON, ""],
  ["nothing when the other zones differ", terrace("off"), [bar(onBar), patio(onHandheld)], ON, ""],
  [
    "nothing when only some of the other zones have a device",
    terrace("off"),
    [bar(onBar), patio()],
    ON,
    "",
  ],
])("starts on %s", async (_, shown, others, chosen, expected) => {
  const { choice, choose, devices, accepts } = await openZone(shown, {}, others);
  if (chosen) await choose(chosen);
  await expect.poll(devices).toBeTruthy();
  await devices()!.updateComplete;
  expect(accepts()).toBe(expected);
  expect(choice().value).toBe(chosen ?? shown.mode);
});

it("lists each device with its profile and Any till last, named by what waits there", async () => {
  const { choose, devices } = await openZone(
    terrace("off", { devices: [{ id: "zinc", name: "Zinc till", profile: "Counter" }, barTill] }),
  );
  expect(devices()).toBeNull();
  await choose(ON);
  await expect.poll(() => devices()?.label).toBe("First orders are accepted on");
  expect(devices()!.required).toBe(true);
  await userEvent.click(devices()!.shadowRoot!.querySelector(".trigger")!);
  const rows = () =>
    [...devices()!.shadowRoot!.querySelectorAll("[role=option]")].map((row) =>
      [...row.querySelectorAll(".option-label, .option-description")].map(words),
    );
  await expect.poll(rows).toEqual([["Bar till", "Counter"], ["Zinc till", "Counter"], [ANY_TILL]]);
  await userEvent.keyboard("{Escape}");
  await choose("off");
  await expect.poll(devices).toBeNull();
});

it("going back to the saved choice makes Save grey, unless a device was picked", async () => {
  const { choose, devices, accepts, button } = await openZone(terrace(ON), {}, [bar(onHandheld)]);
  await expect.poll(devices).toBeTruthy();
  await choose("off");
  expect(button("Save").disabled).toBe(false);
  await choose(ON);
  await expect.poll(accepts).toBe(ANY_TILL);
  expect(button("Save").disabled).toBe(true);
  await chooseOption(devices()!, barTill.id);
  expect(button("Save").disabled).toBe(false);
  await choose("off");
  await choose(ON);
  await expect.poll(accepts).toBe("Bar till");
  expect(button("Save").disabled).toBe(false);
});

it("asks for a device before saving On", async () => {
  const { choose, devices, accepts, button, save, refusal } = await openZone(terrace("off"));
  await choose(ON);
  await expect.poll(accepts).toBe("");
  expect(devices()!.error).toBe("");
  await userEvent.click(button("Save"));
  await expect.poll(() => devices()!.error).toBe(EMPTY_REQUIRED);
  expect(devices()!.matches(":focus-within")).toBe(true);
  expect(refusal()).toBeUndefined();
  expect(button("Save").disabled).toBe(true);
  expect(save).not.toHaveBeenCalled();
  await chooseOption(devices()!, handheld.id);
  await expect.poll(() => devices()!.error).toBe("");
  await userEvent.click(button("Save"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(save.mock.calls).toEqual([["terrace", ON, handheld.id]]);
});

it("saves null for Any till", async () => {
  const { devices, accepts, button, save } = await openZone(terrace(ON, onBar));
  await expect.poll(devices).toBeTruthy();
  await chooseOption(devices()!, devices()!.options.at(-1)!.value);
  await expect.poll(accepts).toBe(ANY_TILL);
  await userEvent.click(button("Save"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(save.mock.calls).toEqual([["terrace", ON, null]]);
});

it("saves Off without a device", async () => {
  const { choose, devices, button, save } = await openZone(terrace(ON, onBar));
  await expect.poll(devices).toBeTruthy();
  await chooseOption(devices()!, handheld.id);
  await choose("off");
  await expect.poll(devices).toBeNull();
  await userEvent.click(button("Save"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(save.mock.calls).toEqual([["terrace", "off", undefined]]);
});

it("marks the list when the box refuses the device", async () => {
  const save = vi.fn<TableCodesProvider["save"]>().mockRejectedValue({
    code: "management.request_invalid",
    params: { field: "deviceId" },
  });
  const { choose, devices, accepts, button, refusal } = await openZone(terrace("off", onBar), {
    save,
  });
  await choose(ON);
  await expect.poll(accepts).toBe("Bar till");
  await userEvent.click(button("Save"));
  await expect.poll(() => devices()!.error).toBe("This device is no longer available.");
  expect(save).toHaveBeenCalledOnce();
  expect(accepts()).toBe("");
  expect(devices()!.matches(":focus-within")).toBe(true);
  expect(refusal()).toBeUndefined();
});

it("asks again when the chosen device is no longer offered", async () => {
  const { choose, devices, button, save, send } = await openZone(terrace("off", onBar));
  await choose(ON);
  await expect.poll(devices).toBeTruthy();
  await send(view([terrace("off", { devices: [handheld] })]));
  await userEvent.click(button("Save"));
  await expect.poll(() => devices()!.error).toBe("This device is no longer available.");
  expect(save).not.toHaveBeenCalled();
});

it("asks for a device after live updates turn the zone on and give it a till", async () => {
  const { choose, devices, accepts, button, save, send } = await openZone(terrace("off"));
  await send(view([terrace(ON)]));
  await choose(ON);
  await expect.poll(devices).toBeTruthy();
  expect(accepts()).toBe("");
  await send(view([terrace(ON, onBar)]));
  await userEvent.click(button("Save"));
  await expect.poll(() => devices()!.error).toBe(EMPTY_REQUIRED);
  expect(save).not.toHaveBeenCalled();
});

it.each([
  ["Any till", terrace(ON), "Bar till", onBar],
  ["Bar till", terrace(ON, onBar), "Handheld 1", onHandheld],
])("opened on %s, a colleague's new till wins", async (_, shown, expected, saved) => {
  const { choose, accepts, send } = await openZone(shown);
  await choose("off");
  await send(view([terrace(ON, saved)]));
  await choose(ON);
  await expect.poll(accepts).toBe(expected);
});

it("takes the zone's new till after a sign-in when the person had not picked one", async () => {
  const carried = { zoneId: "terrace", mode: ON, device: null, picked: false };
  const continuation: DashboardPermissionContinuation = {
    ...sessionWith([]).continuation,
    takeHandOver: (key) => (key === "table-codes.zone-choice" ? carried : undefined),
  };
  const { devices, accepts, button } = await openZone(terrace("off", onBar), { continuation });
  await expect.poll(() => devices()?.label).toBe("First orders are accepted on");
  expect(accepts()).toBe("Bar till");
  expect(button("Save").disabled).toBe(false);
});

it.each([
  ["on the same page", false],
  ["on the page drawn for the new account", true],
])(
  "keeps the choice and offers the sign-in when the right to save is lost, %s",
  async (_, replaced) => {
    const right = lostRight(replaced);
    const { continuation, signIn } = right;
    const save = vi.fn<TableCodesProvider["save"]>().mockRejectedValueOnce(NOT_PERMITTED);
    const shown = terrace("off", onBar);
    const first = await openZone(shown, { save, continuation });
    await first.choose(ON);
    await expect.poll(first.devices).toBeTruthy();
    await chooseOption(first.devices()!, handheld.id);
    await userEvent.click(first.button("Save"));
    await expect.poll(first.refusal).toBe("You don't have permission to do that.");
    expect(first.buttons().map(words)).toEqual(["Cancel", "Sign in for this action"]);
    await userEvent.click(first.button("Sign in for this action"));
    expect(signIn).toHaveBeenCalledWith(
      expect.objectContaining({
        title: "permission_sign_in.save",
        permission: "venue.configure",
        handOver: expect.objectContaining({
          draft: first.root.querySelector("dashboard-table-codes-zone-dialog"),
        }),
      }),
    );
    expect(first.choice().value).toBe(ON);
    expect(first.refusal()).toBe("You don't have permission to do that.");
    right.let();
    await userEvent.click(first.button("Sign in for this action"));
    const { choice, choose, accepts, button, refusal } = replaced
      ? await openZone(shown, { save, continuation })
      : first;
    await expect.poll(() => button("Save")?.disabled).toBe(false);
    expect(choice().value).toBe(ON);
    expect(accepts()).toBe("Handheld 1");
    expect(refusal()).toBeUndefined();
    expect(save).toHaveBeenCalledOnce();
    await choose("off");
    await choose(ON);
    await expect.poll(() => choice().value).toBe(ON);
    expect(accepts()).toBe("Handheld 1");
    await userEvent.click(button("Save"));
    await expect.poll(() => location.pathname).toBe(PAGE);
    expect(save.mock.calls.at(-1)).toEqual(["terrace", ON, handheld.id]);
  },
);

const publicAddressUrl = "https://cloud.example/account/remote-access/venue#public-address";

it("offers the public address only while Cloud offers a choice and codes can be printed", async () => {
  const { root, send } = await openPage({ ...view([on]), publicAddressUrl });
  const link = () => root.querySelector<HTMLAnchorElement>(".choose-address a");
  expect(link()?.href).toBe(publicAddressUrl);
  expect(link()?.target).toBe("_blank");
  expect(link()?.relList.contains("noopener")).toBe(true);
  expect(link()?.querySelector("wt-icon")?.getAttribute("name")).toBe("open-in-new");
  link()!.focus();
  expect(root.activeElement).toBe(link());
  await send(view([on]));
  expect(link()).toBeNull();
  expect(root.activeElement).toBe(root.querySelector("h1"));
  await send({ ...view([off]), publicAddressUrl });
  expect(link()).toBeNull();
  await send({ ...view([on], "unknown"), publicAddressUrl });
  expect(link()).toBeNull();
  expect(root.textContent).toContain(en["table_codes.print"]);
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"] as const)(
  "labels the address link and announces the new tab in %s",
  async (locale) => {
    setLocale(locale);
    const { root, text } = await openPage({ ...view([on]), publicAddressUrl }, { width: 390 });
    const label = t("table_codes.choose_address_link");
    if (locale !== "en-GB") {
      expect(label).not.toBe(en["table_codes.choose_address_link"]);
      expect(t("table_codes.choose_address")).not.toBe(en["table_codes.choose_address"]);
    }
    expect(text(".choose-address")).toBe(t("table_codes.choose_address") + " " + label);
    expect(root.querySelector(".choose-address a")?.getAttribute("aria-label")).toBe(
      fill("customer_menu.link_new_tab", { label }),
    );
  },
);
