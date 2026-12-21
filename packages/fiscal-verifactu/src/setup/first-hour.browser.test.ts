import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { applyTokens, LeaveController } from "@waitron/ui";
import type { InitialSetupActions } from "@waitron/module/src/setup-contract.js";
import { readRecoveryPackPdf } from "@waitron/recovery-pack/src/read-pack-pdf.js";
import { firstHourStrings } from "./first-hour.js";
import { FISCAL_SETUP } from "@waitron/fiscal-verifactu/setup";
const instant = Date.parse("2026-10-18T12:30:00Z");
const clock = {
  usable: ["box", "browser", "internet"].map((source) => ({
    source,
    lowerMs: instant,
    upperMs: instant,
  })),
  unavailable: [] as { source: string; result: "unavailable"; reason: string }[],
  secondClock: true,
  disagreement: false,
  releaseBlocked: false,
  rangeBlocked: false,
};
const context = {
  status: "claimed",
  environment: "production",
  venue: {
    legalName: "Olivo SL",
    country: "ES",
    taxId: "B12345674",
    seriesCode: "A",
    fullSeriesCode: "FF",
    correctiveSeriesCode: "R",
    name: "Olivo",
    city: "Madrid",
    fiscalTerritory: "ES-common",
    timeZone: "Europe/Madrid",
  },
};
const selected = {
  kind: "waitron-hour-setup",
  status: "selected",
  identity: "0CSQW",
  input: {
    allocation: {
      installationIdentity: "0CSQW",
      series: [
        { code: "A-0CSQW", purpose: "standard" },
        { code: "FF-0CSQW", purpose: "full" },
        { code: "R-0CSQW", purpose: "corrective" },
        { code: "RF-0CSQW", purpose: "full_corrective" },
      ],
    },
  },
};
const hosts: HTMLElement[] = [];
it("the public setup factory refuses a host without hour preparation", () => {
  const unexpected = async () => {
    throw new Error("legacy route invoked");
  };
  expect(() =>
    FISCAL_SETUP.create({
      locale: "en",
      request: context,
      api: {
        candidates: unexpected,
        request: unexpected,
        importInput: unexpected,
        enrol: unexpected,
        confirm: unexpected,
      },
    }),
  ).toThrowError(
    expect.objectContaining({
      code: "sif.allocation_invalid",
      params: { reason: "outside_confirmation_missing" },
    }),
  );
});
afterEach(() => {
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
});
async function mount(
  options: {
    decision?: typeof clock | (() => typeof clock);
    selectionFailed?: (error: unknown) => void;
    beforeSelection?: () => Promise<boolean>;
    select?: () => Promise<unknown>;
    preview?: unknown;
    locale?: "en" | "es" | "ca-ES" | "ca-ES-valencia";
    prepare?: (proposal: unknown) => Promise<unknown>;
    request?: typeof context;
    within?: HTMLElement;
  } = {},
) {
  const calls: { action: string; value?: unknown }[] = [];
  const preparation = async (proposal: unknown) => {
    calls.push({ action: "prepare", value: proposal });
    if (options.prepare) return options.prepare(proposal);
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") {
      const count = calls.filter(
        (c) => (c.value as { action?: string })?.action === "compare-clocks",
      ).length;
      const decision =
        typeof options.decision === "function" ? options.decision() : (options.decision ?? clock);
      return { id: `comparison-${count}`, clock: decision };
    }
    if (action === "selection") return options.preview ?? { status: "preview", identity: "0CSQW" };
    throw new Error("unexpected action");
  };
  const api = {
    preparation,
    beforeSelection: options.beforeSelection,
    selectionFailed: options.selectionFailed,
    async candidates(value: unknown) {
      calls.push({ action: "candidates", value });
      return options.select ? options.select() : selected;
    },
    async request(): Promise<unknown> {
      calls.push({ action: "request" });
      return null;
    },
    async importInput(value: unknown) {
      calls.push({ action: "input", value });
    },
    async enrol() {
      throw new Error("no enrolment in hour setup");
    },
    async confirm() {
      throw new Error("no activation before PDF");
    },
  } satisfies InitialSetupActions & { preparation: typeof preparation };
  const host = document.createElement("main");
  applyTokens(host);
  (options.within ?? document.body).append(host);
  hosts.push(options.within ?? host);
  const parent = FISCAL_SETUP.create({
    locale: options.locale ?? "en",
    request: options.request ?? structuredClone(context),
    api,
  }) as LitElement;
  host.append(parent);
  await parent.updateComplete;
  const el = parent.shadowRoot!.querySelector<LitElement>("vf-first-setup-hour");
  expect(el, "the actual fiscal factory mounts hour setup").not.toBeNull();
  await el!.updateComplete;
  return {
    el: el!,
    parent,
    calls,
    host,
    api: api as InitialSetupActions & {
      stageNodeKey?: () => Promise<unknown>;
      registerRecoveryDocument?: (value: unknown) => Promise<void>;
      confirmRecoveryDocument?: (value: unknown) => Promise<void>;
    },
  };
}
function size(el: LitElement, token: string) {
  const probe = document.createElement("span");
  probe.style.fontSize = `var(${token})`;
  el.shadowRoot!.append(probe);
  const value = getComputedStyle(probe).fontSize;
  probe.remove();
  return value;
}
const button = (el: LitElement, name: string) =>
  el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`[data-test="${name}"]`)!;
/** A part of the step's master key box: its key, name, buttons and what they say. */
const keyPart = (el: LitElement, name: string) =>
  el
    .shadowRoot!.querySelector("wt-master-key-box")
    ?.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(`[data-test=${name}]`) ?? null;
/** The pack is drawn for real, which can take seconds on a loaded machine. */
const PACK_DRAWN = { timeout: 10_000 };
/** Records the files the step hands to the browser to save, and the tabs it opens. */
function captureDownloads() {
  const downloads: { href: string; name: string }[] = [];
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    downloads.push({ href: this.href, name: this.download });
  });
  const opened = vi.spyOn(window, "open").mockImplementation(() => ({}) as Window);
  return { downloads, opened };
}
async function ready(el: LitElement) {
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull());
  const input = el.shadowRoot!.querySelector<HTMLInputElement>(
    'input[name="setup-details-confirmed"]',
  )!;
  expect(input).not.toBeNull();
  await userEvent.click(input);
  await el.updateComplete;
}
/** The page's one button's words, or undefined when it draws none. */
const action = (el: LitElement) =>
  el.shadowRoot!.querySelector("[data-test=compare]")?.textContent?.trim();
const clockDialog = (el: LitElement) => el.shadowRoot!.querySelector("wt-box-time-dialog");
const clockRoot = (el: LitElement) =>
  clockDialog(el)?.open ? clockDialog(el)?.shadowRoot : undefined;
const clockButton = (el: LitElement, choice: string) =>
  clockRoot(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-box-time=${choice}]`);
async function pressClock(el: LitElement, choice: string) {
  await vi.waitFor(() => expect(clockButton(el, choice)?.disabled).toBe(false));
  await userEvent.click(clockButton(el, choice)!);
}
async function recheckClocks(el: LitElement) {
  await pressClock(el, "both-wrong");
  await pressClock(el, "check-again");
}
async function proceed(el: LitElement) {
  await vi.waitFor(() => {
    if (clockDialog(el)?.open) expect(clockButton(el, "yes")?.disabled).toBe(false);
    else {
      expect(["Proceed", "Continuar"]).toContain(action(el));
      expect(button(el, "compare").disabled).toBe(false);
    }
  });
  await userEvent.click(clockButton(el, "yes") ?? button(el, "compare"));
  await el.updateComplete;
}
const text = (el: LitElement) =>
  `${el.shadowRoot!.textContent} ${clockRoot(el)?.textContent ?? ""}`.replace(/\s+/g, " ");
const remaining = (el: LitElement) =>
  el.shadowRoot!.querySelector("[data-test=remaining]")?.textContent?.trim();
const actionsOf = (calls: { action: string; value?: unknown }[]) =>
  calls.map((c) => (c.action === "prepare" ? (c.value as { action: string }).action : c.action));
const WHY_WAIT = "Waiting to confirm this box's time before the venue starts.";
const NOTHING_TO_DO = "Nothing to do; keep this page open.";
const WHY_SECOND =
  "Before the venue starts here, the box checks its time over the internet, or you confirm it against this device's time.";
const ON_BOX = "This screen is on the box itself, so it does not count.";
const SETUP_DO =
  "Let the box keep its time over the internet, or open this page on a phone or till on the venue's network and enter the setup password.";
const SETUP_ENDS =
  "It carries on by itself once the box keeps its time over the internet, or on the phone if you carry on there.";
const WHY_REFUSED = "No invoice series is created without a confirmed time";
const DIFFER = "Which is correct:";
const BOX_READING = "The box's clock says the current date and time is:";
const DEVICE_READING = "This device's clock says the current date and time is:";
const fakeClock = () =>
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
class LeaveShell extends LitElement {
  readonly leave = new LeaveController(this);
  override render() {
    return html`<slot></slot>`;
  }
}
customElements.define("first-hour-leave-shell", LeaveShell);
it("counts the reviewed tick as an unsaved change, and unticking it as none", async () => {
  const shell = document.createElement("first-hour-leave-shell") as LeaveShell;
  document.body.append(shell);
  await shell.updateComplete;
  const { el } = await mount({ within: shell, decision: noSecondClock });
  expect(shell.leave.coordinator.isDirty([el])).toBe(false);
  await ready(el);
  expect(shell.leave.coordinator.isDirty([el])).toBe(true);
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLInputElement>('input[name="setup-details-confirmed"]')!,
  );
  await el.updateComplete;
  expect(shell.leave.coordinator.isDirty([el])).toBe(false);
});
it("automatically compares clocks and shows combined country, place and zone, with no clock time, before selection", async () => {
  const { el, calls } = await mount();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull());
  expect(el.shadowRoot!.textContent).toContain("Spain");
  expect(el.shadowRoot!.textContent).toContain("Production");
  expect(el.shadowRoot!.textContent).toContain("Madrid");
  expect(el.shadowRoot!.textContent).toContain("Central European Time");
  expect(el.shadowRoot!.textContent).not.toContain("14:30");
  const heading = el.shadowRoot!.querySelector("h2");
  expect(heading?.textContent).toBe("Check this venue");
  expect(getComputedStyle(heading!).fontSize).toBe(size(el, "--wt-font-size-lg"));
  expect(el.shadowRoot!.querySelector("wt-disclosure")).toBeNull();
  expect(calls[0]).toEqual({ action: "prepare", value: { action: "clock-challenge" } });
  expect(calls[1]).toMatchObject({
    action: "prepare",
    value: {
      action: "compare-clocks",
      browser: { challengeId: "challenge", instantMs: expect.any(Number) },
    },
  });
  expect(calls.some((c) => c.action === "candidates")).toBe(false);
  expect(el.shadowRoot!.querySelector("wt-file-input, wt-textarea")).toBeNull();
});
it("shows Canary local time rather than the browser or Madrid zone", async () => {
  const request = structuredClone(context);
  request.venue = {
    ...request.venue,
    city: "Las Palmas",
    fiscalTerritory: "ES-canary",
    timeZone: "Atlantic/Canary",
  };
  const { el } = await mount({ request, decision: { ...clock, disagreement: true } });
  await ready(el);
  expect(el.shadowRoot!.textContent).toContain("Las Palmas");
  expect(el.shadowRoot!.textContent).toContain("Western European Time");
  await proceed(el);
  await vi.waitFor(() => expect(clockDialog(el)?.open).toBe(true));
  expect(detailRows(el, "clock-times")).toEqual([
    [BOX_READING, "18 Oct 2026 13:30:00"],
    [DEVICE_READING, "18 Oct 2026 13:30:00"],
  ]);
});
it("requires the scope confirmation then imports only selected server input", async () => {
  const { el, calls } = await mount();
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull());
  expect(el.shadowRoot!.querySelector('input[name="taxpayer-hour"]')).toBeNull();
  await ready(el);
  await proceed(el);
  await vi.waitFor(() =>
    expect(calls.filter((c) => c.action === "input")).toEqual([
      { action: "input", value: selected.input },
    ]),
  );
  expect(calls.filter((c) => c.action === "candidates")).toEqual([
    { action: "candidates", value: { comparisonId: "comparison-2" } },
  ]);
  for (const code of ["A-0CSQW", "FF-0CSQW", "R-0CSQW", "RF-0CSQW"])
    expect(el.shadowRoot!.textContent).not.toContain(code);
  expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull();
  const chosen = el.shadowRoot!.querySelector("[data-test=selected-hour] h2");
  expect(chosen).not.toBeNull();
  expect(getComputedStyle(chosen!).fontSize).toBe(size(el, "--wt-font-size-lg"));
});
it("asks no last-hour question and offers no clock confirmation while the internet time service vouches for the clock", async () => {
  const { el } = await mount();
  await ready(el);
  expect(el.shadowRoot!.querySelectorAll('input[type="radio"]')).toHaveLength(0);
  expect(el.shadowRoot!.querySelector("fieldset")).toBeNull();
  expect(el.shadowRoot!.querySelector('[name="setup-clock-confirmed"]')).toBeNull();
  expect(text(el)).not.toContain("UTC hour");
  expect(el.shadowRoot!.querySelector("[data-test=clock-confirm]")).toBeNull();
});
it("keeps the server wait and never imports or locally completes it", async () => {
  const { el, calls } = await mount({
    select: async () => ({
      status: "waiting",
      targetMs: instant + 1800000,
      remainingMs: 1800000,
    }),
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=hour-wait]")).not.toBeNull(),
  );
  expect(calls.some((c) => c.action === "input")).toBe(false);
  expect(text(el)).toContain("30:00");
});
it.each(["releaseBlocked", "rangeBlocked"] as const)(
  "keeps %s selection blocked",
  async (reason) => {
    const { el, calls } = await mount({ decision: { ...clock, [reason]: true } });
    await ready(el);
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
  },
);
it("explains a waiting setup with a countdown that goes back to the server at zero", async () => {
  const answers: unknown[] = [
    { status: "waiting", targetMs: instant + 84_000, remainingMs: 84_000 },
    selected,
  ];
  const { el, calls } = await mount({ select: async () => answers.shift() });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(remaining(el)).toBeDefined());
    vi.advanceTimersByTime(0);
    await el.updateComplete;
    expect(text(el)).toContain(WHY_WAIT);
    expect(text(el)).toContain(NOTHING_TO_DO);
    expect(text(el)).toContain("Continues in 1:24");
    const timer = el.shadowRoot!.querySelector("[data-test=remaining]")!;
    expect(timer.closest("[role=timer]")).not.toBeNull();
    vi.advanceTimersByTime(1_000);
    await el.updateComplete;
    expect(remaining(el)).toBe("1:23");
    vi.advanceTimersByTime(83_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2));
    const sequence = actionsOf(calls);
    const first = sequence.indexOf("candidates"),
      second = sequence.lastIndexOf("candidates");
    expect(sequence.slice(first + 1, second)).toEqual(["clock-challenge", "compare-clocks"]);
    expect(calls.filter((c) => c.action === "candidates").map((c) => c.value)).toEqual([
      { comparisonId: "comparison-2" },
      { comparisonId: "comparison-3" },
    ]);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
    expect(calls.filter((c) => c.action === "input")).toEqual([
      { action: "input", value: selected.input },
    ]);
  } finally {
    vi.useRealTimers();
  }
});
it("a countdown reaching zero imports nothing the server did not select", async () => {
  const answers: unknown[] = [
    { status: "waiting", targetMs: instant + 1_000, remainingMs: 1_000 },
    { status: "waiting", targetMs: instant + 31_000, remainingMs: 30_000 },
  ];
  const { el, calls } = await mount({ select: async () => answers.shift() });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(remaining(el)).toBe("0:01"));
    vi.advanceTimersByTime(1_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2));
    await vi.waitFor(() => expect(remaining(el)).toBeDefined());
    vi.advanceTimersByTime(0);
    await el.updateComplete;
    expect(remaining(el)).toBe("0:30");
    expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
    expect(calls.filter((c) => c.action === "input")).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
it("a reload during a wait shows the box's time left", async () => {
  fakeClock();
  try {
    const { el, calls } = await mount({
      preview: { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 },
    });
    await vi.waitFor(() => expect(remaining(el)).toBeDefined());
    vi.advanceTimersByTime(0);
    await el.updateComplete;
    expect(remaining(el)).toBe("1:01");
    expect(text(el)).toContain(WHY_WAIT);
    expect(actionsOf(calls)).toEqual(["clock-challenge", "compare-clocks", "selection"]);
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
const detailsTick = (el: LitElement) =>
  el.shadowRoot!.querySelector<HTMLInputElement>('input[name="setup-details-confirmed"]')!;
it("a reload during the box's wait makes the series by itself at zero, with no press or tick", async () => {
  fakeClock();
  try {
    const { el, calls } = await mount({
      preview: { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 },
    });
    await vi.waitFor(() => expect(remaining(el)).toBeDefined());
    vi.advanceTimersByTime(0);
    await el.updateComplete;
    expect(remaining(el)).toBe("1:01");
    expect(text(el)).toContain(NOTHING_TO_DO);
    expect(detailsTick(el).checked).toBe(false);
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
    vi.advanceTimersByTime(61_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
    const sent = calls.length;
    vi.advanceTimersByTime(120_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls).toHaveLength(sent);
  } finally {
    vi.useRealTimers();
  }
});
function reloadedDuringWait(decision: () => typeof clock) {
  let previews = 0;
  return async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") return { id: "comparison", clock: decision() };
    if (action === "selection")
      return ++previews === 1
        ? { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 }
        : { status: "preview", identity: "0CSQW" };
    throw new Error("unexpected action");
  };
}
it("a reload's wait whose second clock is missing at zero makes the series by itself once a clock answers", async () => {
  let decision = clock;
  fakeClock();
  try {
    const { el, calls } = await mount({ prepare: reloadedDuringWait(() => decision) });
    await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
    decision = noSecondClock;
    vi.advanceTimersByTime(61_000);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    expect(text(el)).toContain(SETUP_ENDS);
    expect(action(el)).toBeUndefined();
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
    decision = clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
    expect(detailsTick(el)).toBeNull();
    expect(calls.filter((c) => c.action === "input")).toEqual([
      { action: "input", value: selected.input },
    ]);
  } finally {
    vi.useRealTimers();
  }
});
it("a reload's wait that stops at zero on clocks that differ needs the tick and Proceed, even after Compare the clocks again waits for a second clock", async () => {
  let decision: typeof clock = clock;
  fakeClock();
  try {
    const { el, calls } = await mount({ prepare: reloadedDuringWait(() => decision) });
    await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
    decision = { ...clock, disagreement: true };
    vi.advanceTimersByTime(61_000);
    await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
    decision = noSecondClock;
    await recheckClocks(el);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    await vi.waitFor(() => expect(action(el)).toBe("Proceed"));
    decision = clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() =>
      expect(actionsOf(calls).filter((a) => a === "compare-clocks")).toHaveLength(4),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
    expect(action(el)).toBe("Proceed");
    expect(button(el, "compare").disabled).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
it("a reload's wait that the box answers at zero with a fresh wait makes the series by itself at that wait's zero", async () => {
  const answers: unknown[] = [
    { status: "waiting", targetMs: instant + 151_000, remainingMs: 90_000 },
    selected,
  ];
  fakeClock();
  try {
    const { el, calls } = await mount({
      prepare: reloadedDuringWait(() => clock),
      select: async () => answers.shift(),
    });
    await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
    vi.advanceTimersByTime(61_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
    await vi.waitFor(() => expect(remaining(el)).toBe("1:30"));
    expect(action(el)).toBeUndefined();
    vi.advanceTimersByTime(90_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
    expect(detailsTick(el)).toBeNull();
    expect(calls.filter((c) => c.action === "input")).toEqual([
      { action: "input", value: selected.input },
    ]);
  } finally {
    vi.useRealTimers();
  }
});
it("a reload's wait ends for good once the tick changes, so nothing more is asked without Proceed", async () => {
  const compares = (calls: { action: string; value?: unknown }[]) =>
    actionsOf(calls).filter((a) => a === "compare-clocks").length;
  fakeClock();
  try {
    const { el, calls } = await mount({ prepare: reloadedDuringWait(() => clock) });
    await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
    await userEvent.click(detailsTick(el));
    await el.updateComplete;
    expect(remaining(el)).toBeUndefined();
    await userEvent.click(detailsTick(el));
    await el.updateComplete;
    expect(detailsTick(el).checked).toBe(false);
    vi.advanceTimersByTime(61_000 + 61_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(compares(calls)).toBe(1);
    expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
    expect(action(el)).toBe("Proceed");
    expect(button(el, "compare").disabled).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
it("a reload's wait ends when the page is taken off the screen", async () => {
  let hold: Promise<void> | undefined;
  const prepare = async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "compare-clocks") {
      if (hold) await hold;
      return { id: "comparison", clock };
    }
    if (action === "selection")
      return { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 };
    throw new Error("unexpected action");
  };
  const compares = (calls: { action: string; value?: unknown }[]) =>
    actionsOf(calls).filter((a) => a === "compare-clocks").length;
  fakeClock();
  try {
    const { el, calls, host } = await mount({ prepare });
    await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
    let release!: () => void;
    hold = new Promise((resolve) => {
      release = resolve;
    });
    vi.advanceTimersByTime(61_000);
    await vi.waitFor(() => expect(compares(calls)).toBe(2));
    host.remove();
    hold = undefined;
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    document.body.append(host);
    await el.updateComplete;
    expect(remaining(el)).toBeUndefined();
    vi.advanceTimersByTime(61_000 + 61_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(compares(calls)).toBe(2);
    expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
    expect(detailsTick(el).checked).toBe(false);
    expect(action(el)).toBe("Proceed");
    expect(button(el, "compare").disabled).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
it("a recorded wait the load's preview shows only after the tick changed does not carry on by itself", async () => {
  let decision: typeof clock = noSecondClock;
  fakeClock();
  try {
    const { el, calls } = await mount({
      decision: () => decision,
      preview: { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 },
    });
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    await userEvent.click(detailsTick(el));
    await el.updateComplete;
    decision = clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
    vi.advanceTimersByTime(200_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls.filter((c) => c.action === "candidates" || c.action === "request")).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
it("with the clocks agreeing, ticking the details and pressing Proceed makes the series", async () => {
  fakeClock();
  try {
    const { el, calls } = await mount();
    await ready(el);
    await proceed(el);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
    expect(calls.filter((c) => c.action === "candidates")).toEqual([
      { action: "candidates", value: { comparisonId: "comparison-2" } },
    ]);
  } finally {
    vi.useRealTimers();
  }
});
it("without the tick nothing asks for the series", async () => {
  fakeClock();
  try {
    const { el, calls } = await mount({ preview: { status: "preview", identity: "0CSQW" } });
    await vi.waitFor(() =>
      expect(actionsOf(calls)).toEqual(["clock-challenge", "compare-clocks", "selection"]),
    );
    vi.advanceTimersByTime(200_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls.filter((c) => c.action === "candidates" || c.action === "request")).toEqual([]);
  } finally {
    vi.useRealTimers();
  }
});
it("with the tick and the clocks agreeing, nothing asks for the series until Proceed", async () => {
  fakeClock();
  try {
    const { el, calls } = await mount();
    await ready(el);
    vi.advanceTimersByTime(200_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls.filter((c) => c.action === "candidates" || c.action === "request")).toEqual([]);
    expect(actionsOf(calls)).toEqual(["clock-challenge", "compare-clocks", "selection"]);
    await proceed(el);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
  } finally {
    vi.useRealTimers();
  }
});
it.each(Object.entries(firstHourStrings))(
  "%s keeps invoice series out of first setup messages",
  (_, words) => {
    expect(Object.values(words).join(" ")).not.toMatch(/s[eè]rie/i);
  },
);
it.each(["en", "es"] as const)(
  "%s: no line says Waitron will start the series, before Proceed or during the wait after it",
  async (locale) => {
    const answers: unknown[] = [
      { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 },
      selected,
    ];
    fakeClock();
    try {
      const { el } = await mount({ locale, select: async () => answers.shift() });
      await ready(el);
      expect(text(el)).not.toMatch(/s[eè]rie/i);
      await proceed(el);
      await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
      expect(text(el)).not.toMatch(/s[eè]rie/i);
    } finally {
      vi.useRealTimers();
    }
  },
);
it("Proceed is quiet and disabled until the details are ticked", async () => {
  const { el } = await mount();
  await vi.waitFor(() => expect(action(el)).toBe("Proceed"));
  expect(quiet(el)).toEqual({ disabled: true, variant: "secondary" });
  await userEvent.click(detailsTick(el));
  await el.updateComplete;
  expect(quiet(el)).toEqual({ disabled: false, variant: "primary" });
});
it("taking the tick away during the box's wait stops the page, and ticking again asks nothing until Proceed", async () => {
  const answers: unknown[] = [
    { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 },
    selected,
  ];
  fakeClock();
  try {
    const { el, calls } = await mount({ select: async () => answers.shift() });
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
    await userEvent.click(detailsTick(el));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    vi.advanceTimersByTime(120_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
    await userEvent.click(detailsTick(el));
    await el.updateComplete;
    vi.advanceTimersByTime(120_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
    await proceed(el);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
  } finally {
    vi.useRealTimers();
  }
});
it("with no second clock on load it explains itself before the tick, and makes the series once Proceed is pressed and a clock answers", async () => {
  let decision = {
    ...clock,
    usable: clock.usable.filter((r) => r.source === "box"),
    unavailable: [
      { source: "browser", result: "unavailable" as const, reason: "same_machine" },
      { source: "internet", result: "unavailable" as const, reason: "offline" },
    ],
    secondClock: false,
  };
  fakeClock();
  try {
    const { el, calls } = await mount({ decision: () => decision });
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    expect(text(el)).toContain(WHY_SECOND);
    expect(text(el)).not.toContain(SETUP_ENDS);
    expect(detailsTick(el).checked).toBe(false);
    await ready(el);
    expect(text(el)).toContain(SETUP_DO);
    expect(text(el)).not.toContain(SETUP_ENDS);
    await proceed(el);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_ENDS));
    expect(text(el)).toContain(SETUP_DO);
    expect(action(el)).toBeUndefined();
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
    decision = { ...clock };
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
  } finally {
    vi.useRealTimers();
  }
});
it("shows no countdown before the tick when no wait is recorded", async () => {
  const { el, calls } = await mount();
  await vi.waitFor(() =>
    expect(actionsOf(calls)).toEqual(["clock-challenge", "compare-clocks", "selection"]),
  );
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=hour-wait]")).toBeNull();
});
it("with no second clock it explains itself and carries on when the internet arrives", async () => {
  let decision = {
    ...clock,
    usable: clock.usable.filter((r) => r.source === "box"),
    unavailable: [
      { source: "browser", result: "unavailable" as const, reason: "same_machine" },
      { source: "internet", result: "unavailable" as const, reason: "offline" },
    ],
    secondClock: false,
  };
  const { el, calls } = await mount({ decision: () => decision });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    expect(text(el)).toContain(WHY_SECOND);
    expect(text(el)).toContain(ON_BOX);
    expect(text(el)).toContain(SETUP_ENDS);
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
    decision = { ...clock };
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
  } finally {
    vi.useRealTimers();
  }
});
it("a phone with no second clock does not say it is the box", async () => {
  const decision = {
    ...clock,
    usable: clock.usable.filter((r) => r.source === "box"),
    unavailable: [
      { source: "browser", result: "unavailable" as const, reason: "challenge" },
      { source: "internet", result: "unavailable" as const, reason: "offline" },
    ],
    secondClock: false,
  };
  const { el } = await mount({ decision });
  await ready(el);
  await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
  expect(text(el)).toContain(WHY_SECOND);
  expect(text(el)).not.toContain(ON_BOX);
});
it("a disagreement shows both readings without a countdown and waits for Check again", async () => {
  const decision = {
    ...clock,
    usable: [
      { source: "box", lowerMs: instant, upperMs: instant },
      { source: "browser", lowerMs: instant + 45_000, upperMs: instant + 45_000 },
    ],
    unavailable: [{ source: "internet", result: "unavailable" as const, reason: "offline" }],
    disagreement: true,
  };
  const { el, calls } = await mount({ decision });
  fakeClock();
  try {
    await ready(el);
    expect(text(el)).not.toContain(DIFFER);
    await proceed(el);
    await vi.waitFor(() => expect(clockDialog(el)?.open).toBe(true));
    expect(el.shadowRoot!.querySelector("[data-test=clock-refused]")).toBeNull();
    expect(text(el)).not.toContain(WHY_REFUSED);
    expect(text(el)).not.toMatch(/ask for help/);
    expect(detailRows(el, "clock-times")).toEqual([
      [BOX_READING, "18 Oct 2026 14:30:00"],
      [DEVICE_READING, "18 Oct 2026 14:30:45"],
    ]);
    expect(text(el)).not.toContain(new Date(instant).toISOString());
    expect(text(el)).not.toContain(new Date(instant + 45_000).toISOString());
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
    const before = calls.length;
    vi.advanceTimersByTime(60_000);
    await el.updateComplete;
    expect(calls).toHaveLength(before);
    await recheckClocks(el);
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(before));
    expect(actionsOf(calls.slice(before))).toEqual(
      expect.arrayContaining(["clock-challenge", "compare-clocks"]),
    );
  } finally {
    vi.useRealTimers();
  }
});
it("a later minute allowed from beyond the date range is explained without a time", async () => {
  const { el } = await mount({
    select: async () => {
      throw {
        code: "sif.allocation_invalid",
        params: { reason: "minute_not_later", allowedFromMs: 8_640_000_000_060_000 },
      };
    },
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=minute-not-later]")?.textContent?.trim()).toBe(
      "The venue cannot start yet: this box's time is earlier than a time this venue has already used.",
    ),
  );
});
it("a later minute in use is explained and does not count down", async () => {
  const allowedFromMs = Date.parse("2026-10-18T20:04:00Z");
  const { el, calls } = await mount({
    select: async () => {
      throw {
        code: "sif.allocation_invalid",
        params: { reason: "minute_not_later", allowedFromMs },
      };
    },
  });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() =>
      expect(text(el)).toContain(
        "The venue cannot start yet: this box's time is earlier than a time this venue has already used.",
      ),
    );
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    vi.advanceTimersByTime(60_000);
    await el.updateComplete;
    expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
  } finally {
    vi.useRealTimers();
  }
});
it("a minute in use shows one countdown, checks again quietly and keeps saying why", async () => {
  const answers: (() => unknown)[] = [
    () => {
      throw {
        code: "sif.allocation_invalid",
        params: {
          reason: "minute_in_use",
          allowedFromMs: instant + 180_000,
          remainingMs: 180_000,
          recheckInMs: 30_000,
        },
      };
    },
    () => ({ status: "waiting", targetMs: instant + 180_000, remainingMs: 150_000 }),
  ];
  const { el, calls } = await mount({ select: async () => answers.shift()!() });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    const taken = () =>
      el
        .shadowRoot!.querySelector("[data-test=minute-taken]")
        ?.textContent?.replace(/\s+/g, " ")
        .trim();
    await vi.waitFor(() =>
      expect(taken()).toBe(
        "This box must wait a moment before the venue can start. It carries on by itself when the countdown ends.",
      ),
    );
    expect(remaining(el)).toBe("03:00");
    expect(text(el)).toContain("Continues in 03:00");
    vi.advanceTimersByTime(30_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2));
    await el.updateComplete;
    expect(taken()).toBe(
      "This box must wait a moment before the venue can start. It carries on by itself when the countdown ends.",
    );
    expect(remaining(el)).toBe("02:30");
    expect(el.shadowRoot!.querySelector("[data-test=minute-in-use]")).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});
it("a lost re-check during a taken minute keeps counting and checks again", async () => {
  const answers: (() => unknown)[] = [
    () => {
      throw {
        code: "sif.allocation_invalid",
        params: {
          reason: "minute_in_use",
          allowedFromMs: instant + 180_000,
          remainingMs: 180_000,
          recheckInMs: 30_000,
        },
      };
    },
    () => {
      throw new TypeError("Failed to fetch");
    },
    () => ({ status: "waiting", targetMs: instant + 180_000, remainingMs: 135_000 }),
  ];
  const { el, calls } = await mount({ select: async () => answers.shift()!() });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(remaining(el)).toBe("03:00"));
    vi.advanceTimersByTime(30_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2));
    vi.advanceTimersByTime(1_000);
    await el.updateComplete;
    expect(remaining(el)).toBe("02:29");
    expect(text(el)).toContain(
      "This box must wait a moment before the venue can start. It carries on by itself when the countdown ends.",
    );
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
      "false",
    );
    vi.advanceTimersByTime(14_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(3));
    await el.updateComplete;
    expect(remaining(el)).toBe("02:15");
    expect(text(el)).toContain(
      "This box must wait a moment before the venue can start. It carries on by itself when the countdown ends.",
    );
  } finally {
    vi.useRealTimers();
  }
});
it("an answer it cannot read during a taken minute shows the failure", async () => {
  const answers: (() => unknown)[] = [
    () => {
      throw {
        code: "sif.allocation_invalid",
        params: {
          reason: "minute_in_use",
          allowedFromMs: instant + 180_000,
          remainingMs: 180_000,
          recheckInMs: 30_000,
        },
      };
    },
    () => ({ status: "waiting", targetMs: "soon", remainingMs: 150_000 }),
  ];
  const { el, calls } = await mount({ select: async () => answers.shift()!() });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(remaining(el)).toBe("03:00"));
    vi.advanceTimersByTime(30_000);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
        "true",
      ),
    );
    expect(remaining(el)).toBeUndefined();
    vi.advanceTimersByTime(60_000);
    expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2);
  } finally {
    vi.useRealTimers();
  }
});
it("ignores a late selection after the public context is replaced", async () => {
  let release!: (value: unknown) => void;
  const { el, calls, parent } = await mount({
    select: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  (parent as LitElement & { context: unknown }).context = {
    ...context,
    venue: { ...context.venue, taxId: "B87654321" },
  };
  await parent.updateComplete;
  release(selected);
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(calls.some((c) => c.action === "input")).toBe(false);
});
it("allows retry after a request refusal", async () => {
  let attempts = 0;
  const { el, calls } = await mount({
    select: async () => {
      if (++attempts === 1) throw { code: "setup.attempt_conflict" };
      return selected;
    },
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
      "true",
    ),
  );
  expect(button(el, "compare").disabled).toBe(false);
  await userEvent.click(button(el, "compare"));
  await vi.waitFor(() => expect(calls.some((c) => c.action === "input")).toBe(true));
});
it("keeps one real key-only PDF for download and print, then grants Review only after explicit kept", async () => {
  const { el, calls, api } = await mount();
  const deliveries: unknown[] = [],
    kept: unknown[] = [];
  api.stageNodeKey = async () => ({
    stage: { stageId: "stage", nodeId: "node", name: "Olivo key" },
    masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
    masterKeyName: "2026-11-23 · QZJV",
  });
  api.registerRecoveryDocument = async (value) => {
    deliveries.push(value);
  };
  api.confirmRecoveryDocument = async (value) => {
    kept.push(value);
  };
  await ready(el);
  await proceed(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
  );
  const { downloads, opened } = captureDownloads();
  await userEvent.click(button(el, "prepare-pdf"));
  await vi.waitFor(() => expect(keyPart(el, "download")).not.toBeNull(), PACK_DRAWN);
  expect(downloads).toHaveLength(0);
  await userEvent.click(keyPart(el, "download")!);
  expect(downloads).toHaveLength(1);
  await userEvent.click(keyPart(el, "print")!);
  expect(opened).toHaveBeenCalledWith(downloads[0]!.href, "_blank");
  const bytes = new Uint8Array(await (await fetch(downloads[0]!.href)).arrayBuffer());
  expect(new TextDecoder().decode(bytes.subarray(0, 5))).toBe("%PDF-");
  const file = await readRecoveryPackPdf(bytes);
  expect(file).not.toHaveProperty("serverKey");
  expect(file).not.toHaveProperty("serverKeyName");
  expect([file.masterKey, file.masterKeyName]).toEqual([
    "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
    "2026-11-23 · QZJV",
  ]);
  expect(JSON.stringify(Object.entries(sessionStorage))).not.toContain(
    "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
  );
  expect(JSON.stringify(Object.entries(localStorage))).not.toContain(
    "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
  );
  expect(JSON.stringify(deliveries)).not.toContain("88DP 74BA YPVB RRM5 XFV2 WPQY B5M5");
  expect(deliveries).toEqual([
    {
      stageId: "stage",
      inputDigest: "db52d3f458452c6372a9516b6fb2a6bdae1317b71ad1b0c1fc3ad7a5b271445f",
      bindingDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
      documentDigest: expect.stringMatching(/^[a-f0-9]{64}$/),
      statement: {
        kind: "waitron-recovery-document",
        version: 1,
        scope: { taxpayerNif: "B12345674", environment: "production", softwareId: "W1" },
        taxpayerName: "Olivo SL",
        venueName: "Olivo",
        createdAt: expect.any(String),
        nodeKey: { nodeId: "node", name: "Olivo key" },
      },
    },
  ]);
  expect(kept).toEqual([]);
  expect(el.shadowRoot!.querySelector('input[name="setup-pdf-kept"]')).toBeNull();
  await userEvent.click(button(el, "kept"));
  await vi.waitFor(() => expect(kept).toHaveLength(1));
  expect(kept[0]).toEqual({ ...(deliveries[0] as object), statement: undefined });
  expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
  expect(el.shadowRoot!.textContent).not.toContain("88DP 74BA YPVB RRM5 XFV2 WPQY B5M5");
});
it.each([
  ["en", "Recovery pack", "Show the master key", "Download", "Recovery pack confirmed."],
  [
    "es",
    "Paquete de recuperación",
    "Mostrar la clave maestra",
    "Descargar",
    "Paquete de recuperación confirmado.",
  ],
] as const)(
  "names the %s step's download a recovery pack and never calls the master key a recovery key",
  async (locale, next, show, download, complete) => {
    const { downloads } = captureDownloads();
    const { el, api } = await mount({ locale });
    api.stageNodeKey = async () => ({
      stage: { stageId: "stage", nodeId: "node", name: "Olivo key" },
      masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
      masterKeyName: "2026-11-23 · QZJV",
    });
    api.reissueNodeKey = api.stageNodeKey;
    api.registerRecoveryDocument = async () => {};
    api.confirmRecoveryDocument = async () => {};
    await ready(el);
    await proceed(el);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
    expect(el.shadowRoot!.textContent).toContain(next);
    expect(button(el, "prepare-pdf").textContent!.trim()).toBe(show);
    await userEvent.click(button(el, "prepare-pdf"));
    await vi.waitFor(() => expect(keyPart(el, "download")).not.toBeNull(), PACK_DRAWN);
    expect(keyPart(el, "download")!.textContent!.trim()).toBe(download);
    await userEvent.click(keyPart(el, "download")!);
    expect(downloads.map((d) => d.name)).toEqual(["waitron-recovery-pack-1.pdf"]);
    expect(el.shadowRoot!.querySelector('input[name="setup-pdf-kept"]')).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=replace-key]")).toBeNull();
    await userEvent.click(button(el, "kept"));
    await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain(complete));
    expect(el.shadowRoot!.textContent).not.toMatch(/recovery key|clave de recuperación/i);
  },
);

it("continues a frozen hour through its public request without selecting another", async () => {
  const { el, calls, api } = await mount({ request: { ...context, status: "consumption-intent" } });
  api.request = async () => {
    calls.push({ action: "request" });
    return selected;
  };
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull());
  await userEvent.click(
    el.shadowRoot!.querySelector<HTMLInputElement>('input[name="setup-details-confirmed"]')!,
  );
  await proceed(el);
  await vi.waitFor(() => expect(calls.some((c) => c.action === "input")).toBe(true));
  expect(calls.filter((c) => c.action === "request")).toHaveLength(1);
  expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
});
it.each([null, [], { id: 1 }])(
  "refuses malformed challenge %j before comparison or hour selection",
  async (challenge) => {
    const { el, calls } = await mount({ prepare: async () => challenge });
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
        "true",
      ),
    );
    expect(el.shadowRoot!.querySelector("[data-clock=read]")).toBeNull();
    expect(calls.map((call) => call.value)).toEqual([{ action: "clock-challenge" }]);
  },
);

it.each([
  null,
  { id: 1, clock },
  { id: "comparison", clock: null },
  { id: "comparison", clock: { ...clock, usable: {} } },
  { id: "comparison", clock: { ...clock, unavailable: {} } },
])("refuses malformed comparison %j before hour selection", async (compared) => {
  const { el, calls } = await mount({
    prepare: async (proposal) =>
      (proposal as { action: string }).action === "clock-challenge"
        ? { id: "challenge" }
        : compared,
  });
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
      "true",
    ),
  );
  expect(el.shadowRoot!.querySelector("[data-clock=read]")).toBeNull();
  expect(calls.some((call) => call.action === "candidates" || call.action === "input")).toBe(false);
});

it.each([
  null,
  { status: "other" },
  { ...selected, kind: "legacy" },
  { ...selected, identity: "S000001" },
  { ...selected, input: null },
  { ...selected, input: { allocation: [] } },
  { ...selected, input: { allocation: { installationIdentity: "0CSSR", series: [] } } },
  { ...selected, input: { allocation: { installationIdentity: "0CSQW", series: {} } } },
  { ...selected, input: { allocation: { installationIdentity: "0CSQW", series: [null] } } },
  {
    ...selected,
    input: {
      allocation: { installationIdentity: "0CSQW", series: [{ code: "", purpose: "full" }] },
    },
  },
  {
    ...selected,
    input: { allocation: { installationIdentity: "0CSQW", series: [{ purpose: "full" }] } },
  },
  {
    ...selected,
    input: { allocation: { installationIdentity: "0CSQW", series: [{ code: "A-0CSQW" }] } },
  },
  {
    ...selected,
    input: {
      allocation: { installationIdentity: "0CSQW", series: [{ code: "A-0CSQW", purpose: "" }] },
    },
  },
  {
    ...selected,
    input: {
      allocation: {
        installationIdentity: "0CSQW",
        series: [{ code: "A-0CSQW", purpose: "heading" }],
      },
    },
  },
  {
    ...selected,
    input: {
      allocation: {
        installationIdentity: "0CSQW",
        series: [{ code: "A-0CSQW", purpose: "invoice" }],
      },
    },
  },
  { status: "waiting", targetMs: instant + 0.5, remainingMs: 1000 },
  { status: "waiting", targetMs: instant, remainingMs: -1 },
  { status: "waiting", targetMs: instant, remainingMs: Infinity },
  { status: "waiting", targetMs: instant, remainingMs: "1000" },
  { status: "waiting", targetMs: instant + 1800000, remainingMs: null },
  { status: "waiting", targetMs: 8_640_000_000_060_000, remainingMs: 1000 },
])("refuses malformed hour result %j without importing it and permits retry", async (result) => {
  const { el, calls } = await mount({ select: async () => result });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
      "true",
    ),
  );
  expect(calls.filter((call) => call.action === "input")).toEqual([]);
  expect(
    el.shadowRoot!.querySelector("[data-test=selected-hour], [data-test=hour-wait]"),
  ).toBeNull();
  expect(action(el)).toBe("Try again");
  expect(button(el, "compare").disabled).toBe(false);
});

it.each(["clock-challenge", "compare-clocks"])(
  "ignores a late rejected %s after the screen disconnects",
  async (action) => {
    let reject!: (reason: Error) => void;
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const { el, host, calls } = await mount({
      prepare: async (proposal) => {
        if ((proposal as { action: string }).action !== action) return { id: "challenge" };
        entered();
        return new Promise((_resolve, fail) => {
          reject = fail;
        });
      },
    });
    await started;
    host.remove();
    reject(new Error("late network refusal"));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).not.toBe(
      "true",
    );
    expect(el.shadowRoot!.querySelector("[data-clock=read]")).toBeNull();
    expect(calls.filter((call) => call.action === "candidates" || call.action === "input")).toEqual(
      [],
    );
  },
);

it.each(["clock-challenge", "compare-clocks"])(
  "does not publish a late successful %s after disconnection",
  async (action) => {
    let release!: (value: unknown) => void, entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pending = new Promise<unknown>((resolve) => {
      release = resolve;
    });
    const { el, host, calls } = await mount({
      prepare: async (proposal) => {
        if ((proposal as { action: string }).action !== action) return { id: "challenge" };
        entered();
        return pending;
      },
    });
    await started;
    host.remove();
    release(action === "clock-challenge" ? { id: "challenge" } : { id: "comparison", clock });
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-clock=read]")).toBeNull();
    expect(calls.some((call) => call.action === "candidates" || call.action === "input")).toBe(
      false,
    );
    expect(
      calls.filter((call) => (call.value as { action?: string })?.action === "compare-clocks"),
    ).toHaveLength(action === "clock-challenge" ? 0 : 1);
  },
);

it.each(["Proceed", "Yes"] as const)(
  "does not ask for the name after %s resolves on a disconnected screen",
  async (press) => {
    let release!: () => void, entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    let compared = 0;
    const { el, host, calls } = await mount({
      prepare: async (proposal) => {
        const action = (proposal as { action: string }).action;
        if (action === "clock-challenge") return { id: "challenge" };
        if (action === "selection") return { status: "preview" };
        if (++compared === 2) {
          entered();
          await pending;
        }
        return { id: "comparison", clock: press === "Yes" ? deviceOnly : clock };
      },
    });
    await ready(el);
    await proceed(el);
    await started;
    host.remove();
    const before = calls.length;
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls).toHaveLength(before);
    expect(calls.filter((call) => call.action === "candidates" || call.action === "input")).toEqual(
      [],
    );
    expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
  },
);

it("does not publish selected state after its input import finishes on a disconnected screen", async () => {
  let release!: () => void, entered!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { el, api, host } = await mount();
  api.importInput = async () => {
    entered();
    await pending;
  };
  await ready(el);
  await proceed(el);
  await started;
  host.remove();
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
  expect(el.shadowRoot!.querySelector("[data-test=prepare-pdf]")).toBeNull();
});

it.each(["stage", "register", "input digest", "PDF ready"])(
  "discards a recovery delivery when the screen disconnects during %s",
  async (phase) => {
    const { el, host, api } = await mount();
    let entered!: () => void, release!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const registrations: unknown[] = [];
    const staged = {
      stage: { stageId: "stage", nodeId: "node", name: "Olivo key" },
      masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
      masterKeyName: "2026-11-23 · QZJV",
    };
    api.stageNodeKey = async () => {
      if (phase === "stage") {
        entered();
        await gate;
      }
      return staged;
    };
    api.registerRecoveryDocument = async (value) => {
      registrations.push(value);
      if (phase === "register") {
        entered();
        await gate;
      }
    };
    api.confirmRecoveryDocument = async () => {
      throw new Error("kept without a document");
    };
    const realCreate = URL.createObjectURL.bind(URL);
    const urls: string[] = [];
    const revoked = vi.spyOn(URL, "revokeObjectURL");
    vi.spyOn(URL, "createObjectURL").mockImplementation((object) => {
      const url = realCreate(object);
      urls.push(url);
      if (phase === "PDF ready") {
        host.remove();
        entered();
      }
      return url;
    });
    if (phase === "input digest") {
      const digest = crypto.subtle.digest.bind(crypto.subtle);
      vi.spyOn(crypto.subtle, "digest").mockImplementation(async (...args) => {
        const data = args[1];
        const text = new TextDecoder().decode(data as BufferSource);
        if (text.startsWith('{"allocation":')) {
          entered();
          await gate;
        }
        return digest(...args);
      });
    }
    await ready(el);
    await proceed(el);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
    await userEvent.click(button(el, "prepare-pdf"));
    await started;
    host.remove();
    release();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(keyPart(el, "download")).toBeNull();
    expect(registrations).toHaveLength(phase === "register" ? 1 : 0);
    for (const url of urls) expect(revoked).toHaveBeenCalledWith(url);
  },
);

it("keeps a failed kept confirmation retryable without granting completion", async () => {
  const { el, api } = await mount();
  api.stageNodeKey = async () => ({
    stage: { stageId: "stage", nodeId: "node", name: "Olivo key" },
    masterKey: "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5",
    masterKeyName: "2026-11-23 · QZJV",
  });
  api.registerRecoveryDocument = async () => {};
  let refuse = true;
  api.confirmRecoveryDocument = async () => {
    if (refuse) throw new Error("temporary refusal");
  };
  await ready(el);
  await proceed(el);
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
  );
  captureDownloads();
  await userEvent.click(button(el, "prepare-pdf"));
  await vi.waitFor(() => expect(keyPart(el, "download")).not.toBeNull(), PACK_DRAWN);
  await userEvent.click(keyPart(el, "download")!);
  await userEvent.click(button(el, "kept"));
  await vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions[data-failed=true]")).not.toBeNull(),
  );
  expect(button(el, "kept").disabled).toBe(false);
  expect(el.shadowRoot!.textContent).not.toContain("Recovery pack confirmed.");
  refuse = false;
  await userEvent.click(button(el, "kept"));
  await vi.waitFor(() => expect(el.shadowRoot!.textContent).toContain("Recovery pack confirmed."));
});

const quiet = (el: LitElement) => {
  const compare = button(el, "compare");
  return { disabled: compare.disabled, variant: compare.getAttribute("variant") };
};
const noSecondClock = {
  ...clock,
  usable: clock.usable.filter((r) => r.source === "box"),
  unavailable: [{ source: "internet", result: "unavailable" as const, reason: "offline" }],
  secondClock: false,
};
function gatedClocks() {
  const state = {
    decision: noSecondClock as typeof clock,
    hold: undefined as Promise<void> | undefined,
    fail: false,
    refusal: undefined as unknown,
  };
  let compared = 0;
  const prepare = async (proposal: unknown) => {
    const action = (proposal as { action: string }).action;
    if (action === "clock-challenge") return { id: "challenge" };
    if (action === "selection") return { status: "preview" };
    if (state.hold) await state.hold;
    if (state.refusal !== undefined) throw state.refusal;
    if (state.fail) {
      state.fail = false;
      throw new TypeError("Failed to fetch");
    }
    return { id: `comparison-${++compared}`, clock: state.decision };
  };
  return { state, prepare };
}
it("keeps the explanation on screen while an automatic re-check is in flight", async () => {
  const { state, prepare } = gatedClocks();
  const { el, calls } = await mount({ prepare });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    let release!: () => void;
    state.hold = new Promise((resolve) => {
      release = resolve;
    });
    const before = calls.length;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(before));
    await el.updateComplete;
    expect(text(el)).toContain(WHY_SECOND);
    expect(text(el)).toContain(SETUP_DO);
    release();
  } finally {
    vi.useRealTimers();
  }
});
it("keeps the countdown's explanation on screen while its re-check is in flight", async () => {
  const { state, prepare } = gatedClocks();
  state.decision = clock;
  const { el } = await mount({
    prepare,
    select: async () => ({ status: "waiting", targetMs: instant + 1_000, remainingMs: 1_000 }),
  });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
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
it("keeps checking for a second clock after one automatic re-check fails", async () => {
  const { state, prepare } = gatedClocks();
  const { el, calls } = await mount({ prepare });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    state.fail = true;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(state.fail).toBe(false));
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(text(el)).toContain(SETUP_DO);
    state.decision = clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
  } finally {
    vi.useRealTimers();
  }
});
it("stops checking for a second clock when a re-check is refused, and shows the failure", async () => {
  const { state, prepare } = gatedClocks();
  const { el, calls } = await mount({ prepare });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    state.refusal = { code: "setup.owner_required" };
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
        "true",
      ),
    );
    await el.updateComplete;
    expect(text(el)).not.toContain(SETUP_ENDS);
    expect(quiet(el)).toEqual({ disabled: false, variant: "primary" });
    const after = calls.length;
    vi.advanceTimersByTime(45_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toHaveLength(after);
  } finally {
    vi.useRealTimers();
  }
});
it("an answer it cannot read while waiting for a second clock shows the failure", async () => {
  const { state, prepare } = gatedClocks();
  const { el, calls } = await mount({ prepare });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    // A comparison with no readings lists, which `readClocks` refuses as "invalid comparison".
    state.decision = {} as typeof clock;
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
        "true",
      ),
    );
    await el.updateComplete;
    expect(text(el)).not.toContain(SETUP_ENDS);
    expect(quiet(el)).toEqual({ disabled: false, variant: "primary" });
    const after = calls.length;
    vi.advanceTimersByTime(45_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(calls).toHaveLength(after);
  } finally {
    vi.useRealTimers();
  }
});
it.each([
  ["en", "The date is outside the range Waitron supports."],
  ["es", "La fecha está fuera del intervalo que admite Waitron."],
] as const)("%s explains an unsupported date without mentioning series", async (locale, range) => {
  const blocked = await mount({ locale, decision: { ...clock, rangeBlocked: true } });
  await vi.waitFor(() => expect(text(blocked.el)).toContain(range));
});
it("says in Spanish that the venue must wait, with the countdown", async () => {
  const { el } = await mount({
    locale: "es",
    select: async () => {
      throw {
        code: "sif.allocation_invalid",
        params: {
          reason: "minute_in_use",
          allowedFromMs: instant + 180_000,
          remainingMs: 180_000,
          recheckInMs: 30_000,
        },
      };
    },
  });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() =>
      expect(text(el)).toContain(
        "El servidor debe esperar un momento antes de iniciar el local. Sigue solo cuando termine la cuenta atrás.",
      ),
    );
    expect(text(el)).toContain("Sigue en 03:00");
  } finally {
    vi.useRealTimers();
  }
});
it("says in Spanish that the venue cannot start yet", async () => {
  const { el } = await mount({
    locale: "es",
    select: async () => {
      throw {
        code: "sif.allocation_invalid",
        params: { reason: "minute_not_later", allowedFromMs: Date.parse("2026-10-18T20:04:00Z") },
      };
    },
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() =>
    expect(text(el)).toContain(
      "El local todavía no puede iniciarse: la hora de este servidor es anterior a una hora que este local ya ha usado.",
    ),
  );
});
it.each([["second_clock_missing", { ...noSecondClock }]] as const)(
  "%s found on load is explained, with no failure",
  async (reason, decision) => {
    const prepare = async (proposal: unknown) => {
      const action = (proposal as { action: string }).action;
      if (action === "clock-challenge") return { id: "challenge" };
      if (action === "compare-clocks") return { id: "comparison", clock: decision };
      throw { code: "sif.allocation_invalid", params: { reason } };
    };
    fakeClock();
    try {
      const { el, calls } = await mount({ prepare });
      await vi.waitFor(() => expect(text(el)).toContain(WHY_SECOND));
      expect(actionsOf(calls)).toEqual(["clock-challenge", "compare-clocks"]);
      expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull();
      expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
        "false",
      );
      for (const checks of [1, 2, 3]) {
        vi.advanceTimersByTime(15_000);
        await new Promise((resolve) => setTimeout(resolve, 0));
        await vi.waitFor(() => expect(calls).toHaveLength(2 + 2 * checks));
      }
      expect(text(el)).toContain(WHY_SECOND);
    } finally {
      vi.useRealTimers();
    }
  },
);
it.each([
  ["clocks that disagree", undefined],
  ["a preview the box refuses as disagreeing", { reason: "clock_disagreement" }],
] as const)(
  "%s found on load show no clock step until Proceed, then explain it with no failure",
  async (_case, previewRefusal) => {
    const decision = {
      ...clock,
      usable: [
        { source: "box", lowerMs: instant, upperMs: instant },
        { source: "browser", lowerMs: instant + 45_000, upperMs: instant + 45_000 },
      ],
      disagreement: previewRefusal === undefined,
    };
    const prepare = async (proposal: unknown) => {
      const action = (proposal as { action: string }).action;
      if (action === "clock-challenge") return { id: "challenge" };
      if (action === "compare-clocks") return { id: "comparison", clock: decision };
      throw { code: "sif.allocation_invalid", params: previewRefusal ?? { reason: "unexpected" } };
    };
    fakeClock();
    try {
      const { el, calls } = await mount({
        prepare,
        select: async () => {
          throw { code: "sif.allocation_invalid", params: { reason: "clock_disagreement" } };
        },
      });
      await ready(el);
      await vi.waitFor(() => expect(action(el)).toBe("Proceed"));
      expect(text(el)).not.toContain(DIFFER);
      expect(clockDialog(el)?.open ?? false).toBe(false);
      expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
        "false",
      );
      expect(actionsOf(calls)).toEqual(
        previewRefusal
          ? ["clock-challenge", "compare-clocks", "selection"]
          : ["clock-challenge", "compare-clocks"],
      );
      await proceed(el);
      if (previewRefusal) {
        // The comparison itself agrees on this device alone, so Proceed first shows the times.
        await vi.waitFor(() => expect(clockButton(el, "yes")).toBeDefined());
        expect(calls.some((c) => c.action === "candidates")).toBe(false);
        await proceed(el);
      }
      await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
      expect(detailRows(el, "clock-times")).toEqual([
        [BOX_READING, "18 Oct 2026 14:30:00"],
        [DEVICE_READING, "18 Oct 2026 14:30:45"],
      ]);
      expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
        "false",
      );
      const before = calls.length;
      vi.advanceTimersByTime(45_000);
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(calls).toHaveLength(before);
      expect(clockButton(el, "both-wrong")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  },
);

it("a box clock before this release shows only the release line", async () => {
  const { el } = await mount({
    prepare: async (proposal: unknown) => {
      const action = (proposal as { action: string }).action;
      if (action === "clock-challenge") return { id: "challenge" };
      if (action === "compare-clocks")
        return { id: "comparison", clock: { ...clock, releaseBlocked: true } };
      throw { code: "sif.allocation_invalid", params: { reason: "clock_unconfirmed" } };
    },
  });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull());
  await vi.waitFor(() => expect(button(el, "compare").disabled).toBe(false));
  expect(text(el)).toContain("The box's time is earlier than this Waitron release.");
  expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
    "false",
  );
});

it("a missing second clock reported by the server starts the 15-second check", async () => {
  let refused = false;
  const { el, calls } = await mount({
    select: async () => {
      if (refused) return selected;
      refused = true;
      throw { code: "sif.allocation_invalid", params: { reason: "second_clock_missing" } };
    },
  });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
    expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2));
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).not.toBeNull(),
    );
  } finally {
    vi.useRealTimers();
  }
});
it("names the box's own clock reading «Servidor» in Spanish, apart from a till", async () => {
  const { el } = await mount({ locale: "es", decision: { ...clock, disagreement: true } });
  await vi.waitFor(() => expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull());
  await ready(el);
  await proceed(el);
  await vi.waitFor(() => expect(clockDialog(el)?.open).toBe(true));
  expect(detailRows(el, "clock-times").map(([label]) => label)).toEqual([
    "El reloj del servidor dice que la fecha y la hora actuales son:",
    "El reloj de este dispositivo dice que la fecha y la hora actuales son:",
  ]);
});
const differ = (el: LitElement) => vi.waitFor(() => expect(text(el)).toContain(DIFFER));
const failed = (el: LitElement) =>
  vi.waitFor(() =>
    expect(el.shadowRoot!.querySelector("wt-form-actions")?.getAttribute("data-failed")).toBe(
      "true",
    ),
  );
const shows = (el: LitElement, name: string) =>
  vi.waitFor(() => expect(el.shadowRoot!.querySelector(`[data-test=${name}]`)).not.toBeNull());
const pressed = async (options: Parameters<typeof mount>[0]) => {
  const { el } = await mount(options);
  await ready(el);
  await proceed(el);
  return el;
};
const refusing = (params: Record<string, unknown>) => async () => {
  throw { code: "sif.allocation_invalid", params };
};
it.each<[string, string | undefined, boolean, () => Promise<LitElement>]>([
  [
    "the clocks differ after a press",
    undefined,
    false,
    async () => {
      const el = await pressed({ decision: { ...clock, disagreement: true } });
      await differ(el);
      return el;
    },
  ],
  [
    "the box time is before this release",
    "Compare the clocks again",
    false,
    async () => {
      const { el } = await mount({ decision: { ...clock, releaseBlocked: true } });
      await vi.waitFor(() =>
        expect(text(el)).toContain("The box's time is earlier than this Waitron release."),
      );
      return el;
    },
  ],
  [
    "the date is out of range",
    "Compare the clocks again",
    false,
    async () => {
      const { el } = await mount({ decision: { ...clock, rangeBlocked: true } });
      await vi.waitFor(() =>
        expect(text(el)).toContain("The date is outside the range Waitron supports."),
      );
      return el;
    },
  ],
  [
    "a later minute is already in use",
    "Compare the clocks again",
    false,
    async () => {
      const el = await pressed({
        select: refusing({ reason: "minute_not_later", allowedFromMs: instant + 60_000 }),
      });
      await shows(el, "minute-not-later");
      return el;
    },
  ],
  [
    "the clock read on load failed",
    "Try again",
    false,
    async () => {
      const { el } = await mount({ prepare: async () => null });
      await failed(el);
      return el;
    },
  ],
  [
    "a run after a press failed",
    "Try again",
    false,
    async () => {
      const el = await pressed({
        select: async () => {
          throw { code: "setup.attempt_conflict" };
        },
      });
      await failed(el);
      return el;
    },
  ],
  [
    "this attempt's own name is found taken",
    undefined,
    false,
    async () => {
      const el = await pressed({ select: refusing({ reason: "minute_in_use" }) });
      await shows(el, "minute-in-use");
      return el;
    },
  ],
  [
    "the page is sending Proceed's request",
    "Proceed",
    true,
    async () => {
      const el = await pressed({ select: () => new Promise(() => {}) });
      await el.updateComplete;
      return el;
    },
  ],
  [
    "a countdown after a press",
    undefined,
    false,
    async () => {
      const el = await pressed({
        select: async () => ({
          status: "waiting",
          targetMs: instant + 61_000,
          remainingMs: 61_000,
        }),
      });
      await shows(el, "remaining");
      return el;
    },
  ],
  [
    "a wait for a second clock after a press",
    undefined,
    false,
    async () => {
      const el = await pressed({ decision: noSecondClock });
      await vi.waitFor(() => expect(text(el)).toContain(SETUP_ENDS));
      return el;
    },
  ],
  [
    "a reload's recorded wait",
    undefined,
    false,
    async () => {
      const { el } = await mount({
        preview: { status: "waiting", targetMs: instant + 61_000, remainingMs: 61_000 },
      });
      await shows(el, "remaining");
      return el;
    },
  ],
  [
    "only this device agrees on load and the dialog asks for confirmation",
    undefined,
    false,
    async () => {
      const { el } = await mount({ decision: deviceOnly });
      await ready(el);
      await vi.waitFor(() => expect(text(el)).toContain(CONFIRM_PROCEED));
      expect(detailRows(el, "clock-times")).toHaveLength(2);
      return el;
    },
  ],
  [
    "a press finds only this device agreeing and the dialog asks for confirmation",
    undefined,
    false,
    async () => {
      let decision: typeof clock = clock;
      const { el } = await mount({ decision: () => decision });
      await ready(el);
      decision = deviceOnly;
      await proceed(el);
      await vi.waitFor(() => expect(clockButton(el, "yes")).toBeDefined());
      expect(text(el)).toContain(CONFIRM_PROCEED);
      expect(detailRows(el, "clock-times")).toHaveLength(2);
      return el;
    },
  ],
  [
    "the series are made",
    undefined,
    false,
    async () => {
      const el = await pressed({});
      await shows(el, "selected-hour");
      return el;
    },
  ],
  [
    "nothing is pressed yet",
    "Proceed",
    true,
    async () => {
      const { el } = await mount();
      await vi.waitFor(() =>
        expect(el.shadowRoot!.querySelector("[data-clock=read]")).not.toBeNull(),
      );
      return el;
    },
  ],
  [
    "a wait for a second clock before a press",
    "Proceed",
    true,
    async () => {
      const { el } = await mount({ decision: noSecondClock });
      await vi.waitFor(() => expect(text(el)).toContain(SETUP_DO));
      return el;
    },
  ],
  [
    "the tick changed since a press",
    "Proceed",
    true,
    async () => {
      const el = await pressed({
        select: async () => ({
          status: "waiting",
          targetMs: instant + 61_000,
          remainingMs: 61_000,
        }),
      });
      await shows(el, "remaining");
      await userEvent.click(detailsTick(el));
      await el.updateComplete;
      return el;
    },
  ],
  [
    "the tick is given before a press",
    "Proceed",
    false,
    async () => {
      const { el } = await mount();
      await ready(el);
      return el;
    },
  ],
])("while %s the page's one button reads %s", async (_state, label, disabled, reach) => {
  const el = await reach();
  await el.updateComplete;
  expect(action(el)).toBe(label);
  if (label) expect(button(el, "compare").disabled).toBe(disabled);
});
it.each([
  ["en", "These details are correct."],
  ["es", "Estos datos son correctos."],
] as const)("%s: the details tick reads that the details are correct", async (locale, words) => {
  const { el } = await mount({ locale });
  expect(detailsTick(el).closest("label")!.textContent!.replace(/\s+/g, " ").trim()).toBe(
    `${words} *`,
  );
});
it("while Proceed's request is sent, Proceed stays on screen in its own colour, busy, and a second press sends nothing", async () => {
  let release!: (value: unknown) => void;
  const { el, calls } = await mount({
    select: () => new Promise((resolve) => (release = resolve)),
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
  await el.updateComplete;
  const compare = button(el, "compare") as HTMLElement & {
    disabled: boolean;
    loading: boolean;
    variant: string;
  };
  expect(action(el)).toBe("Proceed");
  expect(compare.loading).toBe(true);
  expect(compare.variant).toBe("primary");
  await (compare as unknown as LitElement).updateComplete;
  expect(compare.shadowRoot!.querySelector("button")!.disabled).toBe(true);
  expect(compare.shadowRoot!.querySelector("button")!.getAttribute("aria-busy")).toBe("true");
  compare.click();
  await el.updateComplete;
  expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
  release(selected);
  await shows(el, "selected-hour");
  expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
  expect(el.shadowRoot!.querySelector("[data-test=compare]")).toBeNull();
});
it("the clock read on load shows no button while it is sent, since nobody pressed one", async () => {
  let release!: (value: unknown) => void;
  const { el } = await mount({
    prepare: (proposal) => {
      const action = (proposal as { action: string }).action;
      if (action === "clock-challenge") return Promise.resolve({ id: "challenge" });
      if (action === "compare-clocks") return new Promise((resolve) => (release = resolve));
      return Promise.resolve({ status: "preview", identity: "0CSQW" });
    },
  });
  await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  await el.updateComplete;
  expect(action(el)).toBeUndefined();
  release({ id: "comparison-1", clock });
  await vi.waitFor(() => expect(action(el)).toBe("Proceed"));
});
it("names the page's buttons in Spanish", async () => {
  const first = await mount({ locale: "es" });
  await vi.waitFor(() => expect(action(first.el)).toBe("Continuar"));
  const differing = await mount({ locale: "es", decision: { ...clock, disagreement: true } });
  await ready(differing.el);
  await proceed(differing.el);
  await vi.waitFor(() =>
    expect(clockButton(differing.el, "device")?.textContent?.trim()).toBe("Este dispositivo"),
  );
  const failing = await mount({ locale: "es", prepare: async () => null });
  await vi.waitFor(() => expect(action(failing.el)).toBe("Volver a intentarlo"));
  expect(
    failing.el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
  ).toBe("No se pudo completar la solicitud. Inténtalo de nuevo.");
});
it("uses the generic refusal when the cause is unknown", async () => {
  const { el } = await mount({ prepare: async () => null });
  await failed(el);
  expect(
    el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
  ).toBe("Request unsuccessful, please try again.");
});
it("clocks that disagree before Proceed offer Proceed, not Compare the clocks again, and never ask for the series", async () => {
  const decision: typeof clock = { ...clock, disagreement: true };
  fakeClock();
  try {
    const { el, calls } = await mount({ decision: () => decision });
    await vi.waitFor(() => expect(action(el)).toBe("Proceed"));
    expect(text(el)).not.toContain(DIFFER);
    await userEvent.click(detailsTick(el));
    expect(actionsOf(calls).filter((a) => a === "compare-clocks")).toHaveLength(1);
    vi.advanceTimersByTime(200_000);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await el.updateComplete;
    expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
    expect(button(el, "compare").disabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
it("Check again after Proceed carries on to the series once the clocks agree", async () => {
  let decision: typeof clock = clock;
  const { el, calls } = await mount({ decision: () => decision });
  await ready(el);
  decision = { ...clock, disagreement: true };
  await proceed(el);
  await differ(el);
  expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
  decision = clock;
  await recheckClocks(el);
  await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
  await shows(el, "selected-hour");
});
it("a taken minute's countdown explains the wait and makes the series at zero with no press", async () => {
  const answers: (() => unknown)[] = [
    () => {
      throw {
        code: "sif.allocation_invalid",
        params: {
          reason: "minute_in_use",
          allowedFromMs: instant + 60_000,
          remainingMs: 60_000,
          recheckInMs: 60_000,
        },
      };
    },
    () => selected,
  ];
  const { el, calls } = await mount({ select: async () => answers.shift()!() });
  fakeClock();
  try {
    await ready(el);
    await proceed(el);
    await shows(el, "minute-taken");
    expect(el.shadowRoot!.querySelector("[data-test=minute-taken]")?.textContent?.trim()).toBe(
      "This box must wait a moment before the venue can start. It carries on by itself when the countdown ends.",
    );
    expect(text(el)).toContain("Continues in 01:00");
    expect(action(el)).toBeUndefined();
    vi.advanceTimersByTime(60_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(2));
    await shows(el, "selected-hour");
  } finally {
    vi.useRealTimers();
  }
});
it.each([
  [
    "en",
    "Recovery pack",
    "Download, print or copy the master key, then keep it somewhere safe, away from this box.",
    "This is the only time the master key is shown.",
  ],
  [
    "es",
    "Paquete de recuperación",
    "Descarga, imprime o copia la clave maestra y guárdala en un lugar seguro, lejos de este servidor.",
    "Esta es la única vez que se muestra la clave maestra.",
  ],
] as const)(
  "%s says under the Recovery pack heading what to do with the master key, and that it is shown once",
  async (locale, heading, lead, warning) => {
    const el = await pressed({ locale });
    await shows(el, "selected-hour");
    const section = el.shadowRoot!.querySelector(`section[aria-label="${heading}"]`)!;
    expect(section.querySelector("h2")?.textContent?.trim()).toBe(heading);
    expect(section.querySelector("[data-test=pack-lead]")?.textContent?.trim()).toBe(lead);
    expect(section.querySelector("[data-test=pack-warning]")?.textContent?.trim()).toBe(warning);
  },
);

const detailRows = (el: LitElement, list: string) => {
  const shared = list === "clock-times" ? clockRoot(el) : undefined;
  const rows =
    shared?.querySelectorAll(".clocks > div") ??
    el.shadowRoot!.querySelectorAll(`[data-test=${list}] > div`);
  return [...rows].map((row) => [
    row.querySelector("dt")?.textContent?.trim(),
    row.querySelector("dd")?.textContent?.replace(/\s+/g, " ").trim(),
  ]);
};
it("Check this venue puts each detail on a row of its own, label then value", async () => {
  const { el } = await mount();
  await ready(el);
  expect(el.shadowRoot!.querySelector("h2")?.textContent?.trim()).toBe("Check this venue");
  expect(detailRows(el, "venue-review")).toEqual([
    ["Environment", "Production"],
    ["Country", "Spain"],
    ["Place", "Olivo · Madrid"],
    ["Taxpayer NIF", "B12345674"],
    ["Time zone", "Central European Time"],
  ]);
  const list = el.shadowRoot!.querySelector("[data-test=venue-review]")!;
  expect(getComputedStyle(list).display).toBe("grid");
  const rows = [...list.querySelectorAll(":scope > div")];
  const starts = new Set<number>();
  for (const row of rows) {
    expect(getComputedStyle(row).display).toBe("contents");
    const dt = row.querySelector("dt")!.getBoundingClientRect();
    const dd = row.querySelector("dd")!;
    expect(getComputedStyle(dd).textAlign).toBe("start");
    const value = dd.getBoundingClientRect();
    expect(value.top).toBe(dt.top);
    starts.add(value.left);
  }
  expect(starts.size).toBe(1);
  const widestLabel = Math.max(
    ...rows.map((row) => row.querySelector("dt")!.getBoundingClientRect().right),
  );
  const gap = [...starts][0]! - widestLabel;
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThanOrEqual(32);
});
it("a long value wraps beside its label at phone width rather than overflowing", async () => {
  const request = structuredClone(context);
  request.venue = { ...request.venue, name: "Restaurante".repeat(12) };
  const { el } = await mount({ request });
  el.style.display = "block";
  el.style.width = "320px";
  await ready(el);
  const list = el.shadowRoot!.querySelector<HTMLElement>("[data-test=venue-review]")!;
  expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth);
  const place = [...list.querySelectorAll("dd")].find((dd) =>
    dd.textContent!.includes("Restaurante"),
  )!;
  expect(place.getBoundingClientRect().height).toBeGreaterThan(
    list.querySelector("dt")!.getBoundingClientRect().height * 1.5,
  );
});
it.each([["internet", "matches the internet time"]] as [string, string][])(
  "when only the %s agrees, Check this venue shows no clock rows",
  async (source, words) => {
    const decision = {
      ...clock,
      usable: clock.usable.filter((r) => r.source === "box" || r.source === source),
      unavailable: [
        {
          source: source === "browser" ? "internet" : "browser",
          result: "unavailable" as const,
          reason: "offline",
        },
      ],
    };
    const { el } = await mount({ decision });
    await ready(el);
    expect(el.shadowRoot!.querySelectorAll("dl")).toHaveLength(1);
    for (const gone of [words, "Box time", "Server time", "This device", "14:30"])
      expect(text(el)).not.toContain(gone);
    expect(text(el)).not.toContain("Clocks agree");
    expect(el.shadowRoot!.querySelector("wt-disclosure")).toBeNull();
  },
);
it("when only this device agrees, the window shows both times and Yes confirms them", async () => {
  const { el, calls } = await mount({ decision: deviceOnly });
  await ready(el);
  await vi.waitFor(() => expect(text(el)).toContain(CONFIRM_PROCEED));
  expect(detailRows(el, "clock-times")).toEqual([
    [BOX_READING, "18 Oct 2026 14:30:00"],
    [DEVICE_READING, "18 Oct 2026 14:30:00"],
  ]);
  expect(
    el.shadowRoot!.querySelector("[data-test=clock-confirm], [data-test=confirm-time]"),
  ).toBeNull();
  expect(actionsOf(calls)).not.toContain("candidates");
  expect(action(el)).toBeUndefined();
  await pressClock(el, "yes");
  await vi.waitFor(() =>
    expect(calls.filter((c) => c.action === "candidates").map((c) => c.value)).toEqual([
      { comparisonId: "comparison-2", confirmed: true },
    ]),
  );
});
const deviceOnly = {
  ...clock,
  usable: clock.usable.filter((r) => r.source !== "internet"),
  unavailable: [{ source: "internet", result: "unavailable" as const, reason: "offline" }],
};
it("returns a terminal selection refusal to the wizard instead of waiting for another minute", async () => {
  const selectionFailed = vi.fn();
  const error = {
    code: "sif.allocation_invalid",
    params: { reason: "minute_not_later", allowedFromMs: instant + 60000 },
  };
  await mount({
    beforeSelection: async () => true,
    selectionFailed,
    select: async () => {
      throw error;
    },
  });
  await vi.waitFor(() => expect(selectionFailed).toHaveBeenCalledWith(error));
});
it("closes Check the time during the test and keeps Yes on a fresh comparison after 30 seconds", async () => {
  let release!: () => void;
  const beforeSelection = vi.fn(
    () => new Promise<boolean>((resolve) => (release = () => resolve(true))),
  );
  const { el, calls } = await mount({ decision: deviceOnly, beforeSelection });
  await pressClock(el, "yes");
  await vi.waitFor(() => expect(beforeSelection).toHaveBeenCalledOnce());
  await el.updateComplete;
  expect(clockDialog(el)?.open ?? false).toBe(false);
  expect(actionsOf(calls)).not.toContain("candidates");
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31000);
  release();
  await vi.waitFor(() => expect(calls.at(-1)).toEqual({ action: "input", value: selected.input }));
  expect(calls).toContainEqual({
    action: "candidates",
    value: { comparisonId: "comparison-3", confirmed: true },
  });
  expect(beforeSelection).toHaveBeenCalledOnce();
});
it("keeps Yes busy while the box selects a series without asking for the password", async () => {
  let release!: () => void;
  const { el, calls } = await mount({
    decision: deviceOnly,
    select: () => new Promise((resolve) => (release = () => resolve(selected))),
  });
  await ready(el);
  await pressClock(el, "yes");
  await vi.waitFor(() =>
    expect(calls.filter((call) => call.action === "candidates")).toHaveLength(1),
  );
  expect(clockButton(el, "yes")?.loading).toBe(true);
  expect(clockButton(el, "no")?.disabled).toBe(true);
  release();
  await shows(el, "selected-hour");
});

it("keeps the required clock check open on Escape and gives the correction step only Check again", async () => {
  const { el } = await mount({ decision: deviceOnly });
  await ready(el);
  await vi.waitFor(() => expect(clockButton(el, "yes")).toBeDefined());
  await userEvent.keyboard("{Escape}");
  expect(clockDialog(el)?.open).toBe(true);
  await pressClock(el, "no");
  expect(clockButton(el, "check-again")?.disabled).toBe(false);
  expect(clockButton(el, "close")).toBeNull();
});
const boxOnly = {
  ...clock,
  usable: clock.usable.filter((r) => r.source === "box"),
  unavailable: [
    { source: "browser", result: "unavailable" as const, reason: "same_machine" },
    { source: "internet", result: "unavailable" as const, reason: "offline" },
  ],
};
it.each([
  [
    "en",
    "The box could not check its time over the internet. Check that the box's time below is right before you press Proceed.",
    [
      ["Box time", "18 Oct 2026 14:30"],
      ["This device", "Unavailable"],
    ],
  ],
  [
    "es",
    "El servidor no ha podido comprobar su hora por internet. Comprueba que la hora del servidor que aparece abajo es correcta antes de pulsar Continuar.",
    [
      ["Hora del servidor", "18 oct 2026 14:30"],
      ["Este dispositivo", "No disponible"],
    ],
  ],
] as const)(
  "in %s, when the box's own time is the only clock to confirm, the step asks to check the server's time, and Proceed confirms it",
  async (locale, sentence, rows) => {
    const { el, calls } = await mount({ locale, decision: boxOnly });
    await ready(el);
    await vi.waitFor(() => expect(text(el)).toContain(sentence));
    expect(text(el)).not.toContain(locale === "en" ? "both times" : "las dos horas");
    expect(detailRows(el, "clock-times")).toEqual(rows);
    await proceed(el);
    await vi.waitFor(() =>
      expect(calls.filter((c) => c.action === "candidates").map((c) => c.value)).toEqual([
        { comparisonId: "comparison-2", confirmed: true },
      ]),
    );
  },
);
const CONFIRM_PROCEED = "Is this time correct:";
it.each([
  ["the internet's time agreed", clock],
  ["the clocks differed", { ...deviceOnly, disagreement: true }],
  ["there was no second clock yet", noSecondClock],
] as [string, typeof clock][])(
  "when %s before Proceed, and only this device agrees at Proceed, Proceed shows the times to confirm and sends nothing; the next Proceed confirms them",
  async (_, before) => {
    let decision = before;
    const { el, calls } = await mount({ decision: () => decision });
    await ready(el);
    expect(el.shadowRoot!.querySelector("[data-test=clock-confirm]")).toBeNull();
    decision = deviceOnly;
    await proceed(el);
    await vi.waitFor(() => expect(clockButton(el, "yes")).toBeDefined());
    expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
    expect(text(el)).toContain(CONFIRM_PROCEED);
    expect(detailRows(el, "clock-times")).toEqual([
      [BOX_READING, "18 Oct 2026 14:30:00"],
      [DEVICE_READING, "18 Oct 2026 14:30:00"],
    ]);
    await pressClock(el, "yes");
    await vi.waitFor(() =>
      expect(calls.filter((c) => c.action === "candidates").map((c) => c.value)).toEqual([
        { comparisonId: "comparison-3", confirmed: true },
      ]),
    );
  },
);
it("a wait the box recorded before the page loaded that ends with only this device agreeing shows the times with Proceed and sends nothing; Proceed then confirms them", async () => {
  let decision = clock;
  fakeClock();
  try {
    const { el, calls } = await mount({ prepare: reloadedDuringWait(() => decision) });
    await vi.waitFor(() => expect(remaining(el)).toBe("1:01"));
    decision = deviceOnly;
    vi.advanceTimersByTime(61_000);
    await vi.waitFor(() => expect(clockDialog(el)?.open).toBe(false));
    expect(action(el)).toBe("Proceed");
    expect(button(el, "compare").disabled).toBe(true);
    expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
    await userEvent.click(detailsTick(el));
    await el.updateComplete;
    await vi.waitFor(() => expect(clockButton(el, "yes")).toBeDefined());
    expect(detailRows(el, "clock-times")).toEqual([
      [BOX_READING, "18 Oct 2026 14:30:00"],
      [DEVICE_READING, "18 Oct 2026 14:30:00"],
    ]);
    expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
    await pressClock(el, "yes");
    await vi.waitFor(() =>
      expect(calls.filter((c) => c.action === "candidates").map((c) => c.value)).toEqual([
        { comparisonId: "comparison", confirmed: true },
      ]),
    );
  } finally {
    vi.useRealTimers();
  }
});
it("a wait after a Proceed with the internet's time that ends with only this device agreeing shows both times and stops for Proceed", async () => {
  let decision: typeof clock = clock;
  fakeClock();
  try {
    const { el, calls } = await mount({
      decision: () => decision,
      select: async () => ({
        status: "waiting",
        targetMs: instant + 90_000,
        remainingMs: 90_000,
      }),
    });
    const candidates = () => calls.filter((c) => c.action === "candidates").map((c) => c.value);
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(remaining(el)).toBe("1:30"));
    expect(candidates()).toEqual([{ comparisonId: "comparison-2" }]);
    expect(el.shadowRoot!.querySelector("[data-test=clock-times]")).toBeNull();
    decision = deviceOnly;
    vi.advanceTimersByTime(90_000);
    await vi.waitFor(() => expect(clockButton(el, "yes")).toBeDefined());
    expect(text(el)).toContain(CONFIRM_PROCEED);
    expect(detailRows(el, "clock-times")).toEqual([
      [BOX_READING, "18 Oct 2026 14:30:00"],
      [DEVICE_READING, "18 Oct 2026 14:30:00"],
    ]);
    expect(actionsOf(calls).filter((a) => a === "compare-clocks")).toHaveLength(3);
    expect(clockButton(el, "yes")?.disabled).toBe(false);
    expect(candidates()).toHaveLength(1);
    await pressClock(el, "yes");
    await vi.waitFor(() =>
      expect(candidates()).toEqual([
        { comparisonId: "comparison-2" },
        { comparisonId: "comparison-4", confirmed: true },
      ]),
    );
  } finally {
    vi.useRealTimers();
  }
});
it("Check again with no internet time shows both times and sends nothing until Yes", async () => {
  let decision: typeof clock = clock;
  const { el, calls } = await mount({ decision: () => decision });
  await ready(el);
  decision = { ...deviceOnly, disagreement: true };
  await proceed(el);
  await differ(el);
  decision = deviceOnly;
  await recheckClocks(el);
  await vi.waitFor(() => expect(clockButton(el, "yes")).toBeDefined());
  expect(text(el)).toContain(CONFIRM_PROCEED);
  expect(detailRows(el, "clock-times")).toEqual([
    [BOX_READING, "18 Oct 2026 14:30:00"],
    [DEVICE_READING, "18 Oct 2026 14:30:00"],
  ]);
  expect(calls.filter((c) => c.action === "candidates")).toEqual([]);
  await pressClock(el, "yes");
  await vi.waitFor(() =>
    expect(calls.filter((c) => c.action === "candidates").map((c) => c.value)).toEqual([
      { comparisonId: "comparison-4", confirmed: true },
    ]),
  );
});
it.each(["en", "es"] as const)(
  "%s: clocks that differ show one time per clock, ask which is correct; The box and Both times are wrong send nothing",
  async (locale) => {
    const decision = {
      ...clock,
      usable: [
        { source: "box", lowerMs: instant + 10_000, upperMs: instant + 10_000 },
        { source: "browser", lowerMs: instant + 5 * 60_000, upperMs: instant + 5 * 60_000 },
      ],
      unavailable: [{ source: "internet", result: "unavailable" as const, reason: "offline" }],
      disagreement: true,
    };
    for (const choice of ["server", "both-wrong"]) {
      const { el, calls, host } = await mount({ decision, locale });
      await ready(el);
      expect(clockButton(el, choice)).toBeUndefined();
      await proceed(el);
      await vi.waitFor(() => expect(clockButton(el, choice)).toBeDefined());
      expect(detailRows(el, "clock-times")).toEqual(
        locale === "en"
          ? [
              [BOX_READING, "18 Oct 2026 14:30:10"],
              [DEVICE_READING, "18 Oct 2026 14:35:00"],
            ]
          : [
              [
                "El reloj del servidor dice que la fecha y la hora actuales son:",
                "18 oct 2026 14:30:10",
              ],
              [
                "El reloj de este dispositivo dice que la fecha y la hora actuales son:",
                "18 oct 2026 14:35:00",
              ],
            ],
      );
      expect(text(el)).toContain(locale === "en" ? DIFFER : "¿Cuál es la correcta?");
      expect(text(el)).not.toMatch(/ask for help|pide ayuda/i);
      const before = calls.length;
      await pressClock(el, choice);
      await el.updateComplete;
      expect(calls).toHaveLength(before);
      expect(clockButton(el, "server")).toBeNull();
      expect(text(el)).toContain(
        locale === "en"
          ? "Please correct the time on this device and then reconnect to the box."
          : "Corrige la hora de este dispositivo y vuelve a conectarte al servidor.",
      );
      expect(clockButton(el, "check-again")?.textContent?.trim()).toBe(
        locale === "en" ? "Check again" : "Comprobar otra vez",
      );
      host.remove();
    }
  },
);
it.each([
  ["ca-ES", "Comprova l’hora", "Aquest dispositiu"],
  ["ca-ES-valencia", "Comprova l’hora", "Este dispositiu"],
] as const)(
  "%s uses the shared clock heading and device wording",
  async (locale, title, device) => {
    const { el } = await mount({ locale, decision: { ...clock, disagreement: true } });
    await ready(el);
    await userEvent.click(button(el, "compare"));
    await vi.waitFor(() => expect(clockRoot(el)?.querySelector("wt-dialog")?.heading).toBe(title));
    expect(clockButton(el, "device")?.textContent?.trim()).toBe(device);
  },
);
it.each(["en", "es"] as const)(
  "%s: Edit these details sends nothing and asks the setup to go back to where they were entered",
  async (locale) => {
    const { el, calls, host } = await mount({ locale });
    await ready(el);
    const asked: Event[] = [];
    host.addEventListener("initial-edit-details", (event) => asked.push(event));
    const before = calls.length;
    const change = button(el, "edit-details");
    expect(change.textContent?.trim()).toBe(
      locale === "en" ? "Edit these details" : "Editar estos datos",
    );
    expect(change.getAttribute("variant")).toBe("secondary");
    await userEvent.click(change);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.composed).toBe(true);
    expect(calls).toHaveLength(before);
  },
);
it.each([
  ["en", "Recovery pack", "Show the master key"],
  ["es", "Paquete de recuperación", "Mostrar la clave maestra"],
] as const)(
  "%s: after Proceed the second screen hides the series, explains the pack and offers to show the master key",
  async (locale, heading, show) => {
    const el = await pressed({ locale });
    await shows(el, "selected-hour");
    expect(text(el)).not.toMatch(/series|0CSQW/i);
    expect(el.shadowRoot!.querySelector("[data-test=selected-hour] h2")?.textContent?.trim()).toBe(
      heading,
    );
    expect(el.shadowRoot!.querySelector("[data-test=venue-review]")).toBeNull();
    expect(el.shadowRoot!.querySelector('input[name="setup-details-confirmed"]')).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=edit-details]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=pack-lead]")).not.toBeNull();
    expect(button(el, "prepare-pdf").textContent?.trim()).toBe(show);
  },
);
it("after Proceed focus moves to the second screen's heading, and the screen is announced", async () => {
  const el = await pressed({});
  await shows(el, "selected-hour");
  const result = el.shadowRoot!.querySelector<HTMLElement>("[data-test=selected-hour]")!;
  const heading = result.querySelector<HTMLElement>("h2")!;
  await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(heading));
  expect(heading.tabIndex).toBe(-1);
  expect(result.getAttribute("role")).toBe("status");
});
it("series that arrive while the person is in another field leave focus in that field", async () => {
  let answer: ((value: unknown) => void) | undefined;
  const { el } = await mount({ select: () => new Promise((resolve) => (answer = resolve)) });
  const elsewhere = document.createElement("input");
  document.body.append(elsewhere);
  hosts.push(elsewhere);
  await ready(el);
  await proceed(el);
  await vi.waitFor(() => expect(answer).toBeTypeOf("function"));
  elsewhere.focus();
  answer!(selected);
  await shows(el, "selected-hour");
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
/** A box whose clocks differ until `set-clock` answers `set` or `agrees`, then agree. */
function settableBox(answer: unknown, setGate = Promise.resolve()) {
  let set = false;
  return {
    prepare: async (proposal: unknown) => {
      const action = (proposal as { action: string }).action;
      if (action === "clock-challenge") return { id: "challenge" };
      if (action === "set-clock") {
        await setGate;
        const { status, reason } = answer as { status?: string; reason?: string };
        set = status === "set" || reason === "agrees";
        return answer;
      }
      if (action === "compare-clocks")
        return { id: "comparison", clock: set ? clock : deviceAhead };
      if (action === "selection") return { status: "preview", identity: "0CSQW" };
      throw new Error("unexpected action");
    },
  };
}
const deviceLine = (el: LitElement) =>
  clockRoot(el)?.querySelector("wt-form-actions")?.error ||
  el.shadowRoot!.querySelector("[data-test=device-clock]")?.textContent?.trim();
it("only the pressed clock choice shows a spinner and a double press sets the clock once", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const { el, calls } = await mount({
    prepare: settableBox({ status: "set" }, gate).prepare,
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
  expect(
    ["server", "device", "both-wrong"].map((choice) =>
      clockButton(el, choice)?.textContent?.trim(),
    ),
  ).toEqual(["The box", "This device", "Both times are wrong"]);
  const before = calls.length;
  const device = clockButton(el, "device")!;
  const native = device.shadowRoot!.querySelector("button")!;
  native.click();
  native.click();
  await vi.waitFor(() =>
    expect(actionsOf(calls.slice(before))).toEqual(["clock-challenge", "set-clock"]),
  );
  for (const choice of ["server", "device", "both-wrong"]) {
    const control = clockButton(el, choice)!.shadowRoot!.querySelector("button")!;
    expect(control.disabled).toBe(true);
    expect(control.getAttribute("aria-busy")).toBe(choice === "device" ? "true" : null);
  }
  release();
  await shows(el, "selected-hour");
  expect(actionsOf(calls.slice(before))).toEqual([
    "clock-challenge",
    "set-clock",
    "clock-challenge",
    "compare-clocks",
    "candidates",
    "input",
  ]);
  const set = calls[before + 1]!.value as { browser: { challengeId: string; instantMs: number } };
  expect(set.browser.challengeId).toBe("challenge");
  expect(Number.isSafeInteger(set.browser.instantMs)).toBe(true);
});
it("says the server's time was set while the next comparison waits", async () => {
  const box = settableBox({ status: "set" });
  const { el } = await mount({
    prepare: box.prepare,
    select: async () => ({ status: "waiting", targetMs: instant + 60_000, remainingMs: 40_000 }),
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
  await pressClock(el, "device");
  await vi.waitFor(() => expect(remaining(el)).toBeDefined());
  expect(deviceLine(el)).toBe("The box's time is now set from this device.");
});
it.each([
  ["en", "same_machine", "This screen is on the box itself, so it cannot set the box's time."],
  ["es", "synchronised", "El servidor se pone en hora por internet, así que su hora es correcta."],
] as const)(
  "in %s a clock-set refusal for %s explains the cause and keeps all three choices",
  async (locale, reason, line) => {
    const { el, calls } = await mount({
      locale,
      prepare: settableBox({ status: "refused", reason }).prepare,
    });
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(clockButton(el, "device")).toBeDefined());
    const before = calls.length;
    await pressClock(el, "device");
    await vi.waitFor(() => expect(deviceLine(el)).toBe(line));
    expect(actionsOf(calls.slice(before))).toEqual(["clock-challenge", "set-clock"]);
    for (const choice of ["server", "device", "both-wrong"])
      expect(clockButton(el, choice)?.disabled).toBe(false);
  },
);
it("a box that already agrees shows no line and makes the series", async () => {
  const { el, calls } = await mount({
    prepare: settableBox({ status: "refused", reason: "agrees" }).prepare,
  });
  await ready(el);
  await proceed(el);
  await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
  await pressClock(el, "device");
  await shows(el, "selected-hour");
  expect(deviceLine(el)).toBeUndefined();
  expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
});
it.each([
  [
    "en",
    "The venue cannot start: the box's time is now earlier than a time this venue has already used, so this device's time is probably wrong.",
  ],
  [
    "es",
    "El local no puede iniciarse: la hora del servidor es ahora anterior a una hora que este local ya ha usado, así que probablemente la hora de este dispositivo está mal.",
  ],
] as const)(
  "in %s a later minute after the set says this device's time is probably wrong",
  async (locale, line) => {
    const { el } = await mount({
      locale,
      prepare: settableBox({ status: "set" }).prepare,
      select: async () => {
        throw { code: "sif.allocation_invalid", params: { reason: "minute_not_later" } };
      },
    });
    await ready(el);
    await proceed(el);
    await vi.waitFor(() => expect(clockButton(el, "device")).toBeDefined());
    await pressClock(el, "device");
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("[data-test=minute-not-later]")?.textContent?.trim(),
      ).toBe(line),
    );
  },
);
