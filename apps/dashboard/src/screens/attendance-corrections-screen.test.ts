import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createRequest, LiveData } from "@waitron/dashboard-kit";
import type {
  AttendanceCommand,
  AttendanceDayView,
  CorrectionItem,
} from "@waitron/dashboard-modules";
import { html, render, type LitElement } from "lit";
import { balanceCard, totalsContent } from "@waitron/dashboard-modules/hours-ui";
import type { PersonHoursTotals } from "@waitron/dashboard-modules";
import { cleanupWidgets, mountWidget } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import "./attendance-corrections-screen.js";
import { BalanceWindow } from "./hours-correct.js";

import { hoursView } from "../../test/hours-fixtures.js";
import { expectDecisionFooter } from "../../test/manager-hours-fixtures.js";
import { day, item, lookups } from "../../test/manager-day-fixtures.js";

type Screen = LitElement & { request: ReturnType<typeof createRequest>; liveData?: LiveData };
const dayRefusal = (root: ShadowRoot) => dayWindow(root)?.querySelector("wt-form-actions")?.error;
const confirmation = (root: ShadowRoot) =>
  root.querySelector("wt-toast[open]")?.shadowRoot?.querySelector(".message")?.textContent;
let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
it("shows shared first-read shapes while the Hours lookups are pending", async () => {
  const request = createRequest({ fetchImpl: () => new Promise(() => {}) });
  const { el } = await mountWidget<Screen>("dashboard-attendance-corrections-screen", { request });
  expect(el.shadowRoot!.querySelector("h1")?.textContent).toBe("Hours");
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("wt-placeholder")).not.toBeNull());
});

it("shows only the failure when Hours fail before the staff list answers", async () => {
  const request = createRequest({
    fetchImpl: (path) =>
      path.includes("/hours?") ? Promise.reject(new Error("offline")) : new Promise(() => {}),
  });
  const { el } = await mountWidget<Screen>("dashboard-attendance-corrections-screen", { request });
  await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeTruthy();
  expect(el.shadowRoot!.querySelector('[data-test="loading"]')).toBeNull();
});

it("keeps the Hours shapes if only export options fail", async () => {
  const request = createRequest({
    fetchImpl: (path) =>
      path.includes("export-options")
        ? Promise.reject(new Error("offline"))
        : new Promise(() => {}),
  });
  const { el } = await mountWidget<Screen>("dashboard-attendance-corrections-screen", { request });
  await expect.poll(() => el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeTruthy();
  await expect
    .poll(() => el.shadowRoot!.querySelector('[data-test="loading"] wt-placeholder'))
    .toBeTruthy();
});

it("keeps the loading shapes when Hours arrive before the staff list", async () => {
  const people = deferred<typeof lookups>();
  const { root } = await mount({ heldLookups: people.promise });
  expect(root.querySelector("h1")?.textContent).toBe("Hours");
  await expect.poll(() => root.querySelector("wt-placeholder")).not.toBeNull();
  people.resolve(lookups);
  await expect.poll(() => root.querySelector("workforce-hours-view")).not.toBeNull();
  expect(root.querySelector("wt-placeholder")).toBeNull();
});

async function mount(
  options: {
    own?: boolean;
    admin?: boolean;
    empty?: boolean;
    live?: boolean;
    lookupFailure?: boolean | "server";
    exportFailure?: boolean;
    weekly?: boolean;
    canExport?: boolean;
    heldLookups?: Promise<typeof lookups>;
    workerName?: string;
    booking?: { startsOn: string; endsOn: string };
    carriedDays?: number;
    unknownYear?: number;
    daysOnly?: boolean;
    edits?: unknown[];
    owedMinutes?: number;
    removed?: string[];
    splitPayment?: boolean;
    keep?: { separate?: boolean; payroll?: boolean; reduced: boolean; requests: unknown[] };
    prices?: { extraHourCents: number | null; holidayDayCents: number | null };
    totalsToday?: string;
    beforeJob?: boolean;
    priorYear?: boolean;
    ending?: string;
    countFrom?: string;
  } = {},
) {
  const data = {
    lookups: structuredClone(lookups),
    day: structuredClone(day),
    items: options.empty ? [] : structuredClone([item]),
  };
  if (options.workerName) data.lookups.people[0]!.displayName = options.workerName;
  if (options.empty)
    data.day = { ...data.day, items: [], record: { ...data.day.record, entries: [] } };
  if (options.own) data.lookups.viewer.personId = "worker";
  if (options.admin) data.lookups.viewer.canSelfApprove = true;
  const commands: AttendanceCommand[] = [];
  const reads: { path: string; passive: string | null }[] = [];
  let lookupFailure = options.lookupFailure ?? false;
  let failRead = false;
  let failWrite: string | null = null;
  const jobStart = options.priorYear ? "2027-01-01" : "2026-11-01";
  let receipt: unknown = null;
  let receiptFails = false;
  let refusalField: string | undefined;
  let held: { path: string; promise: Promise<unknown> } | null = null;
  const request = createRequest({
    fetchImpl: async (path, init) => {
      if (options.booking && path.startsWith("/management-api/absences/trip/change")) {
        if (init.method === "POST") {
          const { lastDay } = JSON.parse(init.body as string);
          if (lastDay > "2026-10-16") options.booking.endsOn = lastDay;
          else delete options.booking;
          return new Response(null, { status: 204 });
        }
        if (held && path.includes(held.path)) return Response.json(await held.promise);
        return Response.json({
          ...options.booking,
          personId: "worker",
          displayName: "Ana Worker",
          kind: "holiday",
        });
      }
      if (init.method === "DELETE" && options.removed) {
        options.removed.push(path);
        return new Response(null, { status: 204 });
      }
      if (init.method === "POST") {
        if (options.edits && path === "/management-api/attendance/totals/worker/corrections") {
          options.edits.push(JSON.parse(init.body as string));
          if (failWrite) return Response.json({ error: { code: failWrite } }, { status: 409 });
          return new Response(null, { status: 204 });
        }
        if (
          options.keep &&
          path ===
            "/management-api/attendance/totals/worker/" +
              (options.keep.payroll ? "payroll" : "keep")
        ) {
          options.keep.requests.push(JSON.parse(init.body as string));
          if (failWrite) return Response.json({ error: { code: failWrite } }, { status: 409 });
          if (!options.keep.separate && options.keep.requests.length === 1)
            throw new Error("response lost");
          return new Response(null, { status: 204 });
        }
        const command = JSON.parse(init.body as string) as AttendanceCommand;
        commands.push(command);
        if (failWrite === "lost") throw new Error("response lost");
        if (failWrite)
          return Response.json(
            {
              error: {
                code: failWrite,
                params: refusalField ? { field: refusalField } : undefined,
              },
            },
            { status: 409 },
          );
        data.day = { ...data.day, revision: "revision-2", items: data.items };
        return Response.json({
          commandId: command.commandId,
          entryIds: ["approved-1"],
          replayed: false,
        });
      }
      reads.push({ path, passive: new Headers(init.headers).get("x-waitron-live") });
      if (held && path.includes(held.path)) return Response.json(await held.promise);
      if (path.includes("export-options")) {
        if (options.exportFailure) throw new Error("offline");
        return Response.json({ available: !!options.canExport, canExportAll: !!options.canExport });
      }
      if (path.includes("/commands/")) {
        if (receiptFails) throw new Error("offline");
        return Response.json(receipt);
      }
      if (failRead && !path.endsWith("lookups")) throw new Error("offline");
      if (path.endsWith("lookups")) {
        if (lookupFailure === "server")
          return Response.json({ error: { code: "server.internal" } }, { status: 500 });
        if (lookupFailure) throw new Error("lookup offline");
        return Response.json(await (options.heldLookups ?? data.lookups));
      }
      const extra = options.removed && !options.removed.some((url) => url.endsWith("/extra"));
      const leave = options.removed && !options.removed.some((url) => url.endsWith("/leave"));
      if (path === "/management-api/attendance/totals/worker?month=2026-10")
        return Response.json({
          displayName: "Ana Worker",
          hasContract: !options.beforeJob,
          yearWorkedMinutes: 480,
          payroll: options.keep && { month: "2026-10", payableDuringContract: false },
          today: options.totalsToday ?? "2026-10-16",
          personId: "worker",
          month: {
            month: "2026-10",
            workedMinutes: 120,
            publicHolidays: { days: 0, minutes: 0 },
            leave: [],
            differenceMinutes: null,
          },
          runs: [
            {
              startsOn: options.beforeJob ? jobStart : "2026-01-01",
              countFrom: options.beforeJob ? jobStart : (options.countFrom ?? "2026-01-01"),
              employmentIds: ["job"],
              correctionDays:
                options.edits && !options.beforeJob
                  ? {
                      ...(options.carriedDays !== undefined || options.unknownYear
                        ? { 2025: options.carriedDays ?? 0 }
                        : {}),
                      2026: options.carriedDays !== undefined ? 30 : 5,
                    }
                  : undefined,
              removable:
                options.removed &&
                [
                  ...(options.splitPayment
                    ? [{ id: "first", month: "2026-10", minutes: 60, days: null }]
                    : []),
                  {
                    id: "extra",
                    month: "2026-10",
                    minutes: options.splitPayment ? 90 : 150,
                    days: null,
                  },
                  { id: "leave", month: "2026-10", minutes: null, days: 3, holidayYear: 2026 },
                ].filter((row) => !options.removed!.some((url) => url.endsWith("/" + row.id))),
              prices: options.keep?.payroll
                ? (options.prices ?? {
                    extraHourCents: 1260,
                    holidayDayCents: options.ending ? 5143 : null,
                  })
                : undefined,
              ending: options.ending ?? null,
              owed: {
                makeUp: [],
                forPayroll: {
                  startMinutes: options.daysOnly
                    ? 0
                    : options.ending || options.keep?.separate
                      ? 270
                      : options.keep?.reduced
                        ? 126
                        : 210,
                  mostMinutes: options.daysOnly ? 0 : (options.owedMinutes ?? 270),
                  canAddSeparately: options.keep?.separate || !!options.keep?.requests.length,
                },
                question:
                  !options.ending &&
                  options.keep &&
                  (options.keep.separate || !options.keep.requests.length)
                    ? {
                        minutes: options.keep.reduced ? 126 : 210,
                        months: options.keep.reduced ? ["2026-08", "2026-09"] : ["2026-09"],
                        reduced: options.keep.reduced,
                      }
                    : null,
                totalMinutes:
                  options.removed && !extra
                    ? 495
                    : options.daysOnly
                      ? 0
                      : (options.owedMinutes ?? 270),
                owed: options.daysOnly
                  ? []
                  : [
                      { minutes: 240, by: options.ending ? null : "2026-12-31" },
                      { minutes: 30, by: options.ending ? null : "2027-01-31" },
                    ],
                lines: options.removed
                  ? [
                      { kind: "month", month: "2026-09", minutes: 495 },
                      ...(options.splitPayment
                        ? [{ kind: "payroll", id: "first", month: "2026-10", minutes: -90 }]
                        : []),
                      ...(extra
                        ? [
                            {
                              kind: "payroll",
                              id: "extra",
                              month: "2026-10",
                              minutes: options.splitPayment ? -135 : -225,
                            },
                          ]
                        : []),
                    ]
                  : [],
              },
              holidays: {
                bookings: options.booking && [
                  {
                    ...options.booking,
                    absenceId: "trip",
                    from: options.booking.startsOn,
                    through: options.booking.endsOn,
                    days: Number(options.booking.endsOn.slice(-2)),
                  },
                ],
                taken: options.removed ? 22 : 0,
                payroll: leave ? 3 : 0,
                year: 2026,
                left:
                  options.removed && !leave
                    ? 8
                    : options.carriedDays
                      ? 30 + options.carriedDays
                      : 5,
                forYear: 30,
                unknown: options.unknownYear ?? null,
                by: "2026-12-31",
                earlier: options.carriedDays ? [{ year: 2025, days: options.carriedDays }] : [],
                cameIn: [],
                correctedSince: [],
              },
              year: {
                yearOpenMonths: [],
                withoutHoursMinutes: 0,
                withoutHoursRotaMinutes: 0,
                workedMinutes: options.priorYear ? 0 : 120,
                rotaMinutes: 0,
                contractMinutes: 1000,
                holidayBalanceKnown: true,
                holidayDays: 1,
                holidayLeftMinutes: 240,
                contractHolidayDays: 30,
                beforeMinutes: null,
                mostMinutes: null,
              },
            },
          ].flatMap((run) =>
            options.booking?.endsOn.startsWith("2027")
              ? [
                  run,
                  {
                    ...run,
                    employmentIds: ["next"],
                    startsOn: "2027-01-01",
                    countFrom: "2027-01-01",
                    holidays: { ...run.holidays, year: 2027 },
                  },
                ]
              : [run],
          ),
        });
      if (path.includes("/totals?")) return Response.json({ today: "2026-10-16", people: [] });
      if (path.includes("/hours?")) {
        const period = options.weekly
          ? { start: "2026-10-12", end: "2026-10-19" }
          : { start: "2026-10-01", end: "2026-11-01" };
        return Response.json({
          selection: { kind: "pay-period" },
          period,
          businessDay: "2026-10-16",
          asOf: "2026-10-16T09:00:00Z",
          people: data.lookups.people.map(({ personId, displayName }) => ({
            personId,
            displayName,
            hours: {
              ...hoursView({
                personId,
                selection: { kind: "pay-period" },
                period,
                businessDay: "2026-10-16",
                days: [{ date: "2026-10-14", workedMinutes: 0, sessions: [] }],
              }),
              pending: {
                prompts: [],
                automaticEntryIds: [],
                items: data.items.filter(
                  (row) =>
                    row.personId === personId &&
                    ["waiting-manager", "waiting-worker", "disputed"].includes(row.status),
                ),
              },
            },
          })),
        });
      }
      if (path.includes("/day?")) {
        const args = new URL(path, location.origin).searchParams;
        return Response.json({
          ...data.day,
          personId: args.get("personId"),
          date: args.get("date"),
          ...(args.get("personId") === "manager"
            ? { items: [], record: { ...data.day.record, entries: [] } }
            : {}),
        });
      }
      throw new Error(`Unexpected ${path}`);
    },
  });
  const liveData = options.live ? new LiveData() : undefined;
  const mounted = await mountWidget<Screen>("dashboard-attendance-corrections-screen", {
    request,
    liveData,
  });
  expect(mounted.el.shadowRoot, "the Hours screen must render the manager's people").not.toBeNull();
  const root = mounted.el.shadowRoot!;
  if (location.pathname.startsWith("/hours/tab/totals/"))
    await expect.poll(() => root.querySelector("wt-button[data-payroll]")).toBeTruthy();
  else if (lookupFailure)
    await expect.poll(() => root.querySelector("[data-read-error]")).not.toBeNull();
  else
    await expect
      .poll(
        () =>
          root.querySelector<HTMLElementTagNameMap["wt-combobox"]>("[name=attendancePerson]")
            ?.options,
      )
      .toEqual([
        { value: "", label: t("attendance_export.everyone") },
        { value: "worker", label: options.workerName ?? "Ana Worker" },
        { value: "manager", label: "Morgan Manager" },
      ]);
  return {
    ...mounted,
    root,
    data,
    commands,
    reads,
    liveData,
    failReads: () => {
      failRead = true;
    },
    allowReads: () => {
      failRead = false;
      lookupFailure = false;
    },
    failLookups: () => {
      lookupFailure = true;
    },
    refuse: (code: string | null, field?: string) => {
      failWrite = code;
      refusalField = field;
    },
    receipt: (value: unknown, fails = false) => {
      receipt = value;
      receiptFails = fails;
    },
    hold: (path: string, promise: Promise<unknown>) => {
      held = { path, promise };
    },
  };
}
async function click(root: ParentNode, selector: string) {
  const button = root.querySelector<HTMLElement>(selector);
  expect(button, selector).not.toBeNull();
  await userEvent.click(button!);
}
async function change(root: ParentNode, name: string, value: string) {
  const field = root.querySelector<HTMLElement>(`[name=${name}]`)!;
  field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  await (field.getRootNode() as ShadowRoot & { host: LitElement }).host.updateComplete;
}
function clickDay(root: ParentNode) {
  return click(root.querySelector("workforce-hours-view")!.shadowRoot!, '[data-day="2026-10-14"]');
}
const dayWindow = (root: ParentNode) =>
  root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
async function details(root: ParentNode) {
  await change(root, "attendancePerson", "worker");
  await clickDay(root);
  await expect.poll(() => dayWindow(root)?.querySelector("wt-disclosure")).toBeTruthy();
  return dayWindow(root)!;
}

async function savedEdit(options: { live?: boolean; exportFailure?: boolean } = {}) {
  const previous = { state: history.state, href: location.href };
  onTestFinished(() => history.replaceState(previous.state, "", previous.href));
  history.replaceState(
    null,
    "",
    "/hours/person/worker/day/2026-10-14/request/request-1/edit/times",
  );
  const pending = deferred<typeof lookups>();
  const m = await mount(Object.assign(options, { heldLookups: pending.promise }));
  return {
    m,
    open: async () => {
      pending.resolve(lookups);
      const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
      await expect.poll(() => editor.open).toBe(true);
      await editor.updateComplete;
      return editor;
    },
  };
}

describe("dashboard attendance corrections", () => {
  it.each(["light", "dark"] as const)(
    "keeps day selectors and actions inside the phone content width in %s",
    async (theme) => {
      const previous = { width: window.innerWidth, height: window.innerHeight };
      await page.viewport(390, 950);
      try {
        const m = await mount({
          workerName: "Daniel Montgomery Woodford Richardson — Terrace service shift",
        });
        m.host.setAttribute("data-theme", theme);
        m.host.style.width = "310px";
        m.data.day.items = [];
        const windowRoot = await details(m.root);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        expect(m.el.scrollWidth).toBeLessThanOrEqual(m.el.clientWidth);
        const boundary = m.el.getBoundingClientRect();
        for (const element of m.root.querySelectorAll<HTMLElement>(
          ".selectors, section, article, ul, wt-button, wt-combobox, wt-input",
        )) {
          const rect = element.getBoundingClientRect();
          if (rect.width === 0) continue;
          expect(rect.right, element.outerHTML).toBeLessThanOrEqual(boundary.right + 1);
          expect(rect.left, element.outerHTML).toBeGreaterThanOrEqual(boundary.left - 1);
        }
        await click(windowRoot, "[data-edit-day]");
        const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
        await editor.updateComplete;
        const save = editor.shadowRoot!.querySelector("[data-save]")!;
        const bounds = save.getBoundingClientRect();
        expect(bounds.right).toBeLessThanOrEqual(window.innerWidth);
        expect(bounds.width).toBeGreaterThan(0);
      } finally {
        await page.viewport(previous.width, previous.height);
      }
    },
  );
  it("shows a request once on its day and reads its history passively", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    vi.setSystemTime(new Date("2026-10-20T08:00:00Z"));
    const m = await mount();
    await change(m.root, "attendancePerson", "");
    const list = m.root.querySelector("workforce-hours-view")!.shadowRoot!;
    const row = list.querySelector('[data-target="worker"][data-day="2026-10-14"]')!;
    expect(row.textContent).toContain("Ana Worker");
    expect(row.textContent).toContain("14 Oct");
    expect(m.root.querySelector("article, [data-detail]")).toBeNull();
    m.data.day.items[0]!.history.push(m.data.day.record.entries[0]!.entry);
    const windowRoot = await details(m.root);
    expectDecisionFooter(windowRoot, "/approvals");
    expect(m.reads.some((r) => r.path.includes("/day?personId=worker&date=2026-10-14"))).toBe(true);
    expect(m.commands).toEqual([]);
    const history = windowRoot.querySelector("wt-disclosure")!;
    expect(
      [...history.querySelectorAll("[data-entry-kind]")].map((kind) => kind.textContent),
    ).toEqual(["Clock out", "Clock out"]);
    expect(getComputedStyle(history.querySelector("ul")!).listStyleType).toBe("none");
    expect(getComputedStyle(history.querySelector("li + li")!).borderBlockStartStyle).toBe("solid");
    const text = history.textContent!.replace(/\s+/g, " ");
    expect(text).toContain("Clock out · Original time: Wed 14 Oct, 18:00");
    expect(text).toContain("Clock out · Proposed time: Wed 14 Oct, 18:30");
    expect(text).toContain("Recorded: 15 Oct 06:00");
    expect(getComputedStyle(history.querySelector("time")!).whiteSpace).toBe("nowrap");
    expect(text).not.toMatch(/\+02:00|T\d\d:/);
    expect(history.textContent?.match(/Closed the shop late/g)).toHaveLength(1);
    expect(history.textContent).toContain("already counts");
    expect
      .soft(history.querySelector("li:has(time) small")?.textContent)
      .toContain("already counts");
    expect
      .soft(getComputedStyle(history.shadowRoot!.querySelector(".body")!).paddingInline)
      .toBe("0px");
    expect
      .soft(getComputedStyle(history.shadowRoot!.querySelector(".header")!).paddingInlineEnd)
      .toBe("0px");
    expect(m.reads.every((read) => read.passive === "1")).toBe(true);
  });
  it.each([false, true])(
    "opens the manager's own day without settlement or edit controls (self-approval permission %s)",
    async (admin) => {
      const m = await mount({ own: true, admin });
      await details(m.root);
      const dialog = () => m.root.querySelector("workforce-hours-day-dialog");
      await expect.poll(() => dialog()?.open).toBe(true);
      const root = dialog()!.shadowRoot!;
      expect(root.querySelector("wt-dialog")?.heading).toContain("Ana Worker");
      const history = root.querySelector("wt-disclosure")!;
      expect(history.heading).toBe("History");
      expect(history.textContent).toContain("Closed the shop late");
      expect(history.textContent).toContain("18:00");
      const buttons = [
        ...root.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-form-actions wt-button"),
      ];
      expect(buttons.map((button) => button.textContent?.trim()).sort()).toEqual([
        "Close",
        "Open My hours",
      ]);
      expect(buttons.find((button) => button.hasAttribute("data-own-hours"))?.href).toBe(
        "/my-hours/day/2026-10-14",
      );
      expect(m.root.querySelector("[data-approve], [data-decline], [data-edit-day]")).toBeNull();
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => dialog()).toBeNull();
      const list = m.root.querySelector("workforce-hours-view")!.shadowRoot!;
      await expect.poll(() => list.activeElement?.getAttribute("data-day")).toBe("2026-10-14");
      expect(m.commands).toEqual([]);
    },
  );
  it("keeps both reasons in History when a manager declines a request", async () => {
    const m = await mount();
    const proposal = item.history[0]!;
    m.data.day.items = [
      {
        ...item,
        status: "declined",
        declineReason: "Already recorded",
        responseEntryIds: ["reply"],
        history: [
          proposal,
          {
            ...proposal,
            entryId: "reply",
            sequenceNo: 4,
            correctionStatus: "declined",
            extension: { ...proposal.extension!, respondsToEntryId: proposal.entryId },
          },
        ],
      },
    ];
    await change(m.root, "attendancePerson", "worker");
    await clickDay(m.root);
    const history = () =>
      m.root
        .querySelector("workforce-hours-day-dialog")
        ?.shadowRoot?.querySelector("wt-disclosure");
    await expect.poll(() => history()?.textContent).toContain("Closed the shop late");
    expect(history()!.textContent).toContain("Declined · Already recorded");
    expect(history()!.textContent?.match(/Closed the shop late/g)).toHaveLength(1);
    expect(
      [...history()!.querySelectorAll("li")].find((row) =>
        row.textContent?.includes("Closed the shop late"),
      )?.textContent,
    ).toContain("Proposed time");
  });
  it("a direct Edit on a chosen empty day sends one whole-day proposal, and closes the saved editor before a failed refresh", async () => {
    const m = await mount({ empty: true });
    await change(m.root, "attendancePerson", "worker");
    await clickDay(m.root);
    const dayRoot = () => m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
    await expect.poll(() => dayRoot()?.querySelector("[data-edit-day]")).toBeTruthy();
    expect(dayRoot()!.querySelector("wt-dialog")?.heading).toContain("Ana Worker");
    expect(
      m.root.querySelector("section[aria-label]:not([data-month-close]):not(:has(article))"),
    ).toBeNull();
    expect(dayRoot()!.querySelector('[role="status"]')?.textContent).toBe(
      "No recorded times on this date.",
    );
    expect(dayRoot()!.querySelector("wt-disclosure")).toBeNull();
    await click(dayRoot()!, "[data-edit-day]");
    const dialog = m.root.querySelector<LitElement & { open: boolean }>(
      "workforce-attendance-correction-dialog",
    )!;
    await dialog.updateComplete;
    await page.getByRole("button", { name: "Add a shift" }).click();
    await page.getByRole("button", { name: "Add a break" }).click();
    for (const [name, value] of [
      ["attendanceTime0", "08:00"],
      ["attendanceTime1", "12:00"],
      ["attendanceTime2", "12:30"],
      ["attendanceTime3", "16:00"],
      ["attendanceReason", "Forgot the whole shift"],
    ])
      await change(dialog.shadowRoot!, name!, value!);
    m.failReads();
    await click(dialog.shadowRoot!, "[data-save]");
    await expect.poll(() => m.commands.length).toBe(1);
    await expect.poll(() => dialog.open).toBe(false);
    expect(m.commands[0]).toEqual({
      action: "propose",
      personId: "worker",
      date: "2026-10-14",
      expectedRevision: "revision-1",
      commandId: expect.any(String),
      changes: [
        { target: { missingKind: "in" }, at: "2026-10-14T06:00:00.000Z", offsetMinutes: 120 },
        {
          target: { missingKind: "break_start" },
          at: "2026-10-14T10:00:00.000Z",
          offsetMinutes: 120,
        },
        {
          target: { missingKind: "break_end" },
          at: "2026-10-14T10:30:00.000Z",
          offsetMinutes: 120,
        },
        { target: { missingKind: "out" }, at: "2026-10-14T14:00:00.000Z", offsetMinutes: 120 },
      ],
      reason: "Forgot the whole shift",
    });
    await expect
      .poll(() => m.root.querySelector("[data-read-error]")?.textContent)
      .toContain("Can't reach the box.");
    expect(dayRoot()).toBeFalsy();
  });
  it("late day reads for an abandoned selection cannot replace the selected day", async () => {
    const m = await mount();
    const late = deferred<AttendanceDayView>();
    m.hold("personId=worker", late.promise);
    await change(m.root, "attendancePerson", "worker");
    await clickDay(m.root);
    await change(m.root, "attendancePerson", "manager");
    await clickDay(m.root);
    const heading = () =>
      m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot?.querySelector("wt-dialog")
        ?.heading;
    await expect.poll(heading).toContain("Morgan Manager");
    late.resolve(day);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    await m.el.updateComplete;
    expect(heading()).toContain("Morgan Manager");
    expect(heading()).not.toContain("Ana Worker");
  });
  it.each([
    ["overtaken", "replaced this request"],
    ["approved", "Approved"],
    ["declined", "Declined"],
  ] as const)("shows a live %s request in History and restores Edit", async (outcome, label) => {
    const m = await mount({ live: true });
    await details(m.root);
    m.data.items[0] = { ...m.data.items[0]!, status: outcome, readyToApply: false };
    m.data.day = { ...m.data.day, items: m.data.items, revision: outcome };
    m.liveData!.invalidate([{ type: "time_entries" }]);
    await expect
      .poll(() =>
        m.root
          .querySelector("workforce-hours-day-dialog")
          ?.shadowRoot?.querySelector("[data-edit-day]"),
      )
      .toBeTruthy();
    const dialog = m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
    expect(dialog?.querySelector("wt-disclosure")?.textContent).toContain(label);
    expect(dialog?.querySelector("[data-waiting], [data-approve], [data-decline]")).toBeNull();
    expect(dialog?.querySelector("[data-edit-day]")).toBeTruthy();
  });
});

it.each([
  ["19:00", "17:00", "9 hours"],
  ["18:00", "16:00", "8 hours"],
])(
  "edits the whole day and explicitly answers the worker's requested time with %s",
  async (time, utc, total) => {
    const { m, open } = await savedEdit();
    const out = m.data.day.record.entries[0]!;
    m.data.day.record.entries.unshift({
      ...out,
      author: { kind: "worker", personId: "worker" },
      entry: {
        ...out.entry,
        entryId: "in-1",
        entryKind: "in",
        eventAt: "2026-10-14T08:00:00.000Z",
        sequenceNo: 1,
      },
    });
    const editor = await open();
    const form = editor.shadowRoot!;
    expect(form.querySelector("wt-top-bar")?.heading).toContain("Ana ·");
    expect(form.querySelector("[name=attendanceTime0]")).toHaveProperty("value", "10:00");
    expect(form.querySelector("[name=attendanceTime1]")).toHaveProperty("value", "18:30");
    expect(form.textContent).toContain("Waitron: 18:00 · Ana asked for 18:30.");
    await change(form, "attendanceTime1", time!);
    expect(form.textContent).toContain(`Worked would be ${total}`);
    await change(form, "attendanceReason", "Confirmed with the shift lead");
    expect(form.querySelector("[data-save]")?.textContent).toBe("Save and send to Ana");
    await click(form, "[data-save]");
    await expect
      .poll(() => m.commands[0])
      .toMatchObject({
        action: "propose",
        date: "2026-10-14",
        replaces: "request-1",
        reason: "Confirmed with the shift lead",
        changes: [
          { target: { entryId: "out-1" }, at: `2026-10-14T${utc}:00.000Z`, offsetMinutes: 120 },
        ],
      });
  },
);

it("resending a disputed edit leaves the unchanged worker time out of the new proposal", async () => {
  const { m, open } = await savedEdit();
  const out = m.data.day.record.entries[0]!;
  m.data.day.record.entries.unshift({
    ...out,
    entry: { ...out.entry, entryId: "in-1", entryKind: "in", eventAt: "2026-10-14T08:00:00.000Z" },
  });
  const dispute: CorrectionItem = {
    ...item,
    direction: "manager_proposal",
    status: "disputed",
    requestedByPersonId: "manager",
    workerVersion: {
      changes: [
        {
          target: { entryId: "out-1" },
          at: out.entry.eventAt,
          offsetMinutes: out.entry.offsetMinutes,
        },
      ],
    },
  };
  m.data.items = [dispute];
  m.data.day.items = [dispute];
  const editor = await open();
  await change(editor.shadowRoot!, "attendanceTime0", "09:30");
  await change(editor.shadowRoot!, "attendanceReason", "Confirmed the start");
  await click(editor.shadowRoot!, "[data-save]");
  await expect.poll(() => m.commands.length).toBe(1);
  expect(m.commands[0]).toMatchObject({
    replaces: dispute.id,
    changes: [{ target: { entryId: "in-1" }, at: "2026-10-14T07:30:00.000Z", offsetMinutes: 120 }],
  });
});

it("a changed live day preserves an edited proposal, blocks its stale submission, and retains the new history", async () => {
  const { m, open } = await savedEdit({ live: true });
  const dialog = await open();
  await change(dialog.shadowRoot!, "attendanceReason", "Count the actual finish");
  m.data.day = {
    ...m.data.day,
    revision: "external-change",
    items: [{ ...item, status: "disputed" }],
  };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(
      () =>
        m.root
          .querySelector("workforce-hours-day-dialog")
          ?.shadowRoot?.querySelector("wt-disclosure")?.textContent,
    )
    .toContain("Disputed");
  await dialog.updateComplete;
  expect(
    (dialog.shadowRoot!.querySelector("[name=attendanceReason]") as HTMLElement & { value: string })
      .value,
  ).toBe("Count the actual finish");
  expect(
    (dialog.shadowRoot!.querySelector("[data-save]") as HTMLElement & { disabled: boolean })
      .disabled,
  ).toBe(true);
  expect(dialog.shadowRoot!.textContent).toContain("The attendance record changed.");
  expect(
    [...m.root.querySelectorAll("[role=status]")].map((status) => status.textContent).join(),
  ).toContain("The attendance record changed.");
  dialog.dispatchEvent(
    new CustomEvent("correction-save", {
      detail: { changes: item.changes, reason: "Count the actual finish" },
      bubbles: true,
      composed: true,
    }),
  );
  expect(m.commands).toEqual([]);
});
it("keeps a refused proposal in the editor alone", async () => {
  const { m, open } = await savedEdit();
  const dialog = await open();
  await change(dialog.shadowRoot!, "attendanceReason", "The real end");
  await change(dialog.shadowRoot!, "attendanceTime0", "19:00");
  m.refuse("correction.not_permitted");
  await click(dialog.shadowRoot!, "[data-save]");
  await expect.poll(() => dialog.error).toContain("cannot authorise");
  expect(dayRefusal(m.root)).toBe("");
  dialog.dispatchEvent(new CustomEvent("correction-cancel"));
  await expect.poll(() => dialog.open).toBe(false);
  expect(dayRefusal(m.root)).toBe("");
});
it("a refused proposal naming reason marks the field and retains the draft for a retry", async () => {
  const { m, open } = await savedEdit();
  const dialog = await open();
  await change(dialog.shadowRoot!, "attendanceReason", "The real end");
  await change(dialog.shadowRoot!, "attendanceTime0", "19:00");
  m.refuse("management.request_invalid", "reason");
  await click(dialog.shadowRoot!, "[data-save]");
  await expect
    .poll(
      () =>
        (
          dialog.shadowRoot!.querySelector("[name=attendanceReason]") as HTMLElement & {
            error: string;
          }
        ).error,
    )
    .toBe("Check the reason for the change.");
  expect(
    (dialog.shadowRoot!.querySelector("[data-save]") as HTMLElement & { disabled: boolean })
      .disabled,
  ).toBe(false);
  m.refuse(null);
  await click(dialog.shadowRoot!, "[data-save]");
  await expect.poll(() => (dialog as LitElement & { open: boolean }).open).toBe(false);
  expect(m.commands).toHaveLength(2);
});
it("a worker's dispute delivered by the live feed updates the mounted manager detail", async () => {
  const m = await mount({ live: true });
  const clockedHours = {
    times: [
      { kind: "in" as const, at: "2026-10-14T08:00:00Z", offsetMinutes: 120, automatic: false },
      { kind: "out" as const, at: "2026-10-14T16:00:00Z", offsetMinutes: 120, automatic: false },
    ],
    minutes: [480],
  };
  m.data.items = [
    {
      ...item,
      direction: "manager_proposal",
      status: "waiting-worker",
      requestedByPersonId: "manager",
    },
  ];
  m.data.day = { ...m.data.day, items: m.data.items };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => m.reads.filter((r) => r.path.includes("/hours?")).length)
    .toBeGreaterThan(1);
  await change(m.root, "attendancePerson", "worker");
  await clickDay(m.root);
  const dialog = () => m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
  await expect
    .poll(() => dialog()?.querySelector("[data-waiting]")?.textContent)
    .toContain("Waiting for Ana");
  expect(dialog()!.querySelector("wt-disclosure")?.textContent).toContain("Waiting for the worker");
  expect(dialog()!.querySelector("[data-approve], [data-decline], [data-approve-day]")).toBeNull();
  expect(dialog()!.querySelector("[data-edit-day]")).toBeTruthy();
  m.data.items = [
    {
      ...m.data.items[0]!,
      comparison: {
        clocked: clockedHours,
        requested: {
          ...clockedHours,
          times: [
            clockedHours.times[0]!,
            { ...clockedHours.times[1]!, at: "2026-10-14T16:30:00Z" },
          ],
          minutes: [510],
        },
        worker: clockedHours,
        rota: [],
      },
      status: "disputed",
      responseEntryIds: ["worker-response"],
      workerVersion: {
        changes: [
          { target: { entryId: "out-1" }, at: "2026-10-14T16:00:00.000Z", offsetMinutes: 120 },
        ],
      },
      history: [
        ...item.history,
        {
          ...item.history[0]!,
          entryId: "worker-response",
          correctionStatus: "disputed",
          recordedAt: "2026-10-15T06:00:00Z",
          correctionReason: "I left at the original time",
          extension: { ...item.history[0]!.extension!, respondsToEntryId: "request-1" },
        },
      ],
    },
  ];
  m.data.day = { ...m.data.day, revision: "worker-response", items: m.data.items };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => dialog()?.querySelector("[data-waiting]")?.textContent)
    .toContain("I left at the original time");
  expect(dialog()!.querySelector("wt-disclosure")!.textContent).toContain("Recorded response");
  const card = dialog()!.querySelector("[data-waiting]")!;
  expect(card.textContent).toMatch(/You proposed[\s\S]*18:30[\s\S]*Ana says[\s\S]*18:00/);
  expect(card.textContent).toContain("I left at the original time");
  expectDecisionFooter(dialog()!, "/approvals");
  expect(m.commands).toEqual([]);
});

it("a direct Edit adds one missing clock-out to an unfinished shift without inventing a clock-in", async () => {
  const m = await mount({ empty: true });
  const out = day.record.entries[0]!;
  m.data.day.record.entries = [
    {
      ...out,
      author: { kind: "worker", personId: "worker" },
      entry: {
        ...out.entry,
        entryId: "in-1",
        entryKind: "in",
        eventAt: "2026-10-14T08:00:00.000Z",
        recordedByPersonId: "worker",
        sequenceNo: 1,
      },
    },
  ];
  await change(m.root, "attendancePerson", "worker");
  await clickDay(m.root);
  const dayRoot = () => m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
  await expect
    .poll(() => dayRoot()?.querySelector("[data-entry-kind]")?.textContent)
    .toBe("Clock in");
  await click(dayRoot()!, "[data-edit-day]");
  const form = m.root.querySelector<LitElement>("workforce-attendance-correction-dialog")!;
  await form.updateComplete;
  expect(form.shadowRoot!.querySelector("[name=attendanceTime0]")).toHaveProperty("value", "10:00");
  expect(form.shadowRoot!.querySelector("[name=attendanceTime1]")).toHaveProperty("value", "");
  await change(form.shadowRoot!, "attendanceTime1", "20:30");
  await change(form.shadowRoot!, "attendanceReason", "Missed the finish");
  await click(form.shadowRoot!, "[data-save]");
  await expect.poll(() => m.commands.length).toBe(1);
  expect(m.commands[0]).toEqual({
    action: "propose",
    personId: "worker",
    expectedRevision: "revision-1",
    commandId: expect.any(String),
    changes: [
      { target: { missingKind: "out" }, at: "2026-10-14T18:30:00.000Z", offsetMinutes: 120 },
    ],
    reason: "Missed the finish",
    date: "2026-10-14",
  });
});

it("a failed lookup can be retried and does not keep announcing a load while showing its refusal", async () => {
  const m = await mount({ lookupFailure: true });
  expect(m.root.textContent).not.toContain("Reading attendance");
  m.allowReads();
  await click(m.root, "[data-read-error] [data-first-read-retry]");
  await expect
    .poll(() => m.root.querySelector("wt-combobox")?.options)
    .toContainEqual({ value: "worker", label: "Ana Worker" });
  expect(m.root.querySelector("[data-read-error]")).toBeNull();
});

it("a pending day's late answer stays hidden when the selection changes without opening another day", async () => {
  const m = await mount();
  const late = deferred<AttendanceDayView>();
  m.hold("personId=worker", late.promise);
  await clickDay(m.root);
  await change(m.root, "attendancePerson", "manager");
  late.resolve(day);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await m.el.updateComplete;
  expect(m.root.querySelector("[data-day], workforce-hours-day-dialog")).toBeNull();
});
it("retries a failed live refresh inside the open day and restores its actions", async () => {
  const m = await mount({ live: true, own: true });
  await details(m.root);
  const dialog = () => m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
  await expect.poll(() => dialog()?.querySelector("[data-own-hours]")).toBeTruthy();
  m.failReads();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => dialog()?.querySelector("[data-first-read-retry]")).toBeTruthy();
  expect(m.root.querySelector("[data-read-error]")).toBeNull();
  expect(dialog()!.querySelector("wt-disclosure")?.textContent).toContain("Closed the shop late");
  m.allowReads();
  await click(dialog()!, "[data-first-read-retry]");
  await expect.poll(() => dialog()?.querySelector("[data-own-hours]")).toBeTruthy();
  expect(dialog()!.querySelector("[data-first-read-retry]")).toBeNull();
});
it("a day for the wrong person is refused without exposing its history", async () => {
  const m = await mount();
  m.hold("/day?", Promise.resolve({ ...day, personId: "foreign" }));
  await clickDay(m.root);
  await expect.poll(() => m.root.querySelector("[data-read-error]")).not.toBeNull();
  expect(m.root.querySelector("[data-day], workforce-hours-day-dialog")).toBeNull();
});
it("shows a negative offset's recorded wall time, automatic authors, worker acknowledgment and stored self-approval", async () => {
  const m = await mount();
  const automatic = {
    ...day.record.entries[0]!,
    entry: {
      ...day.record.entries[0]!.entry,
      recordedByPersonId: null,
      offsetMinutes: -240,
      extension: {
        authorKind: "automatic" as const,
        direction: null,
        missingEntryKind: null,
        respondsToEntryId: null,
        payPeriodClosureId: null,
      },
    },
    confirmedByWorker: true,
    selfApproved: true,
  };
  m.data.day = {
    ...m.data.day,
    record: {
      ...m.data.day.record,
      entries: [
        automatic,
        {
          ...automatic,
          effective: false,
          author: { kind: "manager", personId: "retired-manager" },
          entry: {
            ...item.history[0]!,
            recordedByPersonId: "retired-manager",
            extension: {
              ...item.history[0]!.extension!,
              missingEntryKind: "out",
              selfApproved: true,
            },
          },
        },
      ],
    },
  };
  await details(m.root);
  const text = dayWindow(m.root)!.querySelector("wt-disclosure")!.textContent!;
  expect(text).toContain("Wed 14 Oct, 12:00");
  expect(text).toContain("Automatic");
  expect(text).toContain("Confirmed by the worker");
  expect(text).toContain("Self-approved by an admin");
  expect(text).toContain("retired-manager");
});

it("a replaced automatic finish remains visible as history but is not described as still counting", async () => {
  const m = await mount();
  m.data.day = {
    ...m.data.day,
    record: { ...m.data.day.record, entries: [{ ...day.record.entries[0]!, effective: false }] },
  };
  await details(m.root);
  expect(dayWindow(m.root)!.querySelector("wt-disclosure")!.textContent).toContain(
    "Wed 14 Oct, 18:00",
  );
  expect(dayWindow(m.root)!.querySelector("wt-disclosure")!.textContent).not.toContain(
    "already counts",
  );
});
it("the proposal's own recovery controls check a lost command before explicitly resending the same body", async () => {
  const options = { exportFailure: true };
  const { m, open } = await savedEdit(options);
  const form = await open();
  await change(form.shadowRoot!, "attendanceReason", "Late close");
  await change(form.shadowRoot!, "attendanceTime0", "19:00");
  m.refuse("lost");
  m.receipt(null, true);
  await click(form.shadowRoot!, "[data-save]");
  const panel = () =>
    form.shadowRoot!.querySelector("[data-first-read-failed][data-stage=unreachable]");
  await expect
    .poll(() => panel()?.querySelector("[role=alert]")?.textContent?.trim())
    .toBe("Can't reach the box.");
  await expect
    .poll(
      () =>
        panel()?.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-first-read-retry]")
          ?.loading,
    )
    .toBe(false);
  expect(form.shadowRoot!.querySelector(".manager-fields")!.firstElementChild).toBe(panel());
  expect(form.shadowRoot!.querySelector("[data-retry-command]")).toBeNull();
  const why = form
    .shadowRoot!.querySelector("wt-textarea")!
    .shadowRoot!.querySelector("[part=field]")!;
  const time = form
    .shadowRoot!.querySelector("[name=attendanceTime0]")!
    .shadowRoot!.querySelector("[part=field]")!;
  expect(getComputedStyle(why.querySelector("textarea")!).color).toBe(
    getComputedStyle(time.querySelector("input")!).color,
  );
  expect(getComputedStyle(why).borderStyle).toBe("dashed");
  expect(getComputedStyle(why).backgroundColor).toBe(getComputedStyle(time).backgroundColor);
  expect(getComputedStyle(why, "::after").content).toBe("none");
  options.exportFailure = false;
  m.receipt(null);
  form.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => form.shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!.activeElement?.localName)
    .toBe("h2");
  expect(m.commands).toHaveLength(1);
  expect(
    form.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-textarea"]>(
      '[name="attendanceReason"]',
    )!.value,
  ).toBe("Late close");
  await expect.poll(() => form.shadowRoot!.querySelector("[data-retry-command]")).not.toBeNull();
  expect(m.reads.filter((r) => r.path.includes("export-options"))).toHaveLength(2);
  const original = structuredClone(m.commands[0]);
  m.refuse(null);
  await click(form.shadowRoot!, "[data-retry-command]");
  await expect.poll(() => form.open).toBe(false);
  expect(m.commands).toEqual([original, original]);
});

it("a failed Hours reread can be retried before choosing a date, and passive lookup refresh keeps the current day", async () => {
  const m = await mount({ live: true });
  m.failReads();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("[data-read-error]")).not.toBeNull();
  m.allowReads();
  await click(m.root, "[data-read-error] [data-first-read-retry]");
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeNull();
  expect(m.commands).toEqual([]);
  await details(m.root);
  const view = dayWindow(m.root)!.querySelector("wt-disclosure")!.textContent;
  const count = m.reads.filter((read) => read.path.endsWith("lookups")).length;
  m.liveData!.invalidate([{ type: "persons" }]);
  await expect
    .poll(() => m.reads.filter((read) => read.path.endsWith("lookups")).length)
    .toBeGreaterThan(count);
  expect(dayWindow(m.root)!.querySelector("wt-disclosure")!.textContent).toBe(view);
});

it.each([
  ["en-GB", "These times cannot be applied to the current record."],
  ["es-ES", "Estas horas no se pueden aplicar al registro actual."],
] as const)("keeps incompatible times off Hours in %s", async (language, message) => {
  setLocale(language);
  const m = await mount({ live: true });
  await details(m.root);
  expect(dayRefusal(m.root)).toBe("");
  m.data.day = {
    ...m.data.day,
    revision: "incompatible",
    items: [{ ...item, readyToApply: false }],
  };
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect
    .poll(() => m.root.querySelector("workforce-hours-day-dialog")?.view?.revision)
    .toBe("incompatible");
  expect(dayRefusal(m.root)).toBe("");
  expect(dayWindow(m.root)!.textContent).not.toContain(message);
  expect(dayWindow(m.root)!.querySelector('[href="/approvals"]')).toBeTruthy();
  expect(m.commands).toEqual([]);
});

it("names Hours when the box refuses the staff list", async () => {
  const m = await mount({ lookupFailure: "server" });
  expect(m.root.querySelector("[data-read-error]")?.textContent).toContain(
    "Hours could not be loaded.",
  );
});

it("Try again reads a lookups read that failed after the page loaded", async () => {
  const m = await mount({ live: true });
  m.failLookups();
  m.liveData!.invalidate([{ type: "persons" }]);
  await expect.poll(() => m.root.querySelector("[data-read-error]")).not.toBeNull();
  const panel = m.root.querySelector("[data-read-error]")!;
  const bounds = panel.getBoundingClientRect();
  expect([
    bounds.top - panel.previousElementSibling!.getBoundingClientRect().bottom,
    panel.nextElementSibling!.getBoundingClientRect().top - bounds.bottom,
  ]).toEqual([16, 16]);
  m.allowReads();
  await click(m.root, "[data-read-error] [data-first-read-retry]");
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeNull();
});

it("retries a failed first Totals read without guessing the venue month", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours");
  const reads: string[] = [];
  const request = createRequest({
    fetchImpl: async (path) => {
      reads.push(path);
      if (reads.length === 1) return new Response("", { status: 403 });
      return Response.json({ today: "2025-12-31", people: [] });
    },
  });
  const { el } = await mountWidget<Screen & { totalsOnly: boolean }>(
    "dashboard-attendance-corrections-screen",
    { request, totalsOnly: true },
  );
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-first-read-retry]")).toBeTruthy();
  expect(root.querySelector("[data-step]")).toBeNull();
  await click(root, "[data-first-read-retry]");
  await expect
    .poll(() => root.querySelector("[data-hours-period]")?.textContent)
    .toContain("December 2025");
  expect(reads).toEqual(["/management-api/attendance/totals", "/management-api/attendance/totals"]);
  const save = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  onTestFinished(() => save.mockRestore());
  await click(root, "[data-payroll]");
  expect(reads.at(-1)).toBe("/management-api/attendance/totals.xlsx?month=2025-12");
  await expect
    .poll(() => save.mock.contexts[0])
    .toMatchObject({ download: "payroll-2025-12.xlsx" });
});

it("opens only Totals for a rota manager even at a Days address", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours/month/2026-12");
  const november = deferred<Response>();
  const refused = deferred<Response>();
  const reads: string[] = [];
  const request = createRequest({
    fetchImpl: async (path) => {
      reads.push(path);
      if (path.includes("totals.xlsx"))
        return path.endsWith("2026-11") ? refused.promise : new Response("payroll");
      if (path.endsWith("month=2026-11")) return november.promise;
      if (!path.includes("/totals?")) return new Response("", { status: 403 });
      return Response.json({
        today: "2026-12-30",
        people: [],
        monthClose: {
          timeZone: "Europe/Madrid",
          scheduledCloseAt: "2027-01-08T04:00:00.000Z",
          canEdit: false,
          closedAt: null,
          holidayCoverageComplete: true,
          graceDays: 3,
        },
      });
    },
  });
  const { el } = await mountWidget<Screen & { totalsOnly: boolean }>(
    "dashboard-attendance-corrections-screen",
    { request, totalsOnly: true },
  );
  await expect.poll(() => reads).toEqual(["/management-api/attendance/totals?month=2026-12"]);
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("wt-data-table")).toBeTruthy();
  expect(root.querySelector("wt-tabs, [data-export], workforce-hours-view")).toBeNull();
  const payroll = () => root.querySelector<HTMLElement>("[data-payroll]");
  expect(payroll()?.textContent?.trim()).toBe("Download for payroll so far (XLSX)");
  const save = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  onTestFinished(() => save.mockRestore());
  await click(root, "[data-payroll]");
  await expect.poll(() => save.mock.calls.length).toBe(1);
  expect(reads.at(-1)).toBe("/management-api/attendance/totals.xlsx?month=2026-12");
  expect(save.mock.contexts[0]).toMatchObject({ download: "payroll-2026-12.xlsx" });
  expect(root.querySelector("[data-month-close]")?.textContent).toContain("Month closes 8 Jan");
  expect(root.querySelector("[data-month-close] [href]")).toBeNull();
  el.style.width = "948px";
  expect(root.querySelector("wt-data-table")!.getBoundingClientRect().width).toBe(948);
  await click(root, "[data-step=previous]");
  await expect.poll(() => reads.at(-1)).toContain("month=2026-11");
  expect(root.querySelector("[data-month-close]")).toBeNull();
  expect(root.querySelector("[data-step=today]")?.hasAttribute("disabled")).toBe(false);
  expect(root.querySelector("[data-step=next]")?.hasAttribute("disabled")).toBe(false);
  expect(payroll()?.textContent?.trim()).toBe("Download for payroll so far (XLSX)");
  expect(payroll()).toHaveProperty("disabled", true);
  november.resolve(
    Response.json({
      today: "2026-12-30",
      people: [],
      monthClose: { closedAt: "2026-12-05T04:00:00Z", timeZone: "Europe/Madrid" },
    }),
  );
  await expect.poll(() => payroll()?.textContent?.trim()).toBe("Download for payroll (XLSX)");
  await click(root, "[data-payroll]");
  await click(root, "[data-step=next]");
  await expect.poll(() => reads.at(-1)).toContain("totals?month=2026-12");
  refused.resolve(new Response("", { status: 500 }));
  await expect
    .poll(() => root.querySelector('[role="alert"]')?.textContent)
    .toContain("Request unsuccessful, please try again.");
  const refusal = root.querySelector('[role="alert"]')!.getBoundingClientRect();
  expect(refusal.top - root.querySelector(".heading")!.getBoundingClientRect().bottom).toBe(16);
  await expect.poll(() => root.querySelector("wt-data-table")).toBeTruthy();
});

it("keeps the narrower Hours page for a week without tabs", async () => {
  const { root } = await mount({ weekly: true });
  await expect.poll(() => root.querySelector("workforce-hours-view")).toBeTruthy();
  (root.host as HTMLElement).style.width = "1050px";
  expect(root.querySelector("wt-tabs")).toBeNull();
  expect(root.querySelector(".heading")!.getBoundingClientRect().width).toBe(760);
});

it("keeps the full heading width and carries the month from Days to Totals and back", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours");
  const { root, reads } = await mount({ canExport: true });
  const tab = (name: string) =>
    Array.from(
      root
        .querySelector("wt-tabs")
        ?.shadowRoot?.querySelectorAll<HTMLButtonElement>("[role=tab]") ?? [],
    ).find((button) => button.textContent.includes(name));
  (root.host as HTMLElement).style.width = "1050px";
  const width = () => root.querySelector("wt-tabs")!.getBoundingClientRect().width;
  const headingRight = () => root.querySelector(".heading")!.getBoundingClientRect().right;
  await expect.poll(() => root.querySelector("[data-export]")).toBeTruthy();
  await expect.poll(() => root.querySelector("workforce-hours-view")).toBeTruthy();
  const tabsTop = () => root.querySelector("wt-tabs")!.getBoundingClientRect().top;
  const daysTop = tabsTop();
  const daysList = root.querySelector("workforce-hours-view")!.getBoundingClientRect().width;
  const daysRight = headingRight();
  const daysWidth = width();
  expect(tab("Totals")).toBeTruthy();
  tab("Totals")!.click();
  await expect.poll(() => root.querySelector("wt-data-table")).toBeTruthy();
  expect(width()).toBe(1050);
  expect(daysWidth).toBe(width());
  expect(headingRight()).toBe(daysRight);
  expect.soft(tabsTop()).toBe(daysTop);
  expect.soft(daysList).toBe(760);
  expect(root.querySelector("wt-data-table")!.getBoundingClientRect().width).toBe(1050);
  expect(location.pathname).toBe("/hours/tab/totals/month/2026-10");
  expect(root.querySelector("[data-export], workforce-hours-view")).toBeNull();
  root.querySelector<HTMLElement>("[data-step=previous]")!.click();
  await expect
    .poll(() => reads.some((read) => read.path.endsWith("/totals?month=2026-09")))
    .toBe(true);
  tab("Days")!.click();
  await expect.poll(() => root.querySelector("workforce-hours-view")).toBeTruthy();
  expect(location.pathname).toBe("/hours/month/2026-09");
  expect(reads.some((read) => read.path.includes("date=2026-09-01"))).toBe(true);
});

it("opens the selected worker's totals from Days and keeps the month and person on Back", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  const address = "/hours/month/2026-10/person/worker";
  history.replaceState(null, "", address);
  const { root } = await mount();
  const card = () => root.querySelector("dashboard-hours-balance")?.shadowRoot;
  await expect
    .poll(() => card()?.querySelector("dd")?.textContent.replace(/\s+/g, " ").trim())
    .toBe("4 h 30 min, of which 4 h by 31 Dec 2026");
  expect
    .soft(card()!.querySelector("dd")!.textContent)
    .toContain("4\u00a0h\u00a030\u00a0min, of which 4\u00a0h by 31\u00a0Dec\u00a02026");
  expect(card()!.querySelector("dd:last-child")!.textContent.trim()).toBe("5 of 30 days");
  const opener = card()!.querySelector<HTMLElement>("wt-button")!;
  expect(opener.getBoundingClientRect().width).toBeGreaterThan(0);
  expect(opener.shadowRoot!.querySelector("a")?.getAttribute("href")).toBe(
    address + "/totals-person/worker",
  );
  opener.click();
  await expect.poll(() => location.pathname).toBe(address + "/totals-person/worker");
  await expect
    .poll(() => root.querySelector("wt-modal[data-person-totals][open]")?.textContent)
    .toContain("Time off owed");
  history.back();
  await expect.poll(() => location.pathname).toBe(address);
  await expect.poll(() => opener.matches(":focus-within")).toBe(true);
});

it("shows work before the current job without a monthly sum and keeps the balance", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours/month/2026-10/person/worker/totals-person/worker");
  const { root } = await mount({ totalsToday: "2026-11-15", beforeJob: true });
  const dialog = () => root.querySelector("[data-person-totals][open]");
  await expect.poll(() => dialog()?.textContent).toContain("Time off owed");
  const month = dialog()!.querySelector("wt-card")!;
  expect(month.querySelector("wt-sum-lines")).toBeNull();
  expect(month.textContent).toContain("2 h");
});

it("shows the full year worked before the current contract starts counting", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours/month/2026-10/person/worker/totals-person/worker");
  const { root } = await mount({ totalsToday: "2027-01-15", beforeJob: true, priorYear: true });
  const dialog = () => root.querySelector("[data-person-totals][open]");
  await expect.poll(() => dialog()?.textContent).toContain("Time off owed");
  const years = [...dialog()!.querySelectorAll("wt-card")].filter((card) =>
    card.textContent.includes("Hours in 2026"),
  );
  expect(years).toHaveLength(1);
  expect(years[0]!.textContent).toContain("8 h");
});

it("keeps earlier holidays separate from the current allowance on Days", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours/month/2026-10/person/worker");
  const { root } = await mount({ carriedDays: 3 });
  const holiday = () =>
    root.querySelector("dashboard-hours-balance")?.shadowRoot?.querySelector("dd:last-child");
  await expect.poll(holiday).toBeTruthy();
  expect(holiday()!.textContent.replace(/\s+/g, " ").trim()).toBe("30 of 30 days and 3 from 2025");
});

it.each([
  ["2027-01-01", undefined],
  ["2026-10-16", "2026-10-15"],
])(
  "shows a shortfall without work or holiday still due on %s with contract end %s",
  async (totalsToday, ending) => {
    const prior = location.href;
    onTestFinished(() => history.replaceState(null, "", prior));
    history.replaceState(null, "", "/hours/month/2026-10/person/worker");
    const { root } = await mount({ totalsToday, ending });
    const button = () =>
      root
        .querySelector("dashboard-hours-balance")
        ?.shadowRoot?.querySelector<HTMLElement>("wt-button");
    await expect.poll(button).toBeTruthy();
    button()!.click();
    const year = () => root.querySelector("[data-person-totals] wt-card:last-child");
    await expect.poll(() => year()?.textContent).toContain("Hours in 2026");
    const month = root.querySelector("[data-person-totals] wt-sum-lines")!;
    expect(month.shadowRoot!.querySelector("dt.total")!.textContent.trim()).toBe(
      totalsToday === "2026-10-16" ? "Difference at month end" : "Difference",
    );
    const sum = year()!.querySelector("wt-sum-lines")!.shadowRoot!;
    expect(sum.textContent).toContain("Under the contract");
    expect(sum.querySelector("dt")!.textContent.trim()).toBe("Worked");
    expect(year()!.textContent).not.toContain("Of which");
  },
);

it("retries a failed live refresh in the totals window while Days stays open", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours/month/2026-10/person/worker");
  const m = await mount({ live: true });
  const button = () =>
    m.root
      .querySelector("dashboard-hours-balance")
      ?.shadowRoot?.querySelector<HTMLElement>("wt-button");
  await expect.poll(button).toBeTruthy();
  button()!.click();
  const dialog = () => m.root.querySelector("[data-person-totals][open]");
  await expect.poll(() => dialog()?.textContent).toContain("Time off owed");
  m.failReads();
  m.liveData!.invalidate([{ type: "sales" }]);
  const retry = () => dialog()?.querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).toBeTruthy();
  m.allowReads();
  retry()!.click();
  await expect.poll(() => dialog()?.textContent).toContain("Time off owed");
});

it("retries Days and the balance from a single page notice", async () => {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours/month/2026-10/person/worker");
  const m = await mount({ live: true });
  const card = () => m.root.querySelector("dashboard-hours-balance")?.shadowRoot;
  await expect.poll(() => card()?.querySelector("dd")).toBeTruthy();
  m.failReads();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeTruthy();
  await expect.poll(() => card()?.querySelector("dd")).toBeNull();
  expect(card()?.querySelector("[data-first-read-retry]")).toBeNull();
  m.allowReads();
  await click(m.root, "[data-read-error] [data-first-read-retry]");
  await expect.poll(() => card()?.querySelector("dd")).toBeTruthy();
});

function openWorkerTotals() {
  const prior = location.href;
  onTestFinished(() => history.replaceState(null, "", prior));
  history.replaceState(null, "", "/hours/month/2026-10/person/worker/totals-person/worker");
}

it.each([
  [true, "Pay the 2 h 6 min left from August and September, or give time off?"],
  [false, "Pay 3 h 30 min from September, or give time off?"],
] as const)("confirms Keep after a lost reply (reduced %s)", async (reduced, question) => {
  openWorkerTotals();
  const requests: unknown[] = [];
  const { root } = await mount({ keep: { reduced, requests } });
  const dialog = () => root.querySelector("[data-person-totals][open]");
  const text = () => dialog()?.textContent.replace(/\s+/g, " ");
  await expect.poll(text).toContain(question);
  const keep = () =>
    Array.from(dialog()!.querySelectorAll("wt-button")).find(
      (b) => b.textContent.trim() === "Keep as time off",
    );
  expect(text()?.match(/Add to payroll…/g)).toHaveLength(1);
  keep()!.click();
  const footer = () => dialog()?.querySelector("wt-form-actions")?.error;
  await expect.poll(footer).toBe("This browser could not connect to Waitron.");
  expect(text()).not.toContain("This browser could not connect to Waitron.");
  keep()!.click();
  await expect.poll(() => confirmation(root)).toBe("Saved");
  await expect.poll(keep).toBeUndefined();
  await expect.poll(() => root.activeElement?.textContent.trim()).toBe("Add to payroll…");
  expect(text()).not.toContain(question);
  await expect.poll(text).toContain("Add to payroll…");
  const choice = { employmentId: "job", months: reduced ? ["2026-08", "2026-09"] : ["2026-09"] };
  expect(requests).toEqual([choice, choice]);
});

it("retries the same payroll addition after losing the answer and confirms it was saved", async () => {
  openWorkerTotals();
  const requests: unknown[] = [];
  const { root } = await mount({ keep: { payroll: true, reduced: true, requests } });
  const button = (label: string) =>
    Array.from(root.querySelectorAll<HTMLElement>("wt-modal[open] wt-button")).find(
      (b) => b.textContent.trim() === label,
    );
  await expect.poll(() => button("Keep as time off")).toBeTruthy();
  expect(button("Add to payroll…")).toBeTruthy();
  button("Add to payroll…")!.click();
  await expect.poll(() => button("Cancel")).toBeTruthy();
  button("Cancel")!.click();
  await expect.poll(() => root.querySelector("[data-payroll]")).toBeNull();
  expect(root.activeElement).toBe(button("Add to payroll…"));
  button("Add to payroll…")!.click();
  const windowText = () =>
    root.querySelector("wt-modal[data-payroll]")?.shadowRoot?.querySelector("[role=alert]")
      ?.textContent;
  await expect
    .poll(() => root.querySelector("wt-modal[data-payroll]")?.querySelector("wt-sum-lines")?.total)
    .toBe("€26.46");
  const payroll = root.querySelector("wt-modal[data-payroll]")!;
  const minutes = payroll.querySelectorAll("wt-number-stepper")[1]!;
  minutes.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "5" } }));
  await expect.poll(() => payroll.querySelector("wt-sum-lines")?.total).toBe("€26.25");
  button("Save")!.click();
  await expect.poll(windowText).toContain("This browser could not connect to Waitron.");
  button("Save")!.click();
  await expect.poll(() => confirmation(root)).toBe("Saved");
  expect(button("Keep as time off")).toBeUndefined();
  expect(root.querySelector("wt-modal[data-payroll]")).toBeNull();
  await expect.poll(() => root.activeElement?.textContent.trim()).toBe("Add to payroll…");
  expect(requests[0]).toEqual({
    id: expect.stringMatching(/^[a-f0-9-]{36}$/),
    employmentId: "job",
    month: "2026-10",
    workedMinutes: 125,
    holidayDays: 0,
    answersQuestion: true,
    seen: { totalMinutes: 270, holidaysLeft: 5 },
  });
  expect(requests).toEqual([requests[0], requests[0]]);
});

it("shows the updated balance after another manager answers and returns to the available action", async () => {
  openWorkerTotals();
  history.replaceState(null, "", "/hours/tab/totals/month/2026-10/totals-person/worker");
  const options = { owedMinutes: 270, keep: { payroll: true, reduced: false, requests: [] } };
  const { root, refuse } = await mount(options);
  const add = () => root.querySelector<HTMLElement>("[data-add-payroll]");
  await expect.poll(add).toBeTruthy();
  add()!.click();
  const panel = () =>
    root.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal[data-payroll]");
  await expect.poll(panel).toBeTruthy();
  const modal = panel()!;
  options.owedMinutes = 60;
  refuse("hours_owed.changed");
  const save = modal.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[variant=primary]",
  )!;
  save.click();
  await expect.poll(() => modal.textContent).toContain("1 h");
  expect(save.disabled).toBe(true);
  modal.querySelector<HTMLElement>("[slot=cancel]")!.click();
  await expect.poll(panel).toBeNull();
  expect(modal.open).toBe(false);
  await expect.poll(() => root.activeElement).toBe(add());
});

it("can still pay days when another manager has settled the hours", async () => {
  openWorkerTotals();
  const requests: unknown[] = [];
  const options = {
    ending: "2026-10-10",
    daysOnly: false,
    keep: { payroll: true, reduced: false, requests },
  };
  const { root, refuse } = await mount(options);
  const add = () => root.querySelector<HTMLElement>("[data-add-payroll]");
  await expect.poll(add).toBeTruthy();
  add()!.click();
  const panel = () => root.querySelector("wt-modal[data-payroll]")!;
  await expect.poll(panel).toBeTruthy();
  const save = () => panel().querySelector<HTMLElement>("wt-button[variant=primary]")!;
  options.daysOnly = true;
  refuse("hours_owed.changed");
  save().click();
  await expect.poll(() => panel().querySelectorAll("wt-number-stepper").length).toBe(1);
  refuse(null);
  save().click();
  await expect.poll(() => requests[1]).toMatchObject({ workedMinutes: 0, holidayDays: 5 });
});

it("keeps the typed hours against a refreshed balance and stops saving a closed month", async () => {
  openWorkerTotals();
  const requests: unknown[] = [];
  const options = {
    owedMinutes: 270,
    keep: { separate: true, payroll: true, reduced: false, requests },
  };
  const { root, refuse, failReads, allowReads } = await mount(options);
  const add = () =>
    Array.from(root.querySelectorAll<HTMLElement>("[data-person-totals] wt-button"))
      .filter((b) => b.textContent.trim() === "Add to payroll…")
      .at(-1);
  await expect.poll(add).toBeTruthy();
  add()!.click();
  const panel = () => root.querySelector("wt-modal[data-payroll]")!;
  await expect.poll(panel).toBeTruthy();
  panel()
    .querySelector("wt-number-stepper")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "1" } }));
  await expect.poll(() => panel().querySelector("wt-sum-lines")?.total).toBe("€18.90");
  const save = () =>
    panel().querySelector("wt-button[variant=primary]") as HTMLElement & { disabled: boolean };
  const message = () => panel().shadowRoot?.querySelector("[role=alert]")?.textContent;
  options.owedMinutes = 150;
  failReads();
  refuse("hours_owed.changed");
  save().click();
  await expect.poll(message).toContain("The hours owed have changed.");
  const retry = () => panel().querySelector<HTMLElement>("[data-first-read-retry]");
  await expect.poll(retry).toBeTruthy();
  expect(save().disabled).toBe(true);
  allowReads();
  retry()!.click();
  await expect.poll(() => panel().textContent).toContain("2 h 30 min");
  expect(save().disabled).toBe(false);
  refuse("hours_owed.month_closed");
  save().click();
  await expect.poll(message).toContain("The month is closed.");
  expect(requests[1]).toMatchObject({ workedMinutes: 90, seen: { totalMinutes: 150 } });
  expect(save().disabled).toBe(true);
});

it("adds hours below the total without answering the pending question", async () => {
  openWorkerTotals();
  const requests: unknown[] = [];
  const { root } = await mount({
    keep: { separate: true, payroll: true, reduced: false, requests },
  });
  const buttons = () =>
    Array.from(root.querySelectorAll<HTMLElement>("[data-person-totals] wt-button")).filter(
      (b) => b.textContent.trim() === "Add to payroll…",
    );
  await expect.poll(buttons).toHaveLength(2);
  buttons()[1]!.click();
  await expect
    .poll(() => root.querySelector("[data-payroll]")?.querySelector("wt-sum-lines")?.total)
    .toBe("€56.70");
  const payroll = root.querySelector("[data-payroll]")!;
  payroll
    .querySelector("wt-number-stepper")!
    .dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0" } }));
  await expect.poll(() => payroll.querySelector("wt-sum-lines")?.total).toBe("€6.30");
  root.querySelector<HTMLElement>("[data-payroll] wt-button[variant=primary]")!.click();
  await expect.poll(() => requests[0]).toMatchObject({ workedMinutes: 30, answersQuestion: false });
  const text = () => root.querySelector("[data-person-totals]")?.textContent;
  await expect.poll(() => confirmation(root)).toBe("Saved");
  expect(text()).toContain("Keep as time off");
  await expect.poll(() => root.activeElement).toBe(buttons()[1]);
});

async function endedTotals(options: Parameters<typeof mount>[0] = {}) {
  openWorkerTotals();
  const requests: unknown[] = [];
  const { root } = await mount({
    ending: "2026-10-10",
    keep: { payroll: true, reduced: false, requests },
    ...options,
  });
  return { root, requests, first: () => root.querySelector("[data-person-totals] wt-card") };
}

it("rejects fractional hours even when the combined minutes are whole", async () => {
  const { root, first, requests } = await endedTotals();
  await expect.poll(() => first()?.querySelector("wt-button")).toBeTruthy();
  first()!.querySelector("wt-button")!.click();
  const field = () => root.querySelector("[data-payroll]")?.querySelector("wt-number-stepper");
  await expect.poll(field).toBeTruthy();
  const input = field()!.shadowRoot!.querySelector("input")!;
  input.value = "0.5";
  input.dispatchEvent(new Event("input"));
  await expect.poll(() => field()!.value).toBe("0.5");
  root.querySelector<HTMLElement>("[data-payroll] wt-button[variant=primary]")!.click();
  await expect.poll(() => !!field()?.error || requests.length > 0).toBe(true);
  expect.soft(requests).toEqual([]);
  expect(field()?.error).toContain("4 h 30 min");
});

it.each([null, 0])(
  "distinguishes an hourly rate of %s from missing pay",
  async (extraHourCents) => {
    const { root, first } = await endedTotals({
      prices: { extraHourCents, holidayDayCents: 5143 },
    });
    await expect.poll(() => first()?.querySelector("wt-button")).toBeTruthy();
    first()!.querySelector("wt-button")!.click();
    const sum = () => root.querySelector("[data-payroll]")?.querySelector("wt-sum-lines");
    await expect.poll(() => sum()?.total).toBe("€257.15");
    expect(sum()!.totalLabel).toBe(extraHourCents === null ? "Holidays" : "Gross pay");
    expect(sum()!.lines).toHaveLength(extraHourCents === null ? 1 : 2);
  },
);

it("keeps the settlement warning without a price", async () => {
  const { root, first } = await endedTotals({
    prices: { extraHourCents: null, holidayDayCents: null },
  });
  await expect.poll(() => first()?.querySelector("wt-button")).toBeTruthy();
  first()!.querySelector("wt-button")!.click();
  await expect
    .poll(() => root.querySelector("[data-payroll]")?.textContent)
    .toContain("Not the whole final settlement.");
  expect(root.querySelector("[data-payroll] wt-sum-lines")).toBeNull();
});

it("settles an ended contract in one window and can pay just the remaining holidays", async () => {
  const { root, first, requests } = await endedTotals();
  await expect.poll(() => first()?.textContent).toContain("Contract ended");
  expect(first()?.textContent).toContain("Still owed: 4 h 30 min and 5 days of holiday");
  first()!.querySelector("wt-button")!.click();
  const panel = () => root.querySelector("[data-payroll]");
  await expect.poll(() => panel()?.querySelector("wt-sum-lines")?.total).toBe("€313.85");
  expect(panel()?.textContent).toContain("Not the whole final settlement.");
  expect.soft(panel()?.textContent).toContain("4 h 30 min and 5 days of holiday");
  const [hours, minutes, days] = panel()!.querySelectorAll("wt-number-stepper");
  expect(days!.value).toBe("5");
  const change = (field: HTMLElement, value: string) =>
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  change(days!, "6");
  const save = () =>
    panel()!.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[variant=primary]")!;
  await expect.poll(() => panel()?.querySelector("wt-sum-lines")).toBeNull();
  expect(days!.error).toBe("");
  expect(save().disabled).toBe(false);
  save().click();
  await expect.poll(() => save().disabled).toBe(true);
  expect(days!.error).toBe("Enter up to 5 days.");
  expect(requests).toHaveLength(0);
  change(hours!, "0");
  change(minutes!, "0");
  change(days!, "3");
  await expect.poll(() => panel()?.querySelector("wt-sum-lines")?.total).toBe("€154.29");
  save().click();
  await expect
    .poll(() => requests[0])
    .toMatchObject({
      employmentId: "job",
      workedMinutes: 0,
      holidayDays: 3,
      answersQuestion: false,
    });
});

it("leaves days empty when holiday taken before the contract count is unknown", async () => {
  const { root, first } = await endedTotals({ unknownYear: 2026 });
  await expect.poll(() => first()?.textContent).toContain("Days left of 2026 not known");
  expect(first()?.textContent).not.toContain("5 days");
  first()!.querySelector("wt-button")!.click();
  const panel = () => root.querySelector("[data-payroll]");
  await expect.poll(() => panel()?.textContent).toContain("Days left of 2026 not known");
  const days = panel()!.querySelectorAll("wt-number-stepper")[2]!;
  expect(days.value).toBe("");
  expect(days.error).toBe("");
  const save = panel()!.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-button[variant=primary]",
  )!;
  expect(save.disabled).toBe(false);
  save.click();
  await expect.poll(() => save.disabled).toBe(true);
  expect(days.error).not.toBe("");
});

it("offers no settlement when counting began after the contract ended", async () => {
  const { root, first } = await endedTotals({ daysOnly: true, countFrom: "2026-10-11" });
  await expect.poll(first).toBeTruthy();
  expect(root.querySelector("[data-add-payroll]")).toBeNull();
});

it("offers only days when the ended contract has no hours left", async () => {
  const { root, first } = await endedTotals({ daysOnly: true, countFrom: "2026-10-10" });
  await expect.poll(() => first()?.textContent).toContain("Still owed: 5 days of holiday");
  first()!.querySelector("wt-button")!.click();
  const panel = () => root.querySelector("[data-payroll]");
  await expect.poll(() => panel()?.querySelector("wt-sum-lines")?.total).toBe("€257.15");
  expect(panel()!.querySelectorAll("wt-number-stepper")).toHaveLength(1);
  const days = panel()!.querySelector("wt-number-stepper")!;
  days.dispatchEvent(new CustomEvent("wt-change", { detail: { value: "0" } }));
  await expect.poll(() => panel()!.querySelector("wt-sum-lines")).toBeNull();
  panel()!.querySelector<HTMLElement>("wt-button[variant=primary]")!.click();
  await expect.poll(() => days.error).toBe("Enter at least 1 day.");
});

it("removes the selected payroll entry on its own card and reloads the person", async () => {
  const removed: string[] = [];
  const { root } = await endedTotals({ removed });
  const buttons = () =>
    Array.from(
      root.querySelector("[data-person-totals]")?.querySelectorAll("wt-sum-lines") ?? [],
    ).flatMap((sum) => Array.from(sum.shadowRoot!.querySelectorAll("wt-button")));
  await expect.poll(() => buttons().length).toBe(2);
  const [hours, days] = buttons();
  expect((days!.getRootNode() as ShadowRoot).host.closest("wt-card")?.textContent).toContain(
    "Holidays in 2026",
  );
  for (const [button, amount] of [
    [hours!, "−3 h 45 min"],
    [days!, "−3 days"],
  ] as const) {
    expect(button.variant).toBe("link");
    expect(button.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
    expect(button.closest("dt")!.getBoundingClientRect().height).toBeLessThan(30);
    expect(button.textContent.trim()).toBe("Remove");
    expect(button.ariaLabel).toBe("Remove On October’s payroll " + amount);
    expect(button.closest("dt")?.nextElementSibling?.textContent).toBe(amount);
  }
  expect(root.querySelector("[data-person-totals]")?.textContent).not.toContain("2 h 30 min");
  buttons()[1]!.click();
  await expect.poll(() => buttons().length).toBe(1);
  expect(removed).toEqual(["/management-api/attendance/totals/worker/payroll/leave"]);
  expect(buttons()[0]!.ariaLabel).toContain("−3 h 45 min");
  buttons()[0]!.click();
  await expect.poll(() => buttons().length).toBe(0);
  await expect.poll(() => root.activeElement?.textContent.trim()).toBe("Add to payroll…");
  expect(root.querySelector("[data-person-totals]")?.textContent).not.toContain("Saved");
  expect(root.querySelector("wt-toast[open]")).toBeNull();
  expect(removed[1]).toBe("/management-api/attendance/totals/worker/payroll/extra");
  expect(
    Array.from(
      root.querySelector("[data-person-totals]")?.querySelectorAll("wt-sum-lines") ?? [],
      (sum) => sum.total,
    ),
  ).toEqual(expect.arrayContaining(["8 h 15 min", "8 days"]));
});

it("keeps adjacent payroll Remove buttons apart on a phone", async () => {
  const previous = { width: innerWidth, height: innerHeight };
  onTestFinished(() => page.viewport(previous.width, previous.height));
  await page.viewport(390, 1050);
  setLocale("es-ES");
  const removed: string[] = [];
  const { root } = await endedTotals({ removed, splitPayment: true });
  const buttons = () =>
    Array.from(root.querySelectorAll("[data-person-totals] wt-sum-lines"), (sum) =>
      sum.shadowRoot!.querySelectorAll("wt-button"),
    ).find((group) => group.length === 2);
  await expect.poll(() => buttons()?.length).toBe(2);
  const [first, second] = [...buttons()!].map((button) => button.getBoundingClientRect());
  expect(second!.top).toBeGreaterThanOrEqual(first!.bottom);
  await userEvent.click(buttons()![0]!, {
    position: { x: first!.width / 2, y: first!.height - 1 },
    force: true,
  });
  await expect
    .poll(() => removed)
    .toEqual(["/management-api/attendance/totals/worker/payroll/first"]);
});

async function openBalance(options: Parameters<typeof mount>[0], side = "time") {
  openWorkerTotals();
  const edits: unknown[] = [];
  const { root } = await mount({
    ...options,
    edits,
    keep: { separate: true, payroll: true, reduced: false, requests: [] },
  });
  const action = () => root.querySelector<HTMLElement>(`[data-correct="${side}"]`);
  await expect.poll(action).toBeTruthy();
  action()!.click();
  const dialog = () =>
    root.querySelector<HTMLElementTagNameMap["wt-modal"]>("wt-modal[data-balance]");
  await expect.poll(dialog).toBeTruthy();
  const panel = dialog()!;
  const change = (field: Element, value: string) =>
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  const save = () => panel.querySelector<HTMLElement>("wt-button[variant=primary]")!.click();
  return { edits, panel, change, save, dialog };
}

it("shows the increase but saves the new total with a date and a required reason", async () => {
  const { edits, panel, change, save, dialog } = await openBalance({ owedMinutes: 540 });
  expect(panel.heading).toBe("Correct time off owed");
  expect(panel.textContent).not.toMatch(/Change\s*0 min/);
  expect(panel.querySelector("wt-input[type=date]")).toBeNull();
  change(panel.querySelector("wt-number-stepper")!, "12");
  await expect.poll(() => panel.textContent).toContain("+3 h");
  change(panel.querySelector("wt-input[type=date]")!, "2027-04-30");
  save();
  const reason = () =>
    panel.querySelector<HTMLElementTagNameMap["wt-input"]>("wt-input[data-reason]")!;
  await expect.poll(() => reason().error).toBeTruthy();
  expect(edits).toHaveLength(0);
  change(reason(), "August stock count");
  await expect
    .poll(
      () =>
        panel.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button[variant=primary]")!
          .disabled,
    )
    .toBe(false);
  save();
  await expect.poll(dialog).toBeNull();
  expect(edits).toEqual([
    {
      employmentId: "job",
      seen: { totalMinutes: 540, holidaysLeft: 5 },
      reason: "August stock count",
      corrections: [{ id: expect.any(String), side: "time_off", to: 720, takeBy: "2027-04-30" }],
    },
  ]);
});

it("clears hours to make up without a date", async () => {
  const { edits, panel, change, save } = await openBalance({ owedMinutes: -360 });
  expect(panel.heading).toBe("Correct hours to make up");
  change(panel.querySelector("wt-number-stepper")!, "0");
  change(panel.querySelector("wt-input[data-reason]")!, "Shift recorded twice");
  await expect.poll(() => panel.textContent).toContain("6 h");
  expect(panel.querySelector("wt-input[type=date]")).toBeNull();
  save();
  await expect.poll(() => edits[0]).toMatchObject({ corrections: [{ side: "make_up", to: 0 }] });
});

it("saves extra time for a leaver on Enter without asking for a deadline", async () => {
  const { panel, edits, change } = await openBalance({ ending: "2026-10-10", owedMinutes: 60 });
  change(panel.querySelector("wt-number-stepper")!, "2");
  const reason = panel.querySelector<HTMLElementTagNameMap["wt-input"]>("[data-reason]")!;
  change(reason, "Last shift");
  await new Promise(requestAnimationFrame);
  expect(panel.querySelector("wt-input[type=date]")).toBeNull();
  reason.shadowRoot!.querySelector("input")!.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      composed: true,
      cancelable: true,
    }),
  );
  await expect.poll(() => edits[0]).toMatchObject({ corrections: [{ to: 120 }] });
});

it("explains invalid minutes and focuses the first error", async () => {
  const { panel, change, save } = await openBalance({ owedMinutes: 60 });
  const minutes = panel.querySelectorAll("wt-number-stepper")[1]!;
  change(minutes, "70");
  await new Promise(requestAnimationFrame);
  save();
  await new Promise(requestAnimationFrame);
  expect(minutes.error).toBe("Enter a whole number from 0 to 59.");
  await expect.poll(() => minutes.matches(":focus-within")).toBe(true);
});

it("includes the correction draft when going Back from a person's totals", async () => {
  const { panel, change } = await openBalance({ owedMinutes: 60 });
  change(panel.querySelector("wt-number-stepper")!, "2");
  const host = (panel.getRootNode() as ShadowRoot).host as HTMLElement & {
    navigationScopes(url: URL): object[];
  };
  expect(host.navigationScopes(new URL("/hours/tab/totals/", location.href))).toContainEqual(
    expect.any(BalanceWindow),
  );
});

it("asks for whole days without a lower limit for this year", async () => {
  const { panel, change, save } = await openBalance({}, "holidays");
  const field = panel.querySelector("wt-number-stepper")!;
  change(field, "1.5");
  await new Promise(requestAnimationFrame);
  save();
  await expect.poll(() => field.error).toBe("Enter a whole number.");
});

it("names the remaining days even for one year and shows a signed reduction", async () => {
  const { panel, change } = await openBalance({}, "holidays");
  const field = panel.querySelector("wt-number-stepper")!;
  expect.soft(field.label).toBe("Days left of 2026");
  expect.soft(panel.textContent).toMatch(/Left\s*5 days/);
  change(field, "2");
  await new Promise(requestAnimationFrame);
  expect(panel.textContent).toContain("−3 days");
});

it("corrects carried and current holidays together for a leaver", async () => {
  const { edits, panel, change, save } = await openBalance(
    { carriedDays: 3, ending: "2026-10-10" },
    "holidays",
  );
  const fields = panel.querySelectorAll("wt-number-stepper");
  expect(Array.from(fields, (field) => [field.label, field.value])).toEqual([
    ["Days left of 2025", "3"],
    ["Days left of 2026", "30"],
  ]);
  change(fields[0]!, "0");
  change(fields[1]!, "35");
  change(panel.querySelector("wt-input[data-reason]")!, "Reconciled leave");
  await expect.poll(() => panel.textContent).toContain("+5 days");
  save();
  await expect
    .poll(() => edits[0])
    .toMatchObject({
      corrections: [
        { side: "holidays", holidayYear: 2025, to: 0 },
        { side: "holidays", holidayYear: 2026, to: 35 },
      ],
    });
});

it("shows the increase in days left when the previous year becomes known", async () => {
  const { panel, change } = await openBalance({ unknownYear: 2025 }, "holidays");
  change(panel.querySelector("wt-number-stepper")!, "3");
  await new Promise(requestAnimationFrame);
  expect(panel.textContent).toMatch(/Change\s*\+3 days/);
  expect(panel.textContent).not.toMatch(/Change\s*0 days/);
});

it("leaves an unknown previous year empty and sends only the year confirmed", async () => {
  const { edits, panel, change, save } = await openBalance({ unknownYear: 2025 }, "holidays");
  const fields = panel.querySelectorAll("wt-number-stepper");
  expect(panel.textContent).toMatch(/Left\s*5 days/);
  expect(Array.from(fields, (field) => field.value)).toEqual(["", "5"]);
  change(fields[0]!, "0");
  change(panel.querySelector("wt-input[data-reason]")!, "All taken");
  await panel.updateComplete;
  await new Promise(requestAnimationFrame);
  save();
  await expect
    .poll(() => edits[0])
    .toMatchObject({ corrections: [{ side: "holidays", holidayYear: 2025, to: 0 }] });
});

it("offers corrections without a payroll month and keeps a zero previous year editable", async () => {
  openWorkerTotals();
  const { root } = await mount({ edits: [], carriedDays: 0 });
  const button = root.querySelector<HTMLElement>('[data-correct="holidays"]');
  expect(button?.ariaLabel).toBe("Correct holidays");
  button!.click();
  await expect
    .poll(
      () =>
        root.querySelector<HTMLElementTagNameMap["wt-number-stepper"]>(
          "[data-balance] wt-number-stepper",
        )?.value,
    )
    .toBe("0");
});

it("keeps Correct off a future contract even with payroll open", async () => {
  openWorkerTotals();
  const { root } = await mount({
    beforeJob: true,
    edits: [],
    keep: { payroll: true, reduced: false, requests: [] },
  });
  expect(root.querySelector("[data-correct]")).toBeNull();
});

it.each([{ unknownYear: 2025 }, { carriedDays: -2 }])(
  "leaves an unknown year or deficit alone when only this year changes: %j",
  async (options) => {
    const { edits, panel, change, save } = await openBalance(options, "holidays");
    change(panel.querySelectorAll("wt-number-stepper")[1]!, "7");
    change(panel.querySelector("wt-input[data-reason]")!, "New allowance");
    await new Promise(requestAnimationFrame);
    save();
    await expect
      .poll(() => edits[0])
      .toMatchObject({ corrections: [{ holidayYear: 2026, to: 7 }] });
  },
);

it("does not save a reason alone or take more than the days carried", async () => {
  const { panel, change, save } = await openBalance({ carriedDays: 3 }, "holidays");
  const button = panel.querySelector<HTMLElementTagNameMap["wt-button"]>(
    "wt-form-actions wt-button:not([slot])",
  )!;
  change(panel.querySelector("wt-input[data-reason]")!, "Checked leave");
  await new Promise(requestAnimationFrame);
  expect.soft(button.disabled).toBe(true);
  expect.soft(button.variant).toBe("secondary");
  const field = panel.querySelector("wt-number-stepper")!;
  expect.soft(field.min).toBe(0);
  change(field, "-1");
  await new Promise(requestAnimationFrame);
  save();
  await expect.poll(() => field.error).toBe("Enter a whole number, 0 or more.");
});

it("keeps the typed total and reason when the box refreshes a changed balance", async () => {
  openWorkerTotals();
  const options = { owedMinutes: 540, edits: [] as unknown[] };
  const { root, refuse } = await mount(options);
  const action = () => root.querySelector<HTMLElement>('[data-correct="time"]');
  await expect.poll(action).toBeTruthy();
  action()!.click();
  const editor = () => root.querySelector("[data-balance]")!;
  await expect.poll(editor).toBeTruthy();
  for (const [selector, value] of [
    ["wt-number-stepper", "6"],
    ["[data-reason]", "Checked rota"],
  ] as const)
    editor()
      .querySelector(selector)!
      .dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
  const save = () => editor().querySelector<HTMLElement>("wt-button[variant=primary]")!.click();
  await expect.poll(() => editor().textContent).toContain("−3 h");
  options.owedMinutes = 480;
  refuse("hours_owed.changed");
  save();
  await expect.poll(() => editor().textContent).toContain("−2 h");
  expect(editor().querySelector("wt-form-actions")?.error).toBe("The figures have changed.");
  refuse(null);
  save();
  await expect
    .poll(() => options.edits[1])
    .toMatchObject({
      reason: "Checked rota",
      seen: { totalMinutes: 480 },
      corrections: [{ to: 360 }],
    });
});

it("offers only holiday correction when a leaver has hours to make up", async () => {
  openWorkerTotals();
  const { root } = await mount({ edits: [], owedMinutes: -360, ending: "2026-10-10" });
  await expect.poll(() => root.querySelector('[data-correct="holidays"]')).toBeTruthy();
  expect(root.querySelector('[data-correct="time"]')).toBeNull();
});

function holidayLink(root: ParentNode, index = 0) {
  return [...root.querySelectorAll("wt-sum-lines")]
    .map((sum) => sum.shadowRoot?.querySelector<HTMLElement>('[aria-label^="Change holiday"]'))
    .filter(Boolean)[index];
}

it("opens the holiday in the second contract's year", async () => {
  openWorkerTotals();
  const { root } = await mount({ booking: { startsOn: "2026-12-30", endsOn: "2027-01-03" } });
  await expect.poll(() => holidayLink(root, 1)).toBeTruthy();
  holidayLink(root, 1)!.click();
  await expect.poll(() => root.querySelector("wt-change-leave")?.cardYear).toBe(2027);
});

it("changes a booked holiday and returns to the refreshed person totals", async () => {
  openWorkerTotals();
  const address = location.pathname;
  const { root } = await mount({ booking: { startsOn: "2026-12-01", endsOn: "2026-12-10" } });
  const link = () => holidayLink(root);
  const label = () => link()?.getAttribute("aria-label")?.replace(/\s/g, " ");
  await expect.poll(label).toBe("Change holiday, 1 – 10 Dec 2026");
  link()!.click();
  await expect.poll(() => location.pathname).toBe(address + "/change-leave/trip");
  const editor = () => root.querySelector("wt-change-leave")?.shadowRoot;
  await expect.poll(() => editor()?.querySelector("wt-input")?.value).toBe("2026-12-10");
  expect(root.querySelector("wt-change-leave")?.todayLabel).toBe("Holidays left today");
  await change(editor()!, "lastDay", "2026-12-08");
  await expect
    .poll(() => editor()?.querySelector("wt-button[data-save]:not([disabled])"))
    .toBeTruthy();
  await click(editor()!, "[data-save]");
  await expect.poll(() => location.pathname).toBe(address);
  await expect.poll(label).toBe("Change holiday, 1 – 8 Dec 2026");
  expect(editor()).toBeFalsy();
  expect(link()!.matches(":focus-within")).toBe(true);
  const toast = root.querySelector<HTMLElementTagNameMap["wt-toast"]>("wt-toast[open]");
  expect(toast?.message.replace(/\s/g, " ")).toBe("Holiday changed: Ana Worker, 1 – 8 Dec 2026.");
  link()!.click();
  await expect.poll(editor).toBeTruthy();
  await click(editor()!, "[variant=danger]");
  await expect.poll(() => editor()?.querySelectorAll("wt-modal").length).toBe(2);
  await click(editor()!, "wt-modal:last-of-type [variant=danger]");
  await expect.poll(link).toBeFalsy();
  expect(root.querySelector("[data-person-totals] [slot=cancel]:focus-within")).toBeTruthy();
});

it("allows another change after Back while the holiday is loading", async () => {
  openWorkerTotals();
  const address = location.pathname;
  const { root, hold } = await mount({ booking: { startsOn: "2026-12-01", endsOn: "2026-12-10" } });
  const reply = deferred<unknown>();
  hold("/absences/trip/change", reply.promise);
  const link = () => holidayLink(root) as HTMLElementTagNameMap["wt-button"] | undefined;
  await expect.poll(() => link()?.disabled).toBe(false);
  link()!.click();
  await expect.poll(() => link()?.disabled).toBe(true);
  expect(link()?.loading).toBe(true);
  history.back();
  await expect.poll(() => location.pathname).toBe(address);
  reply.resolve({});
  await expect.poll(() => link()?.disabled).toBe(false);
});

it("removes a cancelled holiday from the address on refresh", async () => {
  openWorkerTotals();
  const address = location.pathname;
  history.replaceState(null, "", address + "/change-leave/trip");
  const { root } = await mount();
  await expect.poll(() => location.pathname).toBe(address);
  const footer = root.querySelector("[data-person-totals]")?.querySelector("wt-form-actions");
  expect(footer?.error).toContain("That absence could not be found");
});

it.each([270, 0])("labels ended work owing %i min", async (owedMinutes) => {
  const { el } = await mount({ ending: "2026-10-10", owedMinutes });
  const data = await el.request<PersonHoursTotals>(
    "/management-api/attendance/totals/worker?month=2026-10",
    "GET",
  );
  const run = data.runs[0]!;
  const root = document.createElement("div");
  const card = () => render(balanceCard(data, "en-GB", html``), root);
  const future = { ...run, startsOn: "2026-10-20", ending: null };
  data.runs = [future];
  card();
  expect.soft(root.textContent).toContain("No contract");
  data.runs = [run, { ...future, startsOn: "2026-10-11" }];
  run.holidays.left = -2;
  card();
  expect.soft(root.textContent.replaceAll("\u00a0", " ")).toContain("Contract ended 10 Oct 2026");
  expect.soft(root.textContent).toContain("−2 of 30 days");
  render(totalsContent(data, "en-GB", "Difference", true), root);
  expect(root.querySelector("wt-card")!.textContent.replace(/\s+/g, " ").trim()).toBe(
    "Contract ended Ended 10 Oct 2026.",
  );
  data.runs.reverse();
  render(totalsContent(data, "en-GB", "Difference", true), root);
  const old = root.querySelector(".ended-pay")!.closest("wt-card")!;
  expect(old.nextElementSibling!.textContent).toContain("Time off owed");
  expect(root.querySelector("wt-button")).toBeNull();
});
