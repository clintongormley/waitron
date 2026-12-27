import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup } from "@waitron/ui/src/test-helpers.js";
import { formatBusinessDate, formatDuration } from "@waitron/shared";
import { fixDay, rotaShift } from "../../test/fix-my-hours-fixtures.js";
import {
  fill,
  mountDialog,
  save as send,
  watch,
} from "../../test/attendance-correction-dialog-helpers.js";
import { hoursText, hoursViewCatalan } from "./strings.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";

afterEach(cleanup);

const evening = () =>
  fixDay([
    ["in", "2026-11-26T20:00"],
    ["out", "2026-11-26T23:40", true],
  ]);
const withBreak = () =>
  fixDay([
    ["in", "2026-11-26T17:10"],
    ["break_start", "2026-11-26T20:15"],
    ["break_end", "2026-11-26T20:45"],
    ["out", "2026-11-26T21:20"],
  ]);

type Times = Parameters<typeof fixDay>[0];
const twoShifts: Times = [
  ["in", "2026-11-26T12:05"],
  ["out", "2026-11-26T15:30"],
  ["in", "2026-11-26T19:10"],
  ["out", "2026-11-26T21:20"],
];
const firstStillOpen = twoShifts.filter((_, index) => index !== 1);
const touching: Times = [
  ["in", "2026-11-26T12:00"],
  ["out", "2026-11-26T16:00"],
  ["in", "2026-11-26T16:00"],
  ["out", "2026-11-26T20:00"],
];

const mount = (props: Partial<AttendanceCorrectionDialog>) =>
  mountDialog({ initialChanges: [], ...props });
const root = (el: AttendanceCorrectionDialog) => el.shadowRoot!;
const times = (el: AttendanceCorrectionDialog) => [
  ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]'),
];
async function chooseOffset(el: AttendanceCorrectionDialog, index: number, offset: string) {
  const chooser = root(el).querySelector(`[name="attendanceOffset${index}"]`)!.shadowRoot!;
  await userEvent.click(chooser.querySelector<HTMLElement>("button.trigger")!);
  await userEvent.click(
    [...chooser.querySelectorAll<HTMLElement>("[role=option]")].find((option) =>
      option.textContent!.includes(offset),
    )!,
  );
  await el.updateComplete;
}
async function atWidth<T>(width: number, run: () => Promise<T>): Promise<T> {
  const size = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(width, 844);
  try {
    return await run();
  } finally {
    await page.viewport(...size);
  }
}

describe("Fix my hours window", () => {
  it("opens as a window for the day with every time filled in, in order, and no date field", async () => {
    const el = await mount({ workerDay: withBreak() });
    const dialog = root(el).querySelector("wt-dialog")!;
    expect([dialog.fullScreen, dialog.heading, dialog.description]).toEqual([
      false,
      "Fix my hours",
      "Thu 26 Nov",
    ]);
    expect(dialog.descriptionSubtitle).toBe(true);
    expect(times(el).map(({ label, value }) => [label, value])).toEqual([
      ["Clocked in", "17:10"],
      ["Break start", "20:15"],
      ["Break end", "20:45"],
      ["Clocked out", "21:20"],
    ]);
    expect(root(el).querySelector('wt-input[type="date"]')).toBeNull();
    expect(times(el).map(({ helpText }) => helpText)).toEqual(["", "", "", ""]);
    expect(root(el).querySelector(".preview")!.textContent).toBe(
      "Worked would be 3 hours and 40 minutes.",
    );
    expect(root(el).querySelector("wt-textarea")!.label).toBe("Why");
  });

  it("opens quiet: Send for approval stays pale until a time changes and Why is filled", async () => {
    const el = await mount({ workerDay: evening() });
    expect([send(el).textContent!.trim(), send(el).disabled]).toEqual(["Send for approval", true]);
    await fill(el, "attendanceReason", "Closed the terrace.");
    expect(send(el).disabled).toBe(true);
    await fill(el, "attendanceTime1", "00:30");
    expect([send(el).disabled, send(el).variant]).toEqual([false, "primary"]);
    await fill(el, "attendanceReason", "");
    expect(send(el).disabled).toBe(true);
  });

  it("names Send for approval in Valencian with the Catalan words", async () => {
    for (const locale of ["ca-ES", "ca-ES-valencia"]) {
      const el = await mount({ workerDay: evening(), locale });
      expect(send(el).textContent!.trim()).toBe(hoursViewCatalan["hours.send_for_approval"]);
      el.remove();
    }
  });

  it("shows a time earlier than the clock-in as the next day, under its field and tied to it", async () => {
    for (const [locale, next, worked] of [
      ["en-GB", "Fri 27 Nov", "Worked would be 4 hours and 30 minutes."],
      [
        "es-ES",
        formatBusinessDate("2026-11-27", "es-ES"),
        hoursText("es-ES", "hours.worked_would_be", {
          time: formatDuration(270 * 60_000, "es-ES", "minute"),
        }),
      ],
    ] as const) {
      const el = await mount({ workerDay: evening(), locale });
      await fill(el, "attendanceTime1", "00:30");
      const out = times(el)[1]!;
      await out.updateComplete;
      expect(out.helpText).toBe(next);
      const input = out.shadowRoot!.querySelector("input")!;
      const described = input.getAttribute("aria-describedby")!.split(" ");
      expect(
        described.map((id) => out.shadowRoot!.getElementById(id)?.textContent?.trim()),
      ).toContain(next);
      expect(times(el)[0]!.helpText).toBe("");
      expect(root(el).querySelector(".preview")!.textContent).toBe(worked);
      el.remove();
    }
  });

  it("sends the business day and only the changed time, at its next-day instant", async () => {
    const el = await mount({ workerDay: evening() });
    const sent = watch(el);
    await fill(el, "attendanceTime1", "00:30");
    await fill(el, "attendanceReason", "Closed the terrace.");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail)).toEqual([
      {
        date: "2026-11-26",
        reason: "Closed the terrace.",
        changes: [
          { target: { entryId: "out-1" }, at: "2026-11-26T23:30:00.000Z", offsetMinutes: 60 },
        ],
      },
    ]);
  });

  it("gives the missing clock-out an empty field the question requires, and sends it filled", async () => {
    const el = await mount({
      workerDay: fixDay([["in", "2026-11-26T17:10"]]),
      missingKinds: ["out"],
    });
    expect(times(el).map(({ label, value, required }) => [label, value, required])).toEqual([
      ["Clocked in", "17:10", true],
      ["Clocked out", "", true],
    ]);
    const sent = watch(el);
    await fill(el, "attendanceTime1", "22:00");
    await fill(el, "attendanceReason", "Forgot to clock out.");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail.changes)).toEqual([
      [{ target: { missingKind: "out" }, at: "2026-11-26T21:00:00.000Z", offsetMinutes: 60 }],
    ]);
  });

  it("still refuses a break outside its shift in the window's own words", async () => {
    const el = await mount({ workerDay: withBreak() });
    const sent = watch(el);
    await fill(el, "attendanceTime1", "16:00");
    await fill(el, "attendanceReason", "Break earlier");
    await userEvent.click(send(el));
    expect(sent).toEqual([]);
    expect(times(el)[1]!.error).toBe("The break must be inside its shift.");
  });

  it("refuses a clock-out at the clock-in's own minute without asking for dates", async () => {
    const el = await mount({ workerDay: evening() });
    const sent = watch(el);
    await fill(el, "attendanceTime1", "20:00");
    await fill(el, "attendanceReason", "Typed the same time");
    await userEvent.click(send(el));
    expect(sent).toEqual([]);
    expect(times(el)[1]!.error).toBe("The clock-out must be after the clock-in.");
  });

  it("refuses a break that overlaps the shift's other break, on the time that was moved", async () => {
    const twoBreaks = () =>
      fixDay([
        ["in", "2026-11-26T17:00"],
        ["break_start", "2026-11-26T18:00"],
        ["break_end", "2026-11-26T18:15"],
        ["break_start", "2026-11-26T20:00"],
        ["break_end", "2026-11-26T20:15"],
        ["out", "2026-11-26T22:00"],
      ]);
    for (const [name, value, moved] of [
      ["attendanceTime3", "18:10", 3],
      ["attendanceTime2", "20:05", 2],
      ["attendanceTime3", "17:50", 3],
    ] as const) {
      const el = await mount({ workerDay: twoBreaks() });
      const sent = watch(el);
      await fill(el, name, value);
      await fill(el, "attendanceReason", "Took the breaks at other times");
      await userEvent.click(send(el));
      expect(sent).toEqual([]);
      expect(times(el).map(({ error }) => error)).toEqual(
        times(el).map((_, index) => (index === moved ? "This break overlaps another break." : "")),
      );
      el.remove();
    }
  });

  const OVERLAP = "This shift overlaps another shift.";
  const PAST_NEXT = "The clock-out must be before the next clock-in.";
  it.each<[string, Times, Record<number, string>, number, string]>([
    ["the earlier shift's clock-out", twoShifts, { 1: "20:00" }, 1, PAST_NEXT],
    ["the later shift's clock-in", twoShifts, { 2: "15:00" }, 2, OVERLAP],
    ["both of those", twoShifts, { 1: "20:00", 2: "18:00" }, 2, OVERLAP],
    ["a clock-in moved before the other shift", twoShifts, { 2: "11:00" }, 2, OVERLAP],
    ["neither, the earlier shift having no clock-out", firstStillOpen, { 3: "22:00" }, 2, OVERLAP],
    ["a clock-out at the next clock-in", twoShifts, { 1: "19:10" }, 1, PAST_NEXT],
    ["a clock-in at the earlier clock-out", twoShifts, { 2: "15:30" }, 2, OVERLAP],
    [
      "a clock-in past its own clock-out",
      twoShifts,
      { 0: "16:00" },
      0,
      "The clock-out must be after the clock-in.",
    ],
  ])("refuses overlapping shifts on the time typed: %s", async (_, day, typed, marked, words) => {
    const el = await mount({ workerDay: fixDay(day) });
    const sent = watch(el);
    for (const [index, value] of Object.entries(typed))
      await fill(el, `attendanceTime${index}`, value);
    await fill(el, "attendanceReason", "Typed it wrong");
    await userEvent.click(send(el));
    expect(sent).toEqual([]);
    expect(times(el).map(({ error }) => error)).toEqual(
      times(el).map((_, index) => (index === marked ? words : "")),
    );
  });

  it("sends another time beside recorded shifts that touch", async () => {
    const el = await mount({ workerDay: fixDay(touching) });
    const sent = watch(el);
    await fill(el, "attendanceTime0", "11:50");
    await fill(el, "attendanceReason", "Started early");
    await userEvent.click(send(el));
    expect(sent).toHaveLength(1);
  });

  const BREAK_OUTSIDE = "The break must be inside its shift.";
  it.each<[string, Record<number, string>, number]>([
    ["the break end moved to the clock-out", { 2: "21:20" }, 2],
    ["the clock-out moved to the break end", { 3: "20:45" }, 2],
    ["the break start moved to the clock-in", { 1: "17:10" }, 1],
    ["the clock-in moved to the break start", { 0: "20:15" }, 1],
  ])("refuses a recorded break touching its shift's start or end: %s", async (_, typed, marked) => {
    const el = await mount({ workerDay: withBreak() });
    const sent = watch(el);
    for (const [index, value] of Object.entries(typed))
      await fill(el, `attendanceTime${index}`, value);
    await fill(el, "attendanceReason", "Break at the edge of the shift");
    await userEvent.click(send(el));
    expect(sent).toEqual([]);
    expect(times(el).map(({ error }) => error)).toEqual(
      times(el).map((_, index) => (index === marked ? BREAK_OUTSIDE : "")),
    );
  });

  it("refuses a clock-out moved to the second 02:15 past the next clock-in, beside the clock-out", async () => {
    const day = fixDay(
      [
        ["in", "2026-10-25T01:45"],
        ["out", "2026-10-25T02:15"],
        ["in", "2026-10-25T02:30"],
        ["out", "2026-10-25T04:00"],
      ],
      "2026-10-25",
    );
    for (const { entry } of day.record.entries.slice(0, 3)) {
      const at = new Date(Date.parse(entry.eventAt) - 3_600_000).toISOString();
      Object.assign(entry, { eventAt: at, recordedAt: at, offsetMinutes: 120 });
    }
    const el = await mount({ workerDay: day });
    await chooseOffset(el, 1, "+01:00");
    await fill(el, "attendanceReason", "Left after the clocks went back");
    await userEvent.click(send(el));
    expect(times(el).map(({ error }) => error)).toEqual(["", PAST_NEXT, "", ""]);
  });

  it("keeps an untouched clock-out where it was, refusing a clock-in typed after it on the clock-in", async () => {
    const el = await mount({
      workerDay: fixDay([
        ["in", "2026-11-26T17:10"],
        ["out", "2026-11-26T21:20"],
      ]),
    });
    const sent = watch(el);
    await fill(el, "attendanceTime0", "22:00");
    await fill(el, "attendanceReason", "Started late");
    expect(times(el)[1]!.helpText).toBe("");
    expect(root(el).querySelector(".preview")).toBeNull();
    await userEvent.click(send(el));
    expect(sent).toEqual([]);
    expect(times(el).map(({ error }) => error)).toEqual([
      "The clock-out must be after the clock-in.",
      "",
    ]);
  });

  it("shows an open overnight shift's after-midnight break, counts it, and sends its change by its own entry", async () => {
    const day = fixDay([["in", "2026-11-26T20:00"]]);
    day.clockOutPreviewEntries = fixDay([
      ["break_start", "2026-11-27T00:30"],
      ["break_end", "2026-11-27T01:00"],
    ]).record.entries.map(({ entry }) => entry);
    const el = await mount({ workerDay: day, missingKinds: ["out"] });
    expect(times(el).map(({ label, value }) => [label, value])).toEqual([
      ["Clocked in", "20:00"],
      ["Break start", "00:30"],
      ["Break end", "01:00"],
      ["Clocked out", ""],
    ]);
    await fill(el, "attendanceTime3", "02:00");
    expect(root(el).querySelector(".preview")!.textContent).toBe(
      "Worked would be 5 hours and 30 minutes.",
    );
    const sent = watch(el);
    await fill(el, "attendanceTime1", "00:40");
    await fill(el, "attendanceReason", "Forgot to clock out.");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail)).toEqual([
      {
        date: "2026-11-26",
        reason: "Forgot to clock out.",
        changes: [
          {
            target: { entryId: "break_start-0" },
            at: "2026-11-26T23:40:00.000Z",
            offsetMinutes: 60,
          },
          { target: { missingKind: "out" }, at: "2026-11-27T01:00:00.000Z", offsetMinutes: 60 },
        ],
      },
    ]);
  });

  it("keeps the other occurrence of a repeated hour chosen on one time while another time is edited", async () => {
    const day = fixDay(
      [
        ["in", "2026-10-24T22:00"],
        ["break_start", "2026-10-25T02:10"],
        ["break_end", "2026-10-25T02:40"],
        ["out", "2026-10-25T04:00"],
      ],
      "2026-10-24",
    );
    const [clockIn, breakStart] = day.record.entries;
    for (const [row, at] of [
      [clockIn!, "2026-10-24T20:00:00.000Z"],
      [breakStart!, "2026-10-25T00:10:00.000Z"],
    ] as const)
      Object.assign(row.entry, { eventAt: at, recordedAt: at, offsetMinutes: 120 });
    const el = await mount({ workerDay: day });
    const chooser = root(el).querySelector('[name="attendanceOffset1"]') as HTMLElement & {
      value: string;
    };
    expect(chooser.value).toBe("120");
    await chooseOffset(el, 1, "+01:00");
    await fill(el, "attendanceTime3", "04:30");
    expect(chooser.value).toBe("60");
    const sent = watch(el);
    await fill(el, "attendanceReason", "Break after the clocks went back");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail.changes)).toEqual([
      [
        { target: { entryId: "break_start-1" }, at: "2026-10-25T01:10:00.000Z", offsetMinutes: 60 },
        { target: { entryId: "out-3" }, at: "2026-10-25T03:30:00.000Z", offsetMinutes: 60 },
      ],
    ]);
  });

  it("refuses a clock-out typed past the next shift's clock-in, beside the clock-out", async () => {
    const el = await mount({
      workerDay: { ...evening(), nextClockIn: { at: "2026-11-27T03:30:00Z", offsetMinutes: 60 } },
    });
    const sent = watch(el);
    await fill(el, "attendanceTime1", "05:30");
    await fill(el, "attendanceReason", "Stayed for the delivery");
    await userEvent.click(send(el));
    expect(sent).toEqual([]);
    expect(times(el).map(({ error }) => error)).toEqual([
      "",
      "The clock-out must be before the next clock-in.",
    ]);
    await fill(el, "attendanceTime1", "04:20");
    expect(times(el)[1]!.error).toBe("");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail.changes)).toEqual([
      [{ target: { entryId: "out-1" }, at: "2026-11-27T03:20:00.000Z", offsetMinutes: 60 }],
    ]);
  });

  it("draws the day line, the next-day line and the Worked line at the frames' 14 px", async () => {
    const el = await mount({ workerDay: evening() });
    await fill(el, "attendanceTime1", "00:30");
    const out = times(el)[1]!;
    await out.updateComplete;
    const lines = [
      root(el).querySelector("wt-dialog")!.shadowRoot!.querySelector('[part="description"]')!,
      out.shadowRoot!.querySelector(".help-text")!,
      root(el).querySelector(".preview")!,
    ];
    expect(lines.map((line) => getComputedStyle(line).fontSize)).toEqual(["14px", "14px", "14px"]);
  });

  it("grows the Why box with its text and draws no resize handle", async () => {
    const el = await mount({ workerDay: evening() });
    const why = root(el).querySelector<HTMLElementTagNameMap["wt-textarea"]>(
      'wt-textarea[name="attendanceReason"]',
    )!;
    expect(why.autogrow).toBe(true);
    expect(getComputedStyle(why.shadowRoot!.querySelector("textarea")!).resize).toBe("none");
  });

  it("starts the next-day line under the time's first digit, and leaves a refusal at the field's edge", async () => {
    const el = await mount({ workerDay: evening() });
    await fill(el, "attendanceTime1", "00:30");
    const out = times(el)[1]!;
    await out.updateComplete;
    const input = out.shadowRoot!.querySelector("input")!;
    const textStart = (node: Element) =>
      node.getBoundingClientRect().left + parseFloat(getComputedStyle(node).paddingLeft);
    const help = out.shadowRoot!.querySelector('[part="help-text"]')!;
    expect(textStart(help)).toBeCloseTo(textStart(input), 0);

    out.error = "Refused.";
    await out.updateComplete;
    const refusal = out.shadowRoot!.querySelector('[part="error"]')!;
    expect(textStart(refusal)).toBeCloseTo(out.getBoundingClientRect().left, 0);
  });

  it("wraps the Spanish Worked line on the phone without leaving its last word alone", async () => {
    await atWidth(390, async () => {
      const el = await mount({ workerDay: evening(), locale: "es-ES" });
      await fill(el, "attendanceTime1", "00:10");
      const preview = root(el).querySelector(".preview")!;
      const text = [...preview.childNodes].find((node) => node.nodeType === Node.TEXT_NODE)!;
      const lineOf = (word: string) => {
        const at = text.textContent!.lastIndexOf(word);
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + word.length);
        return Math.round(range.getBoundingClientRect().top);
      };
      expect(text.textContent).toContain("4 horas y 10 minutos.");
      expect(lineOf("minutos.")).toBeGreaterThan(lineOf("y"));
      expect(lineOf("10")).toBe(lineOf("minutos."));
      el.remove();
    });
  });

  it("stacks Cancel above Send for approval and the break times on the phone, side by side on the till", async () => {
    const layout = (width: number) =>
      atWidth(width, async () => {
        const el = await mount({ workerDay: withBreak() });
        const actions = root(el).querySelector("wt-form-actions")!;
        const [start, end] = times(el)
          .slice(1, 3)
          .map((field) => field.getBoundingClientRect());
        const cancel = root(el).querySelector("[data-cancel]")!.getBoundingClientRect();
        const save = send(el).getBoundingClientRect();
        const result = {
          stacked: actions.stacked,
          cancelAbove: cancel.bottom <= save.top,
          breaksSideBySide: end!.left > start!.right - 1 && end!.top === start!.top,
        };
        el.remove();
        return result;
      });
    expect(await layout(390)).toEqual({
      stacked: true,
      cancelAbove: true,
      breaksSideBySide: false,
    });
    expect(await layout(1024)).toEqual({
      stacked: false,
      cancelAbove: false,
      breaksSideBySide: true,
    });
  });
});

it("requires a department for a forgotten shift only outside the rota", async () => {
  const workerDay = fixDay([]);
  workerDay.tipChoices = [
    {
      start: Date.parse("2026-11-26T09:00Z"),
      end: Date.parse("2026-11-26T14:00Z"),
      departments: [
        { id: "bar", name: "Bar" },
        { id: "deli", name: "Deli" },
      ],
    },
  ];
  const el = await mount({ workerDay });
  const seen = watch(el);
  expect(root(el).querySelectorAll("wt-choice-tile")).toHaveLength(3);
  await fill(el, "attendanceTime0", "10:00");
  await fill(el, "attendanceTime1", "18:00");
  await fill(el, "attendanceReason", "Missed my shift.");
  expect(send(el).disabled).toBe(true);
  const choices = () => [...root(el).querySelectorAll("wt-choice-tile")];
  expect(choices().map((c) => [c.label, c.selected])).toEqual([
    ["Bar", false],
    ["Deli", false],
    ["Both", false],
  ]);
  await userEvent.click(choices()[1]!);
  await userEvent.click(send(el));
  expect(seen[0]!.detail.tipDepartment).toBe("deli");
  await userEvent.click(choices()[2]!);
  await userEvent.click(send(el));
  expect(seen[1]!.detail.tipDepartment).toBeNull();
  await fill(el, "attendanceTime0", "15:00");
  expect(choices()).toHaveLength(0);
  await userEvent.click(send(el));
  expect(seen[2]!.detail).not.toHaveProperty("tipDepartment");
});

it("waits for the clock-in before asking about departments on a rota day", async () => {
  const workerDay = fixDay([]);
  workerDay.rotaShifts = [rotaShift("2026-11-26T10:00", "2026-11-26T16:00")];
  workerDay.tipChoices = [
    {
      start: Date.parse("2026-11-26T15:00Z"),
      end: Date.parse("2026-11-27T05:00Z"),
      departments: [
        { id: "bar", name: "Bar" },
        { id: "deli", name: "Deli" },
      ],
    },
  ];
  const el = await mount({ workerDay });
  const asks = () =>
    [...root(el).querySelectorAll("wt-choice-tile")].some((tile) => tile.label === "Deli");
  expect(asks()).toBe(false);
  await fill(el, "attendanceTime0", "10:00");
  expect(asks()).toBe(false);
  await fill(el, "attendanceTime0", "16:00");
  expect(asks()).toBe(true);
});
