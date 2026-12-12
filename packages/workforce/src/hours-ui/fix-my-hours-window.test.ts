import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cleanup, mount as mountElement } from "@waitron/ui/src/test-helpers.js";
import { fixDay } from "../../test/fix-my-hours-fixtures.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";
import "./attendance-correction-dialog.js";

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

async function mount(props: Partial<AttendanceCorrectionDialog>) {
  const el = (await mountElement(
    "<workforce-attendance-correction-dialog></workforce-attendance-correction-dialog>",
  )) as AttendanceCorrectionDialog;
  Object.assign(el, { open: true, timeZone: "Europe/Madrid", initialChanges: [], ...props });
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return el;
}
const root = (el: AttendanceCorrectionDialog) => el.shadowRoot!;
const times = (el: AttendanceCorrectionDialog) => [
  ...root(el).querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]'),
];
const send = (el: AttendanceCorrectionDialog) =>
  root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-save]")!;
async function fill(el: AttendanceCorrectionDialog, name: string, value: string) {
  const control = root(el).querySelector<HTMLElement & { updateComplete: Promise<unknown> }>(
    `[name="${name}"]`,
  )!;
  await control.updateComplete;
  const input = control.shadowRoot!.querySelector<HTMLElement>("input, textarea")!;
  await userEvent.fill(page.elementLocator(input), value);
  await el.updateComplete;
}
function watch(el: AttendanceCorrectionDialog) {
  const seen: CustomEvent[] = [];
  el.addEventListener("correction-save", (event) => seen.push(event as CustomEvent));
  return seen;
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

  it("shows a time earlier than the clock-in as the next day, under its field and tied to it", async () => {
    for (const [locale, next, worked] of [
      ["en-GB", "Fri 27 Nov", "Worked would be 4 hours and 30 minutes."],
      ["es-ES", "vie 27 nov", "El tiempo trabajado sería de 4 horas y 30 minutos."],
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
    expect(times(el)[1]!.error).toBe("Keep the break inside its shift.");
  });

  it("refuses a clock-out at the clock-in's own minute without asking for dates", async () => {
    const el = await mount({ workerDay: evening() });
    const sent = watch(el);
    await fill(el, "attendanceTime1", "20:00");
    await fill(el, "attendanceReason", "Typed the same time");
    await userEvent.click(send(el));
    expect(sent).toEqual([]);
    expect(times(el)[1]!.error).toBe("Clock out after you clock in.");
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
