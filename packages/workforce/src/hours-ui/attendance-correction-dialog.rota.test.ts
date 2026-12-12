import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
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

const evening = (...rota: ReturnType<typeof rotaShift>[]) => ({
  ...fixDay([
    ["in", "2026-11-26T17:10"],
    ["out", "2026-11-26T21:20"],
  ]),
  rotaShifts: rota,
});
const thursday = () => evening(rotaShift("2026-11-26T17:00", "2026-11-26T23:30"));
const twoShifts = () => ({
  ...fixDay([
    ["in", "2026-11-26T12:05"],
    ["out", "2026-11-26T15:30"],
    ["in", "2026-11-26T19:10"],
    ["out", "2026-11-26T21:20"],
  ]),
  rotaShifts: [
    rotaShift("2026-11-26T12:00", "2026-11-26T15:30"),
    rotaShift("2026-11-26T19:00", "2026-11-26T23:30"),
  ],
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
  ].map(({ value }) => value);
const pressed = async (pill: HTMLElementTagNameMap["wt-choice-tile"]) => {
  await pill.updateComplete;
  return pill.shadowRoot!.querySelector("button")!.getAttribute("aria-pressed");
};
const preview = (el: AttendanceCorrectionDialog) =>
  el.shadowRoot!.querySelector(".preview")!.textContent;
async function tap(el: AttendanceCorrectionDialog, index: number) {
  await userEvent.click(pills(el)[index]!);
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

describe("Fix my hours rota buttons", () => {
  it("shows no rota button on a day with no rota shift", async () => {
    for (const workerDay of [evening(), { ...evening(), rotaShifts: undefined }]) {
      const el = await mount({ workerDay });
      expect(pills(el)).toEqual([]);
      el.remove();
    }
  });

  it("shows no rota button when the window asks only why, or opens a single time", async () => {
    const reasonOnly = await mount({ workerDay: thursday(), reasonOnly: true });
    expect(pills(reasonOnly)).toEqual([]);
    const single = await mount({
      initialChanges: [{ target: { missingKind: "out" }, at: "", offsetMinutes: 0 }],
    });
    expect(pills(single)).toEqual([]);
  });

  it("shows the day's rota shift as one pill just above the times, in the window's language", async () => {
    const el = await mount({ workerDay: thursday() });
    expect(pills(el).map(({ label }) => label)).toEqual(["Rota 17:00–23:30"]);
    const rota = pills(el)[0]!;
    expect(
      rota.compareDocumentPosition(time(el, 0)) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(await pressed(rota)).toBe("false");
    const spanish = await mount({ workerDay: thursday(), locale: "es-ES" });
    expect(pills(spanish).map(({ label }) => label)).toEqual(["Cuadrante 17:00–23:30"]);
  });

  it("draws the pill's times with fixed-width digits", async () => {
    const el = await mount({ workerDay: thursday() });
    const [pill] = pills(el);
    await pill!.updateComplete;
    const label = pill!.shadowRoot!.querySelector('[part="label"]')!;
    expect(getComputedStyle(label).fontVariantNumeric).toBe("tabular-nums");
  });

  it("unpresses the pill when a time is changed after it", async () => {
    const el = await mount({ workerDay: thursday() });
    await tap(el, 0);
    await fill(el, "attendanceTime1", "22:45");
    expect(values(el)).toEqual(["17:00", "22:45"]);
    expect(await pressed(pills(el)[0]!)).toBe("false");
  });

  it("puts back the opened times on a second tap and unpresses the pill", async () => {
    const el = await mount({ workerDay: thursday() });
    await fill(el, "attendanceReason", "Stayed to close.");
    await tap(el, 0);
    expect(send(el).disabled).toBe(false);
    await tap(el, 0);
    expect(values(el)).toEqual(["17:10", "21:20"]);
    expect(preview(el)).toBe("Worked would be 4 hours and 10 minutes.");
    expect(await pressed(pills(el)[0]!)).toBe("false");
    expect(send(el).disabled).toBe(true);
  });

  it("gives each of two rota shifts a pill filling its own pair of times", async () => {
    const el = await mount({ workerDay: twoShifts() });
    expect(pills(el).map(({ label }) => label)).toEqual(["Rota 12:00–15:30", "Rota 19:00–23:30"]);
    await tap(el, 1);
    expect(values(el)).toEqual(["12:05", "15:30", "19:00", "23:30"]);
    expect([await pressed(pills(el)[0]!), await pressed(pills(el)[1]!)]).toEqual(["false", "true"]);
    await tap(el, 0);
    expect(values(el)).toEqual(["12:00", "15:30", "19:00", "23:30"]);
    expect([await pressed(pills(el)[0]!), await pressed(pills(el)[1]!)]).toEqual(["true", "true"]);
  });

  it("fills a shift still open with its rota shift, leaving the earlier shift as clocked", async () => {
    const el = await mount({
      workerDay: {
        ...fixDay([
          ["in", "2026-11-26T12:05"],
          ["out", "2026-11-26T15:30"],
          ["in", "2026-11-26T19:10"],
        ]),
        rotaShifts: [
          rotaShift("2026-11-26T12:00", "2026-11-26T15:30"),
          rotaShift("2026-11-26T19:00", "2026-11-26T23:30"),
        ],
      },
    });
    expect(values(el)).toEqual(["12:05", "15:30", "19:10", ""]);
    await tap(el, 1);
    expect(values(el)).toEqual(["12:05", "15:30", "19:00", "23:30"]);
  });

  it("shows a rota shift ending after midnight on the next day under Clocked out", async () => {
    const el = await mount({
      workerDay: evening(rotaShift("2026-11-26T20:00", "2026-11-27T00:30")),
    });
    expect(pills(el).map(({ label }) => label)).toEqual(["Rota 20:00–00:30 (+1)"]);
    await tap(el, 0);
    expect(values(el)).toEqual(["20:00", "00:30"]);
    await time(el, 1).updateComplete;
    expect([time(el, 0).helpText, time(el, 1).helpText]).toEqual(["", "Fri 27 Nov"]);
    expect(await pressed(pills(el)[0]!)).toBe("true");
  });

  it("fills the times with the rota's, shows the pill pressed, and sends them as the changed times", async () => {
    const el = await mount({ workerDay: thursday() });
    const sent = watch(el);
    await tap(el, 0);
    expect(values(el)).toEqual(["17:00", "23:30"]);
    expect(preview(el)).toBe("Worked would be 6 hours and 30 minutes.");
    expect(await pressed(pills(el)[0]!)).toBe("true");
    await fill(el, "attendanceReason", "Worked my rota shift.");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail)).toEqual([
      {
        date: "2026-11-26",
        reason: "Worked my rota shift.",
        changes: [
          { target: { entryId: "in-0" }, at: "2026-11-26T16:00:00.000Z", offsetMinutes: 60 },
          { target: { entryId: "out-1" }, at: "2026-11-26T22:30:00.000Z", offsetMinutes: 60 },
        ],
      },
    ]);
  });

  describe("on the day the clocks go back, for a rota starting at the first 02:45", () => {
    const clocksBack = (clockIn: string) => ({
      ...fixDay(
        [
          ["in", `2026-10-25T${clockIn}`],
          ["out", "2026-10-25T04:00"],
        ],
        "2026-10-25",
      ),
      rotaShifts: [
        {
          ...rotaShift("2026-10-25T02:45", "2026-10-25T04:00"),
          startsAt: "2026-10-25T00:45:00.000Z",
          startsOffsetMinutes: 120,
        },
      ],
    });
    const occurrence = (el: AttendanceCorrectionDialog) =>
      (field(el, "attendanceOffset0") as HTMLElementTagNameMap["wt-combobox"]).value;

    it("leaves the pill unpressed beside a clock-in at the second, fills the first, and puts the second back", async () => {
      const el = await mount({ workerDay: clocksBack("02:45") });
      expect([await pressed(pills(el)[0]!), occurrence(el)]).toEqual(["false", "60"]);
      await tap(el, 0);
      expect([await pressed(pills(el)[0]!), occurrence(el)]).toEqual(["true", "120"]);
      await tap(el, 0);
      expect([await pressed(pills(el)[0]!), occurrence(el)]).toEqual(["false", "60"]);
    });

    it("sends the rota's own 02:45 without asking which one", async () => {
      const el = await mount({ workerDay: clocksBack("03:05") });
      const sent = watch(el);
      await tap(el, 0);
      await fill(el, "attendanceReason", "Worked my rota shift.");
      await userEvent.click(send(el));
      expect(sent.map(({ detail }) => detail.changes)).toEqual([
        [{ target: { entryId: "in-0" }, at: "2026-10-25T00:45:00.000Z", offsetMinutes: 120 }],
      ]);
    });
  });

  it("sends the rota's times at the venue's offset when the rota was stored at another", async () => {
    const rota = rotaShift("2026-11-26T17:00", "2026-11-26T23:30");
    const el = await mount({
      workerDay: evening({
        ...rota,
        startsAt: "2026-11-26T15:00:00.000Z",
        startsOffsetMinutes: 120,
      }),
    });
    const sent = watch(el);
    await tap(el, 0);
    await fill(el, "attendanceReason", "Worked my rota shift.");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail.changes)).toEqual([
      [
        { target: { entryId: "in-0" }, at: "2026-11-26T16:00:00.000Z", offsetMinutes: 60 },
        { target: { entryId: "out-1" }, at: "2026-11-26T22:30:00.000Z", offsetMinutes: 60 },
      ],
    ]);
  });

  it("sends two rota shifts that touch, filled with both pills", async () => {
    const el = await mount({
      workerDay: {
        ...twoShifts(),
        rotaShifts: [
          rotaShift("2026-11-26T12:00", "2026-11-26T16:00"),
          rotaShift("2026-11-26T16:00", "2026-11-26T20:00"),
        ],
      },
    });
    const sent = watch(el);
    await tap(el, 0);
    await tap(el, 1);
    expect(values(el)).toEqual(["12:00", "16:00", "16:00", "20:00"]);
    await fill(el, "attendanceReason", "Worked both rota shifts.");
    await userEvent.click(send(el));
    expect(sent.map(({ detail }) => detail.changes.length)).toEqual([4]);
  });

  it("disables the pills while the window is busy or blocked", async () => {
    for (const state of [{ busy: true }, { blocked: true }]) {
      const el = await mount({ workerDay: thursday(), ...state });
      expect(pills(el).map(({ disabled }) => disabled)).toEqual([true]);
      el.remove();
    }
  });

  it("puts the second pill under the first on a phone, and beside it on the till", async () => {
    const placed = () =>
      atWidth(390, async () => {
        const el = await mount({ workerDay: twoShifts() });
        const [first, second] = pills(el).map((pill) => pill.getBoundingClientRect());
        el.remove();
        return [second!.top >= first!.bottom, second!.left === first!.left];
      });
    expect(await placed()).toEqual([true, true]);
    const wide = await atWidth(1024, async () => {
      const el = await mount({ workerDay: twoShifts() });
      const [first, second] = pills(el).map((pill) => pill.getBoundingClientRect());
      return [second!.top === first!.top, second!.left - first!.right];
    });
    expect(wide).toEqual([true, 8]);
  });
});
