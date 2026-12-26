import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens } from "@waitron/ui";
import type { LitElement } from "lit";
import type { Mock } from "vitest";
import type {
  ModuleRecoveryEntry,
  ModulePromotionEntry,
} from "@waitron/module/src/setup-contract.js";
import { FISCAL_SETUP } from "./first-fiscal-screen.js";
import { recoveryHourStrings, emergencyClockWords } from "./recovery-hour-words.js";
import {
  MASTER_KEY,
  binding,
  clock,
  fakeBox,
  instant,
  selected,
  selection,
} from "../testing/recovery-hour-fixtures.js";
type Entry = LitElement & ModuleRecoveryEntry;
const hosts: HTMLElement[] = [];
afterEach(() => {
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
});
async function mountRestore(
  prepare: Mock<(request: { proposal: unknown }) => Promise<unknown>> = fakeBox(),
  extra: { boxAddress?: string } = {},
) {
  const factory = FISCAL_SETUP.createRecovery;
  expect(factory, "the fiscal contribution offers an hour recovery form").toBeTypeOf("function");
  const host = document.createElement("main");
  applyTokens(host);
  document.body.append(host);
  hosts.push(host);
  const el = factory!({
    locale: "en",
    selection: { ...selection },
    binding: { ...binding },
    prepare,
    masterKey: MASTER_KEY,
    confirmed: { oldBoxGone: true, soleRecovery: true },
    ...extra,
  }) as Entry;
  host.append(el);
  await el.updateComplete;
  return { el, prepare, host };
}
function check(el: LitElement, name: string, value = true) {
  const input = el.shadowRoot!.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  expect(input, `visible ${name} declaration`).not.toBeNull();
  input!.checked = value;
  input!.dispatchEvent(new Event("change", { bubbles: true }));
}
/** The page's one button's words, or undefined when it draws none. */
const action = (el: LitElement) =>
  el.shadowRoot!.querySelector("[data-test=compare]")?.textContent?.trim();
async function proceed(el: LitElement) {
  await vi.waitFor(() => {
    const locale = (el as Entry).locale;
    const label =
      locale === "gl-ES"
        ? "Continúa"
        : locale?.startsWith("ca")
          ? "Continua"
          : locale?.startsWith("es")
            ? "Continuar"
            : "Proceed";
    expect(action(el)).toBe(label);
    expect(button(el, "compare").disabled).toBe(false);
  });
  await userEvent.click(button(el, "compare"));
  await el.updateComplete;
}
function button(el: LitElement, name: string) {
  const value = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(
    `[data-test="${name}"]`,
  );
  expect(value, `${name} action`).not.toBeNull();
  return value!;
}
const dialog = (el: LitElement) => el.shadowRoot!.querySelector("wt-box-time-dialog")?.shadowRoot;
const choiceOf = (el: LitElement, name: string) =>
  dialog(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-box-time=${name}]`);
const text = (el: LitElement) =>
  (el.shadowRoot!.textContent! + " " + (dialog(el)?.textContent ?? "")).replace(/\s+/g, " ");
const remaining = (el: LitElement) =>
  el.shadowRoot!.querySelector("[data-test=remaining]")?.textContent?.trim();
const actionsOf = (prepare: Mock<(request: { proposal: unknown }) => Promise<unknown>>) =>
  prepare.mock.calls.map(([r]) => (r.proposal as { action: string }).action);
const quiet = (el: Entry) => {
  const action = button(el, "compare") as HTMLElement & { disabled: boolean; variant: string };
  return { disabled: action.disabled, variant: action.variant };
};
const fakeClock = () =>
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
const WHY_WAIT = "The box needs a short wait to make new invoice numbers.";
const RESTORE_LEAD =
  "It is very important that the box's time is correct, and it can't check its time over the Internet right now. Either:";
const ON_BOX = "This screen is on the box itself, so it cannot confirm the time.";
const RESTORE_FIX = "fix the Internet connection, and this page carries on by itself, or";
const RESTORE_OPEN = "open this page on a phone or till on the venue's network, and carry on there";
const choicesOf = (el: Entry) =>
  [...el.shadowRoot!.querySelectorAll("[data-test=clock-wait] li")].map((li) =>
    li.textContent!.replace(/\s+/g, " ").trim(),
  );
const WHY_REFUSED = "No invoice series is created without a confirmed time";
const DIFFER = "Which is correct:";
const noSecondClock = {
  ...clock,
  usable: clock.usable.filter((r) => r.source === "box"),
  unavailable: [
    { source: "browser", result: "unavailable" as const, reason: "same_machine" },
    { source: "internet", result: "unavailable" as const, reason: "offline" },
  ],
  secondClock: false,
};
/** A prepare double whose clock decision, held comparison and refusals a case can change. */
function scripted(answers: unknown[] = [selected]) {
  const state = {
    decision: clock as typeof clock,
    hold: undefined as Promise<void> | undefined,
    fail: false,
    refusal: undefined as unknown,
  };
  let compared = 0;
  const prepare = vi.fn(async (request: { proposal: unknown }) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "select") {
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error || (answer as { code?: string })?.code) throw answer;
      return answer;
    }
    if (state.hold) await state.hold;
    if (state.refusal !== undefined) throw state.refusal;
    if (state.fail) {
      state.fail = false;
      throw new TypeError("Failed to fetch");
    }
    return { id: `comparison-${++compared}`, clock: state.decision };
  });
  return { state, prepare };
}
it("sends the reviewed key and both declarations before selecting automatically", async () => {
  const { el, prepare } = await mountRestore();
  expect(el.shadowRoot!.querySelector("wt-textarea")).toBeNull();
  expect(el.readCredentials()).toBeNull();
  await vi.waitFor(() => expect(prepare).toHaveBeenCalledTimes(3));
  const requests = prepare.mock.calls.map(([r]) => r as unknown as Record<string, unknown>);
  expect(requests[0]).toEqual({
    binding,
    context: { selectedSourceId: selection.sourceId, oldBoxGone: true, soleRecovery: true },
    nodeRecoverySecret: MASTER_KEY,
    proposal: { action: "clock-challenge" },
  });
  expect(requests[1]).toMatchObject({
    proposal: {
      action: "compare-clocks",
      browser: { challengeId: "challenge", instantMs: expect.any(Number) },
    },
  });
  await vi.waitFor(() =>
    expect(el.readCredentials()).toEqual({
      recoveryOperation: { binding, input: selected.input },
      nodeRecoverySecret: MASTER_KEY,
      recoveryContext: {
        selectedSourceId: selection.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      },
    }),
  );
  expect(prepare.mock.calls.at(-1)?.[0].proposal).toEqual({
    action: "select",
    comparisonId: "comparison",
  });
  expect(el.shadowRoot!.textContent).not.toContain("0CSQW");
  expect(el.shadowRoot!.textContent).not.toContain(MASTER_KEY);
});
it.each([
  ["en", "These details are correct."],
  ["es", "Estos datos son correctos."],
] as const)(
  "%s: handover Proceed needs the details tick, and ticking it sends nothing",
  async (locale, words) => {
    const prepare = answering(clock);
    const el = await mountPromotion(prepare, "controlled", { locale });
    const tick = el.shadowRoot!.querySelector<HTMLInputElement>(
      'input[name="recovery-details-confirmed"]',
    )!;
    expect(tick.closest("label")!.textContent!.replace(/\s+/g, " ").trim()).toBe(`${words} *`);
    expect(button(el, "compare").disabled).toBe(true);
    expect(el.readOperation()).toBeNull();
    check(el, "recovery-details-confirmed");
    await el.updateComplete;
    expect(button(el, "compare").disabled).toBe(false);
    check(el, "recovery-details-confirmed", false);
    await el.updateComplete;
    expect(button(el, "compare").disabled).toBe(true);
    expect(prepare).not.toHaveBeenCalled();
  },
);
it("during handover, while Proceed's request is sent, Proceed stays on screen in its own colour, busy, and a second press sends nothing", async () => {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const prepare = answering(clock, async () => {
    await held;
    return promotionSelected;
  });
  const el = await mountPromotion(prepare);
  check(el, "recovery-details-confirmed");
  await proceed(el);
  const compare = button(el, "compare") as HTMLElement & {
    disabled: boolean;
    loading: boolean;
    variant: string;
  };
  await vi.waitFor(() => expect(compare.loading).toBe(true));
  expect(action(el)).toBe("Proceed");
  expect(compare.variant).toBe("primary");
  await (compare as unknown as LitElement).updateComplete;
  expect(compare.shadowRoot!.querySelector("button")!.disabled).toBe(true);
  expect(compare.shadowRoot!.querySelector("button")!.getAttribute("aria-busy")).toBe("true");
  compare.click();
  await el.updateComplete;
  expect(promotionActions(prepare)).toEqual(["clock-challenge", "compare-clocks", "select"]);
  release();
  await vi.waitFor(() => expect(button(el, "continue")).toBeTruthy());
  noSeries(el);
  expect(promotionActions(prepare)).toEqual(["clock-challenge", "compare-clocks", "select"]);
  expect(el.shadowRoot!.querySelector("[data-test=compare]")).toBeNull();
});
it("asks no last-hour question and offers no clock confirmation while the internet time service vouches for the clock", async () => {
  const { el } = await mountRestore();
  await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=compare]")).toBeNull();
  expect(el.shadowRoot!.querySelectorAll('input[type="radio"]')).toHaveLength(0);
  expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
  expect(el.shadowRoot!.querySelector('[name="recovery-clock-confirmed"]')).toBeNull();
  expect(text(el)).not.toContain("UTC hour");
  expect(el.shadowRoot!.querySelector("[data-test=confirm-time]")).toBeNull();
});
it("keeps the server's wait", async () => {
  const prepare = vi.fn(async (request: { proposal: unknown }) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock };
    return {
      status: "waiting",
      targetMs: Date.parse("2026-10-18T13:00:00Z"),
      remainingMs: 1_800_000,
    };
  });
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(remaining(el)).toBe("30:00"));
  expect(prepare.mock.calls.at(-1)?.[0].proposal).toEqual({
    action: "select",
    comparisonId: "comparison",
  });
  expect(el.readCredentials()).toBeNull();
  expect(action(el)).toBeUndefined();
});
it.each(["clear", "disconnect"])(
  "invalidates the selected input after %s changes",
  async (fault) => {
    const { el } = await mountRestore();
    await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
    if (fault === "clear") el.clear();
    if (fault === "disconnect") el.remove();
    expect(el.readCredentials()).toBeNull();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=clock-times]")).toBeNull();
  },
);
it("does not accept selected material for a different operation", async () => {
  const prepare = vi.fn(async (request: { proposal: unknown }) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock };
    return { ...selected, binding: { ...binding, sourceId: "another-copy" } };
  });
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() =>
    expect(
      (el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
    ).toBe("Request unsuccessful, please try again."),
  );
  expect(el.readCredentials()).toBeNull();
});
it.each([
  [null],
  [{ code: "", purpose: "full" }],
  [{ purpose: "full" }],
  [{ code: "A-0CSQW" }],
  [{ code: "A-0CSQW", purpose: "" }],
  [{ code: "A-0CSQW", purpose: "simplified" }],
])("does not accept selected material whose series entries are not usable: %j", async (entry) => {
  const { prepare } = scripted([
    { ...selected, input: { allocation: { ...selected.input.allocation, series: [entry] } } },
  ]);
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() =>
    expect(
      (el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
    ).toBe("Request unsuccessful, please try again."),
  );
  expect(action(el)).toBe("Try again");
  expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
  expect(el.readCredentials()).toBeNull();
});
it("ignores a late selection after the review discards the restore step", async () => {
  let release!: (value: unknown) => void;
  const held = new Promise<unknown>((resolve) => {
    release = resolve;
  });
  const prepare = fakeBox([held]);
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() =>
    expect(prepare.mock.calls.at(-1)?.[0].proposal).toEqual({
      action: "select",
      comparisonId: "comparison",
    }),
  );
  el.remove();
  release(selected);
  await held;
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  await el.updateComplete;
  expect(el.readCredentials()).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
});
it.each([
  { releaseBlocked: true, rangeBlocked: false },
  { releaseBlocked: false, rangeBlocked: true },
])("sends no select while the clock has a blocking condition %j", async (blocking) => {
  const prepare = vi.fn(async (request: { proposal: unknown }) =>
    (request.proposal as { action: string }).action === "clock-challenge"
      ? { id: "challenge" }
      : { id: "comparison", clock: { ...clock, ...blocking } },
  );
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(action(el)).toBe("Compare the clocks again"));
  expect(actionsOf(prepare)).toEqual(["clock-challenge", "compare-clocks"]);
  expect(selects(prepare)).toEqual([]);
});
it("a box clock before this release shows only the release line", async () => {
  const prepare = vi.fn(async (request: { proposal: unknown }) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks")
      return { id: "comparison", clock: { ...clock, releaseBlocked: true } };
    throw { code: "sif.allocation_invalid", params: { reason: "clock_unconfirmed" } };
  });
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(button(el, "compare").disabled).toBe(false));
  expect(text(el)).toContain("The box's time is earlier than this Waitron release.");
  expect(formError(el)).toBe("");
});
it("sends no installation code", async () => {
  const { el, prepare } = await mountRestore();
  await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
  expect(prepare.mock.calls.at(-1)?.[0].proposal).toEqual({
    action: "select",
    comparisonId: "comparison",
  });
});

it("has no installation-code field", async () => {
  const { el } = await mountRestore();
  expect(el.shadowRoot!.querySelector('[name="recovery-installation-codes"]')).toBeNull();
});

const selects = (prepare: Mock<(request: { proposal: unknown }) => Promise<unknown>>) =>
  prepare.mock.calls
    .map(([r]) => r.proposal as { action: string })
    .filter((p) => p.action === "select");
it("explains a waiting restore with a countdown that goes back to the server at zero", async () => {
  const { prepare } = scripted([
    { status: "waiting", targetMs: instant + 84_000, remainingMs: 84_000 },
    selected,
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(remaining(el)).toBeDefined());
    vi.advanceTimersByTime(0);
    await el.updateComplete;
    expect(text(el)).toContain(WHY_WAIT);
    expect(text(el)).not.toContain("Nothing to do");
    expect(text(el)).toContain("The restore starts by itself in 1:24");
    expect(
      el.shadowRoot!.querySelector("[data-test=remaining]")!.closest("[role=timer]"),
    ).not.toBeNull();
    vi.advanceTimersByTime(1_000);
    await el.updateComplete;
    expect(remaining(el)).toBe("1:23");
    expect(el.readCredentials()).toBeNull();
    vi.advanceTimersByTime(83_000);
    await vi.waitFor(() => expect(selects(prepare)).toHaveLength(2));
    const sequence = actionsOf(prepare);
    const first = sequence.indexOf("select"),
      second = sequence.lastIndexOf("select");
    expect(sequence.slice(first + 1, second)).toEqual(["clock-challenge", "compare-clocks"]);
    expect(selects(prepare)).toEqual([
      { action: "select", comparisonId: "comparison-1" },
      { action: "select", comparisonId: "comparison-2" },
    ]);
    await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
    expect(el.readCredentials()!.recoveryOperation.input).toEqual(selected.input);
  } finally {
    vi.useRealTimers();
  }
});
it("a countdown reaching zero accepts nothing the server did not select", async () => {
  const { prepare } = scripted([
    { status: "waiting", targetMs: instant + 1_000, remainingMs: 1_000 },
    { status: "waiting", targetMs: instant + 31_000, remainingMs: 30_000 },
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(remaining(el)).toBe("0:01"));
    vi.advanceTimersByTime(1_000);
    await vi.waitFor(() => expect(selects(prepare)).toHaveLength(2));
    await vi.waitFor(() => expect(remaining(el)).toBeDefined());
    vi.advanceTimersByTime(0);
    await el.updateComplete;
    expect(remaining(el)).toBe("0:30");
    expect(el.readCredentials()).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
it("clocks that differ explain the refusal, not a failure", async () => {
  const { state, prepare } = scripted();
  state.decision = {
    ...clock,
    usable: [
      { source: "box", lowerMs: instant, upperMs: instant },
      { source: "browser", lowerMs: instant + 45_000, upperMs: instant + 45_000 },
    ],
    disagreement: true,
  };
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
    expect(text(el)).not.toContain(WHY_REFUSED);
    expect(text(el)).not.toMatch(/ask for help/);
    expect(
      (dialog(el)!.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
    ).toBe("");
    const before = prepare.mock.calls.length;
    vi.advanceTimersByTime(60_000);
    await el.updateComplete;
    expect(prepare.mock.calls).toHaveLength(before);
    expect(choiceOf(el, "server")).toMatchObject({ disabled: false, variant: "primary" });
  } finally {
    vi.useRealTimers();
  }
});
it("with no second clock it explains itself and carries on when the internet arrives", async () => {
  const { state, prepare } = scripted();
  state.decision = noSecondClock;
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(text(el)).toContain(RESTORE_FIX));
    expect(text(el)).toContain(RESTORE_LEAD);
    expect(text(el)).toContain(ON_BOX);
    expect(choicesOf(el)).toEqual([RESTORE_FIX, RESTORE_OPEN]);
    const dialog = el.shadowRoot!.querySelector("wt-box-time-dialog")!;
    expect(dialog.open).toBe(true);
    expect(dialog.querySelector("[data-test=clock-wait]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("wt-form-actions")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    expect(selects(prepare)).toHaveLength(0);
    state.decision = clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(selects(prepare)).toHaveLength(1));
    await vi.waitFor(() => expect(dialog.isConnected).toBe(false));
    await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
  } finally {
    vi.useRealTimers();
  }
});
it("a phone with no second clock does not say it is the box", async () => {
  const { state, prepare } = scripted();
  state.decision = {
    ...noSecondClock,
    unavailable: [
      { source: "browser", result: "unavailable" as const, reason: "challenge" },
      { source: "internet", result: "unavailable" as const, reason: "offline" },
    ],
  };
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(text(el)).toContain(RESTORE_FIX));
  expect(text(el)).toContain(RESTORE_LEAD);
  expect(text(el)).not.toContain(ON_BOX);
});
it.each([
  [
    "en",
    RESTORE_LEAD,
    [
      RESTORE_FIX,
      "open this page on https://192.168.10.10 on a phone or till on the venue's network, and carry on there",
    ],
    ON_BOX,
  ],
  [
    "es",
    "Es muy importante que la hora del servidor sea correcta, y ahora mismo no puede comprobar su hora por internet. Puedes:",
    [
      "arreglar la conexión a internet, y esta página seguirá sola, o",
      "abrir esta página en https://192.168.10.10 desde un móvil o una caja de la red del local, y seguir allí",
    ],
    "Esta pantalla está en el propio servidor y no sirve para confirmar la hora.",
  ],
] as const)(
  "with no second clock it lists the two ways on, naming the box's address, then says the box's screen cannot confirm the time (%s)",
  async (locale, lead, choices, onBox) => {
    const { state, prepare } = scripted();
    state.decision = noSecondClock;
    const { el } = await mountRestore(prepare, { boxAddress: "https://192.168.10.10" });
    el.locale = locale;
    await el.updateComplete;
    await vi.waitFor(() => expect(choicesOf(el)).toEqual(choices));
    const section = el.shadowRoot!.querySelector("[data-test=clock-wait]")!;
    expect(
      [...section.children].map((child) => [
        child.tagName,
        child.textContent!.replace(/\s+/g, " ").trim(),
      ]),
    ).toEqual([
      ["P", lead],
      ["UL", expect.stringContaining(choices[0])],
      ["P", onBox],
    ]);
    expect(section.querySelector("p")!.getAttribute("role")).toBe("status");
  },
);
it("a clock refusal shows each clock's reading and no countdown, and waits for Compare the clocks again", async () => {
  const { state, prepare } = scripted();
  state.decision = {
    ...clock,
    usable: [
      { source: "box", lowerMs: instant, upperMs: instant },
      { source: "browser", lowerMs: instant + 45_000, upperMs: instant + 45_000 },
    ],
    unavailable: [{ source: "internet", result: "unavailable" as const, reason: "offline" }],
    disagreement: true,
  };
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
    expect(text(el)).not.toContain(WHY_REFUSED);
    expect(text(el)).not.toMatch(/ask for help/);
    expect(detailRows(el, "clock-times")).toEqual([
      ["The box's clock says the current date and time is:", "18 Oct 2026 14:30:00"],
      ["This device's clock says the current date and time is:", "18 Oct 2026 14:30:45"],
    ]);
    expect(text(el)).not.toContain(new Date(instant).toISOString());
    expect(text(el)).not.toContain(new Date(instant + 45_000).toISOString());
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    expect(selects(prepare)).toHaveLength(0);
    const before = prepare.mock.calls.length;
    vi.advanceTimersByTime(60_000);
    await el.updateComplete;
    expect(prepare.mock.calls).toHaveLength(before);
    await userEvent.click(choiceOf(el, "both-wrong")!);
    expect(choiceOf(el, "check-again")?.textContent?.trim()).toBe("Check again");
    await userEvent.click(choiceOf(el, "check-again")!);
    await vi.waitFor(() => expect(prepare.mock.calls.length).toBeGreaterThan(before));
    expect(actionsOf(prepare).slice(before)).toEqual(
      expect.arrayContaining(["clock-challenge", "compare-clocks"]),
    );
  } finally {
    vi.useRealTimers();
  }
});
it("a clock refusal from the server explains itself the same way", async () => {
  const { prepare } = scripted([
    { code: "sif.allocation_invalid", params: { reason: "clock_disagreement" } },
  ]);
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
  expect(text(el)).not.toMatch(/ask for help/);
});
it("a missing second clock reported by the server starts the 15-second check", async () => {
  const { prepare } = scripted([
    { code: "sif.allocation_invalid", params: { reason: "second_clock_missing" } },
    selected,
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(text(el)).toContain(RESTORE_FIX));
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(selects(prepare)).toHaveLength(2));
    await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
  } finally {
    vi.useRealTimers();
  }
});
it("a later minute in use is explained and does not count down", async () => {
  const { prepare } = scripted([
    {
      code: "sif.allocation_invalid",
      params: { reason: "minute_not_later", allowedFromMs: Date.parse("2026-10-18T20:04:00Z") },
    },
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() =>
      expect(text(el)).toContain(
        "The venue cannot start yet: this box's time is earlier than a time this venue has already used.",
      ),
    );
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    vi.advanceTimersByTime(60_000);
    await el.updateComplete;
    expect(selects(prepare)).toHaveLength(1);
    expect(el.readCredentials()).toBeNull();
    expect(button(el, "compare").disabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
it("a minute in use shows one countdown, checks again quietly and keeps saying why", async () => {
  const { prepare } = scripted([
    {
      code: "sif.allocation_invalid",
      params: {
        reason: "minute_in_use",
        allowedFromMs: instant + 180_000,
        remainingMs: 180_000,
        recheckInMs: 30_000,
      },
    },
    { status: "waiting", targetMs: instant + 180_000, remainingMs: 150_000 },
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    const taken = () =>
      el
        .shadowRoot!.querySelector("[data-test=minute-taken]")
        ?.textContent?.replace(/\s+/g, " ")
        .trim();
    await vi.waitFor(() => expect(taken()).toBe(WHY_WAIT));
    expect(remaining(el)).toBe("03:00");
    expect(text(el)).toContain("The restore starts by itself in 03:00");
    vi.advanceTimersByTime(30_000);
    await vi.waitFor(() => expect(selects(prepare)).toHaveLength(2));
    await el.updateComplete;
    expect(taken()).toBe(WHY_WAIT);
    expect(remaining(el)).toBe("02:30");
    expect(el.shadowRoot!.querySelector("[data-test=minute-in-use]")).toBeNull();
    expect(el.readCredentials()).toBeNull();
    expect(action(el)).toBeUndefined();
  } finally {
    vi.useRealTimers();
  }
});
it("a lost re-check during a taken minute keeps counting and checks again", async () => {
  const { prepare } = scripted([
    {
      code: "sif.allocation_invalid",
      params: {
        reason: "minute_in_use",
        allowedFromMs: instant + 180_000,
        remainingMs: 180_000,
        recheckInMs: 30_000,
      },
    },
    new TypeError("Failed to fetch"),
    { status: "waiting", targetMs: instant + 180_000, remainingMs: 135_000 },
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(remaining(el)).toBe("03:00"));
    vi.advanceTimersByTime(30_000);
    await vi.waitFor(() => expect(selects(prepare)).toHaveLength(2));
    vi.advanceTimersByTime(1_000);
    await el.updateComplete;
    expect(remaining(el)).toBe("02:29");
    expect(text(el)).toContain(WHY_WAIT);
    expect(
      (el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
    ).toBe("");
    vi.advanceTimersByTime(14_000);
    await vi.waitFor(() => expect(selects(prepare)).toHaveLength(3));
    await el.updateComplete;
    expect(remaining(el)).toBe("02:15");
    expect(text(el)).toContain(WHY_WAIT);
  } finally {
    vi.useRealTimers();
  }
});
it("an answer it cannot read during a taken minute shows the failure", async () => {
  const { prepare } = scripted([
    {
      code: "sif.allocation_invalid",
      params: {
        reason: "minute_in_use",
        allowedFromMs: instant + 180_000,
        remainingMs: 180_000,
        recheckInMs: 30_000,
      },
    },
    { status: "waiting", targetMs: "soon", remainingMs: 150_000 },
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(remaining(el)).toBe("03:00"));
    vi.advanceTimersByTime(30_000);
    await vi.waitFor(() =>
      expect(
        (el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
      ).not.toBe(""),
    );
    expect(remaining(el)).toBeUndefined();
    vi.advanceTimersByTime(60_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(selects(prepare)).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});
it("keeps the countdown's explanation on screen while its re-check is in flight", async () => {
  const { state, prepare } = scripted([
    { status: "waiting", targetMs: instant + 1_000, remainingMs: 1_000 },
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(remaining(el)).toBe("0:01"));
    let release!: () => void;
    state.hold = new Promise((resolve) => {
      release = resolve;
    });
    vi.advanceTimersByTime(1_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(text(el)).toContain(WHY_WAIT);
    release();
  } finally {
    vi.useRealTimers();
  }
});
it("keeps checking for a second clock after one automatic re-check is lost", async () => {
  const { state, prepare } = scripted();
  state.decision = noSecondClock;
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(text(el)).toContain(RESTORE_FIX));
    let release!: () => void;
    state.hold = new Promise((resolve) => {
      release = resolve;
    });
    const before = prepare.mock.calls.length;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(prepare.mock.calls.length).toBeGreaterThan(before));
    await el.updateComplete;
    expect(text(el)).toContain(RESTORE_FIX);
    state.fail = true;
    release();
    await vi.waitFor(() => expect(state.fail).toBe(false));
    state.hold = undefined;
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(text(el)).toContain(RESTORE_FIX);
    state.decision = clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(selects(prepare)).toHaveLength(1));
  } finally {
    vi.useRealTimers();
  }
});
it("stops checking for a second clock when a re-check is refused, and shows the failure", async () => {
  const { state, prepare } = scripted();
  state.decision = noSecondClock;
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(text(el)).toContain(RESTORE_FIX));
    state.refusal = { code: "setup.attempt_conflict" };
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() =>
      expect(
        (el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
      ).not.toBe(""),
    );
    await el.updateComplete;
    expect(text(el)).not.toContain(RESTORE_OPEN);
    expect(quiet(el)).toEqual({ disabled: false, variant: "primary" });
    const after = prepare.mock.calls.length;
    vi.advanceTimersByTime(45_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(prepare.mock.calls).toHaveLength(after);
  } finally {
    vi.useRealTimers();
  }
});
it("an answer it cannot read while waiting for a second clock shows the failure", async () => {
  const { state, prepare } = scripted();
  state.decision = noSecondClock;
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(text(el)).toContain(RESTORE_FIX));
    // A comparison with no readings lists, which `readClocks` refuses as "invalid comparison".
    state.decision = {} as typeof clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() =>
      expect(
        (el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & { error: string }).error,
      ).not.toBe(""),
    );
    await el.updateComplete;
    expect(text(el)).not.toContain(RESTORE_OPEN);
    expect(quiet(el)).toEqual({ disabled: false, variant: "primary" });
    const after = prepare.mock.calls.length;
    vi.advanceTimersByTime(45_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(prepare.mock.calls).toHaveLength(after);
  } finally {
    vi.useRealTimers();
  }
});
it("unticking the handover details stops the wait until Proceed is pressed again", async () => {
  const selections = vi
    .fn()
    .mockReturnValueOnce({ status: "waiting", targetMs: instant + 1_000, remainingMs: 1_000 })
    .mockReturnValue(promotionSelected);
  const el = await mountPromotion(answering(clock, selections));
  fakeClock();
  try {
    check(el, "recovery-details-confirmed");
    await proceed(el);
    await vi.waitFor(() => expect(remaining(el)).toBe("0:01"));
    check(el, "recovery-details-confirmed", false);
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    expect(el.readOperation()).toBeNull();
    check(el, "recovery-details-confirmed");
    await el.updateComplete;
    vi.advanceTimersByTime(200_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(selections).toHaveBeenCalledTimes(1);
    await proceed(el);
    await vi.waitFor(() => expect(selections).toHaveBeenCalledTimes(2));
  } finally {
    vi.useRealTimers();
  }
});
it("explains each wait in Spanish with the restore page's words", async () => {
  const { state, prepare } = scripted([
    { status: "waiting", targetMs: instant + 84_000, remainingMs: 84_000 },
  ]);
  state.decision = noSecondClock;
  const { el } = await mountRestore(prepare);
  el.locale = "es";
  await el.updateComplete;
  fakeClock();
  try {
    await vi.waitFor(() =>
      expect(text(el)).toContain("arreglar la conexión a internet, y esta página seguirá sola, o"),
    );
    expect(text(el)).toContain(
      "Es muy importante que la hora del servidor sea correcta, y ahora mismo no puede comprobar su hora por internet. Puedes:",
    );
    expect(text(el)).toContain(
      "Esta pantalla está en el propio servidor y no sirve para confirmar la hora.",
    );
    expect(choicesOf(el)).toEqual([
      "arreglar la conexión a internet, y esta página seguirá sola, o",
      "abrir esta página desde un móvil o una caja de la red del local, y seguir allí",
    ]);
    state.decision = {
      ...clock,
      usable: [
        { source: "box", lowerMs: instant, upperMs: instant },
        { source: "browser", lowerMs: instant + 45_000, upperMs: instant + 45_000 },
      ],
      disagreement: true,
    };
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(text(el)).toContain("¿Cuál es la correcta?"));
    expect(text(el)).not.toMatch(/pide ayuda/);
    expect(text(el)).not.toContain("Sin una hora confirmada");
    await userEvent.click(choiceOf(el, "server")!);
    expect(choiceOf(el, "check-again")?.textContent?.trim()).toBe("Comprobar otra vez");
    state.decision = clock;
    await userEvent.click(choiceOf(el, "check-again")!);
    await vi.waitFor(() => expect(remaining(el)).toBeDefined());
    expect(text(el)).toContain(
      "El servidor necesita una breve espera para crear los números de factura nuevos.",
    );
    expect(text(el)).not.toContain("No hace falta hacer nada");
    expect(text(el)).toContain("La restauración empieza sola en");
  } finally {
    vi.useRealTimers();
  }
});
it("counts down in Spanish when the series code already exists", async () => {
  const { prepare } = scripted([
    {
      code: "sif.allocation_invalid",
      params: {
        reason: "minute_in_use",
        allowedFromMs: instant + 180_000,
        remainingMs: 180_000,
        recheckInMs: 30_000,
      },
    },
  ]);
  const { el } = await mountRestore(prepare);
  el.locale = "es";
  await el.updateComplete;
  fakeClock();
  try {
    await vi.waitFor(() =>
      expect(text(el)).toContain(
        "El servidor necesita una breve espera para crear los números de factura nuevos.",
      ),
    );
    expect(text(el)).toContain("La restauración empieza sola en 03:00");
  } finally {
    vi.useRealTimers();
  }
});
it.each([
  ["ca-ES", "Waitron no ha pogut restaurar aquest servidor. És un error de Waitron."],
  ["ca-ES-valencia", "Waitron no ha pogut restaurar este servidor. És un error de Waitron."],
  ["gl-ES", "Waitron non puido restaurar este servidor. É un erro de Waitron."],
  ["en", "Waitron could not restore this box. This is a fault in Waitron."],
  ["es", "Waitron no ha podido restaurar este servidor. Es un fallo de Waitron."],
] as const)("a stored pick found taken reports the failed restore (%s)", async (locale, words) => {
  const { prepare } = scripted([
    { code: "sif.allocation_invalid", params: { reason: "minute_in_use" } },
  ]);
  const { el } = await mountRestore(prepare);
  el.locale = locale;
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(
      el
        .shadowRoot!.querySelector("[data-test=minute-in-use]")
        ?.textContent?.replace(/\s+/g, " ")
        .trim(),
    ).toBe(words),
  );
});
it.each([
  ["en", "The venue cannot be started. This is a fault in Waitron."],
  ["es", "No se puede iniciar el local. Es un fallo de Waitron."],
] as const)(
  "a handover start found taken names the fault and never sends the person to a restore (%s)",
  async (locale, words) => {
    const host = document.createElement("main");
    applyTokens(host);
    document.body.append(host);
    hosts.push(host);
    const el = FISCAL_SETUP.createPromotion!({
      locale,
      scenario: "emergency",
      timeZone: "UTC",
      binding: promotionBinding,
      prepare: async (proposal) => {
        const action = (proposal as { action: string }).action;
        if (action === "clock-challenge") return { id: "challenge" };
        if (action === "compare-clocks") return { id: "comparison", clock };
        throw { code: "sif.allocation_invalid", params: { reason: "minute_in_use" } };
      },
    }) as LitElement & ModulePromotionEntry;
    host.append(el);
    await el.updateComplete;
    await vi.waitFor(() =>
      expect(
        el
          .shadowRoot!.querySelector("[data-test=minute-in-use]")
          ?.textContent?.replace(/\s+/g, " ")
          .trim(),
      ).toBe(words),
    );
  },
);
it("says in Spanish that the venue cannot start yet", async () => {
  const { prepare } = scripted([
    {
      code: "sif.allocation_invalid",
      params: { reason: "minute_not_later", allowedFromMs: Date.parse("2026-10-18T20:04:00Z") },
    },
  ]);
  const { el } = await mountRestore(prepare);
  el.locale = "es";
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(text(el)).toContain(
      "El local todavía no puede iniciarse: la hora de este servidor es anterior a una hora que este local ya ha usado.",
    ),
  );
});
it("keeps the 15-second rhythm when a re-check again finds no second clock", async () => {
  const { state, prepare } = scripted();
  state.decision = noSecondClock;
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(text(el)).toContain(RESTORE_FIX));
    let release!: () => void;
    state.hold = new Promise((resolve) => {
      release = resolve;
    });
    const compares = () => actionsOf(prepare).filter((a) => a === "compare-clocks").length;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(compares()).toBe(2));
    vi.advanceTimersByTime(10_000);
    state.hold = undefined;
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(text(el)).toContain(RESTORE_FIX);
    vi.advanceTimersByTime(5_000);
    await vi.waitFor(() => expect(compares()).toBe(3));
  } finally {
    vi.useRealTimers();
  }
});

const formError = (el: Entry) =>
  (el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & { error: string }).error;

it.each([
  ["challenge", { challenge: { id: 7 } }, ["clock-challenge"]],
  [
    "comparison",
    { comparison: { id: "comparison", clock: {} } },
    ["clock-challenge", "compare-clocks"],
  ],
])(
  "a malformed %s from the box fails the comparison and shows no readings",
  async (_name, answers, sent) => {
    const prepare = vi.fn(async (request: { proposal: unknown }) => {
      const action = (request.proposal as { action: string }).action;
      if (action === "clock-challenge")
        return (answers as { challenge?: unknown }).challenge ?? { id: "challenge" };
      if (action === "compare-clocks")
        return (answers as { comparison?: unknown }).comparison ?? { id: "comparison", clock };
      throw new Error("unexpected proposal");
    });
    const { el } = await mountRestore(prepare);
    await vi.waitFor(() => expect(formError(el)).not.toBe(""));
    expect(el.shadowRoot!.querySelector("[data-test=clock-times]")).toBeNull();
    expect(actionsOf(prepare)).toEqual(sent);
    expect(el.readCredentials()).toBeNull();
  },
);

it("a wait from the box with no target fails instead of counting down", async () => {
  const { prepare } = scripted([{ status: "waiting", remainingMs: 90_000 }]);
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(formError(el)).not.toBe(""));
  expect(remaining(el)).toBeUndefined();
  expect(text(el)).not.toContain(WHY_WAIT);
  expect(el.readCredentials()).toBeNull();
});

it("a fiscal refusal that is not about the clock fails without explaining a wait", async () => {
  const { prepare } = scripted([
    { code: "sif.allocation_invalid", params: { reason: "event_mismatch" } },
  ]);
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(formError(el)).not.toBe(""));
  expect(text(el)).not.toContain(WHY_WAIT);
  expect(text(el)).not.toContain(WHY_REFUSED);
  expect(text(el)).not.toContain(RESTORE_FIX);
  expect(el.readCredentials()).toBeNull();
});
it("names the box's own clock reading «Servidor» in Spanish, apart from a till", async () => {
  const { el } = await mountRestore(fakeBox([selected], { ...clock, disagreement: true }));
  el.locale = "es";
  await el.updateComplete;
  await vi.waitFor(() => expect(dialog(el)?.querySelector("dl")).toBeTruthy());
  const labels = [...dialog(el)!.querySelectorAll("dl dt")].map((dt) => dt.textContent!.trim());
  expect(labels).toEqual([
    "El reloj del servidor dice que la fecha y la hora actuales son:",
    "El reloj de este dispositivo dice que la fecha y la hora actuales son:",
  ]);
});

type Promotion = LitElement & ModulePromotionEntry;
const promotionBinding = { ...binding, action: "promote" };
const promotionSelected = { ...selected, binding: promotionBinding };
async function mountPromotion(
  prepare: Mock<(proposal: unknown) => Promise<unknown>>,
  scenario: "controlled" | "emergency" = "controlled",
  {
    locale = "en",
    timeZone = "America/New_York",
  }: { locale?: ModulePromotionEntry["locale"]; timeZone?: string } = {},
) {
  const host = document.createElement("main");
  applyTokens(host);
  document.body.append(host);
  hosts.push(host);
  const el = FISCAL_SETUP.createPromotion!({
    locale,
    scenario,
    timeZone,
    binding: promotionBinding,
    prepare,
  }) as Promotion;
  host.append(el);
  await el.updateComplete;
  return el;
}
const promotionActions = (prepare: Mock<(proposal: unknown) => Promise<unknown>>) =>
  prepare.mock.calls.map(([proposal]) => (proposal as { action: string }).action);
const SWITCH_PAGE_DO =
  "Open this page on a till or phone on the venue's network, sign in and press Try again, or let the box keep its time over the internet.";
const SWITCH_PAGE_ENDS =
  "It carries on by itself once the box keeps its time over the internet, while this page stays open.";

it("an emergency switch with no second clock explains the wait, then carries on by itself to the start", async () => {
  let decision = noSecondClock;
  let compared = 0;
  const prepare = vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: `comparison-${++compared}`, clock: decision };
    if (action === "select") return promotionSelected;
    throw new Error("unexpected promotion proposal");
  });
  fakeClock();
  try {
    const el = await mountPromotion(prepare, "emergency");
    const ready: boolean[] = [];
    el.addEventListener("promotion-change", (event) =>
      ready.push((event as CustomEvent<{ ready: boolean }>).detail.ready),
    );
    await vi.waitFor(() => expect(text(el)).toContain(SWITCH_PAGE_DO));
    expect(text(el)).toContain(SWITCH_PAGE_ENDS);
    expect(promotionActions(prepare)).not.toContain("select");
    expect(action(el)).toBeUndefined();
    decision = clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() =>
      expect(el.readOperation()).toEqual({ binding: promotionBinding, input: selected.input }),
    );
    expect(ready.at(-1)).toBe(true);
    expect(promotionActions(prepare)).toEqual([
      "clock-challenge",
      "compare-clocks",
      "clock-challenge",
      "compare-clocks",
      "select",
    ]);
    expect(prepare.mock.calls.at(-1)?.[0]).toEqual({
      action: "select",
      comparisonId: "comparison-2",
    });
    await el.updateComplete;
    expect(action(el)).toBeUndefined();
    expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

function noSeries(el: LitElement) {
  expect(text(el)).not.toMatch(/0CSQW|s[eèé]rie/i);
}

async function continueOn(el: LitElement) {
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=continue]")).not.toBeNull(),
  );
  await userEvent.click(button(el, "continue"));
  await el.updateComplete;
}
it("a handover start omits series, and hands over nothing until Continue", async () => {
  const prepare = vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock };
    return promotionSelected;
  });
  const el = await mountPromotion(prepare);
  const ready: boolean[] = [];
  el.addEventListener("promotion-change", (event) =>
    ready.push((event as CustomEvent<{ ready: boolean }>).detail.ready),
  );
  check(el, "recovery-details-confirmed");
  await el.updateComplete;
  await proceed(el);
  await vi.waitFor(() => expect(button(el, "continue")).toBeTruthy());
  noSeries(el);

  const next = button(el, "continue") as HTMLElement & { variant: string; disabled: boolean };
  expect(next.textContent!.trim()).toBe("Continue");
  expect(next.variant).toBe("primary");
  expect(next.disabled).toBe(false);
  expect(el.readOperation()).toBeNull();
  expect(ready).not.toContain(true);
  await userEvent.keyboard("{Enter}");
  expect(el.readOperation()).toBeNull();
  const heading = el.shadowRoot!.querySelector("[role=status] h3");
  expect(heading?.textContent).toBe("Start the venue on this box");
  expect(el.shadowRoot!.activeElement).toBe(heading);

  await continueOn(el);
  expect(el.readOperation()).toEqual({ binding: promotionBinding, input: selected.input });
  expect(ready.at(-1)).toBe(true);
  expect(el.shadowRoot!.querySelector("[data-test=continue]")).toBeNull();
  expect(el.readOperation()).not.toBeNull();
  el.clear();
  await el.updateComplete;
  expect(el.readOperation()).toBeNull();
  check(el, "recovery-details-confirmed");
  await el.updateComplete;
  await proceed(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=continue]")).not.toBeNull(),
  );
  expect(el.readOperation()).toBeNull();
  await continueOn(el);
  expect(el.readOperation()).not.toBeNull();
});
it("a handover's Continue stays on screen, busy and focused, while the page starts the venue, and is not pressed twice", async () => {
  const prepare = vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock };
    return promotionSelected;
  });
  const el = await mountPromotion(prepare);
  let starts = 0;
  let changes = 0;
  el.addEventListener("promotion-change", () => {
    changes++;
    if (el.readOperation() && !el.starting) {
      starts++;
      el.starting = true;
    }
  });
  check(el, "recovery-details-confirmed");
  await el.updateComplete;
  await proceed(el);
  const next = await vi.waitFor(() => {
    const found = el.shadowRoot!.querySelector<LitElement & { loading: boolean }>(
      "[data-test=continue]",
    );
    expect(found).not.toBeNull();
    return found!;
  });
  await next.updateComplete;
  next.focus();
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(starts).toBe(1);
  expect(el.shadowRoot!.querySelector("[data-test=continue]")).toBe(next);
  expect(next.loading).toBe(true);
  expect(el.shadowRoot!.activeElement).toBe(next);
  const pressed = changes;
  await userEvent.keyboard("{Enter}");
  await el.updateComplete;
  expect(changes).toBe(pressed);
  expect(starts).toBe(1);
  el.starting = false;
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=continue]")).toBeNull();
  expect(el.readOperation()).not.toBeNull();
});
it("a Spanish handover start omits series and offers Continuar", async () => {
  const prepare = vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock };
    return promotionSelected;
  });
  const el = await mountPromotion(prepare);
  expect(text(el)).not.toContain("invoice series for this box");
  el.locale = "es";
  await el.updateComplete;
  check(el, "recovery-details-confirmed");
  await el.updateComplete;
  expect(action(el)).toBe("Continuar");
  expect(text(el)).not.toContain("series de facturas nuevas para este servidor");
  await proceed(el);
  await vi.waitFor(() => expect(button(el, "continue")).toBeTruthy());
  noSeries(el);

  expect(button(el, "continue").textContent!.trim()).toBe("Continuar");
});
it("a selected restore returns its credentials without a series screen or Continue", async () => {
  const { el } = await startRestore();
  await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
  for (const locale of ["en", "es", "ca-ES", "ca-ES-valencia", "gl-ES"]) {
    el.locale = locale;
    await el.updateComplete;
    noSeries(el);
  }
  expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=continue]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=edit-details]")).toBeNull();
});
it("compares and selects a promotion without a recovery key or recovery declarations, by itself on an emergency switch", async () => {
  let decision = clock;
  const prepare = vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock: decision };
    if (action === "select") return promotionSelected;
    throw new Error("unexpected promotion proposal");
  });
  const factory = Reflect.get(FISCAL_SETUP, "createPromotion") as
    | undefined
    | ((context: {
        locale: "en" | "es";
        scenario: "controlled" | "emergency";
        timeZone: string;
        binding: typeof promotionBinding;
        prepare: typeof prepare;
      }) => Entry & {
        readOperation(): { binding: typeof promotionBinding; input: unknown } | null;
      });
  expect(factory, "the fiscal contribution offers the shared promotion clock form").toBeTypeOf(
    "function",
  );
  const host = document.createElement("main");
  applyTokens(host);
  document.body.append(host);
  hosts.push(host);
  const el = factory!({
    locale: "en",
    scenario: "emergency",
    timeZone: "America/New_York",
    binding: promotionBinding,
    prepare,
  });
  host.append(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("wt-master-key-input")).toBeNull();
  expect(
    [...el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
      (input) => input.name,
    ),
  ).toEqual([]);
  expect(el.shadowRoot!.querySelector("vf-device-invoices")).toBeNull();
  await vi.waitFor(() =>
    expect(el.readOperation()).toEqual({ binding: promotionBinding, input: selected.input }),
  );
  expect(prepare.mock.calls.map(([proposal]) => (proposal as { action: string }).action)).toEqual([
    "clock-challenge",
    "compare-clocks",
    "select",
  ]);
  const entry = el as unknown as { context: object };
  decision = noSecondClock;
  entry.context = { ...entry.context };
  await el.updateComplete;
  expect(el.readOperation()).toBeNull();
  await vi.waitFor(() => expect(text(el)).toContain(SWITCH_PAGE_DO));
  expect(text(el)).not.toContain("has the backup");
  prepare.mockRejectedValue({ code: "password.invalid", params: {} });
  entry.context = { ...entry.context };
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.shadowRoot!.textContent).toContain(
      "The email, password or code is incorrect.",
    ),
  );
  expect(button(el, "compare").disabled).toBe(false);
});

it.each([
  [{ code: "password.throttled", params: {} }, "Too many sign-in attempts."],
  [
    { code: "node.operation_page_required", params: {} },
    "This operation needs an encrypted connection from this box's own page.",
  ],
  [{ code: "authorization.not_permitted", params: {} }, "This account cannot hand over the venue."],
  [
    { code: "sif.allocation_invalid", params: { reason: "clock_stale" } },
    "The clock check is too old.",
  ],
  [
    { code: "promotion.break_glass_invalid", params: {} },
    "Request unsuccessful, please try again.",
  ],
] as const)("explains the promotion preparation refusal: %s", async (refusal, message) => {
  const host = document.createElement("main");
  applyTokens(host);
  document.body.append(host);
  hosts.push(host);
  const el = FISCAL_SETUP.createPromotion!({
    locale: "en",
    scenario: "emergency",
    timeZone: "UTC",
    binding: { ...binding, action: "promote" },
    prepare: async () => {
      throw refusal;
    },
  }) as LitElement & ModulePromotionEntry;
  host.append(el);
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")!.error).toBe(message),
  );
  expect(button(el, "compare").disabled).toBe(false);
});

it.each(["en", "es"] as const)(
  "a promotion refusal the page marks explained shows no words of its own (%s), and an unmarked one still does",
  async (locale) => {
    const host = document.createElement("main");
    applyTokens(host);
    document.body.append(host);
    hosts.push(host);
    let explained = true;
    const el = FISCAL_SETUP.createPromotion!({
      locale,
      scenario: "emergency",
      timeZone: "UTC",
      binding: { ...binding, action: "promote" },
      prepare: async () => {
        throw Object.assign(new Error("needs a press"), explained ? { explained: true } : {});
      },
    }) as LitElement & ModulePromotionEntry;
    host.append(el);
    await el.updateComplete;
    await vi.waitFor(() => expect(button(el, "compare").disabled).toBe(false));
    await el.updateComplete;
    // Drawn once the step asks something: while it only checks, the step draws nothing.
    const actions = el.shadowRoot!.querySelector("wt-form-actions")! as HTMLElement & {
      error: string;
    };
    expect(actions.error).toBe("");
    explained = false;
    await userEvent.click(button(el, "compare"));
    await vi.waitFor(() => expect(actions.error).toBe(recoveryHourStrings[locale].failed));
  },
);

it("no handover refusal tells the person to compare clocks again", () => {
  const causes = [
    { code: "password.invalid", params: {} },
    { code: "password.throttled", params: {} },
    { code: "authorization.not_permitted", params: {} },
    { code: "sif.allocation_invalid", params: { reason: "clock_stale" } },
    { code: "promotion.break_glass_invalid", params: {} },
  ];
  for (const locale of ["en", "es"] as const) {
    const el = FISCAL_SETUP.createPromotion!({
      locale,
      scenario: "emergency",
      timeZone: "UTC",
      binding: { ...binding, action: "promote" },
      prepare: async () => ({}),
    }) as LitElement & ModulePromotionEntry;
    for (const cause of causes)
      expect(el.refusalMessage(cause)).not.toMatch(
        /compare (the )?clocks|compara(r)? los relojes/i,
      );
  }
});

it("a Spanish switch page calls the box «servidor», never «equipo»", async () => {
  const host = document.createElement("main");
  applyTokens(host);
  document.body.append(host);
  hosts.push(host);
  const el = FISCAL_SETUP.createPromotion!({
    locale: "es",
    scenario: "emergency",
    timeZone: "Europe/Madrid",
    binding: promotionBinding,
    prepare: async (proposal) => {
      const action = (proposal as { action: string }).action;
      if (action === "clock-challenge") return { id: "challenge" };
      if (action === "compare-clocks") return { id: "comparison", clock: noSecondClock };
      throw new Error("unexpected promotion proposal");
    },
  }) as Promotion;
  host.append(el);
  await el.updateComplete;
  await vi.waitFor(() =>
    expect(text(el)).toContain(
      "Abre esta página en una caja o un móvil del local, identifícate y pulsa Volver a intentarlo, o deja que el servidor se ponga en hora por internet.",
    ),
  );
  // The emergency step has no title of its own: the page's progress names the start.
  expect(el.shadowRoot!.querySelector("h3")).toBeNull();
  expect(text(el)).not.toContain("Iniciar el local en este servidor");
  expect(text(el)).toContain(
    "Sigue sola cuando el servidor se ponga en hora por internet, mientras esta página siga abierta.",
  );
  expect(text(el)).not.toMatch(/equipo/i);
  expect(el.refusalMessage({ code: "node.operation_page_required", params: {} })).toContain(
    "Esta operación necesita una conexión cifrada desde la página del propio servidor.",
  );
});

it.each([
  [
    "en",
    "Let the box keep its time over the internet, or open this handover page on another phone or laptop.",
    "Keep this page open, or continue on the other device.",
  ],
  [
    "es",
    "Deja que el servidor se ponga en hora por internet o abre esta página de traspaso en otro móvil o portátil.",
    "Mantén esta página abierta o continúa en el otro dispositivo.",
  ],
] as const)(
  "a planned handover that finds no second clock sends the person to another phone or laptop, not a till (%s)",
  async (locale, todo, ends) => {
    const host = document.createElement("main");
    applyTokens(host);
    document.body.append(host);
    hosts.push(host);
    const el = FISCAL_SETUP.createPromotion!({
      locale,
      scenario: "controlled",
      timeZone: "Europe/Madrid",
      binding: promotionBinding,
      prepare: async (proposal) => {
        const action = (proposal as { action: string }).action;
        if (action === "clock-challenge") return { id: "challenge" };
        if (action === "compare-clocks") return { id: "comparison", clock: noSecondClock };
        throw new Error("unexpected promotion proposal");
      },
    }) as Promotion;
    host.append(el);
    await el.updateComplete;
    check(el, "recovery-details-confirmed");
    await proceed(el);
    await vi.waitFor(() => expect(text(el)).toContain(todo));
    expect(text(el)).toContain(ends);
    expect(text(el)).not.toMatch(/\btill\b|\bcaja\b|equipo/i);
  },
);

const differing = {
  ...clock,
  usable: [
    { source: "box", lowerMs: instant, upperMs: instant },
    { source: "browser", lowerMs: instant + 45_000, upperMs: instant + 45_000 },
  ],
  disagreement: true,
};
/** Only this device's clock agrees with the box's; the internet's time is unavailable. */
const deviceOnly = {
  ...clock,
  usable: clock.usable.filter((r) => r.source !== "internet"),
  unavailable: [{ source: "internet", result: "unavailable" as const, reason: "offline" }],
};
async function startRestore(answers?: unknown[], decision: typeof clock = clock) {
  const { state, prepare } = scripted(answers);
  state.decision = decision;
  return mountRestore(prepare);
}
const waitingAnswer = { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 };
it.each<[string, string | undefined, () => Promise<Entry>]>([
  [
    "the clocks differ",
    undefined,
    async () => {
      const { el } = await startRestore(undefined, differing);
      await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
      return el;
    },
  ],
  [
    "the box time is before this release",
    "Compare the clocks again",
    async () => {
      const { el } = await startRestore(undefined, { ...clock, releaseBlocked: true });
      await vi.waitFor(() =>
        expect(text(el)).toContain("The box's time is earlier than this Waitron release."),
      );
      return el;
    },
  ],
  [
    "the date is out of range",
    "Compare the clocks again",
    async () => {
      const { el } = await startRestore(undefined, { ...clock, rangeBlocked: true });
      await vi.waitFor(() => expect(text(el)).toContain("outside the range"));
      return el;
    },
  ],
  [
    "a later minute is already in use",
    "Compare the clocks again",
    async () => {
      const { el } = await startRestore([
        { code: "sif.allocation_invalid", params: { reason: "minute_not_later" } },
      ]);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=minute-not-later]")).not.toBeNull(),
      );
      return el;
    },
  ],
  [
    "a clock check failed",
    "Try again",
    async () => {
      const { el } = await startRestore([{ code: "setup.attempt_conflict" }]);
      await vi.waitFor(() => expect(formError(el)).not.toBe(""));
      return el;
    },
  ],
  [
    "this attempt's own name is found taken",
    undefined,
    async () => {
      const { el } = await startRestore([
        { code: "sif.allocation_invalid", params: { reason: "minute_in_use" } },
      ]);
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-test=minute-in-use]")).not.toBeNull(),
      );
      return el;
    },
  ],
  [
    "the clock check is waiting for selection",
    undefined,
    async () => {
      const { el, prepare } = await startRestore([new Promise(() => {})]);
      await vi.waitFor(() => expect(selects(prepare)).toHaveLength(1));
      return el;
    },
  ],
  [
    "a countdown",
    undefined,
    async () => {
      const { el } = await startRestore([waitingAnswer]);
      await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
      return el;
    },
  ],
  [
    "a wait for a second clock",
    undefined,
    async () => {
      const { el } = await startRestore(undefined, noSecondClock);
      await vi.waitFor(() => expect(text(el)).toContain(RESTORE_OPEN));
      return el;
    },
  ],
  [
    "only this device agrees, with no internet time, and both times are shown for Confirm the time",
    undefined,
    async () => {
      const { el } = await startRestore(undefined, deviceOnly);
      await vi.waitFor(() => expect(choiceOf(el, "yes")?.textContent?.trim()).toBe("Yes"));
      expect(detailRows(el, "clock-times")).toHaveLength(2);
      return el;
    },
  ],
  [
    "the series are made",
    undefined,
    async () => {
      const { el } = await startRestore();
      await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
      return el;
    },
  ],
])("while %s the restore clock action is %s", async (_state, label, reach) => {
  const el = await reach();
  await el.updateComplete;
  expect(action(el)).toBe(label);
  if (label) expect(button(el, "compare").disabled).toBe(false);
});
it("names the restore page's buttons in Spanish", async () => {
  const { state, prepare } = scripted([{ code: "setup.attempt_conflict" }]);
  state.decision = differing;
  const { el } = await mountRestore(prepare);
  el.locale = "es";
  await el.updateComplete;
  await vi.waitFor(() => expect(choiceOf(el, "server")).toBeTruthy());
  state.decision = clock;
  await userEvent.click(choiceOf(el, "both-wrong")!);
  await userEvent.click(choiceOf(el, "check-again")!);
  await vi.waitFor(() => expect(action(el)).toBe("Volver a intentarlo"));
  expect(formError(el)).toBe("No se pudo completar la solicitud. Inténtalo de nuevo.");
});
it("uses the generic refusal when the cause is unknown", async () => {
  const { el } = await startRestore([{ code: "setup.attempt_conflict" }]);
  await vi.waitFor(() => expect(formError(el)).toBe("Request unsuccessful, please try again."));
});
it("Compare the clocks again carries on to the series once the clocks agree", async () => {
  const { state, prepare } = scripted();
  state.decision = differing;
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(choiceOf(el, "server")).toBeTruthy());
  expect(selects(prepare)).toEqual([]);
  state.decision = clock;
  await userEvent.click(choiceOf(el, "both-wrong")!);
  await userEvent.click(choiceOf(el, "check-again")!);
  await vi.waitFor(() => expect(selects(prepare)).toHaveLength(1));
  await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
});
it("keeps series out of recovery and emergency clock messages in every language", () => {
  for (const catalogue of [recoveryHourStrings, emergencyClockWords]) {
    for (const words of Object.values(catalogue)) {
      for (const [key, value] of Object.entries(words)) {
        expect(typeof value === "function" ? value("example") : value, key).not.toMatch(
          /s[eèé]rie/i,
        );
      }
    }
  }
});

it.each([
  ["en", "This date is outside the range Waitron supports."],
  ["es", "Esta fecha está fuera del intervalo que admite Waitron."],
] as const)("%s: a date out of range says the date is unsupported", async (locale, words) => {
  const { state, prepare } = scripted();
  state.decision = { ...clock, rangeBlocked: true };
  const { el } = await mountRestore(prepare);
  el.locale = locale;
  await el.updateComplete;
  await vi.waitFor(() => expect(text(el)).toContain(words));
});
const detailRows = (el: LitElement, list: string) =>
  [
    ...(dialog(el)?.querySelectorAll("dl > div") ??
      el.shadowRoot!.querySelectorAll(`[data-test=${list}] > div`)),
  ].map((row) => [
    row.querySelector("dt")?.textContent?.trim(),
    row.querySelector("dd")?.textContent?.replace(/\s+/g, " ").trim(),
  ]);
it("clocks that differ show one time per clock and ask which is correct; The box and Both times are wrong send nothing", async () => {
  const decision = {
    ...clock,
    usable: [
      { source: "box", lowerMs: instant, upperMs: instant },
      { source: "internet", lowerMs: instant + 3 * 60_000, upperMs: instant + 3 * 60_000 },
    ],
    unavailable: [{ source: "browser", result: "unavailable" as const, reason: "same_machine" }],
    disagreement: true,
  };
  for (const choice of ["server-correct", "both-wrong"]) {
    const { state, prepare } = scripted();
    state.decision = decision;
    const { el } = await mountRestore(prepare);
    await vi.waitFor(() => expect(text(el)).toContain("Which time is correct:"));
    expect(detailRows(el, "clock-times")).toEqual([
      ["Box time", "18 Oct 2026 14:30"],
      ["This device", "Unavailable"],
    ]);
    expect(text(el)).not.toMatch(/ask for help/);
    const sent = prepare.mock.calls.length;
    await userEvent.click(button(el, choice));
    await el.updateComplete;
    expect(prepare.mock.calls).toHaveLength(sent);
    expect(text(el)).toContain(
      "Please correct the time on this device and then reconnect to the box.",
    );
    expect(text(el)).not.toContain("Which time is correct:");
    expect(action(el)).toBe("Compare the clocks again");
  }
});
it("in Spanish the restore page asks which clock is correct, never pide ayuda", async () => {
  const { el } = await startRestore(undefined, differing);
  el.locale = "es";
  await el.updateComplete;
  await vi.waitFor(() => expect(text(el)).toContain("¿Cuál es la correcta?"));
  expect(text(el)).toContain("El reloj del servidor");
  expect(text(el)).not.toMatch(/pide ayuda/);
  await userEvent.click(choiceOf(el, "server")!);
  await el.updateComplete;
  expect(text(el)).toContain(
    "Corrige la hora de este dispositivo y vuelve a conectarte al servidor.",
  );
});
it("lays out the handover venue details in a label and value grid", async () => {
  const el = await mountPromotion(vi.fn());
  const list = el.shadowRoot!.querySelector("[data-test=venue-review]")!;
  const space = getComputedStyle(el).getPropertyValue("--wt-space-3").trim();
  expect(space).toMatch(/px$/);
  expect(getComputedStyle(list).display).toBe("grid");
  expect(getComputedStyle(list.querySelector("div")!).display).toBe("contents");
  expect(getComputedStyle(list.querySelector("dd")!).textAlign).toBe("start");
  expect(getComputedStyle(list).marginBlockStart).toBe(space);
  expect(getComputedStyle(list).marginBlockEnd).toBe(space);
});

it("a handover start offers Edit these details, which sends nothing", async () => {
  const prepare = vi.fn(async () => {
    throw new Error("nothing is sent before Proceed");
  });
  const el = await mountPromotion(prepare);
  check(el, "recovery-details-confirmed");
  await el.updateComplete;
  const asked: Event[] = [];
  el.addEventListener("recovery-edit-details", (event) => asked.push(event));
  expect(button(el, "edit-details").textContent?.trim()).toBe("Edit these details");
  expect(button(el, "edit-details").getAttribute("variant")).toBe("secondary");
  await userEvent.click(button(el, "edit-details"));
  expect(asked).toHaveLength(1);
  expect(asked[0]!.composed).toBe(true);
  expect(prepare).not.toHaveBeenCalled();
  expect(detailRows(el, "venue-review")).toEqual([["Time zone", "Eastern Time"]]);
});
it("a restore selected while the person is in another field leaves focus there", async () => {
  let answer: ((value: unknown) => void) | undefined;
  const { el, prepare } = await startRestore([new Promise((resolve) => (answer = resolve))]);
  const elsewhere = document.createElement("input");
  document.body.append(elsewhere);
  hosts.push(elsewhere);
  await vi.waitFor(() => expect(selects(prepare)).toHaveLength(1));
  elsewhere.focus();
  answer!(selected);
  await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
  await el.updateComplete;
  expect(document.activeElement).toBe(elsewhere);
});

const deviceAhead = {
  ...clock,
  usable: [
    { source: "box", lowerMs: instant, upperMs: instant },
    { source: "browser", lowerMs: instant + 5 * 60_000, upperMs: instant + 5 * 60_000 },
  ],
  disagreement: true,
};
/** The clocks differ until `set-clock` answers `set`, then agree; `select` answers `selectWith`. */
function settable(answer: unknown, selectWith: () => unknown = () => selected) {
  let set = false;
  return (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "set-clock") {
      set = (answer as { status?: string }).status === "set";
      return answer;
    }
    if (action === "compare-clocks") return { id: "comparison", clock: set ? clock : deviceAhead };
    if (action === "select") return selectWith();
    throw new Error("unexpected proposal");
  };
}
const choices = (el: LitElement) =>
  [
    ...(dialog(el)?.querySelectorAll("wt-button:not([data-box-time=close])") ??
      el.shadowRoot!.querySelectorAll("[data-test=clock-refused] wt-button")),
  ].map((b) => b.textContent!.trim());
const deviceLine = (el: LitElement) =>
  dialog(el)?.querySelector("wt-form-actions")?.error ??
  el.shadowRoot!.querySelector("[data-test=device-clock]")?.textContent?.trim();
it("a restore on clocks that differ sets the box's clock from This device and makes the series with nobody pressing", async () => {
  const answer = settable({ status: "set" });
  const prepare = vi.fn(async (request: { proposal: unknown }) => answer(request.proposal));
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
  expect(choices(el)).toEqual(["The box", "This device", "Both times are wrong"]);
  const before = prepare.mock.calls.length;
  await userEvent.click(choiceOf(el, "device")!);
  await vi.waitFor(() =>
    expect(el.readCredentials()?.recoveryOperation.input).toEqual(selected.input),
  );
  expect(actionsOf(prepare).slice(before)).toEqual([
    "clock-challenge",
    "set-clock",
    "clock-challenge",
    "compare-clocks",
    "select",
  ]);
  const sent = prepare.mock.calls[before + 1]![0] as {
    binding: unknown;
    nodeRecoverySecret: string;
    proposal: { browser: { challengeId: string; instantMs: number } };
  };
  expect(sent.binding).toEqual(binding);
  expect(sent.nodeRecoverySecret).toBe(MASTER_KEY);
  expect(sent.proposal.browser.challengeId).toBe("challenge");
  expect(Number.isSafeInteger(sent.proposal.browser.instantMs)).toBe(true);
});
it.each([
  [
    "later",
    "The box's time was not changed: this device's time is earlier than a time this venue has already used, so it is probably wrong.",
  ],
  ["unverified", "The box could not set its clock from this device."],
])("a restore clock refusal for %s keeps its cause and choices", async (reason, line) => {
  const answer = settable({ status: "refused", reason });
  const prepare = vi.fn(async (request: { proposal: unknown }) => answer(request.proposal));
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
  const before = prepare.mock.calls.length;
  await userEvent.click(choiceOf(el, "device")!);
  await vi.waitFor(() => expect(deviceLine(el)).toBe(line));
  expect(actionsOf(prepare).slice(before)).toEqual(["clock-challenge", "set-clock"]);
  expect(choices(el)).toHaveLength(3);
  expect(action(el)).toBeUndefined();
  expect(choiceOf(el, "close")?.disabled).toBe(false);
});
it("a restore's later minute after the set says this device's time is probably wrong", async () => {
  const answer = settable({ status: "set" }, () => {
    throw { code: "sif.allocation_invalid", params: { reason: "minute_not_later" } };
  });
  const prepare = vi.fn(async (request: { proposal: unknown }) => answer(request.proposal));
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
  await userEvent.click(choiceOf(el, "device")!);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=minute-not-later]")?.textContent?.trim()).toBe(
      "The venue cannot start: the box's time is now earlier than a time this venue has already used, so this device's time is probably wrong.",
    ),
  );
  expect(deviceLine(el)).toBe("The box's time is now set from this device.");
});
it("a handover start sets the spare's clock from This device and carries on to the series", async () => {
  const answer = settable({ status: "set" }, () => promotionSelected);
  const prepare = vi.fn(async (proposal: unknown) => answer(proposal));
  const el = await mountPromotion(prepare);
  check(el, "recovery-details-confirmed");
  await el.updateComplete;
  await proceed(el);
  await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
  await userEvent.click(button(el, "device-correct"));
  await continueOn(el);
  await vi.waitFor(() =>
    expect(el.readOperation()).toEqual({ binding: promotionBinding, input: selected.input }),
  );
  expect(promotionActions(prepare)).toEqual([
    "clock-challenge",
    "compare-clocks",
    "clock-challenge",
    "set-clock",
    "clock-challenge",
    "compare-clocks",
    "select",
  ]);
});
it("when only this device agrees, Confirm the time compares again and selects with confirmed", async () => {
  const { state, prepare } = scripted();
  state.decision = deviceOnly;
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(choiceOf(el, "yes")?.textContent?.trim()).toBe("Yes"));
  expect(detailRows(el, "clock-times")).toHaveLength(2);
  expect(action(el)).toBeUndefined();
  expect(selects(prepare)).toHaveLength(0);
  await userEvent.click(choiceOf(el, "yes")!);
  await vi.waitFor(() =>
    expect(selects(prepare)).toEqual([
      { action: "select", comparisonId: "comparison-2", confirmed: true },
    ]),
  );
  await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
});
it("Compare the clocks again with no internet time, once the clocks agree, offers Confirm the time and sends no select until it is pressed", async () => {
  const { state, prepare } = scripted();
  state.decision = differing;
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(choiceOf(el, "server")).toBeTruthy());
  state.decision = deviceOnly;
  await userEvent.click(choiceOf(el, "server")!);
  await userEvent.click(choiceOf(el, "check-again")!);
  await vi.waitFor(() => expect(choiceOf(el, "yes")?.textContent?.trim()).toBe("Yes"));
  expect(detailRows(el, "clock-times")).toHaveLength(2);
  expect(action(el)).toBeUndefined();
  expect(selects(prepare)).toHaveLength(0);
  await userEvent.click(choiceOf(el, "yes")!);
  await vi.waitFor(() =>
    expect(selects(prepare)).toEqual([
      { action: "select", comparisonId: "comparison-3", confirmed: true },
    ]),
  );
  await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
});
it("asks again if the clocks differed after Yes and the device was corrected", async () => {
  const { state, prepare } = scripted();
  state.decision = deviceOnly;
  const { el } = await mountRestore(prepare);
  await vi.waitFor(() => expect(choiceOf(el, "yes")).toBeTruthy());
  state.decision = differing;
  await userEvent.click(choiceOf(el, "yes")!);
  await vi.waitFor(() => expect(choiceOf(el, "server")).toBeTruthy());
  await userEvent.click(choiceOf(el, "server")!);
  state.decision = deviceOnly;
  await userEvent.click(choiceOf(el, "check-again")!);
  await vi.waitFor(() => expect(choiceOf(el, "yes")).toBeTruthy());
  expect(selects(prepare)).toEqual([]);
});
it("a wait that starts with the internet's time that ends with only this device agreeing shows both times and stops for Confirm the time", async () => {
  const { state, prepare } = scripted([
    { status: "waiting", targetMs: instant + 90_000, remainingMs: 90_000 },
    selected,
  ]);
  const { el } = await mountRestore(prepare);
  fakeClock();
  try {
    await vi.waitFor(() => expect(remaining(el)).toBeDefined());
    vi.advanceTimersByTime(0);
    await el.updateComplete;
    expect(remaining(el)).toBe("1:30");
    expect(selects(prepare)).toEqual([{ action: "select", comparisonId: "comparison-1" }]);
    state.decision = deviceOnly;
    vi.advanceTimersByTime(90_000);
    await vi.waitFor(() => expect(choiceOf(el, "yes")?.textContent?.trim()).toBe("Yes"));
    expect(detailRows(el, "clock-times")).toHaveLength(2);
    expect(action(el)).toBeUndefined();
    expect(actionsOf(prepare).filter((a) => a === "compare-clocks")).toHaveLength(2);
    expect(selects(prepare)).toHaveLength(1);
    expect(el.readCredentials()).toBeNull();
    await userEvent.click(choiceOf(el, "yes")!);
    await vi.waitFor(() =>
      expect(selects(prepare)).toEqual([
        { action: "select", comparisonId: "comparison-1" },
        { action: "select", comparisonId: "comparison-3", confirmed: true },
      ]),
    );
    await vi.waitFor(() => expect(el.readCredentials()).not.toBeNull());
  } finally {
    vi.useRealTimers();
  }
});

/** Resolves every request with the prepare double's answer, the first compare only once `release` runs. */
function emergencyPrepare(decision: () => typeof clock = () => clock) {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  let compared = 0;
  const prepare = vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") {
      if (compared === 0) await held;
      return { id: `comparison-${++compared}`, clock: decision() };
    }
    if (action === "select") return promotionSelected;
    throw new Error("unexpected promotion proposal");
  });
  return { prepare, release };
}
const statusLines = (el: LitElement) =>
  [...el.shadowRoot!.querySelectorAll("[data-test=checking]")].map((p) => p.textContent!.trim());
const zoneNote = (el: LitElement) =>
  el.shadowRoot!.querySelector("[data-test=zone-note]")?.textContent?.replace(/\s+/g, " ").trim();
const promotionSelects = (prepare: Mock<(proposal: unknown) => Promise<unknown>>) =>
  prepare.mock.calls
    .map(([proposal]) => proposal as { action: string })
    .filter((proposal) => proposal.action === "select");
const ownZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

it("an emergency switch draws no details tick, series, Edit, Clear or Proceed, checks the clocks by itself, hands the operation on at once, and after a clear starts again only when asked", async () => {
  const { prepare, release } = emergencyPrepare();
  const el = await mountPromotion(prepare, "emergency");
  const ready: boolean[] = [];
  el.addEventListener("promotion-change", (event) =>
    ready.push((event as CustomEvent<{ ready: boolean }>).detail.ready),
  );
  await vi.waitFor(() =>
    expect(promotionActions(prepare)).toEqual(["clock-challenge", "compare-clocks"]),
  );
  await el.updateComplete;
  // The page's own progress says the time is being checked, so the step draws nothing meanwhile.
  expect(text(el).trim()).toBe("");
  expect(el.shadowRoot!.querySelectorAll('input[type="checkbox"]')).toHaveLength(0);
  expect(text(el)).not.toContain("These details are correct.");
  expect(text(el)).not.toContain("Check this venue");
  expect(el.shadowRoot!.querySelector("[data-test=venue-review]")).toBeNull();
  for (const name of ["edit-details", "clear", "compare", "continue"])
    expect(el.shadowRoot!.querySelector(`[data-test=${name}]`), name).toBeNull();
  el.requestUpdate();
  await el.updateComplete;
  expect(promotionActions(prepare)).toEqual(["clock-challenge", "compare-clocks"]);
  release();
  await vi.waitFor(() =>
    expect(el.readOperation()).toEqual({ binding: promotionBinding, input: selected.input }),
  );
  expect(ready.at(-1)).toBe(true);
  expect(prepare.mock.calls.at(-1)?.[0]).toEqual({
    action: "select",
    comparisonId: "comparison-1",
  });
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=continue]")).toBeNull();
  for (const name of ["clock-times", "clock-confirm", "clock-refused", "clock-heading"])
    expect(el.shadowRoot!.querySelector(`[data-test=${name}]`), name).toBeNull();
  el.starting = true;
  await el.updateComplete;
  // The page says it is starting the venue; the step claims no check of its own meanwhile.
  expect(text(el).trim()).toBe("");
  el.clear();
  await el.updateComplete;
  expect(el.readOperation()).toBeNull();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(promotionActions(prepare)).toEqual(["clock-challenge", "compare-clocks", "select"]);
  expect(action(el)).toBe("Try again");
  await userEvent.click(button(el, "compare"));
  await vi.waitFor(() => expect(el.readOperation()).not.toBeNull());
  expect(promotionActions(prepare)).toEqual([
    "clock-challenge",
    "compare-clocks",
    "select",
    "clock-challenge",
    "compare-clocks",
    "select",
  ]);
});
it.each([
  ["ca-ES", "l’hora d’aquest servidor"],
  ["ca-ES-valencia", "l’hora d’este servidor"],
] as const)("shows the emergency clock choice and its action in %s", async (locale, prompt) => {
  const { prepare, release } = emergencyPrepare(() => differing);
  release();
  const el = await mountPromotion(prepare, "emergency", { locale });
  await vi.waitFor(() => expect(text(el)).toContain(prompt));
  expect(button(el, "device-correct").textContent?.trim()).toBe(
    "El teu dispositiu té l’hora correcta",
  );
});
it("a Spanish emergency switch leaves saying it is checking the box's time to the page", async () => {
  const { prepare } = emergencyPrepare();
  const el = await mountPromotion(prepare, "emergency", { locale: "es" });
  await vi.waitFor(() => expect(promotionActions(prepare)).toHaveLength(2));
  await el.updateComplete;
  expect(text(el).trim()).toBe("");
});
it("a context change restarts an emergency switch's check, and the old answer is dropped", async () => {
  const { prepare, release } = emergencyPrepare();
  const el = await mountPromotion(prepare, "emergency");
  await vi.waitFor(() => expect(promotionActions(prepare)).toHaveLength(2));
  const entry = el as unknown as { context: object };
  entry.context = { ...entry.context };
  await el.updateComplete;
  release();
  await vi.waitFor(() => expect(el.readOperation()).not.toBeNull());
  expect(promotionActions(prepare)).toEqual([
    "clock-challenge",
    "compare-clocks",
    "clock-challenge",
    "compare-clocks",
    "select",
  ]);
});
it.each([
  [
    "en",
    "Check the time",
    "It is very important that the time on this box is correct, but it cannot currently check its time over the internet. Check that both times below are right, then press Confirm the time.",
    ["This box", "Your device"],
    /, Eastern Time \(GMT-4\)$/,
  ],
  [
    "es",
    "Comprueba la hora",
    "Es muy importante que la hora de este servidor sea correcta, pero ahora mismo no puede comprobarla por internet. Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora.",
    ["Este servidor", "Tu dispositivo"],
    /, hora oriental \(GMT-4\)$/,
  ],
] as const)(
  "an emergency switch without internet time asks to confirm both times in the venue's named zone (%s)",
  async (locale, heading, lead, labels, zone) => {
    const { prepare, release } = emergencyPrepare(() => deviceOnly);
    release();
    const el = await mountPromotion(prepare, "emergency", { locale });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=confirm-time]")).not.toBeNull(),
    );
    expect(el.shadowRoot!.querySelector("[data-test=clock-heading]")?.textContent?.trim()).toBe(
      heading,
    );
    expect(el.shadowRoot!.querySelector("[data-test=clock-confirm] p")?.textContent?.trim()).toBe(
      lead,
    );
    const rows = detailRows(el, "clock-times");
    expect(rows.map(([label]) => label)).toEqual(labels);
    for (const [, value] of rows) expect(value).toMatch(zone);
    // The step announces only its question, never that it is checking.
    expect(
      [...el.shadowRoot!.querySelectorAll("[role=status]")].map((p) => p.textContent!.trim()),
    ).toEqual([lead]);
    expect(promotionSelects(prepare)).toEqual([]);
    await userEvent.click(button(el, "confirm-time"));
    await vi.waitFor(() => expect(el.readOperation()).not.toBeNull());
    expect(promotionSelects(prepare)).toEqual([
      { action: "select", comparisonId: "comparison-2", confirmed: true },
    ]);
  },
);
it.each([
  [
    "en",
    "It is very important that the time on this box is correct, but it cannot currently check its time over the internet. Which device is correct?",
    ["The box is correct", "Your device is correct", "Both are wrong"],
    "Set this device's clock to the right time, then press Check again.",
    "Check again",
    /, Eastern Time \(GMT-4\)$/,
  ],
  [
    "es",
    "Es muy importante que la hora de este servidor sea correcta, pero ahora mismo no puede comprobarla por internet. ¿Qué dispositivo tiene la hora correcta?",
    [
      "El servidor tiene la hora correcta",
      "Tu dispositivo tiene la hora correcta",
      "Las dos están mal",
    ],
    "Pon este dispositivo en la hora correcta y pulsa Volver a comprobar.",
    "Volver a comprobar",
    /, hora oriental \(GMT-4\)$/,
  ],
] as const)(
  "an emergency switch whose clocks differ asks which device is correct in the owner's words (%s)",
  async (locale, lead, labels, after, again, zone) => {
    let decision: typeof clock = differing;
    const { prepare, release } = emergencyPrepare(() => decision);
    release();
    const el = await mountPromotion(prepare, "emergency", { locale });
    await vi.waitFor(() => expect(choices(el)).toEqual(labels));
    expect(el.shadowRoot!.querySelector("[data-test=clock-heading]")).not.toBeNull();
    expect(el.shadowRoot!.querySelector("#which-correct")?.textContent?.trim()).toBe(lead);
    expect(
      [
        ...(dialog(el)?.querySelectorAll("wt-button:not([data-box-time=close])") ??
          el.shadowRoot!.querySelectorAll("[data-test=clock-refused] wt-button")),
      ].map((b) => b.getAttribute("data-test")),
    ).toEqual(["server-correct", "device-correct", "both-wrong"]);
    for (const [, value] of detailRows(el, "clock-times")) expect(value).toMatch(zone);
    await userEvent.click(button(el, locale === "en" ? "server-correct" : "both-wrong"));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=correct-device]")?.textContent?.trim()).toBe(
      after,
    );
    expect(action(el)).toBe(again);
    decision = clock;
    await userEvent.click(button(el, "compare"));
    await vi.waitFor(() => expect(el.readOperation()).not.toBeNull());
    expect(el.shadowRoot!.querySelector("[data-test=clock-heading]")).toBeNull();
  },
);
it("an emergency switch's Your device is correct sets the box's clock from this browser and hands the operation on", async () => {
  const answer = settable({ status: "set" }, () => promotionSelected);
  const prepare = vi.fn(async (proposal: unknown) => answer(proposal));
  const el = await mountPromotion(prepare, "emergency");
  await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
  await userEvent.click(button(el, "device-correct"));
  await vi.waitFor(() =>
    expect(el.readOperation()).toEqual({ binding: promotionBinding, input: selected.input }),
  );
  expect(promotionActions(prepare)).toEqual([
    "clock-challenge",
    "compare-clocks",
    "clock-challenge",
    "set-clock",
    "clock-challenge",
    "compare-clocks",
    "select",
  ]);
});
it("an emergency switch explains when it could not set the box's clock", async () => {
  const answer = settable({ status: "refused", reason: "unverified" });
  const prepare = vi.fn(async (proposal: unknown) => answer(proposal));
  const el = await mountPromotion(prepare, "emergency");
  await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
  await userEvent.click(button(el, "device-correct"));
  await vi.waitFor(() =>
    expect(deviceLine(el)).toBe("The box could not set its clock from this device."),
  );
});
it.each([
  [
    "en",
    "synchronised",
    "The box keeps its time over the internet, so its time is right.",
    "Check again",
  ],
  [
    "es",
    "synchronised",
    "El servidor se pone en hora por internet, así que su hora es correcta.",
    "Volver a comprobar",
  ],
  [
    "en",
    "later",
    "The box's time was not changed: this device's time is earlier than a time this venue has already used, so it is probably wrong.",
    "Check again",
  ],
  [
    "es",
    "later",
    "La hora del servidor no ha cambiado: la hora de este dispositivo es anterior a una hora que este local ya ha usado, así que probablemente está mal.",
    "Volver a comprobar",
  ],
] as const)(
  "an emergency switch's refused clock set (%s, %s) keeps the retry button",
  async (locale, reason, line, again) => {
    const answer = settable({ status: "refused", reason });
    const prepare = vi.fn(async (proposal: unknown) => answer(proposal));
    const el = await mountPromotion(prepare, "emergency", { locale });
    await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
    await userEvent.click(button(el, "device-correct"));
    await vi.waitFor(() => expect(deviceLine(el)).toBe(line));
    expect(action(el)).toBe(again);
  },
);
it.each([
  [
    "en",
    "The venue cannot start: the box's time is now earlier than a time this venue has already used, so this device's time is probably wrong.",
    "Check again",
  ],
  [
    "es",
    "El local no puede iniciarse: la hora del servidor es ahora anterior a una hora que este local ya ha usado, así que probablemente la hora de este dispositivo está mal.",
    "Volver a comprobar",
  ],
] as const)(
  "an emergency switch's later minute after the set keeps the retry button (%s)",
  async (locale, line, again) => {
    const answer = settable({ status: "set" }, () => {
      throw { code: "sif.allocation_invalid", params: { reason: "minute_not_later" } };
    });
    const prepare = vi.fn(async (proposal: unknown) => answer(proposal));
    const el = await mountPromotion(prepare, "emergency", { locale });
    await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
    await userEvent.click(button(el, "device-correct"));
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("[data-test=minute-not-later]")?.textContent?.trim(),
      ).toBe(line),
    );
    expect(action(el)).toBe(again);
    // The choice pressed is gone; focus moves to the button that is left.
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(button(el, "compare")));
  },
);
it.each(["server-correct", "both-wrong"])(
  "on an emergency switch, answering %s moves focus from the choice it removes to Check again",
  async (choice) => {
    const { prepare, release } = emergencyPrepare(() => differing);
    release();
    const el = await mountPromotion(prepare, "emergency");
    await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
    await userEvent.click(button(el, choice));
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(button(el, "compare")));
    expect(action(el)).toBe("Check again");
  },
);
it("on an emergency switch, an answer given while focus is elsewhere on the page leaves it there", async () => {
  const { prepare, release } = emergencyPrepare(() => differing);
  release();
  const el = await mountPromotion(prepare, "emergency");
  const elsewhere = document.createElement("input");
  document.body.append(elsewhere);
  hosts.push(elsewhere);
  await vi.waitFor(() => expect(choices(el)).toHaveLength(3));
  elsewhere.focus();
  button(el, "server-correct").click();
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(el.shadowRoot!.querySelector("[data-test=correct-device]")).not.toBeNull();
  expect(document.activeElement).toBe(elsewhere);
});
/** The clocks agree with no internet time; after Confirm the time they differ, or select is refused. */
function confirmedThen(answer: "disagreement" | "later" | "in-use", hold?: Promise<void>) {
  let compared = 0;
  return vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") {
      compared += 1;
      if (compared > 1) await hold;
      const decision = compared > 1 && answer === "disagreement" ? differing : deviceOnly;
      return { id: `comparison-${compared}`, clock: decision };
    }
    if (action === "select")
      throw {
        code: "sif.allocation_invalid",
        params: { reason: answer === "later" ? "minute_not_later" : "minute_in_use" },
      };
    throw new Error("unexpected promotion proposal");
  });
}
it.each([
  ["disagreement", "the Check the time heading", "[data-test=clock-heading]"],
  ["later", "Check again", "[data-test=compare]"],
  ["in-use", "the sentence saying the venue cannot start", "[data-test=minute-in-use]"],
] as const)(
  "on an emergency switch, Confirm the time answered %s moves focus from the button it removes to %s",
  async (answer, _target, selector) => {
    const el = await mountPromotion(confirmedThen(answer), "emergency");
    await vi.waitFor(() => expect(button(el, "confirm-time")).not.toBeNull());
    await userEvent.click(button(el, "confirm-time"));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=confirm-time]")).toBeNull(),
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector(selector)),
    );
  },
);
it.each([
  ["the page's heading, where the page put it", "h1", true],
  ["a field on the page", "input", false],
] as const)(
  "on an emergency switch, with focus on %s, Check the time takes it when the clock asks: %s",
  async (_where, tag, moves) => {
    const { prepare, release } = emergencyPrepare(() => deviceOnly);
    const el = await mountPromotion(prepare, "emergency");
    const before = document.createElement(tag);
    before.tabIndex = -1;
    el.before(before);
    before.focus();
    release();
    const heading = await vi.waitFor(() => {
      const found = el.shadowRoot!.querySelector<HTMLElement>("[data-test=clock-heading]");
      expect(found).not.toBeNull();
      return found!;
    });
    await el.updateComplete;
    expect(document.activeElement).toBe(moves ? el : before);
    expect(el.shadowRoot!.activeElement).toBe(moves ? heading : null);
  },
);
it("on an emergency switch, focus moved elsewhere while Confirm the time is answered stays there", async () => {
  let release!: () => void;
  const hold = new Promise<void>((resolve) => (release = resolve));
  const el = await mountPromotion(confirmedThen("later", hold), "emergency");
  const elsewhere = document.createElement("input");
  document.body.append(elsewhere);
  hosts.push(elsewhere);
  await vi.waitFor(() => expect(button(el, "confirm-time")).not.toBeNull());
  await userEvent.click(button(el, "confirm-time"));
  elsewhere.focus();
  release();
  await vi.waitFor(() => expect(button(el, "compare")).not.toBeNull());
  await el.updateComplete;
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(document.activeElement).toBe(elsewhere);
});
it.each([
  [
    "en",
    "The venue cannot start yet: this box's time is earlier than a time this venue has already used.",
    "Check again",
  ],
  [
    "es",
    "El local todavía no puede iniciarse: la hora de este servidor es anterior a una hora que este local ya ha usado.",
    "Volver a comprobar",
  ],
] as const)(
  "an emergency switch explains an early clock and keeps the check button (%s)",
  async (locale, later, checkAgain) => {
    const el = await mountPromotion(confirmedThen("later"), "emergency", { locale });
    await vi.waitFor(() => expect(button(el, "confirm-time")).not.toBeNull());
    await userEvent.click(button(el, "confirm-time"));
    const line = () =>
      el.shadowRoot!.querySelector("[data-test=minute-not-later]")?.textContent?.trim();
    await vi.waitFor(() => expect(line()).toBe(later));
    expect(action(el)).toBe(checkAgain);
  },
);
it.each([
  [
    "en",
    "Starting the venue took too long after this box's time was checked, twice in a row, so the venue has not started.",
  ],
  [
    "es",
    "Iniciar el local tardó demasiado después de comprobar la hora de este servidor, dos veces seguidas, así que el local no se ha iniciado.",
  ],
] as const)(
  "an emergency switch explains a stale clock reading by what happened (%s); a planned handover keeps its own words",
  (locale, line) => {
    const stale = { code: "sif.allocation_invalid", params: { reason: "clock_stale" } };
    const entry = (scenario: "controlled" | "emergency") =>
      FISCAL_SETUP.createPromotion!({
        locale,
        scenario,
        timeZone: "UTC",
        binding: promotionBinding,
        prepare: async () => ({}),
      });
    expect(entry("emergency").refusalMessage(stale)).toBe(line);
    expect(entry("controlled").refusalMessage(stale)).toBe(
      recoveryHourStrings[locale].promotionClock,
    );
  },
);
it.each([
  ["en", "Your device’s time zone: Eastern Time. Both times are shown in the venue’s time zone."],
  [
    "es",
    "Zona horaria de tu dispositivo: hora oriental. Las dos horas se muestran en la zona horaria del local.",
  ],
  [
    "ca-ES",
    "Fus horari del teu dispositiu: hora oriental d’Amèrica del Nord. Les dues hores es mostren en el fus horari del local.",
  ],
  [
    "ca-ES-valencia",
    "Fus horari del teu dispositiu: hora oriental d’Amèrica del Nord. Les dues hores es mostren en el fus horari del local.",
  ],
] as const)(
  "an emergency switch says when this device's zone differs from the venue's (%s), and not when it matches",
  async (locale, note) => {
    const { prepare, release } = emergencyPrepare(() => deviceOnly);
    release();
    const venueZone = "Pacific/Chatham";
    const el = await mountPromotion(prepare, "emergency", { locale, timeZone: venueZone });
    await vi.waitFor(() => expect(zoneNote(el)).toBe(note));
    const second = emergencyPrepare(() => deviceOnly);
    second.release();
    const same = await mountPromotion(second.prepare, "emergency", { locale, timeZone: ownZone });
    await vi.waitFor(() =>
      expect(same.shadowRoot!.querySelector("[data-test=confirm-time]")).not.toBeNull(),
    );
    expect(zoneNote(same)).toBeUndefined();
  },
);
it("omits the device time-zone note when different zone identifiers have the same displayed name", async () => {
  const { prepare, release } = emergencyPrepare(() => deviceOnly);
  release();
  const el = await mountPromotion(prepare, "emergency", {
    locale: "ca-ES",
    timeZone: "America/Toronto",
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=confirm-time]")).not.toBeNull(),
  );
  expect(zoneNote(el)).toBeUndefined();
});
it("explains a planned handover’s refused series without restore instructions", async () => {
  const prepare = vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock };
    throw { code: "sif.allocation_invalid", params: { reason: "minute_in_use" } };
  });
  const el = await mountPromotion(prepare, "controlled", { locale: "ca-ES-valencia" });
  check(el, "recovery-details-confirmed");
  await userEvent.click(button(el, "compare"));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=minute-in-use]")?.textContent?.trim()).toBe(
      "No es pot obrir el local per un error de Waitron.",
    ),
  );
});
it("a planned handover keeps the details tick, Proceed and Continue", async () => {
  const prepare = vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock };
    return promotionSelected;
  });
  const el = await mountPromotion(prepare, "controlled");
  expect(
    [...el.shadowRoot!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].map(
      (input) => input.name,
    ),
  ).toEqual(["recovery-details-confirmed"]);
  expect(button(el, "edit-details")).not.toBeNull();
  expect(button(el, "clear")).not.toBeNull();
  expect(prepare).not.toHaveBeenCalled();
  check(el, "recovery-details-confirmed");
  await proceed(el);
  await continueOn(el);
  expect(el.readOperation()).not.toBeNull();
  expect(statusLines(el)).toEqual([]);
});

/** Answers every request at once: the clocks are `decision`, and select answers `selectAnswer`. */
function answering(decision: typeof clock, selectAnswer: () => unknown = () => promotionSelected) {
  let compared = 0;
  return vi.fn(async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: `comparison-${++compared}`, clock: decision };
    if (action === "select") {
      const answer = selectAnswer();
      if ((answer as { code?: string }).code) throw answer;
      return answer;
    }
    throw new Error("unexpected promotion proposal");
  });
}
it("an emergency switch says the internet's time confirmed the box's time only when it did", async () => {
  const internet = await mountPromotion(answering(clock), "emergency");
  expect(internet.timeConfirmedBy).toBeUndefined();
  await vi.waitFor(() => expect(internet.readOperation()).not.toBeNull());
  expect(internet.timeConfirmedBy).toBe("internet");
  internet.clear();
  expect(internet.timeConfirmedBy).toBeUndefined();

  const person = await mountPromotion(answering(deviceOnly), "emergency");
  await vi.waitFor(() => expect(button(person, "confirm-time")).not.toBeNull());
  expect(person.timeConfirmedBy).toBeUndefined();
  await userEvent.click(button(person, "confirm-time"));
  await vi.waitFor(() => expect(person.readOperation()).not.toBeNull());
  expect(person.timeConfirmedBy).toBe("person");
});
it("an emergency switch draws nothing of its own while it only checks the time, leaving the page's progress to say so", async () => {
  const { prepare, release } = emergencyPrepare();
  const el = await mountPromotion(prepare, "emergency");
  await vi.waitFor(() => expect(promotionActions(prepare)).toHaveLength(2));
  await el.updateComplete;
  expect(text(el).trim()).toBe("");
  expect(el.shadowRoot!.querySelector("h3")).toBeNull();
  release();
  await vi.waitFor(() => expect(el.readOperation()).not.toBeNull());
  await el.updateComplete;
  expect(text(el).trim()).toBe("");
});
const emergencyWait = {
  en: {
    whyWait: "Waiting to confirm this box's time before the venue starts.",
    whySecondClock:
      "Before the venue starts here, the box checks its time over the internet, or you confirm it against this device's time.",
    minuteTaken:
      "This box must wait a moment before the venue can start. It carries on by itself when the countdown ends.",
    newCodeIn: "Starting in",
  },
  es: {
    whyWait: "Esperando a confirmar la hora del servidor antes de iniciar el local.",
    whySecondClock:
      "Antes de iniciar el local aquí, el servidor comprueba su hora por internet, o la confirmas con la hora de este dispositivo.",
    minuteTaken:
      "El servidor debe esperar un momento antes de iniciar el local. Sigue solo cuando termine la cuenta atrás.",
    newCodeIn: "Empieza en",
  },
} as const;
const minuteInUse = {
  code: "sif.allocation_invalid",
  params: {
    reason: "minute_in_use",
    allowedFromMs: instant + 180_000,
    remainingMs: 180_000,
    recheckInMs: 30_000,
  },
};
it.each(["en", "es"] as const)(
  "an emergency switch's waits never mention invoice series, nor do a planned handover’s (%s)",
  async (locale) => {
    const words = emergencyWait[locale];
    const series = locale === "en" ? /invoice series/ : /series? de facturas/;
    const shared = recoveryHourStrings[locale];
    const states = [
      ["second clock", noSecondClock, () => promotionSelected, [words.whySecondClock]],
      [
        "box's wait",
        clock,
        () => ({ status: "waiting", targetMs: instant + 60_000, remainingMs: 60_000 }),
        [words.whyWait],
      ],
      ["taken minute", clock, () => minuteInUse, [words.minuteTaken, words.newCodeIn]],
    ] as const;
    for (const [name, decision, answer, lines] of states) {
      const el = await mountPromotion(answering(decision, answer), "emergency", { locale });
      await vi.waitFor(() => expect(text(el), name).toContain(lines[0]));
      for (const line of lines) expect(text(el), name).toContain(line);
      expect(text(el), name).not.toMatch(series);
    }
    const planned = await mountPromotion(answering(noSecondClock), "controlled", { locale });
    check(planned, "recovery-details-confirmed");
    await planned.updateComplete;
    await proceed(planned);
    await vi.waitFor(() => expect(text(planned)).toContain(shared.whySecondClock));
    expect(text(planned)).not.toMatch(series);
  },
);
it("on an emergency switch the step draws no title of its own, and Check the time is a level-2 heading", async () => {
  const el = await mountPromotion(answering(deviceOnly), "emergency");
  await vi.waitFor(() => expect(button(el, "confirm-time")).not.toBeNull());
  expect(el.shadowRoot!.querySelector("h3")).toBeNull();
  expect(text(el)).not.toContain("Start the venue on this box");
  const heading = el.shadowRoot!.querySelector<HTMLElement>("[data-test=clock-heading]")!;
  expect(heading.tagName).toBe("H2");
  expect(heading.getAttribute("tabindex")).toBe("-1");
  expect([...el.shadowRoot!.querySelectorAll("h1, h2, h3, h4, h5, h6")]).toEqual([heading]);
});
it("on an emergency switch a refused check shows its refusal and Try again with no heading of its own", async () => {
  const el = await mountPromotion(
    vi.fn(async () => {
      throw { code: "password.throttled" };
    }),
    "emergency",
  );
  await vi.waitFor(() => expect(action(el)).toBe("Try again"));
  expect(el.shadowRoot!.querySelectorAll("h1, h2, h3, h4, h5, h6")).toHaveLength(0);
  const actions = el.shadowRoot!.querySelector("wt-form-actions") as HTMLElement & {
    error: string;
  };
  expect(actions.error).toBe(recoveryHourStrings.en.promotionThrottled);
});

it.each(["controlled", "emergency"] as const)(
  "promoting draws no master-key field (%s)",
  async (scenario) => {
    const el = await mountPromotion(
      vi.fn(async () => new Promise<never>(() => {})),
      scenario,
    );
    expect(el.shadowRoot!.querySelector("wt-master-key-input")).toBeNull();
  },
);
