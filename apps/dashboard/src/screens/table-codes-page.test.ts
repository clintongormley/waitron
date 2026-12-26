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
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { en, es } from "../i18n/strings.js";
import { setLocale } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import type { TableCodesPage } from "./table-codes-page.js";
import { NOT_PERMITTED, words, zone } from "./table-codes-page.test-helpers.js";

const PAGE = "/ways-to-order/way/tables";

afterEach(async () => {
  cleanupWidgets();
  setLocale("en-GB");
  await page.viewport(1280, 800);
});

const off = zone("Terrace", { mode: "off" });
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
  {
    path = PAGE,
    width = 1280,
    continuation = sessionWith(["system.manage"]).continuation,
    save = vi.fn<TableCodesProvider["save"]>(async () => {}),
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
  expect(parts("detail")).toEqual([
    "Once a waiter seats them · Orders to accept: Any till, alert after 90 seconds",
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
  await page.viewport(390, 800);
  const details = () =>
    [...table.shadowRoot!.querySelectorAll("[part=phone-row-detail]")].map(words);
  await expect
    .poll(details)
    .toEqual([
      "Once a waiter seats them · Orders to accept: Counter till",
      "Once a waiter seats them · Orders to accept: Any till, alert after 90 seconds",
    ]);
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

it("says there are no zones yet, and offers Departments and zones", async () => {
  const { root, table } = await openPage(view([]));
  expect(words(table.shadowRoot!.querySelector(".empty")!)).toBe("No zones yet.");
  const button = root.querySelector("wt-data-table wt-button")!;
  expect(words(button)).toBe("Departments and zones");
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

type OpenedPage = Awaited<ReturnType<typeof openPage>>;

const MENU_ONLY = "Codes on these tables only open the menu.";
const SEATED = "once_seated";
const OWN = "on_their_own";
const ANY_TILL = "Any till, alert after 90 seconds";
const CHOOSE_DEVICE = "Choose where orders are accepted.";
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
  expect(choice().options.map(({ label }) => label)).toEqual([
    "Off",
    "On their own",
    "Once a waiter seats them",
  ]);
  expect(choice().value).toBe("off");
  expect(button("Save").disabled).toBe(true);
  await choose(SEATED);
  expect(button("Save").disabled).toBe(false);
  await choose("off");
  expect(button("Save").disabled).toBe(true);
  await choose(SEATED);
  await userEvent.click(button("Save"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(save.mock.calls).toEqual([["terrace", SEATED, null]]);
  expect(modal()).toBeFalsy();
  expect(el.lastSavedZoneId).toBe("terrace");
  await expect.poll(() => focusedRow(opened)).toBe("terrace");
});

it("shows On their own in the row and selects it in the window", async () => {
  const opened = await openZone(zone("Terrace", { mode: "on_their_own" }));
  const { row, choice, choose, button, send } = opened;
  const state = () => words(row("Terrace").querySelectorAll("td")[1]!);
  expect(state()).toBe("On their own");
  expect(tone(row("Terrace"))).toBe("success");
  const selected = choice().shadowRoot!.querySelectorAll("button[aria-checked=true]");
  expect([...selected].map(words)).toEqual(["On their own"]);
  await choose("off");
  await choose("on_their_own");
  expect(button("Save").disabled).toBe(true);
  await send(view([zone("Terrace", { mode: "on_their_own" })], "disconnected"));
  expect(state()).toMatch(/^Needs Cloud ?On their own$/);
});

it("says the codes only open the menu while Off is chosen", async () => {
  const already = await openZone(off);
  expect(already.modal()!.textContent).toContain(MENU_ONLY);
  await already.choose(SEATED);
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
  await choose(SEATED);
  await userEvent.click(button("Save"));
  await expect.poll(refusal).toBe("This browser could not connect to Waitron.");
  expect(choice().value).toBe(SEATED);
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
    if (by === "Save") await choose(SEATED);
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

it("a zone paid first says why, and offers Back and its settings", async () => {
  const opened = await openZone(paidFirst);
  const { modal, buttons, button, save } = opened;
  expect(modal()!.heading).toBe("Bar");
  expect(words(modal()!.querySelector("p")!)).toBe("Bar is paid before the order is sent.");
  expect(modal()!.querySelector("wt-segmented-control")).toBeNull();
  expect(buttons().map(words)).toEqual(["Back", "Change how Bar is paid"]);
  const settings = button("Change how Bar is paid");
  expect(settings.variant).toBe("primary");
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
  ["a zone's saved device", terrace(OWN, onHandheld), [bar(onBar)], null, "Handheld 1"],
  ["Any till saved with On their own", terrace(OWN), [bar(onBar)], null, ANY_TILL],
  ["Any till saved with a waiter", terrace(SEATED), [bar(onBar)], null, ANY_TILL],
  ["the saved device under the other choice", terrace(SEATED, onBar), [], OWN, "Bar till"],
  ["Any till kept for a waiter", terrace(OWN), [bar(onBar)], SEATED, ANY_TILL],
  [
    "the other zones' device in place of a saved Any till",
    terrace(SEATED),
    [bar(onHandheld)],
    OWN,
    "Handheld 1",
  ],
  [
    "the only device in place of a saved Any till",
    terrace(SEATED, { devices: [handheld] }),
    [],
    OWN,
    "Handheld 1",
  ],
  ["the device a zone kept while off", terrace("off", onBar), [bar(onHandheld)], OWN, "Bar till"],
  [
    "the device all the other zones use",
    terrace("off"),
    [bar(onBar), patio(onBar)],
    OWN,
    "Bar till",
  ],
  [
    "the device of the zones that are on",
    terrace("off"),
    [
      bar(onBar),
      patio({ mode: "off", ...onHandheld }),
      zone("Kiosk", { paidBeforeSending: true, devices: both, ...onHandheld }),
    ],
    SEATED,
    "Bar till",
  ],
  [
    "the only device when the other zones' device is not offered",
    terrace("off", { devices: [handheld] }),
    [bar(onBar)],
    SEATED,
    "Handheld 1",
  ],
  [
    "the only device when no other zone is on",
    terrace("off", { devices: [handheld] }),
    [],
    SEATED,
    "Handheld 1",
  ],
  ["Any till when no zone that is on has a device", terrace("off"), [bar()], SEATED, ANY_TILL],
  [
    "Any till when only a zone that is off has a device",
    terrace("off"),
    [patio({ mode: "off", ...onBar })],
    SEATED,
    ANY_TILL,
  ],
  ["nothing On their own without a device to go by", terrace("off"), [bar()], OWN, ""],
  [
    "nothing On their own when no device is offered",
    terrace("off", { devices: [] }),
    [bar(onBar)],
    OWN,
    "",
  ],
  [
    "nothing when the other zones differ",
    terrace("off"),
    [bar(onBar), patio(onHandheld)],
    SEATED,
    "",
  ],
  [
    "nothing when only some of the other zones have a device",
    terrace("off"),
    [bar(onBar), patio()],
    SEATED,
    "",
  ],
])("starts on %s", async (_, shown, others, chosen, expected) => {
  const { choose, devices, accepts } = await openZone(shown, {}, others);
  if (chosen) await choose(chosen);
  await expect.poll(devices).toBeTruthy();
  await devices()!.updateComplete;
  expect(accepts()).toBe(expected);
});

it("lists each device with its profile and Any till last, named by what waits there", async () => {
  const { choose, devices } = await openZone(
    terrace("off", { devices: [{ id: "zinc", name: "Zinc till", profile: "Counter" }, barTill] }),
  );
  expect(devices()).toBeNull();
  await choose(OWN);
  await expect.poll(() => devices()?.label).toBe("First orders are accepted on");
  expect(devices()!.required).toBe(true);
  await userEvent.click(devices()!.shadowRoot!.querySelector(".trigger")!);
  const rows = () =>
    [...devices()!.shadowRoot!.querySelectorAll("[role=option]")].map((row) =>
      [...row.querySelectorAll(".option-label, .option-description")].map(words),
    );
  await expect.poll(rows).toEqual([["Bar till", "Counter"], ["Zinc till", "Counter"], [ANY_TILL]]);
  await userEvent.keyboard("{Escape}");
  await choose(SEATED);
  await expect.poll(() => devices()?.label).toBe("Very large orders are accepted on");
  await choose("off");
  await expect.poll(devices).toBeNull();
});

it("changing a zone on Any till to On their own asks for a device", async () => {
  const { choose, devices, accepts, button, save } = await openZone(terrace(SEATED));
  await expect.poll(devices).toBeTruthy();
  expect(accepts()).toBe(ANY_TILL);
  await choose(OWN);
  await expect.poll(accepts).toBe("");
  await userEvent.click(button("Save"));
  await expect.poll(() => devices()!.error).toBe(CHOOSE_DEVICE);
  expect(save).not.toHaveBeenCalled();
});

it("going back to the saved choice makes Save grey, unless a device was picked", async () => {
  const { choose, devices, accepts, button } = await openZone(terrace(SEATED), {}, [
    bar(onHandheld),
  ]);
  await expect.poll(devices).toBeTruthy();
  await choose(OWN);
  await expect.poll(accepts).toBe("Handheld 1");
  expect(button("Save").disabled).toBe(false);
  await choose(SEATED);
  await expect.poll(accepts).toBe(ANY_TILL);
  expect(button("Save").disabled).toBe(true);
  await chooseOption(devices()!, barTill.id);
  expect(button("Save").disabled).toBe(false);
  await choose("off");
  await choose(OWN);
  await expect.poll(accepts).toBe("Bar till");
  await choose(SEATED);
  await expect.poll(accepts).toBe("Bar till");
  expect(button("Save").disabled).toBe(false);
});

it("asks for a device before saving On their own", async () => {
  const { choose, devices, button, save, refusal } = await openZone(terrace("off"));
  await choose(OWN);
  await expect.poll(devices).toBeTruthy();
  expect(devices()!.error).toBe("");
  await userEvent.click(button("Save"));
  await expect.poll(() => devices()!.error).toBe(CHOOSE_DEVICE);
  expect(devices()!.matches(":focus-within")).toBe(true);
  expect(refusal()).toBeUndefined();
  expect(button("Save").disabled).toBe(true);
  expect(save).not.toHaveBeenCalled();
  await chooseOption(devices()!, handheld.id);
  await expect.poll(() => devices()!.error).toBe("");
  await userEvent.click(button("Save"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(save.mock.calls).toEqual([["terrace", OWN, handheld.id]]);
});

it("saves null for Any till", async () => {
  const { devices, accepts, button, save } = await openZone(terrace(OWN, onBar));
  await expect.poll(devices).toBeTruthy();
  await userEvent.click(devices()!.shadowRoot!.querySelector(".trigger")!);
  const row = () =>
    [...devices()!.shadowRoot!.querySelectorAll("[role=option]")].find(
      (option) => words(option) === ANY_TILL,
    );
  await expect.poll(row).toBeTruthy();
  await userEvent.click(row()!);
  await expect.poll(accepts).toBe(ANY_TILL);
  await userEvent.click(button("Save"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(save.mock.calls).toEqual([["terrace", OWN, null]]);
});

it("saves Off without a device", async () => {
  const { choose, devices, button, save } = await openZone(terrace(OWN, onBar));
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
  await choose(OWN);
  await expect.poll(accepts).toBe("Bar till");
  await userEvent.click(button("Save"));
  await expect.poll(() => devices()!.error).toBe(CHOOSE_DEVICE);
  expect(save).toHaveBeenCalledOnce();
  expect(accepts()).toBe("");
  expect(devices()!.matches(":focus-within")).toBe(true);
  expect(refusal()).toBeUndefined();
});

it("asks again when the chosen device is no longer offered", async () => {
  const { choose, devices, button, save, send } = await openZone(terrace("off", onBar));
  await choose(OWN);
  await expect.poll(devices).toBeTruthy();
  await send(view([terrace("off", { devices: [handheld] })]));
  await userEvent.click(button("Save"));
  await expect.poll(() => devices()!.error).toBe(CHOOSE_DEVICE);
  expect(save).not.toHaveBeenCalled();
});

function saveRight(replaced: boolean) {
  let handOver: { value: unknown; draft?: object } | undefined;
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
    takeHandOver: () => {
      const value = handOver?.value;
      handOver = undefined;
      return value;
    },
  };
  return { continuation, signIn, let: () => (stopped = false) };
}

it.each([
  ["on the same page", false],
  ["on the page drawn for the new account", true],
])(
  "keeps the choice and offers the sign-in when the right to save is lost, %s",
  async (_, replaced) => {
    const right = saveRight(replaced);
    const { continuation, signIn } = right;
    const save = vi.fn<TableCodesProvider["save"]>().mockRejectedValue(NOT_PERMITTED);
    const first = await openZone(off, { save, continuation });
    await first.choose(SEATED);
    await userEvent.click(first.button("Save"));
    await expect.poll(first.refusal).toBe("You don't have permission to do that.");
    expect(first.buttons().map(words)).toEqual(["Cancel", "Sign in for this action"]);
    await userEvent.click(first.button("Sign in for this action"));
    expect(signIn).toHaveBeenCalledWith(
      expect.objectContaining({
        permission: "venue.configure",
        handOver: expect.objectContaining({
          draft: first.root.querySelector("dashboard-table-codes-zone-dialog"),
        }),
      }),
    );
    expect(first.choice().value).toBe(SEATED);
    expect(first.refusal()).toBe("You don't have permission to do that.");
    right.let();
    await userEvent.click(first.button("Sign in for this action"));
    const { choice, button, refusal } = replaced
      ? await openZone(off, { save, continuation })
      : first;
    await expect.poll(() => button("Save")?.disabled).toBe(false);
    expect(choice().value).toBe(SEATED);
    expect(refusal()).toBeUndefined();
    expect(save).toHaveBeenCalledOnce();
  },
);

it.each([
  ["on the same page", false],
  ["on the page drawn for the new account", true],
])("keeps the device through a sign-in, %s", async (_, replaced) => {
  const right = saveRight(replaced);
  const save = vi.fn<TableCodesProvider["save"]>().mockRejectedValueOnce(NOT_PERMITTED);
  const more = { save, continuation: right.continuation };
  const shown = terrace("off", onBar);
  const first = await openZone(shown, more);
  await first.choose(OWN);
  await expect.poll(first.devices).toBeTruthy();
  await chooseOption(first.devices()!, handheld.id);
  await userEvent.click(first.button("Save"));
  await expect.poll(first.refusal).toBe("You don't have permission to do that.");
  right.let();
  await userEvent.click(first.button("Sign in for this action"));
  const { accepts, button, choose } = replaced ? await openZone(shown, more) : first;
  await expect.poll(() => button("Save")?.disabled).toBe(false);
  expect(accepts()).toBe("Handheld 1");
  await choose(SEATED);
  await expect.poll(accepts).toBe("Handheld 1");
  await userEvent.click(button("Save"));
  await expect.poll(() => location.pathname).toBe(PAGE);
  expect(save.mock.calls.at(-1)).toEqual(["terrace", SEATED, handheld.id]);
});
