import { afterEach, describe, expect, it } from "vitest";
import { cleanup } from "@waitron/ui/src/test-helpers.js";
import { fixDay } from "../../test/fix-my-hours-fixtures.js";
import {
  fill,
  mountDialog,
  save as send,
  watch,
} from "../../test/attendance-correction-dialog-helpers.js";
import type { AttendanceCorrectionDialog } from "./attendance-correction-dialog.js";

afterEach(cleanup);

type Times = Parameters<typeof fixDay>[0];
const evening: Times = [
  ["in", "2026-11-26T17:10"],
  ["out", "2026-11-26T21:20"],
];
const twoShifts: Times = [
  ["in", "2026-11-26T12:05"],
  ["out", "2026-11-26T15:30"],
  ["in", "2026-11-26T19:10"],
  ["out", "2026-11-26T21:20"],
];
/** A till use at a +01:00 venue, given as its wall clock. */
const used = (wall: string) => ({
  at: new Date(Date.parse(`${wall}:00.000Z`) - 3_600_000).toISOString(),
  offsetMinutes: 60,
});

const mount = (times: Times, tillUse: string) =>
  mountDialog({ initialChanges: [], workerDay: fixDay(times), tillUse: used(tillUse) });
const root = (el: AttendanceCorrectionDialog) => el.shadowRoot!;
const dialog = (el: AttendanceCorrectionDialog) => root(el).querySelector("wt-dialog")!;
const choices = (el: AttendanceCorrectionDialog) =>
  [...root(el).querySelectorAll("wt-menu-row")].map((row) => [
    row.label,
    String(row.value),
    row.action && row.chevron,
  ]);
const groupLabels = (el: AttendanceCorrectionDialog) =>
  [...root(el).querySelectorAll("[data-group-label]")].map((label) => label.textContent!.trim());
const times = (el: AttendanceCorrectionDialog) =>
  [...root(el).querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]')].map(
    ({ label, value, name }) => [label, value, name],
  );
const tillUsed = (el: AttendanceCorrectionDialog) => {
  const row = root(el).querySelector(".fields > dl:first-child > [data-till-use]");
  return (
    row && [
      row.querySelector("dt")!.textContent!.trim(),
      row.querySelector("dd")!.textContent!.trim(),
    ]
  );
};
async function choose(el: AttendanceCorrectionDialog, label: string) {
  const row = [...root(el).querySelectorAll("wt-menu-row")].find((r) => r.label === label)!;
  await row.updateComplete;
  row.shadowRoot!.querySelector("button")!.click();
  await el.updateComplete;
  await dialog(el).updateComplete;
}
async function back(el: AttendanceCorrectionDialog) {
  dialog(el).shadowRoot!.querySelector<HTMLElement>("wt-button.back")!.click();
  await el.updateComplete;
  await dialog(el).updateComplete;
}

describe("Fix my hours from a till-use question: the choices", () => {
  it("keeps the till use at the top under the title and date, and offers the shift's clock-in before it", async () => {
    const el = await mount(evening, "2026-11-26T16:52");
    expect([dialog(el).heading, dialog(el).description, dialog(el).backLabel]).toEqual([
      "Fix my hours",
      "Thu 26 Nov",
      "",
    ]);
    expect(tillUsed(el)).toEqual(["Till used", "16:52"]);
    expect(groupLabels(el)).toEqual(["Shift 17:10–21:20"]);
    expect(choices(el)).toEqual([
      ["Change clock-in", "17:10", true],
      ["Add a separate shift", "", true],
    ]);
    expect(times(el)).toEqual([]);
    expect(send(el)).toBeNull();
    expect(root(el).querySelector("[data-cancel]")!.textContent!.trim()).toBe("Cancel");
  });

  it("offers the shift's clock-out after it", async () => {
    const el = await mount(evening, "2026-11-26T21:40");
    expect(groupLabels(el)).toEqual(["Shift 17:10–21:20"]);
    expect(choices(el)).toEqual([
      ["Change clock-out", "21:20", true],
      ["Add a separate shift", "", true],
    ]);
  });

  it("names both shifts around a till use between them, each over its one choice", async () => {
    const el = await mount(twoShifts, "2026-11-26T17:45");
    expect(tillUsed(el)).toEqual(["Till used", "17:45"]);
    expect(groupLabels(el)).toEqual(["Shift 12:05–15:30", "Shift 19:10–21:20"]);
    expect(choices(el)).toEqual([
      ["Change clock-out", "15:30", true],
      ["Change clock-in", "19:10", true],
      ["Add a separate shift", "", true],
    ]);
    const order = [...root(el).querySelectorAll("[data-group-label], wt-menu-row")].map(
      (node) => node.textContent!.trim() || (node as HTMLElementTagNameMap["wt-menu-row"]).label,
    );
    expect(order).toEqual([
      "Shift 12:05–15:30",
      "Change clock-out",
      "Shift 19:10–21:20",
      "Change clock-in",
      "Add a separate shift",
    ]);
  });

  it("offers Add a shift alone, with no label, on a day with no recorded shift", async () => {
    const el = await mount([], "2026-11-26T16:52");
    expect(groupLabels(el)).toEqual([]);
    expect(choices(el)).toEqual([["Add a shift", "", true]]);
  });
});

describe("Fix my hours from a till-use question: the time", () => {
  it("asks for the one new clock-in, keeps the till use on top and sends that one change", async () => {
    const el = await mount(evening, "2026-11-26T16:52");
    const seen = watch(el);
    await choose(el, "Change clock-in");
    expect([dialog(el).heading, dialog(el).description, dialog(el).backLabel]).toEqual([
      "Fix my hours",
      "Thu 26 Nov",
      "Back",
    ]);
    expect(tillUsed(el)).toEqual(["Till used", "16:52"]);
    expect(groupLabels(el)).toEqual(["Shift 17:10–21:20"]);
    expect(choices(el)).toEqual([]);
    expect(times(el)).toEqual([["Clocked in", "17:10", "attendanceTime0"]]);
    expect([send(el).textContent!.trim(), send(el).disabled]).toEqual(["Send for approval", true]);
    await fill(el, "attendanceReason", "Came in early to set up the bar.");
    expect(send(el).disabled).toBe(true);
    await fill(el, "attendanceTime0", "16:50");
    expect(send(el).disabled).toBe(false);
    expect(root(el).querySelector(".preview")!.textContent).toBe(
      "Worked would be 4 hours and 30 minutes.",
    );
    send(el).click();
    expect(seen.map((event) => event.detail)).toEqual([
      {
        date: "2026-11-26",
        changes: [
          { target: { entryId: "in-0" }, at: "2026-11-26T15:50:00.000Z", offsetMinutes: 60 },
        ],
        reason: "Came in early to set up the bar.",
      },
    ]);
  });

  it("asks for the one new clock-out and sends that one change", async () => {
    const el = await mount(evening, "2026-11-26T21:40");
    const seen = watch(el);
    await choose(el, "Change clock-out");
    expect(times(el)).toEqual([["Clocked out", "21:20", "attendanceTime1"]]);
    await fill(el, "attendanceTime1", "21:45");
    await fill(el, "attendanceReason", "Closed the till.");
    expect(root(el).querySelector(".preview")!.textContent).toBe(
      "Worked would be 4 hours and 35 minutes.",
    );
    send(el).click();
    expect(seen.map((event) => event.detail)).toEqual([
      {
        date: "2026-11-26",
        changes: [
          { target: { entryId: "out-1" }, at: "2026-11-26T20:45:00.000Z", offsetMinutes: 60 },
        ],
        reason: "Closed the till.",
      },
    ]);
  });

  it("asks for both times of a separate shift and sends them as an added clock-in and clock-out", async () => {
    const el = await mount(evening, "2026-11-26T16:52");
    const seen = watch(el);
    await choose(el, "Add a separate shift");
    expect(tillUsed(el)).toEqual(["Till used", "16:52"]);
    expect(groupLabels(el)).toEqual(["Separate shift"]);
    expect(times(el)).toEqual([
      ["Clocked in", "", "attendanceTime2"],
      ["Clocked out", "", "attendanceTime3"],
    ]);
    await fill(el, "attendanceReason", "Set up the bar before my shift.");
    await fill(el, "attendanceTime2", "16:40");
    expect(send(el).disabled).toBe(true);
    await fill(el, "attendanceTime3", "16:55");
    expect(send(el).disabled).toBe(false);
    expect(root(el).querySelector(".preview")!.textContent).toBe(
      "Worked would be 4 hours and 25 minutes.",
    );
    send(el).click();
    expect(seen.map((event) => event.detail)).toEqual([
      {
        date: "2026-11-26",
        changes: [
          { target: { missingKind: "in" }, at: "2026-11-26T15:40:00.000Z", offsetMinutes: 60 },
          { target: { missingKind: "out" }, at: "2026-11-26T15:55:00.000Z", offsetMinutes: 60 },
        ],
        reason: "Set up the bar before my shift.",
      },
    ]);
  });

  it("asks for both times of a shift on a day with none, with no label", async () => {
    const el = await mount([], "2026-11-26T16:52");
    const seen = watch(el);
    await choose(el, "Add a shift");
    expect(groupLabels(el)).toEqual([]);
    expect(times(el)).toEqual([
      ["Clocked in", "", "attendanceTime0"],
      ["Clocked out", "", "attendanceTime1"],
    ]);
    await fill(el, "attendanceTime0", "16:45");
    await fill(el, "attendanceTime1", "17:30");
    await fill(el, "attendanceReason", "Covered a shift.");
    send(el).click();
    expect(seen.map((event) => event.detail.changes)).toEqual([
      [
        { target: { missingKind: "in" }, at: "2026-11-26T15:45:00.000Z", offsetMinutes: 60 },
        { target: { missingKind: "out" }, at: "2026-11-26T16:30:00.000Z", offsetMinutes: 60 },
      ],
    ]);
  });

  it("goes back to the choices with nothing sent and drops what was typed", async () => {
    const el = await mount(evening, "2026-11-26T16:52");
    const seen = watch(el);
    let closed = 0;
    el.addEventListener("correction-cancel", () => closed++);
    await choose(el, "Change clock-in");
    await fill(el, "attendanceTime0", "16:50");
    await fill(el, "attendanceReason", "Came in early.");
    await back(el);
    expect([el.open, closed, seen.length, dialog(el).backLabel]).toEqual([true, 0, 0, ""]);
    expect(choices(el)).toEqual([
      ["Change clock-in", "17:10", true],
      ["Add a separate shift", "", true],
    ]);
    expect(times(el)).toEqual([]);
    await choose(el, "Change clock-in");
    expect(times(el)).toEqual([["Clocked in", "17:10", "attendanceTime0"]]);
    expect(root(el).querySelector("wt-textarea")!.value).toBe("");
    await back(el);
    await choose(el, "Add a separate shift");
    expect(times(el)).toEqual([
      ["Clocked in", "", "attendanceTime2"],
      ["Clocked out", "", "attendanceTime3"],
    ]);
  });

  it("closes from the choices with Cancel at once", async () => {
    const el = await mount(evening, "2026-11-26T16:52");
    let closed = 0;
    el.addEventListener("correction-cancel", () => closed++);
    root(el).querySelector<HTMLElement>("[data-cancel]")!.click();
    await expect.poll(() => [closed, el.open]).toEqual([1, false]);
  });
});
