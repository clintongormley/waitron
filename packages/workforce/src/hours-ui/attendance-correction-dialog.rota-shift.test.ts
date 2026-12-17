import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanup } from "@waitron/ui/src/test-helpers.js";
import { fixDay, rotaShift } from "../../test/fix-my-hours-fixtures.js";
import {
  field,
  fill,
  mountDialog,
  save as send,
  watch,
} from "../../test/attendance-correction-dialog-helpers.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";

afterEach(cleanup);

const lunch = rotaShift("2026-11-26T12:00", "2026-11-26T15:30");
const dinner = rotaShift("2026-11-26T19:00", "2026-11-26T23:30");
const asked = (shift: ReturnType<typeof rotaShift>, businessDay = "2026-11-26") => ({
  ...shift,
  businessDay,
  dayStarts: "05:00",
});
const clockedLunch = () => ({
  ...fixDay([
    ["in", "2026-11-26T12:05"],
    ["out", "2026-11-26T15:30"],
  ]),
  rotaShifts: [lunch, dinner],
});

const mount = (props: Partial<AttendanceCorrectionDialog>) =>
  mountDialog({ initialChanges: [], ...props });
const pills = (el: AttendanceCorrectionDialog) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>(
    'wt-choice-tile[variant="pill"]',
  ),
];
const time = (el: AttendanceCorrectionDialog, index: number) =>
  field(el, `attendanceTime${index}`) as HTMLElementTagNameMap["wt-input"];
const values = (el: AttendanceCorrectionDialog) =>
  [
    ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]'),
  ].map(({ label, value }) => [label, value]);
const pressed = async (pill: HTMLElementTagNameMap["wt-choice-tile"]) => {
  await pill.updateComplete;
  return pill.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed");
};
async function tap(el: AttendanceCorrectionDialog) {
  await userEvent.click(pills(el)[0]!);
  await el.updateComplete;
}

describe("Fix my hours from a rota shift never clocked", () => {
  it("opens the day's times with the shift's empty times in their place and only that shift's pill", async () => {
    const el = await mount({ workerDay: clockedLunch(), rotaShift: asked(dinner) });
    expect(values(el)).toEqual([
      ["Clocked in", "12:05"],
      ["Clocked out", "15:30"],
      ["Clocked in", ""],
      ["Clocked out", ""],
    ]);
    expect(pills(el).map(({ label }) => label)).toEqual(["Rota 19:00–23:30"]);
    const before = await mount({
      workerDay: clockedLunch(),
      rotaShift: asked(rotaShift("2026-11-26T08:00", "2026-11-26T11:00")),
    });
    expect(values(before).map(([, value]) => value)).toEqual(["", "", "12:05", "15:30"]);
  });

  it("offers one empty clock-in and clock-out on a day with no times", async () => {
    const el = await mount({
      workerDay: { ...fixDay([]), rotaShifts: [dinner] },
      rotaShift: asked(dinner),
    });
    expect(values(el)).toEqual([
      ["Clocked in", ""],
      ["Clocked out", ""],
    ]);
    await tap(el);
    expect(values(el).map(([, value]) => value)).toEqual(["19:00", "23:30"]);
  });

  it("fills both times with one tap, keeps Send for approval pale until both times and Why are filled, and sends both with the date", async () => {
    const el = await mount({ workerDay: clockedLunch(), rotaShift: asked(dinner) });
    const sent = watch(el);
    await fill(el, "attendanceReason", "Forgot to clock in for dinner.");
    await fill(el, "attendanceTime2", "19:00");
    expect(send(el).disabled).toBe(true);
    await fill(el, "attendanceTime2", "");
    await tap(el);
    expect(values(el).map(([, value]) => value)).toEqual(["12:05", "15:30", "19:00", "23:30"]);
    expect(await pressed(pills(el)[0]!)).toBe("true");
    expect(send(el).disabled).toBe(false);
    await fill(el, "attendanceReason", "");
    expect(send(el).disabled).toBe(true);
    await fill(el, "attendanceReason", "Forgot to clock in for dinner.");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail)).toEqual([
      {
        date: "2026-11-26",
        reason: "Forgot to clock in for dinner.",
        changes: [
          { target: { missingKind: "in" }, at: "2026-11-26T18:00:00.000Z", offsetMinutes: 60 },
          { target: { missingKind: "out" }, at: "2026-11-26T22:30:00.000Z", offsetMinutes: 60 },
        ],
      },
    ]);
  });

  it("fills the shift's empty times, not an open shift clocked in at the same time, and shows the pill pressed from them", async () => {
    const el = await mount({
      workerDay: { ...fixDay([["in", "2026-11-26T19:00"]]), rotaShifts: [dinner] },
      rotaShift: asked(dinner),
    });
    expect(values(el).map(([, value]) => value)).toEqual(["19:00", "", "", ""]);
    await tap(el);
    expect(values(el).map(([, value]) => value)).toEqual(["19:00", "", "19:00", "23:30"]);
    expect(await pressed(pills(el)[0]!)).toBe("true");
    await fill(el, "attendanceReason", "Forgot to clock in for dinner.");
    expect(send(el).disabled).toBe(false);
    await tap(el);
    expect(values(el).map(([, value]) => value)).toEqual(["19:00", "", "", ""]);
    expect(await pressed(pills(el)[0]!)).toBe("false");
  });

  it("fills a night shift on its own date and counts it before the later recorded shift", async () => {
    const night = rotaShift("2026-11-26T00:30", "2026-11-26T03:00");
    const el = await mount({ workerDay: clockedLunch(), rotaShift: asked(night, "2026-11-25") });
    expect(values(el).map(([, value]) => value)).toEqual(["", "", "12:05", "15:30"]);
    await tap(el);
    expect(await pressed(pills(el)[0]!)).toBe("true");
    expect(el.shadowRoot!.querySelector(".preview")?.textContent).toBe(
      "Worked would be 5 hours and 55 minutes.",
    );
    await fill(el, "attendanceTime0", "00:35");
    await fill(el, "attendanceReason", "Opened late.");
    const sent = watch(el);
    await userEvent.click(send(el));
    expect(sent[0]!.detail.changes).toEqual([
      { target: { missingKind: "in" }, at: "2026-11-25T23:35:00.000Z", offsetMinutes: 60 },
      { target: { missingKind: "out" }, at: "2026-11-26T02:00:00.000Z", offsetMinutes: 60 },
    ]);
  });

  it.each([
    ["out", "Clocked out", "03:00", "2026-11-27T02:00:00.000Z"],
    ["in", "Clocked in", "19:00", "2026-11-26T18:00:00.000Z"],
  ] as const)(
    "fills and sends just the outstanding %s alongside the recorded day",
    async (kind, label, value, at) => {
      const shift = rotaShift("2026-11-26T19:00", "2026-11-27T03:00");
      const el = await mount({
        workerDay: clockedLunch(),
        rotaShift: asked(shift),
        missingKinds: [kind],
      });
      expect(values(el)).toEqual([
        ["Clocked in", "12:05"],
        ["Clocked out", "15:30"],
        [label, ""],
      ]);
      await fill(el, "attendanceReason", "Worked late.");
      expect(send(el).disabled).toBe(true);
      await tap(el);
      expect(time(el, 2).value).toBe(value);
      expect(await pressed(pills(el)[0]!)).toBe("true");
      await tap(el);
      expect(time(el, 2).value).toBe("");
      await tap(el);
      const sent = watch(el);
      await userEvent.click(send(el));
      expect(sent.map(({ detail }) => detail)).toEqual([
        {
          date: "2026-11-26",
          reason: "Worked late.",
          changes: [{ target: { missingKind: kind }, at, offsetMinutes: 60 }],
        },
      ]);
    },
  );

  it("refuses beside the field a clock-in typed after midnight for the shift, dated the next day", async () => {
    const el = await mount({ workerDay: clockedLunch(), rotaShift: asked(dinner) });
    const sent = watch(el);
    await fill(el, "attendanceTime2", "00:30");
    await fill(el, "attendanceTime3", "03:00");
    await time(el, 2).updateComplete;
    expect(time(el, 2).helpText).toBe("Fri 27 Nov");
    await fill(el, "attendanceReason", "Covered the night.");
    send(el).click();
    await el.updateComplete;
    expect(sent).toEqual([]);
    expect(time(el, 2).error).toBe("A new shift can’t start after midnight.");
  });
});

it("offers one clock-out if the requested clock-in has been approved", async () => {
  const el = await mount({
    workerDay: fixDay([["in", "2026-11-26T19:00"]]),
    rotaShift: asked(dinner),
    missingKinds: ["out"],
  });
  expect(values(el)).toEqual([
    ["Clocked in", "19:00"],
    ["Clocked out", ""],
  ]);
  await tap(el);
  expect(values(el)).toEqual([
    ["Clocked in", "19:00"],
    ["Clocked out", "23:30"],
  ]);
});

it("does not claim zero worked minutes for an outstanding clock-out with no recorded start", async () => {
  const el = await mount({
    workerDay: fixDay([]),
    rotaShift: asked(dinner),
    missingKinds: ["out"],
  });
  await tap(el);
  expect(el.shadowRoot!.querySelector(".preview")?.textContent).toBeUndefined();
});

it.each([
  [dinner, "00:30", "2026-11-26T23:30:00.000Z"],
  [rotaShift("2026-11-26T19:00", "2026-11-27T03:00"), "23:30", "2026-11-26T22:30:00.000Z"],
] as const)(
  "dates a clock-out for %o by the edited time %s with the start pending",
  async (shift, value, at) => {
    const el = await mount({
      workerDay: fixDay([]),
      rotaShift: asked(shift),
      missingKinds: ["out"],
    });
    await fill(el, "attendanceTime0", value);
    await fill(el, "attendanceReason", "Left at a different time.");
    const sent = watch(el);
    await userEvent.click(send(el));
    expect(sent[0]!.detail.changes[0]!.at).toBe(at);
  },
);

it.each([true, false])(
  "never moves a pre-midnight start to the next evening (end pending %s)",
  async (pending) => {
    const night = rotaShift("2026-11-26T00:30", "2026-11-26T03:00");
    const el = await mount({
      workerDay: clockedLunch(),
      rotaShift: asked(night, "2026-11-25"),
      missingKinds: pending ? ["in"] : [],
    });
    await tap(el);
    await fill(el, "attendanceTime0", "23:50");
    await fill(el, "attendanceReason", "Started early.");
    const sent = watch(el);
    send(el).click();
    await el.updateComplete;
    expect(time(el, 0).error).toBeFalsy();
    expect(sent.map(({ detail }) => detail)).toEqual([
      {
        date: "2026-11-26",
        reason: "Started early.",
        changes: [
          { target: { missingKind: "in" }, at: "2026-11-25T22:50:00.000Z", offsetMinutes: 60 },
          ...(pending
            ? []
            : [
                {
                  target: { missingKind: "out" },
                  at: "2026-11-26T02:00:00.000Z",
                  offsetMinutes: 60,
                },
              ]),
        ],
      },
    ]);
    expect(el.shadowRoot!.querySelector(".preview")?.textContent).toBe(
      pending ? undefined : "Worked would be 6 hours and 35 minutes.",
    );
  },
);

it("leaves a later shift open when filling the night shift's outstanding clock-out", async () => {
  const night = rotaShift("2026-11-26T00:30", "2026-11-26T03:00");
  const el = await mount({
    workerDay: fixDay([["in", "2026-11-26T12:05"]]),
    rotaShift: asked(night, "2026-11-25"),
    missingKinds: ["out"],
  });
  await tap(el);
  expect(values(el)).toEqual([
    ["Clocked out", "03:00"],
    ["Clocked in", "12:05"],
    ["Clocked out", ""],
  ]);
});
