import { html } from "lit";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, mount as mountElement } from "@waitron/ui/src/test-helpers.js";
import { dayRequest, hoursDay, hoursView } from "../../test/hours-view-fixtures.js";
import { expectOpensAsLink } from "../../test/link-helpers.js";
import { HoursDayDialog } from "./hours-day-dialog.js";
import { hoursViewSpanish } from "./strings.js";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

async function mount(props: Partial<HoursDayDialog> = {}) {
  const el = (await mountElement(
    "<workforce-hours-day-dialog></workforce-hours-day-dialog>",
  )) as HoursDayDialog;
  Object.assign(el, { open: true, view: hoursDay(), date: "2026-10-14", ...props });
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { el };
}
function watch(el: HTMLElement, type: string) {
  const seen: CustomEvent[] = [];
  el.addEventListener(type, (event) => seen.push(event as CustomEvent));
  return seen;
}
function button(el: HoursDayDialog, selector: string) {
  return el.shadowRoot!.querySelector<HTMLElement>(selector)!;
}

describe("chosen-day attendance detail", () => {
  it("centres the empty day only after the Dashboard receives a day without times", async () => {
    const { el } = await mount({ dashboard: true, view: null });
    const root = el.shadowRoot!;
    vi.useFakeTimers();
    el.reading = true;
    await el.updateComplete;
    await vi.advanceTimersByTimeAsync(500);
    const width = () =>
      root.querySelector("wt-dialog")!.shadowRoot!.querySelector("dialog")!.offsetWidth;
    const loading = width();
    expect(root.querySelector(".read-list-shapes wt-placeholder")).not.toBeNull();
    expect(root.querySelector(".empty-read-message")).toBeNull();
    el.reading = false;
    el.error = "Day unavailable";
    await el.updateComplete;
    expect(root.querySelector(".empty-read-message")).toBeNull();
    const failed = width();
    const empty = hoursDay();
    empty.record.entries = [];
    empty.record.sessions = [];
    el.error = "";
    el.view = empty;
    await el.updateComplete;
    const message = root.querySelector(".empty-read-message")!;
    expect(message.textContent).toBe("No recorded times on this date.");
    expect(getComputedStyle(message).textAlign).toBe("center");
    const loadedEmpty = width();
    el.view = hoursDay();
    await el.updateComplete;
    expect([loading, failed, loadedEmpty]).toEqual([width(), width(), width()]);
  });

  it("puts the day read and its retry in the shared panel", async () => {
    const { el } = await mount({ view: null, error: "The day could not be loaded." });
    const reads = watch(el, "retry-attendance");
    const notice = el.shadowRoot!.querySelector(".first-read-notice");
    expect(notice?.querySelector('[role="alert"]')?.textContent?.trim()).toBe(
      "The day could not be loaded.",
    );
    await userEvent.click(button(el, "[data-first-read-retry]"));
    expect(reads).toHaveLength(1);
  });

  it("uncertain day actions offer separate receipt reads and explicit response retries", async () => {
    const { el } = await mount({ blocked: true, canRetry: true, error: "The answer was lost." });
    const reads = watch(el, "retry-attendance");
    const retries = watch(el, "retry-attendance-command");
    const fixes = watch(el, "fix-entry");
    expect(button(el, "[data-fix-entry]").hasAttribute("disabled")).toBe(true);
    await userEvent.click(button(el, "[data-check-day-response]"));
    await userEvent.click(button(el, "[data-retry-command]"));
    expect(reads.map((event) => [event.bubbles, event.composed])).toEqual([[true, true]]);
    expect(retries.map((event) => [event.bubbles, event.composed])).toEqual([[true, true]]);
    expect(fixes).toEqual([]);
    el.reading = true;
    await el.updateComplete;
    expect(button(el, "[data-check-day-response]").hasAttribute("disabled")).toBe(true);
    expect(button(el, "[data-retry-command]").hasAttribute("disabled")).toBe(true);
    button(el, "[data-check-day-response]").click();
    button(el, "[data-retry-command]").click();
    expect(reads).toHaveLength(1);
    expect(retries).toHaveLength(1);
    el.reading = false;
    el.busy = true;
    await el.updateComplete;
    button(el, "[data-check-day-response]").click();
    expect(reads).toHaveLength(1);
    const retry = button(el, "[data-retry-command]");
    el.remove();
    retry.click();
    expect(retries).toHaveLength(1);
  });

  it("a keyboard Retry read given retryRead sends no event and hands focus to the day's top bar once it reads", async () => {
    const { el } = await mount({ blocked: true, canRetry: true, error: "The answer was lost." });
    const reads = watch(el, "retry-attendance");
    el.retryRead = async () => {
      await Promise.resolve();
      Object.assign(el, { blocked: false, canRetry: false, error: "" });
    };
    button(el, "[data-check-day-response]").focus();
    await userEvent.keyboard("{Enter}");
    const bar = el.shadowRoot!.querySelector("wt-top-bar")!;
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(bar));
    expect(reads).toHaveLength(0);
  });

  it("shows effective stored times and their automatic/worker confirmation separately", async () => {
    const { el } = await mount();
    const time = el.shadowRoot!.querySelector("[data-effective] time")!;
    expect(time.textContent).toBe("01:30");
    expect(time.getAttribute("title")).toBe("2026-10-14 01:30 +02:00");
    expect(time.getAttribute("datetime")).toBe("2026-10-13T23:30:00.000Z");
    const notes = () =>
      Array.from(el.shadowRoot!.querySelectorAll("[data-effective] small"), (note) =>
        note.textContent!.trim(),
      );
    expect(notes()).toEqual(["Added by Waitron"]);
    expect(getComputedStyle(el.shadowRoot!.querySelector("[data-effective] small")!).fontSize).toBe(
      "14px",
    );
    const next = hoursDay();
    next.record.entries[0]!.confirmedByWorker = true;
    el.view = next;
    await el.updateComplete;
    expect(notes()).toEqual(["Added by Waitron · you confirmed it"]);
    el.locale = "es-ES";
    await el.updateComplete;
    expect(notes()).toEqual([hoursViewSpanish["hours.added_by_waitron_confirmed"]]);
    el.view = hoursDay();
    await el.updateComplete;
    expect(notes()).toEqual([hoursViewSpanish["hours.added_by_waitron"]]);
  });

  it("shows the worker a pending request without any manager decision buttons", async () => {
    const { el } = await mount({
      view: {
        ...hoursDay(),
        items: [dayRequest({ direction: "worker_request", status: "waiting-manager" })],
      },
    });
    expect(el.shadowRoot!.textContent).toContain("Waiting for a manager");
    expect(el.shadowRoot!.querySelector("[data-approve]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-decline]")).toBeNull();
  });

  it.each([
    [false, "Hours kept as clocked by Marta Ruiz."],
    [true, "Marta Ruiz counted no hours."],
  ] as const)("names who decided the dispute (no hours: %s)", async (noHours, expected) => {
    const view = hoursDay();
    view.items = [dayRequest({ status: "kept", keptByName: "Marta Ruiz", noHours })];
    const { el } = await mount({ view });
    expect(el.shadowRoot!.querySelector("[data-item]")?.textContent?.trim()).toBe(expected);
  });

  it("shows a replaced decision as history beside the later agreement", async () => {
    const view = hoursDay();
    view.items = [
      dayRequest({ status: "overtaken", keptByName: "Marta Ruiz", noHours: true }),
      dayRequest({ id: "next", status: "approved" }),
    ];
    const { el } = await mount({ view });
    expect(
      el.shadowRoot!.querySelector("[data-item]")?.textContent?.replace(/\s+/g, " "),
    ).toContain("Marta Ruiz counted no hours. A newer change replaced this request.");
    expect(el.shadowRoot!.querySelector('[data-item="next"]')?.textContent).toContain("Approved");
  });

  it("terminal/disputed/proposed history stays visible without manager settlement buttons", async () => {
    const data = hoursDay();
    data.items = [
      dayRequest({ status: "disputed" }),
      dayRequest({ id: "other", status: "approved", selfApproved: true }),
      dayRequest({ id: "waiting", status: "waiting-worker" }),
    ];
    const { el } = await mount({ view: data });
    expect(el.shadowRoot!.textContent).toContain("Disputed — both versions stay on record");
    expect(el.shadowRoot!.textContent).toContain("Self-approved by an admin");
    expect(el.shadowRoot!.textContent).toContain("Waiting for you");
    expect(el.shadowRoot!.querySelector("[data-approve]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-decline]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("Finished the stock count");
  });

  it("a successful read can show no entries and still offer missing times", async () => {
    const data = hoursDay();
    data.record.entries = [];
    data.items = [];
    const { el } = await mount({ view: data });
    const message = el.shadowRoot!.querySelector(".empty-read-message")!;
    expect(message?.textContent).toBe("No recorded times on this date.");
    expect(getComputedStyle(message).textAlign).toBe("center");
    expect(button(el, "[data-fix-entry]").hasAttribute("disabled")).toBe(false);
  });

  it("loading/unknown day prevents writes, while a request refusal alone does not", async () => {
    const { el } = await mount({ reading: true });
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).toBeNull();
    el.reading = false;
    el.error = "Could not send the request";
    el.actionFailure = true;
    await el.updateComplete;
    expect(button(el, "[data-fix-entry]").hasAttribute("disabled")).toBe(false);
    expect(
      el.shadowRoot!.querySelector("wt-foot-button-bar > [slot=message][data-error][role=alert]")!
        .textContent,
    ).toBe("Could not send the request");
    const bar = el.shadowRoot!.querySelector("wt-foot-button-bar")!;
    expect(getComputedStyle(bar).getPropertyValue("--wt-foot-content-max-width")).not.toBe("");
    expect(el.shadowRoot!.querySelector(".first-read-notice")).toBeNull();
    el.busy = true;
    await el.updateComplete;
    expect(button(el, "[data-fix-entry]").hasAttribute("disabled")).toBe(true);
    el.dashboard = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.error).toBe(el.error);
  });

  it("a close announced by a field inside the dialog leaves it open", async () => {
    const { el } = await mount();
    const closes = watch(el, "attendance-day-close");
    el.shadowRoot!.querySelector("wt-top-bar")!.dispatchEvent(
      new CustomEvent("wt-close", { bubbles: true, composed: true }),
    );
    await el.updateComplete;
    expect(closes).toEqual([]);
    expect(el.open).toBe(true);
  });
  it("Cancel closes without a save and a detached control cannot send a fix", async () => {
    const { el } = await mount();
    const closes = watch(el, "attendance-day-close");
    const fixes = watch(el, "fix-entry");
    const fix = button(el, "[data-fix-entry]");
    const closed = new Promise((resolve) =>
      el.addEventListener("attendance-day-close", resolve, { once: true }),
    );
    await userEvent.click(
      el.shadowRoot!.querySelector("wt-top-bar")!.shadowRoot!.querySelector("wt-button")!,
    );
    await closed;
    expect(closes).toHaveLength(1);
    expect(fixes).toEqual([]);
    el.remove();
    fix.click();
    expect(fixes).toEqual([]);
  });
});

it.each([false, true])(
  "shows the pending request with its proposed time and no Fix my hours action (dashboard=%s)",
  async (dashboard) => {
    const { el } = await mount({
      dashboard,
      view: {
        ...hoursDay(),
        items: [dayRequest({ direction: "worker_request", status: "waiting-manager" })],
      },
    });
    expect(el.shadowRoot!.querySelector("[data-waiting]")?.textContent ?? "").toContain(
      "Waiting for a manager",
    );
    expect(el.shadowRoot!.querySelector("[data-waiting]")?.textContent).toMatch(
      /You asked to change your clock-out to/,
    );
    expect(el.shadowRoot!.querySelector("[data-waiting] time")?.textContent ?? "").toContain(
      "18:00",
    );
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).toBeNull();
  },
);
it("says when the request was sent on the 24-hour clock in the venue's time zone, in English", async () => {
  const item = dayRequest({ direction: "worker_request", status: "waiting-manager" });
  const { el } = await mount({
    locale: "en",
    view: {
      ...hoursDay(),
      items: [
        {
          ...item,
          history: item.history.map((entry) =>
            entry.entryId === "proposed-out"
              ? { ...entry, recordedAt: "2026-10-14T19:02:00.000Z" }
              : entry,
          ),
        },
      ],
    },
  });
  expect(el.shadowRoot!.querySelector("wt-top-bar")?.heading).toBe("Wed 14 Oct");
  expect(el.shadowRoot!.querySelector("[data-waiting] small")?.textContent).toBe(
    "Sent to the managers at 21:02.",
  );
});

it("names the chosen day in the dashboard's language while its hours load", async () => {
  const { el } = await mount({
    dashboard: true,
    locale: "es-ES",
    date: "2026-10-13",
    view: null,
    reading: true,
  });
  expect(el.shadowRoot!.querySelector("wt-dialog")?.heading).toBe("mar 13 oct");
});

it("uses the dashboard locale for recorded times, rota and Close", async () => {
  const data = hoursDay();
  const shift = {
    startsAt: "2026-10-14T07:00:00Z",
    endsAt: "2026-10-14T11:00:00Z",
    startsOffsetMinutes: 120,
    endsOffsetMinutes: 120,
  };
  const { el } = await mount({
    dashboard: true,
    locale: "es-ES",
    view: data,
    shifts: [
      shift,
      { ...shift, startsAt: "2026-10-14T21:00:00Z", endsAt: "2026-10-15T00:00:00Z" },
      { ...shift, startsAt: "2026-10-15T07:00:00Z", endsAt: "2026-10-15T11:00:00Z" },
    ],
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("[data-effective] dt")!.textContent).toBe(
    hoursViewSpanish["hours.entry_out"],
  );
  const rota = root.querySelector('[slot="breakdown"]')!;
  expect(rota.textContent).toContain(hoursViewSpanish["hours.rota_day"]);
  expect([...rota.querySelectorAll("time")].map((time) => time.textContent)).toEqual([
    "09:00",
    "13:00",
    "23:00",
    "02:00 (+1)",
  ]);
  expect(rota.textContent).toContain("09:00–13:00 · 23:00–02:00 (+1)");
  const closed = new Promise((resolve) =>
    el.addEventListener("attendance-day-close", resolve, { once: true }),
  );
  const close = root.querySelector(".dashboard-actions wt-button:last-child")!;
  expect(close.textContent).toContain(hoursViewSpanish["hours.day_close"]);
  await userEvent.click(close);
  await closed;
  expect(el.open).toBe(false);
});

it("opens Fix my hours for the selected day while a stale day is uneditable", async () => {
  const { el } = await mount();
  const fixes = watch(el, "fix-entry");
  const fix = button(el, "[data-fix-entry]");
  await userEvent.click(fix);
  expect(fixes).toHaveLength(1);
  el.date = "2026-10-15";
  fix.click();
  await el.updateComplete;
  expect(fixes).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("[data-fix-entry]")).toBeNull();
});

it.each([
  ["plain", null, "13:00–13:15"],
  ["corrected start", "break_start", "13:00–13:15 Break started: Corrected"],
  ["corrected end", "break_end", "13:00–13:15 Break ended: Corrected"],
] as const)("shows a compact %s break", async (_scenario, corrected, label) => {
  const view = hoursDay();
  const [base] = view.record.entries;
  view.record.entries = [
    {
      ...base!.entry,
      entryId: "break-start",
      entryKind: "break_start" as const,
      eventAt: "2026-10-14T11:00:00Z",
    },
    {
      ...base!.entry,
      entryId: "break-end",
      entryKind: "break_end" as const,
      eventAt: "2026-10-14T11:15:00Z",
    },
  ].map((entry) => ({
    ...base!,
    entry,
    author: { kind: "worker", personId: view.personId },
    corrected: entry.entryKind === corrected,
  }));
  const { el } = await mount({ view });
  const text = button(el, "[data-effective=break-start] dd").textContent;
  expect(text?.replace(/\s+/g, " ").trim()).toBe(label);
});

it("groups the break and shows the reason for a correction beside the affected time", async () => {
  const view = hoursDay();
  const [base] = view.record.entries;
  view.record.sessions = hoursView().record.sessions.map((session) => ({
    ...session,
    workDate: view.date,
    personId: view.personId,
    startedAt: "2026-10-14T07:00:00Z",
    endedAt: "2026-10-14T15:00:00Z",
  }));
  view.record.entries = [
    {
      ...base!,
      entry: { ...base!.entry, entryId: "start", entryKind: "in", eventAt: "2026-10-14T07:00:00Z" },
      author: { kind: "worker", personId: view.personId },
    },
    {
      ...base!,
      entry: {
        ...base!.entry,
        entryId: "break-start",
        entryKind: "break_start",
        eventAt: "2026-10-14T11:00:00Z",
      },
      author: { kind: "manager", personId: "known" },
      corrected: true,
    },
    {
      ...base!,
      entry: {
        ...base!.entry,
        entryId: "break-end",
        entryKind: "break_end",
        eventAt: "2026-10-14T11:15:00Z",
      },
      author: { kind: "manager", personId: "unknown" },
      selfApproved: true,
      disputed: true,
    },
  ];
  view.items = [
    dayRequest({
      status: "declined",
      changes: [
        { target: { entryId: "break-end" }, at: "2026-10-14T11:20:00Z", offsetMinutes: 120 },
      ],
      reason: "Break ended earlier",
    }),
  ];
  const { el } = await mount({
    view,
    dashboard: true,
    staff: [{ personId: "known", displayName: "Sam" }],
  });
  const root = el.shadowRoot!;
  expect(root.querySelector("wt-amount-block")!.textContent?.replace(/\s+/g, " ").trim()).toBe(
    "Worked 8 h",
  );
  expect(root.querySelector("[data-effective=start] dd")!.textContent).not.toContain("Added by");
  const breakRow = root.querySelector("[data-effective=break-start]")!;
  expect(breakRow.querySelector("dt")!.textContent).toBe("Break");
  expect([...breakRow.querySelectorAll("time")].map((time) => time.textContent)).toEqual([
    "13:00",
    "13:15",
  ]);
  expect(breakRow.textContent?.replace(/\s+/g, " ")).toContain(
    "13:00–13:15 Break started: Added by Sam · Corrected",
  );
  expect(breakRow.textContent).toContain("Added by Sam");
  expect(breakRow.textContent).toContain("Added by a manager");
  expect(breakRow.textContent).toContain("Corrected");
  expect(breakRow.textContent).toContain("Self-approved by an admin");
  expect(breakRow.textContent).toContain("Disputed");
  expect(breakRow.querySelector("[data-item]")!.textContent).toContain("Break ended earlier");
  expect(root.querySelector("[data-effective=break-end]")).toBeNull();
});

it("shows both times when the worker asked to add a missing shift", async () => {
  const view = hoursDay();
  view.items = [
    dayRequest({
      status: "waiting-manager",
      changes: [
        { target: { missingKind: "in" }, at: "2026-10-14T07:00:00Z", offsetMinutes: 120 },
        { target: { missingKind: "out" }, at: "2026-10-14T15:00:00Z", offsetMinutes: 120 },
      ],
    }),
  ];
  const { el } = await mount({ view });
  const pending = el.shadowRoot!.querySelector("[data-waiting]")!;
  expect(pending.textContent).toMatch(
    /You asked to add your clock-in at\s+09:00\s+· clock-out\s+17:00/,
  );
});

it.each([
  {
    dashboard: true,
    locale: "es-MX",
    message: "No se puede conectar con el servidor.",
  },
  { dashboard: false, locale: "en-GB", message: "Still waiting for the box…" },
])(
  "describes a first read that did not answer ($dashboard)",
  async ({ dashboard, locale, message }) => {
    const { el } = await mount({ dashboard, locale });
    vi.useFakeTimers();
    el.reading = true;
    await el.updateComplete;
    await vi.advanceTimersByTimeAsync(15_000);
    const role = dashboard ? "alert" : "status";
    if (dashboard) {
      const panel = el.shadowRoot!.querySelector<HTMLElement>("[data-first-read-failed]")!;
      expect(getComputedStyle(panel).position).toBe("relative");
      const body = el.shadowRoot!.querySelector(".body")!;
      expect(panel.getBoundingClientRect().width).toBeCloseTo(body.getBoundingClientRect().width);
      expect(el.shadowRoot!.querySelector(".first-content-read wt-placeholder")).toBeNull();
    }
    expect(
      el
        .shadowRoot!.querySelector(`[role=${role}][data-first-read-status]`)
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toBe(message);
    el.reading = false;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-first-read-status]")).toBeNull();
  },
);

async function at<T>(width: number, height: number, run: () => Promise<T>): Promise<T> {
  const size = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  try {
    return await run();
  } finally {
    await page.viewport(size.width, size.height);
  }
}

it("frames recorded times and the empty day alike on the dashboard", async () => {
  const { el } = await mount({ dashboard: true });
  const times = el.shadowRoot!.querySelector("dl")!;
  const style = getComputedStyle(times);
  expect(style.borderTopWidth).toBe("1px");
  expect(style.borderBottomWidth).toBe("1px");
  expect(style.borderTopLeftRadius).toBe(style.getPropertyValue("--wt-radius-lg").trim());
  expect(getComputedStyle(times.querySelector("[data-effective]")!).borderTopWidth).toBe("0px");

  const empty = hoursDay();
  empty.record.entries = [];
  el.view = empty;
  await el.updateComplete;
  const frame = el.shadowRoot!.querySelector(".empty-read-message")!.parentElement!;
  expect(getComputedStyle(frame).borderTopWidth).toBe("1px");
});

it("runs the till's top bar and foot edge to edge, its foot button at the form's width", async () => {
  await at(1024, 768, async () => {
    const { el } = await mount();
    const root = el.shadowRoot!;
    const header = root.querySelector('[slot="header"]')!.getBoundingClientRect();
    const foot = root.querySelector("wt-foot-button-bar")!.getBoundingClientRect();
    expect([header.left, header.width]).toEqual([0, 1024]);
    expect([foot.left, foot.width]).toEqual([0, 1024]);
    const fix = root.querySelector("[data-fix-entry]")!.getBoundingClientRect();
    expect([fix.left, fix.width]).toEqual([224, 576]);
  });
});

it("draws a request with no row of its own at the size of a row's note", async () => {
  const view = hoursDay();
  view.items = [
    dayRequest({ status: "declined", reason: "Not on the rota", declineReason: "Closed that day" }),
  ];
  const { el } = await mount({ view });
  const note = el.shadowRoot!.querySelector(".message > small[data-item]")!;
  expect(note.textContent).toContain("Not on the rota");
  expect(note.textContent).toContain("Closed that day");
  expect(note.textContent).toMatch(/“Not on the rota”\s*Declined ·\s+“Closed that day”/);
  expect(getComputedStyle(note).fontSize).toBe("14px");
});

function twoRows() {
  const view = hoursDay();
  const out = view.record.entries[0]!;
  const clockIn = {
    ...out,
    entry: { ...out.entry, entryId: "clock-in", entryKind: "in" as const },
    author: { kind: "worker" as const, personId: out.entry.personId },
  };
  clockIn.entry.eventAt = "2026-10-13T20:00:00.000Z";
  view.record.entries = [clockIn, out];
  return view;
}
function rowLook(el: HoursDayDialog) {
  const root = el.shadowRoot!;
  const rows = [...root.querySelectorAll<HTMLElement>("[data-effective]")];
  const row = getComputedStyle(rows[0]!);
  const note = getComputedStyle(rows[1]!.querySelector("small")!);
  return {
    time: getComputedStyle(rows[0]!.querySelector("time")!).fontSize,
    timeWeight: getComputedStyle(rows[0]!.querySelector("time")!).fontWeight,
    labelSize: getComputedStyle(rows[0]!.querySelector("dt")!).fontSize,
    labelMuted:
      getComputedStyle(rows[0]!.querySelector("dt")!).color === note.color &&
      note.color !== getComputedStyle(rows[0]!.querySelector("dd")!).color,
    padding: [row.paddingTop, row.paddingRight, row.paddingBottom, row.paddingLeft],
    labelColumn: row.gridTemplateColumns.split(" ")[0],
    noteSize: note.fontSize,
    noteGap: note.marginTop,
    lastLine: getComputedStyle(rows.at(-1)!).borderBottomWidth,
  };
}
function waitingChange() {
  const view = twoRows();
  view.items = [dayRequest({ direction: "worker_request", status: "waiting-manager" })];
  return view;
}

it("draws the till's day rows on a phone with 16 px times, grey labels, 14 × 20 rows and a line under the last", async () => {
  await at(390, 844, async () => {
    const { el } = await mount({ view: twoRows() });
    expect(rowLook(el)).toEqual({
      time: "16px",
      timeWeight: "600",
      labelSize: "14px",
      labelMuted: true,
      padding: ["14px", "20px", "14px", "20px"],
      labelColumn: "110px",
      noteSize: "14px",
      noteGap: "2px",
      lastLine: "1px",
    });
    const row = getComputedStyle(el.shadowRoot!.querySelector("[data-effective]")!);
    expect(parseFloat(row.lineHeight) / parseFloat(row.fontSize)).toBeCloseTo(1.45);
    const times = getComputedStyle(el.shadowRoot!.querySelector("dl")!);
    expect([times.borderTopWidth, times.borderLeftWidth, times.borderTopLeftRadius]).toEqual([
      "0px",
      "0px",
      "0px",
    ]);
    const panel = el.shadowRoot!.querySelector("wt-amount-block")!.getBoundingClientRect();
    expect([panel.left, panel.width]).toEqual([16, 390 - 32]);
  });
});

it("keeps the till's day rows unframed and full width up to 799 px and groups them in the column from 800 px", async () => {
  const look = (width: number) =>
    at(width, 768, async () => {
      const { el } = await mount({ view: twoRows() });
      const root = el.shadowRoot!;
      const panel = root.querySelector("wt-amount-block")!.getBoundingClientRect();
      const rows = root.querySelector("dl")!;
      const box = rows.getBoundingClientRect();
      const group = getComputedStyle(rows);
      const seen = {
        panel: [panel.left, panel.right],
        rows: [box.left, box.right],
        border: group.borderTopWidth,
        radius: group.borderTopLeftRadius,
        lastLine: rowLook(el).lastLine,
      };
      cleanup();
      return seen;
    });
  expect(await look(768)).toEqual({
    panel: [16, 752],
    rows: [0, 768],
    border: "0px",
    radius: "0px",
    lastLine: "1px",
  });
  expect(await look(799)).toEqual({
    panel: [16, 783],
    rows: [0, 799],
    border: "0px",
    radius: "0px",
    lastLine: "1px",
  });
  expect(await look(800)).toEqual({
    panel: [112, 688],
    rows: [112, 688],
    border: "1px",
    radius: "12px",
    lastLine: "0px",
  });
});

it("draws the till's day at 1024 as one rounded group as wide as the Worked panel", async () => {
  await at(1024, 768, async () => {
    const { el } = await mount({ view: twoRows() });
    const root = el.shadowRoot!;
    const panel = root.querySelector("wt-amount-block")!.getBoundingClientRect();
    const group = root.querySelector("dl")!;
    const box = group.getBoundingClientRect();
    expect([panel.left, panel.width]).toEqual([224, 576]);
    expect([box.left, box.width]).toEqual([224, 576]);
    const top = root.querySelector('[slot="header"]')!.getBoundingClientRect().bottom;
    expect([panel.top - top, box.top - panel.bottom]).toEqual([24, 16]);
    const style = getComputedStyle(group);
    expect([
      style.borderTopWidth,
      style.borderRightWidth,
      style.borderBottomWidth,
      style.borderLeftWidth,
    ]).toEqual(["1px", "1px", "1px", "1px"]);
    expect(style.borderTopLeftRadius).toBe("12px");
    expect(style.overflow).toBe("clip");
    const first = root.querySelector("[data-effective]")!.getBoundingClientRect();
    expect([first.left, first.top]).toEqual([box.left + 1, box.top + 1]);
    const rows = [...root.querySelectorAll("[data-effective]")].map((row) => getComputedStyle(row));
    expect(rows.map((row) => [row.borderTopWidth, row.borderBottomWidth])).toEqual([
      ["0px", "0px"],
      ["1px", "0px"],
    ]);
    expect(rowLook(el).padding).toEqual(["14px", "20px", "14px", "20px"]);
  });
});

it("draws a waiting change on the till at 1024 flush to the column, under rows set apart from the top bar", async () => {
  await at(1024, 768, async () => {
    const { el } = await mount({ view: waitingChange() });
    const root = el.shadowRoot!;
    expect(root.querySelector("wt-amount-block")).toBeNull();
    const top = root.querySelector('[slot="header"]')!.getBoundingClientRect().bottom;
    const group = root.querySelector("dl")!.getBoundingClientRect();
    const card = root.querySelector("[data-waiting]")!.getBoundingClientRect();
    expect([card.left, card.width]).toEqual([224, 576]);
    expect([group.top - top, card.top - group.bottom]).toEqual([24, 16]);
  });
});

it("draws no frame round a till day without times at 1024", async () => {
  await at(1024, 768, async () => {
    const view = hoursDay();
    view.record.entries = [];
    const { el } = await mount({ view });
    const style = getComputedStyle(el.shadowRoot!.querySelector(".times")!);
    expect([style.borderTopWidth, style.borderTopLeftRadius]).toEqual(["0px", "0px"]);
  });
});

it("keeps the dashboard's day rows as they were, at every width", async () => {
  for (const width of [414, 1024])
    await at(width, 768, async () => {
      const { el } = await mount({ dashboard: true, view: twoRows() });
      expect(rowLook(el)).toEqual({
        time: "14px",
        timeWeight: "600",
        labelSize: "14px",
        labelMuted: false,
        padding: ["12px", "16px", "12px", "16px"],
        labelColumn: "96px",
        noteSize: "14px",
        noteGap: "0px",
        lastLine: "0px",
      });
      const style = getComputedStyle(el.shadowRoot!.querySelector("dl")!);
      expect(style.borderTopLeftRadius).toBe(style.getPropertyValue("--wt-radius-lg").trim());
      cleanup();
    });
});

it("keeps the dashboard's Worked panel, waiting change and rows where they were, at every width", async () => {
  const margins = (style: CSSStyleDeclaration) => [
    style.marginTop,
    style.marginRight,
    style.marginBottom,
    style.marginLeft,
  ];
  for (const width of [414, 1024])
    await at(width, 768, async () => {
      const { el } = await mount({ dashboard: true, view: twoRows() });
      const panel = getComputedStyle(el.shadowRoot!.querySelector("wt-amount-block")!);
      expect(margins(panel)).toEqual(["12px", "0px", "12px", "0px"]);
      el.view = waitingChange();
      await el.updateComplete;
      const root = el.shadowRoot!;
      expect({
        card: margins(getComputedStyle(root.querySelector("[data-waiting]")!)),
        groupTop: getComputedStyle(root.querySelector("dl")!).marginTop,
        lineHeight: getComputedStyle(root.querySelector("[data-effective]")!).lineHeight,
      }).toEqual({ card: ["12px", "16px", "12px", "16px"], groupTop: "0px", lineHeight: "normal" });
      cleanup();
    });
});

it("lets the dashboard's day run wider than the till's column at 1024", async () => {
  await at(1024, 768, async () => {
    const view = twoRows();
    view.items = [dayRequest({ status: "declined", reason: "Not on the rota ".repeat(40) })];
    const { el } = await mount({ dashboard: true, view });
    const body = el.shadowRoot!.querySelector(".body")!.getBoundingClientRect();
    expect(body.width).toBeGreaterThan(576);
  });
});

it("sets the till's row label on the same line as its larger time", async () => {
  await at(390, 844, async () => {
    const { el } = await mount({ view: twoRows() });
    const row = el.shadowRoot!.querySelector("[data-effective]")!;
    const textBottom = (node: Node) => {
      const range = document.createRange();
      range.selectNodeContents(node);
      return range.getBoundingClientRect().bottom;
    };
    const label = textBottom(row.querySelector("dt")!);
    const time = textBottom(row.querySelector("dd time")!);
    expect(Math.abs(label - time)).toBeLessThanOrEqual(1);
  });
});

it.each([
  ["en", "My hours"],
  ["es-ES", "Mis horas"],
  ["ca-ES", "Enrere"],
  ["ca-ES-valencia", "Arrere"],
])("labels the till day's Back in %s as %s", async (locale, label) => {
  const { el } = await mount({ view: twoRows(), locale });
  const bar = el.shadowRoot!.querySelector("wt-top-bar") as HTMLElement & { backLabel: string };
  expect(bar.backLabel).toBe(label);
});

it("keeps day times at the menu size outside the till when body text grows", async () => {
  const { el } = await mount({ view: twoRows() });
  const root = el.closest<HTMLElement>("[data-wt-theme-root]")!;
  root.style.setProperty("--wt-font-size-md", "18px");
  root.style.setProperty("--wt-font-size-lg", "23px");
  expect(rowLook(el).time).toBe("16px");
});

it("with an address Fix my hours is a link that opens once by click, Enter or Space, and without one a button", async () => {
  const { el } = await mount({ dashboard: true, fixHref: "/my-hours/day/2026-10-14/edit/times" });
  const opened = watch(el, "fix-entry");
  const fix = button(el, "[data-fix-entry]");
  const link = () => fix.shadowRoot!.querySelector("a");
  expect(fix.hasAttribute("data-own-click")).toBe(true);
  await expectOpensAsLink(
    el,
    link,
    "/my-hours/day/2026-10-14/edit/times",
    opened,
    () => (el.busy = true),
  );
  expect(link()!.hasAttribute("href")).toBe(false);

  el.fixHref = undefined;
  await el.updateComplete;
  await vi.waitFor(() => expect(fix.shadowRoot!.querySelector("button")).not.toBeNull());
  expect(link()).toBeNull();
});

it("keeps the employee's note above Declined when the manager says nothing", async () => {
  const view = hoursDay();
  view.items = [dayRequest({ status: "declined", reason: "Worked later" })];
  const { el } = await mount({ view });
  const note = el.shadowRoot!.querySelector<HTMLElement>("[data-item]")!;
  expect(note.innerText.trim()).toBe("“Worked later”\nDeclined");
});

describe("manager's day", () => {
  const rota = {
    startsAt: "2026-10-13T22:00:00.000Z",
    endsAt: "2026-10-13T23:50:00.000Z",
    startsOffsetMinutes: 120,
    endsOffsetMinutes: 120,
  };
  const shift = {
    rota,
    startedAt: "2026-10-13T22:15:00.000Z",
    endedAt: "2026-10-13T23:30:00.000Z",
    plannedMinutes: 110,
    clockedMinutes: 75,
    differences: [
      { kind: "late" as const, minutes: 15 },
      { kind: "early" as const, minutes: 20 },
    ],
  };
  function managerDay() {
    const view = hoursDay();
    const out = view.record.entries[0]!;
    view.record.entries.unshift({
      ...out,
      entry: {
        ...out.entry,
        entryId: "arrival",
        entryKind: "in",
        sequenceNo: 1,
        eventAt: shift.startedAt,
      },
    });
    view.rotaShifts = [rota];
    return view;
  }
  it("names the person and puts each difference at its own time", async () => {
    const { el } = await mount({
      dashboard: true,
      view: managerDay(),
      manager: { name: "Marta Ruiz", shifts: [shift] },
    });
    const root = el.shadowRoot!;
    expect(root.querySelector("wt-dialog")!.heading).toContain("Marta Ruiz");
    expect(root.querySelector("wt-amount-block")!.textContent).toContain("00:00–01:50");
    expect(root.querySelector("[data-effective=arrival] wt-lozenge")?.textContent).toBe(
      "15 min late",
    );
    expect(root.querySelector("[data-effective=automatic-out] wt-lozenge")?.textContent).toBe(
      "Left 20 min early",
    );
    expect(root.querySelector("[data-fix-entry]")).toBeNull();
  });
  it("shows a manager who confirmed the automatic time and mutes approved differences", async () => {
    const view = managerDay();
    view.record.entries[1]!.confirmedByWorker = true;
    view.approval = { status: "approved", digest: "saved" };
    const { el } = await mount({
      dashboard: true,
      view,
      manager: { name: "Marta Ruiz", shifts: [shift] },
    });
    const row = el.shadowRoot!.querySelector("[data-effective=automatic-out]")!;
    expect(row.textContent).toContain("Added by Waitron: the last time Marta used a till");
    expect(row.textContent).toContain("Confirmed by the worker");
    expect(row.querySelector("wt-lozenge")?.tone).toBe("neutral");
  });
  it("keeps a zero-minute shift's shortfall under the total", async () => {
    const view = managerDay();
    view.record.entries[0]!.entry.eventAt = shift.endedAt;
    const { el } = await mount({
      dashboard: true,
      view,
      manager: {
        name: "Marta",
        shifts: [
          {
            ...shift,
            startedAt: shift.endedAt,
            clockedMinutes: 0,
            differences: [{ kind: "shorter", minutes: 110 }],
          },
        ],
      },
    });
    expect(el.shadowRoot!.querySelector("wt-amount-block wt-lozenge")?.textContent).toBe(
      "1 h 50 min shorter than the rota",
    );
    expect(el.shadowRoot!.querySelector(".times wt-lozenge")).toBeNull();
  });
  it.each([
    ["2026-10-13T21:15:00.000Z", "2026-10-13T23:30:00.000Z", "arrival"],
    ["2026-10-13T22:15:00.000Z", "2026-10-14T00:30:00.000Z", "automatic-out"],
  ])(
    "shows extra time on the end responsible for it from %s to %s",
    async (startedAt, endedAt, id) => {
      const view = managerDay();
      view.record.entries[0]!.entry.eventAt = startedAt;
      view.record.entries[1]!.entry.eventAt = endedAt;
      const { el } = await mount({
        dashboard: true,
        view,
        manager: {
          name: "Marta",
          shifts: [
            {
              ...shift,
              startedAt,
              endedAt,
              clockedMinutes: 135,
              differences: [{ kind: "longer", minutes: 25 }],
            },
          ],
        },
      });
      const marks = el.shadowRoot!.querySelectorAll(".times wt-lozenge");
      expect(marks).toHaveLength(1);
      expect(marks[0]!.closest("[data-effective]")?.getAttribute("data-effective")).toBe(id);
      expect(marks[0]!.textContent).toBe("25 min longer than the rota");
    },
  );
  it("distinguishes a missing clocking from a shift still running", async () => {
    const view = managerDay();
    view.record.entries = [];
    const { el } = await mount({
      dashboard: true,
      view,
      manager: {
        name: "Marta",
        shifts: [
          {
            ...shift,
            startedAt: null,
            endedAt: null,
            clockedMinutes: 0,
            differences: [{ kind: "no-show" }],
          },
        ],
      },
    });
    expect(el.shadowRoot!.querySelector(".times wt-lozenge")?.textContent).toBe("No-show");
    expect(el.shadowRoot!.querySelector(".times")?.textContent).toMatch(/Clocked.*Nothing/s);
    const running = managerDay();
    running.record.entries.pop();
    el.view = running;
    el.manager = { name: "Marta", shifts: [{ ...shift, endedAt: null, differences: [] }] };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-amount-block")!.textContent).toContain("Working now");
    expect(el.shadowRoot!.textContent).not.toContain("No-show");
  });
  it("keeps a second missed shift visible alongside recorded times", async () => {
    const view = managerDay();
    const later = { ...rota, startsAt: "2026-10-14T10:00:00Z", endsAt: "2026-10-14T11:50:00Z" };
    view.rotaShifts!.push(later);
    const { el } = await mount({
      dashboard: true,
      view,
      manager: {
        name: "Marta",
        shifts: [
          shift,
          {
            ...shift,
            rota: later,
            startedAt: null,
            endedAt: null,
            clockedMinutes: 0,
            differences: [{ kind: "no-show" }],
          },
        ],
      },
    });
    const marks = [...el.shadowRoot!.querySelectorAll(".times wt-lozenge")].map(
      (mark) => mark.textContent,
    );
    expect(marks).toEqual(["15 min late", "Left 20 min early", "No-show"]);
    const ranges = el.shadowRoot!.querySelectorAll('[slot="breakdown"] bdi');
    expect([...ranges].map((r) => getComputedStyle(r).whiteSpace)).toEqual(["nowrap", "nowrap"]);
  });
  it("keeps both disputed breaks with their reasons and drops settled versions", async () => {
    const view = managerDay();
    const pause = (minute: string) => [
      {
        target: { missingKind: "break_start" as const },
        at: "2026-10-14T17:" + minute + ":00Z",
        offsetMinutes: 120,
      },
      {
        target: { missingKind: "break_end" as const },
        at: "2026-10-14T18:15:00Z",
        offsetMinutes: 120,
      },
    ];
    const item = dayRequest({
      direction: "manager_proposal",
      status: "disputed",
      requestedByPersonId: "boss",
      changes: pause("45"),
      reason: "Kitchen closed",
      responseEntryIds: ["reply"],
      workerVersion: { changes: pause("55") },
    });
    item.history.push({
      ...item.history[1]!,
      entryId: "reply",
      correctionStatus: "disputed",
      correctionReason: "Last table",
    });
    view.items = [item, dayRequest({ status: "settled", reason: "Old time" })];
    const { el } = await mount({
      dashboard: true,
      view,
      staff: [{ personId: "boss", displayName: "Tom Reed" }],
      manager: { name: "Marta Ruiz", shifts: [shift] },
    });
    const waiting = el.shadowRoot!.querySelectorAll("[data-waiting]");
    expect(waiting).toHaveLength(1);
    expect(waiting[0]!.textContent).toMatch(
      /Tom proposed.*Break 19:45–20:15.*Kitchen closed.*Marta says.*Break 19:55–20:15.*Last table/s,
    );
    expect(waiting[0]!.textContent).not.toContain("Old time");
  });
  it("uses both complete versions of a dispute and names the signed-in proposer", async () => {
    const view = managerDay();
    const version = (end: string, minutes: number) => ({
      minutes: [minutes],
      times: [
        { kind: "in" as const, at: "2026-10-14T08:00:00Z", offsetMinutes: 120, automatic: false },
        {
          kind: "out" as const,
          at: "2026-10-14T" + end + ":00Z",
          offsetMinutes: 120,
          automatic: false,
        },
      ],
    });
    view.items = [
      dayRequest({
        status: "disputed",
        requestedByPersonId: "boss",
        changes: [{ target: { entryId: "lost" }, at: "2026-10-14T11:15:00Z", offsetMinutes: 120 }],
        comparison: {
          rota: [],
          clocked: version("10:00", 120),
          requested: version("11:00", 180),
          worker: version("11:30", 210),
        },
      }),
    ];
    const { el } = await mount({
      dashboard: true,
      view,
      manager: { name: "Marta Ruiz", viewerId: "boss", shifts: [shift] },
    });
    expect(el.shadowRoot!.querySelector("[data-waiting]")!.textContent).toMatch(
      /Disputed.*You proposed.*10:00–13:00 · 3 h.*Marta says.*10:00–13:30 · 3 h 30 min/s,
    );
    expect(el.shadowRoot!.querySelector("[data-waiting]")!.textContent).toContain("13:15");
    expect(getComputedStyle(el.shadowRoot!.querySelector(".hours-value")!).whiteSpace).toBe(
      "nowrap",
    );
  });
  it("names the worker on a request and keeps a proposal waiting for their reply distinct", async () => {
    const view = managerDay();
    view.items = [
      dayRequest({ direction: "worker_request", status: "waiting-manager", reason: "Stayed late" }),
      dayRequest({
        direction: "manager_proposal",
        status: "waiting-worker",
        reason: "Forgot to leave",
      }),
    ];
    const { el } = await mount({
      dashboard: true,
      view,
      manager: { name: "Marta Ruiz", shifts: [shift] },
    });
    const cards = [...el.shadowRoot!.querySelectorAll("[data-waiting]")];
    expect(cards[0]?.textContent).toMatch(
      /Waiting for approval.*Marta asks for.*18:00.*Stayed late/s,
    );
    expect(cards[1]?.textContent).toMatch(/Waiting for Marta.*18:00.*Forgot to leave/s);
    expect(
      parseFloat(
        getComputedStyle(cards[0]!.querySelector("section p:last-child")!).marginBlockStart,
      ),
    ).toBeGreaterThan(0);
  });
  it("keeps Worked above the manager request and History after the times, hiding actions during a new read", async () => {
    const view = managerDay();
    view.items = [dayRequest({ status: "waiting-manager" })];
    const { el } = await mount({
      dashboard: true,
      view,
      manager: {
        name: "Marta",
        shifts: [shift],
        history: html`<wt-disclosure heading="History"></wt-disclosure>`,
        actions: html`<wt-button href="/time-corrections">Go to Approvals</wt-button>`,
      },
    });
    const root = el.shadowRoot!;
    expect(
      [...root.querySelectorAll("wt-amount-block,article,.times,wt-disclosure")].map(
        (e) => e.localName,
      ),
    ).toEqual(["wt-amount-block", "article", "dl", "wt-disclosure"]);
    expect(root.querySelector("article")?.textContent).toContain("Waiting for approval");
    expect(root.querySelector("wt-form-actions wt-button[href]")?.textContent).toBe(
      "Go to Approvals",
    );
    el.reading = true;
    await el.updateComplete;
    expect(root.querySelector("article,wt-disclosure,wt-button[href]")).toBeNull();
    expect(root.querySelector("wt-button[slot=cancel]")?.textContent?.trim()).toBe("Close");
  });
});

it("names the manager and withdrawn times without showing the reason", async () => {
  const view = hoursDay();
  view.items = [
    dayRequest({
      direction: "manager_proposal",
      status: "withdrawn",
      reason: "Late finish",
      requestedByName: "Marta Ruiz",
      date: "2026-10-13",
      changes: [
        { target: { missingKind: "in" }, at: "2026-10-13T08:00:00Z", offsetMinutes: 120 },
        { target: { missingKind: "out" }, at: "2026-10-13T17:00:00Z", offsetMinutes: 120 },
      ],
    }),
  ];
  const { el } = await mount({ view });
  expect(el.shadowRoot!.querySelector("[data-item]")?.textContent?.trim()).toBe(
    "Marta withdrew a change to 10:00–19:00.",
  );
});

it("shows the proposed times once while waiting for you without counting them as worked", async () => {
  const view = hoursDay();
  view.record.entries = [];
  view.record.sessions = [];
  view.items = [
    dayRequest({
      direction: "manager_proposal",
      status: "waiting-worker",
      reason: "Late finish",
      changes: [
        { target: { missingKind: "in" }, at: "2026-10-14T08:00:00Z", offsetMinutes: 120 },
        { target: { missingKind: "out" }, at: "2026-10-14T17:00:00Z", offsetMinutes: 120 },
      ],
    }),
  ];
  const { el } = await mount({ view, dashboard: true });
  const text = el.shadowRoot!.textContent!;
  expect(text).toContain("Waiting for you");
  expect(text).toContain("19:00\u00a0· “Late finish”");
  expect(text).toContain("0 min");
  expect(text.match(/10:00–19:00/g)).toEqual(["10:00–19:00"]);
});

it("distinguishes a proposed break from a second shift and shows the proposal once", async () => {
  const view = hoursDay();
  const first = view.record.entries[0]!;
  const last = {
    ...first,
    entry: {
      ...first.entry,
      entryId: "out",
      entryKind: "out" as const,
      eventAt: "2026-10-14T16:00:00Z",
    },
  };
  first.entry.entryKind = "in";
  view.record.entries.push(last);
  view.items = [
    dayRequest({
      direction: "manager_proposal",
      status: "waiting-worker",
      history: [first.entry, last.entry],
      changes: [
        {
          target: { entryId: first.entry.entryId },
          at: "2026-10-14T08:00:00Z",
          offsetMinutes: 120,
        },
        { target: { missingKind: "break_start" }, at: "2026-10-14T10:00:00Z", offsetMinutes: 120 },
        { target: { missingKind: "break_end" }, at: "2026-10-14T10:30:00Z", offsetMinutes: 120 },
        { target: { entryId: last.entry.entryId }, at: "2026-10-14T17:00:00Z", offsetMinutes: 120 },
      ],
    }),
  ];
  const { el } = await mount({ view, dashboard: true });
  const text = el.shadowRoot!.textContent!;
  expect(text.match(/Waiting for you/g)).toEqual(["Waiting for you"]);
  expect(text).toMatch(
    /10:00.*Break\sstart\u00a012:00.*Break\send\u00a012:30.*Clock-out\u00a019:00/s,
  );
});
