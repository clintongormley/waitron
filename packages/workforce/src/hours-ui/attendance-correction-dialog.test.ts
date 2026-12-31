import { EMPTY_REQUIRED } from "@waitron/ui";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, host } from "@waitron/ui/src/test-helpers.js";
import { dayRequest, hoursDay, hoursView } from "../../test/hours-view-fixtures.js";
import {
  field,
  fill,
  mountDialog,
  save,
  watch,
} from "../../test/attendance-correction-dialog-helpers.js";
import type { AttendanceChange } from "../attendance-contract.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";
import { hoursViewEnglish, hoursViewSpanish } from "./strings.js";

afterEach(cleanup);
const original: AttendanceChange = {
  target: { entryId: "original-out" },
  at: "2026-10-13T23:30:00.000Z",
  offsetMinutes: 120,
};
const missing: AttendanceChange[] = [
  { target: { missingKind: "in" }, at: "", offsetMinutes: 0 },
  { target: { missingKind: "out" }, at: "", offsetMinutes: 0 },
];
async function mount(props: Partial<AttendanceCorrectionDialog> = {}) {
  return { el: await mountDialog({ initialChanges: [original], ...props }), host };
}

function dayWithShifts(seconds = "00") {
  const day = { ...hoursDay(), date: "2026-01-05" };
  const sample = hoursView().record.sessions[0]!;
  const row = day.record.entries[0]!;
  const date = (time: string) => `2026-01-05T${time}:${time === "17:00" ? seconds : "00"}.000Z`;
  const spans = [
    ["08:00", "11:00"],
    ["13:00", "17:00"],
  ] as const;
  day.record.sessions = spans.map(([start, end]) => ({
    ...sample,
    startedAt: date(start),
    endedAt: date(end),
    workDate: day.date,
  }));
  day.record.entries = spans.flat().map((time, index) => ({
    ...row,
    entry: {
      ...row.entry,
      entryId: `time-${index}`,
      entryKind: index % 2 ? "out" : "in",
      eventAt: date(time),
      recordedAt: date(time),
      sequenceNo: index + 1,
      offsetMinutes: 60,
    },
  }));
  return day;
}

it("keeps the managers' own time rows, unchanged by the till-use window's styles", async () => {
  const { el } = await mount({ managerDay: { name: "Javier", view: dayWithShifts() } });
  const style = getComputedStyle(el.shadowRoot!.querySelector(".time-row")!);
  const [first, second] = style.gridTemplateColumns.split(" ");
  expect({
    equalColumns: first === second,
    padding: style.padding,
    line: style.borderTopWidth,
    fill: style.backgroundColor,
  }).toEqual({ equalColumns: true, padding: "0px", line: "0px", fill: "rgba(0, 0, 0, 0)" });
});

it("thickens the manager's reason border on keyboard focus without moving the field", async () => {
  const { el } = await mount({ managerDay: { name: "Javier", view: dayWithShifts() } });
  host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
  const root = field(el, "attendanceReason").shadowRoot!;
  const box = root.querySelector('[part="field"]')!;
  const height = box.getBoundingClientRect().height;
  expect(getComputedStyle(box).borderBottomWidth).toBe("1px");
  await userEvent.click(page.elementLocator(root.querySelector("textarea")!));
  await userEvent.keyboard("{Home}");
  const style = getComputedStyle(box);
  expect(style.borderBottomColor).toBe("rgb(1, 2, 3)");
  expect(getComputedStyle(box, "::after").borderBottomWidth).toBe("2px");
  expect(style.outlineStyle).toBe("none");
  expect(box.getBoundingClientRect().height).toBe(height);
});

it("keeps an added break inside its shift and dates a new overnight shift before sending", async () => {
  const { el } = await mount({ managerDay: { name: "Javier", view: dayWithShifts() } });
  const sent = watch(el);
  const shift = (number: number) =>
    page.getByRole("group", { name: `Shift ${number}`, exact: true });
  const addBreak = shift(1).getByRole("button", { name: "Add a break" });
  await addBreak.click();
  await addBreak.click();
  await shift(1).getByRole("button", { name: "Remove added break" }).last().click();
  expect(el.shadowRoot!.querySelector(".time-note")?.textContent ?? "").not.toContain("Worked");
  expect(el.shadowRoot!.querySelector(".spoken-total")!.textContent).toBe("");
  const edit = async (control: string, value: string) => {
    field(el, control).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true }),
    );
    await el.updateComplete;
  };
  const error = (name: string) => field(el, name) as HTMLElementTagNameMap["wt-input"];
  await edit("attendanceTime1", "10:45");
  await edit("attendanceTime2", "10:30");
  await fill(el, "attendanceReason", "Add the missed break and closing shift");
  await userEvent.click(save(el));
  expect(error("attendanceTime2").error).toBe("The break must end after it starts.");
  expect(el.shadowRoot!.textContent).not.toContain("to see the new total");
  expect(el.shadowRoot!.querySelector(".spoken-total")!.textContent).toBe("");
  await edit("attendanceTime1", "08:30");
  expect(error("attendanceTime1").error).toBe("The break must be inside its shift.");
  await edit("attendanceTime1", "10:15");
  await page.getByRole("button", { name: "Add a shift" }).click();
  await shift(3).getByRole("button", { name: "Remove added shift" }).click();
  await expect.element(shift(3)).not.toBeInTheDocument();
  await page.getByRole("button", { name: "Add a shift" }).click();
  await edit("attendanceTime6", "15:00");
  await edit("attendanceTime7", "16:00");
  expect(error("attendanceTime6").error).toBe("This shift overlaps another shift.");
  await edit("attendanceDate6", "2026-01-06");
  expect(error("attendanceDate6").error).toBe("This clock-in isn't on the work date.");
  await edit("attendanceDate6", "2026-01-05");
  await edit("attendanceTime6", "21:00");
  await edit("attendanceTime7", "00:45");
  expect(error("attendanceDate7").value).toBe("2026-01-06");
  await edit("attendanceDate7", "2026-01-05");
  expect(error("attendanceTime7").error).toContain("The end must be after the start");
  await edit("attendanceDate7", "2026-01-07");
  expect(error("attendanceDate7").error).toBe("This time isn't on the work date or the day after.");
  expect(sent).toEqual([]);
  await edit("attendanceDate7", "2026-01-06");
  await userEvent.click(save(el));
  expect(sent.map((event) => event.detail.changes)).toEqual([
    [
      { target: { missingKind: "break_start" }, at: "2026-01-05T09:15:00.000Z", offsetMinutes: 60 },
      { target: { missingKind: "break_end" }, at: "2026-01-05T09:30:00.000Z", offsetMinutes: 60 },
      { target: { missingKind: "in" }, at: "2026-01-05T20:00:00.000Z", offsetMinutes: 60 },
      { target: { missingKind: "out" }, at: "2026-01-05T23:45:00.000Z", offsetMinutes: 60 },
    ],
  ]);
});

it.each(["worker_request", "manager_proposal"] as const)(
  "keeps the recorded and worker's times beside a manager's prefilled proposal after %s",
  async (direction) => {
    const change = {
      target: { entryId: "time-3" },
      at: "2026-01-05T17:30:00.000Z",
      offsetMinutes: 60,
    };
    const item = dayRequest(
      direction === "worker_request"
        ? { changes: [change] }
        : {
            direction,
            status: "disputed",
            changes: [{ ...change, at: "2026-01-05T18:00:00.000Z" }],
            workerVersion: { changes: [change] },
          },
    );
    const { el } = await mount({ managerDay: { name: "Javier", view: dayWithShifts(), item } });
    const root = el.shadowRoot!;
    expect(root.querySelector("[data-requested-time] .time-note")!.textContent).toContain("18:00");
    expect(root.querySelector("[data-requested-time] .time-note")!.textContent).toContain("18:30");
    const sent = watch(el);
    await fill(el, "attendanceReason", "Confirmed the closing time");
    await userEvent.click(save(el));
    expect(sent.map((event) => event.detail.changes)).toEqual([[change]]);
  },
);

it.each([
  ["en-GB", hoursViewEnglish],
  ["es-ES", hoursViewSpanish],
] as const)("shows and announces zero worked minutes in %s", async (locale, words) => {
  const view = hoursDay();
  const item = dayRequest({
    direction: "worker_request",
    changes: [
      { target: { entryId: "automatic-out" }, at: "2026-10-14T16:00:00.000Z", offsetMinutes: 120 },
    ],
  });
  const { el } = await mount({ locale, managerDay: { name: "Javier", view, item } });
  const duration = new Intl.NumberFormat(locale, {
    style: "unit",
    unit: "minute",
    unitDisplay: "long",
  }).format(0);
  const expected = words["hours.worked_would_be"].replace("{time}", duration);
  const root = el.shadowRoot!;
  expect.soft(root.querySelector("p span[aria-hidden=true]")?.textContent).toBe(expected);
  expect.soft(root.querySelector(".spoken-total")?.textContent).toBe(expected);
});

it("leaves out a clock-out that ends the shift of the day before", async () => {
  const { el } = await mount({ workerDay: hoursDay(), initialChanges: [] });
  expect(
    [...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>("wt-input")].map(
      ({ label, value }) => [label, value],
    ),
  ).toEqual([
    ["Clocked in", ""],
    ["Clocked out", ""],
  ]);
});

describe("a dispute's note names both versions", () => {
  const proposal = (workerAt: string) =>
    dayRequest({
      direction: "manager_proposal",
      status: "disputed",
      changes: [
        { target: { entryId: "time-3" }, at: "2026-01-05T18:00:00.000Z", offsetMinutes: 60 },
      ],
      workerVersion: {
        changes: [{ target: { entryId: "time-3" }, at: workerAt, offsetMinutes: 60 }],
      },
    });
  const note = (el: AttendanceCorrectionDialog) =>
    el
      .shadowRoot!.querySelector("[data-requested-time] .time-note")!
      .textContent!.replace(/\s+/g, " ");

  it.each([
    ["en-GB", hoursViewEnglish],
    ["es-ES", hoursViewSpanish],
  ] as const)(
    "in %s, says what the manager proposed and what the worker says",
    async (locale, words) => {
      const { el } = await mount({
        locale,
        managerDay: {
          name: "Javier",
          view: dayWithShifts(),
          item: proposal("2026-01-05T17:00:00.000Z"),
        },
      });
      const proposed = words["hours.you_proposed"].replace("{time}", "19:00");
      const says = words["hours.worker_says"]
        .replace("{displayName}", "Javier")
        .replace("{time}", "18:00");
      expect(note(el).trim()).toMatch(
        new RegExp(`^${proposed} · ${says} ${words["hours.worked_would_be"].split("{time}")[0]}`),
      );
    },
  );

  it("keeps Waitron's time when the worker says another", async () => {
    const { el } = await mount({
      managerDay: {
        name: "Javier",
        view: dayWithShifts(),
        item: proposal("2026-01-05T17:30:00.000Z"),
      },
    });
    expect(note(el)).toContain("Waitron: 18:00 · You proposed 19:00 · Javier says 18:30.");
  });
});

const clockOutOntoNextIn = {
  target: { entryId: "time-1" },
  at: "2026-01-05T13:00:00.000Z",
  offsetMinutes: 60,
};
it.each([
  { what: "a clock-out at the next clock-in", typed: { 1: "14:00" } },
  {
    what: "a clock-out the worker asked to move to the next clock-in",
    item: dayRequest({ direction: "worker_request", changes: [clockOutOntoNextIn] }),
  },
  {
    what: "an added shift up to a moved clock-in",
    add: "Add a shift",
    typed: { 2: "13:30", 4: "12:30", 5: "13:30" },
  },
  {
    what: "an added break up to a moved clock-out",
    add: "Add a break",
    typed: { 1: "11:00", 2: "11:30", 3: "11:30" },
    message: "The break must be inside its shift.",
  },
])(
  "refuses $what in the managers' window",
  async ({ item, add, typed = {}, message = "This shift overlaps another shift." }) => {
    const { el } = await mount({ managerDay: { name: "Javier", view: dayWithShifts(), item } });
    const sent = watch(el);
    if (add) await page.getByRole("button", { name: add }).first().click();
    for (const [index, value] of Object.entries(typed))
      await fill(el, `attendanceTime${index}`, value);
    await fill(el, "attendanceReason", "Touching times");
    await userEvent.click(save(el));
    const marked = field(el, "attendanceTime2") as HTMLElementTagNameMap["wt-input"];
    expect([marked.error, sent]).toEqual([message, []]);
  },
);

it("marks a blank added shift's empty fields and sends nothing when Save is pressed", async () => {
  const { el } = await mount({ managerDay: { name: "Javier", view: dayWithShifts() } });
  const sent = watch(el);
  await page.getByRole("button", { name: "Add a shift" }).click();
  expect(save(el).hasAttribute("disabled")).toBe(false);
  await userEvent.click(save(el));
  const error = (name: string) =>
    (field(el, name) as HTMLElementTagNameMap["wt-input" | "wt-textarea"]).error;
  expect([error("attendanceTime4"), error("attendanceTime5"), error("attendanceReason")]).toEqual([
    EMPTY_REQUIRED,
    EMPTY_REQUIRED,
    EMPTY_REQUIRED,
  ]);
  for (const name of ["attendanceTime4", "attendanceTime5", "attendanceReason"]) {
    const root = field(el, name).shadowRoot!;
    expect(root.querySelector("input, textarea")!.getAttribute("aria-invalid")).toBe("true");
    expect(root.querySelector("[part=error]")).toBeNull();
  }
  expect([error("attendanceDate4"), error("attendanceDate5")]).toEqual(["", ""]);
  expect(el.shadowRoot!.textContent).not.toContain("Worked would be");
  expect(sent).toEqual([]);
  const reason = field(el, "attendanceReason").shadowRoot!;
  const why = field(el, "attendanceReason").previousElementSibling!;
  expect
    .soft(getComputedStyle(reason.querySelector("[part=field]")!).borderColor)
    .toBe(getComputedStyle(why.querySelector("strong")!).color);
  const time = field(el, "attendanceTime4");
  time.focus();
  await userEvent.keyboard("1");
  const native = time.shadowRoot!.querySelector("input")!;
  expect(native.validity.badInput).toBe(true);
  const text = () => time.shadowRoot!.querySelector("[part=error]")?.textContent;
  expect.soft(text()).toBe("Enter a valid time.");
  await userEvent.keyboard("{Backspace}");
  expect(native.validity.badInput).toBe(false);
  await expect.poll(text).toBeUndefined();
  const control = reason.querySelector("textarea")!;
  await userEvent.click(page.elementLocator(control));
  await userEvent.keyboard("{Home}");
  expect(control.matches(":focus-visible")).toBe(true);
  expect(getComputedStyle(reason.querySelector('[part="field"]')!).outlineStyle).toBe("solid");
});

it.each([
  [true, "centres"],
  [false, "keeps the till's"],
])("at 1440 px wide, dashboard=%s %s form and Save column", async (dashboard) => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1440, 900);
  try {
    const { el } = await mount({
      dashboard,
      managerDay: { name: "Javier", view: dayWithShifts() },
    });
    const fields = el.shadowRoot!.querySelector(".manager-fields")!.getBoundingClientRect();
    const saveBox = save(el).getBoundingClientRect();
    const middle = (box: DOMRect) => box.left + box.width / 2;
    if (dashboard) {
      expect(Math.abs(middle(fields) - window.innerWidth / 2)).toBeLessThan(2);
      expect(Math.abs(middle(saveBox) - middle(fields))).toBeLessThan(2);
    } else {
      expect(fields.left).toBeLessThan(2);
    }
  } finally {
    await page.viewport(previous.width, previous.height);
  }
});

it("shows every time of a full day with its breaks and sends only the changed break end", async () => {
  const day = dayWithShifts();
  const row = day.record.entries[0]!;
  for (const [kind, time] of [
    ["break_start", "10:00"],
    ["break_end", "10:15"],
  ] as const) {
    day.record.entries.push({
      ...row,
      entry: {
        ...row.entry,
        entryId: kind,
        entryKind: kind,
        eventAt: `2026-01-05T${time}:00.000Z`,
        sequenceNo: day.record.entries.length + 1,
      },
    });
  }
  const { el } = await mount({ workerDay: day, initialChanges: [] });
  const times = [
    ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]'),
  ];
  expect(times.map(({ label, value }) => `${label} · ${value}`)).toEqual([
    "Clocked in · 09:00",
    "Break start · 11:00",
    "Break end · 11:15",
    "Clocked out · 12:00",
    "Clocked in · 14:00",
    "Clocked out · 18:00",
  ]);
  const sent = watch(el);
  await fill(el, "attendanceReason", "Back ten minutes later");
  expect(save(el).hasAttribute("disabled")).toBe(true);
  await fill(el, "attendanceTime2", "11:25");
  await userEvent.click(save(el));
  expect(sent.map((event) => event.detail.changes)).toEqual([
    [{ target: { entryId: "break_end" }, at: "2026-01-05T10:25:00.000Z", offsetMinutes: 60 }],
  ]);
});

it("lets Change keep the requested previous evening when editing the finish", async () => {
  const view = dayWithShifts();
  view.record.sessions = [];
  view.record.entries = [];
  const item = dayRequest({
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-04T22:50:00.000Z", offsetMinutes: 60 },
      { target: { missingKind: "out" }, at: "2026-01-05T02:00:00.000Z", offsetMinutes: 60 },
    ],
  });
  const { el } = await mount({ managerDay: { name: "Javier", view, item } });
  const sent = watch(el);
  await fill(el, "attendanceReason", "Later finish");
  await fill(el, "attendanceTime1", "03:30");
  expect(el.shadowRoot!.querySelector(".spoken-total")?.textContent).toBe(
    "Worked would be 3 hours and 40 minutes.",
  );
  await userEvent.click(save(el));
  expect(sent[0]?.detail.changes).toEqual([
    item.changes[0],
    { ...item.changes[1], at: "2026-01-05T02:30:00.000Z" },
  ]);
});

it("keeps an unfinished clock-in alongside the worker's requested missing clock-out", async () => {
  const view = dayWithShifts();
  view.record.sessions = [];
  view.record.entries = view.record.entries.slice(0, 1);
  const change = {
    target: { missingKind: "out" as const },
    at: "2026-01-05T11:00:00.000Z",
    offsetMinutes: 60,
  };
  const item = dayRequest({ changes: [change] });
  const { el } = await mount({ managerDay: { name: "Javier", view, item } });
  const times =
    el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]');
  expect([...times].map(({ value }) => value)).toEqual(["09:00", "12:00"]);
  const sent = watch(el);
  await fill(el, "attendanceReason", "Confirmed the missing clock-out");
  await userEvent.click(save(el));
  expect(sent.map((event) => event.detail.changes)).toEqual([[change]]);
});

it("uses the trading-day date under the worker’s window title", async () => {
  const { el } = await mount({ workerDay: dayWithShifts(), initialChanges: [], locale: "en-GB" });
  expect(el.shadowRoot!.querySelector("wt-dialog")?.description).toBe("Mon 5 Jan");
});

it("uses the trading-day date in the manager’s correction heading", async () => {
  const { el } = await mount({
    dashboard: true,
    managerDay: { name: "Javier", view: dayWithShifts() },
  });
  expect(el.shadowRoot!.querySelector("wt-top-bar")?.heading).toBe("Javier · Mon 5 Jan");
});

it("keeps an amended overnight clock-out on the day after the shift starts", async () => {
  const day = dayWithShifts();
  const end = "2026-01-05T22:30:00.000Z";
  day.record.entries[3]!.entry.eventAt = end;
  day.record.sessions[1]!.endedAt = end;
  const { el } = await mount({ workerDay: day, initialChanges: [] });
  const sent = watch(el);
  await fill(el, "attendanceTime3", "00:45");
  expect(el.shadowRoot!.querySelector('wt-input[type="date"]')).toBeNull();
  const time = field(el, "attendanceTime3") as HTMLElementTagNameMap["wt-input"];
  expect(time.helpText).toBe("Tue 6 Jan");
  expect(el.shadowRoot!.querySelector(".preview")!.textContent).toBe(
    "Worked would be 13 hours and 45 minutes.",
  );
  await fill(el, "attendanceReason", "Finished after midnight");
  await userEvent.click(save(el));
  expect(sent.map((event) => event.detail.changes)).toEqual([
    [{ target: { entryId: "time-3" }, at: "2026-01-05T23:45:00.000Z", offsetMinutes: 60 }],
  ]);
});

it("lets a manager move the clock-out of a recorded overnight shift and sends only that time", async () => {
  const view = dayWithShifts();
  const [start, end] = ["2026-01-05T20:00:00.000Z", "2026-01-05T23:30:00.000Z"];
  view.record.entries[2]!.entry.eventAt = start;
  view.record.entries[3]!.entry.eventAt = end;
  view.record.sessions[1] = { ...view.record.sessions[1]!, startedAt: start, endedAt: end };
  const { el } = await mount({ managerDay: { name: "Javier", view } });
  const date = field(el, "attendanceDate3") as HTMLElementTagNameMap["wt-input"];
  expect(date.value).toBe("2026-01-06");
  expect((field(el, "attendanceTime3") as HTMLElementTagNameMap["wt-input"]).value).toBe("00:30");
  const sent = watch(el);
  await fill(el, "attendanceTime3", "01:15");
  expect(date.value).toBe("2026-01-06");
  await fill(el, "attendanceReason", "Closed after midnight");
  await userEvent.click(save(el));
  expect(sent.map((event) => event.detail.changes)).toEqual([
    [{ target: { entryId: "time-3" }, at: "2026-01-06T00:15:00.000Z", offsetMinutes: 60 }],
  ]);
});

it("shows a manager the worker's requested after-midnight break of a shift still open and counts it in the worked time", async () => {
  const view = dayWithShifts();
  view.record.sessions = [];
  view.record.entries = view.record.entries.slice(0, 1);
  const clockIn = view.record.entries[0]!.entry;
  clockIn.eventAt = "2026-01-05T19:00:00.000Z";
  view.clockOutPreviewEntries = (
    [
      ["break_start", "2026-01-05T23:30:00.000Z"],
      ["break_end", "2026-01-06T00:00:00.000Z"],
    ] as const
  ).map(([entryKind, eventAt], index) => ({
    ...clockIn,
    entryId: entryKind,
    entryKind,
    eventAt,
    recordedAt: eventAt,
    sequenceNo: index + 2,
  }));
  const changes: AttendanceChange[] = [
    { target: { entryId: clockIn.entryId }, at: "2026-01-05T18:50:00.000Z", offsetMinutes: 60 },
    { target: { entryId: "break_start" }, at: "2026-01-05T23:40:00.000Z", offsetMinutes: 60 },
    { target: { missingKind: "out" }, at: "2026-01-06T01:00:00.000Z", offsetMinutes: 60 },
  ];
  const item = dayRequest({ changes, date: "2026-01-05" });
  const { el } = await mount({ managerDay: { name: "Javier", view, item } });
  const times =
    el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]');
  expect([...times].map(({ label, value }) => `${label} · ${value}`)).toEqual([
    "Clocked in · 19:50",
    "Break started (+1) · 00:40",
    "Break ended (+1) · 01:00",
    "Clocked out (+1) · 02:00",
  ]);
  expect(el.shadowRoot!.querySelector("p span[aria-hidden=true]")!.textContent).toBe(
    "Worked would be 5 hours and 50 minutes.",
  );
  const sent = watch(el);
  await fill(el, "attendanceReason", "As the worker asked");
  await userEvent.click(save(el));
  expect(sent.map((event) => event.detail.changes)).toEqual([changes]);
});

describe("a manager's direct edit of an unfinished shift", () => {
  function openShift(finished: boolean) {
    const view = dayWithShifts();
    view.record.entries = view.record.entries.slice(0, finished ? 3 : 1);
    view.record.sessions = finished ? view.record.sessions.slice(0, 1) : [];
    return view;
  }
  const times = (el: AttendanceCorrectionDialog) =>
    [
      ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>(
        'wt-input[type="time"]',
      ),
    ].map(({ value }) => value);

  it("shows the clock-in with a blank clock-out and sends only the filled clock-out", async () => {
    const { el } = await mount({ managerDay: { name: "Javier", view: openShift(false) } });
    await expect
      .element(page.getByRole("group", { name: "Shift 1", exact: true }))
      .toBeInTheDocument();
    expect(el.shadowRoot!.querySelectorAll("fieldset.shift")).toHaveLength(1);
    expect(times(el)).toEqual(["09:00", ""]);
    expect((field(el, "attendanceTime1") as HTMLElementTagNameMap["wt-input"]).label).toBe(
      "Clocked out",
    );
    const date = () => (field(el, "attendanceDate1") as HTMLElementTagNameMap["wt-input"]).value;
    expect(date()).toBe("2026-01-05");
    await fill(el, "attendanceTime1", "01:30");
    expect(date()).toBe("2026-01-06");
    const sent = watch(el);
    await fill(el, "attendanceTime1", "17:00");
    await fill(el, "attendanceReason", "Forgot to clock out");
    await userEvent.click(save(el));
    expect(sent.map((event) => event.detail.changes)).toEqual([
      [{ target: { missingKind: "out" }, at: "2026-01-05T16:00:00.000Z", offsetMinutes: 60 }],
    ]);
  });

  it("shows no worked total until the open shift's clock-out is filled", async () => {
    const { el } = await mount({ managerDay: { name: "Javier", view: openShift(false) } });
    expect(el.shadowRoot!.textContent).not.toContain("Worked would be");
    await fill(el, "attendanceTime1", "17:00");
    expect(el.shadowRoot!.querySelector("p span[aria-hidden=true]")!.textContent).toBe(
      "Worked would be 8 hours.",
    );
    expect(el.shadowRoot!.querySelector(".spoken-total")!.textContent).toContain("Worked would be");
  });

  it("leaves a blank clock-out out of the proposal without blocking Save", async () => {
    const { el } = await mount({ managerDay: { name: "Javier", view: openShift(true) } });
    expect(times(el)).toEqual(["09:00", "12:00", "14:00", ""]);
    const sent = watch(el);
    await fill(el, "attendanceTime0", "08:30");
    await fill(el, "attendanceReason", "Started earlier");
    expect(save(el).hasAttribute("disabled")).toBe(false);
    await userEvent.click(save(el));
    expect(sent.map((event) => event.detail.changes)).toEqual([
      [{ target: { entryId: "time-0" }, at: "2026-01-05T07:30:00.000Z", offsetMinutes: 60 }],
    ]);
  });

  async function edit(el: AttendanceCorrectionDialog, name: string, value: string) {
    field(el, name).dispatchEvent(
      new CustomEvent("wt-change", { detail: { value }, bubbles: true }),
    );
    await el.updateComplete;
  }
  const error = (el: AttendanceCorrectionDialog, name: string) =>
    (field(el, name) as HTMLElementTagNameMap["wt-input"]).error;
  const total = (el: AttendanceCorrectionDialog) =>
    el.shadowRoot!.querySelector(".spoken-total")!.textContent;

  it("still refuses a break out of order or before the clock-in while the clock-out is blank", async () => {
    const { el } = await mount({ managerDay: { name: "Javier", view: openShift(true) } });
    const sent = watch(el);
    await page
      .getByRole("group", { name: "Shift 2", exact: true })
      .getByRole("button", { name: "Add a break" })
      .click();
    await edit(el, "attendanceTime3", "12:30");
    await edit(el, "attendanceTime4", "12:00");
    await fill(el, "attendanceReason", "Add the missed break");
    await userEvent.click(save(el));
    expect(error(el, "attendanceTime4")).toBe("The break must end after it starts.");
    expect(total(el)).not.toContain("Worked would be");
    await edit(el, "attendanceDate3", "2026-01-05");
    await edit(el, "attendanceTime4", "13:30");
    await edit(el, "attendanceDate4", "2026-01-05");
    expect(error(el, "attendanceTime3")).toBe("The break must be inside its shift.");
    expect(total(el)).not.toContain("Worked would be");
    expect(sent).toEqual([]);
  });

  it.each([
    ["inside", "10:00", "attendanceTime2"],
    ["before", "07:00", "attendanceTime0"],
  ])(
    "still refuses an open shift's clock-in moved %s a finished shift",
    async (_, time, refused) => {
      const { el } = await mount({ managerDay: { name: "Javier", view: openShift(true) } });
      const sent = watch(el);
      await edit(el, "attendanceTime2", time);
      await fill(el, "attendanceReason", "Started earlier");
      await userEvent.click(save(el));
      expect(error(el, refused)).toBe("This shift overlaps another shift.");
      expect(total(el)).not.toContain("Worked would be");
      expect(sent).toEqual([]);
    },
  );
});

describe("attendance correction time and reason", () => {
  it("recovery keeps the draft blocked while offering reads and only an explicit known-absent retry", async () => {
    const { el } = await mount({ blocked: true, recovery: "uncertain" });
    const reads: CustomEvent[] = [];
    const retries: CustomEvent[] = [];
    el.addEventListener("retry-attendance", (event) => reads.push(event as CustomEvent));
    el.addEventListener("retry-attendance-command", (event) => retries.push(event as CustomEvent));
    const sent = watch(el);
    expect(save(el).hasAttribute("disabled")).toBe(true);
    expect(el.shadowRoot!.querySelector("[data-retry-command]")).toBeNull();
    const read = () => el.shadowRoot!.querySelector<HTMLElement>("[data-retry-read]")!;
    await userEvent.click(read());
    expect(reads.map((event) => [event.bubbles, event.composed])).toEqual([[true, true]]);
    expect(retries).toEqual([]);
    el.recovery = "retry";
    await el.updateComplete;
    const retry = el.shadowRoot!.querySelector<HTMLElement>("[data-retry-command]")!;
    await userEvent.click(retry);
    expect(retries.map((event) => [event.bubbles, event.composed])).toEqual([[true, true]]);
    expect(sent).toEqual([]);
    el.busy = true;
    await el.updateComplete;
    read().click();
    retry.click();
    expect(reads).toHaveLength(1);
    expect(retries).toHaveLength(1);
    el.remove();
    read().click();
    retry.click();
    expect(reads).toHaveLength(1);
    expect(retries).toHaveLength(1);
  });

  it("a keyboard Retry read given retryRead sends no event and hands focus to the window's heading once it reads", async () => {
    const { el } = await mount({ blocked: true, recovery: "uncertain" });
    const reads: Event[] = [];
    el.addEventListener("retry-attendance", (event) => reads.push(event));
    el.retryRead = async () => {
      await Promise.resolve();
      Object.assign(el, { blocked: false, recovery: null });
    };
    el.shadowRoot!.querySelector<HTMLElement>("[data-retry-read]")!.focus();
    await userEvent.keyboard("{Enter}");
    const dialog = el.shadowRoot!.querySelector("wt-dialog")!;
    const heading = dialog.shadowRoot!.querySelector("h2")!;
    await expect.poll(() => dialog.shadowRoot!.activeElement).toBe(heading);
    expect(reads).toEqual([]);
  });

  it("leaves Save pale without a spinner while it only reads whether the last send arrived", async () => {
    const { el } = await mount({
      blocked: true,
      recovery: "uncertain",
      receiptReadError: { message: "Could not check.", unreachable: false },
    });
    el.busy = true;
    await el.updateComplete;
    expect([save(el).loading, save(el).disabled]).toEqual([false, true]);
  });

  it("opens quiet, retains stored date/time/offset in a changed venue zone and does not mutate input", async () => {
    const initial = structuredClone([original]);
    const { el } = await mount({ initialChanges: initial, timeZone: "America/New_York" });
    expect((field(el, "attendanceDate0") as unknown as { value: string }).value).toBe("2026-10-14");
    expect((field(el, "attendanceTime0") as unknown as { value: string }).value).toBe("01:30");
    expect(save(el).getAttribute("variant")).toBe("secondary");
    expect(save(el).hasAttribute("disabled")).toBe(true);
    const sent = watch(el);
    await fill(el, "attendanceReason", "  Correct the recorded time  ");
    await userEvent.click(save(el));
    expect(sent.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([
      [{ changes: [original], reason: "Correct the recorded time" }, true, true],
    ]);
    expect(initial).toEqual([original]);
  });

  it("sends a changed time at the venue offset rather than the browser offset", async () => {
    const { el } = await mount();
    const sent = watch(el);
    await fill(el, "attendanceTime0", "02:10");
    await fill(el, "attendanceReason", "Counted the delivery");
    await userEvent.click(save(el));
    expect(sent.map((e) => e.detail)).toEqual([
      {
        changes: [
          {
            target: { entryId: "original-out" },
            at: "2026-10-14T00:10:00.000Z",
            offsetMinutes: 120,
          },
        ],
        reason: "Counted the delivery",
      },
    ]);
  });

  it("a missing pair starts blank and submits both explicitly chosen dates and times together", async () => {
    const { el } = await mount({ initialChanges: missing });
    const sent = watch(el);
    for (const name of ["attendanceDate0", "attendanceTime0", "attendanceDate1", "attendanceTime1"])
      expect((field(el, name) as unknown as { value: string }).value).toBe("");
    await fill(el, "attendanceDate0", "2026-10-13");
    await fill(el, "attendanceTime0", "22:00");
    await fill(el, "attendanceDate1", "2026-10-14");
    await fill(el, "attendanceTime1", "01:30");
    await fill(el, "attendanceReason", "Forgot to clock");
    await userEvent.click(save(el));
    expect(sent.map((e) => e.detail)).toEqual([
      {
        changes: [
          { target: { missingKind: "in" }, at: "2026-10-13T20:00:00.000Z", offsetMinutes: 120 },
          { target: { missingKind: "out" }, at: "2026-10-13T23:30:00.000Z", offsetMinutes: 120 },
        ],
        reason: "Forgot to clock",
      },
    ]);
  });

  it.each([
    ["Dashboard", true],
    ["Till", false],
  ] as const)(
    "%s does not guess tomorrow when an end precedes a start and marks each invalid field at submit",
    async (_, dashboard) => {
      const { el } = await mount({ dashboard, initialChanges: missing });
      const sent = watch(el);
      await fill(el, "attendanceDate0", "2026-10-13");
      await fill(el, "attendanceTime0", "22:00");
      await fill(el, "attendanceDate1", "2026-10-13");
      await fill(el, "attendanceTime1", "01:30");
      await userEvent.click(save(el));
      expect(sent).toEqual([]);
      expect((field(el, "attendanceTime1") as unknown as { error: string }).error).toContain(
        "after",
      );
      expect((field(el, "attendanceReason") as unknown as { error: string }).error).toBe(
        EMPTY_REQUIRED,
      );
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
      expect(save(el).hasAttribute("disabled")).toBe(true);
      await fill(el, "attendanceDate1", "2026-10-14");
      await fill(el, "attendanceReason", "Forgot to clock");
      expect(save(el).hasAttribute("disabled")).toBe(false);
    },
  );

  it("repeated-hour choices show both offsets and require the worker to choose the instant", async () => {
    const { el } = await mount({ initialChanges: [missing[0]!] });
    const sent = watch(el);
    await fill(el, "attendanceDate0", "2026-10-25");
    await fill(el, "attendanceTime0", "02:30");
    await fill(el, "attendanceReason", "Started at the second 02:30");
    await userEvent.click(save(el));
    expect(sent).toEqual([]);
    const chooser = field(el, "attendanceOffset0") as HTMLElement & {
      options: { value: string; label: string }[];
      error: string;
    };
    expect(chooser.options.map((o) => o.label)).toEqual(["02:30 +02:00", "02:30 +01:00"]);
    expect(chooser.error).toBe(EMPTY_REQUIRED);
    await userEvent.click(chooser.shadowRoot!.querySelector<HTMLElement>("button.trigger")!);
    await userEvent.click(
      [...chooser.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find((option) =>
        option.textContent!.includes("+01:00"),
      )!,
    );
    await el.updateComplete;
    await userEvent.click(save(el));
    expect(sent.map((e) => e.detail)).toEqual([
      {
        changes: [
          { target: { missingKind: "in" }, at: "2026-10-25T01:30:00.000Z", offsetMinutes: 60 },
        ],
        reason: "Started at the second 02:30",
      },
    ]);
  });

  it("reopens a repeated original with its saved offset selected and offers the other occurrence", async () => {
    const { el } = await mount({
      initialChanges: [{ ...original, at: "2026-10-25T00:30:00.000Z" }],
    });
    const chooser = field(el, "attendanceOffset0") as HTMLElement & {
      value: string;
      options: { value: string; label: string }[];
    };
    expect(chooser).not.toBeNull();
    expect(chooser.value).toBe("120");
    expect(chooser.options.map((o) => o.label)).toEqual(["02:30 +02:00", "02:30 +01:00"]);
    const sent = watch(el);
    await userEvent.click(chooser.shadowRoot!.querySelector<HTMLElement>("button.trigger")!);
    await userEvent.click(
      [...chooser.shadowRoot!.querySelectorAll<HTMLElement>("[role=option]")].find((option) =>
        option.textContent!.includes("+01:00"),
      )!,
    );
    await fill(el, "attendanceReason", "The second 02:30");
    await userEvent.click(save(el));
    expect(sent.map((e) => e.detail.changes)).toEqual([
      [{ ...original, at: "2026-10-25T01:30:00.000Z", offsetMinutes: 60 }],
    ]);
  });

  it("reverting a repeated stored minute restores its original offset and quiet Save", async () => {
    const { el } = await mount({
      initialChanges: [{ ...original, at: "2026-10-25T00:30:00.000Z" }],
    });
    await fill(el, "attendanceTime0", "03:00");
    expect(save(el).getAttribute("variant")).toBe("primary");
    await fill(el, "attendanceTime0", "02:30");
    expect((field(el, "attendanceOffset0") as unknown as { value: string }).value).toBe("120");
    expect(save(el).getAttribute("variant")).toBe("secondary");
    expect(save(el).hasAttribute("disabled")).toBe(true);
  });

  it("asks for a repeated hour in a manager’s shift and keeps the offset they choose", async () => {
    const { el } = await mount({
      managerDay: {
        name: "Javier",
        view: {
          personId: "worker",
          date: "2026-10-25",
          revision: "reviewed",
          timeZone: "Europe/Madrid",
          items: [],
          record: { sessions: [], entries: [], closures: [], closedPeriodImpacts: [] },
        },
      },
    });
    await page.getByRole("button", { name: "Add a shift" }).click();
    await fill(el, "attendanceTime0", "00:30");
    await fill(el, "attendanceTime1", "01:30");
    await fill(el, "attendanceTime1", "02:30");
    const choice = () =>
      el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>("wt-combobox")!;
    expect(choice().value).toBe("");
    await userEvent.click(choice().shadowRoot!.querySelector<HTMLElement>("button.trigger")!);
    await page.getByRole("option", { name: "02:30 +01:00" }).click();
    await fill(el, "attendanceTime1", "02:45");
    expect(choice().value).toBe("60");

    host.style.setProperty("--wt-color-primary", "rgb(1, 2, 3)");
    const root = choice().shadowRoot!;
    const trigger = root.querySelector<HTMLButtonElement>("button.trigger")!;
    const box = root.querySelector('[part="field"]')!;
    const height = box.getBoundingClientRect().height;
    expect(getComputedStyle(box).borderBottomWidth).toBe("1px");
    trigger.focus();
    await userEvent.tab();
    await userEvent.tab({ shift: true });
    expect(trigger.matches(":focus-visible")).toBe(true);
    const style = getComputedStyle(box);
    expect(style.borderBottomColor).toBe("rgb(1, 2, 3)");
    expect(getComputedStyle(box, "::after").borderBottomWidth).toBe("2px");
    expect(style.outlineStyle).toBe("none");
    expect(box.getBoundingClientRect().height).toBe(height);
  });

  it("marks the blank date and time without sentences and focuses the date", async () => {
    const { el } = await mount({ initialChanges: [missing[0]!] });
    await fill(el, "attendanceReason", "Forgot");
    await userEvent.click(save(el));
    const date = field(el, "attendanceDate0");
    await expect.poll(() => el.shadowRoot!.activeElement).toBe(date);
    for (const control of [date, field(el, "attendanceTime0")]) {
      expect(control.shadowRoot!.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
      expect(control.shadowRoot!.querySelector("[part=error]")).toBeNull();
    }
    expect(save(el).disabled).toBe(true);
  });

  it("a skipped spring minute is refused without rolling it forward", async () => {
    const { el } = await mount({ initialChanges: [missing[0]!] });
    const sent = watch(el);
    await fill(el, "attendanceDate0", "2026-03-29");
    await fill(el, "attendanceTime0", "02:30");
    await fill(el, "attendanceReason", "Forgot");
    await userEvent.click(save(el));
    expect(sent).toEqual([]);
    expect((field(el, "attendanceTime0") as unknown as { error: string }).error).toContain(
      "does not exist",
    );
    await fill(el, "attendanceTime0", "03:30");
    await userEvent.click(save(el));
    expect(sent.map((e) => e.detail.changes)).toEqual([
      [{ target: { missingKind: "in" }, at: "2026-03-29T01:30:00.000Z", offsetMinutes: 120 }],
    ]);
  });

  it("a Dashboard request refusal stays in the footer alongside inline validation", async () => {
    const { el } = await mount({ dashboard: true, reasonOnly: true, initialChanges: [] });
    await fill(el, "attendanceReason", "x".repeat(501));
    await userEvent.click(save(el));
    el.error = "The record changed.";
    await el.updateComplete;
    expect((field(el, "attendanceReason") as unknown as { error: string }).error).toContain("500");
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("The record changed.");
    expect(save(el).hasAttribute("disabled")).toBe(true);
    await fill(el, "attendanceReason", "Late close");
    expect(save(el).hasAttribute("disabled")).toBe(false);
  });

  it("a write refusal retains the exact draft and permits retry; parent snapshots do not overwrite it", async () => {
    const { el } = await mount();
    await fill(el, "attendanceTime0", "02:15");
    await fill(el, "attendanceReason", "Late close");
    el.error = "The record changed. Read it again.";
    el.initialChanges = [{ ...original, at: "2026-10-13T22:00:00.000Z" }];
    await el.updateComplete;
    expect((field(el, "attendanceTime0") as unknown as { value: string }).value).toBe("02:15");
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(
      "The record changed. Read it again.",
    );
    expect(save(el).hasAttribute("disabled")).toBe(false);
    const sent = watch(el);
    await userEvent.click(save(el));
    expect(sent.map((e) => e.detail)).toEqual([
      { changes: [{ ...original, at: "2026-10-14T00:15:00.000Z" }], reason: "Late close" },
    ]);
  });

  it("busy and detached controls cannot send, and closing then reopening clears prior drafts and errors", async () => {
    const { el, host } = await mount();
    const sent = watch(el);
    await fill(el, "attendanceReason", "Late close");
    el.busy = true;
    await el.updateComplete;
    expect([save(el).loading, save(el).disabled]).toEqual([true, false]);
    save(el).click();
    expect(sent).toEqual([]);
    el.busy = false;
    await el.updateComplete;
    const oldSave = save(el);
    el.remove();
    oldSave.click();
    expect(sent).toEqual([]);
    host.appendChild(el);
    el.busy = false;
    el.open = false;
    await el.updateComplete;
    el.open = true;
    el.initialChanges = [missing[0]!];
    await el.updateComplete;
    expect((field(el, "attendanceReason") as unknown as { value: string }).value).toBe("");
    expect((field(el, "attendanceDate0") as unknown as { value: string }).value).toBe("");
    expect(save(el).hasAttribute("disabled")).toBe(true);
  });

  it("keeps the HTTP reason limit and allows the exact 500-character boundary", async () => {
    const { el } = await mount();
    const sent = watch(el);
    await fill(el, "attendanceReason", "x".repeat(501));
    await userEvent.click(save(el));
    expect(sent).toEqual([]);
    expect((field(el, "attendanceReason") as unknown as { error: string }).error).toContain("500");
    await fill(el, "attendanceReason", "x".repeat(500));
    await userEvent.click(save(el));
    expect(sent.map((e) => e.detail.reason)).toEqual(["x".repeat(500)]);
  });

  it("labels Save and required native fields, and reverting a draft makes Save quiet again", async () => {
    const { el } = await mount();
    expect(save(el).textContent!.trim()).toBe("Save");
    for (const name of ["attendanceDate0", "attendanceTime0", "attendanceReason"]) {
      expect(field(el, name).hasAttribute("required")).toBe(true);
      const native = field(el, name).shadowRoot!.querySelector("input,textarea")!;
      expect(native.getAttribute("name")).toBe(name);
    }
    await fill(el, "attendanceReason", "Changed");
    expect(save(el).getAttribute("variant")).toBe("primary");
    await fill(el, "attendanceReason", "");
    expect(save(el).getAttribute("variant")).toBe("secondary");
    expect(save(el).hasAttribute("disabled")).toBe(true);
  });

  it.each([
    ["Dashboard", true],
    ["Till", false],
  ] as const)(
    "%s marks a refused reason without disabling retry and clears it when the reason changes",
    async (_, dashboard) => {
      const { el } = await mount({ dashboard });
      await fill(el, "attendanceReason", "Closed late");
      save(el).focus();
      el.reasonRefusal = "Check the reason for the change.";
      el.error = "The request was refused";
      await el.updateComplete;
      expect((field(el, "attendanceReason") as unknown as { error: string }).error).toBe(
        "Check the reason for the change.",
      );
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
      if (!dashboard)
        await expect.poll(() => el.shadowRoot!.activeElement).toBe(field(el, "attendanceReason"));
      expect(save(el).hasAttribute("disabled")).toBe(false);
      await fill(el, "attendanceReason", "Closed after the delivery");
      expect((field(el, "attendanceReason") as unknown as { error: string }).error).toBe("");
      expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe("");
    },
  );

  it("a reason-only disagreement requires text and emits no invented time changes", async () => {
    const { el } = await mount({ reasonOnly: true, initialChanges: [] });
    const sent = watch(el);
    expect(el.shadowRoot!.querySelector("[name=attendanceDate0]")).toBeNull();
    await fill(el, "attendanceReason", "I finished at the original time");
    await userEvent.click(save(el));
    expect(sent.map((e) => e.detail)).toEqual([
      { changes: [], reason: "I finished at the original time" },
    ]);
  });
});

describe("attendance correction Cancel", () => {
  it("closes an untouched correction and tells the screen nothing was sent", async () => {
    const { el } = await mount();
    const cancelled: CustomEvent[] = [];
    el.addEventListener("correction-cancel", (event) => cancelled.push(event as CustomEvent));
    const sent = watch(el);
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>("[data-cancel]")!);
    await expect.poll(() => cancelled.length).toBe(1);
    expect(el.open).toBe(false);
    expect(sent).toEqual([]);
  });
});

const tipDepartments = [
  { id: "bar", name: "Bar" },
  { id: "deli", name: "Deli" },
];
async function departmentDialog(
  early = false,
  selected = ["bar"],
  second = selected,
  waiting = false,
) {
  const view = dayWithShifts();
  view.tipDepartments = tipDepartments;
  if (early)
    view.beforeCutover = {
      end: Date.parse(view.record.entries[1]!.entry.eventAt),
      departments: [view.tipDepartments[0]!],
    };
  view.tipShifts = [0, 2].map((i) => ({
    entryId: "time-" + i,
    start: Date.parse(view.record.entries[i]!.entry.eventAt),
    end: Date.parse(view.record.entries[i + 1]!.entry.eventAt),
    changes: [{ at: 0, departments: i ? second : selected }],
  }));
  const item = waiting
    ? dayRequest({
        direction: "manager_proposal",
        status: "waiting-worker",
        changes: [
          { target: { entryId: "time-1" }, at: "2026-01-05T11:30:00.000Z", offsetMinutes: 60 },
        ],
      })
    : undefined;
  const { el } = await mount({ managerDay: { name: "Javier", view, item } });
  return { el, sent: watch(el) };
}

it("shows only the later shift's department field when the earlier trading day had one department", async () => {
  const { el } = await departmentDialog(true);
  expect(el.shadowRoot!.querySelectorAll("wt-combobox")).toHaveLength(1);
});

it.each([false, true])("department only, waiting %s", async (waiting) => {
  const { el, sent } = await departmentDialog(false, undefined, undefined, waiting);
  const fields = el.shadowRoot!.querySelectorAll("wt-combobox");
  expect(fields).toHaveLength(2);
  expect(fields[1]!.hideLabel).toBe(true);
  expect(fields[1]!.values).toEqual(["bar"]);
  await userEvent.click(fields[1]!);
  await page.getByRole("option", { name: "Deli" }).click();
  await userEvent.keyboard("{Escape}");
  expect(save(el).textContent?.trim()).toBe("Save");
  expect(field(el, "attendanceReason")).toBeNull();
  await userEvent.click(save(el));
  expect(sent[0]?.detail).toEqual({
    changes: [],
    reason: "",
    tipEdits: [{ entryId: "time-2", changes: [{ at: 0, departments: ["bar", "deli"] }] }],
  });
});

it.each([
  ["attendanceTime4", "20", "Enter a valid time."],
  ["attendanceDate4", "{Backspace}", "Enter a valid date."],
])("explains incomplete input in %s", async (name, keys, sentence) => {
  const { el } = await mount({ managerDay: { name: "Javier", view: dayWithShifts() } });
  await page.getByRole("button", { name: "Add a shift" }).click();
  const control = field(el, name);
  control.focus();
  await userEvent.keyboard(keys);
  const root = control.shadowRoot!;
  expect(root.querySelector("input")!.validity.badInput).toBe(true);
  await userEvent.click(save(el));
  expect(root.querySelector("[part=error]")?.textContent).toBe(sentence);
});

it("explains a missing spring hour typed for a department change", async () => {
  const view = dayWithShifts();
  view.date = "2026-03-28";
  view.tipDepartments = tipDepartments;
  const start = "2026-03-28T21:00:00.000Z";
  const end = "2026-03-29T04:00:00.000Z";
  view.record.sessions = [
    { ...view.record.sessions[0]!, startedAt: start, endedAt: end, workDate: view.date },
  ];
  view.record.entries = view.record.entries.slice(0, 2);
  view.record.entries[0]!.entry.eventAt = start;
  view.record.entries[1]!.entry.eventAt = end;
  view.record.entries[1]!.entry.offsetMinutes = 120;
  view.tipShifts = [
    {
      entryId: "time-0",
      start: Date.parse(start),
      end: Date.parse(end),
      changes: [{ at: 0, departments: ["bar"] }],
    },
  ];
  const { el } = await mount({ managerDay: { name: "Javier", view } });
  await page.getByRole("button", { name: "Add a change of department" }).click();
  await fill(el, "change-time-0-1", "01:30");
  await fill(el, "change-time-0-1", "02:30");
  await userEvent.click(save(el));
  const root = field(el, "change-time-0-1").shadowRoot!;
  expect(root.querySelector("input")!.value).toBe("02:30");
  expect(root.querySelector("[part=error]")?.textContent).toBe("Enter a valid time.");
});

it("keeps the second change empty when the first is removed", async () => {
  const { el } = await departmentDialog();
  const add = page.getByRole("button", { name: "Add a change of department" }).first();
  await add.click();
  await fill(el, "change-time-0-1", "10:00");
  await add.click();
  await page.getByRole("button", { name: "Remove change" }).first().click();
  expect(field(el, "change-time-0-1").shadowRoot!.querySelector("input")!.value).toBe("");
});

it("keeps department changes ordered within the shift and asks for a reason when hours also change", async () => {
  const { el, sent } = await departmentDialog(false, ["bar"], []);
  const add = page.getByRole("button", { name: "Add a change of department" }).first();
  const untouched = el.shadowRoot!.querySelectorAll("wt-combobox")[1]!;
  expect.soft(untouched.required).toBe(false);
  expect(untouched.previousElementSibling!.querySelector("strong")).toBeNull();
  expect(add.elements()).toHaveLength(1);
  await add.click();
  await userEvent.click(save(el));
  expect(sent).toEqual([]);
  expect(el.shadowRoot!.querySelectorAll("wt-combobox")[2]!.error).toBe("");
  const department = el.shadowRoot!.querySelectorAll("wt-combobox")[1]!;
  expect(department.error).toBe(EMPTY_REQUIRED);
  expect(department.required).toBe(true);
  const label = department.previousElementSibling!;
  const red = getComputedStyle(label.querySelector("strong")!).color;
  expect
    .soft(getComputedStyle(department.shadowRoot!.querySelector("[part=field]")!).borderColor)
    .toBe(red);
  expect
    .soft(
      getComputedStyle(field(el, "change-time-0-1").parentElement!.previousElementSibling!).color,
    )
    .toBe(red);
  expect(getComputedStyle(label).color).toBe(red);
  const name = "change-time-0-1";
  const change = field(el, name) as HTMLElementTagNameMap["wt-input"];
  expect.soft(change.error).toBe(EMPTY_REQUIRED);
  await fill(el, name, "12:00");
  expect.soft(change.error).toBe("The change must be inside the shift.");
  expect(save(el).disabled).toBe(true);
  await fill(el, name, "10:30");
  await userEvent.click(el.shadowRoot!.querySelectorAll("wt-combobox")[1]!);
  await page.getByRole("option", { name: "Deli" }).click();
  await userEvent.keyboard("{Escape}");
  await add.click();
  await fill(el, "change-time-0-2", "10:15");
  expect(save(el).disabled).toBe(true);
  await page.getByRole("button", { name: "Remove change" }).last().click();
  await fill(el, "attendanceTime1", "11:50");
  expect(save(el).textContent?.trim()).toBe("Save and send to Javier");
  await userEvent.click(save(el));
  expect(sent).toEqual([]);
  await fill(el, "attendanceReason", "Finished early");
  await userEvent.click(save(el));
  expect(sent[0]?.detail).toEqual({
    changes: [{ target: { entryId: "time-1" }, at: "2026-01-05T10:50:00.000Z", offsetMinutes: 60 }],
    reason: "Finished early",
    tipEdits: [
      {
        entryId: "time-0",
        changes: [
          { at: 0, departments: ["bar"] },
          { at: Date.parse("2026-01-05T09:30Z"), departments: ["deli"] },
        ],
      },
    ],
  });
});

it("checks a department split against the edited finish", async () => {
  const { el, sent } = await departmentDialog();
  await fill(el, "attendanceTime1", "13:00");
  await page.getByRole("button", { name: "Add a change of department" }).first().click();
  await fill(el, "change-time-0-1", "12:30");
  await userEvent.click(el.shadowRoot!.querySelectorAll("wt-combobox")[1]!);
  await page.getByRole("option", { name: "Deli" }).click();
  await userEvent.keyboard("{Escape}");
  await fill(el, "attendanceReason", "Stayed late");
  await userEvent.click(save(el));
  expect(sent[0]?.detail).toMatchObject({
    tipEdits: [
      { changes: [{ at: 0 }, { at: Date.parse("2026-01-05T11:30Z"), departments: ["deli"] }] },
    ],
  });
});

it("does not save the same departments in another order", async () => {
  const { el } = await departmentDialog(false, ["bar", "deli"]);
  await userEvent.click(el.shadowRoot!.querySelector("wt-combobox")!);
  const bar = page.getByRole("option", { name: "Bar" });
  await bar.click();
  expect(save(el).disabled).toBe(false);
  await bar.click();
  expect(save(el).disabled).toBe(true);
});

it("marks a change on the following day visually and in its spoken label", async () => {
  const { el } = await departmentDialog();
  await fill(el, "attendanceDate3", "2026-01-06");
  await fill(el, "attendanceTime3", "02:00");
  await page.getByRole("button", { name: "Add a change of department" }).last().click();
  await fill(el, "change-time-1-1", "01:00");
  const change = field(el, "change-time-1-1") as HTMLElementTagNameMap["wt-input"];
  expect.soft(change.label).toBe("Changes at (+1)");
  expect(change.parentElement!.querySelector(".day-offset")?.textContent).toBe("(+1)");
});

it("splits a manager-added shift starting with the rota department", async () => {
  const view = dayWithShifts();
  view.tipDepartments = tipDepartments;
  view.tipShifts = [];
  const start = Date.parse("2026-01-05T20:00Z");
  view.tipDefaults = [{ start, end: start + 7200000, changes: [{ at: 0, departments: ["bar"] }] }];
  const { el } = await mount({ managerDay: { name: "Javier", view } });
  const sent = watch(el);
  await page.getByRole("button", { name: "Add a shift" }).click();
  expect(el.shadowRoot!.querySelector("wt-combobox")).toBeNull();
  await fill(el, "attendanceTime4", "21:00");
  await fill(el, "attendanceTime5", "23:00");
  expect(el.shadowRoot!.querySelector("wt-combobox")?.values).toEqual(["bar"]);
  await page.getByRole("button", { name: "Add a change of department" }).click();
  await fill(el, "change-time-0-1", "22:00");
  await userEvent.click(el.shadowRoot!.querySelectorAll("wt-combobox")[1]!);
  await page.getByRole("option", { name: "Deli" }).click();
  await userEvent.keyboard("{Escape}");
  await fill(el, "attendanceReason", "Covered closing");
  await userEvent.click(save(el));
  expect(sent[0]?.detail).toMatchObject({
    tipEdits: [
      {
        entryId: start,
        changes: [
          { at: 0, departments: ["bar"] },
          { at: start + 3600000, departments: ["deli"] },
        ],
      },
    ],
  });
});

it("opens a requested shift with the worker's department on the earlier trading day", async () => {
  const view = dayWithShifts();
  view.record.sessions = [];
  view.record.entries = [];
  view.tipShifts = [];
  view.tipDepartments = [];
  view.beforeCutover = {
    end: Date.parse("2026-01-05T05:00Z"),
    departments: tipDepartments,
  };
  const item = dayRequest({
    direction: "worker_request",
    tipDepartment: "deli",
    changes: [
      { target: { missingKind: "in" }, at: "2026-01-05T02:00:00.000Z", offsetMinutes: 60 },
      { target: { missingKind: "out" }, at: "2026-01-05T08:00:00.000Z", offsetMinutes: 60 },
    ],
  });
  const dispute = dayRequest({
    direction: "manager_proposal",
    status: "disputed",
    workerVersion: { changes: item.changes },
    proposedTips: [[{ at: 0, departments: ["bar"] }]],
  });
  const reopened = await mount({ managerDay: { name: "Javier", view, item: dispute } });
  expect(reopened.el.shadowRoot!.querySelector("wt-combobox")?.values).toEqual(["bar"]);
  reopened.el.remove();
  const { el } = await mount({ managerDay: { name: "Javier", view, item } });
  expect(el.shadowRoot!.querySelector("wt-combobox")?.values).toEqual(["deli"]);
  const sent = watch(el);
  await userEvent.click(el.shadowRoot!.querySelector("wt-combobox")!);
  await page.getByRole("option", { name: "Bar" }).click();
  await userEvent.keyboard("{Escape}");
  await fill(el, "attendanceTime0", "07:00");
  expect(el.shadowRoot!.querySelector("wt-combobox")).toBeNull();
  await fill(el, "attendanceReason", "Later start");
  await userEvent.click(save(el));
  expect(sent).toHaveLength(1);
  expect(sent[0]!.detail).not.toHaveProperty("tipEdits");
});

it("keeps Save off when a department changes and the only proposed time is put back", async () => {
  const { el } = await departmentDialog(false, undefined, undefined, true);
  await fill(el, "attendanceTime1", "12:00");
  await userEvent.click(el.shadowRoot!.querySelectorAll("wt-combobox")[1]!);
  await page.getByRole("option", { name: "Deli" }).click();
  await userEvent.keyboard("{Escape}");
  expect(save(el).disabled).toBe(true);
});

it.each(["waiting-worker", "disputed"] as const)(
  "keeps a requested finish answered at the recorded time when revising a %s proposal",
  async (state) => {
    const finish = {
      target: { entryId: "time-3" },
      at: "2026-01-05T17:00:00.000Z",
      offsetMinutes: 60,
    };
    const item = dayRequest({
      direction: "manager_proposal",
      status: state,
      changes: [finish],
      workerVersion: {
        itemId: "request",
        changes: [{ ...finish, at: "2026-01-05T18:00:00.000Z" }],
      },
    });
    const { el } = await mount({ managerDay: { name: "Ana", view: dayWithShifts("37"), item } });
    const sent = watch(el);
    await fill(el, "attendanceTime2", "13:50");
    if (state === "disputed") await fill(el, "attendanceTime3", "18:00");
    await fill(el, "attendanceReason", "Earlier start");
    await userEvent.click(save(el));
    expect(sent[0]?.detail.changes).toEqual([
      { target: { entryId: "time-2" }, at: "2026-01-05T12:50:00.000Z", offsetMinutes: 60 },
      finish,
    ]);
  },
);

it("includes the pending extension when splitting departments in that extra time", async () => {
  const { el, sent } = await departmentDialog(false, undefined, undefined, true);
  await page.getByRole("button", { name: "Add a change of department" }).first().click();
  await fill(el, "change-time-0-1", "12:15");
  await userEvent.click(el.shadowRoot!.querySelectorAll("wt-combobox")[1]!);
  await page.getByRole("option", { name: "Deli" }).click();
  await userEvent.keyboard("{Escape}");
  expect(save(el).textContent?.trim()).toBe("Save and send to Javier");
  await fill(el, "attendanceReason", "Worked in both");
  await userEvent.click(save(el));
  expect(sent[0]?.detail.changes).toEqual([
    { target: { entryId: "time-1" }, at: "2026-01-05T11:30:00.000Z", offsetMinutes: 60 },
  ]);
});

it.each([false, true])(
  "reopens Why and removes only the manager’s additions (worker requested %s)",
  async (worker) => {
    const changes = (["break_start", "break_end", "in", "out"] as const).map((missingKind, i) => ({
      target: { missingKind },
      at: "2026-01-05T" + ["09", "10", "18", "19"][i] + ":00:00.000Z",
      offsetMinutes: 60,
    }));
    const item = dayRequest({
      direction: "manager_proposal",
      status: "waiting-worker",
      reason: "Late finish",
      changes,
      workerVersion: worker ? { itemId: "request", changes } : undefined,
    });
    const { el } = await mount({ managerDay: { name: "Javier", view: dayWithShifts(), item } });
    const sent = watch(el);
    expect.soft(el.shadowRoot!.querySelector("wt-textarea")!.value).toBe("Late finish");
    const remove = page.getByRole("button", { name: /Remove added/ });
    expect(remove.elements()).toHaveLength(worker ? 0 : 2);
    if (worker) return;
    await remove.first().click();
    await remove.first().click();
    await fill(el, "attendanceTime0", "08:50");
    await userEvent.click(save(el));
    expect(sent[0]?.detail.changes).toEqual([
      { target: { entryId: "time-0" }, at: "2026-01-05T07:50:00.000Z", offsetMinutes: 60 },
    ]);
  },
);

it("keeps the later department visible after removing lunch", async () => {
  const view = dayWithShifts();
  view.record.entries = [];
  view.record.sessions = [];
  view.tipShifts = [];
  view.tipDepartments = tipDepartments;
  const changes = ["12", "13", "18", "19"].map((hour, i): AttendanceChange => ({
    target: { missingKind: i % 2 ? "out" : "in" },
    at: "2026-01-05T" + hour + ":00:00.000Z",
    offsetMinutes: 60,
  }));
  const item = dayRequest({
    direction: "manager_proposal",
    status: "waiting-worker",
    changes,
    proposedTips: [[{ at: 0, departments: ["bar"] }], [{ at: 0, departments: ["deli"] }]],
  });
  const { el } = await mount({ managerDay: { name: "Javier", view, item } });
  await page.getByRole("button", { name: "Remove added shift" }).first().click();
  expect(el.shadowRoot!.querySelector("wt-combobox")?.values).toEqual(["deli"]);
  const sent = watch(el);
  await fill(el, "attendanceTime0", "19:10");
  await userEvent.click(save(el));
  expect(sent[0]?.detail.tipEdits?.[0]?.changes[0]?.departments).toEqual(["deli"]);
});

it("drops a manager’s reverted finish and sends only the revised start", async () => {
  const item = dayRequest({
    direction: "manager_proposal",
    status: "waiting-worker",
    reason: "Late finish",
    changes: [{ target: { entryId: "time-3" }, at: "2026-01-05T18:00:00.000Z", offsetMinutes: 60 }],
  });
  const { el } = await mount({ managerDay: { name: "Ana", view: dayWithShifts("37"), item } });
  const sent = watch(el);
  await fill(el, "attendanceTime3", "18:00");
  expect.soft(save(el).disabled).toBe(true);
  await fill(el, "attendanceTime2", "13:50");
  await fill(el, "attendanceReason", "Earlier start");
  await userEvent.click(save(el));
  expect(sent[0]?.detail.changes).toEqual([
    { target: { entryId: "time-2" }, at: "2026-01-05T12:50:00.000Z", offsetMinutes: 60 },
  ]);
});

it.each([true, false])(
  "shows the rota and only the employee's own words above the shifts (request %s)",
  async (request) => {
    const view = {
      ...dayWithShifts(),
      rotaShifts: [
        {
          startsAt: "2026-01-05T08:00:00Z",
          endsAt: "2026-01-05T16:00:00Z",
          startsOffsetMinutes: 120,
          endsOffsetMinutes: 120,
        },
      ],
    };
    const item = dayRequest({ direction: "worker_request", reason: "I closed the bar." });
    const { el } = await mount({ managerDay: { name: "Javier", view, ...(request && { item }) } });
    const facts = el.shadowRoot!.querySelector("dl.details")!;
    expect(facts).not.toBeNull();
    expect(facts.textContent).toContain("Rota");
    expect(facts.textContent).toContain("10:00–18:00");
    expect(facts.textContent?.includes("Javier says")).toBe(request);
    if (request) expect(facts.textContent).toContain("“I closed the bar.”");
    expect(facts.textContent?.includes("I closed the bar.")).toBe(request);
    expect(
      facts.compareDocumentPosition(el.shadowRoot!.querySelector("fieldset.shift")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  },
);
