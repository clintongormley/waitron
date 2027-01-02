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
import { openPaper, zone } from "./table-codes-page.test-helpers.js";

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
  const send = async (...args: Parameters<Publish>) => {
    if (args[0])
      el.phoneDraft = {
        ...el.phoneDraft!,
        zones: args[0].zones.map(({ id, name, paidBeforeSending, mode }) => ({
          id,
          name,
          tablePayFirst: paidBeforeSending,
          tableOrdering: mode === "off" ? "off" : "on",
        })),
      };
    publish(...args);
    await el.updateComplete;
  };
  if (view) await send(view);
  return {
    el,
    root,
    watch,
    send,
    text: (selector: string) =>
      root.querySelector(selector)?.textContent?.replace(/\s+/g, " ").trim(),
  };
}
const view = (zones: TableCodesZone[], address: TableCodesAddress = "ready"): TableCodesView => ({
  address,
  zones,
});

it.each([390, 1280])("puts Print and Replace at opposite edges at %i px", async (width) => {
  const { root } = await openPage(view([on]), { width });
  const row = root.querySelector(".to-print")!;
  const [print, replace] = row.querySelectorAll("wt-button");
  expect(print!.getBoundingClientRect().left).toBe(row.getBoundingClientRect().left);
  expect(replace!.getBoundingClientRect().right).toBe(row.getBoundingClientRect().right);
});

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
  expect(text(".to-print wt-button") ?? null).toBe(title);
  expect(text(".to-print wt-button + wt-button") ?? null).toBe(foot);
  expect(root.querySelector(".to-print wt-button")?.getAttribute("variant") ?? null).toBe(
    title && "secondary",
  );
  const toPrint = root.querySelector(".to-print")!.textContent!.includes("To let guests order");
  expect(toPrint).toBe(title === "Connect to Cloud" || title === "Cloud services");
});

it("resumes the saved zone and printing when receipt email comes back", async () => {
  const listeners = new Set<Parameters<TableCodesProvider["watchAvailability"]>[0]>();
  const { text, send } = await openPage(view([{ ...paidFirst, mode: "on", phonePayment: true }]), {
    watchAvailability(publish) {
      listeners.add(publish);
      return () => listeners.delete(publish);
    },
  });
  const print = () => text(".to-print wt-button");
  const payment = (email: boolean) => {
    for (const publish of listeners) publish({ card: true, email });
  };
  payment(true);
  await expect.poll(print).toBe("Print codes…");
  for (const publish of listeners) publish(null, { code: "connection.failed" });
  await expect.element(page.getByText("Can't reach the box.")).toBeVisible();
  expect(print()).toBe("Print codes…");
  payment(false);
  await expect.poll(print).toBeUndefined();
  payment(true);
  await expect.poll(print).toBe("Print codes…");
  await send(view([{ ...paidFirst, mode: "on", phonePayment: true }], "disconnected"));
  expect(print()).toBe("Connect to Cloud");
});

it("keeps off zones visible when the first payment read fails", async () => {
  const { root } = await openPage(view([paidFirst, off]), {
    watchAvailability(publish) {
      publish(null, { code: "connection.failed" });
      return () => {};
    },
  });
  expect([...root.querySelectorAll("wt-disclosure")].map((d) => d.heading)).toEqual([
    "Bar",
    "Terrace",
  ]);
  expect(root.querySelector(".read-failure")?.textContent).toContain("Can't reach the box.");
});

it("waits for the zones, names a failed read, and Try again reads them", async () => {
  const { root, watch, send } = await openPage(null);
  expect(root.querySelector("[data-test=loading]")).toBeTruthy();
  expect(root.querySelectorAll("wt-button")).toHaveLength(0);
  await send(null, { code: "server.internal" });
  const failure = () => root.querySelector(".read-failure");
  expect(failure()!.textContent).toContain("These settings could not be loaded.");
  expect(root.querySelector(".to-print wt-button")).toBeNull();
  expect(watch).toHaveBeenCalledOnce();
  await userEvent.click(failure()!.querySelector("wt-button")!);
  expect(watch).toHaveBeenCalledTimes(2);
  await send(view([off]));
  expect(failure()).toBeNull();
  expect(root.querySelector("wt-disclosure")?.heading).toBe("Terrace");
});

it("keeps the zones under a failed refresh", async () => {
  const { root, send, text } = await openPage(view([on]));
  await send(null, { code: "server.internal" });
  expect(root.querySelector("wt-disclosure")?.heading).toBe("Dining room");
  expect(text(".read-failure")).toContain("These settings could not be loaded.");
  expect(text(".to-print wt-button")).toBe("Print codes…");
  await send(view([off]));
  expect(root.querySelector(".read-failure")).toBeNull();
  expect(root.querySelector("wt-disclosure")?.heading).toBe("Terrace");
  expect(text(".to-print wt-button")).toBeUndefined();
});

it.each([
  ["opens it for a person who may", sessionWith(["system.manage"]), 0, "/cloud"],
  ["opens it after signing in", sessionWith([], ["system.manage"]), 1, "/cloud"],
  ["stays here when the sign-in is stopped", sessionWith([]), 1, PAGE],
])("Connect to Cloud %s", async (_, { continuation, signIn }, asked, path) => {
  const { root } = await openPage(view([off], "disconnected"), { continuation });
  const button = root.querySelector(".to-print wt-button")!;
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
  const { root, send } = await openPage(shown, {
    departmentId: "restaurant",
    continuation,
    watchAvailability(publish) {
      publish({ card: false, email: false });
      return () => {};
    },
  });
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
  expect(own).toContain("table_codes.print");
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
  expect(root.activeElement).toBe(root.querySelector("h2"));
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

it("removes the code actions when no department is selected", async () => {
  const { el, root } = await openPage(view([on]), { departmentId: "restaurant" });
  expect(root.textContent).toContain("Print codes…");
  el.departmentId = undefined;
  await el.updateComplete;
  expect(root.querySelector("wt-data-table, wt-button")).toBeNull();
});
