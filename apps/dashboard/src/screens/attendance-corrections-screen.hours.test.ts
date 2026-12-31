import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanupWidgets, streamsOver } from "../widgets/test-helpers.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { attendanceEntry } from "../../test/attendance-fixtures.js";
import {
  change,
  click,
  deferred,
  expectDecisionFooter,
  managerHours,
  mountManagerHours,
  openDay,
  record,
} from "../../test/manager-hours-fixtures.js";
let locale: string;
beforeEach(() => {
  locale = currentLocale();
  setLocale("en-GB");
  vi.setSystemTime(new Date("2026-02-01T12:00:00Z"));
});
afterEach(() => {
  cleanupWidgets();
  setLocale(locale);
  vi.useRealTimers();
});

it("opens the configured pay period, counted automatic hours and retained workers without reading the correction queue", async () => {
  const m = await mountManagerHours();
  const view = await record(m.root);
  expect(m.root.querySelector("h1")!.textContent).toBe("Hours");
  expect(m.root.querySelector("[data-hours-period]")?.textContent?.trim()).toBe("January 2026");
  expect(m.root.querySelector('[name="hoursPeriodDate"]')).toBeNull();
  expect(m.root.querySelector("[name=attendanceDay], [data-open-day]")).toBeNull();
  expect(m.root.querySelector("[name=attendancePerson]")).toHaveProperty("label", "Person");
  expect(view.shadowRoot!.querySelector("[data-total]")!.textContent?.trim()).toBe("8 h");
  const counted = view.shadowRoot!.querySelector('[data-day="2026-01-05"]')!;
  expect(counted.textContent).toContain("Clocked out automatically");
  expect(counted.textContent).toContain("Waiting for approval");
  expect(counted.querySelector(".minutes")?.textContent).toBe("8 h");
  expect(m.root.textContent).not.toContain("Old pending hours");
  expect(m.reads.some((r) => r.path.includes("/hours?kind=pay-period"))).toBe(true);
  expect(m.reads.some((r) => r.path.endsWith("/queue"))).toBe(false);
  expect(m.reads.every((r) => r.passive === "1")).toBe(true);
  await change(m.root, "attendancePerson", "retained");
  await expect.poll(() => view.manager?.personId).toBe("retained");
  expect(view.shadowRoot!.querySelector("[data-total]")!.textContent?.trim()).toBe("0 min");
  const row = view.shadowRoot!.querySelector<HTMLElement>('[data-day="2026-01-05"]')!;
  row.focus();
  await userEvent.keyboard("{Enter}");
  const dialog = () => m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
  await expect
    .poll(() => dialog()?.querySelector("wt-dialog")?.heading)
    .toContain("Retained worker");
  const edit = dialog()!.querySelector<HTMLElement>("[data-edit-day]")!;
  expect(edit).toBeTruthy();
  edit.focus();
  await userEvent.keyboard("{Enter}");
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => editor.open).toBe(false);
  await expect.poll(() => dialog()?.activeElement).toBe(edit);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => dialog()).toBeUndefined();
  await expect.poll(() => view.shadowRoot!.activeElement).toBe(row);
});

it.each([
  { workerAgreed: true, noHours: false, keptByName: undefined, expected: "Approved" },
  { workerAgreed: false, noHours: false, keptByName: undefined, expected: "Approved · Disputed" },
  {
    workerAgreed: true,
    noHours: false,
    keptByName: "Marta Ruiz",
    expected: "Hours kept as clocked by Marta Ruiz.",
  },
  {
    workerAgreed: false,
    noHours: false,
    keptByName: "Marta Ruiz",
    expected: "Disputed · Hours kept as clocked by Marta Ruiz.",
  },
  {
    workerAgreed: true,
    noHours: true,
    keptByName: "Marta Ruiz",
    expected: "Marta Ruiz counted no hours.",
  },
  {
    workerAgreed: false,
    noHours: true,
    keptByName: "Marta Ruiz",
    expected: "Disputed · Marta Ruiz counted no hours.",
  },
])(
  "a kept day stays editable without a second decision ($expected)",
  async ({ workerAgreed, noHours, keptByName, expected }) => {
    const m = await mountManagerHours();
    await record(m.root);
    const items = m.data.hours.people[0]!.hours.pending.items;
    items[0] = {
      ...items[0]!,
      direction: "manager_proposal",
      status: "kept",
      workerAgreed,
      noHours,
      keptByName,
    };
    const day = await openDay(m.root);
    const history = day.querySelector(".day-history")!;
    expect(history.textContent).toContain(expected);
    expect(history.textContent!.includes("Disputed")).toBe(!workerAgreed);
    expect(day.querySelector("[data-approve], [data-decline]")).toBeNull();
    await click(day, "[data-edit-day]");
    expect(m.root.querySelector("workforce-attendance-correction-dialog")).toHaveProperty(
      "open",
      true,
    );
  },
);

it("links the monthly close date to Venue settings for an editor", async () => {
  const m = await mountManagerHours({
    monthClose: {
      graceDays: 3,
      canEdit: true,
      scheduledCloseAt: "2026-02-05T04:00:00.000Z",
      closedAt: null,
      holidayCoverageComplete: false,
      timeZone: "Europe/Madrid",
    },
  });
  await record(m.root);
  expect(m.root.querySelector("[data-month-close]")?.textContent).toContain("5 Feb 05:00");
  expect(m.root.textContent).toContain("Month closes");
  m.host.style.setProperty("--wt-font-size-sm", "13px");
  m.host.style.setProperty("--wt-color-primary-text", "rgb(4, 5, 6)");
  const closing = m.root.querySelector("[data-month-close]")!;
  expect(getComputedStyle(closing).fontSize).toBe("13px");
  const link = closing.querySelector("wt-button")!;
  await link.updateComplete;
  expect(getComputedStyle(link.shadowRoot!.querySelector("a")!).color).toBe("rgb(4, 5, 6)");
  expect(getComputedStyle(m.root.querySelector("[data-month-close]")!).borderTopWidth).toBe("0px");
  expect(m.root.textContent).toContain("The holiday calendar is incomplete.");
  expect(m.root.querySelector("[name=closeGraceDays]")).toBeNull();
  expect(m.root.querySelector("[data-month-close] wt-button[href]")?.getAttribute("href")).toBe(
    "/venue-settings/view/venue",
  );
});

it("puts a newly opened day's shapes below the loaded hours", async () => {
  const m = await mountManagerHours();
  const view = await record(m.root);
  m.hold("/day?", new Promise(() => {}));
  await click(view.shadowRoot!, '[data-day="2026-01-05"]');
  await expect.poll(() => m.root.querySelector("wt-placeholder")).toBeTruthy();
  const shape = m.root.querySelector("wt-placeholder")!;
  expect(view.compareDocumentPosition(shape) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("shows the blank period title's loading bar with the list's shapes", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const pending = deferred<ReturnType<typeof managerHours>>();
  const m = await mountManagerHours({ held: pending.promise });
  const title = () => m.root.querySelector("[data-hours-period]")!;
  const titleShape = () => title().querySelector("wt-placeholder");
  await vi.advanceTimersByTimeAsync(299);
  expect(titleShape()).toBeNull();
  await vi.advanceTimersByTimeAsync(1);
  vi.useRealTimers();
  expect(m.root.querySelector('[data-test="loading"] wt-placeholder')).not.toBeNull();
  expect(titleShape()?.getBoundingClientRect().width ?? 0).toBeGreaterThan(0);
  expect(titleShape()?.getBoundingClientRect().height ?? 0).toBeGreaterThan(0);
  pending.resolve(managerHours());
  await record(m.root);
  expect(title().textContent?.trim()).toBe("January 2026");
  expect(titleShape()).toBeNull();
});

it("keeps the period and day in place without shapes during a live update", async () => {
  const m = await mountManagerHours({ live: true });
  const view = await record(m.root);
  await openDay(m.root);
  const refresh = deferred<ReturnType<typeof managerHours>>();
  m.hold("/hours?", refresh.promise);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await m.el.updateComplete;
  await vi.advanceTimersByTimeAsync(350);
  expect(m.reads.filter(({ path }) => path.includes("/hours?"))).toHaveLength(2);
  expect(m.root.querySelector("wt-placeholder")).toBeNull();
  expect(m.root.querySelector("workforce-hours-view")).toBe(view);
  expect(m.root.querySelector("workforce-hours-day-dialog")?.open).toBe(true);
  refresh.resolve(managerHours());
});

it("refreshes the selected person’s period without opening a day", async () => {
  const m = await mountManagerHours({ live: true });
  await record(m.root);
  await change(m.root, "attendancePerson", "retained");
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.reads.filter(({ path }) => path.includes("/hours?")).length).toBe(2);
  await record(m.root);
  expect(m.reads.filter(({ path }) => path.includes("/day?"))).toEqual([]);
});

it.each([
  ["period", "/hours?", "loading"],
  ["day", "/day?", "day-loading"],
] as const)(
  "keeps the pending %s's shapes while a live update waits for its read",
  async (kind, path, id) => {
    const m = await mountManagerHours({ live: true });
    const view = await record(m.root);
    const first = deferred<unknown>();
    m.hold(path, first.promise);
    if (kind === "period") await click(m.root, '[data-step="previous"]');
    else await click(view.shadowRoot!, '[data-day="2026-01-05"]');
    const shape = () => m.root.querySelector(`[data-test="${id}"] wt-placeholder`);
    await expect.poll(shape).not.toBeNull();
    const reads = () => m.reads.filter((read) => read.path.includes(path)).length;
    const previous = reads();
    m.liveData!.invalidate([{ type: "time_entries" }]);

    await m.el.updateComplete;
    expect(shape()).not.toBeNull();
    m.release();
    const worker = m.data.hours.people[0]!.hours;
    first.resolve(
      kind === "period"
        ? m.data.hours
        : {
            personId: "worker",
            date: "2026-01-05",
            revision: "first",
            timeZone: "Europe/Madrid",
            record: worker.record,
            items: worker.pending.items,
          },
    );
    await expect.poll(reads).toBe(previous + 1);
    await expect.poll(shape).toBeNull();
  },
);

it("clears the pending day when a live update removes its person", async () => {
  const m = await mountManagerHours({ live: true });
  const view = await record(m.root);
  await change(m.root, "attendancePerson", "retained");
  await expect.poll(() => view.manager?.personId).toBe("retained");
  m.hold("/day?", new Promise(() => {}));
  await click(view.shadowRoot!, '[data-day="2026-01-05"]');
  const shape = () => m.root.querySelector('[data-test="day-loading"] wt-placeholder');
  await expect.poll(shape).not.toBeNull();
  m.data.hours.people = m.data.hours.people.filter(({ personId }) => personId !== "retained");
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => view.manager?.personId).toBe("worker");
  expect(shape()).toBeNull();
});

it("keeps the existing unresolved hours view beside the read-only close date", async () => {
  const m = await mountManagerHours({
    monthClose: {
      graceDays: 3,
      canEdit: false,
      scheduledCloseAt: "2026-02-05T04:00:00.000Z",
      closedAt: null,
      holidayCoverageComplete: true,
      timeZone: "Europe/Madrid",
    },
  });
  await record(m.root);
  expect(m.root.querySelector("[data-month-close]")?.textContent).toContain("5 Feb 05:00");
  expect(m.root.querySelector("[data-save-close-grace]")).toBeNull();
  expect(m.root.querySelector("[data-month-close] wt-button[href]")).toBeNull();
  const day = await openDay(m.root);
  expect(day.querySelector("[data-waiting]")?.textContent).toContain("Old pending hours");
  expect(m.root.querySelector("[data-month-issues]")).toBeNull();
});

it.each([true, false])("omits a closing line without a date, canEdit %s", async (canEdit) => {
  const m = await mountManagerHours({
    monthClose: {
      graceDays: 3,
      canEdit,
      scheduledCloseAt: null,
      closedAt: null,
      holidayCoverageComplete: true,
      timeZone: "Europe/Madrid",
    },
  });
  await record(m.root);
  expect(m.root.querySelector("[data-month-close]")).toBeNull();
});

it("uses the returned period bounds for previous and next, and ignores an old period reply", async () => {
  const m = await mountManagerHours({ businessDay: "2026-11-01" });
  await record(m.root);
  const old = deferred<ReturnType<typeof managerHours>>();
  m.hold("date=2025-12-31", old.promise);
  await click(m.root, '[data-step="previous"]');
  await expect.poll(() => m.reads.some((r) => r.path.endsWith("date=2025-12-31"))).toBe(true);
  expect(m.root.querySelector("[data-hours-period]")?.textContent?.trim()).toBe("December 2025");
  m.release();
  await click(m.root, '[data-step="next"]');
  await expect
    .poll(
      () => m.root.querySelector("workforce-hours-view")?.manager?.people[0]?.hours.selection.date,
    )
    .toBe("2026-01-01");
  old.resolve({ ...managerHours(), period: { start: "2025-12-01", end: "2026-01-01" } });
  await m.el.updateComplete;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(m.root.querySelector("workforce-hours-view")?.manager?.people[0]?.hours.period.start).toBe(
    "2026-01-01",
  );
  m.data.hours.period = { start: "2026-02-01", end: "2026-02-15" };
  await click(m.root, '[data-step="next"]');
  await expect
    .poll(() => m.root.querySelector("[data-hours-period]")?.textContent?.trim())
    .toMatch(/1.*14\sFeb\s2026/);
  await click(m.root, '[data-step="next"]');
  await expect.poll(() => m.reads.some((r) => r.path.endsWith("date=2026-02-15"))).toBe(true);
});

it("places the person above the period on a phone and beside it on a wide screen", async () => {
  const m = await mountManagerHours();
  const view = await record(m.root);
  const person = m.root.querySelector("[name=attendancePerson]")!;
  const period = m.root.querySelector(".period")!;
  m.host.style.width = "310px";
  const days = view.shadowRoot!.querySelector(".days")!.getBoundingClientRect();
  const total = view.shadowRoot!.querySelector("wt-amount-block")!.getBoundingClientRect();
  expect.soft(days.left).toBe(person.getBoundingClientRect().left);
  expect(days.top - total.bottom).toBe(16);
  expect(person.getBoundingClientRect().bottom).toBeLessThanOrEqual(
    period.getBoundingClientRect().top,
  );
  m.host.style.width = "760px";
  expect(person.getBoundingClientRect().right).toBeLessThanOrEqual(
    period.getBoundingClientRect().left,
  );
  expect(person.getBoundingClientRect().bottom).toBe(period.getBoundingClientRect().bottom);
});

it("steps the pay period with ‹ › named Previous and Next, and Today reads the current period", async () => {
  const m = await mountManagerHours();
  await record(m.root);
  const group = m.root.querySelector(".period")!;
  expect(
    [...group.querySelectorAll("wt-button")].map((button) => [
      button.dataset.step,
      button.getAttribute("aria-label") ?? button.textContent?.trim(),
    ]),
  ).toEqual([
    ["previous", "Previous"],
    ["next", "Next"],
    ["today", "Today"],
  ]);
  expect(m.root.querySelector("[data-hours-previous], [data-hours-next]")).toBeNull();
  m.data.hours.period = { start: "2025-12-01", end: "2026-01-01" };
  await click(m.root, '[data-step="previous"]');
  await expect
    .poll(() => m.root.querySelector("[data-hours-period]")?.textContent?.trim())
    .toBe("December 2025");
  m.data.hours.period = { start: "2026-01-01", end: "2026-02-01" };
  const today = deferred<ReturnType<typeof managerHours>>();
  m.hold("/hours?kind=pay-period", today.promise);
  const readsBefore = m.reads.length;
  await click(m.root, '[data-step="today"]');
  await expect
    .poll(() => m.reads.slice(readsBefore).map((r) => r.path))
    .toContain("/management-api/attendance/hours?kind=pay-period");
  expect(m.root.querySelector("[data-hours-period]")?.textContent?.trim()).toBe("");
  m.release();
  today.resolve(managerHours());
  await expect
    .poll(() => m.root.querySelector("[data-hours-period]")?.textContent?.trim())
    .toBe("January 2026");
});

it("switches ‹ › off while Today's read is held, then steps from the period it returns", async () => {
  const m = await mountManagerHours();
  await record(m.root);
  m.data.hours.period = { start: "2025-12-01", end: "2026-01-01" };
  await click(m.root, '[data-step="previous"]');
  await expect
    .poll(() => m.root.querySelector("[data-hours-period]")?.textContent?.trim())
    .toBe("December 2025");
  m.data.hours.period = { start: "2026-01-01", end: "2026-02-01" };
  const today = deferred<ReturnType<typeof managerHours>>();
  m.hold("/hours?kind=pay-period", today.promise);
  const readsBefore = m.reads.length;
  await click(m.root, '[data-step="today"]');
  await expect
    .poll(() => m.reads.slice(readsBefore).map((r) => r.path))
    .toContain("/management-api/attendance/hours?kind=pay-period");
  await m.el.updateComplete;
  const arrow = (name: string) =>
    m.root.querySelector<HTMLElement & { disabled: boolean }>(`[data-step="${name}"]`)!;
  for (const name of ["previous", "next"]) {
    expect(arrow(name).disabled, name).toBe(true);
    arrow(name).click();
  }
  await m.el.updateComplete;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(m.reads.slice(readsBefore).filter((r) => r.path.includes("date="))).toEqual([]);
  m.release();
  today.resolve(managerHours());
  await expect
    .poll(() => m.root.querySelector("[data-hours-period]")?.textContent?.trim())
    .toBe("January 2026");
  expect(arrow("previous").disabled).toBe(false);
  expect(arrow("next").disabled).toBe(true);
  await click(m.root, '[data-step="previous"]');
  await expect
    .poll(() => m.reads.slice(readsBefore).some((r) => r.path.endsWith("date=2025-12-31")))
    .toBe(true);
});

it("Today reads nothing while the current period is being read, retries one that failed and rereads one that shows", async () => {
  const m = await mountManagerHours({ fail: true });
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeTruthy();
  const currentReads = () =>
    m.reads.filter((r) => r.path === "/management-api/attendance/hours?kind=pay-period").length;
  const failedReads = currentReads();
  m.fail(false);
  const today = deferred<ReturnType<typeof managerHours>>();
  m.hold("/hours?kind=pay-period", today.promise);
  await click(m.root, '[data-step="today"]');
  await expect.poll(currentReads).toBe(failedReads + 1);
  await click(m.root, '[data-step="today"]');
  m.release();
  today.resolve(managerHours());
  await record(m.root);
  expect(currentReads()).toBe(failedReads + 1);
  await click(m.root, '[data-step="today"]');
  await expect.poll(currentReads).toBe(failedReads + 2);
  await record(m.root);
});

it("keeps the requested month visible and can return from a failed read", async () => {
  const m = await mountManagerHours({ businessDay: "2026-11-01" });
  await record(m.root);
  m.fail();
  await click(m.root, '[data-step="next"]');
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeTruthy();
  expect(m.root.querySelector("[data-hours-period]")?.textContent?.trim()).toBe("February 2026");
  expect(m.root.querySelector("workforce-hours-view")).toBeNull();
  m.fail(false);
  await click(m.root, '[data-step="previous"]');
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeNull();
  expect(m.root.querySelector("[data-hours-period]")?.textContent?.trim()).toBe("January 2026");
});

it("names pending sick leave as in the day window", async () => {
  setLocale("ca-ES");
  const hours = managerHours();
  hours.people[0]!.hours.days[0]!.leave = { kind: "sick_leave", status: "requested" };
  const m = await mountManagerHours({ held: Promise.resolve(hours) });
  expect((await record(m.root)).shadowRoot!.textContent).toContain(t("hours.pending_sick_leave"));
});

it("keeps the pending decision in view over a long hours record", async () => {
  const hours = managerHours();
  hours.people[0]!.hours.days[0]!.leave = { kind: "sick_leave", status: "requested" };
  const m = await mountManagerHours({ held: Promise.resolve(hours) });
  const view = await record(m.root);
  view.style.minHeight = "200vh";
  const day = await openDay(m.root);
  expect(day.querySelector("[data-waiting]")?.textContent).toContain("Old pending hours");
  expect(day.textContent).toContain("Sick leave waiting for approval");
  const decision = expectDecisionFooter(day, "/approvals");
  await expect.poll(() => decision.getBoundingClientRect().bottom).toBeLessThanOrEqual(innerHeight);
  expect(decision.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
});

it("includes the year when a manager opens a day from another year", async () => {
  const held = deferred<ReturnType<typeof managerHours>>();
  const m = await mountManagerHours({ held: held.promise });
  const hours = m.data.hours.people[0]!.hours;
  m.data.hours.period = { start: "2025-12-29", end: "2026-01-12" };
  hours.record.entries[0]!.entry = attendanceEntry({
    eventAt: "2026-01-05T09:00:00.000Z",
    offsetMinutes: 60,
  });
  held.resolve(m.data.hours);
  await openDay(m.root);
  await expect
    .poll(
      () =>
        m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot?.querySelector("wt-dialog")
          ?.heading,
    )
    .toContain("5 Jan 2026");
  expect(
    m.root
      .querySelector("workforce-hours-day-dialog")
      ?.shadowRoot?.querySelector("wt-disclosure time")?.textContent,
  ).toContain("5 Jan 2026, 10:00");
});

it("a worker response refreshes counted and frozen changes without replacing a staged manager proposal", async () => {
  const m = await mountManagerHours({ live: true });
  m.data.hours.people[0]!.hours.pending.items = [];
  const day = await openDay(m.root);
  await click(day, "[data-edit-day]");
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  await change(editor.shadowRoot!, "attendanceReason", "Keep this proposal");
  await editor.updateComplete;
  m.data.hours.people[0]!.hours.workedMinutes = 540;
  m.data.hours.people[0]!.hours.record.closedPeriodImpacts = [
    {
      closureId: "closed",
      personId: "worker",
      beforeWorkedMinutes: 480,
      afterWorkedMinutes: 540,
      deltaWorkedMinutes: 60,
    },
  ];
  m.revision("worker-response");
  m.liveData!.invalidate([{ type: "time_entries" }]);
  const view = await record(m.root);
  await expect
    .poll(() => view.shadowRoot!.querySelector("[data-total]")?.textContent?.trim())
    .toBe("9 h");
  expect(view.shadowRoot!.querySelector("wt-amount-block")!.textContent).toContain(
    "At the close: 8 h (1 h added since)",
  );
  await expect.poll(() => editor.blocked).toBe(true);
  expect(editor.shadowRoot!.querySelector("wt-textarea")!.value).toBe("Keep this proposal");
  editor.dispatchEvent(
    new CustomEvent("correction-save", {
      detail: {
        changes: managerHours().people[0]!.hours.pending.items[0]!.changes,
        reason: "Keep this proposal",
      },
    }),
  );
  expect(m.commands).toEqual([]);
});

it("summary recovery clears a read failure", async () => {
  const m = await mountManagerHours({ live: true });
  await record(m.root);
  m.fail();
  m.liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeTruthy();
  m.fail(false);
  await click(m.root, "[data-first-read-retry]");
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeNull();
});

it("names the Hours page on the editor's back control", async () => {
  const m = await mountManagerHours();
  m.data.hours.people[0]!.hours.pending.items = [];
  const day = await openDay(m.root);
  await click(day, "[data-edit-day]");
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  expect(editor.shadowRoot!.querySelector("wt-top-bar")!.backLabel).toBe("Hours");
});

it.each(["keyboard and Escape", "pointer and Back"] as const)(
  "returns focus to the day's Edit after the editor closes, opened by %s",
  async (how) => {
    const m = await mountManagerHours();
    m.data.hours.people[0]!.hours.pending.items = [];
    const day = await openDay(m.root);
    const edit = day.querySelector<HTMLElement>("[data-edit-day]")!;
    const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
    if (how === "keyboard and Escape") {
      edit.focus();
      await userEvent.keyboard("{Enter}");
    } else await userEvent.click(edit);
    await expect.poll(() => editor.open).toBe(true);
    await editor.updateComplete;
    if (how === "keyboard and Escape") await userEvent.keyboard("{Escape}");
    else
      await userEvent.click(
        editor
          .shadowRoot!.querySelector("wt-top-bar")!
          .shadowRoot!.querySelector<HTMLElement>("wt-button")!,
      );
    await expect.poll(() => editor.open).toBe(false);
    await expect.poll(() => day.activeElement).toBe(edit);
    expect(edit.shadowRoot!.activeElement?.localName).toBe("button");
  },
);

it("a lost proposal recovers its receipt, closes the editor and reports a following refresh as a read failure", async () => {
  const m = await mountManagerHours();
  m.data.hours.people[0]!.hours.pending.items = [];
  const day = await openDay(m.root);
  await click(day, "[data-edit-day]");
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  await change(editor.shadowRoot!, "attendanceReason", "Closed late");
  await change(editor.shadowRoot!, "attendanceTime0", "19:30");
  await editor.updateComplete;
  const receipt = deferred<unknown>();
  m.refuse("lost");
  m.hold("/commands/", receipt.promise);
  await click(editor.shadowRoot!, "[data-save]");
  await expect.poll(() => m.commands.length).toBe(1);
  m.fail();
  receipt.resolve({ commandId: m.commands[0]!.commandId, entryIds: ["one"], replayed: true });
  await expect.poll(() => editor.open).toBe(false);
  await expect
    .poll(() => m.root.querySelector("[data-read-error] [data-first-read-retry]"))
    .toBeTruthy();
  expect(m.root.querySelector("wt-toast")?.message).toContain("Change sent to Ana Worker");
  expect(day.isConnected).toBe(false);
  expect(m.commands).toHaveLength(1);
});

it("does not invent completed minutes for an open break and keeps stored self-approval after a role change", async () => {
  const m = await mountManagerHours({ live: true });
  await record(m.root);
  const hours = m.data.hours.people[0]!.hours;
  hours.openShifts = [
    {
      start: attendanceEntry({ entryKind: "in", eventAt: "2026-01-05T12:00:00Z" }),
      breakStart: attendanceEntry({ entryKind: "break_start", eventAt: "2026-01-05T13:00:00Z" }),
    },
  ];
  hours.record.entries[0]!.selfApproved = true;
  m.liveData!.invalidate([{ type: "time_entries" }]);
  const view = await record(m.root);
  await expect
    .poll(() => view.shadowRoot!.querySelector("[data-open-shift]")?.textContent)
    .toContain("On a break");
  expect(view.shadowRoot!.querySelector("[data-total]")!.textContent?.trim()).toBe("8 h");
  const day = await openDay(m.root);
  expect(day.textContent).toContain("Self-approved by an admin");
});

it.each(["light", "dark"] as const)(
  "keeps long names, selectors and day controls inside the phone panel in %s",
  async (theme) => {
    const viewport = { width: innerWidth, height: innerHeight };
    await page.viewport(390, 950);
    try {
      const m = await mountManagerHours({ live: true, theme });
      m.host.style.width = "310px";
      m.data.hours.people[0]!.displayName =
        "Daniel Montgomery Woodford Richardson — Terrace service shift";
      m.liveData!.invalidate([{ type: "time_entries" }]);
      await openDay(m.root);
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const boundary = m.el.getBoundingClientRect();
      for (const element of m.root.querySelectorAll<HTMLElement>(
        ".selectors, section, article, wt-button, wt-input, wt-combobox, workforce-hours-view",
      )) {
        const rect = element.getBoundingClientRect();
        if (!rect.width) continue;
        expect(rect.left, element.outerHTML).toBeGreaterThanOrEqual(boundary.left - 1);
        expect(rect.right, element.outerHTML).toBeLessThanOrEqual(boundary.right + 1);
      }
      expect(m.el.scrollWidth).toBeLessThanOrEqual(m.el.clientWidth);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  },
);

it.each(["editor", "day", "list"])(
  "retries an absent proposal receipt with the original UUID and body from %s",
  async (source) => {
    const m = await mountManagerHours();
    m.data.hours.people[0]!.hours.pending.items = [];
    const day = await openDay(m.root);
    await click(day, "[data-edit-day]");
    const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
    await editor.updateComplete;
    await change(editor.shadowRoot!, "attendanceReason", "Finish was later");
    await change(editor.shadowRoot!, "attendanceTime0", "19:30");
    await editor.updateComplete;
    m.refuse("lost");
    await click(editor.shadowRoot!, "[data-save]");
    await expect.poll(() => editor.shadowRoot!.querySelector("[data-retry-command]")).toBeTruthy();
    const original = structuredClone(m.commands[0]);
    m.refuse("");
    if (source !== "editor") {
      await userEvent.keyboard("{Escape}");
      await expect.poll(() => editor.open).toBe(false);
      expect(day.querySelector("wt-form-actions")?.error).toBe("No response was recorded.");
      expect(m.root.querySelector("[data-retry-command]")).toBeNull();
      if (source === "list") {
        await userEvent.keyboard("{Escape}");
        await expect.poll(() => m.root.querySelector("[data-retry-command]")).toBeTruthy();
        await click(m.root, "[data-retry-command]");
      } else await click(day, "[data-retry-command]");
    } else await click(editor.shadowRoot!, "[data-retry-command]");
    await expect.poll(() => editor.open).toBe(false);
    await expect.poll(() => m.commands).toEqual([original, original]);
    await expect
      .poll(() => m.root.querySelector("wt-toast")?.message)
      .toContain("Change sent to Ana Worker");
    expect(m.root.querySelector("workforce-hours-day-dialog")).toBeNull();
  },
);
it("a replacement session cannot receive a prior session's held Hours", async () => {
  const pending = deferred<ReturnType<typeof managerHours>>();
  const m = await mountManagerHours({ held: pending.promise });
  await expect.poll(() => m.reads.some((r) => r.path.includes("/hours?"))).toBe(true);
  const { createRequest } = await import("@waitron/dashboard-kit");
  m.el.request = createRequest({
    fetchImpl: async () => Response.json({ error: { code: "permission.denied" } }, { status: 403 }),
  });
  await m.el.updateComplete;
  await expect.poll(() => m.root.querySelector("[data-read-error]")).toBeTruthy();
  pending.resolve(managerHours());
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(m.root.querySelector("workforce-hours-view")).toBeNull();
  expect(m.root.textContent).not.toContain("Old pending hours");
  expect(m.root.querySelector("workforce-hours-day-dialog")).toBeNull();
});
it("reads the initial period alongside lookups but blocks choosing a period until they arrive", async () => {
  const lookups = deferred<unknown>();
  const m = await mountManagerHours({ hold: { match: "/lookups", promise: lookups.promise } });
  await expect.poll(() => m.reads.some((r) => r.path.endsWith("/lookups"))).toBe(true);
  const [dateDisabledBefore, todayDisabledBefore] = ["previous", "today"].map(
    (name) => m.root.querySelector<HTMLInputElement>(`[data-step="${name}"]`)!.disabled,
  );
  m.root.querySelector<HTMLElement>('[data-step="previous"]')!.click();
  m.root.querySelector<HTMLElement>('[data-step="today"]')!.click();
  await m.el.updateComplete;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const hoursReadsBefore = m.reads.filter((r) => r.path.includes("/hours?")).map((r) => r.path);
  m.release();
  lookups.resolve(m.data.lookups);
  await record(m.root);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  expect(m.reads.filter((r) => r.path.includes("/hours?")).map((r) => r.path)).toEqual([
    "/management-api/attendance/hours?kind=pay-period",
  ]);
  expect(hoursReadsBefore).toEqual(["/management-api/attendance/hours?kind=pay-period"]);
  expect(dateDisabledBefore).toBe(true);
  expect(todayDisabledBefore).toBe(true);
  expect(m.root.querySelector('[data-step="previous"]')).toHaveProperty("disabled", false);
  expect(m.root.querySelector('[data-step="today"]')).toHaveProperty("disabled", false);
});

it("starts one stream with Hours before lookups, hiding day actions until the viewer arrives", async () => {
  const gate = deferred<unknown>();
  const m = await mountManagerHours({
    live: true,
    hold: { match: "/lookups", promise: gate.promise },
  });
  const { streams, liveUpdates } = streamsOver(m.liveData!);
  try {
    liveUpdates.start();
    await new Promise((r) => setTimeout(r, 0));
    expect(streams).toHaveLength(1);
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"pay_period_settings"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"settings.workforce"');
    expect(decodeURIComponent(streams[0]!.url)).toContain('"type":"taxpayer"');
    expect(m.root.querySelector("[data-detail]")).toBeNull();
    expect(m.root.querySelector("[name=attendancePerson]")).toHaveProperty("disabled", true);
    expect(m.root.querySelector("workforce-hours-view")).toBeNull();
    expect(m.root.querySelector("[data-person-hours]")).toBeNull();
    gate.resolve(m.data.lookups);
    const view = await record(m.root);
    expect(view.manager?.personId).toBe("worker");
    await openDay(m.root);
    expect(
      m.root.querySelector("workforce-hours-day-dialog")!.shadowRoot!.querySelector("wt-dialog")!
        .heading,
    ).toContain("Ana Worker");
    expect(m.reads.every((read) => read.passive === "1")).toBe(true);
    expect(streams).toHaveLength(1);
    expect(streams[0]!.close).not.toHaveBeenCalled();
  } finally {
    m.el.remove();
    liveUpdates.stop();
  }
});

const payPeriods = [
  { start: "2025-12-01", end: "2026-01-01" },
  { start: "2026-01-05", end: "2026-01-12" },
  { start: "2025-12-29", end: "2026-01-12" },
  { start: "2026-05-01", end: "2026-06-01" },
  { start: "2026-09-01", end: "2026-10-01" },
];

async function stepThrough(m: Awaited<ReturnType<typeof mountManagerHours>>) {
  const boxes: {
    title: string;
    next: DOMRect;
    today: DOMRect;
    previous: DOMRect;
    words: DOMRect;
  }[] = [];
  for (const period of payPeriods) {
    const before = m.root.querySelector("[data-hours-period]")!.textContent!.trim();
    m.data.hours.period = period;
    await click(m.root, '[data-step="next"]');
    await expect
      .poll(
        () => m.root.querySelector("workforce-hours-view")?.manager?.people[0]?.hours.period.start,
      )
      .toBe(period.start);
    await m.el.updateComplete;
    const row = m.root.querySelector(".period")!;
    const title = row.querySelector("[data-hours-period]")!;
    expect(title.textContent!.trim()).not.toBe(before);
    boxes.push({
      title: title.textContent!.trim(),
      previous: row.querySelector('[data-step="previous"]')!.getBoundingClientRect(),
      next: row.querySelector('[data-step="next"]')!.getBoundingClientRect(),
      today: row.querySelector('[data-step="today"]')!.getBoundingClientRect(),
      words: title.getBoundingClientRect(),
    });
  }
  return boxes;
}

it.each([
  [
    "en-GB",
    ["December 2025", "5 – 11 Jan 2026", "29 Dec 2025 – 11 Jan 2026", "May 2026", "September 2026"],
  ],
  [
    "es-ES",
    [
      "Diciembre de 2025",
      "5–11 ene 2026",
      "29 dic 2025 – 11 ene 2026",
      "Mayo de 2026",
      "Septiembre de 2026",
    ],
  ],
])("titles pay periods as the Rota titles weeks and months in %s", async (language, expected) => {
  setLocale(language);
  const m = await mountManagerHours({ businessDay: "2026-11-01" });
  await record(m.root);
  const boxes = await stepThrough(m);
  expect(boxes.map(({ title }) => title.replace(/\s/g, " "))).toEqual(expected);
});

it.each([
  ["en-GB", 900],
  ["es-ES", 900],
  ["es-ES", 366],
])(
  "keeps › and Today where they are while stepping pay periods in %s at %ipx",
  async (language, width) => {
    const viewport = { width: innerWidth, height: innerHeight };
    await page.viewport(Math.max(width + 24, 390), 950);
    try {
      setLocale(language);
      const m = await mountManagerHours({ businessDay: "2026-11-01" });
      m.host.style.width = `${width}px`;
      await record(m.root);
      const boxes = await stepThrough(m);
      expect(new Set(boxes.map(({ title }) => title)).size).toBe(payPeriods.length);
      const positions = boxes.map(({ next, today }) => [
        Math.round(next.left),
        Math.round(today.left),
      ]);
      expect(positions[0]).toEqual(positions[3]);
      expect(positions[0]).toEqual(positions[4]);
      expect(positions[1]).toEqual(positions[2]);
      if (width > 500) expect(positions[0]![0]!).toBeLessThan(positions[1]![0]!);
    } finally {
      await page.viewport(viewport.width, viewport.height);
    }
  },
);

it("keeps ‹, the pay period, › and Today on one row on a phone in Spanish", async () => {
  const viewport = { width: innerWidth, height: innerHeight };
  await page.viewport(390, 950);
  try {
    setLocale("es-ES");
    const m = await mountManagerHours({ businessDay: "2026-11-01" });
    m.host.style.width = "366px";
    await record(m.root);
    for (const { title, previous, next, today, words } of await stepThrough(m)) {
      for (const button of [next, today]) expect(button.top, title).toBeCloseTo(previous.top, 0);
      expect(words.top, title).toBeLessThan(previous.bottom);
      expect(words.bottom, title).toBeGreaterThan(previous.top);
      expect(words.left, title).toBeGreaterThanOrEqual(previous.right);
      expect(words.right, title).toBeLessThanOrEqual(next.left);
      expect(today.right, title).toBeLessThanOrEqual(m.host.getBoundingClientRect().right);
    }
  } finally {
    await page.viewport(viewport.width, viewport.height);
  }
});

it("marks a closed month with its actual day even on closing day, without Change", async () => {
  const m = await mountManagerHours({
    monthClose: {
      graceDays: 0,
      canEdit: true,
      scheduledCloseAt: "2026-02-01T04:00:00Z",
      closedAt: "2026-02-01T05:30:00Z",
      holidayCoverageComplete: true,
      timeZone: "Europe/Madrid",
    },
  });
  await record(m.root);
  const line = m.root.querySelector("[data-month-close]")!;
  expect(line.textContent).toContain("Month closed 1 Feb 06:30");
  expect(line.querySelector('wt-icon[name="padlock"]')).toBeTruthy();
  expect(line.querySelector("[href]")).toBeNull();
});

it.each([
  ["en-GB", "04", "4 Dec 2025 05:00"],
  ["es-ES", "04", "4 dic 2025 a las 05:00"],
  ["es-ES", "00", "4 dic 2025 a la 01:00"],
])("shows last year’s close in %s at %s UTC", async (language, hour, expected) => {
  setLocale(language);
  const m = await mountManagerHours({
    monthClose: {
      graceDays: 3,
      canEdit: true,
      scheduledCloseAt: `2025-12-04T${hour}:00:00Z`,
      closedAt: `2025-12-04T${hour}:00:00Z`,
      holidayCoverageComplete: true,
      timeZone: "Europe/Madrid",
    },
  });
  await record(m.root);
  expect(m.root.querySelector("[data-month-close]")?.textContent).toContain(expected);
});

it.each(["saved", "changed", "export failed", "refresh failed", "gl-ES"])(
  "approves one finished day from Hours (%s)",
  async (result) => {
    if (result === "gl-ES") setLocale(result);
    const m = await mountManagerHours({ failExport: result === "export failed" });
    const hours = m.data.hours.people[0]!.hours;
    hours.pending.items = [];
    const day = {
      personId: "worker",
      date: "2026-01-05",
      revision: "day-revision",
      timeZone: "Europe/Madrid",
      record: hours.record,
      items: [],
      approval: { status: "pending", digest: "shown-times" },
    };
    m.hold("/day?", Promise.resolve(day));
    const view = await record(m.root);
    await click(view.shadowRoot!, '[data-day="2026-01-05"]');
    const dialog = () => m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
    await expect.poll(() => dialog()?.querySelector("[data-edit-day]")).toBeTruthy();
    const changed = result === "changed" || result === "refresh failed";
    if (changed) m.refuse("attendance.state_changed");
    m.hold(
      "/day?",
      Promise.resolve({
        ...day,
        approval: { status: changed ? "pending" : "approved", digest: "fresh" },
      }),
    );
    m.reads.length = 0;
    if (result === "refresh failed") m.fail();
    await click(dialog()!, "[data-approve-day]");
    await expect.poll(() => m.reads.some((r) => r.path.includes("/day?"))).toBe(true);
    expect(m.reads.some((r) => r.path.includes("/hours?"))).toBe(true);
    expect(m.commands).toEqual([
      {
        days: [{ personId: "worker", date: "2026-01-05", digest: "shown-times", openedDay: true }],
      },
    ]);
    if (result === "refresh failed") {
      await expect.poll(() => dialog()?.querySelector(".first-content-read")).toBeTruthy();
      expect(dialog()?.querySelector("wt-form-actions")?.error).toBe(
        "The hours changed before approval.",
      );
    } else if (changed) {
      await expect
        .poll(() => dialog()?.querySelector("wt-form-actions")?.error)
        .toBe("The hours changed before approval.");
      expect(dialog()?.querySelector("[data-approve-day]")).toBeTruthy();
    } else {
      await expect.poll(() => dialog()).toBeUndefined();
      if (result === "gl-ES") expect(m.root.querySelector("wt-toast")?.message).toMatch(/[^.]\.$/);
      else expect(m.root.querySelector("wt-toast")?.message).toContain("Day approved: Ana Worker");
      await expect
        .poll(() => view.shadowRoot!.activeElement)
        .toBe(view.shadowRoot!.querySelector('[data-day="2026-01-05"]'));
    }
  },
);

const leaveCases = [
  ["sick_leave", "Sick leave waiting for approval"],
  ["leave", "Waiting for approval Leave"],
  ["unpaid", "Waiting for approval Unpaid leave"],
] as const;
it.each(leaveCases)("links a leave request (%s) only while pending", async (kind, label) => {
  const hours = managerHours();
  const worker = hours.people[0]!.hours;
  worker.pending.items = [];
  worker.days[0]!.leave = { kind, status: "requested" };
  worker.days[1]!.leave = { kind: "holiday", status: "approved" };
  const m = await mountManagerHours({ held: Promise.resolve(hours) });
  m.data.hours = hours;
  const view = await record(m.root);
  await click(view.shadowRoot!, '[data-day="2026-01-05"]');
  const dialog = () => m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
  await expect.poll(() => dialog()?.querySelector("wt-dialog")?.open).toBe(true);
  expectDecisionFooter(dialog()!, "/approvals");
  expect(dialog()?.textContent?.replace(/\s+/g, " ")).toContain(label);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => dialog()).toBeUndefined();
  worker.record.entries = [];
  worker.record.sessions = [];
  await click(view.shadowRoot!, '[data-day="2026-01-06"]');
  await expect.poll(() => dialog()?.querySelector("[data-edit-day]")).toBeTruthy();
  expect(dialog()?.querySelector('[href="/approvals"]')).toBeNull();
  expect(dialog()?.querySelector("wt-amount-block")?.textContent).toContain("Holiday");
  expect(dialog()?.textContent).not.toContain("No recorded times");
});

it("uses the chosen period for differences and leave when opening a date outside the list", async () => {
  const m = await mountManagerHours({ businessDay: "2026-11-01" });
  await record(m.root);
  const feb = managerHours();
  feb.period = { start: "2026-02-01", end: "2026-03-01" };
  const h = feb.people[0]!.hours;
  h.pending.items = [];
  const date = "2026-02-05",
    endedAt = date + "T17:00:00.000Z";
  h.record.entries[0]!.entry.eventAt = endedAt;
  h.days[0]!.date = date;
  h.days[0]!.leave = { kind: "sick_leave", status: "requested" };
  const totals = { plannedMinutes: 500, clockedMinutes: 480 };
  h.days[0]!.comparison = {
    ...totals,
    shifts: [
      {
        ...totals,
        startedAt: date + "T09:00:00.000Z",
        endedAt,
        differences: [{ kind: "early", minutes: 20 }],
      },
    ],
  };
  m.data.hours = feb;
  h.businessDay = date;
  await click(m.root, '[data-step="next"]');
  const list = await record(m.root);
  await click(list.shadowRoot!, '[data-day="2026-02-05"]');
  const dialog = () => m.root.querySelector("workforce-hours-day-dialog")?.shadowRoot;
  await expect.poll(() => dialog()?.querySelector("wt-dialog")?.open).toBe(true);
  expect(
    m.reads.some((r) => r.path.includes("/hours?") && r.path.includes("date=" + feb.period.start)),
  ).toBe(true);
  expect(dialog()?.textContent).toContain("Left 20 min early");
  expectDecisionFooter(dialog()!, "/approvals");
});

it.each(["en-GB", "es-ES"])(
  "distinguishes repeated and overnight times on Hours in %s",
  async (language) => {
    setLocale(language);
    const m = await mountManagerHours({ live: true });
    const list = await record(m.root);
    const hours = m.data.hours.people[0]!.hours;
    hours.businessDay = "2026-10-26";
    const shift = hours.days[0]!.sessions[0]!;
    const repeated = {
      ...shift,
      workDate: "2026-10-25",
      startedAt: "2026-10-25T00:30:00Z",
      endedAt: "2026-10-25T01:30:00Z",
      startOffsetMinutes: 120,
      endOffsetMinutes: 60,
    };
    const overnight = {
      ...repeated,
      startOffsetMinutes: 60,
      startedAt: "2026-10-25T22:00:00Z",
      endedAt: "2026-10-26T00:00:00Z",
    };
    const previous = { ...repeated, workDate: "2026-10-24", startedAt: "2026-10-24T20:00:00Z" };
    hours.days = [repeated, previous].map((s) => ({
      date: s.workDate,
      workedMinutes: 330,
      sessions: s === repeated ? [s, overnight] : [s],
    }));
    m.liveData!.invalidate([{ type: "time_entries" }]);
    const times = () =>
      [...list.shadowRoot!.querySelectorAll(".line")].map((line) => line.textContent?.trim());
    await expect
      .poll(times)
      .toEqual(["02:30 +02:00–02:30 +01:00", "23:00–01:00 (+1)", "22:00–02:30 +01:00 (+1)"]);
  },
);

it("keeps the manager’s waiting finish when changing the start and reports an earlier answer", async () => {
  const m = await mountManagerHours();
  const hours = m.data.hours.people[0]!.hours;
  const proposal = {
    ...hours.pending.items[0]!,
    direction: "manager_proposal" as const,
    requestedByPersonId: "manager",
    date: "2026-01-05",
  };
  hours.pending.items = [
    { ...proposal, id: "old", status: "overtaken", replaced: true, reason: "First estimate" },
    { ...proposal, id: "mine", status: "waiting-worker", reason: "Late finish" },
  ];
  hours.record.entries.unshift({
    ...hours.record.entries[0]!,
    entry: attendanceEntry({
      entryId: "start",
      entryKind: "in",
      personId: "worker",
      eventAt: "2026-01-05T09:00:00.000Z",
      offsetMinutes: 60,
    }),
  });
  const day = await openDay(m.root);
  expect(day.querySelector(".day-history")?.textContent).toContain(
    "A newer change replaced this request.",
  );
  await click(day, "[data-edit-day]");
  const editor = m.root.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  const root = editor.shadowRoot!;
  await change(root, "attendanceTime0", "09:50");
  await change(root, "attendanceReason", "Earlier start");
  m.refuse("attendance.state_changed");
  await click(root, "[data-save]");
  await expect.poll(() => m.commands.length).toBe(1);
  expect(m.commands[0]).toMatchObject({
    replaces: "mine",
    expectedRevision: "authoritative-day",
    changes: [
      { target: { entryId: "start" }, at: "2026-01-05T08:50:00.000Z" },
      { target: { entryId: "automatic-out" }, at: "2026-01-05T18:00:00.000Z" },
    ],
  });
  await expect
    .poll(() => root.querySelector("[role=alert]")?.textContent?.trim())
    .toBe("The attendance record changed.");
});

it("keeps the manager's earlier decision in Hours after an agreement", async () => {
  const m = await mountManagerHours();
  await record(m.root);
  const items = m.data.hours.people[0]!.hours.pending.items;
  items[0] = {
    ...items[0]!,
    direction: "manager_proposal",
    status: "overtaken",
    keptByName: "Marta Ruiz",
  };
  const day = await openDay(m.root);
  expect(day.querySelector(".day-history")?.textContent).toContain(
    "Hours kept as clocked by Marta Ruiz. A newer change replaced this request.",
  );
});

it("withdraws only my waiting change from the open day and keeps the reason in History", async () => {
  const m = await mountManagerHours();
  const hours = m.data.hours.people[0]!.hours;
  const mine = {
    ...hours.pending.items[0]!,
    direction: "manager_proposal" as const,
    requestedByPersonId: "manager",
    date: "2026-01-05",
    id: "mine",
    status: "waiting-worker" as const,
    reason: "Late finish",
  };
  hours.pending.items = [
    { ...mine, id: "other", requestedByPersonId: "other", reason: "Early start" },
    mine,
    { ...mine, id: "also", reason: "Break" },
    { ...mine, id: "dispute", status: "disputed", reason: "Question" },
    { ...mine, id: "yesterday", date: "2026-01-04", reason: "Overnight" },
  ];
  const day = await openDay(m.root);
  const buttons = day.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("[data-withdraw]");
  const pressed = buttons[0]!;
  expect.soft(buttons).toHaveLength(2);
  expect(pressed.closest("article")?.textContent).toContain("Late finish");
  expect(pressed.textContent?.trim()).toBe("Withdraw change");
  expect(getComputedStyle(pressed.parentElement!).marginBlockStart).toBe("12px");
  hours.pending.items[1] = {
    ...mine,
    status: "withdrawn",
    requestedByName: "Marta Ruiz",
    withdrawnAt: "2026-01-06T09:00:00Z",
    requestEntryIds: ["edit"],
    history: [
      attendanceEntry({ entryId: "edit", entryKind: "correction", correctionReason: mine.reason }),
    ],
  };
  const save = deferred<void>();
  m.hold("POST", save.promise);
  pressed.focus();
  await click(day, "[data-withdraw]");
  await expect.poll(() => pressed.loading).toBe(true);
  expect.soft(day.activeElement).toBe(pressed);
  expect.soft(buttons[1]!.loading).toBe(false);
  expect.soft(buttons[1]!.disabled).toBe(true);
  const dialog = m.root.querySelector("workforce-hours-day-dialog")!;
  dialog.busy = false;
  await dialog.updateComplete;
  dialog.busy = true;
  await dialog.updateComplete;
  expect.soft(pressed.loading).toBe(false);
  save.resolve();
  await expect
    .poll(() => m.root.querySelector("wt-toast")?.message)
    .toContain("Change withdrawn: Ana Worker");
  expect(m.commands[0]).toMatchObject({
    action: "propose",
    withdraw: true,
    replaces: "mine",
    expectedRevision: "authoritative-day",
    changes: [],
    reason: "",
  });
  await expect.poll(() => m.root.querySelector("workforce-hours-day-dialog")).toBeNull();
  const view = await record(m.root);
  await expect
    .poll(() => view.shadowRoot!.activeElement)
    .toBe(view.shadowRoot!.querySelector('[data-day="2026-01-05"]'));
  const list = (await openDay(m.root)).querySelector(".day-history")!;
  const row = [...list.querySelectorAll("li")].find((li) => li.textContent?.includes("Withdrawn"))!;
  expect(row.textContent).toMatch(/Late finish\s*Withdrawn.*Marta Ruiz/s);
  expect(row.querySelector('time[datetime="2026-01-06T09:00:00Z"]')).not.toBeNull();
});
