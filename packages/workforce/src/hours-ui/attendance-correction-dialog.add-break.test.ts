import { EMPTY_REQUIRED } from "@waitron/ui";
import { LitElement, html } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { cleanup, mount as mountElement } from "@waitron/ui/src/test-helpers.js";
import { fixDay, rotaShift } from "../../test/fix-my-hours-fixtures.js";
import {
  fill,
  mountDialog,
  save as send,
  watch,
} from "../../test/attendance-correction-dialog-helpers.js";
import { dayRequest } from "../../test/hours-view-fixtures.js";
import type { AttendanceChange, AttendanceDayView } from "../attendance-contract.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";

afterEach(cleanup);

type Times = Parameters<typeof fixDay>[0];
const at = (time: string) => `2026-11-26T${time}`;
const day = (...times: [kind: Times[number][0], time: string, automatic?: boolean][]) =>
  fixDay(times.map(([kind, time, automatic]) => [kind, at(time), automatic]));
const evening = () => day(["in", "17:10"], ["out", "21:20"]);
const withBreak = () =>
  day(["in", "17:00"], ["break_start", "20:00"], ["break_end", "20:15"], ["out", "22:00"]);
const unended = () => day(["in", "17:00"], ["break_start", "20:00"], ["out", "22:00", true]);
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
const OUTSIDE = "The break must be inside its shift.";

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
    const el = await mount({ workerDay: day(["in", "17:10"], ["out", "21:20", true]) });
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

  it("leaves nothing half typed in the break that remains when the one before it is removed", async () => {
    const el = await mount({ workerDay: evening() });
    await click(el, adds(el)[0]!);
    await userEvent.keyboard("20");
    const halfTyped = () =>
      times(el).map((input) => input.shadowRoot!.querySelector("input")!.validity.badInput);
    expect(halfTyped()).toEqual([false, true, false, false]);
    await click(el, adds(el)[0]!);
    await click(el, removes(el)[0]!);
    expect(halfTyped()).toEqual([false, false, false, false]);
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

  it("refuses a break around the recorded one, under the time the person typed", async () => {
    const el = await mount({ workerDay: withBreak() });
    expect(await sendWithBreak(el, 3, "19:30", "20:30")).toEqual([]);
    expect(errors(el)).toEqual(["", "", "", "", "This break overlaps another break.", ""]);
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
    expect(errors(el)).toEqual(["", "", EMPTY_REQUIRED, ""]);
    expect(el.shadowRoot!.activeElement).toBe(times(el)[2]);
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
    expect(errors(el).slice(1, 3)).toEqual([EMPTY_REQUIRED, EMPTY_REQUIRED]);
  });

  it("refuses a break after a recorded one until that one's end is filled, and accepts one before it", async () => {
    const after = await mount({ workerDay: unended() });
    const sent = await sendWithBreak(after, 3, "21:00", "21:15");
    expect(errors(after)).toEqual(["", "", "", "This break overlaps another break.", "", ""]);
    await fill(after, "attendanceTime2", "21:05");
    expect(errors(after)[3]).toBe("This break overlaps another break.");
    await fill(after, "attendanceTime2", "20:15");
    expect(sent).toEqual([]);
    await click(after, send(after));
    expect(sent).toHaveLength(1);
    after.remove();
    const before = await mount({ workerDay: unended() });
    expect(await sendWithBreak(before, 3, "18:00", "18:15")).toHaveLength(1);
  });

  it("offers the end of a recorded break that has none, sending it alone once filled", async () => {
    const el = await mount({ workerDay: unended() });
    const sent = watch(el);
    expect(times(el).map(({ label, value, required }) => [label, value, required])).toEqual([
      ["Clocked in", "17:00", true],
      ["Break start", "20:00", true],
      ["Break end", "", false],
      ["Clocked out", "22:00", true],
    ]);
    expect(times(el)[2]!.closest(".fix-break-pair")!.contains(times(el)[1]!)).toBe(true);
    expect(removes(el)).toEqual([]);
    await fill(el, "attendanceReason", "Forgot to end my break.");
    expect([worked(el), send(el).disabled]).toEqual(["Worked would be 3 hours.", true]);
    await fill(el, "attendanceTime2", "20:15");
    expect(worked(el)).toBe("Worked would be 4 hours and 45 minutes.");
    await click(el, send(el));
    expect(sent.map(({ detail }) => detail.changes)).toEqual([[added("break_end", "19:15")]]);
    await fill(el, "attendanceTime2", "");
    expect([worked(el), send(el).disabled]).toEqual(["Worked would be 3 hours.", true]);
  });

  it.each([
    ["before its start", "19:30", "The break must end after it starts."],
    ["at the clock-out", "22:00", OUTSIDE],
  ])("refuses a recorded break's typed end %s", async (_, end, refusal) => {
    const el = await mount({ workerDay: unended() });
    const sent = watch(el);
    await fill(el, "attendanceTime2", end);
    await fill(el, "attendanceReason", "Forgot to end my break.");
    await click(el, send(el));
    expect([errors(el), sent]).toEqual([["", "", refusal, ""], []]);
  });

  it.each([
    ["clock-in", "17:10", "17:30", 1],
    ["clock-out", "21:00", "21:20", 2],
  ])("refuses a break touching the %s", async (_, from, to, refused) => {
    const el = await mount({ workerDay: evening() });
    expect(await sendWithBreak(el, 1, from, to)).toEqual([]);
    expect(errors(el)).toEqual(errors(el).map((_, index) => (index === refused ? OUTSIDE : "")));
  });

  it("accepts a break ending in the clock-out's minute when the clock-out is some seconds later", async () => {
    const workerDay = evening();
    workerDay.record.entries[1]!.entry.eventAt = "2026-11-26T20:20:40.000Z";
    const el = await mount({ workerDay });
    expect(await sendWithBreak(el, 1, "21:00", "21:20")).toHaveLength(1);
  });

  it("still accepts a break recorded up to the clock-out", async () => {
    const workerDay = day(
      ["in", "17:10"],
      ["break_start", "20:00"],
      ["break_end", "20:15"],
      ["out", "20:15"],
    );
    const el = await mount({ workerDay });
    const sent = watch(el);
    await fill(el, "attendanceTime0", "17:00");
    await fill(el, "attendanceReason", "Started early.");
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

  it("draws both as 44 px text buttons, Add at the left and Remove at the right", async () => {
    const el = await mount({ workerDay: evening() });
    await click(el, adds(el)[0]!);
    const [start, end] = times(el)
      .slice(1)
      .map((input) => input.getBoundingClientRect());
    const look = async (button: HTMLElementTagNameMap["wt-button"]) => {
      await button.updateComplete;
      const words = document.createRange();
      words.selectNodeContents(button);
      const control = button.shadowRoot!.querySelector(".control")!;
      return {
        height: control.getBoundingClientRect().height,
        words: words.getBoundingClientRect(),
      };
    };
    const add = await look(adds(el)[0]!);
    const remove = await look(removes(el)[0]!);
    expect([add.height, remove.height]).toEqual([44, 44]);
    expect([add.words.left - start!.left, end!.right - remove.words.right]).toEqual([1, 1]);
  });
});

describe("the managers' window", () => {
  it("keeps Add a shift the window's own gap below what is above it", async () => {
    const el = await mountDialog({ managerDay: { name: "Javier", view: withBreak() } });
    expect(getComputedStyle(buttons(el, "Add a shift")[0]!).marginBlock).toBe("0px");
  });

  const requested = (view: AttendanceDayView, changes: AttendanceChange[]) =>
    mountDialog({ managerDay: { name: "Javier", view, item: dayRequest({ changes }) } });
  const moved = (entryId: string, utc: string) => ({
    target: { entryId },
    at: `2026-11-26T${utc}:00.000Z`,
    offsetMinutes: 60,
  });

  it("opens a request moving the clock-in before an added break as one shift in time order", async () => {
    const el = await requested(day(["in", "19:10"], ["out", "22:00"]), [
      moved("in-0", "16:00"),
      added("break_start", "17:00"),
      added("break_end", "17:15"),
    ]);
    expect(el.shadowRoot!.querySelectorAll("fieldset.shift")).toHaveLength(1);
    expect(times(el).map(({ label, value }) => [label, value])).toEqual([
      ["Clocked in", "17:00"],
      ["Break started", "18:00"],
      ["Break ended", "18:15"],
      ["Clocked out", "22:00"],
    ]);
  });

  it("opens a request ending a break that had no end in time order, and saves it", async () => {
    const changes = [added("break_end", "19:15")];
    const el = await requested(unended(), changes);
    expect(times(el).map(({ label, value }) => [label, value])).toEqual([
      ["Clocked in", "17:00"],
      ["Break started", "20:00"],
      ["Break ended", "20:15"],
      ["Clocked out", "22:00"],
    ]);
    const sent = watch(el);
    await fill(el, "attendanceReason", "As Javier asked.");
    await click(el, send(el));
    expect(sent.map(({ detail }) => detail.changes)).toEqual([changes]);
  });

  /** A finished day whose break was never ended, as a manager's Edit opens it. */
  const unendedEdit = () => {
    const view = day(["in", "17:00"], ["break_start", "20:15"], ["out", "21:20", true]);
    const [first, , last] = view.record.entries.map(({ entry }) => entry.eventAt);
    view.record.sessions = [
      { ...view.record.sessions[0]!, startedAt: first!, endedAt: last!, workDate: view.date },
    ];
    return mountDialog({ managerDay: { name: "Javier", view } });
  };

  it("offers the end of a recorded break that has none, sending it only once filled", async () => {
    const el = await unendedEdit();
    const spoken = () => el.shadowRoot!.querySelector(".spoken-total")!.textContent;
    expect(times(el).map(({ label, value, required }) => [label, value, required])).toEqual([
      ["Clocked in", "17:00", true],
      ["Break started", "20:15", true],
      ["Break ended", "", false],
      ["Clocked out", "21:20", true],
    ]);
    expect(removes(el)).toEqual([]);
    const sent = watch(el);
    await fill(el, "attendanceTime0", "16:30");
    await fill(el, "attendanceReason", "Started earlier.");
    expect(spoken()).toBe("Worked would be 3 hours and 45 minutes.");
    await click(el, send(el));
    expect(sent.map(({ detail }) => detail.changes)).toEqual([[moved("in-0", "15:30")]]);
    await fill(el, "attendanceTime2", "20:45");
    expect(spoken()).toBe("Worked would be 4 hours and 20 minutes.");
    await click(el, send(el));
    expect(sent.map(({ detail }) => detail.changes)[1]).toEqual([
      moved("in-0", "15:30"),
      added("break_end", "19:45"),
    ]);
    await fill(el, "attendanceTime2", "");
    expect(spoken()).toBe("Worked would be 3 hours and 45 minutes.");
  });

  it("refuses a break after a recorded one until that one's end is filled, and accepts one before it", async () => {
    const after = await unendedEdit();
    const sent = await sendWithBreak(after, 3, "20:45", "21:00");
    expect(times(after).map(({ label, value }) => [label, value])).toEqual([
      ["Clocked in", "17:00"],
      ["Break started", "20:15"],
      ["Break ended", ""],
      ["Break started", "20:45"],
      ["Break ended", "21:00"],
      ["Clocked out", "21:20"],
    ]);
    expect(errors(after)).toEqual(["", "", "", "This break overlaps another break.", "", ""]);
    await fill(after, "attendanceTime2", "20:50");
    await click(after, send(after));
    expect(errors(after)[3]).toBe("This break overlaps another break.");
    await fill(after, "attendanceTime2", "20:30");
    expect(sent).toEqual([]);
    await click(after, send(after));
    expect(sent.map(({ detail }) => detail.changes)).toEqual([
      [added("break_end", "19:30"), added("break_start", "19:45"), added("break_end", "20:00")],
    ]);
    after.remove();
    const before = await unendedEdit();
    expect(
      (await sendWithBreak(before, 3, "18:00", "18:15")).map(({ detail }) => detail.changes),
    ).toEqual([[added("break_start", "17:00"), added("break_end", "17:15")]]);
  });

  it.each([
    ["before its start", "20:00", "The break must end after it starts."],
    ["at the clock-out", "21:20", OUTSIDE],
    ["after the clock-out", "21:30", OUTSIDE],
  ])("refuses a recorded break's typed end %s", async (_, end, refusal) => {
    const el = await unendedEdit();
    const sent = watch(el);
    await fill(el, "attendanceTime2", end);
    await fill(el, "attendanceReason", "Ended the break.");
    await click(el, send(el));
    expect([errors(el), sent]).toEqual([["", "", refusal, ""], []]);
  });

  it("saves a request that moves the recorded break and adds one at its old time", async () => {
    const changes = [
      moved("break_start-1", "17:00"),
      moved("break_end-2", "17:15"),
      added("break_start", "19:05"),
      added("break_end", "19:10"),
    ];
    const el = await requested(withBreak(), changes);
    const sent = watch(el);
    await fill(el, "attendanceReason", "As Javier asked.");
    await click(el, send(el));
    expect(errors(el)).toEqual(["", "", "", "", "", ""]);
    expect(sent.map(({ detail }) => detail.changes)).toEqual([changes]);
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
