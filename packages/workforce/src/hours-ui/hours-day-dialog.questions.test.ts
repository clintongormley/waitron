import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { MOVED_PRESS_GUARD_MS } from "@waitron/ui/src/busy-press.js";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, mount as mountElement } from "@waitron/ui/src/test-helpers.js";
import {
  attendancePrompt,
  attendanceRotaPrompt,
  attendanceTillUsePrompt,
} from "../../test/attendance-questions.js";
import type { AttendanceDayView, AttendancePrompt } from "../attendance-contract.js";
import { HoursDayDialog } from "./hours-day-dialog.js";
import "./hours-day-dialog.js";

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

const tillUse = attendanceTillUsePrompt();
/** Waitron's clock-out question on the same day: the 21:20 clock-out it added. */
const automaticOut = attendancePrompt({
  businessDay: tillUse.businessDay,
  day: tillUse.day,
  timeZone: tillUse.timeZone,
  history: tillUse.history,
});

/** h4f's Thursday: clocked in at 17:10, and Waitron's clock-out at 21:20. */
function thursday(history = tillUse.history): AttendanceDayView {
  return {
    personId: "worker",
    date: "2026-11-26",
    timeZone: "Europe/Madrid",
    revision: "revision",
    record: {
      sessions: [],
      closures: [],
      closedPeriodImpacts: [],
      entries: history.map((entry) => ({
        entry,
        author:
          entry.extension?.authorKind === "automatic"
            ? { kind: "automatic" as const, personId: null }
            : { kind: "worker" as const, personId: "worker" },
        effective: true,
        confirmed: true,
        confirmedByWorker: false,
        selfApproved: false,
        corrected: false,
        disputed: false,
        closedPeriodIds: [],
      })),
    },
    items: [],
  };
}

async function mount(props: Partial<HoursDayDialog> = {}) {
  const el = (await mountElement(
    "<workforce-hours-day-dialog></workforce-hours-day-dialog>",
  )) as HoursDayDialog;
  Object.assign(el, {
    open: true,
    view: thursday(),
    date: "2026-11-26",
    prompts: [tillUse, automaticOut],
    ...props,
  });
  await el.updateComplete;
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return el;
}
const words = (node: Node) => node.textContent!.replace(/\s+/g, " ").trim();
const rows = (el: HoursDayDialog) => [...el.shadowRoot!.querySelectorAll<HTMLElement>(".time-row")];
const row = (el: HoursDayDialog, label: string) =>
  rows(el).find((candidate) => candidate.querySelector("dt")?.textContent?.trim() === label)!;
const buttons = (node: Element) =>
  [...node.querySelectorAll("wt-button")].map((button) => [
    words(button),
    button.getAttribute("variant"),
  ]);
function watch(el: HTMLElement, type: string): CustomEvent[] {
  const seen: CustomEvent[] = [];
  el.addEventListener(type, (event) => seen.push(event as CustomEvent));
  return seen;
}

describe("My hours' day with open questions (h4f)", () => {
  it("puts each question inside the row of its event, in time order, with no foot", async () => {
    const el = await mount();
    expect(
      rows(el).map((candidate) => [
        candidate.querySelector("dt")?.textContent?.trim(),
        candidate.querySelector("time")?.textContent,
      ]),
    ).toEqual([
      ["Till used", "16:52"],
      ["Clocked in", "17:10"],
      ["Clocked out", "21:20"],
    ]);
    const used = row(el, "Till used");
    expect(words(used.querySelector(".sentence")!)).toBe(
      "Were you working when you used the till at 16:52?",
    );
    expect(buttons(used)).toEqual([
      ["I wasn't working", "primary"],
      ["Fix my hours", "secondary"],
    ]);
    expect(row(el, "Clocked in").querySelector("[data-prompt]")).toBeNull();
    const out = row(el, "Clocked out");
    expect(words(out.querySelector(".sentence")!)).toBe(
      "Waitron clocked you out at 21:20, when you last used a till.",
    );
    expect(buttons(out)).toEqual([
      ["That's right", "primary"],
      ["Fix my hours", "secondary"],
    ]);
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).toBeNull();
    el.prompts = [];
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-prompt]")).toBeNull();
    expect(rows(el)).toHaveLength(2);
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).not.toBeNull();
  });

  it("spans the question across the row under its label and time, its buttons full width", async () => {
    const el = await mount();
    const used = row(el, "Till used");
    const question = used.querySelector<HTMLElement>("[data-prompt]")!;
    const label = used.querySelector("dt")!.getBoundingClientRect();
    const box = question.getBoundingClientRect();
    expect(box.top).toBeGreaterThan(label.bottom);
    expect(Math.round(box.left)).toBe(Math.round(label.left));
    const actions = [...question.querySelectorAll("wt-button")].map((button) =>
      button.getBoundingClientRect(),
    );
    expect(actions[1]!.top).toBeGreaterThan(actions[0]!.bottom);
    const sentence = question.querySelector(".sentence")!.getBoundingClientRect();
    expect(Math.round(actions[0]!.top - sentence.bottom)).toBe(14);
    expect(Math.round(used.getBoundingClientRect().bottom - actions.at(-1)!.bottom)).toBe(16);
    for (const action of actions) {
      expect(Math.round(action.width)).toBe(Math.round(box.width));
      expect(Math.round(action.height)).toBe(52);
    }
  });

  it("sends each answer with the card's event names and details, out of the dialog", async () => {
    const el = await mount();
    const notWorking = watch(el, "attendance-not-working");
    const confirms = watch(el, "attendance-confirm");
    const edits = watch(el, "attendance-edit");
    await userEvent.click(row(el, "Till used").querySelector("[data-not-working]")!);
    await userEvent.click(row(el, "Clocked out").querySelector("[data-confirm]")!);
    await userEvent.click(row(el, "Clocked out").querySelector("[data-edit]")!);
    expect(notWorking.map((event) => [event.detail, event.bubbles, event.composed])).toEqual([
      [{ questionId: "till-use" }, true, true],
    ]);
    expect(confirms.map((event) => event.detail)).toEqual([{ questionId: "question" }]);
    expect(edits.map((event) => event.detail)).toEqual([{ prompt: automaticOut }]);
    for (const state of ["busy", "blocked", "reading"] as const) {
      Object.assign(el, { busy: false, blocked: false, reading: false, [state]: true });
      await el.updateComplete;
      if (state === "reading") break;
      const press = row(el, "Till used").querySelector<HTMLElement>("[data-not-working]")!;
      expect(press.hasAttribute("disabled")).toBe(true);
      press.click();
    }
    expect(notWorking).toHaveLength(1);
  });

  it("ignores a question about another day", async () => {
    const el = await mount({
      prompts: [attendanceTillUsePrompt({ businessDay: "2026-11-25" })],
    });
    expect(el.shadowRoot!.querySelector("[data-prompt]")).toBeNull();
    expect(rows(el)).toHaveLength(2);
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).not.toBeNull();
  });

  it("draws a rota shift nobody clocked as a full-width row with no label, at the shift's start", async () => {
    const el = await mount({ prompts: [attendanceRotaPrompt(), automaticOut] });
    const drawn = rows(el);
    expect(drawn.map((candidate) => candidate.querySelector("dt")?.textContent?.trim())).toEqual([
      undefined,
      "Clocked in",
      "Clocked out",
    ]);
    expect(drawn[0]!.querySelector("[data-prompt=rota] [data-not-working]")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("puts the question about a missing clock-out inside its clock-in's row", async () => {
    const clockIn = tillUse.history[0]!;
    const el = await mount({
      view: thursday([clockIn]),
      prompts: [
        attendancePrompt({
          ...automaticOut,
          kind: "missing-times",
          automaticEntryId: null,
          missingKinds: ["out"],
          history: [clockIn],
        }),
      ],
    });
    expect(rows(el)).toHaveLength(1);
    expect(words(row(el, "Clocked in").querySelector(".sentence")!)).toBe(
      "Clocked in at 17:10, no clock-out.",
    );
  });

  it("drops a press on a question's buttons in their first 800 ms after the question above went", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    const el = await mount();
    const confirms = watch(el, "attendance-confirm");
    row(el, "Till used").querySelector<HTMLElement>("[data-not-working]")!.click();
    el.prompts = [automaticOut] satisfies AttendancePrompt[];
    await el.updateComplete;
    const moved = row(el, "Clocked out").querySelector<HTMLElement>("[data-confirm]")!;
    vi.advanceTimersByTime(100);
    moved.click();
    expect(confirms).toEqual([]);
    vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS);
    moved.click();
    expect(confirms.map((event) => event.detail)).toEqual([{ questionId: "question" }]);
  });
});
