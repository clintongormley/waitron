import { EMPTY_REQUIRED } from "@waitron/ui";
import { pageEntry, settledAt, pressBack, openDialogs } from "../test/window-back.js";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import type {
  AttendanceCommand,
  AttendanceDayApprovalTarget,
  AttendanceDayView,
  AttendanceManagerQueue,
} from "@waitron/workforce/attendance-contract";
import { attendanceEntry, attendanceItem } from "../test/attendance-fixtures.js";
import { asPage, expectAtEdges } from "../test/page-layout.js";
import { clockApp, clockState, deferred, shellAction, signIn, working } from "../test/clock-app.js";
import { TillApi } from "./api/client.js";
import { en, es } from "./i18n/strings.js";
import type { TillApp } from "./till-app.js";
import { currentLocale, setLocale } from "./i18n/t.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  openTillMore,
  pageAt,
  resetPage,
} from "./widgets/test-helpers.js";

const locale = currentLocale();
afterEach(() => {
  cleanupWidgets();
  localStorage.clear();
  setLocale(locale);
});

const other = { personId: "worker", date: "2026-10-13", digest: "A".repeat(64) };
const own = { personId: "p1", date: "2026-10-12", digest: "B".repeat(64) };
const requested = attendanceItem({
  id: "request",
  date: other.date,
  direction: "worker_request",
  status: "waiting-manager",
  changes: [
    { target: { entryId: "original-out" }, at: "2026-10-13T23:15:00.000Z", offsetMinutes: 120 },
  ],
});
const times = [
  { kind: "in", at: "2026-10-13T08:00:00.000Z", offsetMinutes: 120, automatic: false },
  { kind: "out", at: "2026-10-13T15:00:00.000Z", offsetMinutes: 120, automatic: true },
] as const;
const disputed = attendanceItem({
  id: "disputed",
  comparison: {
    clocked: { times: [...times], minutes: [420] },
    requested: {
      times: [times[0], { ...times[1], automatic: false, at: "2026-10-13T16:00:00Z" }],
      minutes: [480],
    },
    worker: {
      times: [times[0], { ...times[1], automatic: false, at: requested.changes[0]!.at }],
      minutes: [915],
    },
    rota: [],
  },
  date: other.date,
  status: "disputed",
  workerVersion: { changes: requested.changes },
  responseEntryIds: ["disagreed"],
  history: [
    requested.history[0]!,
    attendanceEntry({
      entryId: "disagreed",
      entryKind: "correction",
      correctionStatus: "disputed",
      correctionReason: "I closed the bar.",
    }),
  ],
});
const clockEntries = times.map((time, index) => {
  const entry = attendanceEntry({
    entryId: index === 0 ? "original-in" : "original-out",
    entryKind: time.kind,
    eventAt: time.at,
    offsetMinutes: time.offsetMinutes,
    sequenceNo: index + 1,
    extension: index === 0 ? null : attendanceEntry().extension,
  });
  return {
    entry,
    author: { kind: "worker" as const, personId: other.personId },
    effective: true,
    confirmed: false,
    confirmedByWorker: false,
    selfApproved: false,
    corrected: false,
    disputed: false,
    closedPeriodIds: [],
  };
});
const view: AttendanceDayView = {
  personId: other.personId,
  date: other.date,
  revision: "day-revision",
  timeZone: "Europe/Madrid",
  items: [requested],
  record: {
    sessions: [
      {
        personId: other.personId,
        workDate: other.date,
        startedAt: times[0].at,
        startOffsetMinutes: 120,
        endedAt: times[1].at,
        endOffsetMinutes: 120,
        breakMinutes: 0,
        workedMinutes: 420,
      },
    ],
    entries: clockEntries,
    closures: [],
    closedPeriodImpacts: [],
  },
};

async function manager(
  queue: AttendanceManagerQueue,
  options: { permitted?: boolean; action?: boolean; canSelfApprove?: boolean } = {},
) {
  const getAttendanceManagerQueue = vi.fn().mockResolvedValue(queue);
  const getAttendanceManagerLookups = vi.fn().mockResolvedValue({
    viewer: { personId: "p1", canSelfApprove: options.canSelfApprove ?? false },
    people: [
      { personId: "worker", displayName: "Javier Torres" },
      { personId: "p1", displayName: "Marta Ruiz" },
      { personId: "colleague", displayName: "Ana Rivero" },
    ],
  });
  const getAttendanceManagerDay = vi.fn().mockResolvedValue({ ...view, items: queue.items });
  const approveAttendanceDays = vi
    .fn<
      (days: AttendanceDayApprovalTarget[], options?: { signal?: AbortSignal }) => Promise<void>
    >()
    .mockResolvedValue(undefined);
  const sendAttendanceManagerCommand = vi.fn(async (command: AttendanceCommand) => ({
    commandId: command.commandId,
    entryIds: ["answer"],
    replayed: false,
  }));
  const f = await clockApp({
    action: options.action,
    state: clockState("working", "in"),
    api: {
      login: async (personId) => ({
        personId,
        permissions: options.permitted === false ? [] : ["workforce.correct"],
        locale: null,
      }),
      getAttendanceManagerQueue,
      getAttendanceManagerLookups,
      getAttendanceManagerDay,
      approveAttendanceDays,
      sendAttendanceManagerCommand,
    },
  });
  await signIn(f.el);
  await working(f.el);
  return {
    ...f,
    getAttendanceManagerQueue,
    getAttendanceManagerLookups,
    getAttendanceManagerDay,
    approveAttendanceDays,
    sendAttendanceManagerCommand,
  };
}

const shell = (el: TillApp) => el.shadowRoot!.querySelector("till-shell")!;
const menuEntry = (el: TillApp) =>
  shell(el).shadowRoot!.querySelector<HTMLElement>("[data-floor-approval], .hours-approval");
const screen = (el: TillApp) => el.shadowRoot!.querySelector("till-hours-approval-screen");
const openMore = (el: TillApp) => openTillMore(shell(el));
const approvalName = (el: TillApp) => menuEntry(el)?.getAttribute("aria-label");

async function enterApproval(el: TillApp, count?: number) {
  await openMore(el);
  await vi.waitFor(() => {
    expect(menuEntry(el)).not.toBeNull();
    if (count !== undefined) expect(approvalName(el)).toBe(`Hours to approve ${count}`);
  });
  await userEvent.click(menuEntry(el)!);
}

async function open(el: TillApp, count?: number) {
  await enterApproval(el, count);
  await vi.waitFor(() =>
    expect(screen(el)?.shadowRoot?.querySelector("[data-finished-days]")).not.toBeNull(),
  );
}

it.each([{ permitted: false }, { action: false }])(
  "keeps the approval queue out of More when access is missing (%j)",
  async (options) => {
    const f = await manager({ items: [], finishedDays: [] }, options);
    expect(menuEntry(f.el)).toBeNull();
    f.el
      .shadowRoot!.querySelector("till-shell")!
      .dispatchEvent(new CustomEvent("hours-approval", { bubbles: true, composed: true }));
    await f.el.updateComplete;
    expect(screen(f.el)).toBeNull();
    expect(f.getAttendanceManagerQueue).not.toHaveBeenCalled();
  },
);

it("counts actionable days and approves only the displayed eligible day", async () => {
  const f = await manager({
    items: [],
    finishedDays: [
      { ...other, times: [...times], workedMinutes: 420, breakMinutes: 15 },
      { ...own, times: [...times] },
    ],
  });
  await open(f.el, 1);
  const root = screen(f.el)!.shadowRoot!;
  expect(root.textContent).toContain("Javier Torres");

  f.getAttendanceManagerQueue.mockResolvedValue({
    items: [],
    finishedDays: [{ ...own, times: [...times] }],
  });
  await userEvent.click(root.querySelector<HTMLElement>("[data-approve-all]")!);
  await vi.waitFor(() =>
    expect(f.approveAttendanceDays).toHaveBeenCalledExactlyOnceWith([other], expect.anything()),
  );
  await vi.waitFor(() => expect(root.textContent).not.toContain("Javier Torres"));
  expect(root.querySelector("[data-approve-all]")).toBeNull();
});

it.each([
  { item: requested, label: "Approve", action: "approve" },
  { item: requested, label: "Decline", action: "decline" },
  { item: disputed, label: "Keep as clocked, 10:00–17:00", action: "approve", keep: true },
  { item: disputed, label: "Take Javier’s hours, 10:00–01:15 (+1)", action: "approve" },
])("uses the work date and latest revision for $label", async ({ item, label, action, keep }) => {
  const f = await manager({ items: [item], finishedDays: [] });
  await open(f.el, 1);
  const root = screen(f.el)!.shadowRoot!;
  if (item.status === "disputed") expect(root.textContent).toContain("I closed the bar.");
  await userEvent.click(
    [...root.querySelectorAll("wt-button")].find((button) => button.textContent?.trim() === label)!,
  );
  await vi.waitFor(() =>
    expect(f.sendAttendanceManagerCommand).toHaveBeenCalledWith(
      {
        action,
        ...(keep && { keepAsClocked: true }),
        itemId: item.id,
        expectedRevision: "day-revision",
        commandId: expect.any(String),
      },
      expect.anything(),
    ),
  );
  expect(f.getAttendanceManagerDay).toHaveBeenCalledWith(
    other.personId,
    other.date,
    expect.anything(),
  );
});

it.each([
  { label: "worker request", item: requested },
  { label: "disputed change", item: disputed },
  { label: "finished day", item: undefined },
])("sends a whole-day edit for a $label from the manager’s till", async ({ item }) => {
  const f = await manager({
    items: item ? [item] : [],
    finishedDays: item ? [] : [{ ...other, times: [...times], workedMinutes: 420 }],
  });
  await open(f.el);
  const edit = page.getByRole("button", {
    name:
      item?.status === "disputed"
        ? "Propose other hours to Javier…"
        : item
          ? "Edit"
          : /Edit.*Javier/,
    exact: !!item,
  });
  await expect.element(edit).toBeVisible();
  await edit.click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const form = screen(f.el)!.shadowRoot!.querySelector("till-attendance-correction-dialog")!;
  const root = form.shadowRoot!;
  const announcedTotal = root.querySelector("[aria-live=polite]");
  const fields = [
    ...root.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]'),
  ];
  expect(fields.map((field) => field.value)).toEqual(["10:00", item ? "01:15" : "17:00"]);
  if (item === requested) {
    await expectNoA11yViolations(form);
    expect(fields[1]!.label).toBe("Clocked out (+1)");
  }
  if (item) {
    expect(root.querySelector(".time-note")?.textContent).toContain("Waitron: 17:00");
    expect(root.querySelector(".time-note")?.textContent?.replaceAll("\u00a0", " ")).toContain(
      item === requested
        ? "Javier asked for 01:15 (+1)"
        : "You proposed 18:00 · Javier says 01:15 (+1)",
    );
  }
  const send = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  expect(send.textContent?.trim()).toBe("Save and send to Javier");
  expect(send.disabled).toBe(true);
  const reason = root.querySelector("wt-textarea")!;
  expect(reason.hasAttribute("required")).toBe(true);
  const date = root.querySelectorAll('wt-input[type="date"]')[1]!;
  for (const [field, value] of [
    [date, other.date],
    [fields[1]!, item === requested ? "17:00" : "18:00"],
  ] as const) {
    field.dispatchEvent(new CustomEvent("wt-change", { detail: { value }, bubbles: true }));
  }
  await vi.waitFor(() => expect(send.disabled).toBe(false));
  await userEvent.click(send);
  await vi.waitFor(() => expect(reason.error).toBe(EMPTY_REQUIRED));
  expect(send.disabled).toBe(true);
  reason.dispatchEvent(
    new CustomEvent("wt-change", {
      detail: { value: "  Closing took longer  " },
      bubbles: true,
    }),
  );
  await vi.waitFor(() => {
    expect(send.disabled).toBe(false);
    expect(announcedTotal?.textContent).toContain(
      `Worked would be ${item === requested ? "7" : "8"} hours`,
    );
    expect(root.querySelector("[aria-live=polite]")).toBe(announcedTotal);
  });
  f.getAttendanceManagerQueue.mockResolvedValue({ items: [], finishedDays: [] });
  await userEvent.click(send);
  await vi.waitFor(() =>
    expect(f.sendAttendanceManagerCommand).toHaveBeenCalledExactlyOnceWith(
      {
        action: "propose",
        personId: other.personId,
        date: other.date,
        ...(item ? { replaces: item.id } : {}),
        expectedRevision: "day-revision",
        commandId: expect.any(String),
        reason: "Closing took longer",
        changes: [
          {
            target: { entryId: "original-out" },
            at: item === requested ? "2026-10-13T15:00:00.000Z" : "2026-10-13T16:00:00.000Z",
            offsetMinutes: 120,
          },
        ],
      },
      expect.anything(),
    ),
  );
  await expect
    .element(page.getByText("No hours are waiting for your approval.", { exact: true }))
    .toBeVisible();
});

it("shows the queue in the till's language", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  await open(f.el);
  const root = screen(f.el)!.shadowRoot!;
  expect(root.querySelector("#asked")?.textContent).toBe("Asked to change · 1");
  setLocale("es-ES");
  await vi.waitFor(() =>
    expect(root.querySelector("#asked")?.textContent).toBe(`${es["hours.asked"]} · 1`),
  );
  expect(root.querySelector("#finished")?.textContent).toBe(`${es["hours.finished"]} · 0`);
  expect(es["hours.asked"]).not.toBe(en["hours.asked"]);
});

it("refreshes a finished day when a worker’s request arrived while the list was open", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  await open(f.el);
  f.getAttendanceManagerDay.mockResolvedValue({ ...view, items: [requested] });
  f.getAttendanceManagerQueue.mockResolvedValue({ items: [requested], finishedDays: [] });
  await page.getByRole("button", { name: /Edit.*Javier/ }).click();
  const root = screen(f.el)!.shadowRoot!;
  await vi.waitFor(() =>
    expect(root.querySelector("[role=alert]")?.textContent).toContain("These hours changed"),
  );
  expect(root.querySelector("till-attendance-correction-dialog")).toBeNull();
  await expect.element(page.getByRole("button", { name: "Edit", exact: true })).toBeVisible();
});

it.each([false, true])(
  "keeps the prior overnight shift out of the selected day (request: %s)",
  async (fromRequest) => {
    const f = await manager({
      items: fromRequest ? [requested] : [],
      finishedDays: fromRequest ? [] : [{ ...other, times: [...times] }],
    });
    const priorProposal = attendanceItem({ date: "2026-10-12", status: "waiting-worker" });
    const priorOut = {
      ...clockEntries[1]!,
      entry: {
        ...clockEntries[1]!.entry,
        entryId: "prior-out",
        eventAt: "2026-10-13T02:00:00.000Z",
      },
    };
    f.getAttendanceManagerDay.mockResolvedValue({
      ...view,
      items: fromRequest ? [priorProposal, requested] : [priorProposal],
      record: { ...view.record, entries: [priorOut, ...clockEntries] },
    });
    await open(f.el);
    await page
      .getByRole("button", { name: fromRequest ? "Edit" : /Edit.*Javier/, exact: fromRequest })
      .click();
    const root = screen(f.el)!.shadowRoot!;
    await vi.waitFor(() =>
      expect(root.querySelector("till-attendance-correction-dialog")).not.toBeNull(),
    );
    const form = root.querySelector("till-attendance-correction-dialog")!;
    expect(
      [
        ...form.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>(
          'wt-input[type="time"]',
        ),
      ].map((field) => field.value),
    ).toEqual(["10:00", fromRequest ? "01:15" : "17:00"]);
    if (fromRequest) {
      const date = form.shadowRoot!.querySelector('wt-input[type="date"]')!;
      date.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: "2026-10-14" }, bubbles: true }),
      );
      await vi.waitFor(() =>
        expect(form.shadowRoot!.querySelector(".time-note")?.textContent?.trim()).toBe(
          "Waitron: 10:00",
        ),
      );
    }
  },
);

it("keeps an unfinished clock-in with the requested clock-out and reports a refused change", async () => {
  const item = {
    ...requested,
    changes: [
      {
        target: { missingKind: "out" as const },
        at: "2026-10-13T16:00:00.000Z",
        offsetMinutes: 120,
      },
    ],
  };
  const f = await manager({ items: [item], finishedDays: [] });
  f.getAttendanceManagerDay.mockResolvedValue({
    ...view,
    items: [item],
    record: { ...view.record, sessions: [], entries: [clockEntries[0]!] },
  });
  f.sendAttendanceManagerCommand.mockRejectedValueOnce({
    code: "correction.invalid",
    reason: "target_scope",
  });
  await open(f.el);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const root = screen(f.el)!.shadowRoot!.querySelector(
    "till-attendance-correction-dialog",
  )!.shadowRoot!;
  const fields = [
    ...root.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]'),
  ];
  expect(fields.map(({ value }) => value)).toEqual(["10:00", "18:00"]);
  const reason = root.querySelector("wt-textarea")!;
  await userEvent.fill(
    page.elementLocator(reason.shadowRoot!.querySelector("textarea")!),
    "Manual clock-out",
  );
  const send = page.getByRole("button", { name: "Save and send to Javier" });
  await send.click();
  await vi.waitFor(() =>
    expect(root.textContent).toContain("The box refused this change to the hours."),
  );
  expect(alertText(f.el)).toBeUndefined();
  expect(reason.value).toBe("Manual clock-out");
  await expect.element(send).toBeEnabled();
});

it("spins Save alone while a manager's change is sent, and offers Try again only once no answer came", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  let fail!: (error: Error) => void;
  f.sendAttendanceManagerCommand.mockImplementation(
    () => new Promise((_, reject) => (fail = reject)),
  );
  await open(f.el);
  await page.getByRole("button", { name: /Edit.*Javier/ }).click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const root = screen(f.el)!.shadowRoot!.querySelector(
    "till-attendance-correction-dialog",
  )!.shadowRoot!;
  for (const [control, value] of [
    [root.querySelectorAll('wt-input[type="time"]')[1]!, "18:00"],
    [root.querySelector("wt-textarea")!, "Manual clock-out"],
  ] as const) {
    control.dispatchEvent(new CustomEvent("wt-change", { detail: { value }, bubbles: true }));
  }
  const save = root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
  const retry = () => root.querySelector<HTMLElement>("[data-retry-command]");
  const state = () => [save.loading, save.disabled, retry() !== null];
  await page.getByRole("button", { name: "Save and send to Javier" }).click();
  await expect.poll(state).toEqual([true, false, false]);
  fail(new TypeError("Failed to fetch"));
  await expect.poll(state).toEqual([false, true, true]);
  expect(root.querySelector("[data-retry-read]")).toBeNull();
  await userEvent.click(retry()!);
  await expect.poll(state).toEqual([true, false, false]);
  expect(f.sendAttendanceManagerCommand).toHaveBeenCalledTimes(2);
});

it("marks the reason when the real client relays the server's refusal of it", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  const api = new TillApi("", async () =>
    Response.json(
      { error: { code: "management.request_invalid", params: { field: "reason" } } },
      { status: 400 },
    ),
  );
  f.sendAttendanceManagerCommand.mockImplementationOnce((command) =>
    api.sendAttendanceManagerCommand(command),
  );
  await open(f.el);
  await page.getByRole("button", { name: /Edit.*Javier/ }).click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const root = screen(f.el)!.shadowRoot!.querySelector(
    "till-attendance-correction-dialog",
  )!.shadowRoot!;
  const out = root.querySelectorAll('wt-input[type="time"]')[1]!;
  const reason = root.querySelector("wt-textarea")!;
  for (const [control, value] of [
    [out, "18:00"],
    [reason, "Manual clock-out"],
  ] as const) {
    control.dispatchEvent(new CustomEvent("wt-change", { detail: { value }, bubbles: true }));
  }
  await page.getByRole("button", { name: "Save and send to Javier" }).click();
  await expect.poll(() => reason.error).toBe(en["attendance.check_reason"]);
  expect(f.sendAttendanceManagerCommand).toHaveBeenCalledOnce();
});

it("explains a refused shift grouping the real client relays as a shift refusal", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  const api = new TillApi("", async () =>
    Response.json(
      { error: { code: "correction.invalid", params: { reason: "invalid_group" } } },
      { status: 400 },
    ),
  );
  f.sendAttendanceManagerCommand.mockImplementationOnce((command) =>
    api.sendAttendanceManagerCommand(command),
  );
  await open(f.el);
  await page.getByRole("button", { name: /Edit.*Javier/ }).click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const root = screen(f.el)!.shadowRoot!.querySelector(
    "till-attendance-correction-dialog",
  )!.shadowRoot!;
  for (const [control, value] of [
    [root.querySelectorAll('wt-input[type="time"]')[1]!, "18:00"],
    [root.querySelector("wt-textarea")!, "Manual clock-out"],
  ] as const) {
    control.dispatchEvent(new CustomEvent("wt-change", { detail: { value }, bubbles: true }));
  }
  await page.getByRole("button", { name: "Save and send to Javier" }).click();
  await expect.poll(() => root.textContent).toContain(en["hours.shift_refused"]);
  expect(root.textContent).not.toContain(en["hours.shift_reopen"]);
});

it("marks a blank date in the manager’s time row", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  await open(f.el);
  await page.getByRole("button", { name: /Edit.*Javier/ }).click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const form = screen(f.el)!.shadowRoot!.querySelector("till-attendance-correction-dialog")!;
  const root = form.shadowRoot!;
  const field =
    root.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="date"]')[1]!;
  for (const [control, input] of [
    [field, ""],
    [root.querySelector("wt-textarea")!, "Checking hours"],
  ] as const) {
    control.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: input }, bubbles: true }),
    );
  }
  await page.getByRole("button", { name: "Save and send to Javier" }).click();
  await vi.waitFor(() => expect(field.error).toBe(EMPTY_REQUIRED));
  expect(field.label).toBe("Date · Clocked out");
  expect(field.getBoundingClientRect().width).toBeGreaterThan(0);
  await expect.poll(() => root.activeElement).toBe(field);
  expect(f.sendAttendanceManagerCommand).not.toHaveBeenCalled();
});

it("groups a day into shifts and sends two breaks with an added overnight shift", async () => {
  const firstOut = { ...times[1], at: "2026-10-13T11:00:00.000Z", automatic: false };
  const secondIn = { ...times[0], at: "2026-10-13T12:00:00.000Z" };
  const f = await manager({
    items: [],
    finishedDays: [{ ...other, times: [times[0], firstOut, secondIn, times[1]] }],
  });
  f.getAttendanceManagerDay.mockResolvedValue({
    ...view,
    items: [],
    record: {
      ...view.record,
      entries: [times[0], firstOut, secondIn, times[1]].map((time, i) => ({
        ...clockEntries[0]!,
        entry: {
          ...clockEntries[0]!.entry,
          entryId: `shift-time-${i}`,
          entryKind: time.kind,
          eventAt: time.at,
          sequenceNo: i + 1,
        },
      })),
      sessions: [
        { ...view.record.sessions[0]!, endedAt: firstOut.at },
        { ...view.record.sessions[0]!, startedAt: secondIn.at },
      ],
    },
  });
  await open(f.el);
  await page.getByRole("button", { name: /Edit.*Javier/ }).click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const root = screen(f.el)!.shadowRoot!.querySelector(
    "till-attendance-correction-dialog",
  )!.shadowRoot!;
  const shift = (number: number) =>
    page.getByRole("group", { name: `Shift ${number}`, exact: true });
  const change = (control: Element, value: string) =>
    control.dispatchEvent(new CustomEvent("wt-change", { detail: { value }, bubbles: true }));
  const fields = (number: number, type = "time") => [
    ...shift(number)
      .element()
      .querySelectorAll<HTMLElementTagNameMap["wt-input"]>(`wt-input[type="${type}"]`),
  ];
  await expect.element(shift(2)).toBeVisible();
  expect(fields(1).map(({ value }) => value)).toEqual(["10:00", "13:00"]);
  expect(fields(2).map(({ value }) => value)).toEqual(["14:00", "17:00"]);
  const addBreak = shift(1).getByRole("button", { name: "Add a break" });
  await addBreak.click();
  await addBreak.click();
  await vi.waitFor(() => {
    expect(fields(1)).toHaveLength(6);
    expect(root.textContent).not.toContain("Worked would be");
  });
  await shift(1).getByRole("button", { name: "Remove added break" }).last().click();
  await vi.waitFor(() => expect(fields(1)).toHaveLength(4));
  await addBreak.click();
  const addedBreaks = fields(1).filter(({ value }) => value === "");
  const send = page.getByRole("button", { name: "Save and send to Javier" });
  for (const [index, value] of ["10:45", "10:30", "12:00", "12:15"].entries())
    change(addedBreaks[index]!, value);
  change(root.querySelector("wt-textarea")!, "Add missing breaks and closing shift");
  await send.click();
  await vi.waitFor(() => expect(addedBreaks[1]!.error).toBe("The break must end after it starts."));
  await expect.element(send).toBeDisabled();
  expect(root.textContent).not.toContain("Worked would be");
  change(addedBreaks[0]!, "09:30");
  await vi.waitFor(() => expect(addedBreaks[0]!.error).toBe("The break must be inside its shift."));
  change(addedBreaks[0]!, "10:45");
  change(addedBreaks[1]!, "11:00");

  await page.getByRole("button", { name: "Add a shift" }).click();
  await expect.element(shift(3)).toBeVisible();
  const [start, end] = fields(3);
  const [startDate, endDate] = fields(3, "date");
  change(start!, "15:00");
  change(end!, "16:00");
  await vi.waitFor(() => expect(start!.error).toBe("This shift overlaps another shift."));
  change(startDate!, "2026-10-14");
  await vi.waitFor(() => expect(startDate!.error).toBe("This clock-in isn't on the work date."));
  change(startDate!, "2026-10-13");
  change(start!, "21:00");
  change(end!, "00:45");
  await vi.waitFor(() => {
    expect(endDate?.value).toBe("2026-10-14");
    expect(end!.label).toBe("Clocked out (+1)");
  });
  change(endDate!, "2026-10-13");
  await vi.waitFor(() => expect(end!.error).toBe("The end must be after the start."));
  change(endDate!, "2026-10-15");
  await vi.waitFor(() =>
    expect(endDate!.error).toBe("This time isn't on the work date or the day after."),
  );
  expect(f.sendAttendanceManagerCommand).not.toHaveBeenCalled();
  change(endDate!, "2026-10-14");
  await expect.element(send).toBeEnabled();
  await send.click();
  await vi.waitFor(() => expect(f.sendAttendanceManagerCommand).toHaveBeenCalledOnce());
  const [command] = f.sendAttendanceManagerCommand.mock.calls[0]!;
  expect(command).toMatchObject({
    action: "propose",
    changes: [
      {
        target: { missingKind: "break_start" },
        at: "2026-10-13T08:45:00.000Z",
        offsetMinutes: 120,
      },
      { target: { missingKind: "break_end" }, at: "2026-10-13T09:00:00.000Z", offsetMinutes: 120 },
      {
        target: { missingKind: "break_start" },
        at: "2026-10-13T10:00:00.000Z",
        offsetMinutes: 120,
      },
      { target: { missingKind: "break_end" }, at: "2026-10-13T10:15:00.000Z", offsetMinutes: 120 },
      { target: { missingKind: "in" }, at: "2026-10-13T19:00:00.000Z", offsetMinutes: 120 },
      { target: { missingKind: "out" }, at: "2026-10-13T22:45:00.000Z", offsetMinutes: 120 },
    ],
  });
});

it("asks before going back from a changed day edit", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  await open(f.el);
  await page.getByRole("button", { name: /Edit.*Javier/ }).click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const root = screen(f.el)!.shadowRoot!;
  const editor = root.querySelector("till-attendance-correction-dialog")!;
  const field = editor.shadowRoot!.querySelector("wt-textarea")!;
  await userEvent.fill(
    page.elementLocator(field.shadowRoot!.querySelector("textarea")!),
    "My draft",
  );
  await page.getByRole("button", { name: "To approve", exact: true }).click();
  const question = f.el.shadowRoot!.querySelector("wt-unsaved-changes")!;
  await vi.waitFor(() => expect(question.open).toBe(true));
  await page.getByRole("button", { name: "Keep editing" }).click();
  expect(field.value).toBe("My draft");
  await page.getByRole("button", { name: "To approve", exact: true }).click();
  await page.getByRole("button", { name: "Discard changes" }).click();
  await vi.waitFor(() =>
    expect(root.querySelector("till-attendance-correction-dialog")).toBeNull(),
  );
});

it("keeps a worker’s requested missing time available for the manager to fill", async () => {
  const item = {
    ...requested,
    changes: [
      {
        target: { missingKind: "break_start" as const },
        at: "2026-10-13T11:00:00.000Z",
        offsetMinutes: 120,
      },
    ],
  };
  const f = await manager({ items: [item], finishedDays: [] });
  await open(f.el);
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await expect.element(page.getByRole("heading", { name: /Javier/ })).toBeVisible();
  const form = screen(f.el)!.shadowRoot!.querySelector("till-attendance-correction-dialog")!;
  const root = form.shadowRoot!;
  expect(
    [...root.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]')].find(
      ({ label }) => label === "Break started",
    )?.value,
  ).toBe("13:00");
  expect(root.textContent).not.toContain("Remove added break");
});

it("retries an unanswered decision with the original command and revision", async () => {
  const f = await manager({
    items: [requested],
    finishedDays: Array.from({ length: 14 }, (_, index) => ({
      ...other,
      date: "2026-10-" + (10 + index),
      times: [...times],
    })),
  });
  f.sendAttendanceManagerCommand.mockRejectedValueOnce(new TypeError("Connection lost"));
  await open(f.el);
  const root = screen(f.el)!.shadowRoot!;
  const body = root.querySelector("wt-full-screen-panel")!.shadowRoot!.querySelector(".body")!;
  const listHeight = body.clientHeight;
  await userEvent.click(root.querySelector<HTMLElement>("[data-approve-request]")!);
  const retry = () =>
    [...root.querySelectorAll("wt-button")].find(
      (button) => button.textContent?.trim() === "Retry response",
    );
  await vi.waitFor(() => expect(retry()?.disabled).toBe(false));
  expect(root.querySelector("wt-banner.error")?.getAttribute("close-label")).toBe("");
  expect(
    root.querySelector<HTMLElementTagNameMap["wt-button"]>("[data-approve-request]")?.disabled,
  ).toBe(true);
  const last = root.querySelector(".finished > :last-child")!;
  await vi.waitFor(() => {
    expect(body.clientHeight).toBe(listHeight);
    body.scrollTop = body.scrollHeight;
    expect(last.getBoundingClientRect().bottom).toBeLessThan(
      root.querySelector("wt-banner.error")!.getBoundingClientRect().top,
    );
  });
  await userEvent.click(retry()!);
  await vi.waitFor(() => expect(retry()).toBeUndefined());
  expect(f.sendAttendanceManagerCommand).toHaveBeenCalledTimes(2);
  expect(f.sendAttendanceManagerCommand.mock.calls[1]![0]).toEqual(
    f.sendAttendanceManagerCommand.mock.calls[0]![0],
  );
  expect(f.getAttendanceManagerDay).toHaveBeenCalledTimes(1);
});

it("shows only the approval screen’s bar at phone width and restores More on return", async () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const f = await manager({ items: [requested, disputed], finishedDays: [] });
    const more = () => page.getByRole("button", { name: "More", exact: true });
    await expect.element(more()).toBeVisible();
    await open(f.el);
    const shell = f.el.shadowRoot!.querySelector("till-shell")!.shadowRoot!;
    await vi.waitFor(() => expect(shell.querySelector("header.head")).toBeNull());
    const back = screen(f.el)!.shadowRoot!.querySelector("wt-top-bar")!;
    expect(back.backLabel).toBe("Counter");
    await expectNoA11yViolations(screen(f.el)!);
    await userEvent.click(back.shadowRoot!.querySelector("wt-button")!);
    await expect.element(more()).toBeVisible();
  } finally {
    await page.viewport(size.width, size.height);
  }
});

it.each([
  [390, 844, 0],
  [1280, 800, 24],
])(
  "at %i × %i the approval screen's bar reaches the window's top and sides and its list starts %ipx in",
  async (width, height, listStart) => {
    const size = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, height);
    try {
      const f = await manager({ items: [requested, disputed], finishedDays: [] });
      asPage(f.el.parentElement!, f.el);
      await open(f.el);
      const root = screen(f.el)!.shadowRoot!;
      await expectAtEdges(root.querySelector("wt-top-bar")!, "the approval screen's bar");
      expect(root.querySelector(".list")!.getBoundingClientRect().left).toBe(listStart);
    } finally {
      await page.viewport(size.width, size.height);
    }
  },
);

it("counts a dispute the manager can edit even without a worker time to take", async () => {
  const unsolved = { ...disputed, workerVersion: undefined };
  const f = await manager({
    items: [unsolved, attendanceItem({ status: "waiting-worker" })],
    finishedDays: [],
  });
  await open(f.el);
  const root = screen(f.el)!.shadowRoot!;
  expect(root.textContent).toContain("I closed the bar.");
  await expect
    .element(page.getByRole("button", { name: "Propose other hours to Javier…", exact: true }))
    .toBeEnabled();
  expect(root.querySelector("[data-approve-request]")).toBeNull();
  const back = root.querySelector("wt-top-bar")!;
  await userEvent.click(back.shadowRoot!.querySelector("wt-button")!);
  await openMore(f.el);
  expect(approvalName(f.el)).toBe("Hours to approve 1");
});

it("reads the count when the manager opens More and refreshes it on reopening", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  expect(f.getAttendanceManagerQueue).not.toHaveBeenCalled();
  await openMore(f.el);
  await vi.waitFor(() => expect(approvalName(f.el)).toBe("Hours to approve 1"));
  await userEvent.keyboard("{Escape}");
  f.getAttendanceManagerQueue.mockResolvedValue({ items: [], finishedDays: [] });
  await openMore(f.el);
  await vi.waitFor(() => expect(menuEntry(f.el)).toBeNull());
});

it("clears the previous count when a new sign-in opens More while its count is still loading", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  await open(f.el, 1);
  const back = screen(f.el)!.shadowRoot!.querySelector("wt-top-bar")!;
  await userEvent.click(back.shadowRoot!.querySelector("wt-button")!);
  await vi.waitFor(() => expect(screen(f.el)?.active).toBe(false));
  await shellAction(f.el, ".logout");
  await vi.waitFor(() => expect(f.el.shadowRoot!.querySelector("till-lock-screen")).not.toBeNull());
  const held = deferred<AttendanceManagerQueue>();
  f.getAttendanceManagerQueue.mockClear().mockReturnValue(held.promise);
  await signIn(f.el);
  await working(f.el);
  await openMore(f.el);
  await vi.waitFor(() => expect(f.getAttendanceManagerQueue).toHaveBeenCalledTimes(1));
  expect(approvalName(f.el)).toBe("Hours to approve");
  held.resolve({ items: [], finishedDays: [] });
});

it("reads the current queue when browser Forward reopens the approval screen", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  const parentPath = location.pathname;
  await open(f.el);
  const approvalPath = location.pathname;
  expect(approvalPath).toContain("/view/hours-approval");
  const root = screen(f.el)!.shadowRoot!;
  expect(root.textContent).toContain("Asked to change");
  const back = root.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!;
  await userEvent.click(back);
  await vi.waitFor(() => expect(location.pathname).toBe(parentPath));
  await vi.waitFor(() => expect(screen(f.el)?.active).toBe(false));
  f.getAttendanceManagerQueue.mockResolvedValue({ items: [], finishedDays: [] });
  history.forward();
  await vi.waitFor(() => expect(location.pathname).toBe(approvalPath));
  await vi.waitFor(() => expect(screen(f.el)?.active).toBe(true));
  await vi.waitFor(() =>
    expect(root.textContent).toContain("No hours are waiting for your approval."),
  );
});

const lockScreen = (el: TillApp) => el.shadowRoot!.querySelector("till-lock-screen");
const alertText = (el: TillApp) =>
  screen(el)?.shadowRoot?.querySelector('[role="alert"]')?.textContent?.trim();
const buttonLabelled = (el: TillApp, label: string) =>
  [...screen(el)!.shadowRoot!.querySelectorAll("wt-button")].find(
    (button) => button.textContent?.trim() === label,
  )!;

it.each([
  { refusal: { code: "management.request_invalid" }, message: "The form could not be accepted." },
  { refusal: new TypeError("offline"), message: "Can't reach the box." },
  { refusal: { code: "server.waiting_sales", status: 503 }, message: "Can't reach the box." },
  { refusal: new Error("Server down"), message: "The hours to approve could not be loaded." },
])(
  "shows a refused queue read ($refusal) above phone width and reads it again on Try again",
  async ({ refusal, message }) => {
    await pageAt(1024, 768);
    try {
      const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
      f.getAttendanceManagerQueue.mockRejectedValue(refusal);
      await enterApproval(f.el);
      await vi.waitFor(() => expect(alertText(f.el)).toContain(message));
      expect(screen(f.el)!.shadowRoot!.querySelector('[data-stage="unreachable"]') !== null).toBe(
        message === "Can't reach the box.",
      );
      expect(screen(f.el)!.shadowRoot!.querySelector("[data-finished-days]")).toBeNull();
      expect(approvalName(f.el)).toBe("Hours to approve");
      expect(menuEntry(f.el)!.querySelector("wt-count-badge")).toBeNull();
      f.getAttendanceManagerQueue.mockResolvedValue({
        items: [],
        finishedDays: [{ ...other, times: [...times] }],
      });
      await userEvent.click(buttonLabelled(f.el, "Try again"));
      await vi.waitFor(() =>
        expect(screen(f.el)!.shadowRoot!.textContent).toContain("Javier Torres"),
      );
      expect(alertText(f.el)).toBeUndefined();
      await expect.poll(() => approvalName(f.el)).toBe("Hours to approve 1");
      expect(menuEntry(f.el)!.querySelector("wt-count-badge")!.count).toBe(1);
    } finally {
      await resetPage();
    }
  },
);

it("a keyboard Try again on a refused queue read keeps focus on Try again while it fails, then hands it to the top bar", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  f.getAttendanceManagerQueue.mockRejectedValue(new Error("Server down"));
  await enterApproval(f.el);
  await vi.waitFor(() =>
    expect(alertText(f.el)).toContain("The hours to approve could not be loaded."),
  );
  const retry = () =>
    screen(f.el)!.shadowRoot!.querySelector<HTMLElement>("[data-first-read-retry]");
  const refused = deferred<never>();
  f.getAttendanceManagerQueue.mockReturnValueOnce(refused.promise);
  retry()!.focus();
  await userEvent.keyboard("{Enter}");
  await new Promise((resolve) => setTimeout(resolve, 50));
  refused.reject(new Error("Server down"));
  await vi.waitFor(() => {
    expect(retry()).not.toBeNull();
    expect(screen(f.el)!.shadowRoot!.activeElement).toBe(retry());
  });
  f.getAttendanceManagerQueue.mockResolvedValue({
    items: [],
    finishedDays: [{ ...other, times: [...times] }],
  });
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() => expect(screen(f.el)!.shadowRoot!.textContent).toContain("Javier Torres"));
  const bar = screen(f.el)!.shadowRoot!.querySelector("wt-top-bar");
  await vi.waitFor(() => expect(screen(f.el)!.shadowRoot!.activeElement).toBe(bar));
});

it("labels the loading shapes until Hours approvals answers, then shows the shared empty message", async () => {
  const queue = { items: [], finishedDays: [] };
  const f = await manager(queue);
  const held = deferred<AttendanceManagerQueue>();
  f.getAttendanceManagerQueue.mockReturnValue(held.promise);
  await enterApproval(f.el);
  try {
    await expect
      .poll(() =>
        screen(f.el)
          ?.shadowRoot?.querySelector(".list [role=status]:has(.read-list-shapes)")
          ?.getAttribute("aria-label"),
      )
      .toBe("Reading the hours to approve…");
    expect(
      screen(f.el)!.shadowRoot!.querySelector(".read-list-shapes + .first-read-notice"),
    ).not.toBeNull();
  } finally {
    held.resolve(queue);
  }
  await expect
    .poll(
      () =>
        screen(f.el)?.shadowRoot?.querySelector("[data-finished-days] > .empty-read-message")
          ?.textContent,
    )
    .toBe("No hours are waiting for your approval.");
});

it("refuses a queue whose lookups belong to another operator", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  f.getAttendanceManagerLookups.mockResolvedValue({
    viewer: { personId: "someone-else", canSelfApprove: false },
    people: [{ personId: "worker", displayName: "Javier Torres" }],
  });
  await enterApproval(f.el);
  await vi.waitFor(() => expect(alertText(f.el)).toBe("The hours to approve could not be loaded."));
  expect(screen(f.el)!.shadowRoot!.textContent).not.toContain("Javier Torres");
});

it("does not count a correction that waits for the worker", async () => {
  const waiting = { ...requested, status: "waiting-worker" as const, readyToApply: true };
  const f = await manager({ items: [requested], finishedDays: [] });
  f.getAttendanceManagerQueue.mockResolvedValueOnce({ items: [requested], finishedDays: [] });
  f.getAttendanceManagerQueue.mockResolvedValue({ items: [waiting], finishedDays: [] });
  await open(f.el);
  const root = screen(f.el)!.shadowRoot!;
  expect(root.querySelector("[data-approve-request]")).toBeNull();
  await userEvent.click(root.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!);
  await openMore(f.el);
  await vi.waitFor(() => expect(menuEntry(f.el)).toBeNull());
});

it("reads the queue once when More reopens while the first read is still running", async () => {
  const f = await manager({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  const held = deferred<AttendanceManagerQueue>();
  f.getAttendanceManagerQueue.mockReturnValue(held.promise);
  await openMore(f.el);
  await vi.waitFor(() => expect(f.getAttendanceManagerQueue).toHaveBeenCalledTimes(1));
  await userEvent.keyboard("{Escape}");
  await openMore(f.el);
  await f.el.updateComplete;
  expect(f.getAttendanceManagerQueue).toHaveBeenCalledTimes(1);
  held.resolve({ items: [], finishedDays: [{ ...other, times: [...times] }] });
  await vi.waitFor(() => expect(approvalName(f.el)).toBe("Hours to approve 1"));
});

it("sends nothing and re-reads the queue when the day no longer holds the request", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  f.getAttendanceManagerDay.mockResolvedValue({ ...view, items: [] });
  await open(f.el);
  f.getAttendanceManagerQueue.mockClear().mockResolvedValue({ items: [], finishedDays: [] });
  await userEvent.click(buttonLabelled(f.el, "Approve"));
  await vi.waitFor(() => expect(alertText(f.el)).toBe("These hours changed."));
  await vi.waitFor(() => expect(f.getAttendanceManagerQueue).toHaveBeenCalledTimes(1));
  await vi.waitFor(() =>
    expect(screen(f.el)!.shadowRoot!.textContent).toContain(
      "No hours are waiting for your approval.",
    ),
  );
  const banner = screen(f.el)!.shadowRoot!.querySelector(
    'wt-banner[variant="floating-dismissible"]',
  );
  expect(banner?.textContent).toBe("These hours changed.");
  await page.getByRole("button", { name: "Close message" }).click();
  await vi.waitFor(() => expect(alertText(f.el)).toBeUndefined());
  expect(f.sendAttendanceManagerCommand).not.toHaveBeenCalled();
});

it("sends nothing and re-reads the queue when the worker's time changed since the card was drawn", async () => {
  const f = await manager({ items: [disputed], finishedDays: [] });
  await open(f.el);
  expect(screen(f.el)!.shadowRoot!.textContent).toContain("01:15");
  const moved = { ...requested.changes[0]!, at: "2026-10-13T21:00:00.000Z" };
  f.getAttendanceManagerDay.mockResolvedValue({
    ...view,
    revision: "worker-moved",
    items: [{ ...disputed, workerVersion: { changes: [moved] } }],
  });
  f.getAttendanceManagerQueue.mockClear();
  await userEvent.click(buttonLabelled(f.el, "Take Javier’s hours, 10:00–01:15 (+1)"));
  await vi.waitFor(() => expect(alertText(f.el)).toBe("These hours changed."));
  await vi.waitFor(() => expect(f.getAttendanceManagerQueue).toHaveBeenCalledTimes(1));
  expect(f.sendAttendanceManagerCommand).not.toHaveBeenCalled();
});

it("keeps an editor closed when another manager already answered the worker's request", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  await open(f.el);
  f.getAttendanceManagerDay.mockResolvedValue({ ...view, items: [] });
  f.getAttendanceManagerQueue.mockResolvedValue({ items: [], finishedDays: [] });

  await page.getByRole("button", { name: "Edit", exact: true }).click();

  await vi.waitFor(() => expect(alertText(f.el)).toBe("These hours changed."));
  const root = screen(f.el)!.shadowRoot!;
  await vi.waitFor(() =>
    expect(root.textContent).toContain("No hours are waiting for your approval."),
  );
  expect(root.querySelector("till-attendance-correction-dialog")).toBeNull();
  expect(f.sendAttendanceManagerCommand).not.toHaveBeenCalled();
});

it("refuses a day read that answers for another day", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  f.getAttendanceManagerDay.mockResolvedValue({ ...view, date: "2026-10-14" });
  await open(f.el);
  await userEvent.click(buttonLabelled(f.el, "Approve"));
  await vi.waitFor(() => expect(alertText(f.el)).toBe("Could not confirm the change."));
  expect(f.sendAttendanceManagerCommand).not.toHaveBeenCalled();
});

it("explains a decision the signed-in person may not make", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  f.sendAttendanceManagerCommand.mockRejectedValueOnce({ code: "authorization.not_permitted" });
  await open(f.el);
  await userEvent.click(buttonLabelled(f.el, "Decline"));
  await vi.waitFor(() =>
    expect(alertText(f.el)).toBe("You cannot approve hours from this device."),
  );
  expect(
    [...screen(f.el)!.shadowRoot!.querySelectorAll("wt-button")].map((button) =>
      button.textContent?.trim(),
    ),
  ).not.toContain("Retry response");
});

it("offers Retry response when the answer names another command", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  f.sendAttendanceManagerCommand.mockResolvedValueOnce({
    commandId: "someone-elses",
    entryIds: [],
    replayed: false,
  });
  await open(f.el);
  await userEvent.click(buttonLabelled(f.el, "Approve"));
  await vi.waitFor(() => expect(alertText(f.el)).toBe("Could not confirm the change."));
  expect(buttonLabelled(f.el, "Retry response")).toBeDefined();
});

it("returns to the lock screen when the manager's sign-in has ended", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  f.sendAttendanceManagerCommand.mockRejectedValueOnce({ code: "session.required" });
  await open(f.el);
  await userEvent.click(buttonLabelled(f.el, "Approve"));
  await vi.waitFor(() => expect(lockScreen(f.el)).not.toBeNull());
});

it("sends no decision when the manager signs out above phone width while the day is being read", async () => {
  await pageAt(1024, 768);
  try {
    const f = await manager({ items: [requested], finishedDays: [] });
    const held = deferred<AttendanceDayView>();
    f.getAttendanceManagerDay.mockReturnValue(held.promise);
    await open(f.el);
    await userEvent.click(buttonLabelled(f.el, "Approve"));
    await vi.waitFor(() => expect(f.getAttendanceManagerDay).toHaveBeenCalledTimes(1));
    await shellAction(f.el, ".logout");
    await vi.waitFor(() => expect(lockScreen(f.el)).not.toBeNull());
    held.resolve({ ...view, items: [requested] });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(f.sendAttendanceManagerCommand).not.toHaveBeenCalled();
  } finally {
    await resetPage();
  }
});

it("cancels a decision in flight when the manager signs out above phone width and ignores its later answer", async () => {
  await pageAt(1024, 768);
  try {
    const f = await manager({ items: [requested], finishedDays: [] });
    const held = deferred<{ commandId: string; entryIds: string[]; replayed: boolean }>();
    f.sendAttendanceManagerCommand.mockImplementationOnce(() => held.promise);
    await open(f.el);
    await userEvent.click(buttonLabelled(f.el, "Approve"));
    await vi.waitFor(() => expect(f.sendAttendanceManagerCommand).toHaveBeenCalledTimes(1));
    const [command, options] = f.sendAttendanceManagerCommand.mock.calls[0] as unknown as [
      AttendanceCommand,
      { signal: AbortSignal },
    ];
    expect(options.signal.aborted).toBe(false);
    await shellAction(f.el, ".logout");
    await vi.waitFor(() => expect(lockScreen(f.el)).not.toBeNull());
    expect(options.signal.aborted).toBe(true);
    const reads = f.getAttendanceManagerQueue.mock.calls.length;
    held.resolve({ commandId: command.commandId, entryIds: ["answer"], replayed: false });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(f.getAttendanceManagerQueue).toHaveBeenCalledTimes(reads);
  } finally {
    await resetPage();
  }
});

it("sends no decision when browser Back leaves the screen while the day is being read", async () => {
  const f = await manager({ items: [requested], finishedDays: [] });
  const held = deferred<AttendanceDayView>();
  f.getAttendanceManagerDay.mockReturnValue(held.promise);
  await open(f.el);
  await userEvent.click(buttonLabelled(f.el, "Approve"));
  await vi.waitFor(() => expect(f.getAttendanceManagerDay).toHaveBeenCalledTimes(1));
  history.back();
  await vi.waitFor(() => expect(screen(f.el)?.active).toBe(false));
  held.resolve({ ...view, items: [requested] });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(f.sendAttendanceManagerCommand).not.toHaveBeenCalled();
});

it("keeps the Floor approval shortcut focused as its count arrives and opens the queue", async () => {
  await pageAt(390, 844);
  try {
    const queue = { items: [requested], finishedDays: [] };
    const held = deferred<AttendanceManagerQueue>();
    const f = await manager(queue);
    f.getAttendanceManagerQueue.mockReturnValue(held.promise);
    Object.assign(f.el, { formFactor: "phone-portrait" });
    await f.el.updateComplete;
    const shell = f.el.shadowRoot!.querySelector("till-shell")!;
    const menu = await vi.waitFor(() => {
      const menu = shell.shadowRoot!.querySelector<
        HTMLElement & { updateComplete: Promise<unknown> }
      >("[data-floor-bar] [data-test=more-menu]");
      expect(menu).toBeTruthy();
      return menu!;
    });
    await menu.updateComplete;
    await userEvent.click(menu.shadowRoot!.querySelector("button")!);
    const unread = page.getByRole("button", { name: "Hours to approve", exact: true });
    await expect.element(unread, { timeout: 1_000 }).toBeVisible();
    (unread.element() as HTMLElement).focus();
    held.resolve(queue);
    const entry = page.getByRole("button", { name: "Hours to approve 1", exact: true });
    await expect.poll(() => entry.query()?.matches(":focus"), { timeout: 1_000 }).toBe(true);
    expect(entry.element().querySelector("wt-count-badge")?.tone).toBe("warning");
    await entry.click();
    await vi.waitFor(() =>
      expect(screen(f.el)?.shadowRoot?.textContent).toContain("Asked to change"),
    );
  } finally {
    await resetPage();
  }
});

it.each(["Hours to approve", "This device"])(
  "keeps Floor approvals after a failed read and hides a confirmed zero while %s has focus",
  async (focusedRow) => {
    await pageAt(390, 844);
    try {
      const empty = { items: [], finishedDays: [] };
      const f = await manager(empty);
      f.getAttendanceManagerQueue.mockRejectedValue(new Error("Server down"));
      Object.assign(f.el, { formFactor: "phone-portrait" });
      const shell = f.el.shadowRoot!.querySelector("till-shell")!;
      const menu = await vi.waitFor(() => {
        const menu = shell.shadowRoot!.querySelector<HTMLElement>(
          "[data-floor-bar] [data-test=more-menu]",
        );
        expect(menu).toBeTruthy();
        return menu!;
      });
      const trigger = menu.shadowRoot!.querySelector("button")!;
      await userEvent.click(trigger);
      await vi.waitFor(() => expect(f.getAttendanceManagerQueue).toHaveBeenCalled());
      await expect(f.getAttendanceManagerQueue.mock.results[0]!.value).rejects.toThrow(
        "Server down",
      );
      const entry = page.getByRole("button", { name: "Hours to approve", exact: true });
      await expect.poll(() => entry.query(), { timeout: 1_000 }).not.toBeNull();
      expect(page.getByText("Waiting for you").query()).toBeNull();
      await userEvent.keyboard("{Escape}");
      const held = deferred<AttendanceManagerQueue>();
      f.getAttendanceManagerQueue.mockReturnValue(held.promise);
      await userEvent.click(trigger);
      await expect.element(entry, { timeout: 1_000 }).toBeVisible();
      const phone = page.getByRole("button", { name: /^This device/ });
      if (focusedRow === "This device") await phone.click();
      else (entry.element() as HTMLElement).focus();
      held.resolve(empty);
      await expect.poll(() => shell.floorApprovalPending).toBe(false);
      if (focusedRow === "This device") await page.getByRole("button", { name: "Back" }).click();
      await expect.poll(() => phone.query()?.matches(":focus")).toBe(true);
      expect(entry.query()).toBeNull();
    } finally {
      await resetPage();
    }
  },
);

it("Back closes the hours approval report and leaves the queue open", async () => {
  const { el } = await manager({ items: [requested], finishedDays: [] });
  await open(el);
  const { index, pathname: parent } = await pageEntry(/\/view\/hours-approval$/);
  expect(parent.endsWith("/view/hours-approval")).toBe(true);
  shell(el).dispatchEvent(
    new CustomEvent("open-problem-report", {
      bubbles: true,
      composed: true,
      detail: { opener: shell(el) },
    }),
  );
  await expect.poll(() => location.pathname).toBe(parent + "/window/1");
  await pressBack(el);
  await settledAt(index, parent);
  expect(openDialogs()).toEqual([]);
  expect(screen(el)?.active).toBe(true);
});

it.each([own, other])(
  "reviews a flagged day for $personId before approving just that day",
  async (target) => {
    const f = await manager(
      {
        items: [],
        finishedDays: [
          {
            ...target,
            times: [...times],
            reviewDifferenceMinutes: -60,
            reviewShifts: [
              {
                startedAt: times[0].at,
                endedAt: times[1].at,
                plannedMinutes: 480,
                clockedMinutes: 420,
                differences: [{ kind: "early", minutes: 60 }],
              },
            ],
          },
        ],
      },
      { canSelfApprove: true },
    );
    f.getAttendanceManagerDay.mockResolvedValue({
      ...view,
      personId: target.personId,
      date: target.date,
      items: [],
      approval: { status: "pending", digest: target.digest },
    });
    await open(f.el, 1);
    const root = screen(f.el)!.shadowRoot!;
    const row = root.querySelector<HTMLElement>("[data-edit-day]");
    expect(row).not.toBeNull();
    await userEvent.click(row!);
    const window = () => root.querySelector("till-attendance-day-dialog");
    await vi.waitFor(() => expect(window()?.open).toBe(true));
    const actions = window()!.shadowRoot!;
    expect(actions.querySelector('.time-row wt-lozenge[tone="warning"]')?.textContent?.trim()).toBe(
      "Left 1 h early",
    );
    expect(actions.querySelector("[data-edit-day]") !== null).toBe(target === other);
    if (target === other) {
      f.approveAttendanceDays.mockRejectedValueOnce(new TypeError("Connection lost"));
      await userEvent.click(actions.querySelector<HTMLElement>("[data-approve-day]")!);
      await vi.waitFor(() =>
        expect(actions.textContent).toContain("Could not confirm the change."),
      );
      expect(actions.querySelector("[data-check-day-response]")).toBeNull();
      f.approveAttendanceDays.mockClear();
    }
    f.getAttendanceManagerQueue.mockResolvedValue({ items: [], finishedDays: [] });
    await userEvent.click(actions.querySelector<HTMLElement>("[data-approve-day]")!);
    await vi.waitFor(() =>
      expect(f.approveAttendanceDays).toHaveBeenCalledExactlyOnceWith(
        [{ ...target, openedDay: true }],
        expect.anything(),
      ),
    );
    await vi.waitFor(() => expect(window()).toBeNull());
    await expect.poll(() => root.activeElement === root.querySelector("[data-heading]")).toBe(true);
  },
);

it("explains why a batch failed when the rota changed", async () => {
  const day = { ...other, times: [...times] };
  const f = await manager({ items: [], finishedDays: [day] });
  await open(f.el, 1);
  f.approveAttendanceDays.mockRejectedValue({
    code: "attendance.state_changed",
    reason: "individual_review",
  });
  f.getAttendanceManagerQueue.mockResolvedValue({
    items: [],
    finishedDays: [{ ...day, reviewDifferenceMinutes: 60 }],
  });
  const root = screen(f.el)!.shadowRoot!;
  await userEvent.click(root.querySelector<HTMLElement>("[data-approve-all]")!);
  await vi.waitFor(() => expect(alertText(f.el)).toBe("A day now needs individual approval."));
  expect(root.querySelector("[data-approve-all]")).toBeNull();
  expect(root.querySelector("[data-edit-day]")).not.toBeNull();
});

it.each(["cancel", "stale", "switch", "changed"])("flagged day window %s", async (action) => {
  const f = await manager({
    items: [],
    finishedDays: [{ ...other, times: [...times], reviewDifferenceMinutes: -60 }],
  });
  f.getAttendanceManagerDay.mockResolvedValue({
    ...view,
    personId: other.personId,
    date: other.date,
    items: [],
    approval: { status: "pending", digest: action === "stale" ? own.digest : other.digest },
  });
  await open(f.el, 1);
  const root = screen(f.el)!.shadowRoot!;
  const row = root.querySelector<HTMLElement>("[data-edit-day]")!;
  await userEvent.click(row);
  const edit = () =>
    root
      .querySelector("till-attendance-day-dialog")
      ?.shadowRoot?.querySelector<HTMLElement>("[data-edit-day]");
  if (action === "stale") {
    await expect.poll(() => alertText(f.el)).toBe("These hours changed.");
    expect(edit()).toBeFalsy();
    return;
  }
  await expect.poll(edit).toBeTruthy();
  if (action === "switch") {
    screen(f.el)!.personId = "new";
    await expect.poll(edit).toBeFalsy();
    return;
  }
  if (action === "changed") {
    f.approveAttendanceDays.mockRejectedValueOnce({ code: "attendance.state_changed" });
    await userEvent.click(
      root
        .querySelector("till-attendance-day-dialog")!
        .shadowRoot!.querySelector<HTMLElement>("[data-approve-day]")!,
    );
    await expect.poll(() => alertText(f.el)).toBe("These hours changed.");
    expect(edit()).toBeFalsy();
    return;
  }
  await userEvent.click(edit()!);
  await expect.poll(() => root.querySelector("till-attendance-correction-dialog")?.open).toBe(true);
  await userEvent.keyboard("{Escape}");
  await expect.poll(() => root.activeElement === row).toBe(true);
});
