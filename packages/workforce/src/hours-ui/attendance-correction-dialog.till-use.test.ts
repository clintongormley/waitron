import { LitElement, html } from "lit";
import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { LeaveController } from "@waitron/ui";
import { cleanup, host, mount as mountElement } from "@waitron/ui/src/test-helpers.js";
import { fixDay } from "../../test/fix-my-hours-fixtures.js";
import {
  field,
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
/** A till use at a +01:00 venue whose business day starts at 05:00, given as its wall clock. */
const used = (wall: string) => ({
  at: new Date(Date.parse(`${wall}:00.000Z`) - 3_600_000).toISOString(),
  offsetMinutes: 60,
  dayStarts: "05:00",
});

const mount = (times: Times, tillUse: string) =>
  mountDialog({ initialChanges: [], workerDay: fixDay(times), tillUse: used(tillUse) });
const root = (el: AttendanceCorrectionDialog) => el.shadowRoot!;
const dialog = (el: AttendanceCorrectionDialog) => root(el).querySelector("wt-dialog")!;
/** Each choice's label, its time at the row's end, and whether it is the shared boxed row with
 * no leading icon and no check. */
const choices = (el: AttendanceCorrectionDialog) =>
  [...root(el).querySelectorAll("wt-choice-tile")].map((tile) => [
    tile.label,
    tile.hint,
    tile.size === "row" && tile.checkPosition === "none" && tile.childElementCount === 0,
  ]);
const groupLabels = (el: AttendanceCorrectionDialog) =>
  [...root(el).querySelectorAll("[data-group-label]")].map((label) => label.textContent!.trim());
const times = (el: AttendanceCorrectionDialog) =>
  [...root(el).querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]')].map(
    ({ label, value, name }) => [label, value, name],
  );
const tillUsed = (el: AttendanceCorrectionDialog) => {
  const row = root(el).querySelector("wt-dialog > dl:first-child > [data-till-use]");
  return (
    row && [
      row.querySelector("dt")!.textContent!.trim(),
      row.querySelector("dd")!.textContent!.trim(),
    ]
  );
};
async function choose(el: AttendanceCorrectionDialog, label: string) {
  const row = [...root(el).querySelectorAll("wt-choice-tile")].find((r) => r.label === label)!;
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
/** The label of the choice row whose button holds focus, or the name of what else holds it. */
const focused = (el: AttendanceCorrectionDialog) => {
  const active = root(el).activeElement;
  if (active?.localName !== "wt-choice-tile") return active?.localName ?? "nothing";
  const row = active as HTMLElementTagNameMap["wt-choice-tile"];
  return row.shadowRoot!.activeElement?.localName === "button" ? row.label : "the row's host";
};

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
    expect([...root(el).querySelectorAll("wt-choice-tile")].map((tile) => tile.chevron)).toEqual([
      true,
      true,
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
    const order = [...root(el).querySelectorAll("[data-group-label], wt-choice-tile")].map(
      (node) => node.textContent!.trim() || (node as HTMLElementTagNameMap["wt-choice-tile"]).label,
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

  it("says beside the clock-in when it moves past a recorded break the step does not show", async () => {
    const el = await mount(
      [
        ["in", "2026-11-26T17:10"],
        ["break_start", "2026-11-26T19:00"],
        ["break_end", "2026-11-26T19:15"],
        ["out", "2026-11-26T21:20"],
      ],
      "2026-11-26T16:52",
    );
    const seen = watch(el);
    await choose(el, "Change clock-in");
    expect(times(el)).toEqual([["Clocked in", "17:10", "attendanceTime0"]]);
    await fill(el, "attendanceTime0", "19:10");
    await fill(el, "attendanceReason", "Came in later than recorded.");
    send(el).click();
    await el.updateComplete;
    expect(seen).toEqual([]);
    expect((field(el, "attendanceTime0") as HTMLElementTagNameMap["wt-input"]).error).toBe(
      "The break must be inside its shift.",
    );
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

  it("disables Back, with Cancel, while the request is sending", async () => {
    const el = await mount(evening, "2026-11-26T16:52");
    await choose(el, "Change clock-in");
    const backButton = () =>
      dialog(el).shadowRoot!.querySelector<HTMLElementTagNameMap["wt-button"]>("wt-button.back")!;
    const cancel = root(el).querySelector<HTMLElementTagNameMap["wt-button"]>("[data-cancel]")!;
    el.busy = true;
    await el.updateComplete;
    await dialog(el).updateComplete;
    expect([backButton().disabled, cancel.disabled]).toEqual([true, true]);
    el.busy = false;
    await el.updateComplete;
    await dialog(el).updateComplete;
    expect([backButton().disabled, cancel.disabled]).toEqual([false, false]);
  });

  it("disables the choices while the request is sending", async () => {
    const el = await mount(evening, "2026-11-26T16:52");
    const disabled = () =>
      [...root(el).querySelectorAll("wt-choice-tile")].map((tile) => [tile.label, tile.disabled]);
    expect(disabled()).toEqual([
      ["Change clock-in", false],
      ["Add a separate shift", false],
    ]);
    el.busy = true;
    await el.updateComplete;
    expect(disabled()).toEqual([
      ["Change clock-in", true],
      ["Add a separate shift", true],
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

describe("Fix my hours from a till-use question after midnight", () => {
  const night: Times = [
    ["in", "2026-11-26T20:00"],
    ["out", "2026-11-27T01:30"],
  ];
  const helpTexts = (el: AttendanceCorrectionDialog) =>
    [...root(el).querySelectorAll<HTMLElementTagNameMap["wt-input"]>('wt-input[type="time"]')].map(
      ({ helpText }) => helpText,
    );

  for (const [times, choice, first, second] of [
    [night, "Add a separate shift", "attendanceTime2", "attendanceTime3"],
    [[], "Add a shift", "attendanceTime0", "attendanceTime1"],
  ] as const) {
    it(`dates the times of "${choice}" on the till use's night, and refuses a clock-in that is not on the work date`, async () => {
      const el = await mount([...times], "2026-11-27T01:50");
      const seen = watch(el);
      await choose(el, choice);
      await fill(el, first, "01:40");
      await fill(el, second, "02:00");
      await fill(el, "attendanceReason", "Cashed up after my shift.");
      expect(helpTexts(el)).toEqual(["Fri 27 Nov", "Fri 27 Nov"]);
      expect(root(el).querySelector(".preview")).toBeNull();
      send(el).click();
      await el.updateComplete;
      expect(seen).toEqual([]);
      const clockIn = field(el, first) as HTMLElementTagNameMap["wt-input"];
      expect(clockIn.error).toBe("A new shift can’t start after midnight.");
    });
  }

  it("says what failed, with no date field to change, for a clock-out two days after the work date", async () => {
    const el = await mount(evening, "2026-11-27T01:50");
    await choose(el, "Add a separate shift");
    await fill(el, "attendanceTime2", "01:40");
    await fill(el, "attendanceTime3", "01:30");
    await fill(el, "attendanceReason", "Cashed up after closing.");
    expect(helpTexts(el)).toEqual(["Fri 27 Nov", "Sat 28 Nov"]);
    send(el).click();
    await el.updateComplete;
    expect(
      ["attendanceTime2", "attendanceTime3"].map(
        (name) => (field(el, name) as HTMLElementTagNameMap["wt-input"]).error,
      ),
    ).toEqual([
      "A new shift can’t start after midnight.",
      "A time can’t be later than the day after the work date.",
    ]);
  });

  it("sends a separate shift from the work date's evening to past a till use after midnight", async () => {
    const el = await mount(evening, "2026-11-27T00:10");
    const seen = watch(el);
    await choose(el, "Add a separate shift");
    await fill(el, "attendanceTime2", "23:55");
    await fill(el, "attendanceTime3", "00:20");
    await fill(el, "attendanceReason", "Cashed up after closing.");
    expect(helpTexts(el)).toEqual(["", "Fri 27 Nov"]);
    send(el).click();
    expect(seen.map((event) => event.detail)).toEqual([
      {
        date: "2026-11-26",
        changes: [
          { target: { missingKind: "in" }, at: "2026-11-26T22:55:00.000Z", offsetMinutes: 60 },
          { target: { missingKind: "out" }, at: "2026-11-26T23:20:00.000Z", offsetMinutes: 60 },
        ],
        reason: "Cashed up after closing.",
      },
    ]);
  });

  it("dates a separate shift typed just after a till use after midnight on the next day, and refuses its clock-in", async () => {
    const el = await mount(evening, "2026-11-27T00:10");
    const seen = watch(el);
    await choose(el, "Add a separate shift");
    await fill(el, "attendanceTime2", "00:15");
    await fill(el, "attendanceTime3", "00:30");
    await fill(el, "attendanceReason", "Cashed up after closing.");
    expect(helpTexts(el)).toEqual(["Fri 27 Nov", "Fri 27 Nov"]);
    send(el).click();
    await el.updateComplete;
    expect(seen).toEqual([]);
    const clockIn = field(el, "attendanceTime2") as HTMLElementTagNameMap["wt-input"];
    expect(clockIn.error).toBe("A new shift can’t start after midnight.");
  });

  it("dates a separate shift typed before the business day starts on the next day, for a till use on the work date", async () => {
    const el = await mount(evening, "2026-11-26T16:52");
    const seen = watch(el);
    await choose(el, "Add a separate shift");
    await fill(el, "attendanceTime2", "03:00");
    await fill(el, "attendanceTime3", "04:00");
    await fill(el, "attendanceReason", "Cashed up after closing.");
    expect(helpTexts(el)).toEqual(["Fri 27 Nov", "Fri 27 Nov"]);
    send(el).click();
    await el.updateComplete;
    expect(seen).toEqual([]);
    const clockIn = field(el, "attendanceTime2") as HTMLElementTagNameMap["wt-input"];
    expect(clockIn.error).toBe("A new shift can’t start after midnight.");
  });

  it("refuses a separate shift whose clock-in is after midnight, before a till use after midnight", async () => {
    const el = await mount(evening, "2026-11-27T00:10");
    const seen = watch(el);
    await choose(el, "Add a separate shift");
    await fill(el, "attendanceTime2", "00:05");
    await fill(el, "attendanceTime3", "00:20");
    await fill(el, "attendanceReason", "Cashed up after closing.");
    expect(helpTexts(el)).toEqual(["Fri 27 Nov", "Fri 27 Nov"]);
    send(el).click();
    await el.updateComplete;
    expect(seen).toEqual([]);
    const clockIn = field(el, "attendanceTime2") as HTMLElementTagNameMap["wt-input"];
    expect(clockIn.error).toBe("A new shift can’t start after midnight.");
  });
});

describe("Fix my hours from a till-use question: focus", () => {
  it("opens on the first choice", async () => {
    const el = await mount(twoShifts, "2026-11-26T17:45");
    await expect.poll(() => focused(el)).toBe("Change clock-out");
  });

  it("puts focus on the first choice after Back", async () => {
    const el = await mount(twoShifts, "2026-11-26T17:45");
    await choose(el, "Change clock-in");
    await expect.poll(() => root(el).activeElement?.getAttribute("name")).toBe("attendanceTime2");
    await userEvent.click(dialog(el).shadowRoot!.querySelector<HTMLElement>("wt-button.back")!);
    await el.updateComplete;
    await expect.poll(() => focused(el)).toBe("Change clock-out");
  });
});

describe("Fix my hours from a till-use question: leaving", () => {
  const leaveApp = async () => {
    const app = await mountElement("<till-use-leave-app></till-use-leave-app>");
    const form = app.shadowRoot!.querySelector<AttendanceCorrectionDialog>(
      "workforce-attendance-correction-dialog",
    )!;
    await form.updateComplete;
    await dialog(form).updateComplete;
    let closed = 0;
    form.addEventListener("correction-cancel", () => closed++);
    return {
      form,
      closed: () => closed,
      question: () => app.shadowRoot!.querySelector("wt-unsaved-changes")!,
    };
  };

  it("closes a separate shift with nothing typed without asking", async () => {
    const { form, closed, question } = await leaveApp();
    await choose(form, "Add a separate shift");
    await userEvent.keyboard("{Escape}");
    await expect.poll(closed).toBe(1);
    expect(question().open).toBe(false);
  });

  it("asks before closing a separate shift with a time typed", async () => {
    const { form, closed, question } = await leaveApp();
    await choose(form, "Add a separate shift");
    await fill(form, "attendanceTime2", "16:40");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => question().open).toBe(true);
    expect(closed()).toBe(0);
  });
});

describe("Fix my hours from a till-use question: the look", () => {
  const box = (node: Element) => node.getBoundingClientRect();
  const gap = (above: Element, below: Element) => Math.round(box(below).top - box(above).bottom);

  it("draws the till use with no fill and spaces the labels and choices as drawn", async () => {
    const el = await mount(twoShifts, "2026-11-26T17:45");
    host.setAttribute("data-theme", "dark");
    const tillRow = root(el).querySelector(".till-use > [data-till-use]")!;
    const [shift1, shift2] = root(el).querySelectorAll("[data-group-label]");
    const [out, clockIn, separate] = root(el).querySelectorAll("wt-choice-tile");
    const probe = document.createElement("div");
    probe.style.background = "var(--wt-color-surface)";
    host.append(probe);
    await out!.updateComplete;
    const button = out!.shadowRoot!.querySelector("button")!;
    const hint = out!.shadowRoot!.querySelector('[part="hint"]')!;
    const chevron = out!.shadowRoot!.querySelector('[part="chevron"]')!;
    const choice = getComputedStyle(button);
    expect({
      hostBorder: getComputedStyle(out!).borderTopWidth,
      hintOnLabelLine: !button.hasAttribute("data-hint-under"),
      hintBeforeChevron: Math.round(box(chevron).left - box(hint).right),
      chevronFromEnd: Math.round(box(button).right - box(chevron).right),
      tillRowLabelColumn: getComputedStyle(tillRow).gridTemplateColumns.split(" ")[0],
      tillRowFill: getComputedStyle(tillRow).backgroundColor,
      choiceFill: choice.backgroundColor,
      corner: choice.borderTopLeftRadius,
      spacing: [
        gap(tillRow, shift1!),
        gap(shift1!, out!),
        gap(out!, shift2!),
        gap(shift2!, clockIn!),
        gap(clockIn!, separate!),
      ],
    }).toEqual({
      tillRowLabelColumn: "110px",
      tillRowFill: "rgba(0, 0, 0, 0)",
      hostBorder: "0px",
      hintOnLabelLine: true,
      hintBeforeChevron: Math.round(parseFloat(choice.columnGap)),
      chevronFromEnd: Math.round(
        parseFloat(choice.paddingInlineEnd) + parseFloat(choice.borderRightWidth),
      ),
      choiceFill: getComputedStyle(probe).backgroundColor,
      corner: "8px",
      spacing: [16, 8, 16, 8, 16],
    });
    expect(getComputedStyle(probe).backgroundColor).toBe("rgb(25, 28, 34)");
  });

  /** Whether every box that clips `node`, the page included, shows all of it. */
  const shown = (node: Element) => {
    const { top, bottom } = box(node);
    let at: Node | null = node;
    while ((at = (at as Element).assignedSlot ?? at.parentNode ?? (at as ShadowRoot).host)) {
      if (!(at instanceof Element) || getComputedStyle(at).overflowY === "visible") continue;
      const clip = box(at);
      if (top < clip.top - 0.5 || bottom > clip.bottom + 0.5) return false;
    }
    return top >= 0 && bottom <= innerHeight;
  };

  /** The innermost element drawn on top at a point, looking inside shadow roots. */
  const topmost = (x: number, y: number) => {
    let at = document.elementFromPoint(x, y);
    while (at?.shadowRoot) {
      const inner = at.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === at) break;
      at = inner;
    }
    return at;
  };
  const inside = (node: Node | null, container: Element) => {
    for (let at = node; at; at = at.parentNode ?? (at as ShadowRoot).host ?? null)
      if (at === container) return true;
    return false;
  };
  /** Whether a field of the window, other than the till use, lies under the point. */
  const underneath = (el: AttendanceCorrectionDialog, tillUse: Element, x: number, y: number) =>
    [
      ...root(el).querySelectorAll("wt-input, wt-textarea, wt-choice-tile, [data-group-label]"),
    ].some((field) => {
      if (inside(field, tillUse)) return false;
      const { left, right, top, bottom } = box(field);
      return x >= left && x <= right && y >= top && y <= bottom;
    });

  const frames = async (count: number) => {
    for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
  };
  async function shortSeparateShift(run: (el: AttendanceCorrectionDialog) => Promise<void>) {
    const size = [innerWidth, innerHeight] as const;
    await page.viewport(390, 345);
    try {
      const el = await mount(evening, "2026-11-26T16:52");
      await choose(el, "Add a separate shift");
      await frames(2);
      await run(el);
    } finally {
      await page.viewport(...size);
    }
  }

  it("keeps the till use in view above Why, and Why above the buttons, when a short window scrolls to Why", async () => {
    await shortSeparateShift(async (el) => {
      const why = field(el, "attendanceReason");
      why.shadowRoot!.querySelector("textarea")!.focus();
      await frames(2);
      const body = dialog(el).shadowRoot!.querySelector(".body")!;
      const tillUse = root(el).querySelector("[data-till-use]")!;
      const [row, reason, buttons] = [tillUse, why, root(el).querySelector("wt-form-actions")!].map(
        box,
      );
      expect({
        scrolled: body.scrollTop > 0,
        tillUse: shown(tillUse),
        why: shown(why),
        inOrder: row!.bottom <= reason!.top + 0.5 && reason!.bottom <= buttons!.top + 0.5,
      }).toEqual({ scrolled: true, tillUse: true, why: true, inOrder: true });
      const x = row!.left + row!.width / 2;
      const y = row!.top + row!.height / 2;
      expect(underneath(el, tillUse, x, y), "a field lies under the stuck till use").toBe(true);
      expect(inside(topmost(x, y), tillUse), "the till use is drawn over that field").toBe(true);
      const sticky = root(el).querySelector(".till-use")!;
      const probe = document.createElement("div");
      probe.style.background = "var(--wt-dialog-surface)";
      dialog(el).append(probe);
      const surface = getComputedStyle(probe).backgroundColor;
      probe.remove();
      expect(surface).not.toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(sticky).backgroundColor).toBe(surface);
    });
  });

  it("brings a time that focus reaches under the till use out below it", async () => {
    await shortSeparateShift(async (el) => {
      const body = dialog(el).shadowRoot!.querySelector(".body")!;
      const clockIn = field(el, "attendanceTime2");
      body.scrollTop += box(clockIn).top - box(body).top + 8;
      clockIn.shadowRoot!.querySelector("input")!.focus();
      await frames(2);
      const row = box(root(el).querySelector("[data-till-use]")!);
      expect(box(clockIn).top).toBeGreaterThanOrEqual(row.bottom - 0.5);
    });
  });

  it("draws the till use flush, with no fill and a hairline above and below, on the dashboard too", async () => {
    const el = await mountDialog({
      initialChanges: [],
      workerDay: fixDay(evening),
      tillUse: used("2026-11-26T16:52"),
      dashboard: true,
    });
    const row = getComputedStyle(root(el).querySelector(".till-use > [data-till-use]")!);
    expect([
      row.paddingInlineStart,
      row.paddingInlineEnd,
      row.backgroundColor,
      row.borderTopWidth,
      row.borderBottomWidth,
    ]).toEqual(["0px", "0px", "rgba(0, 0, 0, 0)", "1px", "1px"]);
  });

  it("puts the first choice 16 under the till use where there is no label, and a time 8 under its label", async () => {
    const blank = await mount([], "2026-11-26T16:52");
    const tillRow = root(blank).querySelector(".till-use > [data-till-use]")!;
    expect(gap(tillRow, root(blank).querySelector("wt-choice-tile")!)).toBe(16);
    cleanup();
    const el = await mount(evening, "2026-11-26T16:52");
    await choose(el, "Change clock-in");
    const label = root(el).querySelector("[data-group-label]")!;
    expect([
      gap(root(el).querySelector(".till-use > [data-till-use]")!, label),
      gap(label, root(el).querySelector(".fix-time")!),
    ]).toEqual([16, 8]);
  });
});

class TillUseLeaveApp extends LitElement {
  readonly leave = new LeaveController(this);
  readonly #day = fixDay(evening);
  readonly #tillUse = used("2026-11-26T16:52");
  override render() {
    return html`<workforce-attendance-correction-dialog
        .open=${true}
        .workerDay=${this.#day}
        .tillUse=${this.#tillUse}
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
customElements.define("till-use-leave-app", TillUseLeaveApp);
