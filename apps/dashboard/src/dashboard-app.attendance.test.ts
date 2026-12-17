import type { CorrectionItem } from "@waitron/dashboard-modules";
import type { AttendanceExportDialog } from "./widgets/attendance-export-dialog.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { navigationGuardFor } from "@waitron/ui";
import { createRequest } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { DashboardApi } from "./api/client.js";
import type { DashboardApp } from "./dashboard-app.js";
import "./dashboard-app.js";
import { change, deferred, managerHours } from "../test/manager-hours-fixtures.js";
import { hoursView } from "../test/hours-fixtures.js";
import.meta.glob("./screens/attendance-corrections-screen.ts", { eager: true });
import.meta.glob("./screens/hours-approval-screen.ts", { eager: true });
let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
const finishedDayAddress = "/time-corrections/person/worker/day/2026-01-05";
const hoursDayAddress = "/hours/person/worker/day/2026-01-05";
const hoursRequestAddress = `${hoursDayAddress}/request/request`;
const hoursEditAddress = `${hoursDayAddress}/edit/times`;
const hoursRequestEditAddress = `${hoursRequestAddress}/edit/times`;
const approvalRequestAddress = `${finishedDayAddress}/request/request`;
const requestItem = managerHours().people[0]!.hours.pending.items[0]!;
const finishedDay = {
  personId: "worker",
  date: "2026-01-05",
  digest: "A".repeat(64),
  workedMinutes: 480,
  times: [
    { kind: "in", at: "2026-01-05T09:00:00.000Z", offsetMinutes: 60, automatic: false },
    { kind: "out", at: "2026-01-05T17:00:00.000Z", offsetMinutes: 60, automatic: false },
  ],
};

async function mount(
  modules: string[],
  permissions: string[],
  role = "supervisor",
  initialPath = "/",
  finishedDays: (typeof finishedDay)[] = [],
  dayRead?: Promise<void> | (() => Response | undefined),
  queueItem?: CorrectionItem,
  { viewerId = "boss", commandReply }: { viewerId?: string; commandReply?: Promise<void> } = {},
) {
  await page.viewport(1280, 900);
  history.replaceState(null, "", initialPath);
  const api = {
    getMe: vi.fn().mockResolvedValue({
      personId: viewerId,
      role,
      email: "boss@example.com",
      locale: "en-GB",
      venueLocale: "es-ES",
      sessionDefault: "en-GB",
      venueName: "Deli",
      permissions: role === "staff" ? permissions : ["venue.view", ...permissions],
      modules,
    }),
    getGoogleConfig: vi.fn().mockResolvedValue({ configured: false }),
    getVenueTheme: vi.fn().mockResolvedValue({ hash: "waitron", css: "", logo: null }),
    getLegalAbout: vi.fn().mockResolvedValue({ release: null, build: "test" }),
    getContentLanguages: vi
      .fn()
      .mockResolvedValue({ defaultLanguage: "es", languages: ["es", "en"] }),
    getStaffRoster: vi.fn().mockResolvedValue([]),
    listMyShifts: vi.fn().mockResolvedValue([]),
    listMySwaps: vi.fn().mockResolvedValue([]),
    listMyAbsences: vi.fn().mockResolvedValue([]),
    getSalesOverview: vi.fn(() => new Promise(() => undefined)),
    listAlerts: vi.fn().mockResolvedValue({ visible: false, alerts: [] }),
    getDiskStop: vi.fn().mockResolvedValue({ stopped: false, deleted: null }),
  } as unknown as DashboardApi;
  const requests: string[] = [];
  const request = createRequest({
    fetchImpl: async (path, init) => {
      requests.push(path);
      if (path.endsWith("/attendance/commands") && init.method === "POST") {
        await commandReply;
        const { commandId } = JSON.parse(String(init.body)) as { commandId: string };
        return Response.json({ commandId, entryIds: ["saved"], replayed: false });
      }
      if (path.includes("export-options"))
        return Response.json({
          available: modules.includes("workforce-es"),
          canExportAll: permissions.includes("report.export"),
        });
      if (path.endsWith("/me/attendance/inbox"))
        return Response.json({
          personId: "boss",
          revision: "r",
          prompts: [],
          items: [],
          timeZone: "Europe/Madrid",
        });
      if (path.includes("/me/attendance/hours?"))
        return Response.json(hoursView({ personId: "boss", selection: { kind: "week" } }));
      if (path.endsWith("/lookups"))
        return Response.json({
          viewer: { personId: viewerId, canSelfApprove: false },
          people: [{ personId: "worker", displayName: "Ana" }],
        });
      if (path.includes("/me/attendance/day?"))
        return Response.json({
          personId: "boss",
          date: "2026-01-05",
          timeZone: "Europe/Madrid",
          revision: "day-r",
          record: hoursView({ personId: "boss" }).record,
          items: [],
        });
      if (path.includes("/attendance/hours?"))
        return Response.json({
          ...managerHours(),
          monthClose: {
            graceDays: 3,
            canEdit: true,
            scheduledCloseAt: "2026-02-05T04:00:00.000Z",
            closedAt: null,
            holidayCoverageComplete: true,
            timeZone: "Europe/Madrid",
          },
        });
      if (path.startsWith("/management-api/attendance/day?")) {
        const failure = typeof dayRead === "function" ? dayRead() : await dayRead;
        if (failure) return failure;
        const { searchParams } = new URL(path, location.origin);
        const personId = searchParams.get("personId")!;
        return Response.json({
          personId,
          date: searchParams.get("date"),
          timeZone: "Europe/Madrid",
          revision: "day-r",
          record:
            personId === "worker"
              ? hoursView({ personId }).record
              : { entries: [], sessions: [], closures: [], closedPeriodImpacts: [] },
          items: queueItem
            ? [{ ...queueItem, id: "earlier-request", status: "waiting-manager" }, queueItem]
            : initialPath.startsWith("/hours") && personId === "worker"
              ? managerHours().people[0]!.hours.pending.items
              : [],
        });
      }
      if (path.endsWith("/queue"))
        return Response.json({ items: queueItem ? [queueItem] : [], finishedDays });
      throw new Error(path);
    },
  });
  const { el } = await mountWidget<DashboardApp>("dashboard-app", { api, request });
  await expect.poll(() => el.shadowRoot!.querySelector("[data-test=account-menu]")).not.toBeNull();
  return { el, requests };
}
it("a permitted supervisor opens the real workforce correction screen from Team", async () => {
  const { el, requests } = await mount(["workforce"], ["workforce.correct"]);
  const nav = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-time-corrections]");
  expect(nav).not.toBeNull();
  const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
  if (team.getAttribute("aria-expanded") === "false") await userEvent.click(team);
  await userEvent.click(nav!);
  const screen = el.shadowRoot!.querySelector("dashboard-hours-approval-screen")!;
  await expect.poll(() => screen.shadowRoot?.textContent).toContain("To approve");
  await expect.poll(() => requests.some((path) => path.endsWith("/attendance/queue"))).toBe(true);
});
it.each([
  [[], ["workforce.correct"]],
  [["workforce"], []],
])(
  "hides corrections when the module or permission is absent: %j / %j",
  async (modules, permissions) => {
    const { el, requests } = await mount(modules, permissions, "supervisor", finishedDayAddress);
    expect(el.shadowRoot!.querySelector("[data-test=nav-time-corrections]")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-hours-approval-screen")).toBeNull();
    expect(requests).toEqual([]);
  },
);
function approvalScreen(app: DashboardApp) {
  return app.shadowRoot!.querySelector("dashboard-hours-approval-screen")!.shadowRoot!;
}

function hoursScreen(app: DashboardApp) {
  return app.shadowRoot!.querySelector("dashboard-attendance-corrections-screen")!.shadowRoot!;
}

it.each(["picker", "worked day"])(
  "opens an Hours link from the %s with one Back step",
  async (source) => {
    const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", "/hours");
    const root = hoursScreen(el);
    await expect.poll(() => root.querySelector("dashboard-hours-record")).not.toBeNull();
    if (source === "picker") await change(root, "attendanceDay", "2026-01-05");
    const host =
      source === "picker"
        ? root.querySelector("[data-open-day]")!
        : root
            .querySelector("dashboard-hours-record")!
            .shadowRoot!.querySelector('[data-fix="2026-01-05"]')!;
    const link = page.elementLocator(host).getByRole("link");
    await expect.element(link, { timeout: 2000 }).toHaveAttribute("href", hoursDayAddress);
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await link.click();
    await expect
      .poll(() => root.querySelector("[data-day] h2")?.textContent ?? "")
      .toContain("5 Jan");
    expect(push.mock.calls.map(([, , address]) => address)).toEqual([
      new URL(hoursDayAddress, location.origin).href,
    ]);
    history.back();
    await expect.poll(() => root.querySelector("[data-day]")).toBeNull();
    expect(location.pathname).toBe("/hours");
    expect(root.querySelector('[name="attendanceDay"]')).toHaveProperty("value", "2026-01-05");
  },
);

it("uses the saved Hours day to choose the pay period on first load", async () => {
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/hours/person/worker/day/2025-11-17",
  );
  const root = hoursScreen(el);
  await expect
    .poll(() => root.querySelector("[data-day] h2")?.textContent ?? "")
    .toContain("17 Nov 2025");
  expect(requests).toContain("/management-api/attendance/hours?kind=pay-period&date=2025-11-17");
});

it("clears a refused Hours address and floats the message below the picker", async () => {
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    hoursDayAddress,
    [],
    () => Response.json({ error: { code: "authorization.not_permitted" } }, { status: 403 }),
  );
  const root = hoursScreen(el);
  await expect
    .poll(() =>
      root.querySelector("wt-banner")?.shadowRoot?.querySelector(".message")?.textContent?.trim(),
    )
    .toBeTruthy();
  const banner = root.querySelector("wt-banner")!;
  const picker = root.querySelector(".selectors")!;
  const record = root.querySelector("[data-person-hours]")!;
  const recordTop = record.getBoundingClientRect().top;
  expect(banner.getAttribute("variant")).toBe("floating-dismissible");
  expect(banner.getBoundingClientRect().top).toBeGreaterThanOrEqual(
    picker.getBoundingClientRect().bottom,
  );
  expect(location.pathname).toBe("/hours");
  expect(requests).toContain("/management-api/attendance/day?personId=worker&date=2026-01-05");
  expect(root.querySelector("[data-first-read-retry]")).toBeNull();
  await userEvent.click(
    banner.shadowRoot!.querySelector("wt-icon-button")!.shadowRoot!.querySelector("button")!,
  );
  await expect.poll(() => root.querySelector("wt-banner")).toBeNull();
  expect(record.getBoundingClientRect().top).toBe(recordTop);
});

it("protects the export draft when an Hours link changes the selected worker", async () => {
  const { el } = await mount(
    ["workforce", "workforce-es"],
    ["workforce.correct", "report.export"],
    "manager",
    "/hours",
  );
  const root = hoursScreen(el);
  await expect.poll(() => root.querySelector("[data-export]")).not.toBeNull();
  await userEvent.click(root.querySelector("[data-export]")!);
  const dialog = root.querySelector<AttendanceExportDialog>("dashboard-attendance-export-dialog")!;
  await expect.poll(() => dialog.shadowRoot!.querySelector('[name="exportFrom"]')).not.toBeNull();
  await change(dialog.shadowRoot!, "exportFrom", "2020-01-01");
  await dialog.updateComplete;
  const guard = navigationGuardFor(window)!;
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  void guard.write(new URL(hoursDayAddress, location.origin));
  await expect.poll(() => location.pathname).toBe(hoursDayAddress);
  expect(question.open).toBe(false);
  const destination = "/hours/person/retained/day/2026-01-05";
  const navigation = guard.write(new URL(destination, location.origin));
  await expect.poll(() => question.open).toBe(true);
  expect(location.pathname).toBe(hoursDayAddress);
  expect(dialog.shadowRoot!.querySelector('[name="exportFrom"]')).toHaveProperty(
    "value",
    "2020-01-01",
  );
  question.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "discard" },
      bubbles: true,
      composed: true,
    }),
  );
  await navigation;
  expect(location.pathname).toBe(destination);
  expect(root.querySelector('[name="attendancePerson"]')).toHaveProperty("value", "retained");
});

it("keeps a month-close draft when opening an Hours day and protects an Edit draft on Back", async () => {
  const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", "/hours");
  const root = hoursScreen(el);
  await expect.poll(() => root.querySelector('[name="closeGraceDays"]')).not.toBeNull();
  await change(root, "closeGraceDays", "5");
  await change(root, "attendanceDay", "2026-01-05");
  await userEvent.click(root.querySelector("[data-open-day]")!);
  await expect.poll(() => location.pathname).toBe(hoursDayAddress);
  expect(root.querySelector('[name="closeGraceDays"]')).toHaveProperty("value", "5");
  await expect.poll(() => root.querySelector("[data-edit-day]")).not.toBeNull();
  const editButton = root.querySelector("[data-edit-day]")!;
  const edit = page.elementLocator(editButton).getByRole("link");
  await expect.element(edit, { timeout: 2000 }).toHaveAttribute("href", hoursEditAddress);
  const ctrlClick = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
  expect(editButton.dispatchEvent(ctrlClick)).toBe(true);
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  await edit.click();
  const editor = approvalEditor(root);
  await expect.poll(() => editor.open).toBe(true);
  expect(push.mock.calls.map(([, , address]) => address)).toEqual([
    new URL(hoursEditAddress, location.origin).href,
  ]);
  await page.elementLocator(editor).getByRole("textbox", { name: "Why" }).fill("Worked later");
  history.back();
  const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await expect.poll(() => question.open).toBe(true);
  expect(location.pathname).toBe(hoursEditAddress);
  question.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "discard" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => location.pathname).toBe(hoursDayAddress);
  await expect.poll(() => editor.open).toBe(false);
  expect(root.querySelector("[data-day]")).not.toBeNull();
  await expect.poll(() => root.activeElement).toBe(root.querySelector("[data-edit-day]"));
  expect(root.querySelector('[name="closeGraceDays"]')).toHaveProperty("value", "5");
});

it("leaves a replaced Hours day closed when its held read returns after Back", async () => {
  const pending = deferred<void>();
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/hours",
    [],
    pending.promise,
  );
  const root = hoursScreen(el);
  await navigationGuardFor(window)!.write(new URL(hoursDayAddress, location.origin));
  await expect
    .poll(() => requests)
    .toContain("/management-api/attendance/day?personId=worker&date=2026-01-05");
  history.back();
  await expect.poll(() => location.pathname).toBe("/hours");
  pending.resolve();
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
  expect(root.querySelector("[data-day]")).toBeNull();
});

it("retries a saved Hours day and opens correction Details in place", async () => {
  let offline = true;
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    hoursDayAddress,
    [],
    () => {
      if (offline) throw new Error("offline");
    },
  );
  const root = hoursScreen(el);
  const retry = () => root.querySelector("[data-read-error] [data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  expect(location.pathname).toBe(hoursDayAddress);
  offline = false;
  await userEvent.click(retry()!);
  await expect.poll(() => root.querySelector("[data-edit-day]")).not.toBeNull();
  const details = page.elementLocator(root.querySelector("[data-detail]")!).getByRole("link");
  await expect.element(details, { timeout: 2000 }).toHaveAttribute("href", hoursRequestAddress);
  const leaveClickToBrowser = (event: Event) => event.preventDefault();
  window.addEventListener("click", leaveClickToBrowser, { once: true });
  const modified = new MouseEvent("click", {
    bubbles: true,
    composed: true,
    cancelable: true,
    ctrlKey: true,
  });
  let availableToBrowser = false;
  el.addEventListener(
    "click",
    (event) => {
      availableToBrowser = !event.defaultPrevented;
    },
    { once: true },
  );
  details.element().dispatchEvent(modified);
  expect(availableToBrowser).toBe(true);
  expect(location.pathname).toBe(hoursDayAddress);
  await details.click();
  await expect.poll(() => root.querySelector("[data-approve]")).not.toBeNull();
  expect(location.pathname).toBe(hoursRequestAddress);
  history.back();
  await expect.poll(() => root.querySelector("[data-approve]")).toBeNull();
  expect(root.querySelector("[data-day]")).not.toBeNull();
  expect(location.pathname).toBe(hoursDayAddress);
  await details.click();
  await expect.poll(() => location.pathname).toBe(hoursRequestAddress);
  await userEvent.click(root.querySelector('[data-step="next"]')!);
  await expect.poll(() => root.querySelector("[data-day]")).toBeNull();
  expect(location.pathname).toBe("/hours");
});

it.each([
  { screen: "Hours", address: hoursRequestAddress },
  { screen: "To approve", address: approvalRequestAddress },
])("opens a saved request in $screen", async ({ screen, address }) => {
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    address,
    [],
    undefined,
    requestItem,
  );
  if (screen === "Hours") {
    const root = hoursScreen(el);
    await expect.poll(() => root.querySelector("[data-approve]")).not.toBeNull();
    const edit = page.elementLocator(root.querySelector("[data-edit-day]")!).getByRole("link");
    await expect.element(edit, { timeout: 2000 }).toHaveAttribute("href", hoursRequestEditAddress);
    await edit.click();
    await expect.poll(() => approvalEditor(root).managerDay?.item?.id).toBe("request");
  } else {
    const editor = approvalEditor(approvalScreen(el));
    await expect.poll(() => editor.managerDay?.item?.id).toBe("request");
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());
    await page.elementLocator(editor).getByRole("button", { name: "To approve" }).click();
    await expect.poll(() => location.pathname).toBe("/time-corrections");
    expect(
      replace.mock.calls.map(
        ([, , destination]) => new URL(String(destination), location.origin).pathname,
      ),
    ).not.toContain("/time-corrections/request/request");
    expect(editor.open).toBe(false);
  }
});

it.each([
  { screen: "Hours", address: `${hoursDayAddress}/request/missing`, remaining: hoursDayAddress },
  { screen: "To approve", address: approvalRequestAddress, remaining: "/time-corrections" },
])("shows a saved request refusal on $screen", async ({ screen, address, remaining }) => {
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    address,
    [],
    undefined,
    { ...requestItem, status: "approved" },
  );
  const hours = screen === "Hours";
  const root = hours ? hoursScreen(el) : approvalScreen(el);
  await expect.poll(() => location.pathname).toBe(remaining);
  await expect
    .element(
      page.elementLocator(el).getByRole("alert").filter({ hasText: "This request has changed." }),
    )
    .toBeVisible();
  if (hours) expect(root.querySelector("[data-day]")).not.toBeNull();
  else expect(approvalEditor(root).open).toBe(false);
});

it.each([
  { address: hoursEditAddress, itemId: undefined, remaining: hoursDayAddress },
  { address: hoursRequestEditAddress, itemId: "request", remaining: hoursRequestAddress },
])("opens saved Hours Edit at $address", async ({ address, itemId, remaining }) => {
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    address,
    [],
    undefined,
    requestItem,
  );
  const root = hoursScreen(el);
  const editor = approvalEditor(root);
  await expect.poll(() => editor.open).toBe(true);
  expect(editor.managerDay?.view).toMatchObject({ personId: "worker", date: "2026-01-05" });
  expect(editor.managerDay?.item?.id).toBe(itemId);
  if (itemId) {
    await page.elementLocator(editor).getByRole("button", { name: "Hours", exact: true }).click();
  } else {
    await change(editor.shadowRoot!, "attendanceTime0", "19:30");
    await page.elementLocator(editor).getByRole("textbox", { name: "Why" }).fill("Worked later");
    await userEvent.click(editor.shadowRoot!.querySelector("[data-save]")!);
    await expect.poll(() => requests).toContain("/management-api/attendance/commands");
    await expect
      .poll(() => requests.filter((path) => path.includes("/attendance/day?")))
      .toHaveLength(2);
  }
  await expect.poll(() => location.pathname).toBe(remaining);
  expect(editor.open).toBe(false);
  expect(root.querySelector("[data-day]")).not.toBeNull();
  if (itemId) {
    expect(root.querySelector("[data-approve]")).not.toBeNull();
    await expect.poll(() => root.activeElement).toBe(root.querySelector("[data-edit-day]"));
  }
});

it.each([
  {
    reason: "a changed request",
    address: hoursRequestEditAddress,
    remaining: hoursRequestAddress,
    message: "This request has changed.",
    viewerId: "boss",
  },
  {
    reason: "the viewer's own day",
    address: hoursEditAddress,
    remaining: hoursDayAddress,
    message: "You don’t have permission to approve your own hours.",
    viewerId: "worker",
  },
])(
  "keeps the Hours day when saved Edit refuses $reason",
  async ({ address, remaining, message, viewerId }) => {
    const { el } = await mount(
      ["workforce"],
      ["workforce.correct"],
      "supervisor",
      address,
      [],
      undefined,
      { ...requestItem, status: "waiting-worker" },
      { viewerId },
    );
    const root = hoursScreen(el);
    await expect.poll(() => location.pathname).toBe(remaining);
    await expect
      .element(page.elementLocator(el).getByRole("alert").filter({ hasText: message }), {
        timeout: 2000,
      })
      .toBeVisible();
    expect(root.querySelector("[data-day]")).not.toBeNull();
    expect(approvalEditor(root).open).toBe(false);
  },
);

it("keeps Edit available after Forward while an approval is sending", async () => {
  const approval = deferred<void>();
  onTestFinished(() => approval.resolve());
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    hoursRequestAddress,
    [],
    undefined,
    requestItem,
    { commandReply: approval.promise },
  );
  const root = hoursScreen(el);
  await expect.poll(() => root.querySelector("[data-approve]")).not.toBeNull();
  await userEvent.click(root.querySelector("[data-edit-day]")!);
  const editor = approvalEditor(root);
  await expect.poll(() => editor.open).toBe(true);
  await page.elementLocator(editor).getByRole("button", { name: "Hours", exact: true }).click();
  await expect.poll(() => location.pathname).toBe(hoursRequestAddress);
  await userEvent.click(root.querySelector("[data-approve]")!);
  await expect.poll(() => requests).toContain("/management-api/attendance/commands");
  const popped = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );
  history.forward();
  await popped;
  expect(location.pathname).toBe(hoursRequestAddress);
  approval.resolve();
  await page
    .elementLocator(root.querySelector("[data-edit-day]")!)
    .getByRole("link")
    .click({ timeout: 2000 });
  await expect.poll(() => editor.open).toBe(true);
});

it("reopens the general Hours editor after reloading an Edit opened from non-editable Details", async () => {
  const item: CorrectionItem = { ...requestItem, status: "waiting-worker" };
  const open = (address: string) =>
    mount(["workforce"], ["workforce.correct"], "supervisor", address, [], undefined, item);
  const { el } = await open(hoursRequestAddress);
  const root = hoursScreen(el);
  await expect.poll(() => root.querySelector("[data-edit-day]")).not.toBeNull();
  const edit = page.elementLocator(root.querySelector("[data-edit-day]")!).getByRole("link");
  await expect.element(edit, { timeout: 2000 }).toHaveAttribute("href", hoursEditAddress);
  await edit.click();
  await expect.poll(() => approvalEditor(root).open).toBe(true);
  expect(location.pathname).toBe(hoursEditAddress);
  const address = location.pathname;
  cleanupWidgets();
  const fresh = await open(address);
  const editor = approvalEditor(hoursScreen(fresh.el));
  await expect.poll(() => editor.open).toBe(true);
  expect(editor.managerDay?.item).toBeUndefined();
});

it.each([
  { source: "day", address: hoursDayAddress },
  { source: "request", address: hoursRequestAddress },
  { source: "edit", address: hoursEditAddress },
])(
  "opens the To approve list when leaving an Hours $source through Team",
  async ({ address, source }) => {
    const open = source === "request" ? "[data-approve]" : "[data-day]";
    const { el } = await mount(
      ["workforce"],
      ["workforce.correct"],
      "supervisor",
      address,
      [],
      undefined,
      requestItem,
    );
    await expect.poll(() => hoursScreen(el).querySelector(open)).not.toBeNull();
    if (source === "edit") await expect.poll(() => approvalEditor(hoursScreen(el)).open).toBe(true);
    const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
    if (team.getAttribute("aria-expanded") === "false") await userEvent.click(team);
    const toApprove = el.shadowRoot!.querySelector<HTMLElement>(
      "[data-test=nav-time-corrections]",
    )!;
    if (source === "edit") toApprove.click();
    else await userEvent.click(toApprove);
    await expect.poll(() => location.pathname).toBe("/time-corrections");
    expect(approvalEditor(approvalScreen(el)).open).toBe(false);
    history.back();
    await expect.poll(() => hoursScreen(el).querySelector(open)).not.toBeNull();
    if (source === "edit") await expect.poll(() => approvalEditor(hoursScreen(el)).open).toBe(true);
    expect(location.pathname).toBe(address);
  },
);

function approvalEditor(root: ShadowRoot) {
  return root.querySelector("workforce-attendance-correction-dialog")!;
}

async function finishedLink(root: ShadowRoot) {
  const link = page
    .elementLocator(root.querySelector("workforce-hours-approval-queue")!)
    .getByRole("link", { name: /Edit.*Ana/ });
  await expect.element(link, { timeout: 2000 }).toHaveAttribute("href", finishedDayAddress);
  return link;
}

it("opens a Finished days row in place and closes it on Back", async () => {
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/time-corrections",
    [finishedDay],
  );
  const root = approvalScreen(el);
  await (await finishedLink(root)).click();
  await expect.poll(() => location.pathname).toBe(finishedDayAddress);
  expect(approvalEditor(root).managerDay?.view).toMatchObject({
    personId: "worker",
    date: "2026-01-05",
  });
  history.back();
  await expect.poll(() => approvalEditor(root).open).toBe(false);
  expect(location.pathname).toBe("/time-corrections");
});

it("opens a saved Finished days address after the day leaves the queue", async () => {
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    finishedDayAddress,
  );
  const root = approvalScreen(el);
  await expect.poll(() => approvalEditor(root).open).toBe(true);
  expect(approvalEditor(root).managerDay?.view).toMatchObject({
    personId: "worker",
    date: "2026-01-05",
  });
  await page
    .elementLocator(approvalEditor(root))
    .getByRole("button", { name: "To approve" })
    .click();
  await expect.poll(() => location.pathname).toBe("/time-corrections");
  expect(approvalEditor(root).open).toBe(false);
});

it.each([
  ["boss/day/2026-01-05", "You don’t have permission to approve your own hours."],
  ["worker/day/2026-02-30", "This link does not name a valid work day."],
  ["a238b80e-2490-4b93-82e4-ba32d731f76d/day/2026-01-05", "That person could not be found."],
])("refuses a saved address for %s without reading a day", async (dayPath, message) => {
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    `/time-corrections/person/${dayPath}`,
    [finishedDay],
  );
  const root = approvalScreen(el);
  await expect.poll(() => location.pathname).toBe("/time-corrections");
  await finishedLink(root);
  const alert = page
    .elementLocator(root.querySelector(".screen")!)
    .getByRole("alert")
    .filter({ hasText: message });
  await expect.element(alert).toBeVisible();
  const heading = root
    .querySelector("workforce-hours-approval-queue")!
    .shadowRoot!.querySelector("header")!;
  expect(alert.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
    heading.getBoundingClientRect().bottom,
  );
  expect(approvalEditor(root).open).toBe(false);
  expect(requests.some((path) => path.includes("/attendance/day?"))).toBe(false);

  await alert.getByRole("button", { name: "Close", exact: true }).click({ timeout: 1000 });
  await expect.poll(() => root.querySelector("wt-banner")).toBeNull();
  expect(root.activeElement).toBe(root.querySelector("h1"));
  await expect.element(await finishedLink(root)).toBeVisible();
});

it("keeps a Staff person's address when Back leaves a Finished day", async () => {
  const staff = "/staff/person/worker";
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct", "person.manage"],
    "supervisor",
    staff,
  );
  await navigationGuardFor(window)!.write(new URL(finishedDayAddress, location.origin));
  await expect.poll(() => approvalEditor(approvalScreen(el)).open).toBe(true);
  history.back();
  await expect.poll(() => el.shadowRoot!.querySelector("dashboard-staff-screen")).toBeTruthy();
  expect(location.pathname).toBe(staff);
});

it("opens the To approve list without a refusal when leaving a Staff person", async () => {
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct", "person.manage"],
    "supervisor",
    "/staff/person/worker",
    [finishedDay],
  );
  await userEvent.click(el.shadowRoot!.querySelector('[data-test="nav-time-corrections"]')!);
  const root = approvalScreen(el);
  await finishedLink(root);
  expect(location.pathname).toBe("/time-corrections");
  expect(root.querySelector("workforce-hours-approval-queue")!.actionError).toBe("");
  expect(root.querySelector('[slot="row-refusal"]')).toBeNull();
});

it("keeps the editor closed when Back leaves a Finished day before its read returns", async () => {
  const read = deferred<void>();
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/time-corrections",
    [finishedDay],
    read.promise,
  );
  const root = approvalScreen(el);
  await navigationGuardFor(window)!.write(new URL(finishedDayAddress, location.origin));
  await expect
    .poll(() => requests)
    .toContain("/management-api/attendance/day?personId=worker&date=2026-01-05");
  history.back();
  await expect.poll(() => location.pathname).toBe("/time-corrections");
  read.resolve();
  await finishedLink(root);
  expect(approvalEditor(root).open).toBe(false);
});

it.each(["row", "picker", "request"])("guards the %s draft on Back", async (source) => {
  const picker = source === "picker";
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/time-corrections",
    source === "row" ? [finishedDay] : [],
    undefined,
    source === "request" ? requestItem : undefined,
  );
  const root = approvalScreen(el);
  if (picker) {
    for (const [name, value] of [
      ["attendancePerson", "worker"],
      ["attendanceDay", "2026-01-05"],
    ]) {
      const field = root.querySelector(`[name=${name}]`)!;
      await expect.poll(() => field).toHaveProperty("disabled", false);
      field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    }
  }
  const push = vi.spyOn(history, "pushState");
  onTestFinished(() => push.mockRestore());
  const openDay = root.querySelector("[data-open-day]")!;
  const link = picker
    ? page.elementLocator(openDay).getByRole("link")
    : source === "request"
      ? page
          .elementLocator(root.querySelector("workforce-hours-approval-queue")!)
          .getByRole("link", { name: "Edit", exact: true })
      : await finishedLink(root);
  const address = source === "request" ? approvalRequestAddress : finishedDayAddress;
  await expect.element(link, { timeout: 2000 }).toHaveAttribute("href", address);
  (link.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => location.pathname).toBe(address);
  const editor = approvalEditor(root);
  expect(editor.managerDay?.view).toMatchObject({ personId: "worker", date: "2026-01-05" });
  expect(push.mock.calls.map(([, , destination]) => destination)).toEqual([
    new URL(address, location.origin).href,
  ]);
  const reason = page.elementLocator(editor).getByRole("textbox", { name: "Why" });
  await expect.element(reason, { timeout: 2000 }).toBeVisible();
  await reason.fill("Worked later");
  const question = () => el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  const choose = (decision: string) =>
    question().dispatchEvent(
      new CustomEvent("wt-unsaved-choice", {
        detail: { decision },
        bubbles: true,
        composed: true,
      }),
    );
  history.back();
  await expect.poll(() => question()?.open).toBe(true);
  choose("keep");
  await expect.poll(() => question()?.open).toBe(false);
  expect(location.pathname).toBe(address);
  expect(editor.open).toBe(true);
  await expect.element(reason).toHaveValue("Worked later");
  history.back();
  await expect.poll(() => question()?.open).toBe(true);
  choose("discard");
  await expect.poll(() => editor.open).toBe(false);
  expect(location.pathname).toBe("/time-corrections");
  if (picker) {
    await expect.poll(() => root.activeElement).toBe(openDay);
    expect(root.querySelector("[name=attendancePerson]")).toHaveProperty("value", "worker");
    expect(root.querySelector("[name=attendanceDay]")).toHaveProperty("value", "2026-01-05");
  }
});

async function openMyHours(el: DashboardApp) {
  const menu = el.shadowRoot!.querySelector("[data-test=account-menu]")!;
  await userEvent.click(menu.shadowRoot!.querySelector("button")!);
  const link = menu.querySelector<HTMLElement>("[href='/my-hours']");
  expect(link?.textContent?.trim()).toBe("My hours");
  await userEvent.click(link!);
  return link!;
}

it("lets a manager open their own hours from the account menu", async () => {
  const { el, requests } = await mount(["workforce"], [], "manager");
  expect(el.shadowRoot!.querySelector("[data-test=nav-my-hours]")).toBeNull();
  const link = await openMyHours(el);
  await expect.poll(() => location.pathname).toBe("/my-hours");
  await expect.poll(() => requests).toContain("/management-api/me/attendance/hours?kind=week");
  expect(link.shadowRoot!.querySelector("a")!.getAttribute("aria-current")).toBe("page");
  const panel = el.shadowRoot!.querySelector("dashboard-my-hours-panel")!;
  expect(panel.shadowRoot!.querySelector("h1")?.textContent?.trim()).toBe("My hours");
  expect(panel.shadowRoot!.querySelector("wt-tabs")).toBeNull();
  expect(el.shadowRoot!.querySelector("dashboard-my-schedule-screen")).toBeNull();
});

it("keeps My hours out of the account menu and makes no attendance read without Workforce", async () => {
  const { el, requests } = await mount([], [], "staff", "/my-hours");
  expect(location.pathname).toBe("/my-schedule");
  expect(el.shadowRoot!.querySelector("[data-test=nav-my-hours]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[href='/my-hours']")).toBeNull();
  expect(el.shadowRoot!.querySelector("dashboard-my-hours-panel")).toBeNull();
  expect(requests).toEqual([]);
});

it("protects a dirty My schedule draft when staff open their own hours", async () => {
  const { el } = await mount(["workforce"], [], "staff");
  const screen = el.shadowRoot!.querySelector("dashboard-my-schedule-screen")!;
  await expect
    .poll(() => screen.shadowRoot!.querySelector('[data-test="abs-note"]'))
    .not.toBeNull();
  const note = screen.shadowRoot!.querySelector('[data-test="abs-note"]')!;
  note.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "Family visit" },
      bubbles: true,
      composed: true,
    }),
  );
  await screen.updateComplete;
  expect(screen.shadowRoot!.querySelector("wt-tabs")).toBeNull();
  await openMyHours(el);
  await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true);
  expect(location.pathname).toBe("/my-schedule");
  expect(screen.shadowRoot!.querySelector('[data-test="abs-note"]')).toBe(note);
  expect((note as unknown as { value: string }).value).toBe("Family visit");
});

it("lets a supervisor open their own Hours without workforce.correct", async () => {
  const { el, requests } = await mount(["workforce"], [], "supervisor", "/my-hours?keep=yes");
  await expect.poll(() => el.shadowRoot!.querySelector("dashboard-my-hours-panel")).not.toBeNull();
  expect(location.search).toBe("?keep=yes");
  await expect.poll(() => requests.some((p) => p.includes("/me/attendance/hours?"))).toBe(true);
  expect(requests.every((p) => !p.endsWith("/attendance/queue"))).toBe(true);
});

it("Back from My hours protects a dirty own request and returns to My schedule on discard", async () => {
  const { el } = await mount(["workforce"], [], "staff");
  await openMyHours(el);
  const panel = el.shadowRoot!.querySelector("dashboard-my-hours-panel")!;
  await expect
    .poll(() => panel.shadowRoot!.querySelector("workforce-hours-view")?.view)
    .toBeTruthy();
  const record = panel.shadowRoot!.querySelector("workforce-hours-view")!;
  await userEvent.click(record.shadowRoot!.querySelector('[data-fix="2026-01-05"]')!);
  const day = panel.shadowRoot!.querySelector("workforce-hours-day-dialog")!;
  const fix = page.elementLocator(day).getByRole("button", { name: "Fix my hours" });
  await expect.element(fix, { timeout: 2000 }).toBeVisible();
  await fix.click();
  const editor = panel.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  const field = editor.shadowRoot!.querySelector("wt-textarea")!;
  await field.updateComplete;
  const reason = field.shadowRoot!.querySelector("textarea")!;
  await userEvent.fill(page.elementLocator(reason), "Worked later");
  await editor.updateComplete;
  history.back();
  await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true);
  el.shadowRoot!.querySelector("wt-unsaved-changes")!.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "keep" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(false);
  expect(location.pathname).toBe("/my-hours");
  expect(reason.value).toBe("Worked later");
  expect(editor.open).toBe(true);
  history.back();
  await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true);
  el.shadowRoot!.querySelector("wt-unsaved-changes")!.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", {
      detail: { decision: "discard" },
      bubbles: true,
      composed: true,
    }),
  );
  await expect.poll(() => location.pathname).toBe("/my-schedule");
  expect(panel.isConnected).toBe(false);
  const schedule = el.shadowRoot!.querySelector("dashboard-my-schedule-screen")!;
  await expect
    .poll(() => schedule.shadowRoot!.querySelector('[data-test="abs-note"]'))
    .not.toBeNull();
});

it("opens contributed manager Hours directly while preserving the To approve route", async () => {
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/hours",
  );
  const nav = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-hours]");
  expect(nav).toBeTruthy();
  await expect
    .poll(
      () =>
        el
          .shadowRoot!.querySelector("dashboard-attendance-corrections-screen")
          ?.shadowRoot?.querySelector("dashboard-hours-record")?.view,
    )
    .toBeTruthy();
  expect(location.pathname).toBe("/hours");
  expect(requests.some((path) => path.includes("/attendance/hours?"))).toBe(true);
  expect(requests.some((path) => path.endsWith("/attendance/queue"))).toBe(false);
  setLocale("es-ES");
  await el.updateComplete;
  expect(nav!.textContent).toContain("Horas");
  const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
  if (team.getAttribute("aria-expanded") === "false") await userEvent.click(team);
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-time-corrections]")!,
  );
  await expect.poll(() => location.pathname).toBe("/time-corrections");
  await expect.poll(() => requests.some((path) => path.endsWith("/attendance/queue"))).toBe(true);
  expect(el.shadowRoot!.querySelector("dashboard-hours-approval-screen")).not.toBeNull();
  expect(el.shadowRoot!.querySelector("dashboard-attendance-corrections-screen")).toBeNull();
});
it.each([
  [[], ["workforce.correct"]],
  [["workforce"], []],
])(
  "hides manager Hours without enabled workforce and authority: %j / %j",
  async (modules, permissions) => {
    const { el, requests } = await mount(modules, permissions, "supervisor", "/hours");
    expect(el.shadowRoot!.querySelector("[data-test=nav-hours]")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-attendance-corrections-screen")).toBeNull();
    expect(requests).toEqual([]);
  },
);

it.each(["own", "manager"] as const)(
  "the real shell protects a dirty %s export on page leave and forced session teardown",
  async (mode) => {
    const { el } = await mount(
      ["workforce", "workforce-es"],
      ["workforce.correct", "report.export"],
      mode === "own" ? "staff" : "manager",
      mode === "own" ? "/my-schedule" : "/",
    );
    if (mode === "own") await openMyHours(el);
    else {
      const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
      if (team.getAttribute("aria-expanded") === "false") await userEvent.click(team);
      await userEvent.click(el.shadowRoot!.querySelector("[data-test=nav-hours]")!);
    }
    const parent = () =>
      mode === "own"
        ? el.shadowRoot!.querySelector("dashboard-my-hours-panel")
        : el.shadowRoot!.querySelector("dashboard-attendance-corrections-screen");
    await expect.poll(() => parent()?.shadowRoot?.querySelector("[data-export]")).toBeTruthy();
    await userEvent.click(parent()!.shadowRoot!.querySelector("[data-export]")!);
    const dialog = parent()!.shadowRoot!.querySelector<AttendanceExportDialog>(
      "dashboard-attendance-export-dialog",
    )!;
    await expect.poll(() => dialog.shadowRoot?.querySelector('[name="exportFrom"]')).toBeTruthy();
    const field =
      dialog.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="exportFrom"]')!;
    await field.updateComplete;
    await userEvent.fill(field.shadowRoot!.querySelector("input")!, "2020-01-01");
    await dialog.updateComplete;
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true);
    const choice = (decision: string) =>
      el.shadowRoot!.querySelector("wt-unsaved-changes")!.dispatchEvent(
        new CustomEvent("wt-unsaved-choice", {
          detail: { decision },
          bubbles: true,
          composed: true,
        }),
      );
    choice("keep");
    await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBeFalsy();
    expect(dialog.open).toBe(true);
    expect(field.value).toBe("2020-01-01");
    history.back();
    await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBe(true);
    choice("keep");
    await expect.poll(() => el.shadowRoot!.querySelector("wt-unsaved-changes")?.open).toBeFalsy();
    expect(location.pathname).toBe(mode === "own" ? "/my-hours" : "/hours");
    expect(field.value).toBe("2020-01-01");
    el.remove();
    await dialog.updateComplete;
    expect(dialog.open).toBe(false);
  },
);
