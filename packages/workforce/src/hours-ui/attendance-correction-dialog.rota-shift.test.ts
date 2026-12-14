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
const asked = (shift: ReturnType<typeof rotaShift>) => ({ ...shift, dayStarts: "05:00" });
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
