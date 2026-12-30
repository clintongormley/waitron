import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { MOVED_PRESS_GUARD_MS } from "@waitron/ui/src/busy-press.js";
import { expectNoA11yViolations } from "@waitron/ui/src/a11y-helpers.js";
import { cleanup, mount as mountElement } from "@waitron/ui/src/test-helpers.js";
import {
  attendanceEntry,
  attendanceItem,
  attendancePrompt,
  attendanceRotaPrompt,
  attendanceTillUsePrompt,
} from "../../test/attendance-questions.js";
import type {
  AttendanceDayView,
  AttendancePrompt,
  CorrectionItem,
} from "../attendance-contract.js";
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

/** A manager's proposal to move Waitron's 21:20 clock-out to 22:00, waiting for the worker. */
function thursdayProposal(patch: Partial<CorrectionItem> = {}): [CorrectionItem, AttendancePrompt] {
  const out = tillUse.history[1]!;
  const item = attendanceItem({
    date: "2026-11-26",
    changes: [
      { target: { entryId: out.entryId }, at: "2026-11-26T21:00:00.000Z", offsetMinutes: 60 },
    ],
    reason: "Closed the bar",
    history: [
      out,
      attendanceEntry({
        entryId: "proposed-out",
        entryKind: "correction",
        eventAt: "2026-11-26T21:00:00.000Z",
        recordedAt: "2026-11-27T09:00:00.000Z",
        offsetMinutes: 60,
        sequenceNo: 3,
        recordedByPersonId: "manager",
        correctsEntryId: out.entryId,
        correctionStatus: "requested",
        correctionReason: "Closed the bar",
        extension: { ...out.extension!, authorKind: "manager", direction: "manager_proposal" },
      }),
    ],
    ...patch,
  });
  // The inbox's own shape for a proposal: no business day, no day.
  const prompt = attendancePrompt({
    id: item.id,
    questionId: null,
    itemId: item.id,
    kind: "proposal",
    businessDay: null,
    day: null,
    automaticEntryId: null,
    timeZone: "Europe/Madrid",
    history: item.history,
  });
  return [item, prompt];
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

  it("draws a rota shift nobody clocked as a full-width row labelled only for a screen reader, at the shift's start", async () => {
    const el = await mount({ prompts: [attendanceRotaPrompt(), automaticOut] });
    const drawn = rows(el);
    expect(drawn.map((candidate) => candidate.querySelector("dt")?.textContent?.trim())).toEqual([
      "Rota shift",
      "Clocked in",
      "Clocked out",
    ]);
    const label = drawn[0]!.querySelector("dt")!;
    expect(label.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    expect(drawn[0]!.querySelector(".question")!.getBoundingClientRect().left).toBeLessThan(
      row(el, "Clocked in").querySelector("dd")!.getBoundingClientRect().left,
    );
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

  it("draws a manager's proposal in the row of the time it changes, under that time, drawn once", async () => {
    const [item, proposal] = thursdayProposal();
    const el = await mount({
      view: { ...thursday(), items: [item] },
      prompts: [proposal],
      inboxItems: [item],
    });
    const drawn = rows(el);
    expect(drawn.map((candidate) => candidate.querySelector("dt")?.textContent?.trim())).toEqual([
      "Clocked in",
      "Clocked out",
    ]);
    const out = row(el, "Clocked out");
    const question = out.querySelector<HTMLElement>(":scope > [data-prompt=proposal]");
    expect(question).not.toBeNull();
    expect(words(question!)).toBe(
      "A manager proposed 22:00 instead of 21:20: Closed the bar Accept Disagree",
    );
    expect(question!.getBoundingClientRect().top).toBeGreaterThanOrEqual(
      out.querySelector("dd")!.getBoundingClientRect().bottom - 1,
    );
    expect(buttons(question!)).toEqual([
      ["Accept", "primary"],
      ["Disagree", "secondary"],
    ]);
    expect(el.shadowRoot!.querySelector("[data-item=proposal]")).toBeNull();
    expect(el.shadowRoot!.textContent!.split(item.reason)).toHaveLength(2);
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).toBeNull();
    const decisions = watch(el, "attendance-decide");
    await userEvent.click(question!.querySelector("[data-accept]")!);
    expect(decisions.map((event) => event.detail)).toEqual([
      { itemId: "proposal", action: "accept" },
    ]);
  });

  it("puts a proposal changing several times in the row of the earliest, and orders it there", async () => {
    const clockIn = tillUse.history[0]!;
    const [base] = thursdayProposal();
    const [item, proposal] = thursdayProposal({
      changes: [
        ...base.changes,
        { target: { entryId: clockIn.entryId }, at: "2026-11-26T15:30:00.000Z", offsetMinutes: 60 },
      ],
    });
    const el = await mount({
      view: { ...thursday(), items: [item] },
      prompts: [proposal, automaticOut],
      inboxItems: [item],
    });
    expect(row(el, "Clocked in").querySelector(":scope > [data-prompt=proposal]")).not.toBeNull();
    expect(row(el, "Clocked out").querySelector("[data-prompt=proposal]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("[data-item=proposal]")).toHaveLength(0);
    expect(
      [...el.shadowRoot!.querySelectorAll("[data-prompt]")].map((node) =>
        node.getAttribute("data-prompt"),
      ),
    ).toEqual(["proposal", "question"]);
  });

  it("puts a proposal changing a break's end in the Break row that draws it", async () => {
    const [clockIn, out] = tillUse.history as [
      AttendancePrompt["history"][number],
      AttendancePrompt["history"][number],
    ];
    const breakTime = (entryId: string, entryKind: "break_start" | "break_end", eventAt: string) =>
      attendanceEntry({ ...clockIn, entryId, entryKind, eventAt, sequenceNo: 0 });
    const history = [
      clockIn,
      breakTime("break-start", "break_start", "2026-11-26T18:00:00.000Z"),
      breakTime("break-end", "break_end", "2026-11-26T18:30:00.000Z"),
      out,
    ];
    const [item, proposal] = thursdayProposal({
      changes: [
        { target: { entryId: "break-end" }, at: "2026-11-26T18:20:00.000Z", offsetMinutes: 60 },
      ],
    });
    const el = await mount({
      view: { ...thursday(history), items: [item] },
      prompts: [proposal],
      inboxItems: [item],
    });
    expect(rows(el).map((candidate) => candidate.querySelector("dt")?.textContent?.trim())).toEqual(
      ["Clocked in", "Break", "Clocked out"],
    );
    expect(row(el, "Break").querySelector(":scope > [data-prompt=proposal]")).not.toBeNull();
  });

  it("draws a proposal that only adds a time as a row after the rows, labelled only for a screen reader", async () => {
    const [item, proposal] = thursdayProposal({
      changes: [
        {
          target: { missingKind: "break_start" },
          at: "2026-11-26T18:00:00.000Z",
          offsetMinutes: 60,
        },
      ],
    });
    const el = await mount({
      view: { ...thursday(), items: [item] },
      prompts: [proposal],
      inboxItems: [item],
    });
    const drawn = rows(el);
    expect(drawn.map((candidate) => candidate.querySelector("dt")?.textContent?.trim())).toEqual([
      "Clocked in",
      "Clocked out",
      "A manager proposed a change",
    ]);
    expect(drawn[2]!.querySelector("dt")!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    expect(drawn[2]!.querySelector("[data-prompt=proposal]")).not.toBeNull();
    expect(words(drawn[2]!.querySelector("[data-prompt=proposal]")!)).toBe(
      "Proposed time: 19:00 · Manager: Closed the bar Accept Disagree",
    );
    expect(el.shadowRoot!.querySelector("[data-item=proposal]")).toBeNull();
    await expectNoA11yViolations(el);
  });

  it("leaves the date out of a proposal of a missing clock-out, as the title shows it", async () => {
    const [item, proposal] = thursdayProposal({
      changes: [
        { target: { missingKind: "out" }, at: "2026-11-26T22:00:00.000Z", offsetMinutes: 60 },
      ],
    });
    const el = await mount({
      view: { ...thursday(), items: [item] },
      prompts: [proposal],
      inboxItems: [item],
    });
    expect(words(el.shadowRoot!.querySelector("[data-prompt=proposal]")!)).toBe(
      "A manager proposed clocking out at 23:00: Closed the bar Accept Disagree",
    );
  });

  it("leaves out a proposal whose item the day's read does not hold", async () => {
    const [item, proposal] = thursdayProposal();
    const el = await mount({ prompts: [proposal], inboxItems: [item] });
    expect(el.shadowRoot!.querySelector("[data-prompt]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-fix-entry]")).not.toBeNull();
  });

  it("draws a question with no row and no time of its own after the rows", async () => {
    const missing = attendancePrompt({
      ...automaticOut,
      id: "missing",
      questionId: "missing",
      kind: "missing-times",
      automaticEntryId: null,
      missingKinds: ["in", "out"],
      history: [],
    });
    const el = await mount({ prompts: [missing] });
    const drawn = rows(el);
    expect(drawn.map((candidate) => candidate.querySelector("dt")?.textContent?.trim())).toEqual([
      "Clocked in",
      "Clocked out",
      "Time",
    ]);
    expect(drawn[2]!.querySelector("dt")!.getBoundingClientRect().width).toBeLessThanOrEqual(1);
    expect(drawn[2]!.querySelector("[data-prompt=missing]")).not.toBeNull();
  });

  it("keeps Waitron's clock-out question in its row after that clock-out was corrected", async () => {
    const [clockIn, out] = tillUse.history as [
      AttendancePrompt["history"][number],
      AttendancePrompt["history"][number],
    ];
    const corrected = attendanceEntry({
      entryId: "corrected-out",
      entryKind: "correction",
      eventAt: "2026-11-26T20:45:00.000Z",
      recordedAt: "2026-11-27T09:00:00.000Z",
      offsetMinutes: 60,
      sequenceNo: 3,
      recordedByPersonId: "worker",
      correctsEntryId: out.entryId,
      correctionStatus: "approved",
      extension: { ...clockIn.extension! },
    });
    const el = await mount({ view: thursday([clockIn, out, corrected]), prompts: [automaticOut] });
    expect(rows(el)).toHaveLength(2);
    const clockOut = row(el, "Clocked out");
    expect(clockOut.querySelector("time")?.textContent).toBe("21:45");
    expect(clockOut.querySelector("[data-prompt=question] [data-confirm]")).not.toBeNull();
  });

  it("drops an answer pressed after the day changed and before the new day is read", async () => {
    const el = await mount();
    const notWorking = watch(el, "attendance-not-working");
    const press = row(el, "Till used").querySelector<HTMLElement>("[data-not-working]")!;
    el.date = "2026-11-27";
    press.click();
    expect(notWorking).toEqual([]);
  });
});

it("shows a manager's reason once when an automatic clock-out question returns", async () => {
  const [item] = thursdayProposal({
    direction: "worker_request",
    status: "declined",
    requestedByPersonId: "worker",
    responseEntryIds: ["answer"],
    declineReason: "Already closed",
  });
  const request = item.history[1]!;
  request.recordedByPersonId = "worker";
  request.extension = { ...request.extension!, authorKind: "worker", direction: "worker_request" };
  const answer = attendanceEntry({
    ...request,
    entryId: "answer",
    correctionStatus: "declined",
    sequenceNo: 4,
    recordedByPersonId: "manager",
    extension: { ...request.extension, authorKind: "manager", respondsToEntryId: request.entryId },
  });
  const prompt = { ...automaticOut, history: [...automaticOut.history, request, answer] };
  const el = await mount({
    view: { ...thursday(), items: [item] },
    prompts: [prompt],
    inboxItems: [item],
  });
  expect(words(el.shadowRoot!.querySelector("[data-prompt]")!)).toContain("Already closed");
  expect(words(el.shadowRoot!).match(/Already closed/g)).toHaveLength(1);
});
