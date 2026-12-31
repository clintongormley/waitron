import type { AttendanceInbox, CorrectionItem } from "@waitron/dashboard-modules";
import type { AttendanceExportDialog } from "./widgets/attendance-export-dialog.js";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { navigationGuardFor } from "@waitron/ui";
import { createRequest, LiveData } from "@waitron/dashboard-kit";
import { cleanupWidgets, mountWidget } from "./widgets/test-helpers.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import type { DashboardApi } from "./api/client.js";
import type { DashboardApp } from "./dashboard-app.js";
import "./dashboard-app.js";
import {
  change,
  deferred,
  expectDecisionFooter,
  managerHours,
} from "../test/manager-hours-fixtures.js";
import { hoursView } from "../test/hours-fixtures.js";
import { attendanceEntry, attendanceItem, attendancePrompt } from "../test/attendance-fixtures.js";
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
const finishedDayAddress = "/approvals/person/worker/day/2026-01-05";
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

function dateAfter(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function ownInbox(prompts: AttendanceInbox["prompts"] = [], items: CorrectionItem[] = []) {
  return { personId: "boss", revision: "r", prompts, items, timeZone: "Europe/Madrid" };
}

/** The period asked for; only 5 January 2026 has times. */
function ownHours(path: string) {
  const { searchParams } = new URL(path, location.origin);
  const kind = searchParams.get("kind") as "week" | "month";
  const asked = searchParams.get("date");
  const date = asked ?? "2026-01-05";
  const weekday = (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
  const start = kind === "week" ? dateAfter(date, -weekday) : `${date.slice(0, 7)}-01`;
  const end = kind === "week" ? dateAfter(start, 7) : `${dateAfter(start, 31).slice(0, 7)}-01`;
  const worked = hoursView({ personId: "boss" });
  return {
    ...worked,
    selection: { kind, ...(asked !== null && { date: asked }) },
    period: { start, end },
    days:
      start <= "2026-01-05" && end > "2026-01-05"
        ? worked.days
        : [{ date: start, sessions: [], workedMinutes: 0 }],
  };
}

function ownDay(path: string, items: CorrectionItem[] = []) {
  const date = new URL(path, location.origin).searchParams.get("date");
  const { record } = hoursView({ personId: "boss" });
  const [out] = record.entries;
  const clockIn = attendanceEntry({
    personId: "boss",
    entryId: "clock-in",
    entryKind: "in",
    eventAt: "2026-01-05T09:00:00.000Z",
    offsetMinutes: 60,
    extension: null,
  });
  return {
    personId: "boss",
    date,
    timeZone: "Europe/Madrid",
    revision: "day-r",
    record:
      date === "2026-01-05"
        ? { ...record, entries: [{ ...out!, entry: clockIn }, out!] }
        : { entries: [], sessions: [], closures: [], closedPeriodImpacts: [] },
    items,
  };
}

async function mount(
  modules: string[],
  permissions: string[],
  role = "supervisor",
  initialPath = "/",
  finishedDays: (typeof finishedDay)[] = [],
  dayRead?: Promise<void> | (() => Response | undefined),
  queueItem?: CorrectionItem,
  {
    listPendingAbsences = vi.fn().mockResolvedValue([]),
    viewerId = "boss",
    earlier = true,
    businessDay,
    commandReply,
    dayApprovalReply,
    own,
  }: {
    listPendingAbsences?: DashboardApi["listPendingAbsences"];
    viewerId?: string;
    earlier?: boolean;
    businessDay?: string;
    commandReply?: Promise<void>;
    dayApprovalReply?: Promise<void>;
    own?: (path: string, method: string) => Promise<unknown> | undefined;
  } = {},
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
    listPendingSwaps: vi.fn().mockResolvedValue([]),
    listPendingAbsences,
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
      const ownReply = own?.(path, init.method ?? "GET");
      if (ownReply) {
        const value = await ownReply;
        return value instanceof Response ? value : Response.json(value);
      }
      if (path.endsWith("/attendance/approve-days") && init.method === "POST") {
        await dayApprovalReply;
        return new Response(null, { status: 204 });
      }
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
      if (path.endsWith("/me/attendance/inbox")) return Response.json(ownInbox());
      if (path.includes("/me/attendance/hours?")) return Response.json(ownHours(path));
      if (path.endsWith("/lookups"))
        return Response.json({
          viewer: { personId: viewerId, canSelfApprove: false },
          people: [{ personId: "worker", displayName: "Ana" }],
        });
      if (path.includes("/me/attendance/day?")) return Response.json(ownDay(path));
      if (path.includes("/me/attendance/totals?")) return Response.json({ runs: [] });
      if (path.includes("/attendance/totals/")) return Response.json({ runs: [] });
      if (path.includes("/attendance/totals"))
        return Response.json({ today: "2025-12-31", people: [] });
      if (path.includes("/attendance/hours?"))
        return Response.json({
          ...managerHours(),
          ...(businessDay && { businessDay }),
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
          approval: dayApprovalReply && { status: "pending", digest: finishedDay.digest },
          items: dayApprovalReply
            ? []
            : queueItem
              ? !earlier
                ? [queueItem]
                : [{ ...queueItem, id: "earlier-request", status: "waiting-manager" }, queueItem]
              : initialPath.startsWith("/hours") &&
                  initialPath !== "/hours" &&
                  personId === "worker"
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
  const nav = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-approvals]");
  expect(nav).not.toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=nav-time-corrections]")).toBeNull();
  const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
  if (team.getAttribute("aria-expanded") === "false") await userEvent.click(team);
  await userEvent.click(nav!);
  expect(el.shadowRoot!.querySelector("dashboard-approvals-screen")).toBeNull();
  const screen = el.shadowRoot!.querySelector("dashboard-hours-approval-screen")!;
  await expect.poll(() => screen.shadowRoot?.textContent).toContain("Approvals");
  await expect.poll(() => requests.some((path) => path.endsWith("/attendance/queue"))).toBe(true);
});
it.each([
  [[], ["workforce.correct"]],
  [["workforce"], []],
])(
  "hides corrections when the module or permission is absent: %j / %j",
  async (modules, permissions) => {
    const { el, requests } = await mount(modules, permissions, "supervisor", finishedDayAddress);
    expect(el.shadowRoot!.querySelector("[data-test=nav-approvals]")).toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-hours-approval-screen")).toBeNull();
    expect(requests).toEqual([]);
  },
);
it.each([
  { modules: [], permissions: ["schedule.manage", "workforce.correct"], hours: false },
  { modules: ["workforce"], permissions: ["schedule.manage"], hours: false },
  { modules: ["workforce"], permissions: ["schedule.manage", "workforce.correct"], hours: true },
])(
  "opens schedule approvals with $permissions and modules $modules",
  async ({ modules, permissions, hours }) => {
    const { el, requests } = await mount(
      modules,
      permissions,
      "staff",
      "/approvals",
      [finishedDay],
      undefined,
      requestItem,
    );
    expect(el.shadowRoot!.querySelector("[data-test=nav-approvals]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("dashboard-approvals-screen")).not.toBeNull();
    expect(!!el.shadowRoot!.querySelector("dashboard-hours-approval-screen")).toBe(hours);
    const schedule = el.shadowRoot!.querySelector("dashboard-approvals-screen")!;
    const titles = [schedule.shadowRoot!, ...(hours ? [approvalScreen(el)] : [])].flatMap(
      (root) => [...root.querySelectorAll("h1")],
    );
    expect(titles.map((title) => title.textContent)).toEqual(["Approvals"]);
    if (hours) {
      const queue = approvalScreen(el).querySelector("workforce-hours-approval-queue")!;
      expect(
        queue
          .shadowRoot!.querySelector<HTMLSlotElement>("slot[name=schedule]")
          ?.assignedElements({ flatten: true }),
      ).toContain(schedule);
      await expect.poll(() => requests.some((p) => p.endsWith("/attendance/queue"))).toBe(true);
      await expect.poll(() => schedule.empty).toBe(true);
      const view = queue.shadowRoot!;
      await expect.poll(() => view.querySelector("article")).not.toBeNull();
      const bounds = (selector: string) => view.querySelector(selector)!.getBoundingClientRect();
      expect(bounds("[data-finished-days]").top - bounds("article").bottom).toBe(24);
    } else {
      expect(requests).toEqual([]);
    }
  },
);

it("shows one loading notice while both lists are waiting", async () => {
  const wait = deferred<unknown>();
  const { el } = await mount(
    ["workforce"],
    ["schedule.manage", "workforce.correct"],
    "staff",
    "/approvals",
    [],
    undefined,
    undefined,
    {
      listPendingAbsences: vi.fn().mockReturnValue(wait.promise),
      own: (path) => (path.endsWith("/queue") ? wait.promise : undefined),
    },
  );
  const queue = approvalScreen(el).querySelector("workforce-hours-approval-queue")!.shadowRoot!;
  const schedule = el.shadowRoot!.querySelector("dashboard-approvals-screen")!.shadowRoot!;
  await expect.poll(() => queue.querySelector(".first-content-read")).not.toBeNull();
  expect(schedule.querySelector("[data-test=approvals-loading]")).toBeNull();
});

it("holds schedule decisions until a pending hours command finishes", async () => {
  const wait = deferred<void>();
  const { el, requests } = await mount(
    ["workforce"],
    ["schedule.manage", "workforce.correct"],
    "staff",
    "/approvals",
    [],
    undefined,
    requestItem,
    {
      listPendingAbsences: vi.fn().mockResolvedValue([
        {
          id: "ab1",
          displayName: "Ana",
          kind: "holiday",
          startsOn: "2026-03-02",
          endsOn: "2026-03-04",
          preview: { remove: [], keep: [] },
        },
      ]),
      commandReply: wait.promise,
    },
  );
  const queue = approvalScreen(el).querySelector("workforce-hours-approval-queue")!.shadowRoot!;
  const schedule = el.shadowRoot!.querySelector("dashboard-approvals-screen")!.shadowRoot!;
  await expect.poll(() => queue.querySelector("[data-approve-request]")).not.toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 850));
  queue.querySelector<HTMLElement>("[data-approve-request]")!.click();
  await expect.poll(() => requests.some((path) => path.endsWith("/commands"))).toBe(true);
  const approve = schedule.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "[data-test=approve-absence-ab1]",
  )!;
  const api = el.shadowRoot!.querySelector("dashboard-approvals-screen")!.api;
  api.decideAbsence = vi.fn().mockRejectedValue({ code: "absence.not_found" });
  try {
    expect(approve.disabled).toBe(false);
    approve.click();
    expect(api.decideAbsence).not.toHaveBeenCalled();
  } finally {
    wait.resolve();
  }
  await expect
    .poll(() => el.shadowRoot!.querySelector("dashboard-approvals-screen")!.busy)
    .toBe(false);
  approve.click();
  expect(api.decideAbsence).toHaveBeenCalledOnce();
});

it("keeps the first decision visible on the combined page when Absences disappears", async () => {
  const { el } = await mount(
    ["workforce"],
    ["schedule.manage", "workforce.correct"],
    "staff",
    "/approvals",
    [],
    undefined,
    requestItem,
    {
      listPendingAbsences: vi.fn().mockResolvedValue([
        {
          id: "ab1",
          displayName: "Ana",
          kind: "holiday",
          startsOn: "2026-03-02",
          endsOn: "2026-03-04",
          preview: { remove: [], keep: [] },
        },
      ]),
    },
  );
  const schedule = el.shadowRoot!.querySelector("dashboard-approvals-screen")!;
  schedule.api.decideAbsence = vi.fn().mockRejectedValue({
    code: "absence.not_found",
    params: { displayName: "Jo Lee", decision: "rejected" },
  });
  const root = approvalScreen(el);
  const approve = () =>
    schedule.shadowRoot!.querySelector<HTMLElement>("[data-test=approve-absence-ab1]");
  await expect.poll(approve).not.toBeNull();
  Object.assign(root.host, { hoursWarning: "Marta already declined" });
  await expect.poll(() => root.querySelector("wt-banner")?.message).toContain("Marta");
  approve()!.click();
  await expect.poll(() => schedule.hidden).toBe(true);
  const banner = root.querySelector("wt-banner")!;
  expect(banner?.tone).toBe("warning");
  expect(banner.message).toContain("Jo Lee");
  expect(root.activeElement).toBe(root.querySelector("h1"));
  banner.dispatchEvent(new CustomEvent("wt-close"));
  await expect.poll(() => root.querySelector("wt-banner")?.message).toContain("Marta");
  banner.dispatchEvent(new CustomEvent("wt-close"));
  await expect.poll(() => root.querySelector("wt-banner")).toBeNull();
});

it("shows one outage across hours and absences and one empty card after both recover", async () => {
  const listPendingAbsences = vi
    .fn()
    .mockRejectedValueOnce({ code: "connection.failed" })
    .mockResolvedValue([]);
  let attempts = 0;
  const { el, requests } = await mount(
    ["workforce"],
    ["schedule.manage", "workforce.correct"],
    "staff",
    "/approvals",
    [],
    undefined,
    undefined,
    {
      listPendingAbsences,
      own: (path) =>
        path.endsWith("/queue") && ++attempts === 1
          ? Promise.reject(new TypeError("Failed to fetch"))
          : undefined,
    },
  );
  const schedule = el.shadowRoot!.querySelector("dashboard-approvals-screen")!;
  const queue = approvalScreen(el).querySelector("workforce-hours-approval-queue")!;
  const sections = (selector: string) =>
    [queue, schedule, el.shadowRoot!.querySelector("dashboard-hours-approval-screen")!].flatMap(
      (part) => [...part.shadowRoot!.querySelectorAll<HTMLElement>(selector)],
    );
  await expect.poll(() => queue.readUnreachable).toBe(true);
  await expect.poll(() => listPendingAbsences.mock.calls.length).toBe(1);
  await schedule.updateComplete;
  expect(sections("[data-first-read-retry]")).toHaveLength(1);
  expect(sections("h2, .empty-read-message")).toHaveLength(0);
  await userEvent.click(sections("[data-first-read-retry]")[0]!);
  await expect
    .poll(() => sections("wt-card .empty-read-message").map((node) => node.textContent))
    .toEqual(["Nothing to approve."]);
  expect(sections("h2, [data-first-read-retry]")).toHaveLength(0);
  expect(listPendingAbsences).toHaveBeenCalledTimes(2);
  expect(attempts).toBe(2);
  expect(requests.filter((path) => path.endsWith("/lookups"))).toHaveLength(1);
});

it("keeps Approve all available when only absences cannot reach the box", async () => {
  const { el, requests } = await mount(
    ["workforce"],
    ["schedule.manage", "workforce.correct"],
    "staff",
    "/approvals",
    [finishedDay],
    undefined,
    undefined,
    {
      listPendingAbsences: vi
        .fn()
        .mockRejectedValueOnce({ code: "connection.failed" })
        .mockResolvedValue([]),
    },
  );
  const root = approvalScreen(el);
  const queue = root.querySelector("workforce-hours-approval-queue")!.shadowRoot!;
  const retry = () =>
    root.querySelector<HTMLElement>("[data-first-read-retry]") ??
    queue.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  await expect.poll(() => queue.querySelector("wt-button[data-approve-all]")).not.toBeNull();
  expect(
    queue.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-approve-all]")!.disabled,
  ).toBe(false);
  await userEvent.click(retry()!);
  await expect.poll(retry).toBeNull();
  expect(requests.filter((path) => path.endsWith("/queue"))).toHaveLength(1);
});

it("locks all decisions while approving leave and protects the finished day that moves up", async () => {
  const { el } = await mount(
    ["workforce"],
    ["schedule.manage", "workforce.correct"],
    "staff",
    "/approvals",
    [finishedDay],
    undefined,
    undefined,
    {
      listPendingAbsences: vi
        .fn()
        .mockResolvedValueOnce([
          {
            id: "ab1",
            displayName: "Ana",
            kind: "holiday",
            startsOn: "2026-03-02",
            endsOn: "2026-03-04",
            preview: { remove: [], keep: [] },
          },
        ])
        .mockResolvedValue([]),
    },
  );
  const schedule = el.shadowRoot!.querySelector("dashboard-approvals-screen")!;
  const queue = approvalScreen(el).querySelector("workforce-hours-approval-queue")!.shadowRoot!;
  const pending = deferred<void>();
  schedule.api.decideAbsence = vi.fn().mockReturnValue(pending.promise);
  const approve = () =>
    schedule.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>(
      "[data-test=approve-absence-ab1]",
    );
  await expect.poll(approve).not.toBeNull();
  await expect.poll(() => queue.querySelector("[data-approve-all]")).not.toBeNull();
  approve()!.focus();
  approve()!.click();
  await schedule.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(approve()!.loading).toBe(true);
  expect(schedule.shadowRoot!.activeElement).toBe(approve());
  const all = queue.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-approve-all]")!;
  expect(all.disabled).toBe(false);
  const approveDays = vi.fn();
  queue.host.addEventListener("hours-approval-approve-days", approveDays);
  all.click();
  expect(approveDays).not.toHaveBeenCalled();
  pending.resolve();
  await expect.poll(approve).toBeNull();
  expect(approvalScreen(el).querySelector("wt-toast")?.message).toContain("Absence approved: Ana");
  expect(queue.activeElement).toBe(queue.querySelector(".day-facts strong"));
  const edit = vi.fn();
  queue.host.addEventListener("hours-approval-edit", edit, { capture: true });
  queue.querySelector<HTMLElement>("[data-edit-day]")!.click();
  expect(edit).not.toHaveBeenCalled();
  await new Promise((resolve) => setTimeout(resolve, 850));
  queue.querySelector<HTMLElement>("[data-edit-day]")!.click();
  expect(edit).toHaveBeenCalledOnce();
});

it("keeps the hours empty message off the page when an absence is waiting", async () => {
  const { el } = await mount(
    ["workforce"],
    ["schedule.manage", "workforce.correct"],
    "staff",
    "/approvals",
    [],
    undefined,
    undefined,
    {
      listPendingAbsences: vi.fn().mockResolvedValue([
        {
          id: "ab1",
          displayName: "Ana",
          kind: "holiday",
          startsOn: "2026-03-02",
          endsOn: "2026-03-04",
          preview: { remove: [], keep: [] },
        },
      ]),
    },
  );
  const schedule = el.shadowRoot!.querySelector("dashboard-approvals-screen")!;
  const queue = approvalScreen(el).querySelector("workforce-hours-approval-queue")!;
  await expect
    .poll(() => schedule.shadowRoot!.querySelector("[data-test=absence-ab1]"))
    .not.toBeNull();
  await expect.poll(() => queue.queue).not.toBeNull();
  expect(queue.shadowRoot!.querySelector("h2, .empty-read-message")).toBeNull();
});

function approvalScreen(app: DashboardApp) {
  return app.shadowRoot!.querySelector("dashboard-hours-approval-screen")!.shadowRoot!;
}

function managerWindow(root: ShadowRoot) {
  return root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
}

function hoursScreen(app: DashboardApp) {
  return app.shadowRoot!.querySelector("dashboard-attendance-corrections-screen")!.shadowRoot!;
}

it("opens a former report bookmark in Hours for a supervisor", async () => {
  const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", "/planned-actual");
  expect(location.pathname).toBe("/hours");
  await expect.poll(() => hoursScreen(el).querySelector("workforce-hours-view")).not.toBeNull();
});

it("opens only Totals from a former report bookmark with scheduling access alone", async () => {
  const { el, requests } = await mount(
    ["workforce"],
    ["schedule.manage"],
    "supervisor",
    "/planned-actual",
  );
  expect(location.pathname).toBe("/hours");
  await expect.poll(() => hoursScreen(el).querySelector("wt-data-table")).not.toBeNull();
  expect(hoursScreen(el).querySelector("wt-tabs, [data-export], workforce-hours-view")).toBeNull();
  expect(requests).toEqual(["/management-api/attendance/totals"]);
  expect(hoursScreen(el).querySelector("[data-hours-period]")?.textContent).toContain(
    "December 2025",
  );
});

it.each(["one person", "Everyone"])(
  "opens an Hours link from the %s with one Back step",
  async (source) => {
    const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", "/hours");
    const root = hoursScreen(el);
    await expect.poll(() => root.querySelector("workforce-hours-view")).not.toBeNull();
    if (source === "one person") {
      await change(root, "attendancePerson", "worker");
      await expect.poll(() => location.pathname).toBe("/hours/person/worker");
    }
    const list = root.querySelector("workforce-hours-view")!.shadowRoot!;
    const host = list.querySelector<HTMLElement>('[data-target="worker"][data-day="2026-01-05"]')!;
    const link = page.elementLocator(host);
    await expect.element(link, { timeout: 2000 }).toHaveAttribute("href", hoursDayAddress);
    host.focus();
    expect(list.activeElement).toBe(host);
    const push = vi.spyOn(history, "pushState");
    onTestFinished(() => push.mockRestore());
    await link.click();
    await expect
      .poll(() => managerWindow(root)?.querySelector("wt-dialog")?.heading ?? "")
      .toContain("5 Jan");
    expect(push.mock.calls.map(([, , address]) => address)).toEqual([
      new URL(hoursDayAddress, location.origin).href,
    ]);
    history.back();
    await expect.poll(() => root.querySelector("workforce-hours-day-dialog")).toBeNull();
    await expect.poll(() => list.activeElement === host).toBe(true);
    expect(location.pathname).toBe(source === "one person" ? "/hours/person/worker" : "/hours");
    expect(root.querySelector('[name="attendancePerson"]')).toHaveProperty(
      "value",
      source === "one person" ? "worker" : "",
    );
    expect(root.querySelector("[name=attendanceDay], [data-open-day]")).toBeNull();
  },
);

it("opens a day without a shift and returns to the selected person and month", async () => {
  const saved = "/hours/month/2026-01/person/retained";
  const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", saved);
  const root = hoursScreen(el);
  const row = () =>
    root
      .querySelector("workforce-hours-view")
      ?.shadowRoot?.querySelector('[data-target="retained"][data-day="2026-01-05"]');
  await expect.poll(() => row()?.textContent).toContain("No shift");
  expect(row()?.getAttribute("href")).toBe(saved + "/day/2026-01-05");
  root.querySelector("workforce-hours-view")!.style.marginBlockStart = "1500px";
  const initialTop = row()!.getBoundingClientRect().top;
  row()!.scrollIntoView({ block: "center" });
  const top = row()!.getBoundingClientRect().top;
  expect(top).toBeLessThan(initialTop);
  for (const action of ["Back", "Close", "Edit"]) {
    await userEvent.click(row()!);
    await expect.poll(() => managerWindow(root)?.querySelector("[data-edit-day]")).toBeTruthy();
    expect(location.pathname).toBe(saved + "/day/2026-01-05");
    if (action === "Edit") {
      await userEvent.click(managerWindow(root)!.querySelector("[data-edit-day]")!);
      await expect.poll(() => approvalEditor(root).open).toBe(true);
      history.back();
      await expect.poll(() => approvalEditor(root).open).toBe(false);
    }
    if (action === "Back") history.back();
    else await userEvent.click(managerWindow(root)!.querySelector('wt-button[slot="cancel"]')!);
    await expect.poll(() => location.pathname).toBe(saved);
    expect(managerWindow(root)).toBeUndefined();
    expect(row()?.textContent).toContain("No shift");
    await expect
      .poll(() => root.querySelector("workforce-hours-view")?.shadowRoot?.activeElement === row())
      .toBe(true);
    expect(row()!.getBoundingClientRect().top).toBeCloseTo(top, 0);
  }
});

it("restores Only differences on Back without losing the Hours month", async () => {
  const month = "/hours/month/2026-01";
  const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", month);
  const toggle = page
    .elementLocator(hoursScreen(el).host)
    .getByRole("switch", { name: "Only differences" });
  await expect.element(toggle, { timeout: 2000 }).toBeChecked();
  await toggle.click();
  await expect.poll(() => location.pathname).toBe(month + "/view/all");
  await expect.element(toggle).not.toBeChecked();
  history.back();
  await expect.poll(() => location.pathname).toBe(month);
  await expect.element(toggle).toBeChecked();
});

it("opens the closing month from the reminder on the first Hours read", async () => {
  const { requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/hours/month/2026-01",
  );
  await expect
    .poll(() => requests.find((url) => url.startsWith("/management-api/attendance/hours?")))
    .toBe("/management-api/attendance/hours?kind=pay-period&date=2026-01-01");
  expect(location.pathname).toBe("/hours/month/2026-01");
});

it("keeps the pay period in the address and returns to the reminder month on Back", async () => {
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/hours/month/2026-01",
  );
  const root = hoursScreen(el);
  const lastRead = () => requests.filter((url) => url.includes("/attendance/hours?")).at(-1);
  const read = "/management-api/attendance/hours?kind=pay-period&date=";
  await expect
    .poll(() => root.querySelector("[data-hours-period]")?.textContent?.trim())
    .toBe("January 2026");
  await userEvent.click(root.querySelector<HTMLElement>('[data-step="previous"]')!);
  await expect.poll(lastRead).toBe(read + "2025-12-31");
  expect(location.pathname).toBe("/hours/period/2025-12-31");
  history.back();
  await expect.poll(lastRead).toBe(read + "2026-01-01");
  expect(location.pathname).toBe("/hours/month/2026-01");
});

it("restores the Hours person and month on Back and prefills Export", async () => {
  const saved = "/hours/month/2026-01/person/retained";
  const { el } = await mount(
    ["workforce", "workforce-es"],
    ["workforce.correct", "report.export"],
    "manager",
    saved,
  );
  const root = hoursScreen(el);
  const person = () => root.querySelector('[name="attendancePerson"]');
  await expect.poll(person).toHaveProperty("value", "retained");
  await change(root, "attendancePerson", "worker");
  await expect.poll(() => location.pathname).toBe("/hours/month/2026-01/person/worker");
  history.back();
  await expect.poll(person).toHaveProperty("value", "retained");
  expect(location.pathname).toBe(saved);
  await userEvent.click(root.querySelector<HTMLElement>('[data-step="previous"]')!);
  await expect.poll(() => location.pathname).toBe("/hours/period/2025-12-31/person/retained");
  history.back();
  await expect.poll(() => location.pathname).toBe(saved);
  await expect.poll(() => root.querySelector("[data-export]")).toHaveProperty("disabled", false);
  await userEvent.click(root.querySelector("[data-export]")!);
  const dialog = root.querySelector("dashboard-attendance-export-dialog")!.shadowRoot!;
  await expect
    .poll(() => dialog.querySelector('[name="exportPerson"]'))
    .toHaveProperty("value", "retained");
  expect(dialog.querySelector('[name="exportFrom"]')).toHaveProperty("value", "2026-01-01");
  expect(dialog.querySelector('[name="exportTo"]')).toHaveProperty("value", "2026-01-31");
});

it("uses the saved Hours day to choose the pay period on first load", async () => {
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/hours/person/worker/day/2025-11-17",
  );
  const root = hoursScreen(el);
  await expect
    .poll(() => managerWindow(root)?.querySelector("wt-dialog")?.heading ?? "")
    .toContain("17 Nov 2025");
  expect(requests).toContain("/management-api/attendance/hours?kind=pay-period&date=2025-11-17");
});

it.each(["day/2026-01-05", "request/request", "person/gone/day/2026-01-05"])(
  "clears an invalid Hours %s while retaining the period and switch",
  async (suffix) => {
    const { el } = await mount(
      ["workforce"],
      ["workforce.correct"],
      "supervisor",
      "/hours/month/2026-01/" + suffix + "/view/all",
    );
    await expect.poll(() => hoursScreen(el).querySelector("wt-banner")).toBeTruthy();
    expect(location.pathname).toBe("/hours/month/2026-01/view/all");
  },
);

it("reads the linked day’s period on Forward before offering a decision on leave", async () => {
  let hold = "";
  let reply = deferred<void>();
  onTestFinished(() => reply.resolve());
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/hours",
    [],
    undefined,
    undefined,
    {
      dayApprovalReply: Promise.resolve(),
      own: (path) => {
        if (!path.includes("/attendance/hours?")) return;
        const data = managerHours();
        if (path.includes("date=2026-01-05"))
          data.people[0]!.hours.days[0]!.leave = { kind: "holiday", status: "requested" };
        else data.period = { start: "2026-02-01", end: "2026-03-01" };
        if (data.period.start === hold) return reply.promise.then(() => data);
        return Promise.resolve(data);
      },
    },
  );
  const root = hoursScreen(el);
  const title = () => root.querySelector("[data-hours-period]")?.textContent;
  await expect.poll(title).toContain("February");
  await navigationGuardFor(window)!.write(new URL(hoursDayAddress, location.origin));
  const windowForDay = () => managerWindow(root)?.querySelector("wt-dialog");
  await expect.poll(windowForDay).toBeTruthy();
  for (hold of ["", "2026-02-01"]) {
    history.back();
    await expect.poll(windowForDay).toBeFalsy();
    history.forward();
    await expect.poll(() => location.pathname).toBe(hoursDayAddress);
    if (hold) reply.resolve();
    await expect.poll(windowForDay).toBeTruthy();
    expect(managerWindow(root)?.querySelector('[href="/approvals"]')).toBeTruthy();
    expect(managerWindow(root)?.querySelector("[data-approve-day]")).toBeNull();
  }
  history.back();
  await expect.poll(title).toContain("February");
  hold = "2026-01-01";
  reply = deferred<void>();
  history.forward();
  await expect.poll(() => location.pathname).toBe(hoursDayAddress);
  history.back();
  await expect.poll(() => location.pathname).toBe("/hours");
  reply.resolve();
  await expect.poll(title).toContain("February");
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
  expect(location.pathname).toBe("/hours/period/2026-01-05");
  expect(requests).toContain("/management-api/attendance/day?personId=worker&date=2026-01-05");
  expect(root.querySelector("[data-first-read-retry]")).toBeNull();
  await userEvent.click(
    banner.shadowRoot!.querySelector("wt-icon-button")!.shadowRoot!.querySelector("button")!,
  );
  await expect.poll(() => root.querySelector("wt-banner")).toBeNull();
  expect(record.getBoundingClientRect().top).toBe(recordTop);
});

it.each([
  ["/hours/person/worker", hoursDayAddress, "/hours/person/retained/day/2026-01-05"],
  ["/hours/month/2026-01/person/retained", "/hours/period/2025-12-31/person/retained", "/hours"],
])(
  "protects the export draft when changing person from %s",
  async (start, samePerson, destination) => {
    const { el } = await mount(
      ["workforce", "workforce-es"],
      ["workforce.correct", "report.export"],
      "manager",
      start,
    );
    const root = hoursScreen(el);
    await expect.poll(() => root.querySelector("[data-export]")).not.toBeNull();
    await userEvent.click(root.querySelector("[data-export]")!);
    const dialog = root.querySelector<AttendanceExportDialog>(
      "dashboard-attendance-export-dialog",
    )!;
    await expect.poll(() => dialog.shadowRoot!.querySelector('[name="exportFrom"]')).not.toBeNull();
    await change(dialog.shadowRoot!, "exportFrom", "2020-01-01");
    await dialog.updateComplete;
    const guard = navigationGuardFor(window)!;
    const question = el.shadowRoot!.querySelector("wt-unsaved-changes")!;
    void guard.write(new URL(samePerson, location.origin));
    await expect.poll(() => location.pathname).toBe(samePerson);
    expect(question.open).toBe(false);
    const navigation = guard.write(new URL(destination, location.origin));
    await expect.poll(() => question.open).toBe(true);
    expect(location.pathname).toBe(samePerson);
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
    expect(root.querySelector('[name="attendancePerson"]')).toHaveProperty(
      "value",
      destination === "/hours" ? "" : "retained",
    );
  },
);

it("keeps the Venue settings link when opening an Hours day and protects an Edit draft on Back", async () => {
  const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", "/hours");
  const root = hoursScreen(el);
  const link = () => root.querySelector("[data-month-close] wt-button")?.getAttribute("href");
  await expect.poll(link).toBe("/venue-settings/view/venue");
  await change(root, "attendancePerson", "worker");
  await expect.poll(() => location.pathname).toBe("/hours/person/worker");
  await userEvent.click(
    root
      .querySelector("workforce-hours-view")!
      .shadowRoot!.querySelector('[data-day="2026-01-05"]')!,
  );
  await expect.poll(() => location.pathname).toBe(hoursDayAddress);
  expect(link()).toBe("/venue-settings/view/venue");
  await expect.poll(() => managerWindow(root)!.querySelector("[data-edit-day]")).not.toBeNull();
  const editButton = managerWindow(root)!.querySelector("[data-edit-day]")!;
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
  expect(root.querySelector("workforce-hours-day-dialog")).not.toBeNull();
  await expect
    .poll(() => managerWindow(root)?.activeElement)
    .toBe(managerWindow(root)!.querySelector("[data-edit-day]"));
  expect(link()).toBe("/venue-settings/view/venue");
});

it("keeps the day closed on Back after saving from Hours", async () => {
  const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", "/hours");
  const root = hoursScreen(el);
  await expect
    .poll(() => root.querySelector("[data-month-close] wt-button")?.getAttribute("href"))
    .toBe("/venue-settings/view/venue");
  await userEvent.click(
    root
      .querySelector("workforce-hours-view")!
      .shadowRoot!.querySelector('[data-day="2026-01-05"]')!,
  );
  await expect.poll(() => managerWindow(root)?.querySelector("[data-edit-day]")).toBeTruthy();
  await userEvent.click(managerWindow(root)!.querySelector("[data-edit-day]")!);
  const editor = approvalEditor(root);
  await expect.poll(() => editor.open).toBe(true);
  await change(editor.shadowRoot!, "attendanceTime0", "19:30");
  await page.elementLocator(editor).getByRole("textbox", { name: "Why" }).fill("Worked later");
  await userEvent.click(editor.shadowRoot!.querySelector("[data-save]")!);
  await expect.poll(() => location.pathname).toBe("/hours");
  const popped = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );
  history.back();
  await popped;
  expect(location.pathname).toBe("/hours");
  expect(managerWindow(root)).toBeFalsy();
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
  expect(root.querySelector("workforce-hours-day-dialog")).toBeNull();
});

const savedList = "/hours/period/2026-01-05/person/worker";
const savedDay = savedList + "/day/2026-01-05";

it("shows the decision in view when returning to the same Hours day from request details", async () => {
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    hoursRequestAddress,
  );
  const root = hoursScreen(el);
  await expect.poll(() => managerWindow(root)?.querySelector("[data-waiting]")).toBeTruthy();
  const record = root.querySelector("workforce-hours-view")!;
  record.style.minHeight = "3000px";
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe(savedList);
  await page.elementLocator(record.shadowRoot!.querySelector('[data-day="2026-01-05"]')!).click();
  await expect.poll(() => location.pathname).toBe(savedDay);
  await expect
    .poll(
      () =>
        managerWindow(root)!.querySelector('[href="/approvals"]')!.getBoundingClientRect().bottom,
    )
    .toBeLessThanOrEqual(innerHeight);
});

it("retries a saved Hours day and opens the correction from its row", async () => {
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
    undefined,
    { businessDay: "2026-02-05" },
  );
  const root = hoursScreen(el);
  const retry = () => root.querySelector("[data-read-error] [data-first-read-retry]");
  await expect.poll(retry).not.toBeNull();
  expect(location.pathname).toBe(hoursDayAddress);
  offline = false;
  await userEvent.click(retry()!);
  await expect.poll(() => managerWindow(root)?.querySelector("[data-waiting]")).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => location.pathname).toBe(savedList);
  const list = root.querySelector("workforce-hours-view")!.shadowRoot!;
  const details = page.elementLocator(
    list.querySelector('[data-target="worker"][data-day="2026-01-05"]')!,
  );
  await expect.element(details, { timeout: 2000 }).toHaveAttribute("href", savedDay);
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
  expect(location.pathname).toBe(savedList);
  await details.click();
  await expect.poll(() => managerWindow(root)?.querySelector("[data-waiting]")).toBeTruthy();
  expect(location.pathname).toBe(savedDay);
  history.back();
  await expect.poll(() => managerWindow(root)).toBeUndefined();
  expect(location.pathname).toBe(savedList);
  await details.click();
  await expect.poll(() => location.pathname).toBe(savedDay);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => managerWindow(root)).toBeUndefined();
  await userEvent.click(root.querySelector('[data-step="next"]')!);
  await expect.poll(() => root.querySelector("[data-day], workforce-hours-day-dialog")).toBeNull();
  expect(location.pathname).toBe("/hours/period/2026-02-01/person/worker");
});

it.each([
  { screen: "Hours", address: hoursRequestAddress },
  { screen: "Approvals", address: approvalRequestAddress },
  {
    screen: "old To approve link",
    address: "/time-corrections/person/worker/day/2026-01-05/request/request",
  },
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
    await expect
      .poll(() => managerWindow(root)?.querySelector("[data-waiting]")?.textContent ?? "")
      .toContain(requestItem.reason);
    const day = managerWindow(root)!;
    const approvals = expectDecisionFooter(day, "/approvals");
    const close = day.querySelector('wt-form-actions [slot="cancel"]')!;
    await expect
      .poll(() => approvals.getBoundingClientRect().left)
      .toBeGreaterThan(close.getBoundingClientRect().left);
    expect(root.querySelector("[data-approve], [data-decline], [data-edit-day]")).toBeNull();
    expect(approvalEditor(root).open).toBe(false);
  } else {
    const editor = approvalEditor(approvalScreen(el));
    await expect.poll(() => editor.managerDay?.item?.id).toBe("request");
    expect(location.pathname).toBe(approvalRequestAddress);
    const replace = vi.spyOn(history, "replaceState");
    onTestFinished(() => replace.mockRestore());
    await page.elementLocator(editor).getByRole("button", { name: "Approvals" }).click();
    await expect.poll(() => location.pathname).toBe("/approvals");
    expect(
      replace.mock.calls.map(
        ([, , destination]) => new URL(String(destination), location.origin).pathname,
      ),
    ).not.toContain("/approvals/request/request");
    expect(editor.open).toBe(false);
  }
});

it.each([
  { screen: "Hours", address: `${hoursDayAddress}/request/missing`, remaining: hoursDayAddress },
  { screen: "Approvals", address: approvalRequestAddress, remaining: "/approvals" },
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
  const dialog = root.querySelector("workforce-hours-day-dialog");
  if (hours) {
    expect(dialog?.open).toBe(true);
    const day = dialog!.shadowRoot!;
    expect(day.querySelector("[data-waiting]")?.textContent).toContain("Old pending hours");
    expectDecisionFooter(day, "/approvals");
  } else expect(approvalEditor(root).open).toBe(false);
  await expect
    .element(
      page
        .elementLocator(dialog ?? el)
        .getByRole("alert")
        .filter({ hasText: "This request has changed." }),
    )
    .toBeVisible();
});

it.each([
  { address: hoursEditAddress, itemId: undefined, remaining: savedList },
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
      .poll(() => requests.filter((path) => path.includes("/attendance/hours?")))
      .toHaveLength(2);
    expect(root.querySelector("wt-toast")?.message).toContain("Change sent to Ana");
    expect(managerWindow(root)).toBeFalsy();
  }
  await expect.poll(() => location.pathname).toBe(remaining);
  expect(editor.open).toBe(false);
  if (itemId) {
    expect(managerWindow(root)!.querySelector('[href="/approvals"]')).toBeTruthy();
    await expect
      .poll(() => root.activeElement)
      .toBe(root.querySelector("workforce-hours-day-dialog"));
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
    const dialog = root.querySelector("workforce-hours-day-dialog");
    expect(dialog?.open).toBe(true);
    expect(dialog!.shadowRoot!.querySelector("[data-check-day-response]")).toBeNull();
    await expect
      .element(
        page
          .elementLocator(dialog ?? el)
          .getByRole("alert")
          .filter({ hasText: message }),
        {
          timeout: 2000,
        },
      )
      .toBeVisible();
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
    hoursDayAddress,
    [],
    undefined,
    undefined,
    { dayApprovalReply: approval.promise },
  );
  const root = hoursScreen(el);
  await expect.poll(() => managerWindow(root)?.querySelector("[data-approve-day]")).toBeTruthy();
  await userEvent.click(managerWindow(root)!.querySelector("[data-edit-day]")!);
  const editor = approvalEditor(root);
  await expect.poll(() => editor.open).toBe(true);
  await page.elementLocator(editor).getByRole("button", { name: "Hours", exact: true }).click();
  await expect.poll(() => location.pathname).toBe(hoursDayAddress);
  await userEvent.click(managerWindow(root)!.querySelector("[data-approve-day]")!);
  await expect.poll(() => requests).toContain("/management-api/attendance/approve-days");
  const popped = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );
  history.forward();
  await popped;
  expect(location.pathname).toBe(hoursDayAddress);
  approval.resolve();
  await expect.poll(() => location.pathname).toBe(savedList);
  await userEvent.click(
    root
      .querySelector("workforce-hours-view")!
      .shadowRoot!.querySelector('[data-day="2026-01-05"]')!,
  );
  await expect.poll(() => managerWindow(root)?.querySelector("[data-edit-day]")).toBeTruthy();
  await page
    .elementLocator(managerWindow(root)!.querySelector("[data-edit-day]")!)
    .getByRole("link")
    .click({ timeout: 2000 });
  await expect.poll(() => editor.open).toBe(true);
});

it("keeps Edit while waiting for the worker and restores a saved general Edit", async () => {
  const item: CorrectionItem = { ...requestItem, status: "waiting-worker" };
  const open = (address: string, earlier = false) =>
    mount(["workforce"], ["workforce.correct"], "supervisor", address, [], undefined, item, {
      earlier,
    });
  const { el } = await open(hoursRequestAddress);
  const root = hoursScreen(el);
  const dialog = () => root.querySelector("workforce-hours-day-dialog");
  await expect.poll(() => dialog()?.open).toBe(true);
  const actions = dialog()!.shadowRoot!.querySelectorAll("wt-form-actions wt-button");
  expect([...actions].map((button) => button.textContent?.trim()).sort()).toEqual([
    "Close",
    "Edit",
  ]);
  expect(approvalEditor(root).open).toBe(false);
  cleanupWidgets();
  const mixed = await open(hoursRequestAddress, true);
  const mixedDay = () => managerWindow(hoursScreen(mixed.el));
  await expect.poll(() => mixedDay()?.querySelector("wt-form-actions")).toBeTruthy();
  expectDecisionFooter(mixedDay()!, "/approvals");
  const address = hoursEditAddress;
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
  "opens the Approvals list from an Hours $source and restores it on Back",
  async ({ address, source }) => {
    const approvalsLink = () =>
      managerWindow(hoursScreen(el))?.querySelector('[href="/approvals"]');
    const { el } = await mount(
      ["workforce"],
      ["workforce.correct"],
      "supervisor",
      address,
      [],
      undefined,
      requestItem,
    );
    if (source === "edit") {
      await expect.poll(() => approvalEditor(hoursScreen(el)).open).toBe(true);
      el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-approvals]")!.click();
    } else {
      await expect.poll(approvalsLink).toBeTruthy();
      await userEvent.click(approvalsLink()!);
    }
    await expect.poll(() => location.pathname).toBe("/approvals");
    expect(approvalEditor(approvalScreen(el)).open).toBe(false);
    history.back();
    if (source === "edit") await expect.poll(() => approvalEditor(hoursScreen(el)).open).toBe(true);
    else await expect.poll(approvalsLink).toBeTruthy();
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
  const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", "/approvals", [
    finishedDay,
  ]);
  const root = approvalScreen(el);
  await (await finishedLink(root)).click();
  await expect.poll(() => location.pathname).toBe(finishedDayAddress);
  expect(approvalEditor(root).managerDay?.view).toMatchObject({
    personId: "worker",
    date: "2026-01-05",
  });
  history.back();
  await expect.poll(() => approvalEditor(root).open).toBe(false);
  expect(location.pathname).toBe("/approvals");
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
    .getByRole("button", { name: "Approvals" })
    .click();
  await expect.poll(() => location.pathname).toBe("/approvals");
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
    `/approvals/person/${dayPath}`,
    [finishedDay],
  );
  const root = approvalScreen(el);
  await expect.poll(() => location.pathname).toBe("/approvals");
  await finishedLink(root);
  const alert = page.getByRole("alert").filter({ hasText: message });
  await expect.element(alert).toBeVisible();
  expect(alert.element()).toBe(root.querySelector(".screen wt-banner"));
  const heading = root
    .querySelector("workforce-hours-approval-queue")!
    .shadowRoot!.querySelector("header")!;
  const top = alert.element().getBoundingClientRect().top;
  expect(top).toBeGreaterThanOrEqual(root.querySelector("h1")!.getBoundingClientRect().bottom);
  expect(top).toBeLessThanOrEqual(heading.getBoundingClientRect().top);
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

it("opens the Approvals list without a refusal when leaving a Staff person", async () => {
  const { el } = await mount(
    ["workforce"],
    ["workforce.correct", "person.manage"],
    "supervisor",
    "/staff/person/worker",
    [finishedDay],
  );
  await userEvent.click(el.shadowRoot!.querySelector('[data-test="nav-approvals"]')!);
  const root = approvalScreen(el);
  await finishedLink(root);
  expect(location.pathname).toBe("/approvals");
  expect(root.querySelector("workforce-hours-approval-queue")!.actionError).toBe("");
  expect(root.querySelector('[slot="row-refusal"]')).toBeNull();
});

it("keeps the editor closed when Back leaves a Finished day before its read returns", async () => {
  const read = deferred<void>();
  const { el, requests } = await mount(
    ["workforce"],
    ["workforce.correct"],
    "supervisor",
    "/approvals",
    [finishedDay],
    read.promise,
  );
  const root = approvalScreen(el);
  await navigationGuardFor(window)!.write(new URL(finishedDayAddress, location.origin));
  await expect
    .poll(() => requests)
    .toContain("/management-api/attendance/day?personId=worker&date=2026-01-05");
  history.back();
  await expect.poll(() => location.pathname).toBe("/approvals");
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
    "/approvals",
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
          .getByRole("link", { name: "Edit: Ana, Mon 5 Jan", exact: true })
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
  expect(location.pathname).toBe("/approvals");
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

const ownDayAddress = "/my-hours/day/2026-01-05";
const ownEditAddress = `${ownDayAddress}/edit/times`;

function ownPanel(app: DashboardApp) {
  const panel = app.shadowRoot!.querySelector("dashboard-my-hours-panel")!;
  const root = panel.shadowRoot!;
  return {
    panel,
    root,
    hours: () => root.querySelector("workforce-hours-view")!,
    row: (date = "2026-01-05") =>
      root
        .querySelector("workforce-hours-view")!
        .shadowRoot!.querySelector<HTMLElement>(`[data-day="${date}"]`),
    day: () => root.querySelector("workforce-hours-day-dialog"),
    fix: () =>
      root
        .querySelector("workforce-hours-day-dialog")
        ?.shadowRoot?.querySelector<HTMLElement>("[data-fix-entry]"),
    editor: () => root.querySelector("workforce-attendance-correction-dialog")!,
    questions: () =>
      root.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-questions-dialog]")!,
    cards: () => root.querySelector("workforce-attendance-questions")!,
  };
}

async function mountOwn(
  path = "/my-hours",
  own?: (path: string, method: string) => Promise<unknown> | undefined,
  modules = ["workforce"],
) {
  const { el, requests } = await mount(modules, [], "staff", path, [], undefined, undefined, {
    own,
  });
  return { el, requests, ...ownPanel(el) };
}
type Own = Awaited<ReturnType<typeof mountOwn>>;

async function openOwnDay({ row, day }: Pick<Own, "row" | "day">) {
  await expect.poll(() => row()).toBeTruthy();
  await expect.poll(() => row()!.getAttribute("aria-disabled")).toBeNull();
  await userEvent.click(row()!);
  await expect.poll(() => day()?.view?.date).toBe("2026-01-05");
}

async function openOwnFix({ fix, editor }: Pick<Own, "fix" | "editor">) {
  await expect.poll(fix).toBeTruthy();
  await userEvent.click(fix()!);
  await expect.poll(() => editor().open).toBe(true);
}

async function press(host: Element, name: string) {
  await page.elementLocator(host).getByRole("button", { name, exact: true }).click();
}

/** Resolves once the page has acted on the step, whether or not the address moved. */
async function step(direction: "back" | "forward") {
  const popped = new Promise((resolve) =>
    window.addEventListener("popstate", resolve, { once: true }),
  );
  history[direction]();
  await popped;
}

const ownQuestion = attendancePrompt({ personId: "boss" });
const ownQuestionAddress = `/my-hours/question/${ownQuestion.questionId}`;
const answerInbox = (inbox: ReturnType<typeof ownInbox>) => (path: string) =>
  path.endsWith("/inbox") ? Promise.resolve(inbox) : undefined;

async function openQuestionFix(own: Own) {
  if (!own.questions().open)
    await press(
      await vi.waitUntil(() => own.root.querySelector(".questions-strip")),
      "Check your times",
    );
  await expect.poll(() => own.questions().open).toBe(true);
  await userEvent.click(own.cards().shadowRoot!.querySelector("[data-edit]")!);
}

const readRetry = (host: Element | null) =>
  host?.shadowRoot?.querySelector("[data-first-read-retry]") ?? null;

const ownProposal = attendanceItem({ personId: "boss" });
const proposalInbox = () =>
  ownInbox(
    [
      attendancePrompt({
        id: "proposal-prompt",
        personId: "boss",
        kind: "proposal",
        questionId: null,
        itemId: ownProposal.id,
        businessDay: null,
        day: null,
      }),
    ],
    [ownProposal],
  );

/** Opens and closes a day, so that Forward names it, then opens Check your times. */
async function openQuestionsBeforeOwnDay(own: Own) {
  await openOwnDay(own);
  history.back();
  await expect.poll(own.day).toBeNull();
  await press(own.root.querySelector(".questions-strip")!, "Check your times");
  await expect.poll(() => own.questions().open).toBe(true);
}

async function openDisagree(own: Own) {
  await userEvent.click(own.cards().shadowRoot!.querySelector("[data-disagree]")!);
  await expect.poll(() => own.editor().open).toBe(true);
}

const ownReason = (own: Own) =>
  page.elementLocator(own.editor()).getByRole("textbox", { name: /^(Why|Reason)/ });

async function fillOwnCorrection(own: Own, time = "09:30") {
  await change(own.editor().shadowRoot!, "attendanceTime0", time);
  await ownReason(own).fill("Worked later");
}

async function answerLeaveQuestion(app: DashboardApp, decision: "keep" | "discard") {
  const question = () => app.shadowRoot!.querySelector("wt-unsaved-changes");
  await expect.poll(() => question()?.open).toBe(true);
  question()!.dispatchEvent(
    new CustomEvent("wt-unsaved-choice", { detail: { decision }, bubbles: true, composed: true }),
  );
  await expect.poll(() => question()?.open).toBe(false);
}

it("opens a new tab's My hours day over its week, reading hours once", async () => {
  const own = await mountOwn("/my-hours/day/2025-11-19");
  await expect.poll(() => own.day()?.view?.date).toBe("2025-11-19");
  await expect.poll(own.fix).toBeTruthy();
  expect(own.day()!.fixHref).toBe("/my-hours/day/2025-11-19/edit/times");
  expect(own.hours().view!.period).toEqual({ start: "2025-11-17", end: "2025-11-24" });
  expect(own.row("2025-11-17")!.getAttribute("href")).toBe("/my-hours/day/2025-11-17");
  expect(own.requests.filter((path) => path.includes("/me/attendance/hours?"))).toEqual([
    "/management-api/me/attendance/hours?kind=week&date=2025-11-19",
  ]);
  await press(own.day()!, "Close");
  await expect.poll(() => location.pathname).toBe("/my-hours");
  expect(own.day()).toBeNull();
});

it("closes a My hours day to its month, and Forward reopens it on its week", async () => {
  const own = await mountOwn();
  await expect.poll(() => own.row()).toBeTruthy();
  await page.elementLocator(own.hours()).getByRole("radio", { name: "Month" }).click();
  await expect.poll(() => own.hours().view?.selection.kind).toBe("month");
  await openOwnDay(own);
  await press(own.day()!, "Close");
  await expect.poll(() => location.pathname).toBe("/my-hours");
  expect(own.day()).toBeNull();
  expect(own.hours().view!.selection.kind).toBe("month");
  await userEvent.click(own.hours().shadowRoot!.querySelector('[data-step="next"]')!);
  await expect.poll(() => own.hours().view?.period.start).toBe("2026-02-01");
  await step("forward");
  await expect.poll(() => own.day()?.view?.date).toBe("2026-01-05");
  expect(location.pathname).toBe(ownDayAddress);
  expect(own.hours().view!.period.start).toBe("2026-01-05");
});

const noLongerOpen = "This question no longer needs an answer.";
it.each([
  ["no real day", "day/2026-02-30", "This link does not name a valid work day.", ownInbox()],
  ["an answered question", "question/question", noLongerOpen, ownInbox()],
  ["a manager's proposal", "question/proposal-prompt", noLongerOpen, proposalInbox()],
])("refuses a My hours address that names %s", async (_name, words, sentence, inbox) => {
  const own = await mountOwn(`/my-hours/${words}`, answerInbox(inbox));
  const alert = page.elementLocator(own.panel).getByRole("alert").filter({ hasText: sentence });
  await expect.element(alert).toBeVisible();
  expect(location.pathname).toBe("/my-hours");
  expect(own.day()).toBeNull();
  expect(own.questions().open).toBe(false);
  expect(own.editor().open).toBe(false);
  expect(own.requests.some((path) => path.includes("/me/attendance/day?"))).toBe(false);
  await alert.getByRole("button", { name: "Close", exact: true }).click({ timeout: 1000 });
  await expect.element(alert).not.toBeInTheDocument();
});

it("shows the waiting request instead of Fix my hours when the address asks for both", async () => {
  const waiting = attendanceItem({
    personId: "boss",
    direction: "worker_request",
    status: "waiting-manager",
  });
  const own = await mountOwn(ownEditAddress, (path) =>
    path.includes("/me/attendance/day?") ? Promise.resolve(ownDay(path, [waiting])) : undefined,
  );
  await expect.poll(() => location.pathname).toBe(ownDayAddress);
  await expect
    .poll(() => own.day()?.shadowRoot?.querySelector("[data-waiting]") ?? null)
    .not.toBeNull();
  expect(own.editor().open).toBe(false);
});

it.each([
  [ownEditAddress, "inbox", "Try again"],
  [ownEditAddress, "hours?", "Try again"],
  [ownEditAddress, "day?", "Try again"],
  [ownQuestionAddress, "inbox", "Try again"],
  [ownQuestionAddress, "hours?", "Try again"],
  [ownQuestionAddress, "day?", "Try again"],
  [ownQuestionAddress, "day?", "its button"],
])("keeps %s when its %s read fails, and %s opens Fix my hours", async (address, failing, how) => {
  const onQuestion = address === ownQuestionAddress;
  let offline = true;
  const own = await mountOwn(address, (path) =>
    offline && path.includes(`/me/attendance/${failing}`)
      ? Promise.reject(new Error("offline"))
      : answerInbox(ownInbox(onQuestion ? [ownQuestion] : []))(path),
  );
  const retry = () =>
    readRetry(failing !== "day?" ? own.panel : onQuestion ? own.cards() : own.day());
  await expect.poll(retry).not.toBeNull();
  expect(location.pathname).toBe(address);
  expect(own.editor().open).toBe(false);
  offline = false;
  if (how === "Try again") await userEvent.click(retry()!);
  else await openQuestionFix(own);
  await expect.poll(() => own.editor().open).toBe(true);
  if (!onQuestion) expect(own.editor().workerDay?.date).toBe("2026-01-05");
  expect(location.pathname).toBe(address);
});

it("clears the whole address when a My hours day that could not be read is closed", async () => {
  const own = await mountOwn(ownEditAddress, (path) =>
    path.includes("/me/attendance/day?") ? Promise.reject(new Error("offline")) : undefined,
  );
  await expect.poll(() => readRetry(own.day())).not.toBeNull();
  await press(own.day()!, "Close");
  await expect.poll(() => location.pathname).toBe("/my-hours");
  expect(own.day()).toBeNull();
  expect(own.root.querySelector("wt-banner")).toBeNull();
});

it("a lost reply's re-read keeps an open Disagree and its typed reason", async () => {
  const own = await mountOwn("/my-hours", (path, method) =>
    method === "POST"
      ? Promise.reject(new Error("offline"))
      : path.includes("/me/attendance/commands/")
        ? Promise.resolve(null)
        : path.endsWith("/inbox")
          ? Promise.resolve(proposalInbox())
          : undefined,
  );
  await openQuestionsBeforeOwnDay(own);
  await openDisagree(own);
  await ownReason(own).fill("I left at five");
  await userEvent.click(own.editor().shadowRoot!.querySelector("[data-save]")!);
  await expect.poll(() => own.editor().recovery).toBe("retry");
  await expect.poll(() => own.editor().busy).toBe(false);
  expect(own.editor().open).toBe(true);
  await expect.element(ownReason(own)).toHaveValue("I left at five");
});

it.each([
  ["a My hours day", "Disagree"],
  ["a My hours day", "export"],
  ["a question", "Disagree"],
  ["a question", "export"],
])("Forward to %s replaces an open %s", async (target, open) => {
  const { prompts, items } = proposalInbox();
  const inbox = ownInbox([ownQuestion, ...prompts], items);
  const own = await mountOwn("/my-hours", answerInbox(inbox), ["workforce", "workforce-es"]);
  const exporting = own.root.querySelector<AttendanceExportDialog>(
    "dashboard-attendance-export-dialog",
  )!;
  if (target === "a question") {
    await openQuestionFix(own);
    await expect.poll(() => own.editor().open).toBe(true);
    history.back();
    await expect.poll(() => own.editor().open).toBe(false);
    expect(own.questions().open).toBe(true);
  } else await openQuestionsBeforeOwnDay(own);
  if (open === "Disagree") {
    await openDisagree(own);
    expect(own.editor().reasonOnly).toBe(true);
  } else {
    await press(own.questions(), "Close");
    await expect.poll(() => own.questions().open).toBe(false);
    await userEvent.click(own.root.querySelector("[data-export]")!);
    await expect.poll(() => exporting.open).toBe(true);
  }
  await step("forward");
  if (target === "a question")
    await expect.poll(() => own.editor().open && !own.editor().reasonOnly).toBe(true);
  else {
    await expect.poll(() => own.day()?.view?.date).toBe("2026-01-05");
    expect(own.editor().open).toBe(false);
    expect(own.questions().open).toBe(false);
  }
  expect(exporting.open).toBe(false);
});

it("keeps a My hours day loading when Back opens it during a question's Try again", async () => {
  const held = deferred<unknown>();
  onTestFinished(() => held.resolve(null));
  let dayReads = 0;
  const question = attendancePrompt({ personId: "boss", businessDay: "2026-01-06" });
  const own = await mountOwn(ownDayAddress, (path) => {
    if (path.endsWith("/inbox")) return Promise.resolve(ownInbox([question]));
    if (!path.includes("/me/attendance/day?")) return undefined;
    dayReads++;
    if (dayReads === 1) return undefined;
    return dayReads === 2 ? Promise.reject(new Error("offline")) : held.promise;
  });
  await expect.poll(() => own.day()?.view?.date).toBe("2026-01-05");
  await navigationGuardFor(window)!.write(new URL("/my-hours/question/question", location.origin));
  await expect.poll(() => own.questions().open).toBe(true);
  await expect.poll(() => readRetry(own.cards())).not.toBeNull();
  await userEvent.click(readRetry(own.cards())!);
  await expect.poll(() => dayReads).toBe(3);
  await step("back");
  await expect.poll(() => dayReads).toBe(4);
  await own.panel.updateComplete;
  expect(own.day()!.date).toBe("2026-01-05");
  expect(own.day()!.reading).toBe(true);
});

it("while a save's outcome is unknown, Forward opens nothing and clears the words it cannot open", async () => {
  const own = await mountOwn("/my-hours", (path, method) =>
    method === "POST" || path.includes("/me/attendance/commands/")
      ? Promise.reject(new Error("offline"))
      : path.endsWith("/inbox")
        ? Promise.resolve(proposalInbox())
        : undefined,
  );
  await openQuestionsBeforeOwnDay(own);
  await userEvent.click(own.cards().shadowRoot!.querySelector("[data-accept]")!);
  await expect.poll(() => own.cards().canRetryRead && !own.cards().busy).toBe(true);
  await step("forward");
  await expect.poll(() => location.pathname).toBe("/my-hours");
  await own.panel.updateComplete;
  expect(own.day()).toBeNull();
  expect(own.questions().open).toBe(true);
});

it("while a correction's outcome is unknown, Forward to Fix my hours only clears its words", async () => {
  const own = await mountOwn("/my-hours", (path, method) =>
    method === "POST" || path.includes("/me/attendance/commands/")
      ? Promise.reject(new Error("offline"))
      : undefined,
  );
  await openOwnDay(own);
  await openOwnFix(own);
  await fillOwnCorrection(own);
  await userEvent.click(own.editor().shadowRoot!.querySelector("[data-save]")!);
  await expect.poll(() => own.editor().recovery === "uncertain" && !own.editor().busy).toBe(true);
  history.back();
  await answerLeaveQuestion(own.el, "discard");
  await expect.poll(() => location.pathname).toBe(ownDayAddress);
  await step("forward");
  await expect.poll(() => location.pathname).toBe(ownDayAddress);
  await own.panel.updateComplete;
  expect(own.editor().open).toBe(false);
  expect(own.day()).not.toBeNull();
});

it.each([
  ["a day", "a new tab"],
  ["a day", "its window"],
  ["a question", "a new tab"],
  ["a question", "its window"],
])("saving %s's Fix my hours opened from %s returns there and asks nothing", async (what, from) => {
  const onQuestion = what === "a question";
  const address = onQuestion ? ownQuestionAddress : ownEditAddress;
  const own = await mountOwn(
    from === "a new tab" ? address : "/my-hours",
    answerInbox(ownInbox(onQuestion ? [ownQuestion] : [])),
  );
  if (from === "its window") {
    if (onQuestion) await openQuestionFix(own);
    else {
      await openOwnDay(own);
      await openOwnFix(own);
    }
  }
  await expect.poll(() => own.editor().open).toBe(true);
  await fillOwnCorrection(own, onQuestion ? "18:30" : "09:30");
  const inboxReads = () => own.requests.filter((path) => path.endsWith("/me/attendance/inbox"));
  await userEvent.click(own.editor().shadowRoot!.querySelector("[data-save]")!);
  const returned = onQuestion ? "/my-hours" : ownDayAddress;
  await expect.poll(() => location.pathname).toBe(returned);
  await expect.poll(() => inboxReads().length).toBe(2);
  await expect.poll(() => (onQuestion ? own.cards() : own.day()!).busy).toBe(false);
  expect(own.editor().open).toBe(false);
  expect(own.questions().open).toBe(onQuestion);
  expect(own.day()?.date).toBe(onQuestion ? undefined : "2026-01-05");
  expect(own.el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(location.pathname).toBe(returned);
  if (onQuestion) {
    const fix = own.cards().shadowRoot!.querySelector("[data-edit]")!;
    expect(fix.shadowRoot!.querySelector("a")?.getAttribute("href")).toBe(ownQuestionAddress);
  }
});

it("Back while a correction is sending does nothing, and a refusal keeps its window", async () => {
  const reply = deferred<void>();
  onTestFinished(() => reply.resolve());
  const own = await mountOwn("/my-hours", (_path, method) =>
    method === "POST"
      ? reply.promise.then(() =>
          Response.json({ error: { code: "attendance.invalid" } }, { status: 422 }),
        )
      : undefined,
  );
  await openOwnDay(own);
  await openOwnFix(own);
  await fillOwnCorrection(own);
  await userEvent.click(own.editor().shadowRoot!.querySelector("[data-save]")!);
  await expect.poll(() => own.editor().busy).toBe(true);
  await step("back");
  await expect.poll(() => location.pathname).toBe(ownEditAddress);
  expect(own.editor().open).toBe(true);
  expect(own.el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  reply.resolve();
  await expect.poll(() => own.editor().busy).toBe(false);
  expect(own.editor().error).toBeTruthy();
  expect(own.editor().open).toBe(true);
  expect(location.pathname).toBe(ownEditAddress);
});

it("closing Check your times clears a question's address", async () => {
  const own = await mountOwn(ownQuestionAddress, (path) =>
    path.includes("/me/attendance/day?")
      ? Promise.reject(new Error("offline"))
      : answerInbox(ownInbox([ownQuestion]))(path),
  );
  await expect.poll(() => readRetry(own.cards())).not.toBeNull();
  expect(location.pathname).toBe(ownQuestionAddress);
  await press(own.questions(), "Close");
  await expect.poll(() => location.pathname).toBe("/my-hours");
  expect(own.questions().open).toBe(false);
});

it("a question's address does not open a day that failed to load once a Disagree is found saved", async () => {
  const { prompts, items } = proposalInbox();
  const inbox = ownInbox([ownQuestion, ...prompts], items);
  let receiptReads = 0;
  const own = await mountOwn(ownQuestionAddress, (path, method) => {
    if (path.includes("/me/attendance/commands/") && ++receiptReads === 2)
      return Promise.resolve({
        commandId: path.split("/").at(-1),
        entryIds: ["saved"],
        replayed: true,
      });
    return method === "POST" || path.includes("/commands/") || path.includes("/day?")
      ? Promise.reject(new Error("offline"))
      : answerInbox(inbox)(path);
  });
  const dayReads = () => own.requests.filter((path) => path.includes("/day?")).length;
  await expect.poll(() => readRetry(own.cards())).not.toBeNull();
  await openDisagree(own);
  await expect.poll(() => readRetry(own.cards())).toBeNull();
  await ownReason(own).fill("I left at five");
  await userEvent.click(own.editor().shadowRoot!.querySelector("[data-save]")!);
  await expect.poll(() => own.editor().recovery === "uncertain" && !own.editor().busy).toBe(true);
  await press(own.editor(), "Try again");
  await expect.poll(() => location.pathname).toBe("/my-hours");
  await expect.poll(() => own.cards().busy).toBe(false);
  expect(own.editor().open).toBe(false);
  expect(own.questions().open).toBe(true);
  expect(own.el.shadowRoot!.querySelector("wt-unsaved-changes")!.open).toBe(false);
  expect(dayReads()).toBe(1);
});

async function updateInboxWhileDayLoads(prompts: AttendanceInbox["prompts"]) {
  const held = deferred<void>();
  let inbox = ownInbox([ownQuestion]);
  const own = await mountOwn(ownQuestionAddress, (path) =>
    path.includes("/day?") ? held.promise.then(() => ownDay(path)) : answerInbox(inbox)(path),
  );
  const dayReads = () => own.requests.filter((path) => path.includes("/day?")).length;
  await expect.poll(dayReads).toBe(1);
  const liveData = (own.panel.liveData = new LiveData());
  await expect.poll(dayReads).toBe(2);
  inbox = { ...ownInbox(prompts), revision: "next" };
  liveData.invalidate([{ type: "attendance_questions" }]);
  await expect.poll(() => own.cards()?.inbox?.revision ?? "next").toBe("next");
  held.resolve();
  return { ...own, dayReads };
}
const otherQuestion = attendancePrompt({ id: "other", questionId: "other", personId: "boss" });

it("reads a question's day again and opens Fix my hours when another question arrives", async () => {
  const own = await updateInboxWhileDayLoads([ownQuestion, otherQuestion]);
  await expect.poll(() => own.editor().open).toBe(true);
  // Two before the update, live data's own repeat, then the one the editor opens from.
  expect(own.dayReads()).toBe(4);
  expect(own.editor().blocked).toBe(false);
});

it.each([
  ["another remains", [otherQuestion]],
  ["none remains", []],
])("says a question at its address was answered elsewhere when %s", async (_name, prompts) => {
  const own = await updateInboxWhileDayLoads(prompts);
  const alert = page.elementLocator(own.panel).getByRole("alert").filter({ hasText: noLongerOpen });
  await expect.element(alert).toBeVisible();
  await expect.poll(() => location.pathname).toBe("/my-hours");
  expect(own.questions().open || own.editor().open).toBe(false);
});

it("Try again says a question at its address was answered while its reads were failing", async () => {
  let offline = false;
  let inbox = ownInbox([ownQuestion]);
  const own = await mountOwn(ownQuestionAddress, (path) => {
    if (path.includes("/day?")) return Promise.resolve(Response.json({}, { status: 500 }));
    return offline && path.endsWith("/inbox")
      ? Promise.reject(new Error("offline"))
      : answerInbox(inbox)(path);
  });
  await expect.poll(() => readRetry(own.cards())).not.toBeNull();
  const liveData = (own.panel.liveData = new LiveData());
  await expect.poll(() => own.requests.filter((path) => path.includes("/day?")).length).toBe(2);
  offline = true;
  liveData.invalidate([{ type: "attendance_questions" }]);
  await expect.poll(() => own.cards().readError?.unreachable).toBe(true);
  offline = false;
  inbox = { ...ownInbox([otherQuestion]), revision: "next" };
  await userEvent.click(readRetry(own.cards())!);
  const alert = page.elementLocator(own.panel).getByRole("alert").filter({ hasText: noLongerOpen });
  await expect.element(alert).toBeVisible();
  await expect.poll(() => location.pathname).toBe("/my-hours");
  expect(own.questions().open || own.editor().open).toBe(false);
});

async function goLive(own: Own) {
  await expect.poll(() => own.hours().view).toBeTruthy();
  const liveData = (own.panel.liveData = new LiveData());
  await expect.poll(() => own.requests.filter((path) => path.includes("/hours?")).length).toBe(2);
  await expect.poll(() => own.hours().view).toBeTruthy();
  const closed = new Promise((resolve) => own.questions().addEventListener("wt-close", resolve));
  return { liveData, closed };
}

it("keeps a question's Fix my hours and address when a live update leaves no questions", async () => {
  let inbox = ownInbox([ownQuestion]);
  const own = await mountOwn(ownQuestionAddress, (path) => answerInbox(inbox)(path));
  const { liveData, closed } = await goLive(own);
  await expect.poll(() => own.editor().open).toBe(true);
  inbox = { ...ownInbox(), revision: "next" };
  liveData.invalidate([{ type: "attendance_questions" }]);
  await closed;
  await own.panel.updateComplete;
  expect(own.editor().open).toBe(true);
  expect(own.editor().error).toBe("The attendance record changed.");
  expect(location.pathname).toBe(ownQuestionAddress);
});

it("saving the last question goes Back once, with no refusal, when Back is slow", async () => {
  const held = deferred<void>();
  const goBack = history.back.bind(history);
  const back = vi.spyOn(history, "back").mockImplementation(() => void held.promise.then(goBack));
  onTestFinished(() => back.mockRestore());
  let inbox = ownInbox([ownQuestion]);
  const own = await mountOwn("/my-hours", (path, method) => {
    if (method === "POST") inbox = { ...ownInbox(), revision: "next" };
    return answerInbox(inbox)(path);
  });
  const { liveData, closed } = await goLive(own);
  await openQuestionFix(own);
  await expect.poll(() => own.editor().open).toBe(true);
  await fillOwnCorrection(own, "18:30");
  await userEvent.click(own.editor().shadowRoot!.querySelector("[data-save]")!);
  await closed;
  await expect.poll(() => own.editor().busy).toBe(false);
  liveData.invalidate([{ type: "attendance_questions" }]);
  await liveData.settled(['["attendance","ownInbox",[]]']);
  await own.panel.updateComplete;
  expect(own.root.querySelector(".list-refusal")).toBeNull();
  expect(back).toHaveBeenCalledOnce();
  held.resolve();
  await expect.poll(() => location.pathname).toBe("/my-hours");
});

it("Back before a question's day is read leaves Fix my hours closed", async () => {
  const held = deferred<void>();
  onTestFinished(() => held.resolve());
  const own = await mountOwn("/my-hours", (path) =>
    path.includes("/me/attendance/day?")
      ? held.promise.then(() => ownDay(path))
      : answerInbox(ownInbox([ownQuestion]))(path),
  );
  await openQuestionFix(own);
  await expect.poll(() => own.requests.some((path) => path.includes("/day?"))).toBe(true);
  history.back();
  await expect.poll(() => location.pathname).toBe("/my-hours");
  held.resolve();
  await press(own.questions(), "Close");
  await openOwnDay(own);
  expect(own.editor().open).toBe(false);
});

it("Back from a refused question correction leaves no error in Check your times", async () => {
  const own = await mountOwn("/my-hours", (path, method) =>
    method === "POST"
      ? Promise.resolve(Response.json({ error: { code: "attendance.invalid" } }, { status: 422 }))
      : answerInbox(ownInbox([ownQuestion]))(path),
  );
  await openQuestionFix(own);
  await expect.poll(() => own.editor().open).toBe(true);
  await fillOwnCorrection(own, "18:30");
  await userEvent.click(own.editor().shadowRoot!.querySelector("[data-save]")!);
  await expect.poll(() => own.editor().error).toBeTruthy();
  expect(location.pathname).toBe(ownQuestionAddress);
  history.back();
  await answerLeaveQuestion(own.el, "discard");
  await expect.poll(() => own.editor().open).toBe(false);
  expect(own.cards().error).toBe("");
});

it("an address naming a day and a question opens the day alone", async () => {
  const own = await mountOwn(
    `${ownDayAddress}/question/${ownQuestion.questionId}`,
    answerInbox(ownInbox([ownQuestion])),
  );
  await expect.poll(() => own.day()?.view?.date).toBe("2026-01-05");
  await own.panel.updateComplete;
  expect(own.questions().open).toBe(false);
  expect(own.requests.filter((path) => path.includes("/day?"))).toHaveLength(1);
});

async function leaveOwnWindow(host: Element, how: string) {
  if (how === "Back") history.back();
  else await press(host, how);
}

it.each([
  ["Close", "its row", "2026-01-05"],
  ["Back", "its row", "2026-01-05"],
  ["Close", "the heading, having no row,", "2026-01-07"],
])("%s on a My hours day returns focus to %s", async (how, target, date) => {
  const own = await mountOwn();
  await expect.poll(() => own.row()).toBeTruthy();
  await navigationGuardFor(window)!.write(new URL(`/my-hours/day/${date}`, location.origin));
  await expect.poll(() => own.day()?.view?.date).toBe(date);
  await leaveOwnWindow(own.day()!, how);
  await expect.poll(own.day).toBeNull();
  await expect
    .poll(() =>
      target === "its row"
        ? own.hours().shadowRoot!.activeElement === own.row()
        : own.root.activeElement?.localName === "h1",
    )
    .toBe(true);
});

it.each([
  ["Cancel", "day"],
  ["Back", "day"],
  ["Back and Discard", "day"],
  ["Cancel", "question"],
  ["Back", "question"],
])("%s on Fix my hours returns focus to its button on the %s", async (how, source) => {
  const second = attendancePrompt({ id: "second", questionId: "second", personId: "boss" });
  const own = await mountOwn("/my-hours", answerInbox(ownInbox([ownQuestion, second])));
  if (source === "day") {
    await openOwnDay(own);
    await openOwnFix(own);
  } else {
    await expect.poll(() => own.row()).toBeTruthy();
    await navigationGuardFor(window)!.write(new URL("/my-hours/question/second", location.origin));
  }
  await expect.poll(() => own.editor().open).toBe(true);
  if (how === "Back and Discard") {
    await fillOwnCorrection(own);
    history.back();
    await answerLeaveQuestion(own.el, "discard");
  } else await leaveOwnWindow(own.editor(), how);
  await expect.poll(() => own.editor().open).toBe(false);
  await expect
    .poll(() =>
      source === "day"
        ? own.day()!.shadowRoot!.activeElement === own.fix()
        : own.cards().shadowRoot!.activeElement ===
          own.cards().shadowRoot!.querySelector('[data-prompt="second"] [data-edit]'),
    )
    .toBe(true);
});

it("starts again at a My hours day for another person, with their own day", async () => {
  let personId = "boss";
  const own = await mountOwn(ownDayAddress, (path) => {
    if (path.endsWith("/inbox")) return Promise.resolve({ ...ownInbox(), personId });
    if (path.includes("/hours?")) return Promise.resolve({ ...ownHours(path), personId });
    return path.includes("/day?") ? Promise.resolve({ ...ownDay(path), personId }) : undefined;
  });
  await expect.poll(() => own.day()?.view?.personId).toBe("boss");
  personId = own.panel.personId = "other";
  await expect.poll(() => own.day()?.view?.personId).toBe("other");
  expect(location.pathname).toBe(ownDayAddress);
});

it("opening My hours from an Hours day opens no day", async () => {
  const { el } = await mount(["workforce"], ["workforce.correct"], "supervisor", hoursDayAddress);
  await expect
    .poll(() => hoursScreen(el).querySelector("workforce-hours-day-dialog"))
    .not.toBeNull();
  await navigationGuardFor(window)!.write(new URL("/my-hours", location.origin));
  await expect.poll(() => el.shadowRoot!.querySelector("dashboard-my-hours-panel")).toBeTruthy();
  const own = ownPanel(el);
  await expect.poll(() => own.row()).toBeTruthy();
  expect(location.pathname).toBe("/my-hours");
  expect(own.day()).toBeNull();
});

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

it("Back from My hours protects a dirty own request, then steps through the day and list to My schedule", async () => {
  const { el } = await mount(["workforce"], [], "staff");
  await openMyHours(el);
  const panel = el.shadowRoot!.querySelector("dashboard-my-hours-panel")!;
  await expect
    .poll(() => panel.shadowRoot!.querySelector("workforce-hours-view")?.view)
    .toBeTruthy();
  const record = panel.shadowRoot!.querySelector("workforce-hours-view")!;
  await userEvent.click(record.shadowRoot!.querySelector('[data-day="2026-01-05"]')!);
  const day = panel.shadowRoot!.querySelector("workforce-hours-day-dialog")!;
  const fix = page.elementLocator(day).getByRole("link", { name: "Fix my hours" });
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
  expect(location.pathname).toBe(ownEditAddress);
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
  await expect.poll(() => location.pathname).toBe(ownDayAddress);
  await expect.poll(() => editor.open).toBe(false);
  expect(day.isConnected).toBe(true);
  history.back();
  await expect.poll(() => day.isConnected).toBe(false);
  expect(location.pathname).toBe("/my-hours");
  history.back();
  await expect.poll(() => location.pathname).toBe("/my-schedule");
  await expect.poll(() => panel.isConnected).toBe(false);
  const schedule = el.shadowRoot!.querySelector("dashboard-my-schedule-screen")!;
  await expect
    .poll(() => schedule.shadowRoot!.querySelector('[data-test="abs-note"]'))
    .not.toBeNull();
});

it("opens contributed manager Hours directly while preserving the Approvals route", async () => {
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
          ?.shadowRoot?.querySelector("workforce-hours-view")?.manager?.people.length,
    )
    .toBe(2);
  expect(location.pathname).toBe("/hours");
  expect(requests.some((path) => path.includes("/attendance/hours?"))).toBe(true);
  expect(requests.some((path) => path.endsWith("/attendance/queue"))).toBe(false);
  setLocale("es-ES");
  await el.updateComplete;
  expect(nav!.textContent).toContain("Horas");
  const team = el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-group-team]")!;
  if (team.getAttribute("aria-expanded") === "false") await userEvent.click(team);
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-test=nav-approvals]")!);
  await expect.poll(() => location.pathname).toBe("/approvals");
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
