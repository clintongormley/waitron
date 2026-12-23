import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { LitElement, html } from "lit";
import { applyTokens, LeaveController } from "@waitron/ui";
import type { InitialSetupActions } from "@waitron/module/src/setup-contract.js";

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
    throw new Error("unexpected action");
  };
  const api = {
    preparation,
    beforeSelection: options.beforeSelection ?? (async () => true),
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
      throw new Error("unexpected activation");
    },
  } satisfies InitialSetupActions & { preparation: typeof preparation };
  vi.spyOn(api, "importInput");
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
    api: api as InitialSetupActions,
  };
}
const imported = (el: LitElement) =>
  expect(
    (el as HTMLElementTagNameMap["vf-first-setup-hour"]).api.importInput,
  ).toHaveBeenCalledOnce();
const clockDialog = (el: LitElement) => el.shadowRoot!.querySelector("wt-box-time-dialog");
const clockRoot = (el: LitElement) =>
  clockDialog(el)?.open ? clockDialog(el)?.shadowRoot : undefined;
const clockButton = (el: LitElement, choice: string) =>
  clockRoot(el)?.querySelector<HTMLElementTagNameMap["wt-button"]>(`[data-box-time=${choice}]`);
async function pressClock(el: LitElement, choice: string) {
  await vi.waitFor(() => expect(clockButton(el, choice)?.disabled).toBe(false));
  await userEvent.click(clockButton(el, choice)!);
}
const text = (el: LitElement) =>
  `${el.shadowRoot!.textContent} ${clockRoot(el)?.textContent ?? ""}`.replace(/\s+/g, " ");
const actionsOf = (calls: { action: string; value?: unknown }[]) =>
  calls.map((c) => (c.action === "prepare" ? (c.value as { action: string }).action : c.action));
const WHY_SECOND =
  "It is very important that the time on this box is correct, but it cannot currently check its time over the internet.";
const CONNECT_BOX = "To continue, keep this screen open and connect this box to the internet.";
const ON_BOX = "This screen is on the box itself, so it cannot confirm the time.";
const SETUP_DO =
  "Let the box keep its time over the internet, or open this page on a phone or till on the venue's network and enter the setup password.";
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
  fakeClock();
  try {
    const selectionFailed = vi.fn();
    let checks = 0;
    const { el, calls } = await mount({
      selectionFailed,
      beforeSelection: async () => {
        await el.updateComplete;
        expect(clockDialog(el)?.open ?? false).toBe(false);
        return true;
      },
      decision: () => {
        if (++checks === 2) throw new TypeError("lost clock comparison");
        return decision;
      },
    });
    await vi.waitFor(() => expect(text(el)).toContain(WHY_SECOND));
    expect(text(el)).not.toContain(SETUP_DO);
    expect(text(el)).toContain(CONNECT_BOX);
    expect(text(el)).not.toContain("It carries on by itself");
    expect(el.shadowRoot!.querySelector("[data-test=remaining]")).toBeNull();
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(checks).toBe(2));
    expect(selectionFailed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(15_000);
    await vi.waitFor(() => expect(checks).toBe(3));
    expect(clockDialog(el)?.open).toBe(true);
    expect(text(el)).toContain(CONNECT_BOX);
    expect(calls.some((c) => c.action === "candidates")).toBe(false);
    decision = { ...clock };
    vi.advanceTimersByTime(15_000);
    await vi.waitFor(() => expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1));
    await vi.waitFor(() => imported(el));
  } finally {
    vi.useRealTimers();
  }
});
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
it("when only this device agrees, the window shows both times and Yes confirms them", async () => {
  const { el, calls } = await mount({ decision: deviceOnly });
  await vi.waitFor(() => expect(text(el)).toContain(CONFIRM_PROCEED));
  expect(detailRows(el, "clock-times")).toEqual([
    [BOX_READING, "18 Oct 2026 14:30:00"],
    [DEVICE_READING, "18 Oct 2026 14:30:00"],
  ]);
  expect(
    el.shadowRoot!.querySelector("[data-test=clock-confirm], [data-test=confirm-time]"),
  ).toBeNull();
  expect(actionsOf(calls)).not.toContain("candidates");
  await pressClock(el, "yes");
  await vi.waitFor(() =>
    expect(calls.filter((c) => c.action === "candidates").map((c) => c.value)).toEqual([
      { comparisonId: "comparison-3", confirmed: true },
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
  await vi.waitFor(() => expect(selectionFailed).toHaveBeenCalledWith(error, expect.any(Function)));
  expect(selectionFailed.mock.calls[0]![1]("es-ES")).toBe(firstHourStrings.es.later);
});

it("stops before choosing series when the wizard check fails", async () => {
  const beforeSelection = vi.fn(async () => false);
  const { calls } = await mount({ beforeSelection });
  await vi.waitFor(() => expect(beforeSelection).toHaveBeenCalledOnce());
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(actionsOf(calls)).toEqual(["clock-challenge", "compare-clocks"]);
});

it("ignores series returned after the operator leaves setup", async () => {
  let release!: () => void;
  const reply = new Promise<typeof selected>((resolve) => (release = () => resolve(selected)));
  const { host, calls, api } = await mount({ select: () => reply });
  await vi.waitFor(() => expect(actionsOf(calls)).toContain("candidates"));
  host.remove();
  release();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(api.importInput).not.toHaveBeenCalled();
});

it("closes Check the time during the test and keeps Yes on a fresh comparison after 30 seconds", async () => {
  let release!: () => void;
  const beforeSelection = vi.fn(
    () => new Promise<boolean>((resolve) => (release = () => resolve(true))),
  );
  const shell = document.createElement("first-hour-leave-shell") as LeaveShell;
  document.body.append(shell);
  await shell.updateComplete;
  const { el, host, calls } = await mount({
    within: shell,
    decision: deviceOnly,
    beforeSelection,
  });
  await vi.waitFor(() => expect(clockDialog(el)?.open).toBe(true));
  expect(shell.leave.coordinator.isDirty([el])).toBe(false);
  host.remove();
  shell.append(host);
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
it("keeps the required clock check open on Escape and gives the correction step only Check again", async () => {
  const { el } = await mount({ decision: deviceOnly });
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
it("asks for confirmation of just the developer box reading before selecting", async () => {
  const { el, calls } = await mount({ decision: boxOnly });
  await vi.waitFor(() => expect(clockDialog(el)?.open).toBe(true));
  expect(detailRows(el, "clock-times")).toEqual([[BOX_READING, "18 Oct 2026 14:30:00"]]);
  expect(actionsOf(calls)).not.toContain("candidates");
  await pressClock(el, "yes");
  await vi.waitFor(() => imported(el));
  expect(calls).toContainEqual({
    action: "candidates",
    value: { comparisonId: "comparison-3", confirmed: true },
  });
});
it.each(["same_machine", "challenge"])(
  "Provision gives the connection instruction whenever a second reading is unavailable (%s)",
  async (reason) => {
    const decision = {
      ...boxOnly,
      secondClock: false,
      unavailable: boxOnly.unavailable.map((r) => (r.source === "browser" ? { ...r, reason } : r)),
    };
    const { el } = await mount({ decision, beforeSelection: async () => true });
    await vi.waitFor(() => expect(text(el)).toContain(WHY_SECOND));
    expect(clockDialog(el)?.open).toBe(true);
    expect(clockDialog(el)?.querySelector("[data-test=clock-wait]")).toBeTruthy();
    const row = clockDialog(el)!
      .shadowRoot!.querySelector("wt-dialog")!
      .shadowRoot!.querySelector('[part="heading-row"]')!;
    expect(getComputedStyle(row).justifyContent).toBe("space-between");
    expect(text(el)).not.toContain(ON_BOX);
    expect(text(el)).toContain(CONNECT_BOX);
    expect(text(el)).not.toContain("It carries on by itself");
    expect(text(el)).not.toContain(SETUP_DO);
  },
);
const CONFIRM_PROCEED = "Is this time correct:";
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
  await vi.waitFor(() => imported(el));
  expect(actionsOf(calls.slice(before))).toEqual([
    "clock-challenge",
    "set-clock",
    "clock-challenge",
    "compare-clocks",
    "clock-challenge",
    "compare-clocks",
    "candidates",
    "input",
  ]);
  const set = calls[before + 1]!.value as { browser: { challengeId: string; instantMs: number } };
  expect(set.browser.challengeId).toBe("challenge");
  expect(Number.isSafeInteger(set.browser.instantMs)).toBe(true);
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
  await vi.waitFor(() => expect(text(el)).toContain(DIFFER));
  await pressClock(el, "device");
  await vi.waitFor(() => imported(el));
  expect(deviceLine(el)).toBeUndefined();
  expect(calls.filter((c) => c.action === "candidates")).toHaveLength(1);
});
it("never displays a second venue review when the wizard callback is absent", async () => {
  const { el, api, calls } = await mount({ decision: deviceOnly });
  const hour = el as HTMLElementTagNameMap["vf-first-setup-hour"];
  hour.api = { ...api, beforeSelection: undefined };
  await hour.updateComplete;
  expect(hour.shadowRoot!.querySelector("input, [data-test=venue-review]")).toBeNull();
  expect(actionsOf(calls)).not.toContain("candidates");
});

it.each([
  ["rangeBlocked", firstHourStrings.es.rangeBlocked],
  ["releaseBlocked", firstHourStrings.es.blocked],
] as const)("gives the wizard the reason for a blocked clock (%s)", async (flag, words) => {
  const selectionFailed = vi.fn();
  const { calls } = await mount({ decision: { ...clock, [flag]: true }, selectionFailed });
  await vi.waitFor(() =>
    expect(selectionFailed).toHaveBeenCalledWith(
      { code: "sif.allocation_invalid" },
      expect.any(Function),
    ),
  );
  expect(selectionFailed.mock.calls[0]![1]("es-ES")).toBe(words);
  expect(actionsOf(calls)).toEqual(["clock-challenge", "compare-clocks"]);
});

it("asks again without confirming a rejected time while still offline", async () => {
  const { el, calls } = await mount({ decision: deviceOnly });
  await pressClock(el, "no");
  await pressClock(el, "check-again");
  await vi.waitFor(() => expect(clockButton(el, "yes")?.disabled).toBe(false));
  expect(actionsOf(calls)).not.toContain("candidates");
});

it("checks again after a correction and uses the new internet reading", async () => {
  let decision = deviceOnly;
  const { el, calls } = await mount({ decision: () => decision });
  await pressClock(el, "no");
  decision = clock;
  await pressClock(el, "check-again");
  await vi.waitFor(() => imported(el));
  expect(calls).toContainEqual({ action: "candidates", value: { comparisonId: "comparison-3" } });
});

it("returns to the wizard when the operator closes the wait for a second clock", async () => {
  const { el, api } = await mount({ decision: { ...boxOnly, secondClock: false } });
  const cancel = vi.fn();
  api.cancelSelection = cancel;
  await pressClock(el, "close");
  expect(cancel).toHaveBeenCalledOnce();
});

it("reports a lost reply when setting the box time without selecting a series", async () => {
  const selectionFailed = vi.fn();
  const lost = new TypeError("Connection lost");
  const box = settableBox({ status: "set" });
  const { el, calls } = await mount({
    selectionFailed,
    prepare: async (proposal) => {
      if ((proposal as { action: string }).action === "set-clock") throw lost;
      return box.prepare(proposal);
    },
  });
  await pressClock(el, "device");
  await vi.waitFor(() => expect(selectionFailed).toHaveBeenCalledWith(lost));
  expect(actionsOf(calls).at(-1)).toBe("set-clock");
});

it.each([null, { status: "waiting" }, { ...selected, identity: "0CSQX" }, { status: "unknown" }])(
  "rejects an unusable series selection %j before importing it",
  async (reply) => {
    const selectionFailed = vi.fn();
    const { calls } = await mount({ selectionFailed, select: async () => reply });
    await vi.waitFor(() => expect(selectionFailed).toHaveBeenCalledWith(expect.any(Error)));
    expect(actionsOf(calls).at(-1)).toBe("candidates");
  },
);
