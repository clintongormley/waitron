import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { chooseOption } from "@waitron/ui/src/test-helpers.js";
import { LiveData, type DashboardRequest } from "@waitron/dashboard-kit";
import type { AttendanceDayView, OwnAttendanceCommand } from "@waitron/dashboard-modules";
import { hoursText } from "@waitron/dashboard-modules/hours-ui";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { currentLocale, setLocale } from "../i18n/t.js";
import { hoursView, hoursWithPending } from "../../test/hours-fixtures.js";
import {
  attendanceEntry,
  attendanceInbox,
  attendancePrompt,
} from "../../test/attendance-fixtures.js";
import type { MyHoursPanel } from "./my-hours-panel.js";
const modules = import.meta.glob<typeof import("./my-hours-panel.js")>("./my-hours-panel.ts");
const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  vi.useRealTimers();
  setLocale(locale);
  vi.restoreAllMocks();
});
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const inbox = () => ({
  ...attendanceInbox([attendancePrompt({ personId: "p1", businessDay: "2026-01-05" })], []),
  personId: "p1",
  revision: "inbox-current",
  timeZone: "Europe/Madrid",
});
const clockIn = () =>
  attendanceEntry({
    personId: "p1",
    entryId: "clock-in",
    entryKind: "in",
    eventAt: "2026-01-05T09:05:00.000Z",
    offsetMinutes: 60,
    extension: null,
  });
const day = (): AttendanceDayView => {
  const { record } = hoursView();
  const [out] = record.entries;
  return {
    personId: "p1",
    date: "2026-01-05",
    timeZone: "Europe/Madrid",
    revision: "day-current",
    record: { ...record, entries: [{ ...out!, entry: clockIn() }, out!] },
    items: [],
  };
};
async function mount(
  options: {
    active?: boolean;
    live?: boolean;
    handlesTotals?: boolean;
    fetch?: (url: string, method: string, body: unknown) => Promise<unknown>;
  } = {},
) {
  const sent: OwnAttendanceCommand[] = [];
  const paths: string[] = [];
  const request: DashboardRequest = async <T>(url: string, method = "GET", body?: unknown) => {
    paths.push(url);
    if (method === "POST") sent.push(body as OwnAttendanceCommand);
    if (url.includes("/totals?") && !options.handlesTotals) return { runs: [] } as T;
    if (options.fetch) return (await options.fetch(url, method, body)) as T;
    return (
      url.endsWith("/inbox")
        ? inbox()
        : url.includes("/hours?")
          ? hoursView({ selection: { kind: "week" } })
          : url.includes("/day?")
            ? day()
            : {
                commandId: (body as OwnAttendanceCommand).commandId,
                entryIds: ["requested"],
                replayed: false,
              }
    ) as T;
  };
  const load = modules["./my-hours-panel.ts"];
  expect(load, "own hours panel").toBeTypeOf("function");
  await load!();
  setLocale("en-GB");
  const liveData = options.live ? new LiveData() : undefined;
  const result = await mountWidget<MyHoursPanel>("dashboard-my-hours-panel", {
    request,
    liveData,
    personId: "p1",
    active: options.active ?? true,
  });
  return { ...result, sent, paths, request, liveData };
}
async function ready(el: MyHoursPanel) {
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("workforce-hours-view")?.view).toBeTruthy(),
  );
}
function hoursRoot(el: MyHoursPanel) {
  return el.shadowRoot!.querySelector("workforce-hours-view")!.shadowRoot!;
}
async function openQuestions(el: MyHoursPanel) {
  const panel = page.elementLocator(el);
  const dialog = panel.getByRole("dialog", { name: "Check your times" });
  const open = panel.getByRole("button", { name: "Check your times" });
  if (
    !el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-dialog"]>("[data-questions-dialog]")
      ?.open
  ) {
    await open.click();
  }
  await expect.element(dialog).toBeVisible();
  return dialog;
}
async function answerQuestion(
  el: MyHoursPanel,
  action: "confirm" | "not-working" | "edit" | "accept" | "disagree",
) {
  await openQuestions(el);
  const question = el.shadowRoot!.querySelector("workforce-attendance-questions")!;
  await userEvent.click(question.shadowRoot!.querySelector(`[data-${action}]`)!);
}
async function openDay(el: MyHoursPanel) {
  await ready(el);
  await userEvent.click(hoursRoot(el).querySelector<HTMLElement>('[data-day="2026-01-05"]')!);
  await expect
    .poll(() => el.shadowRoot!.querySelector("workforce-hours-day-dialog")?.view?.date)
    .toBe("2026-01-05");
}
async function openCorrection(el: MyHoursPanel) {
  const dayDialog = el.shadowRoot!.querySelector("workforce-hours-day-dialog")!;
  const fix = page.elementLocator(dayDialog).getByRole("button", { name: "Fix my hours" });
  await expect.element(fix, { timeout: 2000 }).toBeVisible();
  await fix.click();
}
function save(el: MyHoursPanel) {
  el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.dispatchEvent(
    new CustomEvent("correction-save", {
      detail: {
        changes: [
          {
            target: { entryId: "automatic-out" },
            at: "2026-01-05T18:00:00.000Z",
            offsetMinutes: 60,
          },
        ],
        reason: "Finished stock count",
      },
      bubbles: true,
      composed: true,
    }),
  );
}
async function sendDisagreement(el: MyHoursPanel, reason: string) {
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  const input = editor
    .shadowRoot!.querySelector('[name="attendanceReason"]')!
    .shadowRoot!.querySelector<HTMLElement>("input, textarea")!;
  await page.elementLocator(input).fill(reason);
  await userEvent.click(editor.shadowRoot!.querySelector("[data-save]")!);
}
it("makes zero reads while inactive, starts lazily and releases private content on deactivation", async () => {
  const { el, paths } = await mount({ active: false });
  expect(paths).toEqual([]);
  el.active = true;
  await el.updateComplete;
  await ready(el);
  expect(paths.filter((p) => p.endsWith("/inbox"))).toHaveLength(1);
  el.active = false;
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).not.toContain("2026-01-05");
  el.active = true;
  await el.updateComplete;
  await ready(el);
  expect(paths.filter((p) => p.endsWith("/inbox"))).toHaveLength(2);
});
it("keeps the rota while a refresh updates the hours worked in the same week", async () => {
  let workedMinutes = 480;
  const { el, paths, liveData } = await mount({
    live: true,
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      if (url.includes("/hours?")) return hoursView({ selection: { kind: "week" }, workedMinutes });
      if (url === "/management-api/me/schedule/shifts?from=2026-01-05&to=2026-01-12")
        return [
          {
            id: "morning",
            startsAt: "2026-01-05T09:00:00Z",
            endsAt: "2026-01-05T13:30:00Z",
            plannedMinutes: 270,
            startsOffsetMinutes: 60,
            endsOffsetMinutes: 60,
            description: null,
            rosterVersionId: "published",
          },
        ];
      return { available: false, canExportAll: false };
    },
  });
  await expect
    .element(page.elementLocator(el).getByText("Shifts on the rota: 4 h 30 min"), { timeout: 2000 })
    .toBeVisible();
  expect(hoursRoot(el).querySelector("[data-total]")?.textContent).toContain("8 h");

  workedMinutes = 540;
  liveData!.invalidate([{ type: "time_entries" }]);

  await expect
    .poll(() => hoursRoot(el).querySelector("[data-total]")?.textContent)
    .toContain("9 h");
  await expect
    .element(page.elementLocator(el).getByText("Shifts on the rota: 4 h 30 min"))
    .toBeVisible();
  expect(paths.filter((url) => url.includes("/schedule/shifts?"))).toEqual([
    "/management-api/me/schedule/shifts?from=2026-01-05&to=2026-01-12",
  ]);
});
it("keeps another worker's day hidden and shows the right record on retry", async () => {
  let dayReads = 0;
  const otherWorkerRecord = hoursView({ personId: "p2" }).record;
  otherWorkerRecord.entries[0]!.entry.eventAt = "2026-01-05T19:30:00Z";
  const { el } = await mount({
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      if (url.includes("/day?"))
        return ++dayReads === 1 ? { ...day(), personId: "p2", record: otherWorkerRecord } : day();
      return hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await userEvent.click(hoursRoot(el).querySelector<HTMLElement>('[data-day="2026-01-05"]')!);
  const panel = page.elementLocator(el);
  await expect.element(panel.getByRole("dialog", { name: "Mon 5 Jan" })).toBeVisible();
  const detail = page.elementLocator(el.shadowRoot!.querySelector("workforce-hours-day-dialog")!);
  await expect
    .element(detail.getByRole("alert"))
    .toMatchTextContent("The day's hours could not be loaded.");
  await expect.element(detail.getByText("Worked", { exact: true })).not.toBeInTheDocument();
  await expect.element(detail.getByText(/20:30/)).not.toBeInTheDocument();

  await detail.getByRole("button", { name: "Try again" }).click();

  await expect.element(detail.getByText("Worked", { exact: true })).toBeVisible();
  await expect.element(detail.getByText(/18:00/)).toBeVisible();
  await expect.element(detail.getByText(/20:30/)).not.toBeInTheDocument();
  expect(dayReads).toBe(2);
  await expect.element(detail.getByRole("alert")).not.toBeInTheDocument();
});
it("shows the chosen day's rota and returns focus to the day button when closed", async () => {
  const { el } = await mount({
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      if (url.includes("/hours?")) return hoursView({ selection: { kind: "week" } });
      if (url.includes("/day?")) return day();
      if (url.includes("/schedule/shifts?"))
        return [
          {
            id: "morning",
            startsAt: "2026-01-05T09:00:00Z",
            endsAt: "2026-01-05T13:30:00Z",
            plannedMinutes: 270,
            startsOffsetMinutes: 60,
            endsOffsetMinutes: 60,
            description: null,
            rosterVersionId: "published",
          },
        ];
      return { available: false, canExportAll: false };
    },
  });
  await ready(el);
  const opener = hoursRoot(el).querySelector<HTMLElement>('[data-day="2026-01-05"]')!;
  opener.focus();
  await userEvent.keyboard("{Enter}");
  const panel = page.elementLocator(el);
  await expect.element(panel.getByRole("dialog", { name: "Mon 5 Jan" })).toBeVisible();
  const detail = page.elementLocator(el.shadowRoot!.querySelector("workforce-hours-day-dialog")!);
  await expect.element(detail.getByText(/Shift on the rota:/), { timeout: 2000 }).toBeVisible();
  await expect.element(detail.getByText("10:00", { exact: true })).toBeVisible();
  await expect.element(detail.getByText("14:30", { exact: true })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => hoursRoot(el).activeElement).toBe(opener);
});
it("shows only Waitron's clock-out stamp in a personal Hours question", async () => {
  const value = inbox();
  value.prompts[0]!.history[0]!.eventAt = "2026-01-05T17:00:00.000Z";
  value.prompts[0]!.history.unshift(
    attendanceEntry({
      entryId: "original-in",
      personId: "p1",
      entryKind: "in",
      eventAt: "2026-01-05T09:00:00.000Z",
    }),
  );
  const { el } = await mount({
    fetch: async (url) =>
      url.endsWith("/inbox") ? value : hoursView({ selection: { kind: "week" } }),
  });
  await ready(el);
  await openQuestions(el);
  const card = el
    .shadowRoot!.querySelector("workforce-attendance-questions")!
    .shadowRoot!.querySelector("article")!;
  expect([...card.querySelectorAll("time")].map((time) => time.getAttribute("datetime"))).toEqual([
    "2026-01-05T17:00:00.000Z",
  ]);
  expect(card.querySelector("p")!.textContent!.replace(/\s+/g, " ").trim()).toBe(
    "Waitron clocked you out at 19:00, when you last used a till.",
  );
});
it("reads the current own day before fixing and sends a reasoned request without person or manager authority", async () => {
  const { el, sent, paths } = await mount();
  await openDay(el);
  await openCorrection(el);
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  const time = editor
    .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="attendanceTime1"]')!
    .shadowRoot!.querySelector("input")!;
  const reason = editor
    .shadowRoot!.querySelector("wt-textarea")!
    .shadowRoot!.querySelector("textarea")!;
  await page.elementLocator(time).fill("19:00");
  await page.elementLocator(reason).fill("Finished stock count");
  await page.elementLocator(editor).getByRole("button", { name: "Send for approval" }).click();
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(paths).toContain("/management-api/me/attendance/day?date=2026-01-05");
  expect(sent[0]).toEqual({
    commandId: expect.any(String),
    expectedRevision: "day-current",
    action: "request",
    questionId: null,
    date: "2026-01-05",
    changes: [
      { target: { entryId: "automatic-out" }, at: "2026-01-05T18:00:00.000Z", offsetMinutes: 60 },
    ],
    reason: "Finished stock count",
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.open).toBe(
      false,
    ),
  );
  expect(el.shadowRoot!.querySelector("[data-approve]")).toBeNull();
});
it("keeps the typed correction when a live update replaces the selected day's revision", async () => {
  let current = day();
  const { el, liveData, sent } = await mount({
    live: true,
    fetch: async (url, method, body) => {
      if (method === "POST")
        return {
          commandId: (body as OwnAttendanceCommand).commandId,
          entryIds: ["saved"],
          replayed: false,
        };
      return url.endsWith("/inbox")
        ? inbox()
        : url.includes("/day?")
          ? current
          : hoursView({ selection: { kind: "week" } });
    },
  });
  await openDay(el);
  const dayDialog = el.shadowRoot!.querySelector("workforce-hours-day-dialog")!;
  await openCorrection(el);
  const sharedDialog = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await sharedDialog.updateComplete;
  const editor = page.elementLocator(sharedDialog);
  const reasonField = sharedDialog.shadowRoot!.querySelector("wt-textarea")!;
  expect(reasonField.label).toBe("Why");
  const reason = page.elementLocator(reasonField.shadowRoot!.querySelector("textarea")!);
  await reason.fill("Finished stock count");
  const timeInput = () =>
    sharedDialog
      .shadowRoot!.querySelector<HTMLElementTagNameMap["wt-input"]>('[name="attendanceTime1"]')!
      .shadowRoot!.querySelector("input")!;
  const time = timeInput();
  await page.elementLocator(time).fill("19:00");
  const send = editor.getByRole("button", { name: "Send for approval" });
  await expect.element(send, { timeout: 2000 }).toBeEnabled();
  current = day();
  current.revision = "changed-by-a-manager";
  current.record.entries.find(({ entry }) => entry.entryId === "automatic-out")!.entry.eventAt =
    "2026-01-05T19:00:00.000Z";
  liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => dayDialog.view?.revision).toBe("changed-by-a-manager");
  await expect.element(send, { timeout: 2000 }).toBeDisabled();
  await expect.element(editor.getByText("Your hours changed.", { exact: false })).toBeVisible();
  expect(time.value).toBe("19:00");
  await expect.element(reason).toHaveValue("Finished stock count");
  expect(sharedDialog.workerDay?.revision).toBe("day-current");
  save(el);
  expect(sent).toEqual([]);
  await editor.getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => sharedDialog.open).toBe(false);
  await openCorrection(el);
  await expect.poll(() => timeInput().value).toBe("20:00");
  await expect
    .element(editor.getByText("Your hours changed.", { exact: false }))
    .not.toBeInTheDocument();
  await page.elementLocator(timeInput()).fill("20:20");
  await reason.fill("Checked the actual time");
  await send.click();
  await expect.poll(() => sent[0]?.expectedRevision).toBe("changed-by-a-manager");
  await expect.poll(() => sharedDialog.open).toBe(false);
});
it("offers a blank shift through the reused worker request form on a day with no times", async () => {
  const empty = day();
  empty.record = { ...empty.record, entries: [], sessions: [] };
  const { el } = await mount({
    fetch: async (url) =>
      url.endsWith("/inbox")
        ? inbox()
        : url.includes("/day?")
          ? empty
          : hoursView({ selection: { kind: "week" } }),
  });
  await openDay(el);
  await openCorrection(el);
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await editor.updateComplete;
  expect(editor.shadowRoot!.querySelector("wt-combobox")).toBeNull();
  const times =
    editor.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]');
  expect([...times].map(({ label, value }) => [label, value])).toEqual([
    ["Clocked in", ""],
    ["Clocked out", ""],
  ]);
});
it("does not authorise a forged summary target and uses only the current inbox revision for confirmation", async () => {
  const { el, sent } = await mount();
  await ready(el);
  save(el);
  expect(sent).toEqual([]);
  await answerQuestion(el, "confirm");
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toMatchObject({
    action: "confirm",
    questionId: "question",
    expectedRevision: "inbox-current",
  });
});
it("sends I wasn't working for a till-use question with the current inbox revision", async () => {
  const tillUse = attendancePrompt({
    id: "till-use",
    questionId: "till-use",
    personId: "p1",
    businessDay: "2026-01-05",
    kind: "missing-times",
    automaticEntryId: null,
    missingKinds: ["in", "out"],
    history: [],
    subject: { kind: "till-use", at: "2026-01-05T08:40:00.000Z", offsetMinutes: 60 },
  });
  const { el, sent } = await mount({
    fetch: async (url, method, body) => {
      if (url.endsWith("/inbox")) return { ...inbox(), prompts: [tillUse] };
      if (url.includes("/hours?")) return hoursView({ selection: { kind: "week" } });
      if (method === "POST")
        return {
          commandId: (body as OwnAttendanceCommand).commandId,
          entryIds: [],
          replayed: false,
        };
      return { available: false, canExportAll: false };
    },
  });
  await ready(el);
  await answerQuestion(el, "not-working");
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual({
    action: "not-working",
    questionId: "till-use",
    commandId: expect.any(String),
    expectedRevision: "inbox-current",
  });
});
it("opens a till-use question's Fix my hours on its day with the till use, and sends the change with the question", async () => {
  const subject = { kind: "till-use" as const, at: "2026-01-05T08:40:00.000Z", offsetMinutes: 60 };
  const tillUse = attendancePrompt({
    id: "till-use",
    questionId: "till-use",
    personId: "p1",
    businessDay: "2026-01-05",
    day: {
      businessDay: "2026-01-05",
      startAt: "2026-01-05T04:00:00.000Z",
      endAt: "2026-01-06T04:00:00.000Z",
    },
    timeZone: "Europe/Madrid",
    kind: "missing-times",
    automaticEntryId: null,
    missingKinds: ["in", "out"],
    history: [],
    subject,
  });
  const { el, sent } = await mount({
    fetch: async (url, method, body) => {
      if (method === "POST")
        return {
          commandId: (body as OwnAttendanceCommand).commandId,
          entryIds: ["requested"],
          replayed: false,
        };
      if (url.endsWith("/inbox")) return { ...inbox(), prompts: [tillUse] };
      if (url.includes("/day?")) return day();
      return hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "edit");
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  expect([editor.workerDay?.date, editor.missingKinds, editor.tillUse]).toEqual([
    "2026-01-05",
    [],
    { at: subject.at, offsetMinutes: 60, dayStarts: "05:00" },
  ]);
  await editor.updateComplete;
  await page.elementLocator(editor).getByRole("button", { name: "Change clock-in" }).click();
  const input = (name: string) =>
    page.elementLocator(
      editor
        .shadowRoot!.querySelector(`[name="${name}"]`)!
        .shadowRoot!.querySelector<HTMLElement>("input, textarea")!,
    );
  await input("attendanceTime0").fill("09:35");
  await input("attendanceReason").fill("Opened up early");
  await page.elementLocator(editor).getByRole("button", { name: "Send for approval" }).click();
  await expect
    .poll(() => sent[0])
    .toMatchObject({
      action: "request",
      questionId: "till-use",
      date: "2026-01-05",
      expectedRevision: "inbox-current",
      changes: [
        { target: { entryId: "clock-in" }, at: "2026-01-05T08:35:00.000Z", offsetMinutes: 60 },
      ],
      reason: "Opened up early",
    });
});
it("reads the rota's local start day for a night card with a clock-in already waiting", async () => {
  const rota = attendancePrompt({
    id: "rota",
    questionId: "rota",
    personId: "p1",
    businessDay: "2026-01-05",
    day: {
      businessDay: "2026-01-05",
      startAt: "2026-01-05T04:00:00.000Z",
      endAt: "2026-01-06T04:00:00.000Z",
    },
    kind: "missing-times",
    automaticEntryId: null,
    timeZone: "Europe/Madrid",
    missingKinds: ["out"],
    history: [],
    subject: {
      kind: "rota-shift",
      startsAt: "2026-01-05T23:30:00.000Z",
      startsOffsetMinutes: 60,
      endsAt: "2026-01-06T02:00:00.000Z",
      endsOffsetMinutes: 60,
    },
  });
  const { el, paths } = await mount({
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return { ...inbox(), prompts: [rota] };
      if (url.includes("/day?"))
        return { ...day(), date: url.slice(-10), record: { ...day().record, entries: [] } };
      return hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "edit");
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  expect(paths).toContain("/management-api/me/attendance/day?date=2026-01-06");
  await page.elementLocator(editor).getByRole("button", { name: "Rota 00:30–03:00" }).click();
  expect(
    [...editor.shadowRoot!.querySelectorAll("wt-input")].map((field) => [field.label, field.value]),
  ).toEqual([["Clocked out", "03:00"]]);
});

it("opens a rota-shift question's Fix my hours on its day with that shift's Rota pill, and sends both times with the question", async () => {
  const shift = {
    startsAt: "2026-01-05T18:00:00.000Z",
    startsOffsetMinutes: 60,
    endsAt: "2026-01-05T22:30:00.000Z",
    endsOffsetMinutes: 60,
  };
  const rota = attendancePrompt({
    id: "rota",
    questionId: "rota",
    personId: "p1",
    businessDay: "2026-01-05",
    day: {
      businessDay: "2026-01-05",
      startAt: "2026-01-05T04:00:00.000Z",
      endAt: "2026-01-06T04:00:00.000Z",
    },
    timeZone: "Europe/Madrid",
    kind: "missing-times",
    automaticEntryId: null,
    missingKinds: ["in", "out"],
    history: [],
    subject: { kind: "rota-shift", ...shift },
  });
  const { el, sent } = await mount({
    fetch: async (url, method, body) => {
      if (method === "POST")
        return {
          commandId: (body as OwnAttendanceCommand).commandId,
          entryIds: ["requested-in", "requested-out"],
          replayed: false,
        };
      if (url.endsWith("/inbox")) return { ...inbox(), prompts: [rota] };
      if (url.includes("/day?")) return day();
      return hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "edit");
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  expect([editor.workerDay?.date, editor.missingKinds, editor.rotaShift]).toEqual([
    "2026-01-05",
    [],
    { ...shift, businessDay: "2026-01-05", dayStarts: "05:00" },
  ]);
  await editor.updateComplete;
  await page.elementLocator(editor).getByRole("button", { name: "Rota 19:00–23:30" }).click();
  const reason = editor
    .shadowRoot!.querySelector('[name="attendanceReason"]')!
    .shadowRoot!.querySelector<HTMLElement>("textarea")!;
  await page.elementLocator(reason).fill("Forgot to clock in");
  await page.elementLocator(editor).getByRole("button", { name: "Send for approval" }).click();
  await expect
    .poll(() => sent[0])
    .toMatchObject({
      action: "request",
      questionId: "rota",
      date: "2026-01-05",
      expectedRevision: "inbox-current",
      changes: [
        { target: { missingKind: "in" }, at: shift.startsAt, offsetMinutes: 60 },
        { target: { missingKind: "out" }, at: shift.endsAt, offsetMinutes: 60 },
      ],
      reason: "Forgot to clock in",
    });
});
it.each([
  {
    kind: "automatic-out" as const,
    missingKinds: [],
    field: "attendanceTime1",
    change: { target: { entryId: "automatic-out" } },
  },
  {
    kind: "missing-times" as const,
    missingKinds: ["out" as const],
    field: "attendanceTime2",
    change: { target: { missingKind: "out" } },
  },
])(
  "opens the whole day's Fix my hours from a $kind Hours question and answers it",
  async ({ kind, missingKinds, field, change }) => {
    const automatic = kind === "automatic-out";
    const prompt = attendancePrompt({
      personId: "p1",
      businessDay: "2026-01-05",
      kind,
      automaticEntryId: automatic ? "automatic-out" : null,
      missingKinds,
      history: automatic
        ? [attendanceEntry({ eventAt: "2026-01-05T17:00:00.000Z", offsetMinutes: 60 })]
        : [clockIn()],
    });
    const { el, sent } = await mount({
      fetch: async (url, method, body) => {
        if (method === "POST") {
          return {
            commandId: (body as OwnAttendanceCommand).commandId,
            entryIds: ["requested"],
            replayed: false,
          };
        }
        if (url.endsWith("/inbox")) return { ...inbox(), prompts: [prompt] };
        if (url.includes("/day?")) return day();
        return hoursView({ selection: { kind: "week" } });
      },
    });
    await ready(el);
    await answerQuestion(el, "edit");
    const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
    await expect.poll(() => editor.open).toBe(true);
    expect([editor.workerDay?.date, editor.missingKinds]).toEqual(["2026-01-05", missingKinds]);
    expect(editor.shadowRoot!.querySelector("wt-dialog")!.heading).toBe("Fix my hours");
    const input = (selector: string) =>
      page.elementLocator(
        editor
          .shadowRoot!.querySelector(selector)!
          .shadowRoot!.querySelector<HTMLElement>("input, textarea")!,
      );
    await input(`[name="${field}"]`).fill("19:00");
    await input('[name="attendanceReason"]').fill("Finished stock count");
    await page.elementLocator(editor).getByRole("button", { name: "Send for approval" }).click();
    await expect
      .poll(() => sent[0])
      .toMatchObject({
        action: "request",
        questionId: "question",
        date: "2026-01-05",
        expectedRevision: "inbox-current",
        changes: [{ ...change, at: "2026-01-05T18:00:00.000Z", offsetMinutes: 60 }],
      });
    await expect.poll(() => editor.open).toBe(false);
  },
);

it("keeps the single-time window for a missing clock-out whose clock-in is not in the day read", async () => {
  const prompt = attendancePrompt({
    personId: "p1",
    businessDay: "2026-01-05",
    kind: "missing-times",
    automaticEntryId: null,
    missingKinds: ["out"],
    history: [
      attendanceEntry({
        entryId: "late-in",
        entryKind: "in",
        eventAt: "2026-01-06T00:00:00.000Z",
        offsetMinutes: 60,
        extension: null,
      }),
    ],
  });
  const { el, sent } = await mount({
    fetch: async (url, method, body) => {
      if (method === "POST") {
        return {
          commandId: (body as OwnAttendanceCommand).commandId,
          entryIds: ["requested"],
          replayed: false,
        };
      }
      if (url.endsWith("/inbox")) return { ...inbox(), prompts: [prompt] };
      if (url.includes("/day?")) return day();
      return hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "edit");
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  await editor.updateComplete;
  expect(editor.workerDay).toBeUndefined();
  expect(editor.initialChanges).toEqual([
    { target: { missingKind: "out" }, at: "", offsetMinutes: 0 },
  ]);
  const input = (name: string) =>
    page.elementLocator(
      editor
        .shadowRoot!.querySelector(`[name="${name}"]`)!
        .shadowRoot!.querySelector<HTMLElement>("input, textarea")!,
    );
  await input("attendanceDate0").fill("2026-01-06");
  await input("attendanceTime0").fill("03:00");
  await input("attendanceReason").fill("Forgot the clock");
  await page.elementLocator(editor).getByRole("button", { name: "Save" }).click();
  await expect
    .poll(() => sent[0])
    .toEqual({
      commandId: expect.any(String),
      action: "request",
      questionId: "question",
      expectedRevision: "inbox-current",
      reason: "Forgot the clock",
      changes: [
        { target: { missingKind: "out" }, at: "2026-01-06T02:00:00.000Z", offsetMinutes: 60 },
      ],
    });
});

it("opens Waitron's clock-out alone when the day read does not hold it", async () => {
  const late = attendanceEntry({ entryId: "late-out", eventAt: "2026-01-06T02:00:00.000Z" });
  const prompt = attendancePrompt({
    personId: "p1",
    businessDay: "2026-01-05",
    automaticEntryId: "late-out",
    history: [late],
  });
  const { el } = await mount({
    fetch: async (url) =>
      url.endsWith("/inbox")
        ? { ...inbox(), prompts: [prompt] }
        : url.includes("/day?")
          ? day()
          : hoursView({ selection: { kind: "week" } }),
  });
  await ready(el);
  await answerQuestion(el, "edit");
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open).toBe(true);
  expect([editor.workerDay, editor.initialChanges]).toEqual([
    undefined,
    [{ target: { entryId: "late-out" }, at: late.eventAt, offsetMinutes: late.offsetMinutes }],
  ]);
});

it("retires a held old person's read and never publishes it in a new owner", async () => {
  const held = deferred<unknown>();
  const { el } = await mount({
    fetch: async (url) => (url.endsWith("/inbox") ? held.promise : hoursView()),
  });
  el.personId = "other";
  el.active = false;
  await el.updateComplete;
  held.resolve(inbox());
  await new Promise((r) => requestAnimationFrame(r));
  await el.updateComplete;
  expect(el.shadowRoot!.textContent).not.toContain("Deli");
  expect(el.shadowRoot!.querySelector("workforce-hours-view")).toBeNull();
});
it("rejects a mismatched private summary", async () => {
  const { el } = await mount({
    fetch: async (url) =>
      url.endsWith("/inbox")
        ? inbox()
        : hoursView({ personId: "other", selection: { kind: "week" } }),
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-read-error]")).not.toBeNull());
  expect(el.shadowRoot!.querySelector("workforce-hours-view")?.view).toBeFalsy();
});
it("puts a refused correction reason beside the reason field and leaves the form open", async () => {
  const { el, sent } = await mount({
    fetch: async (url, method) => {
      if (method === "POST") throw { status: 400, params: { field: "reason" } };
      return url.endsWith("/inbox")
        ? inbox()
        : url.includes("/day?")
          ? day()
          : hoursView({ selection: { kind: "week" } });
    },
  });
  await openDay(el);
  await openCorrection(el);
  save(el);
  const dialog = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  const reason = dialog.shadowRoot!.querySelector("wt-textarea")!;
  await expect.poll(() => reason.error).toBe("Check the reason for the change.");
  expect(dialog.open).toBe(true);
  expect(sent).toHaveLength(1);
});

it("blocks an open correction when the day's record changes", async () => {
  let revision = "day-current";
  const { el, sent, liveData } = await mount({
    live: true,
    fetch: async (url) =>
      url.endsWith("/inbox")
        ? inbox()
        : url.includes("/day?")
          ? { ...day(), revision }
          : hoursView({ selection: { kind: "week" } }),
  });
  await openDay(el);
  await openCorrection(el);
  const dialog = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  expect(dialog.blocked).toBe(false);
  revision = "day-replaced";
  liveData!.invalidate([{ type: "time_entries" }]);
  await expect.poll(() => dialog.error).toContain("Your hours changed.");
  expect(dialog.blocked).toBe(true);
  save(el);
  expect(sent).toEqual([]);
});

it("retains an action refusal and edited form when read refresh recovers", async () => {
  const { el, sent, liveData } = await mount({
    live: true,
    fetch: async (url, method) => {
      if (method === "POST") throw { status: 409, code: "correction.stale" };
      return url.endsWith("/inbox")
        ? inbox()
        : url.includes("/day?")
          ? day()
          : hoursView({ selection: { kind: "week" } });
    },
  });
  await openDay(el);
  await openCorrection(el);
  save(el);
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  const dialog = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => dialog.error).toBeTruthy();
  const refusal = dialog.error;
  liveData!.invalidate([{ type: "time_entries" }]);
  await new Promise((r) => requestAnimationFrame(r));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.open).toBe(true);
  expect(dialog.error).toBe(refusal);
  expect(el.shadowRoot!.querySelector("[data-action-error], .list-refusal")).toBeNull();
  dialog.dispatchEvent(new CustomEvent("correction-cancel"));
  await expect.poll(() => dialog.open).toBe(false);
  expect(el.shadowRoot!.querySelector("[data-action-error], .list-refusal")).toBeNull();
});
it("recovers a lost POST by receipt, closes the editor before a failed refresh and keeps it a read error", async () => {
  let written = false;
  const { el, sent } = await mount({
    fetch: async (url, method) => {
      if (method === "POST") {
        written = true;
        throw { code: "connection.lost" };
      }
      if (url.includes("/commands/"))
        return { commandId: url.split("/").at(-1), entryIds: ["saved"], replayed: true };
      if (written) throw { code: "connection.lost" };
      return url.endsWith("/inbox")
        ? inbox()
        : url.includes("/day?")
          ? day()
          : hoursView({ selection: { kind: "week" } });
    },
  });
  await openDay(el);
  await openCorrection(el);
  save(el);
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.open).toBe(
      false,
    ),
  );
  expect(
    el
      .shadowRoot!.querySelector("workforce-hours-day-dialog")!
      .shadowRoot!.querySelector("[data-first-read-failed] [data-first-read-retry]"),
  ).not.toBeNull();
  expect(el.shadowRoot!.querySelector(".list-refusal wt-banner")).toBeNull();
});
it("keeps the exact UUID/payload/revision after a known absent receipt", async () => {
  let attempts = 0;
  const { el, sent } = await mount({
    fetch: async (url, method, body) => {
      if (method === "POST") {
        if (++attempts === 1) throw { code: "connection.lost" };
        return {
          commandId: (body as OwnAttendanceCommand).commandId,
          entryIds: ["saved"],
          replayed: false,
        };
      }
      return url.includes("/commands/")
        ? null
        : url.endsWith("/inbox")
          ? inbox()
          : url.includes("/day?")
            ? day()
            : hoursView({ selection: { kind: "week" } });
    },
  });
  await openDay(el);
  await openCorrection(el);
  save(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-retry-command]")).not.toBeNull(),
  );
  save(el);
  expect(sent).toHaveLength(1);
  await userEvent.click(
    el
      .shadowRoot!.querySelector("workforce-attendance-correction-dialog")!
      .shadowRoot!.querySelector("[data-retry-command]")!,
  );
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]).toEqual(sent[0]);
});
it("makes one passive summary read on first entry rather than fetching it twice", async () => {
  const { el, paths } = await mount();
  await ready(el);
  await new Promise((r) => requestAnimationFrame(r));
  expect(paths.filter((p) => p.includes("/hours?"))).toHaveLength(1);
});
it("reads hours once the inbox arrives", async () => {
  const { el, paths } = await mount();
  await ready(el);
  const inboxRead = paths.findIndex((p) => p.endsWith("/inbox"));
  const hoursRead = paths.findIndex((p) => p.includes("/hours?"));
  expect(inboxRead).toBeGreaterThanOrEqual(0);
  expect(hoursRead).toBeGreaterThan(inboxRead);
});
it("waits for the inbox before reading a chosen period, then reads the summary once", async () => {
  const held = deferred<unknown>();
  const { el, paths } = await mount({
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return held.promise;
      const params = new URL(url, location.origin).searchParams;
      return hoursView({
        selection: {
          kind: params.get("kind") as "week" | "month",
          ...(params.has("date") ? { date: params.get("date")! } : {}),
        },
      });
    },
  });
  await vi.waitFor(() => expect(paths.some((p) => p.endsWith("/inbox"))).toBe(true));
  const shape = () => el.shadowRoot!.querySelector("wt-placeholder");
  await vi.waitFor(() => expect(shape()).not.toBeNull());
  const control = () => hoursRoot(el).querySelector("wt-segmented-control")!;
  expect(shape()!.getBoundingClientRect().top).toBeGreaterThan(
    control().getBoundingClientRect().bottom,
  );
  const next = () =>
    hoursRoot(el).querySelector<HTMLElementTagNameMap["wt-button"]>('[data-step="next"]')!;
  const disabledBefore = [control().disabled, next().disabled];
  control().dispatchEvent(
    new CustomEvent("wt-change", { detail: { value: "month" }, bubbles: true, composed: true }),
  );
  next().click();
  await el.updateComplete;
  await new Promise((r) => requestAnimationFrame(r));
  const hoursReadsBefore = paths.filter((p) => p.includes("/hours?"));
  held.resolve(inbox());
  await ready(el);
  await new Promise((r) => requestAnimationFrame(r));
  expect(paths.filter((p) => p.includes("/hours?"))).toEqual([
    "/management-api/me/attendance/hours?kind=week",
  ]);
  expect(hoursReadsBefore).toEqual([]);
  expect(disabledBefore).toEqual([true, true]);
  expect([control().disabled, next().disabled]).toEqual([false, false]);
});
it("opens Check your times from My hours and returns focus on dismissal", async () => {
  const { el, sent } = await mount();
  await ready(el);
  const panel = page.elementLocator(el);
  const open = panel.getByRole("button", { name: "Check your times" });
  const summary = panel.getByRole("status").filter({ hasText: "1 question about your times" });
  await expect.element(summary, { timeout: 2000 }).toBeVisible();
  await expect.element(open, { timeout: 2000 }).toBeVisible();
  await open.click();
  const dialog = panel.getByRole("dialog", { name: "Check your times" });
  await expect.element(dialog).toBeVisible();
  const questions = page.elementLocator(
    el.shadowRoot!.querySelector("workforce-attendance-questions")!,
  );
  await expect.element(questions.getByRole("heading", { name: "Mon 5 Jan" })).toBeVisible();
  await expect.element(questions.getByText("The deli", { exact: false })).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog, { timeout: 2000 }).not.toBeInTheDocument();
  const button = open.element();
  await expect.poll(() => (button.getRootNode() as ShadowRoot).activeElement).toBe(button);
  expect(sent).toEqual([]);
});
it("keeps recovery in the question dialog after a lost reply and returns to My hours once found", async () => {
  let recorded = false;
  let receiptReads = 0;
  const heldReceipt = deferred<void>();
  const { el, sent, liveData } = await mount({
    live: true,
    fetch: async (url, method) => {
      if (method === "POST") {
        recorded = true;
        throw { code: "connection.lost" };
      }
      if (url.includes("/commands/")) {
        receiptReads++;
        if (receiptReads === 2) await heldReceipt.promise;
        if (receiptReads < 3) throw { code: "connection.lost" };
        return { commandId: url.split("/").at(-1), entryIds: ["saved"], replayed: true };
      }
      if (url.endsWith("/inbox")) return recorded ? { ...inbox(), prompts: [] } : inbox();
      return hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "confirm");
  const retryInDialog = () =>
    page
      .elementLocator(el.shadowRoot!.querySelector("workforce-attendance-questions")!)
      .getByRole("button", { name: "Retry read" });
  await expect.element(retryInDialog(), { timeout: 2000 }).toBeEnabled();
  await userEvent.keyboard("{Escape}");
  const panel = page.elementLocator(el);
  await panel.getByRole("button", { name: "Retry read" }).click();
  await expect.poll(() => receiptReads).toBe(2);
  await panel.getByRole("button", { name: "Check your times" }).click();
  await expect
    .element(panel.getByRole("dialog", { name: "Check your times" }), { timeout: 2000 })
    .toBeVisible();
  const questions = el.shadowRoot!.querySelector("workforce-attendance-questions")!;
  const retry = retryInDialog();
  liveData!.invalidate([{ type: "attendance_questions" }]);
  await expect.poll(() => questions.inbox?.prompts.length).toBe(0);
  await expect.element(retry, { timeout: 2000 }).toBeVisible();
  heldReceipt.resolve();
  await retry.click();
  await expect.poll(() => el.shadowRoot!.activeElement?.tagName).toBe("H1");
  expect(sent).toHaveLength(1);
  expect(receiptReads).toBe(3);
});
it.each([
  ["a lost receipt reply", "Could not confirm whether your response was recorded.", "Retry read"],
  ["an absent receipt", "No response was recorded.", "Retry response"],
])(
  "shows what failed after %s and offers recovery as a button",
  async (receipt, message, action) => {
    const { el } = await mount({
      fetch: async (url, method) => {
        if (method === "POST") throw { code: "connection.lost" };
        if (url.includes("/commands/")) {
          if (receipt === "a lost receipt reply") throw { code: "connection.lost" };
          return null;
        }
        return url.endsWith("/inbox") ? inbox() : hoursView({ selection: { kind: "week" } });
      },
    });
    await ready(el);
    await answerQuestion(el, "confirm");
    const questions = el.shadowRoot!.querySelector("workforce-attendance-questions")!;
    await expect
      .element(page.elementLocator(questions).getByRole("button", { name: action }), {
        timeout: 2000,
      })
      .toBeEnabled();
    expect(
      questions.shadowRoot!.querySelector("[data-error][role=alert]")?.textContent?.trim(),
    ).toBe(message);
    if (receipt === "a lost receipt reply") {
      setLocale("es-ES");
      const name = hoursText("es-ES", "attendance.retry_read");
      await expect
        .element(page.elementLocator(questions).getByRole("button", { name, exact: true }), {
          timeout: 2000,
        })
        .toBeEnabled();
      await userEvent.keyboard("{Escape}");
      await expect
        .element(page.elementLocator(el).getByRole("button", { name, exact: true }), {
          timeout: 2000,
        })
        .toBeEnabled();
    }
  },
);
it("drops a refused answer when Questions closes", async () => {
  const { el } = await mount({
    fetch: async (url, method) => {
      if (method === "POST") throw { status: 409, code: "attendance.state_changed" };
      return url.endsWith("/inbox") ? inbox() : hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "confirm");
  const questions = () => el.shadowRoot!.querySelector("workforce-attendance-questions");
  await expect.poll(() => questions()?.error).toBe("The attendance record changed.");
  await userEvent.keyboard("{Escape}");
  await expect.poll(questions).toBeNull();
  expect(el.shadowRoot!.querySelector(".list-refusal")).toBeNull();
});
it.each(["close", "period"])("shows a refused retry until %s", async (dismiss) => {
  let attempts = 0;
  const { el } = await mount({
    fetch: async (url, method) => {
      if (method === "POST") {
        if (++attempts === 1) throw { code: "connection.lost" };
        throw { status: 409, code: "attendance.state_changed" };
      }
      if (url.includes("/commands/")) return null;
      return url.endsWith("/inbox") ? inbox() : hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "confirm");
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-retry-command]")).toBeTruthy();
  await userEvent.keyboard("{Escape}");
  const stripTop = () => root.querySelector(".questions-strip")!.getBoundingClientRect().top;
  const before = stripTop();
  const hours = root.querySelector("workforce-hours-view")!.shadowRoot!;
  const totalTop = () => hours.querySelector("wt-amount-block")!.getBoundingClientRect().top;
  const totalBefore = totalTop();
  await userEvent.click(root.querySelector("[data-retry-command]")!);
  const refusal = () =>
    root.querySelector<HTMLElementTagNameMap["wt-banner"]>(".list-refusal wt-banner");
  await expect.poll(() => refusal()?.message).toBe("The attendance record changed.");
  expect(stripTop()).toBe(before);
  expect(totalTop()).toBe(totalBefore);
  expect(
    refusal()!.getBoundingClientRect().top -
      hours.querySelector(".window")!.getBoundingClientRect().bottom,
  ).toBe(8);
  if (dismiss === "close")
    await userEvent.click(refusal()!.shadowRoot!.querySelector("wt-icon-button")!);
  else
    el.shadowRoot!.querySelector("workforce-hours-view")!.dispatchEvent(
      new CustomEvent("hours-select", { detail: { selection: { kind: "month" } } }),
    );
  await expect.poll(refusal).toBeNull();
});
it("month selections retire a held older summary", async () => {
  const held = deferred<unknown>();
  const { el, paths } = await mount({
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      const params = new URL(url, location.origin).searchParams;
      if (params.get("kind") === "month") return held.promise;
      return hoursView({
        selection: { kind: params.get("kind") as "week" | "month" },
        workedMinutes: 480,
      });
    },
  });
  await ready(el);
  const change = async (name: string, value: string) => {
    hoursRoot(el)
      .querySelector(`[name="${name}"]`)!
      .dispatchEvent(
        new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
      );
    await el.updateComplete;
  };
  await change("hoursWindow", "month");
  await vi.waitFor(() => expect(paths.some((p) => p.includes("kind=month"))).toBe(true));
  await change("hoursWindow", "week");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("workforce-hours-view")!.view?.selection.kind).toBe("week"),
  );
  held.resolve(hoursView({ selection: { kind: "month" }, workedMinutes: 999 }));
  await new Promise((r) => requestAnimationFrame(r));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("workforce-hours-view")!.view?.selection.kind).toBe("week");
  expect(el.shadowRoot!.querySelector("workforce-hours-view")!.view?.workedMinutes).toBe(480);
});
it("keeps the first-read shapes when Month replaces a pending Week", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const month = deferred<unknown>();
  const { el, paths } = await mount({
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      if (url.includes("kind=week")) return new Promise(() => {});
      if (url.includes("kind=month")) return month.promise;
      return { available: false, canExportAll: false };
    },
  });
  const shape = () => el.shadowRoot!.querySelector("wt-placeholder");
  const title = () => hoursRoot(el).querySelector(".fixed-title strong")!;
  const titleShape = () => title().querySelector("wt-placeholder");
  expect(titleShape()).toBeNull();
  await vi.advanceTimersByTimeAsync(300);
  vi.useRealTimers();
  await expect.poll(shape).not.toBeNull();
  await chooseOption(hoursRoot(el).querySelector('[name="hoursWindow"]')!, "month");
  await expect.poll(() => paths.some((path) => path.includes("kind=month"))).toBe(true);
  await el.updateComplete;
  expect(shape()).not.toBeNull();
  expect(titleShape()?.getBoundingClientRect().width).toBeGreaterThan(0);
  expect(titleShape()?.getBoundingClientRect().height).toBeGreaterThan(0);
  month.resolve(
    hoursView({
      selection: { kind: "month" },
      period: { start: "2026-01-01", end: "2026-02-01" },
    }),
  );
  await ready(el);
  expect(el.shadowRoot!.querySelector("workforce-hours-view")!.view?.selection.kind).toBe("month");
  expect(shape()).toBeNull();
  expect(title().textContent?.trim()).toBe("January 2026");
  expect(titleShape()).toBeNull();
});
it("uses only a current proposal for acceptance or reasoned disagreement", async () => {
  const current = inbox();
  const item = hoursWithPending().pending.items[0]!;
  item.direction = "manager_proposal";
  item.status = "waiting-worker";
  current.items = [item];
  current.prompts = [
    attendancePrompt({
      id: "current-proposal",
      personId: "p1",
      // The inbox's own shape for a proposal: no business day, no day.
      businessDay: null,
      day: null,
      kind: "proposal",
      questionId: null,
      itemId: item.id,
    }),
  ];
  const { el, paths, sent } = await mount({
    fetch: async (url, method, body) =>
      method === "POST"
        ? {
            commandId: (body as OwnAttendanceCommand).commandId,
            entryIds: ["response"],
            replayed: false,
          }
        : url.endsWith("/inbox")
          ? current
          : hoursView({ selection: { kind: "week" } }),
  });
  await ready(el);
  await answerQuestion(el, "disagree");
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.open).toBe(true),
  );
  expect(el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.reasonOnly).toBe(
    true,
  );
  await sendDisagreement(el, "Finished stock count");
  await vi.waitFor(() => expect(sent).toHaveLength(1));
  expect(sent[0]).toEqual({
    commandId: expect.any(String),
    expectedRevision: "inbox-current",
    action: "disagree",
    itemId: item.id,
    reason: "Finished stock count",
  });
  expect(paths.filter((path) => path.includes("/day?"))).toEqual([]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.open).toBe(
      false,
    ),
  );
  await answerQuestion(el, "accept");
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]).toMatchObject({
    action: "accept",
    itemId: item.id,
    expectedRevision: "inbox-current",
  });
});
function questionAndProposal() {
  const current = inbox();
  const item = hoursWithPending().pending.items[0]!;
  item.direction = "manager_proposal";
  item.status = "waiting-worker";
  current.items = [item];
  current.prompts.push(
    attendancePrompt({
      id: "current-proposal",
      personId: "p1",
      // The inbox's own shape for a proposal: no business day, no day.
      businessDay: null,
      day: null,
      kind: "proposal",
      questionId: null,
      itemId: item.id,
    }),
  );
  return current;
}
it.each(["disagree", "accept", "confirm"] as const)(
  "does not open a question whose day failed to load once a later %s is found saved",
  async (action) => {
    let dayReads = 0;
    let receiptReads = 0;
    const { el, sent } = await mount({
      fetch: async (url, method) => {
        if (method === "POST") throw { code: "connection.lost" };
        if (url.includes("/commands/")) {
          if (++receiptReads === 1) throw { code: "connection.lost" };
          return { commandId: url.split("/").at(-1), entryIds: ["saved"], replayed: true };
        }
        if (url.includes("/day?")) {
          if (++dayReads === 1) throw { status: 500 };
          return day();
        }
        return url.endsWith("/inbox")
          ? questionAndProposal()
          : hoursView({ selection: { kind: "week" } });
      },
    });
    await ready(el);
    await answerQuestion(el, "edit");
    const questions = el.shadowRoot!.querySelector("workforce-attendance-questions")!;
    const retryDay = page.elementLocator(questions).getByRole("button", { name: "Try again" });
    await expect.element(retryDay).toBeVisible();
    await answerQuestion(el, action);
    const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
    if (action === "disagree") {
      await expect.poll(() => editor.open && editor.reasonOnly).toBe(true);
      await sendDisagreement(el, "The original time is right");
    }
    await expect.poll(() => receiptReads).toBe(1);
    const checkReceipt =
      action === "disagree"
        ? page.elementLocator(editor).getByRole("button", { name: "Try again" })
        : page
            .elementLocator(questions)
            .getByRole("button", { name: hoursText("en-GB", "attendance.retry_read") });
    await checkReceipt.click();
    await expect.poll(() => receiptReads).toBe(2);
    await expect
      .poll(() => ({ open: editor.open, busy: questions.busy, dayReads }))
      .toEqual({ open: false, busy: false, dayReads: 1 });
    await expect.element(retryDay).not.toBeInTheDocument();
    expect(sent).toHaveLength(1);
  },
);
it("does not open a question whose day arrives after a disagreement was opened and cancelled", async () => {
  const held = deferred<unknown>();
  const { el, paths } = await mount({
    fetch: async (url) =>
      url.endsWith("/inbox")
        ? questionAndProposal()
        : url.includes("/day?")
          ? held.promise
          : hoursView({ selection: { kind: "week" } }),
  });
  await ready(el);
  await answerQuestion(el, "edit");
  await expect.poll(() => paths.filter((path) => path.includes("/day?")).length).toBe(1);
  await answerQuestion(el, "disagree");
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await expect.poll(() => editor.open && editor.reasonOnly).toBe(true);
  await page.elementLocator(editor).getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => editor.open).toBe(false);
  held.resolve(day());
  await new Promise((r) => requestAnimationFrame(r));
  await el.updateComplete;
  expect(editor.open).toBe(false);
});
it("owns one recovery read at a time while an unknown receipt is being checked", async () => {
  let lookups = 0;
  const held = deferred<unknown>();
  const { el } = await mount({
    fetch: async (url, method) => {
      if (method === "POST") throw { code: "connection.lost" };
      if (url.includes("/commands/")) {
        if (++lookups === 1) throw { code: "connection.lost" };
        return held.promise;
      }
      return url.endsWith("/inbox")
        ? inbox()
        : url.includes("/day?")
          ? day()
          : hoursView({ selection: { kind: "week" } });
    },
  });
  await openDay(el);
  await openCorrection(el);
  save(el);
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await vi.waitFor(() => expect(editor.recovery).toBe("uncertain"));
  await vi.waitFor(() => expect(editor.busy).toBe(false));
  await userEvent.click(editor.shadowRoot!.querySelector("[data-first-read-retry]")!);
  await vi.waitFor(() => expect(lookups).toBe(2));
  expect(editor.busy).toBe(true);
  held.resolve(null);
  await vi.waitFor(() => expect(editor.recovery).toBe("retry"));
});
it("moves by calendar weeks and months from the server's business date", async () => {
  const { el, paths } = await mount({
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      const q = new URL(url, location.origin).searchParams;
      return hoursView({
        selection: {
          kind: q.get("kind") as "week" | "month",
          ...(q.has("date") ? { date: q.get("date")! } : {}),
        },
      });
    },
  });
  await ready(el);
  await userEvent.click(hoursRoot(el).querySelector<HTMLElement>('[data-step="next"]')!);
  await vi.waitFor(() =>
    expect(paths.some((p) => p.endsWith("kind=week&date=2026-01-13"))).toBe(true),
  );
  hoursRoot(el)
    .querySelector('[name="hoursWindow"]')!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "month" }, bubbles: true, composed: true }),
    );
  await el.updateComplete;
  await ready(el);
  await userEvent.click(hoursRoot(el).querySelector<HTMLElement>('[data-step="previous"]')!);
  await vi.waitFor(() =>
    expect(paths.some((p) => p.endsWith("kind=month&date=2025-12-01"))).toBe(true),
  );
  await ready(el);
  const readsBeforeToday = paths.length;
  await userEvent.click(hoursRoot(el).querySelector<HTMLElement>('[data-step="today"]')!);
  await vi.waitFor(() =>
    expect(paths.slice(readsBeforeToday).some((p) => p.endsWith("/hours?kind=month"))).toBe(true),
  );
  await vi.waitFor(() =>
    expect(hoursRoot(el).querySelector(".fixed-title > strong")?.textContent?.trim()).toBe(
      "January 2026",
    ),
  );
});
it("opens a question's Fix my hours when a live update repeats the same inbox while its day loads", async () => {
  const held = deferred<unknown>();
  const { el, liveData, paths } = await mount({
    live: true,
    fetch: async (url) =>
      url.endsWith("/inbox")
        ? inbox()
        : url.includes("/day?")
          ? held.promise
          : hoursView({ selection: { kind: "week" } }),
  });
  await ready(el);
  await answerQuestion(el, "edit");
  const inboxReads = () => paths.filter((url) => url.endsWith("/inbox")).length;
  const before = inboxReads();
  liveData!.invalidate([{ type: "attendance_questions" }]);
  await expect.poll(inboxReads).toBe(before + 1);
  await new Promise((resolve) => requestAnimationFrame(resolve));
  held.resolve(day());
  await expect
    .poll(() => el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.open)
    .toBe(true);
});
it("does not attach a refreshed inbox revision to a prompt removed while its day was loading", async () => {
  let current = inbox();
  const held = deferred<unknown>();
  const { el, liveData } = await mount({
    live: true,
    fetch: async (url) =>
      url.endsWith("/inbox")
        ? current
        : url.includes("/day?")
          ? held.promise
          : hoursView({ selection: { kind: "week" } }),
  });
  await ready(el);
  await answerQuestion(el, "edit");
  current = { ...inbox(), revision: "new-inbox", prompts: [] };
  liveData!.invalidate([{ type: "attendance_questions" }]);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("workforce-attendance-questions")).toBeNull(),
  );
  held.resolve(day());
  await new Promise((r) => requestAnimationFrame(r));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.open).toBe(false);
});
it.each([false, true])(
  "keeps My hours open when the worker dismisses a question before its correction loads (live: %s)",
  async (live) => {
    const held = deferred<AttendanceDayView>();
    const { el, paths, liveData } = await mount({
      live,
      fetch: async (url) =>
        url.endsWith("/inbox")
          ? inbox()
          : url.includes("/day?")
            ? held.promise
            : hoursView({ selection: { kind: "week" } }),
    });
    await ready(el);
    await answerQuestion(el, "edit");
    expect(paths).toContain("/management-api/me/attendance/day?date=2026-01-05");
    await userEvent.keyboard("{Escape}");
    await expect
      .poll(() => el.shadowRoot!.querySelector("workforce-attendance-questions"))
      .toBeNull();
    held.resolve(day());
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!.open).toBe(
      false,
    );
    if (!liveData) return;
    const summaryReads = () => paths.filter((url) => url.includes("/hours?")).length;
    const readsBeforeChange = summaryReads();
    liveData.invalidate([{ type: "time_entries" }]);
    await expect.poll(summaryReads).toBe(readsBeforeChange + 1);
    expect(paths.filter((url) => url.includes("/day?"))).toEqual([
      "/management-api/me/attendance/day?date=2026-01-05",
    ]);
  },
);
it("a successful summary read does not clear an inbox read failure", async () => {
  let failInbox = false;
  const { el, liveData } = await mount({
    live: true,
    fetch: async (url) => {
      if (url.endsWith("/inbox")) {
        if (failInbox) throw { code: "connection.timed_out" };
        return inbox();
      }
      const q = new URL(url, location.origin).searchParams;
      return hoursView({
        selection: { kind: "week", ...(q.has("date") ? { date: q.get("date")! } : {}) },
      });
    },
  });
  await ready(el);
  failInbox = true;
  liveData!.invalidate([{ type: "attendance_questions" }]);
  await expect
    .poll(() =>
      el
        .shadowRoot!.querySelector("[data-read-error] [data-stage=unreachable] [role=alert]")
        ?.textContent?.trim(),
    )
    .toBe("Can't reach the box.");
  const panel = el.shadowRoot!.querySelector("[data-read-error]")!.getBoundingClientRect();
  const view = hoursRoot(el);
  expect(panel.top).toBeGreaterThanOrEqual(
    view.querySelector(".window")!.getBoundingClientRect().bottom,
  );
  expect(panel.bottom).toBeLessThanOrEqual(
    view.querySelector("wt-amount-block")!.getBoundingClientRect().top,
  );
  await userEvent.click(hoursRoot(el).querySelector<HTMLElement>('[data-step="next"]')!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("workforce-hours-view")!.view?.selection.date).toBe(
      "2026-01-13",
    ),
  );
  expect(el.shadowRoot!.querySelector("[data-read-error]")).not.toBeNull();
});

it("retries the open day and failed inbox together without rereading the week", async () => {
  let offline = false;
  const { el, paths, liveData } = await mount({
    live: true,
    fetch: async (url) => {
      if (url.endsWith("/inbox")) {
        if (offline) throw { code: "connection.timed_out" };
        return inbox();
      }
      if (url.includes("/day?")) {
        if (offline) throw { status: 500 };
        return day();
      }
      return hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  offline = true;
  await userEvent.click(hoursRoot(el).querySelector<HTMLElement>('[data-day="2026-01-05"]')!);
  const root = el.shadowRoot!;
  const detail = root.querySelector("workforce-hours-day-dialog")!.shadowRoot!;
  await expect.poll(() => detail.querySelector("[role=alert]")?.textContent).toContain("day");
  liveData!.invalidate([{ type: "attendance_questions" }]);
  await expect
    .poll(() => detail.querySelector("[role=alert]")?.textContent)
    .toContain("Can't reach");
  expect(root.querySelector("[data-read-error]")).toBeNull();
  offline = false;
  paths.length = 0;
  detail.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(() => detail.querySelector("wt-dialog")!.shadowRoot!.activeElement?.localName)
    .toBe("h2");
  await expect.poll(() => detail.querySelector("[data-effective]")).toBeTruthy();
  expect(paths.sort()).toEqual([
    "/management-api/me/attendance/day?date=2026-01-05",
    "/management-api/me/attendance/inbox",
  ]);
});

it("keeps questions in their window and retries only their failed read", async () => {
  let offline = false;
  const { el, paths, liveData } = await mount({
    live: true,
    fetch: async (url) => {
      if (!url.endsWith("/inbox")) return hoursView({ selection: { kind: "week" } });
      if (offline) throw { code: "connection.timed_out" };
      return inbox();
    },
  });
  await ready(el);
  await openQuestions(el);
  const root = el.shadowRoot!;
  const questions = root.querySelector("workforce-attendance-questions")!.shadowRoot!;
  offline = true;
  liveData!.invalidate([{ type: "attendance_questions" }]);
  await expect.poll(() => questions.querySelector("[data-first-read-retry]")).toBeTruthy();
  expect(root.querySelector("[data-read-error]")).toBeNull();
  expect(questions.querySelector("article")).not.toBeNull();
  paths.length = 0;
  offline = false;
  questions.querySelector<HTMLElement>("[data-first-read-retry]")!.focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .poll(
      () =>
        root.querySelector("wt-dialog[data-questions-dialog]")!.shadowRoot!.activeElement
          ?.localName,
    )
    .toBe("h2");
  await expect.poll(() => questions.querySelector("[role=alert]")).toBeNull();
  expect(paths).toEqual(["/management-api/me/attendance/inbox"]);
});

it("a keyboard Retry read in the questions window hands focus to the window's heading once the answer is found", async () => {
  let receiptReads = 0;
  const { el, sent } = await mount({
    fetch: async (url, method) => {
      if (method === "POST") throw { code: "connection.lost" };
      if (url.includes("/commands/")) {
        if (++receiptReads === 1) throw { code: "connection.lost" };
        return { commandId: url.split("/").at(-1), entryIds: ["saved"], replayed: true };
      }
      return url.endsWith("/inbox") ? inbox() : hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "confirm");
  const questions = el.shadowRoot!.querySelector("workforce-attendance-questions")!.shadowRoot!;
  const retry = await vi.waitFor(
    () => {
      const button = questions.querySelector<HTMLElement>("[data-retry]");
      expect(button?.hasAttribute("disabled")).toBe(false);
      return button!;
    },
    { timeout: 2000 },
  );
  retry.focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => questions.querySelector("[data-retry]")).toBeNull();
  await expect
    .poll(
      () =>
        el.shadowRoot!.querySelector("wt-dialog[data-questions-dialog]")!.shadowRoot!.activeElement
          ?.localName,
    )
    .toBe("h2");
  expect(sent).toHaveLength(1);
  expect(receiptReads).toBe(2);
});

it("retries the day needed for a question without sending an answer", async () => {
  let failed = true;
  const reply = deferred<AttendanceDayView>();
  const { el, paths, sent, liveData } = await mount({
    live: true,
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      if (url.includes("/day?")) {
        if (failed) throw { status: 500 };
        return reply.promise;
      }
      return hoursView({ selection: { kind: "week" } });
    },
  });
  await ready(el);
  await answerQuestion(el, "edit");
  const questions = el.shadowRoot!.querySelector("workforce-attendance-questions")!;
  const retry = page.elementLocator(questions).getByRole("button", { name: "Try again" });
  await expect.element(retry).toBeVisible();
  paths.length = 0;
  failed = false;
  await retry.click();
  await expect.poll(() => paths).toEqual(["/management-api/me/attendance/day?date=2026-01-05"]);
  await questions.updateComplete;
  await expect.element(retry).toBeDisabled();
  reply.resolve(day());
  await expect
    .poll(() => el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")?.open)
    .toBe(true);
  expect(paths).toEqual(["/management-api/me/attendance/day?date=2026-01-05"]);
  const editor = el.shadowRoot!.querySelector("workforce-attendance-correction-dialog")!;
  await page.elementLocator(editor).getByRole("button", { name: "Cancel" }).click();
  await expect.poll(() => editor.open).toBe(false);
  failed = true;
  liveData!.invalidate([{ type: "time_entries" }]);
  await expect.element(retry).toBeVisible();
  paths.length = 0;
  await retry.click();
  await expect.poll(() => paths.filter((p) => p.includes("/day?")).length).toBe(1);
  failed = false;
  await retry.click();
  await expect.element(retry).not.toBeInTheDocument();
  expect(editor.open).toBe(false);
  expect(sent).toEqual([]);
});

it("opens only my own totals and tips for the selected month and returns to it on Back", async () => {
  const previous = location.href;
  history.replaceState(null, "", "/my-hours");
  try {
    let offline = false;
    const held = deferred<void>();
    const { el, paths, liveData } = await mount({
      handlesTotals: true,
      live: true,
      fetch: async (url) => {
        if (url.endsWith("/inbox")) return inbox();
        if (url.endsWith("&tips=1")) await held.promise;
        if (offline && url.includes("/totals?")) throw new Error("offline");
        if (url.includes("/totals?"))
          return {
            personId: "p1",
            month: {
              month: "2026-01",
              workedMinutes: 480,
              withoutHoursMinutes: 480,
              rotaMinutes: 360,
              withoutHoursRotaMinutes: 360,
              rotaUntil: "2026-01-31",
              publicHolidays: { days: 0, minutes: 0 },
              leave: [],
              differenceMinutes: null,
            },
            yearWorkedMinutes: 480,
            runs: [],
            ...(url.endsWith("&tips=1") ? { tips: 10120 } : {}),
          };
        if (url.includes("kind=month"))
          return hoursView({
            selection: { kind: "month" },
            period: { start: "2026-01-01", end: "2026-02-01" },
          });
        if (url.includes("/hours?")) return hoursView({ selection: { kind: "week" } });
        return [];
      },
    });
    await ready(el);
    await expect
      .poll(() => paths.filter((url) => url.includes("/totals")))
      .toEqual(["/management-api/me/attendance/totals?month=2026-01"]);
    const view = el.shadowRoot!.querySelector("workforce-hours-view")!;
    view.dispatchEvent(
      new CustomEvent("hours-select", { detail: { selection: { kind: "month" } } }),
    );
    const panel = page.elementLocator(el);
    const open = panel.getByRole("link", { name: "Open totals" });
    await expect.element(open).toBeVisible();
    await expect.element(open).toHaveAttribute("href", "/my-hours/totals/2026-01");
    expect(view.querySelector("dashboard-hours-balance")!.shadowRoot!.textContent).toContain(
      "No contract",
    );
    const totals = () => paths.filter((url) => url.includes("/totals"));
    const route = "/management-api/me/attendance/totals?month=2026-01";
    for (let i = 0; i < 5; i++) {
      liveData!.invalidate([{ type: "working_order_lines" }]);
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
    expect(totals()).toEqual([route, route]);
    liveData!.invalidate([{ type: "time_off_choices" }]);
    await expect.poll(totals).toHaveLength(3);
    await open.click();
    const dialog = panel.getByRole("dialog", { name: "My totals" });
    await expect.element(dialog).toBeVisible();
    const modal = view
      .querySelector("dashboard-hours-balance")!
      .shadowRoot!.querySelector("wt-modal")!;
    await expect.poll(() => modal.querySelector("wt-placeholder")).toBeTruthy();
    expect(modal.querySelector("wt-card")).toBeNull();
    held.resolve();
    await expect.element(panel.getByText("€101.20")).toBeVisible();
    expect(modal.querySelector("wt-card")!.querySelector("wt-sum-lines")).toBeNull();
    const card = modal.querySelector("wt-card")!.textContent;
    expect(card).toContain("8 h");
    expect(card).toMatch(/On the rota until 31\sJan\s*6 h/);
    expect(card).not.toContain(hoursText("en-GB", "hours.excluded_shifts"));
    expect(card).not.toContain(hoursText("en-GB", "hours.without_hours"));
    expect(modal.querySelector("wt-card [slot=header]")?.textContent).toBe("January 2026");
    await expect.poll(totals).toEqual([route, route, route, route + "&tips=1"]);
    offline = true;
    liveData!.invalidate([{ type: "working_order_lines" }]);
    await expect.poll(totals).toHaveLength(5);
    const retry = panel.getByRole("button", { name: "Try again" });
    await expect.element(retry).toBeVisible();
    expect(modal.open && modal.isConnected).toBe(true);
    await expect.element(panel.getByText("€101.20")).toBeVisible();
    offline = false;
    await retry.click();
    await expect.element(retry).not.toBeInTheDocument();
    await expect.poll(() => totals().slice(3)).toEqual(Array(3).fill(route + "&tips=1"));
    expect(location.pathname).toBe("/my-hours/totals/2026-01");
    history.back();
    await expect.poll(() => location.pathname).toBe("/my-hours");
    await expect.poll(() => modal.open).toBe(false);
    await expect.element(open).toBeVisible();
    history.forward();
    await expect.element(dialog).toBeVisible();
    expect(location.pathname).toBe("/my-hours/totals/2026-01");
    await expect.element(panel.getByText("€101.20")).toBeVisible();
  } finally {
    history.replaceState(null, "", previous);
  }
});

it("offers only one retry at a time for my monthly balance", async () => {
  const reply = deferred<{ runs: [] }>();
  let failed = true;
  const { el, paths } = await mount({
    handlesTotals: true,
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      if (url.includes("/totals?")) {
        if (failed) throw new Error("offline");
        return reply.promise;
      }
      if (url.includes("kind=week")) return hoursView({ selection: { kind: "week" } });
      if (!url.includes("kind=month")) return [];
      return hoursView({
        selection: { kind: "month" },
        period: { start: "2026-01-01", end: "2026-02-01" },
      });
    },
  });
  await ready(el);
  el.shadowRoot!.querySelector("workforce-hours-view")!.dispatchEvent(
    new CustomEvent("hours-select", { detail: { selection: { kind: "month" } } }),
  );
  const panel = page.elementLocator(el);
  const retry = panel.getByRole("button", { name: "Try again" });
  await expect.element(retry).toBeVisible();
  failed = false;
  await retry.click();
  await expect.poll(() => paths.filter((url) => url.includes("/totals?"))).toHaveLength(3);
  await expect.element(retry, { timeout: 1500 }).toBeDisabled();
  reply.resolve({ runs: [] });
  await expect.element(panel.getByRole("link", { name: "Open totals" })).toBeVisible();
});

it.each([
  ["2026-01-01", "2026-01"],
  ["2026-01-05", "2025-12"],
])(
  "shows the balance for a week crossing New Year when today is %s",
  async (businessDay, month) => {
    const { el, paths } = await mount({
      fetch: async (url) => {
        if (url.endsWith("/inbox")) return inbox();
        if (businessDay === "2026-01-05" && url.endsWith("kind=week"))
          return hoursView({ selection: { kind: "week" }, businessDay });
        if (url.includes("/hours?"))
          return hoursView({
            selection: url.includes("date=")
              ? { kind: "week", date: "2025-12-29" }
              : { kind: "week" },
            period: { start: "2025-12-29", end: "2026-01-05" },
            businessDay,
            days: [],
          });
        return [];
      },
    });
    await ready(el);
    if (businessDay === "2026-01-05") {
      el.shadowRoot!.querySelector("workforce-hours-view")!.dispatchEvent(
        new CustomEvent("hours-select", {
          detail: { selection: { kind: "week", date: "2025-12-29" } },
        }),
      );
    }
    await expect
      .poll(() => paths.filter((url) => url.includes("/totals")).slice(-1))
      .toEqual(["/management-api/me/attendance/totals?month=" + month]);
    await expect.element(page.elementLocator(el).getByText("Open totals")).toBeVisible();
  },
);

it("keeps a saved My totals window open through the first wait and failure", async ({
  onTestFinished,
}) => {
  const prior = location.href;
  history.replaceState(null, "", "/my-hours/totals/2026-01");
  onTestFinished(() => history.replaceState(null, "", prior));
  const held = deferred<void>();
  const { el } = await mount({
    handlesTotals: true,
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      if (url.includes("/totals?")) {
        await held.promise;
        throw new Error("offline");
      }
      if (url.includes("/hours?"))
        return hoursView({
          selection: { kind: "month", date: "2026-01-01" },
          period: { start: "2026-01-01", end: "2026-02-01" },
        });
      return [];
    },
  });
  await ready(el);
  const balance = el.shadowRoot!.querySelector("dashboard-hours-balance")!.shadowRoot!;
  const modal = () => balance.querySelector("wt-modal");
  await expect.poll(() => modal()?.querySelector("wt-placeholder")).toBeTruthy();
  await expect
    .poll(() => modal()?.textContent, { timeout: 6500 })
    .toContain("Still waiting for the box");
  held.resolve();
  await expect.poll(() => modal()?.querySelector("[data-first-read-retry]")).toBeTruthy();
  expect(modal()?.open).toBe(true);
  expect(balance.querySelectorAll("[data-first-read-retry]")).toHaveLength(1);
}, 10000);

it("uses the page retry when both my week and its balance fail", async () => {
  let offline = false;
  const { el, liveData } = await mount({
    live: true,
    handlesTotals: true,
    fetch: async (url) => {
      if (url.endsWith("/inbox")) return inbox();
      if (offline) throw new Error("offline");
      if (url.includes("/totals?")) return { runs: [] };
      if (url.includes("/hours?")) return hoursView({ selection: { kind: "week" } });
      return [];
    },
  });
  await ready(el);
  const panel = page.elementLocator(el);
  const link = panel.getByRole("link", { name: "Open totals" });
  await expect.element(link).toBeVisible();
  offline = true;
  liveData!.invalidate([{ type: "time_entries" }]);
  const root = el.shadowRoot!;
  await expect.poll(() => root.querySelector("[data-first-read-retry]")).toBeTruthy();
  await expect.element(link).not.toBeInTheDocument();
  expect(
    root
      .querySelector("dashboard-hours-balance")!
      .shadowRoot!.querySelector("[data-first-read-retry]"),
  ).toBeNull();
  offline = false;
  await panel.getByRole("button", { name: "Try again" }).click();
  await expect.element(link).toBeVisible();
});
