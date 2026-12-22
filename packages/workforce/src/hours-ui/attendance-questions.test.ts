import { afterEach, describe, expect, it, vi } from "vitest";
import { cdp, commands, userEvent } from "vitest/browser";
import { MOVED_PRESS_GUARD_MS } from "@waitron/ui/src/busy-press.js";
import { cleanup, host, mount as mountHost } from "@waitron/ui/src/test-helpers.js";
import {
  attendanceEntry,
  attendanceInbox,
  attendanceMissingTimesPrompts,
  attendanceItem,
  attendancePrompt,
  attendanceRotaPrompt,
  attendanceTillUsePrompt,
} from "../../test/attendance-questions.js";
import type { AttendancePrompt } from "../attendance-contract.js";
import type { AttendanceQuestions } from "./attendance-questions.js";
import "./attendance-questions.js";

afterEach(async () => {
  cleanup();
  await commands.parkPointer();
});

/** A real mouse event at the middle of `target`, through the browser's input. */
async function mouse(type: "mousePressed" | "mouseReleased", target: Element) {
  const frame = window.frameElement!.getBoundingClientRect();
  const scale = frame.width / window.innerWidth;
  const box = target.getBoundingClientRect();
  await cdp().send("Input.dispatchMouseEvent", {
    type,
    x: frame.left + (box.left + box.width / 2) * scale,
    y: frame.top + (box.top + box.height / 2) * scale,
    button: "left",
    buttons: type === "mousePressed" ? 1 : 0,
    clickCount: 1,
  });
}
async function mount(props: Partial<AttendanceQuestions> = {}) {
  const el = (await mountHost(
    "<workforce-attendance-questions></workforce-attendance-questions>",
  )) as AttendanceQuestions;
  Object.assign(el, { inbox: attendanceInbox(), ...props });
  await el.updateComplete;
  return { el, host };
}
const button = (el: AttendanceQuestions, selector: string) =>
  el.shadowRoot!.querySelector<HTMLElement>(selector)!;
const words = (node: Node) => node.textContent!.replace(/\s+/g, " ").trim();

function watch(el: HTMLElement, type: string): CustomEvent[] {
  const seen: CustomEvent[] = [];
  el.addEventListener(type, (e) => seen.push(e as CustomEvent));
  return seen;
}

describe("attendance questions before work", () => {
  it("shows the stored calendar date and time instead of recalculating them in the venue's zone", async () => {
    const { el } = await mount();
    const time = el.shadowRoot!.querySelector("time")!;
    expect(time).not.toBeNull();
    expect(time.getAttribute("datetime")).toBe("2026-10-13T23:30:00.000Z");
    expect(words(time.closest("p")!)).toBe(
      "Waitron clocked you out at 01:30, Wed 14 Oct, when you last used a till.",
    );
    expect(el.shadowRoot!.querySelector("header p")).toBeNull();
    expect(words(el.shadowRoot!.querySelector("header")!)).toBe("Check your times");
    expect(Number(getComputedStyle(time).fontWeight)).toBeGreaterThan(
      Number(getComputedStyle(time.closest("p")!).fontWeight),
    );
    const sentenceStyle = getComputedStyle(time.closest("p")!);
    expect(parseFloat(sentenceStyle.lineHeight)).toBeCloseTo(
      1.45 * parseFloat(sentenceStyle.fontSize),
      0,
    );
    const card = el.shadowRoot!.querySelector("article")!;
    expect(getComputedStyle(card).padding).toBe("20px");
    const title = el.shadowRoot!.querySelector("h1")!;
    expect(getComputedStyle(title).fontSize).toBe("22px");
    expect(getComputedStyle(title).fontWeight).toBe("600");
    expect(card.getBoundingClientRect().top - title.getBoundingClientRect().bottom).toBeCloseTo(
      20,
      0,
    );
    const sentenceBox = time.closest("p")!.getBoundingClientRect();
    const actions = card.querySelector(".actions")!;
    expect(actions.getBoundingClientRect().top - sentenceBox.bottom).toBeCloseTo(20, 0);
    expect(getComputedStyle(actions).rowGap).toBe("10px");
    expect(sentenceBox.top - card.querySelector("h2")!.getBoundingClientRect().bottom).toBeCloseTo(
      14,
      0,
    );
    expect(el.shadowRoot!.textContent).not.toMatch(/unconfirmed/i);
  });

  it("uses the singular Spanish hour article for a recorded automatic clock-out at one", async () => {
    const { el } = await mount({ locale: "es-ES" });
    const time = el.shadowRoot!.querySelector("time")!;
    expect(time.textContent).toBe("01:30");
    expect(words(time.closest("p")!)).toBe(
      "Waitron registró tu salida a la 01:30, mié 14 oct, cuando usaste una caja por última vez.",
    );
  });

  it("heads a question card by its work day and a proposal card by nothing", async () => {
    const proposal = attendancePrompt({
      id: "proposal",
      questionId: null,
      kind: "proposal",
      businessDay: null,
    });
    const { el } = await mount({ inbox: attendanceInbox([attendancePrompt(), proposal]) });
    const card = (id: string) => el.shadowRoot!.querySelector(`[data-prompt="${id}"]`)!;
    expect([...card("question").querySelectorAll("h2")].map((h) => h.textContent!.trim())).toEqual([
      "Tue 13 Oct",
    ]);
    expect(card("question").textContent).not.toContain("2026-10-13");
    expect(card("proposal").querySelector("h2")).toBeNull();
    expect(el.shadowRoot!.textContent).not.toContain("The deli");
  });

  it("stacks full-width answers and offers Answer later in the foot bar", async () => {
    const { el } = await mount();
    el.style.inlineSize = "390px";
    const confirm = button(el, "[data-confirm]").getBoundingClientRect();
    const edit = button(el, "[data-edit]").getBoundingClientRect();
    expect(edit.top).toBeGreaterThanOrEqual(confirm.bottom);
    expect(edit.width).toBe(confirm.width);
    expect(button(el, "[data-confirm]").getAttribute("variant")).toBe("primary");
    expect(button(el, "[data-edit]").getAttribute("variant")).toBe("secondary");
    expect(words(button(el, "[data-edit]"))).toBe("Fix my hours");
    const nativeConfirm = button(el, "[data-confirm]").shadowRoot!.querySelector("button")!;
    expect(nativeConfirm.getBoundingClientRect().height).toBe(52);
    expect(getComputedStyle(nativeConfirm).fontSize).toBe("16px");
    expect(words(button(el, "wt-foot-button-bar [data-cancel]"))).toBe("Answer later");
  });

  it("runs the foot edge to edge with its buttons at the form's width and Answer later alone in it", async () => {
    const { el } = await mount();
    el.style.inlineSize = "1024px";
    const bar = el.shadowRoot!.querySelector("wt-foot-button-bar")!;
    const footer = bar.shadowRoot!.querySelector("footer")!;
    expect(bar.getBoundingClientRect().width).toBe(1024);
    expect(getComputedStyle(footer).rowGap).toBe("0px");
    el.canRetry = true;
    el.canRetryRead = true;
    await el.updateComplete;
    for (const selector of ["[data-retry-command]", "[data-retry]"])
      expect(button(el, selector).getBoundingClientRect().width).toBe(576);
    expect(getComputedStyle(footer).rowGap).not.toBe("0px");
  });

  it("sends the exact confirmation or edit intent once through real controls", async () => {
    const { el } = await mount();
    const confirms = watch(el, "attendance-confirm");
    const edits = watch(el, "attendance-edit");
    await userEvent.click(button(el, "[data-confirm]"));
    await userEvent.click(button(el, "[data-edit]"));
    expect(confirms.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([
      [{ questionId: "question" }, true, true],
    ]);
    expect(edits.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([
      [{ prompt: attendancePrompt() }, true, true],
    ]);
  });

  it("missing times offer an editor without guessing times or confirmation", async () => {
    const prompt = attendancePrompt({
      kind: "missing-times",
      automaticEntryId: null,
      missingKinds: ["in", "out"],
      history: [],
    });
    const { el } = await mount({ inbox: attendanceInbox([prompt]) });
    expect(el.shadowRoot!.querySelector("[data-confirm]")).toBeNull();
    expect(el.shadowRoot!.querySelector("time")).toBeNull();
    expect(
      Array.from(el.shadowRoot!.querySelectorAll("wt-button[data-edit]"), (action) => [
        words(action),
        action.getAttribute("variant"),
      ]),
    ).toEqual([["Fix my hours", "primary"]]);
    expect(el.shadowRoot!.textContent).toContain("Tue 13 Oct");
    const edits = watch(el, "attendance-edit");
    await userEvent.click(button(el, "[data-edit]"));
    expect(edits.map((e) => e.detail)).toEqual([{ prompt }]);
  });

  it("shows the work dates, missing times and stored attendance in plain words", async () => {
    const { el } = await mount({ inbox: attendanceInbox(attendanceMissingTimesPrompts()) });
    const [monday, tuesday] = el.shadowRoot!.querySelectorAll("article");
    const lines = (card: Element) => Array.from(card.querySelectorAll("li"), words);
    expect(
      tuesday!.getBoundingClientRect().top - monday!.getBoundingClientRect().bottom,
    ).toBeCloseTo(16, 0);
    const line = getComputedStyle(monday!.querySelector("li")!);
    expect(parseFloat(line.lineHeight)).toBeCloseTo(1.45 * parseFloat(line.fontSize), 0);
    expect(monday!.querySelector("h2")!.textContent).toBe("Mon 23 Nov");
    expect(monday!.querySelector("p")!.textContent).toBe("Some times are missing.");
    expect(lines(monday!)).toEqual([
      "Clocked in 19:10",
      "Clocked out 19:35 · added automatically",
      "You confirmed your clock-out at 19:35",
    ]);
    expect(Array.from(monday!.querySelectorAll("time"), (time) => time.dateTime)).toEqual([
      "2026-11-23T18:10:00.000Z",
      "2026-11-23T18:35:00.000Z",
      "2026-11-23T18:35:00.000Z",
    ]);
    expect(tuesday!.querySelector("h2")!.textContent).toBe("Tue 24 Nov");
    expect(tuesday!.querySelector("p")!.textContent).toBe("No times recorded.");
    for (const card of [monday!, tuesday!]) {
      expect(
        Array.from(card.querySelectorAll("wt-button"), (action) => [
          action.textContent,
          action.getAttribute("variant"),
        ]),
      ).toEqual([["Fix my hours", "primary"]]);
    }
    el.locale = "es-ES";
    await el.updateComplete;
    expect(monday!.querySelector("h2")!.textContent).toBe("lun 23 nov");
    expect(lines(monday!)).toEqual([
      "Fichaste la entrada a las 19:10",
      "Fichaste la salida a las 19:35 · añadida automáticamente",
      "Confirmaste la salida a las 19:35",
    ]);
    expect(tuesday!.querySelector("p")!.textContent).toBe("No hay fichajes.");
    expect(tuesday!.querySelector("[data-edit]")!.textContent).toBe("Corregir mis horas");
  });

  it("says an automatic clock-out in one line, without the day's other times", async () => {
    const [missing] = attendanceMissingTimesPrompts();
    const prompt = attendancePrompt({
      businessDay: "2026-11-26",
      timeZone: "Europe/Madrid",
      automaticEntryId: "automatic-out",
      history: [
        missing.history[0]!,
        attendanceEntry({ eventAt: "2026-11-26T20:20:00.000Z", offsetMinutes: 60 }),
      ],
    });
    const { el } = await mount({ inbox: attendanceInbox([prompt]) });
    const card = el.shadowRoot!.querySelector("article")!;
    expect(card.querySelector("ul")).toBeNull();
    expect(Array.from(card.querySelectorAll("h2, p"), words)).toEqual([
      "Thu 26 Nov",
      "Waitron clocked you out at 21:20, when you last used a till.",
    ]);
    expect(card.querySelector("p time")!.textContent).toBe("21:20");
    expect(
      Array.from(card.querySelectorAll("wt-button"), (action) => [
        words(action),
        action.getAttribute("variant"),
      ]),
    ).toEqual([
      ["That's right", "primary"],
      ["Fix my hours", "secondary"],
    ]);
    el.locale = "es-ES";
    await el.updateComplete;
    expect(Array.from(card.querySelectorAll("h2, p"), words)).toEqual([
      "jue 26 nov",
      "Waitron registró tu salida a las 21:20, cuando usaste una caja por última vez.",
    ]);
    expect(Array.from(card.querySelectorAll("wt-button"), words)).toEqual([
      "Es correcto",
      "Corregir mis horas",
    ]);
  });

  it("names a missing clock-out in one line with Fix my hours as the only, main answer", async () => {
    const [missing] = attendanceMissingTimesPrompts();
    const prompt = { ...missing, history: [missing.history[0]!] };
    const { el } = await mount({ inbox: attendanceInbox([prompt]) });
    const card = el.shadowRoot!.querySelector("article")!;
    expect(card.querySelector("ul")).toBeNull();
    expect(Array.from(card.querySelectorAll("h2, p"), words)).toEqual([
      "Mon 23 Nov",
      "Clocked in at 19:10, no clock-out.",
    ]);
    expect(card.querySelector("p time")!.getAttribute("datetime")).toBe("2026-11-23T18:10:00.000Z");
    expect(
      Array.from(card.querySelectorAll("wt-button"), (action) => [
        words(action),
        action.getAttribute("variant"),
      ]),
    ).toEqual([["Fix my hours", "primary"]]);
    const edits = watch(el, "attendance-edit");
    await userEvent.click(button(el, "[data-edit]"));
    expect(edits.map((e) => e.detail)).toEqual([{ prompt }]);
    el.locale = "es-ES";
    await el.updateComplete;
    expect(Array.from(card.querySelectorAll("h2, p"), words)).toEqual([
      "lun 23 nov",
      "Entrada a las 19:10, sin salida.",
    ]);
    expect(Array.from(card.querySelectorAll("wt-button"), words)).toEqual(["Corregir mis horas"]);
  });

  function workerRequest(
    patch: Partial<AttendancePrompt["history"][number]>,
    decision: "approved" | "declined" | "waiting",
  ) {
    const request = attendanceEntry({
      entryKind: "correction",
      offsetMinutes: 60,
      recordedByPersonId: "worker",
      correctionStatus: "requested",
      correctionActorId: "worker",
      ...patch,
      extension: {
        ...attendanceEntry().extension!,
        ...patch.extension,
        authorKind: "worker",
        direction: "worker_request",
      },
    });
    const waiting = decision === "waiting";
    const answers = waiting
      ? []
      : [
          attendanceEntry({
            ...request,
            entryId: `${decision}-${request.entryId}`,
            recordedAt: new Date(Date.parse(request.recordedAt) + 3_600_000).toISOString(),
            sequenceNo: request.sequenceNo + 1,
            recordedByPersonId: "manager",
            correctionStatus: decision,
            correctionActorId: "manager",
            extension: {
              ...request.extension!,
              selfApproved: false,
              authorKind: "manager",
              respondsToEntryId: request.entryId,
            },
          }),
        ];
    const item = attendanceItem({
      id: `item-${request.entryId}`,
      direction: "worker_request",
      status: waiting ? "waiting-manager" : decision,
      readyToApply: waiting,
      requestEntryIds: [request.entryId],
      responseEntryIds: answers.map((answer) => answer.entryId),
      changes: [
        {
          target: request.correctsEntryId
            ? { entryId: request.correctsEntryId }
            : { missingKind: request.extension!.missingEntryKind! },
          at: request.eventAt,
          offsetMinutes: request.offsetMinutes,
        },
      ],
      reason: request.correctionReason!,
      requestedByPersonId: "worker",
      history: [request, ...answers],
    });
    return { request, answers, item };
  }

  it("keeps a manager's decline under a reopened automatic clock-out's one line", async () => {
    const clockIn = attendanceEntry({
      entryId: "clock-in",
      entryKind: "in",
      eventAt: "2026-11-26T08:00:00.000Z",
      recordedAt: "2026-11-26T08:00:00.000Z",
      offsetMinutes: 60,
      sequenceNo: 1,
      recordedByPersonId: "worker",
      extension: { ...attendanceEntry().extension!, authorKind: "worker" },
    });
    const automatic = attendanceEntry({
      eventAt: "2026-11-26T16:00:00.000Z",
      recordedAt: "2026-11-27T04:00:00.000Z",
      offsetMinutes: 60,
    });
    const { request, answers, item } = workerRequest(
      {
        entryId: "request",
        eventAt: "2026-11-26T17:00:00.000Z",
        recordedAt: "2026-11-27T09:00:00.000Z",
        sequenceNo: 3,
        correctsEntryId: automatic.entryId,
        correctionReason: "Worked later",
      },
      "declined",
    );
    const prompt = attendancePrompt({
      businessDay: "2026-11-26",
      day: {
        businessDay: "2026-11-26",
        startAt: "2026-11-26T04:00:00.000Z",
        endAt: "2026-11-27T04:00:00.000Z",
      },
      timeZone: "Europe/Madrid",
      history: [clockIn, automatic, request, ...answers],
    });
    const { el } = await mount({ inbox: attendanceInbox([prompt], [item]) });
    const card = el.shadowRoot!.querySelector("article")!;
    const read = () => Array.from(card.querySelectorAll("h2, p, li"), words);
    expect(read()).toEqual([
      "Thu 26 Nov",
      "Waitron clocked you out at 17:00, when you last used a till.",
      "You asked to change it to 18:00: Worked later · declined by a manager",
    ]);
    el.locale = "es-ES";
    await el.updateComplete;
    expect(read()).toEqual([
      "jue 26 nov",
      "Waitron registró tu salida a las 17:00, cuando usaste una caja por última vez.",
      "Pediste cambiarlo a las 18:00: Worked later · rechazada por un responsable",
    ]);
  });

  it("names the clock-in in force once a manager approved moving it", async () => {
    const [missing] = attendanceMissingTimesPrompts();
    const clockIn = attendanceEntry({
      ...missing.history[0]!,
      eventAt: "2026-11-23T08:00:00.000Z",
      recordedAt: "2026-11-23T08:00:00.000Z",
    });
    const breakStart = attendanceEntry({
      ...clockIn,
      entryId: "break-start",
      entryKind: "break_start",
      eventAt: "2026-11-23T19:15:00.000Z",
      recordedAt: "2026-11-23T19:15:00.000Z",
      sequenceNo: 2,
    });
    const breakEnd = attendanceEntry({
      ...breakStart,
      entryId: "break-end",
      entryKind: "break_end",
      eventAt: "2026-11-23T19:45:00.000Z",
      recordedAt: "2026-11-23T19:45:00.000Z",
      sequenceNo: 3,
    });
    const { request, answers, item } = workerRequest(
      {
        entryId: "request",
        eventAt: "2026-11-23T17:00:00.000Z",
        recordedAt: "2026-11-23T20:00:00.000Z",
        sequenceNo: 4,
        correctsEntryId: clockIn.entryId,
        correctionReason: "Forgot to clock in",
      },
      "approved",
    );
    const prompt = {
      ...missing,
      history: [clockIn, breakStart, breakEnd, request, ...answers],
    };
    const { el } = await mount({ inbox: attendanceInbox([prompt], [item]) });
    const card = el.shadowRoot!.querySelector("article")!;
    const read = () => Array.from(card.querySelectorAll("h2, p, li"), words);
    expect(read()).toEqual(["Mon 23 Nov", "Clocked in at 18:00, no clock-out."]);
    expect(card.querySelector("p time")!.getAttribute("datetime")).toBe("2026-11-23T17:00:00.000Z");
    el.locale = "es-ES";
    await el.updateComplete;
    expect(read()).toEqual(["lun 23 nov", "Entrada a las 18:00, sin salida."]);
  });

  it("names a clock-in a manager approved adding, with no other line", async () => {
    const [missing] = attendanceMissingTimesPrompts();
    const { request, answers, item } = workerRequest(
      {
        entryId: "request",
        eventAt: "2026-11-23T17:00:00.000Z",
        recordedAt: "2026-11-23T20:00:00.000Z",
        sequenceNo: 1,
        correctionReason: "Forgot to clock in",
        extension: { ...attendanceEntry().extension!, missingEntryKind: "in" },
      },
      "approved",
    );
    const prompt = { ...missing, history: [request, ...answers] };
    const { el } = await mount({ inbox: attendanceInbox([prompt], [item]) });
    const card = el.shadowRoot!.querySelector("article")!;
    const read = () => Array.from(card.querySelectorAll("h2, p, li"), words);
    expect(read()).toEqual(["Mon 23 Nov", "Clocked in at 18:00, no clock-out."]);
    expect(card.querySelector("p time")!.getAttribute("datetime")).toBe("2026-11-23T17:00:00.000Z");
    el.locale = "es-ES";
    await el.updateComplete;
    expect(read()).toEqual(["lun 23 nov", "Entrada a las 18:00, sin salida."]);
  });

  it("keeps a change still waiting for a manager under a missing clock-out's one line", async () => {
    const [missing] = attendanceMissingTimesPrompts();
    const clockIn = attendanceEntry({
      ...missing.history[0]!,
      eventAt: "2026-11-23T08:00:00.000Z",
      recordedAt: "2026-11-23T08:00:00.000Z",
    });
    const { request, answers, item } = workerRequest(
      {
        entryId: "request",
        eventAt: "2026-11-23T17:00:00.000Z",
        recordedAt: "2026-11-23T20:00:00.000Z",
        sequenceNo: 2,
        correctsEntryId: clockIn.entryId,
        correctionReason: "Forgot to clock in",
      },
      "waiting",
    );
    const prompt = { ...missing, history: [clockIn, request, ...answers] };
    const { el } = await mount({ inbox: attendanceInbox([prompt], [item]) });
    const card = el.shadowRoot!.querySelector("article")!;
    const read = () => Array.from(card.querySelectorAll("h2, p, li"), words);
    expect(read()).toEqual([
      "Mon 23 Nov",
      "Clocked in at 09:00, no clock-out.",
      "You asked to change it to 18:00: Forgot to clock in",
    ]);
    el.locale = "es-ES";
    await el.updateComplete;
    expect(read()).toEqual([
      "lun 23 nov",
      "Entrada a las 09:00, sin salida.",
      "Pediste cambiarlo a las 18:00: Forgot to clock in",
    ]);
  });

  it("keeps the list when a missing clock-out's day has no single clock-in in force", async () => {
    const [missing] = attendanceMissingTimesPrompts();
    const [clockIn] = missing.history;
    const prompt = {
      ...missing,
      history: [
        clockIn!,
        attendanceEntry({
          ...clockIn!,
          entryId: "second-clock-in",
          eventAt: "2026-11-23T19:10:00.000Z",
          recordedAt: "2026-11-23T19:10:00.000Z",
          sequenceNo: 2,
        }),
      ],
    };
    const { el } = await mount({ inbox: attendanceInbox([prompt]) });
    const card = el.shadowRoot!.querySelector("article")!;
    expect(Array.from(card.querySelectorAll("h2, p, li"), words)).toEqual([
      "Mon 23 Nov",
      "Some times are missing.",
      "Clocked in 19:10",
      "Clocked in 20:10",
    ]);
  });

  it("uses the singular Spanish hour article on clock-outs and answers at one", async () => {
    const [prompt] = attendanceMissingTimesPrompts();
    prompt.history = prompt.history.slice(1).map((entry) => ({
      ...entry,
      eventAt: "2026-11-24T00:35:00.000Z",
    }));
    const { el } = await mount({ locale: "es-ES", inbox: attendanceInbox([prompt]) });
    const prefixes = Array.from(el.shadowRoot!.querySelectorAll("li"), (line) =>
      words(line).split("01:35", 1)[0]!.slice(-5),
    );
    expect(prefixes).toEqual(["a la ", "a la "]);
  });

  it.each([
    ["after midnight", "2026-11-24T00:30:00.000Z", 60, "01:30, Tue 24 Nov"],
    ["at a different offset", "2026-11-23T18:35:00.000Z", 120, "20:35"],
  ] as const)("uses the recorded time %s", async (_label, eventAt, offsetMinutes, shown) => {
    const [prompt] = attendanceMissingTimesPrompts();
    prompt.history = [attendanceEntry({ eventAt, offsetMinutes })];
    const { el } = await mount({ inbox: attendanceInbox([prompt]) });
    expect(words(el.shadowRoot!.querySelector("li")!)).toBe(
      `Clocked out ${shown} · added automatically`,
    );
  });

  it("keeps both recorded offsets on a work day that crosses a clock change", async () => {
    const [prompt] = attendanceMissingTimesPrompts();
    prompt.businessDay = "2026-10-25";
    prompt.day = {
      businessDay: "2026-10-25",
      startAt: "2026-10-24T22:00:00.000Z",
      endAt: "2026-10-25T23:00:00.000Z",
    };
    prompt.history = [
      { ...prompt.history[0]!, eventAt: "2026-10-24T23:30:00.000Z", offsetMinutes: 120 },
      attendanceEntry({ eventAt: "2026-10-25T01:35:00.000Z", offsetMinutes: 60 }),
    ];
    const { el } = await mount({ inbox: attendanceInbox([prompt]) });
    expect(Array.from(el.shadowRoot!.querySelectorAll("time"), words)).toEqual([
      "01:30 +02:00",
      "02:35 +01:00",
    ]);
    el.locale = "es-ES";
    await el.updateComplete;
    expect(words(el.shadowRoot!.querySelector("li")!)).toBe(
      "Fichaste la entrada a la 01:30 +02:00",
    );
  });

  it("shows the break range, manager entry and worker correction with its decline", async () => {
    const [prompt] = attendanceMissingTimesPrompts();
    const [clockIn, clockOut, answer] = prompt.history;
    const correction = attendanceEntry({
      ...answer!,
      entryKind: "correction",
      eventAt: "2026-11-23T18:45:00.000Z",
      correctsEntryId: clockOut!.entryId,
      correctionStatus: "requested",
      correctionReason: "Finished the stock count",
      correctionActorId: "worker",
      extension: { ...clockIn!.extension!, direction: "worker_request" },
    });
    prompt.history = [
      { ...clockIn!, extension: undefined },
      {
        ...clockIn!,
        entryId: "break-start",
        entryKind: "break_start",
        eventAt: "2026-11-23T18:15:00.000Z",
      },
      {
        ...clockIn!,
        entryId: "break-end",
        entryKind: "break_end",
        eventAt: "2026-11-23T18:30:00.000Z",
      },
      {
        ...clockOut!,
        recordedByPersonId: "manager",
        extension: { ...clockIn!.extension!, authorKind: "manager" },
      },
      correction,
      attendanceEntry({
        ...correction,
        entryId: "decline",
        correctionStatus: "declined",
        correctionActorId: "manager",
        recordedByPersonId: "manager",
        extension: {
          ...correction.extension!,
          authorKind: "manager",
          respondsToEntryId: correction.entryId,
        },
      }),
    ];
    const { el } = await mount({ inbox: attendanceInbox([prompt]) });
    expect(Array.from(el.shadowRoot!.querySelectorAll("li"), words)).toEqual([
      "Clocked in 19:10",
      "Break 19:15 to 19:30",
      "Clocked out 19:35 · added by a manager",
      "You asked to change it to 19:45: Finished the stock count · declined by a manager",
    ]);
  });

  it.each(["single", "pair", "pair across work days"])(
    "shows the reason once for a declined missing-time request (%s)",
    async (scenario) => {
      const prompt = attendanceMissingTimesPrompts()[1];
      const acrossDays = scenario === "pair across work days";
      const clockIn = attendanceEntry({
        entryId: "request-in",
        entryKind: "correction",
        eventAt: "2026-11-24T08:00:00.000Z",
        offsetMinutes: 60,
        recordedByPersonId: "worker",
        correctionStatus: "requested",
        correctionReason: "The till was offline",
        extension: {
          ...attendanceEntry().extension!,
          authorKind: "worker",
          direction: "worker_request",
          missingEntryKind: "in",
        },
      });
      const clockOut = attendanceEntry({
        ...clockIn,
        entryId: "request-out",
        eventAt: acrossDays ? "2026-11-25T04:30:00.000Z" : "2026-11-24T16:00:00.000Z",
        extension: { ...clockIn.extension!, missingEntryKind: "out" },
      });
      const requests = scenario === "single" ? [clockIn] : [clockIn, clockOut];
      const declines = requests.map((entry) =>
        attendanceEntry({
          ...entry,
          entryId: `decline-${entry.entryId}`,
          recordedByPersonId: "manager",
          correctionStatus: "declined",
          extension: {
            ...entry.extension!,
            authorKind: "manager",
            respondsToEntryId: entry.entryId,
          },
        }),
      );
      const history = [...requests, ...declines];
      prompt.history = acrossDays ? [clockIn, declines[0]!] : history;
      const item = attendanceItem({
        direction: "worker_request",
        status: "declined",
        readyToApply: false,
        requestEntryIds: requests.map((entry) => entry.entryId),
        responseEntryIds: declines.map((entry) => entry.entryId),
        changes: requests.map(({ eventAt: at, offsetMinutes, extension }) => ({
          target: { missingKind: extension!.missingEntryKind! },
          at,
          offsetMinutes,
        })),
        reason: "The till was offline",
        requestedByPersonId: "worker",
        history,
      });
      const { el } = await mount({ inbox: attendanceInbox([prompt], [item]) });
      const lines = () => Array.from(el.shadowRoot!.querySelectorAll("li"), words);
      expect(lines()).toEqual(
        scenario === "pair"
          ? [
              "You asked to add a clock-in at 09:00 · declined by a manager",
              "You asked to add a clock-out at 17:00: The till was offline · declined by a manager",
            ]
          : ["You asked to add a clock-in at 09:00: The till was offline · declined by a manager"],
      );
      el.locale = "es-ES";
      await el.updateComplete;
      expect(lines()).toEqual(
        scenario === "pair"
          ? [
              "Pediste añadir una entrada a las 09:00 · rechazada por un responsable",
              "Pediste añadir una salida a las 17:00: The till was offline · rechazada por un responsable",
            ]
          : [
              "Pediste añadir una entrada a las 09:00: The till was offline · rechazada por un responsable",
            ],
      );
    },
  );

  it.each([
    [["out"], "2026-11-25T16:00:00.000Z", "clocking out at 17:00", "fichar la salida a las 17:00"],
    [
      ["in", "out"],
      "2026-11-25T16:00:00.000Z",
      "clocking in at 09:00 and out at 17:00",
      "fichar la entrada a las 09:00 y la salida a las 17:00",
    ],
    [
      ["in", "out"],
      "2026-11-26T00:00:00.000Z",
      "clocking in at 09:00 and out at 01:00, Thu 26 Nov",
      "fichar la entrada a las 09:00 y la salida a la 01:00, jue 26 nov",
    ],
  ] as const)(
    "names the missing clock events above the decision (%j, %s)",
    async (kinds, outAt, english, spanish) => {
      const item = attendanceItem({
        changes: kinds.map((missingKind) => ({
          target: { missingKind },
          at: missingKind === "in" ? "2026-11-25T08:00:00.000Z" : outAt,
          offsetMinutes: 60,
        })),
        history: [],
        reason: "The till was offline",
      });
      const prompt = attendancePrompt({
        kind: "proposal",
        itemId: item.id,
        questionId: null,
        businessDay: null,
        timeZone: "Europe/Madrid",
        history: item.history,
      });
      const { el } = await mount({ inbox: attendanceInbox([prompt], [item]) });
      const card = el.shadowRoot!.querySelector("article")!;
      expect(words(card)).toBe(
        `Wed 25 Nov. A manager proposed ${english}: The till was offline Accept Disagree`,
      );
      el.locale = "es-ES";
      await el.updateComplete;
      expect(words(card)).toBe(
        `mié 25 nov. Un responsable propuso ${spanish}: The till was offline Aceptar No estoy de acuerdo`,
      );
    },
  );

  it("proposals show the distinct original and proposed times, reason and both worker decisions", async () => {
    const item = attendanceItem();
    const prompt = attendancePrompt({
      id: "proposal",
      questionId: null,
      itemId: item.id,
      kind: "proposal",
      businessDay: null,
      day: null,
      timeZone: "Europe/Madrid",
      automaticEntryId: null,
      history: item.history,
    });
    const question = attendancePrompt({ history: item.history });
    const { el } = await mount({ inbox: attendanceInbox([question, prompt], [item]) });
    expect(words(el.shadowRoot!.querySelector('[data-prompt="proposal"]')!)).toBe(
      "Tue 13 Oct. A manager proposed 18:00 instead of 17:00: Finished the stock count Accept Disagree",
    );
    expect(el.shadowRoot!.textContent!.split(item.reason)).toHaveLength(2);
    const decisions = watch(el, "attendance-decide");
    await userEvent.click(button(el, "[data-accept]"));
    await userEvent.click(button(el, "[data-disagree]"));
    expect(decisions.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([
      [{ itemId: "proposal", action: "accept" }, true, true],
      [{ itemId: "proposal", action: "disagree" }, true, true],
    ]);
    expect(el.shadowRoot!.querySelector('[data-prompt="proposal"] [data-confirm]')).toBeNull();
  });

  it("a sequence-blocked proposal can be disputed but cannot be accepted", async () => {
    const item = attendanceItem({ readyToApply: false });
    const prompt = attendancePrompt({
      kind: "proposal",
      questionId: null,
      itemId: item.id,
      history: item.history,
    });
    const { el } = await mount({ inbox: attendanceInbox([prompt], [item]) });
    expect(button(el, "[data-accept]").hasAttribute("disabled")).toBe(true);
    expect(button(el, "[data-disagree]").hasAttribute("disabled")).toBe(false);
  });

  it("a replaced or missing proposal cannot emit either decision", async () => {
    const prompt = attendancePrompt({ kind: "proposal", questionId: null, itemId: "proposal" });
    const { el } = await mount({
      inbox: attendanceInbox([prompt], [attendanceItem({ status: "overtaken" })]),
    });
    expect(el.shadowRoot!.querySelector("[data-accept]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-disagree]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("A newer change replaced this request.");
    el.inbox = attendanceInbox([prompt]);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-accept]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-disagree]")).toBeNull();
  });

  it("holds the supplied oldest-first order and does not turn a pending request into a question", async () => {
    const first = attendancePrompt();
    const next = attendancePrompt({
      id: "next",
      questionId: "next",
    });
    const { el } = await mount({
      inbox: attendanceInbox(
        [first, next],
        [attendanceItem({ direction: "worker_request", status: "waiting-manager" })],
      ),
    });
    expect(
      [...el.shadowRoot!.querySelectorAll("[data-prompt]")].map((p) =>
        p.getAttribute("data-prompt"),
      ),
    ).toEqual(["question", "next"]);
    el.inbox = attendanceInbox(
      [],
      [attendanceItem({ direction: "worker_request", status: "waiting-manager" })],
    );
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-prompt]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-confirm]")).toBeNull();
  });

  it("a held or failed read keeps Answer later and Retry read usable without writing an answer", async () => {
    const { el } = await mount({ inbox: null, reading: true });
    const canceled = watch(el, "cancel-attendance");
    const retried = watch(el, "retry-attendance");
    const confirms = watch(el, "attendance-confirm");
    expect(button(el, "[data-cancel]").hasAttribute("disabled")).toBe(false);
    await userEvent.click(button(el, "[data-cancel]"));
    el.reading = false;
    el.error = "Hours could not be read";
    el.canRetryRead = true;
    await el.updateComplete;
    expect(
      el.shadowRoot!.querySelector("wt-foot-button-bar > [slot=message][data-error][role=alert]")!
        .textContent,
    ).toBe("Hours could not be read");
    await userEvent.click(button(el, "[data-retry]"));
    expect(canceled).toHaveLength(1);
    expect(retried).toHaveLength(1);
    expect(confirms).toHaveLength(0);
  });

  it("a keyboard Retry read given retryRead sends no event and hands focus to the heading once it loads", async () => {
    const { el } = await mount({ error: "Hours could not be read", canRetryRead: true });
    const retried = watch(el, "retry-attendance");
    el.retryRead = async () => {
      await Promise.resolve();
      Object.assign(el, { error: "", canRetryRead: false });
    };
    button(el, "[data-retry]").focus();
    await userEvent.keyboard("{Enter}");
    const heading = el.shadowRoot!.querySelector("h1")!;
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading));
    expect(retried).toHaveLength(0);
  });

  it("read and write gates stop repeat actions while a refusal leaves them retryable", async () => {
    const { el } = await mount({ busy: true });
    expect(button(el, "[data-confirm]").hasAttribute("disabled")).toBe(true);
    expect(button(el, "[data-edit]").hasAttribute("disabled")).toBe(true);
    expect(button(el, "[data-cancel]").hasAttribute("disabled")).toBe(true);
    el.busy = false;
    el.reading = true;
    await el.updateComplete;
    expect(button(el, "[data-confirm]").hasAttribute("disabled")).toBe(true);
    expect(button(el, "[data-cancel]").hasAttribute("disabled")).toBe(false);
    el.reading = false;
    el.error = "Response refused";
    await el.updateComplete;
    expect(button(el, "[data-confirm]").hasAttribute("disabled")).toBe(false);
    expect(button(el, "[data-edit]").hasAttribute("disabled")).toBe(false);
  });

  it("while Answer later is under way, keeps the card still with Answer later loading and sends nothing", async () => {
    const { el } = await mount({ reading: true, leaving: true });
    const canceled = watch(el, "cancel-attendance");
    const confirms = watch(el, "attendance-confirm");
    expect(el.shadowRoot!.querySelector("[role=status]")).toBeNull();
    expect(button(el, "[data-cancel]").hasAttribute("loading")).toBe(true);
    el.reading = false;
    await el.updateComplete;
    expect(button(el, "[data-confirm]").hasAttribute("disabled")).toBe(true);
    button(el, "[data-cancel]").click();
    button(el, "[data-confirm]").click();
    expect([canceled, confirms]).toEqual([[], []]);
    el.readError = { message: "Failed to read", unreachable: false };
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-first-read-retry]")).toBeNull();
    expect(el.shadowRoot!.textContent).toContain("Failed to read");
  });

  it("keeps questions in place and announces a slow refresh without shapes", async () => {
    const { el } = await mount();
    const card = el.shadowRoot!.querySelector("article")!;
    const top = card.getBoundingClientRect().top;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      el.reading = true;
      await el.updateComplete;
      await vi.advanceTimersByTimeAsync(5000);
      await el.updateComplete;
      const pending = el.shadowRoot!.querySelector("[role=status]")!;
      expect(pending?.getAttribute("aria-label")).toBe("Reading your hours…");
      expect(pending.querySelector('[data-stage="waiting"]')).not.toBeNull();
      expect(pending.querySelector("wt-placeholder")).toBeNull();
      expect(card.getBoundingClientRect().top).toBe(top);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows delayed shapes only when the questions have not arrived", async () => {
    const { el } = await mount({ reading: true });
    el.inbox = null;
    await el.updateComplete;
    const pending = el.shadowRoot!.querySelector("[role=status]")!;
    expect(pending.getAttribute("aria-label")).toBe("Reading your hours…");
    expect(pending.querySelector("wt-placeholder")).toBeNull();
    await vi.waitFor(() => expect(pending.querySelector("wt-placeholder")).not.toBeNull());
  });

  it("keeps answers blocked in the dashboard while the worker retries the recorded response", async () => {
    const { el } = await mount({ inDialog: true, blocked: true, canRetry: true, error: "Lost" });
    const confirms = watch(el, "attendance-confirm");
    const retries = watch(el, "retry-attendance-command");
    expect(el.shadowRoot!.querySelector("[data-cancel]")).toBeNull();
    el.style.inlineSize = "1024px";
    const line = button(el, "[slot=message]");
    expect(line.textContent).toBe("Lost");
    const answer = button(el, "[data-confirm]");
    const retry = button(el, "[data-retry-command]");
    expect(line.offsetLeft).toBe(retry.offsetLeft);
    expect(answer.hasAttribute("disabled")).toBe(true);
    expect(retry.hasAttribute("disabled")).toBe(false);
    answer.click();
    await userEvent.click(retry);
    expect(confirms).toEqual([]);
    expect(retries).toHaveLength(1);
    el.reading = true;
    await el.updateComplete;
    retry.click();
    expect(retry.hasAttribute("disabled")).toBe(true);
    expect(retries).toHaveLength(1);
  });

  it("keeps a failed inbox read visible with the retry offered inside the dashboard", async () => {
    const { el } = await mount({
      inDialog: true,
      readError: { message: "The questions could not be loaded.", unreachable: false },
    });
    const reads = watch(el, "retry-attendance");
    expect(
      el.shadowRoot!.querySelector("[data-first-read-failed] [role=alert]")?.textContent?.trim(),
    ).toBe("The questions could not be loaded.");
    await userEvent.click(button(el, "[data-first-read-retry]"));
    expect(reads).toHaveLength(1);
    el.readError = undefined;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-foot-button-bar")).toBeNull();
  });

  it("retained detached controls cannot answer or cancel for a departed operator", async () => {
    const { el } = await mount();
    const confirms = watch(el, "attendance-confirm");
    const canceled = watch(el, "cancel-attendance");
    const confirm = button(el, "[data-confirm]");
    const cancel = button(el, "[data-cancel]");
    el.remove();
    confirm.click();
    cancel.click();
    expect(confirms).toEqual([]);
    expect(canceled).toEqual([]);
  });

  it("switches all question actions to Spanish without introducing an optional hours step", async () => {
    const { el } = await mount();
    expect(button(el, "[data-confirm]").textContent!.trim()).toBe("That's right");
    el.locale = "es-ES";
    await el.updateComplete;
    expect(button(el, "[data-confirm]").textContent!.trim()).toBe("Es correcto");
    expect(button(el, "[data-edit]").textContent!.trim()).toBe("Corregir mis horas");
    expect(button(el, "[data-cancel]").textContent!.trim()).toBe("Responder más tarde");
    expect(el.shadowRoot!.textContent).not.toMatch(/My hours|Mis horas|Clock in/);
  });
});

describe("a till use or a rota shift nobody clocked", () => {
  const card = (el: AttendanceQuestions, id: string) =>
    el.shadowRoot!.querySelector(`[data-prompt="${id}"]`)!;
  const answers = (article: Element) =>
    Array.from(article.querySelectorAll("wt-button"), (action) => [
      words(action),
      action.getAttribute("variant"),
    ]);

  it("asks about the till use in one line, with I wasn't working above Fix my hours", async () => {
    const { el } = await mount({ inbox: attendanceInbox([attendanceTillUsePrompt()]) });
    const article = card(el, "till-use");
    expect(Array.from(article.querySelectorAll("h2, p, li"), words)).toEqual([
      "Thu 26 Nov",
      "Were you working when you used the till at 16:52?",
    ]);
    const time = article.querySelector("p.sentence time")!;
    expect(time.getAttribute("datetime")).toBe("2026-11-26T15:52:00.000Z");
    expect(Number(getComputedStyle(time).fontWeight)).toBeGreaterThan(
      Number(getComputedStyle(time.closest("p")!).fontWeight),
    );
    expect(answers(article)).toEqual([
      ["I wasn't working", "primary"],
      ["Fix my hours", "secondary"],
    ]);
    const notWorking = button(el, "[data-not-working]").getBoundingClientRect();
    expect(button(el, "[data-edit]").getBoundingClientRect().top).toBeGreaterThanOrEqual(
      notWorking.bottom,
    );
    el.locale = "es-ES";
    await el.updateComplete;
    expect(Array.from(article.querySelectorAll("h2, p, li"), words)).toEqual([
      "jue 26 nov",
      "¿Estabas trabajando cuando usaste la caja a las 16:52?",
    ]);
    expect(Array.from(article.querySelectorAll("wt-button"), words)).toEqual([
      "No estaba trabajando",
      "Corregir mis horas",
    ]);
  });

  it("uses the singular Spanish hour article for a till use at one", async () => {
    const prompt = attendanceTillUsePrompt({
      subject: { kind: "till-use", at: "2026-11-26T00:15:00.000Z", offsetMinutes: 60 },
    });
    const { el } = await mount({ locale: "es-ES", inbox: attendanceInbox([prompt]) });
    expect(words(el.shadowRoot!.querySelector("p.sentence")!)).toBe(
      "¿Estabas trabajando cuando usaste la caja a la 01:15?",
    );
  });

  it.each([
    ["es-ES", "a\u00a0las\u00a016:52"],
    ["ca-ES", "a\u00a0les\u00a016:52"],
    ["ca-ES-valencia", "a\u00a0les\u00a016:52"],
  ])("keeps the till use's hour with its article on one line in %s", async (locale, together) => {
    const { el } = await mount({ locale, inbox: attendanceInbox([attendanceTillUsePrompt()]) });
    expect(el.shadowRoot!.querySelector("p.sentence")!.textContent).toContain(together);
  });

  it("names a rota shift nobody clocked by its range, with the till use's two answers", async () => {
    const { el } = await mount({ inbox: attendanceInbox([attendanceRotaPrompt()]) });
    const article = card(el, "rota");
    expect(Array.from(article.querySelectorAll("h2, p, li"), words)).toEqual([
      "Thu 26 Nov",
      "Rota shift 17:00–23:30, no clock-in or clock-out.",
    ]);
    const range = article.querySelector("p.sentence .short-time")!;
    expect(words(range)).toBe("17:00–23:30");
    expect(Number(getComputedStyle(range).fontWeight)).toBeGreaterThan(
      Number(getComputedStyle(range.closest("p")!).fontWeight),
    );
    expect(answers(article)).toEqual([
      ["I wasn't working", "primary"],
      ["Fix my hours", "secondary"],
    ]);
    el.locale = "es-ES";
    await el.updateComplete;
    expect(words(article.querySelector("p.sentence")!)).toBe(
      "Turno del cuadrante 17:00–23:30, sin entrada ni salida.",
    );
  });

  it("sends I wasn't working for that question only, once, and Fix my hours with its prompt", async () => {
    const prompt = attendanceTillUsePrompt();
    const { el } = await mount({ inbox: attendanceInbox([prompt]) });
    const notWorking = watch(el, "attendance-not-working");
    const edits = watch(el, "attendance-edit");
    const confirms = watch(el, "attendance-confirm");
    await userEvent.click(button(el, "[data-not-working]"));
    await userEvent.click(button(el, "[data-edit]"));
    expect(notWorking.map((e) => [e.detail, e.bubbles, e.composed])).toEqual([
      [{ questionId: "till-use" }, true, true],
    ]);
    expect(edits.map((e) => e.detail)).toEqual([{ prompt }]);
    expect(confirms).toEqual([]);
    el.busy = true;
    await el.updateComplete;
    button(el, "[data-not-working]").click();
    expect(notWorking).toHaveLength(1);
  });

  it("offers no I wasn't working on a question about a recorded time", async () => {
    const { el } = await mount();
    expect(el.shadowRoot!.querySelector("[data-not-working]")).toBeNull();
  });

  it("drops a press on a card's buttons in their first 800 ms after the card above went", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const first = attendanceTillUsePrompt();
      const second = attendancePrompt();
      const { el } = await mount({ inbox: attendanceInbox([first, second]) });
      const confirms = watch(el, "attendance-confirm");
      const notWorking = watch(el, "attendance-not-working");
      button(el, "[data-prompt=till-use] [data-not-working]").click();
      expect(notWorking).toHaveLength(1);
      el.inbox = attendanceInbox([second]);
      await el.updateComplete;
      const moved = button(el, "[data-prompt=question] [data-confirm]");
      expect(moved.getAttribute("variant")).toBe("primary");
      expect(moved.hasAttribute("disabled")).toBe(false);
      vi.advanceTimersByTime(100);
      moved.click();
      expect(confirms).toEqual([]);
      vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS);
      moved.click();
      expect(confirms.map((e) => e.detail)).toEqual([{ questionId: "question" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a press begun on a moved card in its first 800 ms when the click lands after them", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const second = attendancePrompt();
      const { el } = await mount({ inbox: attendanceInbox([attendanceTillUsePrompt(), second]) });
      const confirms = watch(el, "attendance-confirm");
      el.inbox = attendanceInbox([second]);
      await el.updateComplete;
      const moved = button(el, "[data-confirm]");
      vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS - 50);
      await mouse("mousePressed", moved);
      vi.advanceTimersByTime(100);
      await mouse("mouseReleased", moved);
      expect(confirms).toEqual([]);
      await mouse("mousePressed", moved);
      await mouse("mouseReleased", moved);
      expect(confirms.map((e) => e.detail)).toEqual([{ questionId: "question" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("takes a press begun on a moved card once its first 800 ms are over", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const second = attendancePrompt();
      const { el } = await mount({ inbox: attendanceInbox([attendanceTillUsePrompt(), second]) });
      const confirms = watch(el, "attendance-confirm");
      el.inbox = attendanceInbox([second]);
      await el.updateComplete;
      const moved = button(el, "[data-confirm]");
      vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS);
      await mouse("mousePressed", moved);
      await mouse("mouseReleased", moved);
      expect(confirms.map((e) => e.detail)).toEqual([{ questionId: "question" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("drops a press on a new question in the answered card's place in its first 800 ms", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const { el } = await mount({ inbox: attendanceInbox([attendanceTillUsePrompt()]) });
      const notWorking = watch(el, "attendance-not-working");
      button(el, "[data-not-working]").click();
      expect(notWorking.map((e) => e.detail)).toEqual([{ questionId: "till-use" }]);
      el.inbox = attendanceInbox([
        attendanceTillUsePrompt({
          id: "next-till-use",
          questionId: "next-till-use",
          subject: { kind: "till-use", at: "2026-11-26T17:10:00.000Z", offsetMinutes: 60 },
        }),
      ]);
      await el.updateComplete;
      expect(words(el.shadowRoot!.querySelector("p.sentence")!)).toBe(
        "Were you working when you used the till at 18:10?",
      );
      const next = button(el, "[data-not-working]");
      vi.advanceTimersByTime(MOVED_PRESS_GUARD_MS - 50);
      await mouse("mousePressed", next);
      vi.advanceTimersByTime(100);
      await mouse("mouseReleased", next);
      expect(notWorking).toHaveLength(1);
      await mouse("mousePressed", next);
      await mouse("mouseReleased", next);
      expect(notWorking.map((e) => e.detail)).toEqual([
        { questionId: "till-use" },
        { questionId: "next-till-use" },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("forgets a moved card that goes, so it comes back without the hold", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const second = attendancePrompt();
      const { el } = await mount({ inbox: attendanceInbox([attendanceTillUsePrompt(), second]) });
      const confirms = watch(el, "attendance-confirm");
      el.inbox = attendanceInbox([second]);
      await el.updateComplete;
      el.inbox = attendanceInbox([]);
      await el.updateComplete;
      el.inbox = attendanceInbox([second]);
      await el.updateComplete;
      vi.advanceTimersByTime(100);
      button(el, "[data-confirm]").click();
      expect(confirms.map((e) => e.detail)).toEqual([{ questionId: "question" }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves a card alone when the card that went was below it", async () => {
    vi.useFakeTimers({ toFake: ["performance"] });
    try {
      const first = attendancePrompt();
      const second = attendanceTillUsePrompt();
      const { el } = await mount({ inbox: attendanceInbox([first, second]) });
      const confirms = watch(el, "attendance-confirm");
      el.inbox = attendanceInbox([first]);
      await el.updateComplete;
      vi.advanceTimersByTime(100);
      button(el, "[data-confirm]").click();
      expect(confirms.map((e) => e.detail)).toEqual([{ questionId: "question" }]);
    } finally {
      vi.useRealTimers();
    }
  });
});

it("with an address, Fix my hours is a link that leaves Ctrl-click to the browser and opens once by click, Enter or Space", async () => {
  const { el } = await mount({ editHref: (questionId) => `/my-hours/question/${questionId}` });
  const opened = watch(el, "attendance-edit");
  const clicks: Event[] = [];
  el.addEventListener("click", (event) => clicks.push(event), true);
  const leftToBrowser: boolean[] = [];
  el.addEventListener("click", (event) => {
    leftToBrowser.push(!event.defaultPrevented);
    event.preventDefault();
  });
  const fix = button(el, "[data-edit]");
  const control = () => fix.shadowRoot!.querySelector<HTMLElement>("a")!;
  expect(control()).not.toBeNull();
  expect(control().getAttribute("href")).toBe("/my-hours/question/question");
  expect(fix.hasAttribute("data-own-click")).toBe(true);
  control().dispatchEvent(
    new MouseEvent("click", { ctrlKey: true, bubbles: true, composed: true, cancelable: true }),
  );
  expect(leftToBrowser).toEqual([true]);
  expect(opened).toHaveLength(0);

  await userEvent.click(fix);
  expect(opened).toHaveLength(1);
  fix.focus();
  await userEvent.keyboard("{Enter}");
  expect(opened).toHaveLength(2);
  await userEvent.keyboard(" ");
  expect(opened).toHaveLength(3);
  expect(clicks.slice(1).map((event) => event.defaultPrevented)).toEqual([true, true, true]);
  expect(opened[0]!.detail).toEqual({ prompt: el.inbox!.prompts[0] });

  el.busy = true;
  await el.updateComplete;
  await vi.waitFor(() => expect(control().getAttribute("aria-disabled")).toBe("true"));
  expect(control().hasAttribute("href")).toBe(false);
  control().click();
  expect(opened).toHaveLength(3);
});

it("without an address a question's Fix my hours stays a button", async () => {
  const { el } = await mount();
  const fix = button(el, "[data-edit]");
  expect(fix.shadowRoot!.querySelector("button")).not.toBeNull();
  expect(fix.shadowRoot!.querySelector("a")).toBeNull();
});
