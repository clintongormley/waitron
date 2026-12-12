import { LitElement, html } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { cleanup, mount as mountElement } from "@waitron/ui/src/test-helpers.js";
import { fixDay, rotaShift } from "../../test/fix-my-hours-fixtures.js";
import {
  fill,
  mountDialog,
  save as send,
  watch,
} from "../../test/attendance-correction-dialog-helpers.js";
import { hoursView } from "../../test/hours-view-fixtures.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";

afterEach(cleanup);

type Times = Parameters<typeof fixDay>[0];
const at = (time: string) => `2026-11-26T${time}`;
const day = (...times: [kind: Times[number][0], time: string, automatic?: boolean][]) =>
  fixDay(times.map(([kind, time, automatic]) => [kind, at(time), automatic]));
const evening = () => day(["in", "17:10"], ["out", "21:20"]);
const withBreak = () =>
  day(["in", "17:00"], ["break_start", "20:00"], ["break_end", "20:15"], ["out", "22:00"]);
const twoShifts = () => ({
  ...day(["in", "12:05"], ["out", "15:30"], ["in", "19:10"], ["out", "21:20"]),
  rotaShifts: [rotaShift(at("12:00"), at("15:30")), rotaShift(at("19:00"), at("23:30"))],
});

const mount = (props: Partial<AttendanceCorrectionDialog>) =>
  mountDialog({ initialChanges: [], ...props });
const times = (el: AttendanceCorrectionDialog) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]'),
];
const values = (el: AttendanceCorrectionDialog) => times(el).map(({ value }) => value);
const errors = (el: AttendanceCorrectionDialog) => times(el).map(({ error }) => error);
const buttons = (el: AttendanceCorrectionDialog, text: string) =>
  [...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-button"]>("wt-button")].filter(
    (button) => button.textContent!.trim() === text,
  );
const adds = (el: AttendanceCorrectionDialog) => buttons(el, "Add a break");
const removes = (el: AttendanceCorrectionDialog) => buttons(el, "Remove added break");
const worked = (el: AttendanceCorrectionDialog) =>
  el.shadowRoot!.querySelector(".preview")?.textContent;
const pills = (el: AttendanceCorrectionDialog) => [
  ...el.shadowRoot!.querySelectorAll<HTMLElementTagNameMap["wt-choice-tile"]>("wt-choice-tile"),
];
async function click(el: AttendanceCorrectionDialog, target: HTMLElement) {
  await userEvent.click(target);
  await el.updateComplete;
}
const added = (kind: "break_start" | "break_end", utc: string) => ({
  target: { missingKind: kind },
  at: `2026-11-26T${utc}:00.000Z`,
  offsetMinutes: 60,
});
/** Adds a break to the first shift, whose empty Break start lands at `start`, and presses Send. */
async function sendWithBreak(
  el: AttendanceCorrectionDialog,
  start: number,
  from: string,
  to: string,
) {
  const sent = watch(el);
  await click(el, adds(el)[0]!);
  await fill(el, `attendanceTime${start}`, from);
  await fill(el, `attendanceTime${start + 1}`, to);
  await fill(el, "attendanceReason", "Forgot my break.");
  await click(el, send(el));
  return sent;
}
const OVERLAP = "This break overlaps another break.";
const OUTSIDE = "The break must be inside its shift.";
const REQUIRED = "Enter a valid time.";

describe("Fix my hours Add a break", () => {
  it("puts an empty break before the clock-out with the cursor in Break start, changing neither Worked nor Send", async () => {
    const el = await mount({ workerDay: evening() });
    await fill(el, "attendanceReason", "Forgot my break.");
    await click(el, adds(el)[0]!);
    expect(times(el).map(({ label, value, required }) => [label, value, required])).toEqual([
      ["Clocked in", "17:10", true],
      ["Break start", "", true],
      ["Break end", "", true],
      ["Clocked out", "21:20", true],
    ]);
    expect(times(el)[1]!.parentElement!.parentElement!.className).toBe("fix-break-pair");
    expect(el.shadowRoot!.activeElement).toBe(times(el)[1]);
    expect(worked(el)).toBe("Worked would be 4 hours and 10 minutes.");
    expect(send(el).disabled).toBe(true);
  });

  it("counts the break once both times are typed and sends one request with exactly its two times", async () => {
    const el = await mount({ workerDay: evening() });
    const sent = watch(el);
    await click(el, adds(el)[0]!);
    await fill(el, "attendanceTime1", "20:15");
    expect(worked(el)).toBe("Worked would be 4 hours and 10 minutes.");
    await fill(el, "attendanceTime2", "20:45");
    expect(worked(el)).toBe("Worked would be 3 hours and 40 minutes.");
    expect(send(el).disabled).toBe(true);
    await fill(el, "attendanceReason", "I forgot to clock my break.");
    expect(send(el).disabled).toBe(false);
    await click(el, send(el));
    expect(sent.map(({ detail }) => detail)).toEqual([
      {
        date: "2026-11-26",
        reason: "I forgot to clock my break.",
        changes: [added("break_start", "19:15"), added("break_end", "19:45")],
      },
    ]);
  });

  it("dates a break typed earlier than the clock-in on the next day", async () => {
    const el = await mount({
      workerDay: fixDay([
        ["in", "2026-11-26T20:00"],
        ["out", "2026-11-27T02:00"],
      ]),
    });
    const sent = await sendWithBreak(el, 1, "23:50", "00:20");
    expect(times(el).map(({ helpText }) => helpText)).toEqual(["", "", "Fri 27 Nov", "Fri 27 Nov"]);
    expect(sent[0]!.detail.changes).toEqual([
      added("break_start", "22:50"),
      added("break_end", "23:20"),
    ]);
  });

  it("keeps each rota button on its own shift with a break added in the first", async () => {
    const el = await mount({ workerDay: twoShifts() });
    await click(el, adds(el)[0]!);
    await fill(el, "attendanceTime1", "13:00");
    await fill(el, "attendanceTime2", "13:20");
    expect(values(el)).toEqual(["12:05", "13:00", "13:20", "15:30", "19:10", "21:20"]);
    await click(el, pills(el)[1]!);
    expect(values(el)).toEqual(["12:05", "13:00", "13:20", "15:30", "19:00", "23:30"]);
    expect(pills(el).map(({ selected }) => selected)).toEqual([false, true]);
    await click(el, pills(el)[0]!);
    expect(values(el)).toEqual(["12:00", "13:00", "13:20", "15:30", "19:00", "23:30"]);
    expect(pills(el).map(({ selected }) => selected)).toEqual([true, true]);
    await click(el, pills(el)[0]!);
    await click(el, pills(el)[1]!);
    expect(values(el)).toEqual(["12:05", "13:00", "13:20", "15:30", "19:10", "21:20"]);
    expect(pills(el).map(({ selected }) => selected)).toEqual([false, false]);
  });

  it("leaves Send pale with an empty break in the first of two shifts, and goes quiet again once a change is undone", async () => {
    const el = await mount({ workerDay: twoShifts() });
    await fill(el, "attendanceReason", "Forgot my break.");
    await click(el, adds(el)[0]!);
    expect(send(el).disabled).toBe(true);
    await fill(el, "attendanceTime5", "21:30");
    expect(send(el).disabled).toBe(false);
    await fill(el, "attendanceTime5", "21:20");
    expect(send(el).disabled).toBe(true);
  });

  it("removes only the break added here, moving focus to that shift's Add a break", async () => {
    const el = await mount({ workerDay: withBreak() });
    expect(removes(el)).toEqual([]);
    await click(el, adds(el)[0]!);
    await fill(el, "attendanceTime3", "18:00");
    await click(el, adds(el)[0]!);
    await fill(el, "attendanceTime5", "21:00");
    expect(removes(el)).toHaveLength(2);
    await click(el, removes(el)[0]!);
    expect(values(el)).toEqual(["17:00", "20:00", "20:15", "21:00", "", "22:00"]);
    expect(el.shadowRoot!.activeElement).toBe(adds(el)[0]);
    await click(el, removes(el)[0]!);
    expect(values(el)).toEqual(["17:00", "20:00", "20:15", "22:00"]);
    expect(removes(el)).toEqual([]);
  });

  it("adds to the second shift and returns focus to its own Add a break", async () => {
    const el = await mount({ workerDay: twoShifts() });
    await click(el, adds(el)[1]!);
    expect(values(el)).toEqual(["12:05", "15:30", "19:10", "", "", "21:20"]);
    expect(el.shadowRoot!.activeElement).toBe(times(el)[3]);
    await click(el, removes(el)[0]!);
    expect(el.shadowRoot!.activeElement).toBe(adds(el)[1]);
  });

  it("offers Add a break only once the shift has both times, and keeps it while the shift holds one", async () => {
    const el = await mount({
      workerDay: day(["in", "17:10"]),
      missingKinds: ["out"],
    });
    expect(adds(el)).toEqual([]);
    await fill(el, "attendanceTime1", "22:00");
    expect(adds(el)).toHaveLength(1);
    await click(el, adds(el)[0]!);
    await fill(el, "attendanceTime3", "");
    await fill(el, "attendanceTime0", "");
    expect(adds(el)).toHaveLength(1);
    await click(el, removes(el)[0]!);
    expect(adds(el)).toEqual([]);
  });

  it("shows no Add a break in the single-time and Why only windows", async () => {
    const single = await mount({
      initialChanges: [{ target: { missingKind: "out" }, at: "", offsetMinutes: 0 }],
    });
    const reasonOnly = await mount({ workerDay: evening(), reasonOnly: true });
    expect([adds(single), adds(reasonOnly)]).toEqual([[], []]);
  });

  it("disables both buttons while the window is busy or blocked", async () => {
    for (const state of [{ busy: true }, { blocked: true }]) {
      const el = await mount({ workerDay: evening() });
      await click(el, adds(el)[0]!);
      Object.assign(el, state);
      await el.updateComplete;
      expect([adds(el)[0]!.disabled, removes(el)[0]!.disabled]).toEqual([true, true]);
      el.remove();
    }
  });

  it("accepts a break typed before one already recorded", async () => {
    const el = await mount({ workerDay: withBreak() });
    const sent = await sendWithBreak(el, 3, "18:00", "18:30");
    expect(errors(el)).toEqual(["", "", "", "", "", ""]);
    expect(worked(el)).toBe("Worked would be 4 hours and 15 minutes.");
    expect(sent[0]!.detail.changes).toEqual([
      added("break_start", "17:00"),
      added("break_end", "17:30"),
    ]);
  });

  it.each([
    ["around the recorded one", "19:30", "20:30", 4],
    ["starting inside the recorded one", "20:10", "20:40", 3],
    ["ending inside the recorded one", "19:30", "20:05", 4],
  ])("refuses a break %s, under a time the person typed", async (_, from, to, refused) => {
    const el = await mount({ workerDay: withBreak() });
    expect(await sendWithBreak(el, 3, from, to)).toEqual([]);
    expect(errors(el)).toEqual(errors(el).map((_, index) => (index === refused ? OVERLAP : "")));
  });

  it("refuses a break overlapping an earlier long one with a short one between them", async () => {
    const el = await mount({
      workerDay: day(
        ["in", "17:00"],
        ["break_start", "18:00"],
        ["break_end", "18:10"],
        ["break_start", "20:00"],
        ["break_end", "20:15"],
        ["out", "22:00"],
      ),
    });
    expect(await sendWithBreak(el, 5, "17:30", "20:05")).toEqual([]);
    expect(errors(el)).toEqual(["", "", "", "", "", "", OVERLAP, ""]);
  });

  it("refuses a recorded break moved over an earlier one, on the time that was moved", async () => {
    const el = await mount({
      workerDay: day(
        ["in", "17:00"],
        ["break_start", "18:00"],
        ["break_end", "18:15"],
        ["break_start", "20:00"],
        ["break_end", "20:15"],
        ["out", "22:00"],
      ),
    });
    await fill(el, "attendanceTime3", "17:50");
    await fill(el, "attendanceReason", "Took it earlier.");
    await click(el, send(el));
    expect(errors(el)).toEqual(["", "", "", OVERLAP, "", ""]);
  });

  it("refuses a break that ends before it starts, under its end", async () => {
    const el = await mount({ workerDay: evening() });
    expect(await sendWithBreak(el, 1, "20:45", "20:15")).toEqual([]);
    expect(errors(el)).toEqual(["", "", "The break must end after it starts.", ""]);
  });

  it("refuses Send under the empty break time when something else changed", async () => {
    const el = await mount({ workerDay: evening() });
    const sent = watch(el);
    await click(el, adds(el)[0]!);
    await fill(el, "attendanceTime1", "20:15");
    await fill(el, "attendanceTime3", "21:30");
    await fill(el, "attendanceReason", "Stayed later.");
    await click(el, send(el));
    expect(sent).toEqual([]);
    expect(errors(el)).toEqual(["", "", REQUIRED, ""]);
    expect(el.shadowRoot!.activeElement).toBe(times(el)[2]);
  });

  it("leaves a lone Break start out of Worked on a shift Waitron clocked out", async () => {
    const el = await mount({ workerDay: day(["in", "17:10"], ["out", "21:20", true]) });
    await click(el, adds(el)[0]!);
    await fill(el, "attendanceTime1", "20:15");
    expect(worked(el)).toBe("Worked would be 4 hours and 10 minutes.");
  });

  it("keeps checking the other times beside an empty break", async () => {
    const el = await mount({
      workerDay: {
        ...evening(),
        nextClockIn: { at: "2026-11-26T21:00:00.000Z", offsetMinutes: 60 },
      },
    });
    await click(el, adds(el)[0]!);
    await fill(el, "attendanceTime3", "22:30");
    await fill(el, "attendanceReason", "Stayed later.");
    await click(el, send(el));
    expect(errors(el).map(Boolean)).toEqual([false, true, true, true]);
    expect(errors(el).slice(1, 3)).toEqual([REQUIRED, REQUIRED]);
  });

  it("refuses a break after a recorded one that never ended, and accepts one before it", async () => {
    const unended = () => day(["in", "17:00"], ["break_start", "20:00"], ["out", "22:00", true]);
    const after = await mount({ workerDay: unended() });
    expect(await sendWithBreak(after, 2, "21:00", "21:15")).toEqual([]);
    expect(errors(after)).toEqual(["", "", OVERLAP, "", ""]);
    after.remove();
    const before = await mount({ workerDay: unended() });
    expect(await sendWithBreak(before, 2, "18:00", "18:15")).toHaveLength(1);
  });

  it.each([
    ["clock-in", "17:10", "17:30", 1],
    ["clock-out", "21:00", "21:20", 2],
  ])("refuses a break touching the %s's minute", async (_, from, to, refused) => {
    const el = await mount({ workerDay: evening() });
    expect(await sendWithBreak(el, 1, from, to)).toEqual([]);
    expect(errors(el)).toEqual(errors(el).map((_, index) => (index === refused ? OUTSIDE : "")));
  });

  it("still accepts a recorded break touching the clock-out", async () => {
    const el = await mount({ workerDay: withBreak() });
    const sent = watch(el);
    await fill(el, "attendanceTime3", "20:15");
    await fill(el, "attendanceReason", "Left after my break.");
    await click(el, send(el));
    expect(sent).toHaveLength(1);
  });

  it("closes without asking after an empty break, and asks once one time is typed", async () => {
    const app = (await mountElement("<add-break-leave-app></add-break-leave-app>")) as LeaveApp;
    const form = app.shadowRoot!.querySelector<AttendanceCorrectionDialog>(
      "workforce-attendance-correction-dialog",
    )!;
    await form.updateComplete;
    const question = () => app.shadowRoot!.querySelector("wt-unsaved-changes")!;
    await click(form, adds(form)[0]!);
    await fill(form, "attendanceTime1", "20:15");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => question().open).toBe(true);
    await userEvent.click(question().shadowRoot!.querySelector<HTMLElement>("[data-choice=keep]")!);
    await expect.poll(() => question().open).toBe(false);
    await fill(form, "attendanceTime1", "");
    const closed = new Promise((resolve) =>
      form.addEventListener("correction-cancel", resolve, { once: true }),
    );
    await userEvent.keyboard("{Escape}");
    await closed;
    expect(question().open).toBe(false);
  });

  it.each([390, 1024])(
    "draws both as 44 px text buttons, Add at the left and Remove at the right (%i px wide)",
    async (width) => {
      const size = [window.innerWidth, window.innerHeight] as const;
      await page.viewport(width, 844);
      try {
        const el = await mount({ workerDay: evening() });
        await click(el, adds(el)[0]!);
        const [start, end, out] = times(el)
          .slice(1)
          .map((input) => input.getBoundingClientRect());
        const look = async (button: HTMLElementTagNameMap["wt-button"]) => {
          await button.updateComplete;
          const control = button.shadowRoot!.querySelector<HTMLElement>(".control")!;
          const words = document.createRange();
          words.selectNodeContents(button);
          const { fontSize, fontWeight } = getComputedStyle(control);
          return {
            box: control.getBoundingClientRect(),
            words: words.getBoundingClientRect(),
            font: [fontSize, fontWeight],
          };
        };
        const add = await look(adds(el)[0]!);
        const remove = await look(removes(el)[0]!);
        expect([add.font, remove.font]).toEqual([
          ["14px", "600"],
          ["14px", "600"],
        ]);
        expect([add.box.height, remove.box.height]).toEqual([44, 44]);
        expect([add.box.top - out!.bottom, remove.box.top - end!.bottom]).toEqual([6, 4]);
        expect(out!.top - remove.box.bottom).toBe(4);
        expect([add.words.left - start!.left, end!.right - remove.words.right]).toEqual([1, 1]);
        const preview = el.shadowRoot!.querySelector(".preview")!.getBoundingClientRect();
        expect(preview.top - add.box.bottom).toBe(2);
      } finally {
        await page.viewport(...size);
      }
    },
  );
});

describe("the managers' window", () => {
  it("keeps Add a shift the window's own gap below what is above it", async () => {
    const el = await mountDialog({ managerDay: { name: "Javier", view: withBreak() } });
    expect(getComputedStyle(buttons(el, "Add a shift")[0]!).marginBlock).toBe("0px");
  });

  it("accepts an added break typed before one already recorded", async () => {
    const view = withBreak();
    view.record.sessions = [
      {
        ...hoursView().record.sessions[0]!,
        workDate: view.date,
        startedAt: "2026-11-26T16:00:00.000Z",
        endedAt: "2026-11-26T21:00:00.000Z",
      },
    ];
    const el = await mountDialog({ managerDay: { name: "Javier", view } });
    expect(await sendWithBreak(el, 3, "18:00", "18:30")).toHaveLength(1);
    expect(errors(el)).toEqual(["", "", "", "", "", ""]);
  });
});

class LeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly #day = evening();
  override render() {
    return html`<workforce-attendance-correction-dialog
        .open=${true}
        .workerDay=${this.#day}
        timeZone="Europe/Madrid"
      ></workforce-attendance-correction-dialog>
      ${this.leave.render({
        heading: "Unsaved changes",
        message: "Leave?",
        keepLabel: "Keep",
        discardLabel: "Discard",
      })}`;
  }
}
customElements.define("add-break-leave-app", LeaveApp);
