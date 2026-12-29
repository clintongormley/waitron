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
import { fill, setLocale, t } from "../i18n/t.js";
import { dashboardPath } from "../navigation.js";
import { cleanupWidgets } from "../widgets/test-helpers.js";
import { openPaper, phoneDefaults, words, zone } from "./table-codes-page.test-helpers.js";

const PAGE = "/venue-operations/department/restaurant/view/phone";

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
    departmentId,
    width = 1280,
    continuation = sessionWith(["system.manage"]).continuation,
    ...calls
  }: Partial<TableCodesProvider> & {
    departmentId?: string;
    width?: number;
    continuation?: DashboardPermissionContinuation;
  } = {},
) {
  await page.viewport(width, 800);
  history.replaceState(null, "", PAGE);
  let publish!: Publish;
  const watch = vi.fn((send: Publish) => {
    publish = send;
    return vi.fn();
  });
  const { el, root } = await openPaper({
    watch,
    departmentId,
    permissionContinuation: continuation,
    ...calls,
  });
  new UrlStateController(el, () => {}, {
    ...dashboardPath,
    leave: {
      isDirty: () => false,
      request: async (proceed) => {
        await proceed();
        return "proceeded";
      },
    },
  });
  await el.updateComplete;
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
    note: () => root.querySelector("wt-banner")?.message,
    row: (name: string) => rows().find((row) => row.textContent!.includes(name))!,
    text: (selector: string) =>
      root.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim(),
  };
}
const tone = (row: Element) => row.querySelector("dashboard-status-dot")!.getAttribute("tone");
const view = (zones: TableCodesZone[], address: TableCodesAddress = "ready"): TableCodesView => ({
  address,
  zones,
});

it.each([
  ["Off", off, "Off", "muted"],
  ["on", on, "On", "success"],
  ["paid before sending", paidFirst, "Needs phone payment", "hollow"],
  ["without tables", noTables, "No tables", "hollow"],
  ["on with no planned tables", addedToday, "On", "success"],
])("a zone that is %s says so", async (_, shown, state, dot) => {
  const { row } = await openPage(view([shown]));
  const cells = row(shown.name).querySelectorAll("td");
  expect(words(cells[0]!)).toContain(shown.name);
  expect(words(cells[1]!)).toBe(state);
  expect(tone(row(shown.name))).toBe(dot);
});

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
  const headings = () => [...table.shadowRoot!.querySelectorAll("thead th")].map(words);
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
  const listeners = new Set<Parameters<TableCodesProvider["watchAvailability"]>[0]>();
  const { row, text, send } = await openPage(
    view([{ ...paidFirst, mode: "on", phonePayment: true }]),
    {
      watchAvailability(publish) {
        listeners.add(publish);
        return () => listeners.delete(publish);
      },
    },
  );
  const state = () => words(row("Bar").querySelectorAll("td")[1]!);
  const print = () => text(".heading wt-button");
  const payment = (email: boolean) => {
    for (const publish of listeners) publish({ card: true, email });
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
  await send(view([{ ...paidFirst, mode: "on", phonePayment: true }], "disconnected"));
  expect(print()).toBe("Connect to Cloud");
});

it("keeps off zones visible when the first payment read fails", async () => {
  const { row } = await openPage(view([paidFirst, off]), {
    watchAvailability(publish) {
      publish(null, { code: "connection.failed" });
      return () => {};
    },
  });
  expect(words(row("Terrace"))).toContain("Off");
  expect(words(row("Bar"))).not.toContain("Needs phone payment");
});

it("offers printing without a venue settings form or links to the old zone editor", async () => {
  const { root, row, text } = await openPage(view([on]));
  expect(text(".heading wt-button")).toBe("Print codes…");
  expect(row("Dining room").querySelector("a")).toBeNull();
  expect(root.querySelector("dashboard-table-codes-limits-card")).toBeNull();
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
  const shown = { ...view([on]), publicAddressUrl };
  const { el, root, send } = await openPage(shown, {
    departmentId: "restaurant",
    continuation,
    watchAvailability(publish) {
      publish({ card: false, email: false });
      return () => {};
    },
  });
  el.phoneDraft = { phone: phoneDefaults, zones: [] };
  await el.updateComplete;
  root.querySelector<HTMLAnchorElement>(".choose-address a")!.focus();
  await send(view([on]));
  expect(root.activeElement).toBe(root.querySelector("h2"));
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
