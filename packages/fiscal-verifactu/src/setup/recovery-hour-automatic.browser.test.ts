import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { applyTokens, LeaveController } from "@waitron/ui";
import { LitElement, html } from "lit";
import type { Mock } from "vitest";
import type { ModuleRecoveryEntry } from "@waitron/module/src/setup-contract.js";
import { FISCAL_SETUP } from "./first-fiscal-screen.js";
import {
  MASTER_KEY,
  binding,
  clock,
  fakeBox,
  instant,
  observation,
  observationKey,
  selected,
  selection,
} from "../testing/recovery-hour-fixtures.js";

type Entry = LitElement & ModuleRecoveryEntry;
type Prepare = Mock<(request: { proposal: unknown; context?: unknown }) => Promise<unknown>>;
const waiting = { status: "waiting", targetMs: instant + 92_000, remainingMs: 92_000 };
const noInternet = {
  ...clock,
  usable: clock.usable.filter((r) => r.source !== "internet"),
  unavailable: [{ source: "internet", result: "unavailable" as const, reason: "offline" }],
};
const hosts: HTMLElement[] = [];
afterEach(() => {
  vi.useRealTimers();
  hosts.splice(0).forEach((host) => host.remove());
  vi.restoreAllMocks();
});
/** The box, by default asking for a wait before it chooses the minute. */
const box = (answers: unknown[] = [waiting, selected], decision?: unknown): Prepare =>
  fakeBox(answers, decision);
async function mount(
  prepare: Prepare,
  options: {
    locale?: string;
    parent?: HTMLElement;
    confirmed?: { oldBoxGone: boolean; soleRecovery: boolean };
  } = {},
) {
  const host = options.parent ?? document.createElement("main");
  applyTokens(host);
  if (!host.isConnected) document.body.append(host);
  hosts.push(host);
  const el = FISCAL_SETUP.createRecovery!({
    locale: options.locale ?? "en",
    selection: { ...selection },
    binding: { ...binding },
    prepare,
    masterKey: MASTER_KEY,
    confirmed: options.confirmed ?? { oldBoxGone: true, soleRecovery: true },
  }) as Entry;
  host.append(el);
  await el.updateComplete;
  return el;
}
const fakeClock = () =>
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "performance"] });
const text = (el: LitElement) => el.shadowRoot!.textContent!.replace(/\s+/g, " ");
const timer = (el: LitElement) => el.shadowRoot!.querySelector("[role=timer]")?.textContent?.trim();
const actions = (prepare: Prepare) =>
  prepare.mock.calls.map(([r]) => (r.proposal as { action: string }).action);
/** The box cannot check its time; after Confirm the time it refuses the minute as not later. */
function refusedAfterConfirm(hold?: Promise<void>): Prepare {
  let compared = 0;
  return vi.fn(async (request: { proposal: unknown }) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge")
      return { id: "challenge", boxInstantMs: instant, expiresInMs: 5000 };
    if (action === "compare-clocks") {
      compared += 1;
      if (compared > 1) await hold;
      return { id: `comparison-${compared}`, clock: noInternet };
    }
    if (action === "select")
      throw { code: "sif.allocation_invalid", params: { reason: "minute_not_later" } };
    throw new Error("unexpected proposal");
  });
}
/**
 * The box cannot check its time. After Confirm the time it answers `afterConfirm`: the minute
 * refused as not later, or no second clock. After Check again it reads `again` and asks for a wait.
 */
function confirmThen(afterConfirm: "later" | "second-clock", again: unknown = clock): Prepare {
  let compared = 0;
  let selects = 0;
  return vi.fn(async (request: { proposal: unknown }) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge")
      return { id: "challenge", boxInstantMs: instant, expiresInMs: 5000 };
    if (action === "compare-clocks") {
      compared += 1;
      if (compared === 2 && afterConfirm === "second-clock")
        return {
          id: "comparison-2",
          clock: {
            ...noInternet,
            usable: noInternet.usable.filter((r) => r.source === "box"),
            secondClock: false,
          },
        };
      return { id: `comparison-${compared}`, clock: compared > 2 ? again : noInternet };
    }
    if (action === "select") {
      selects += 1;
      if (selects === 1)
        throw { code: "sif.allocation_invalid", params: { reason: "minute_not_later" } };
      return waiting;
    }
    throw new Error("unexpected proposal");
  });
}
/** Focuses the clock question's own Confirm the time button and presses Enter on it. */
async function pressConfirm(el: Entry) {
  const confirm = await vi.waitFor(() => {
    const found =
      el
        .shadowRoot!.querySelector("wt-box-time-dialog")
        ?.shadowRoot?.querySelector<LitElement>("[data-box-time=yes]") ?? null;
    expect(found).not.toBeNull();
    return found!;
  });
  await confirm.updateComplete;
  confirm.shadowRoot!.querySelector("button")!.focus();
  await userEvent.keyboard("{Enter}");
}
function events(el: HTMLElement, type: string) {
  const seen: unknown[] = [];
  el.addEventListener(type, (event) => seen.push((event as CustomEvent).detail));
  return seen;
}

describe("automatic restore", () => {
  it("starts by itself and sends the page's two ticks", async () => {
    const prepare = box();
    await mount(prepare);
    await vi.waitFor(() => expect(prepare).toHaveBeenCalled());
    expect(prepare.mock.calls[0]![0]).toEqual({
      binding,
      context: { selectedSourceId: selection.sourceId, oldBoxGone: true, soleRecovery: true },
      nodeRecoverySecret: MASTER_KEY,
      proposal: { action: "clock-challenge" },
    });
  });

  it.each([
    { oldBoxGone: false, soleRecovery: true },
    { oldBoxGone: true, soleRecovery: false },
  ])("sends nothing while a tick is false: %o", async (confirmed) => {
    const unticked = box();
    const el = await mount(unticked, { confirmed });
    const control = box();
    await mount(control);
    await vi.waitFor(() =>
      expect(actions(control)).toEqual(["clock-challenge", "compare-clocks", "select"]),
    );
    await el.updateComplete;
    expect(unticked).not.toHaveBeenCalled();
  });

  it.each([
    { oldBoxGone: false, soleRecovery: true },
    { oldBoxGone: true, soleRecovery: false },
  ])("draws no button while a tick is false: %o", async (confirmed) => {
    const el = await mount(box(), { confirmed });
    const failing: Prepare = vi.fn(async () => {
      throw new Error("box unreachable");
    });
    const control = await mount(failing);
    await vi.waitFor(() =>
      expect(control.shadowRoot!.querySelector("[data-test=compare]")).not.toBeNull(),
    );
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-test=compare]")).toBeNull();
    expect(el.shadowRoot!.querySelectorAll("wt-button")).toHaveLength(0);
  });

  it("counts the box's wait in the restore's own words", async () => {
    fakeClock();
    const el = await mount(box());
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    expect(text(el)).toContain("The box needs a short wait to make new invoice numbers.");
    expect(text(el)).toContain("The restore starts by itself in 1:32");
    expect(text(el)).not.toContain("Nothing to do");
    const sentences = el.shadowRoot!.querySelectorAll("[data-test=hour-wait] p");
    expect([...sentences].map((p) => p.textContent!.replace(/\s+/g, " ").trim())).toEqual([
      "The box needs a short wait to make new invoice numbers.",
      "The restore starts by itself in 1:32",
    ]);
    const es = await mount(box(), { locale: "es" });
    await vi.waitFor(() => expect(timer(es)).toBe("1:32"));
    expect(text(es)).toContain(
      "El servidor necesita una breve espera para crear los números de factura nuevos.",
    );
    expect(text(es)).toContain("La restauración empieza sola en 1:32");
  });

  it("draws the countdown in the large bold figure", async () => {
    fakeClock();
    const el = await mount(box());
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    const probe = document.createElement("span");
    probe.style.fontSize = "var(--wt-font-size-xl)";
    probe.style.fontWeight = "var(--wt-font-weight-bold)";
    el.parentElement!.append(probe);
    const want = getComputedStyle(probe);
    const drawn = getComputedStyle(el.shadowRoot!.querySelector("[data-test=remaining]")!);
    expect(drawn.display).toBe("block");
    expect(drawn.fontSize).toBe(want.fontSize);
    expect(drawn.fontWeight).toBe(want.fontWeight);
    expect(drawn.fontSize).not.toBe(getComputedStyle(el).fontSize);
  });

  it("tells the page once when the minute is chosen, and draws no series", async () => {
    fakeClock();
    const prepare = box();
    const el = await mount(prepare);
    const ready = events(el, "recovery-ready");
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    expect(ready).toHaveLength(0);
    expect(el.readCredentials()).toBeNull();
    vi.advanceTimersByTime(92_000);
    await vi.waitFor(() => expect(ready).toHaveLength(1));
    vi.advanceTimersByTime(120_000);
    await el.updateComplete;
    expect(ready).toEqual([null]);
    expect(el.readCredentials()).toEqual({
      recoveryOperation: { binding, input: selected.input },
      nodeRecoverySecret: MASTER_KEY,
      recoveryContext: {
        selectedSourceId: selection.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      },
    });
    expect(el.shadowRoot!.querySelector("[role=status] h3")).toBeNull();
    expect(text(el)).not.toContain("A-0CSQW");
    expect(actions(prepare)).toEqual([
      "clock-challenge",
      "compare-clocks",
      "select",
      "clock-challenge",
      "compare-clocks",
      "select",
    ]);
    for (const [request] of prepare.mock.calls)
      expect(request.context).toEqual({
        selectedSourceId: selection.sourceId,
        oldBoxGone: true,
        soleRecovery: true,
      });
  });

  it("draws no ticks, key field, venue details or step buttons", async () => {
    fakeClock();
    const el = await mount(box());
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    const root = el.shadowRoot!;
    expect(root.querySelector("h3")).toBeNull();
    expect(root.querySelectorAll("input[type=checkbox]")).toHaveLength(0);
    expect(root.querySelector("wt-master-key-input")).toBeNull();
    expect(root.querySelector("[data-test=venue-review]")).toBeNull();
    expect(text(el)).not.toContain(selection.taxId);
    for (const name of ["compare", "edit-details", "clear", "continue"])
      expect(root.querySelector(`[data-test=${name}]`), name).toBeNull();
  });

  it("draws no invoices seen on this device, which the page shows itself", async () => {
    localStorage.setItem(observationKey, JSON.stringify(observation));
    try {
      fakeClock();
      const el = await mount(box());
      await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
      expect(el.shadowRoot!.querySelector("vf-device-invoices")).toBeNull();
      expect(text(el)).not.toContain("9007199254740993");
    } finally {
      localStorage.removeItem(observationKey);
    }
  });

  it("asks once and continues once after Yes, even when the person first corrects the device", async () => {
    const prepare = box([selected], noInternet);
    const el = await mount(prepare);
    const ready = events(el, "recovery-ready");
    const dialog = () => el.shadowRoot!.querySelector("wt-box-time-dialog");
    const choice = (name: string) =>
      dialog()?.shadowRoot?.querySelector<HTMLElement>(`[data-box-time=${name}]`);
    await vi.waitFor(() => expect(choice("no")).toBeTruthy());
    expect(dialog()!.hasAttribute("seconds")).toBe(true);
    expect(choice("close")).toBeTruthy();
    expect(dialog()!.querySelector("wt-language-chooser")).toBeNull();
    await userEvent.click(choice("no")!);
    await vi.waitFor(() => expect(choice("check-again")).toBeTruthy());
    expect(actions(prepare)).toEqual(["clock-challenge", "compare-clocks"]);
    await userEvent.click(choice("check-again")!);
    await pressConfirm(el);
    await vi.waitFor(() => expect(ready).toHaveLength(1));
    expect(dialog()).toBeNull();
    expect(actions(prepare)).toEqual([
      "clock-challenge",
      "compare-clocks",
      "clock-challenge",
      "compare-clocks",
      "clock-challenge",
      "compare-clocks",
      "select",
    ]);
  });

  it("a refused authority key is handed to the page", async () => {
    fakeClock();
    const prepare: Prepare = vi.fn(async () => {
      throw { code: "promotion.break_glass_invalid", params: { keyName: "2026-12-01 · QF7M" } };
    });
    const el = await mount(prepare);
    const refused = events(el, "recovery-key-refused");
    await vi.waitFor(() => expect(refused).toEqual([{ keyName: "2026-12-01 · QF7M" }]));
    const sent = prepare.mock.calls.length;
    vi.advanceTimersByTime(20_000);
    await el.updateComplete;
    expect(prepare).toHaveBeenCalledTimes(sent);
    expect(refused).toHaveLength(1);
    expect(el.shadowRoot!.querySelector("wt-master-key-input")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-test=compare]")).toBeNull();

    const field: Prepare = vi.fn(async () => {
      throw { code: "setup.request_invalid", params: { field: "nodeRecoverySecret" } };
    });
    const other = await mount(field);
    const named = events(other, "recovery-key-refused");
    await vi.waitFor(() => expect(named).toEqual([{}]));
  });

  it("a key refused after the wait stops the run", async () => {
    fakeClock();
    let challenges = 0;
    const answers = box();
    const prepare: Prepare = vi.fn(async (request) => {
      if ((request.proposal as { action: string }).action === "clock-challenge") challenges += 1;
      if (challenges > 1)
        throw { code: "promotion.break_glass_invalid", params: { keyName: "2026-12-01 · QF7M" } };
      return answers(request);
    });
    const el = await mount(prepare);
    const refused = events(el, "recovery-key-refused");
    const ready = events(el, "recovery-ready");
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    vi.advanceTimersByTime(92_000);
    await vi.waitFor(() => expect(refused).toEqual([{ keyName: "2026-12-01 · QF7M" }]));
    const sent = prepare.mock.calls.length;
    expect(actions(prepare)).toEqual([
      "clock-challenge",
      "compare-clocks",
      "select",
      "clock-challenge",
    ]);
    vi.advanceTimersByTime(120_000);
    await el.updateComplete;
    expect(prepare).toHaveBeenCalledTimes(sent);
    expect(refused).toHaveLength(1);
    expect(ready).toHaveLength(0);
  });

  it("clear() stops the run", async () => {
    fakeClock();
    const prepare = box();
    const el = await mount(prepare);
    const ready = events(el, "recovery-ready");
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    const sent = prepare.mock.calls.length;
    el.clear();
    vi.advanceTimersByTime(120_000);
    await el.updateComplete;
    expect(prepare).toHaveBeenCalledTimes(sent);
    expect(ready).toHaveLength(0);

    const removed = box();
    const gone = await mount(removed);
    const goneReady = events(gone, "recovery-ready");
    await vi.waitFor(() => expect(timer(gone)).toBe("1:32"));
    const goneSent = removed.mock.calls.length;
    gone.remove();
    vi.advanceTimersByTime(120_000);
    await Promise.resolve();
    expect(removed).toHaveBeenCalledTimes(goneSent);
    expect(goneReady).toHaveLength(0);
  });

  it("an entry cleared as the chosen minute arrives tells the page nothing is ready", async () => {
    fakeClock();
    let cleared = 0;
    const answers = box();
    const prepare: Prepare = vi.fn(async (request) => {
      const answer = await answers(request);
      if (answer === selected) {
        cleared += 1;
        el.clear();
      }
      return answer;
    });
    const el = await mount(prepare);
    const ready = events(el, "recovery-ready");
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    vi.advanceTimersByTime(92_000);
    await vi.waitFor(() => expect(cleared).toBe(1));
    await el.updateComplete;
    expect(ready).toHaveLength(0);
    expect(el.readCredentials()).toBeNull();
  });

  it("a failed step offers Try again", async () => {
    let fail = true;
    const answers = box([selected]);
    const prepare: Prepare = vi.fn(async (request) => {
      if (fail) {
        fail = false;
        throw new Error("box unreachable");
      }
      return answers(request);
    });
    const el = await mount(prepare);
    const ready = events(el, "recovery-ready");
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector<HTMLElement & { error: string }>("wt-form-actions")!.error,
      ).toBe("Request unsuccessful, please try again."),
    );
    const again = el.shadowRoot!.querySelector<HTMLElement>("[data-test=compare]");
    expect(again?.textContent?.trim()).toBe("Try again");
    await userEvent.click(again!);
    await vi.waitFor(() => expect(ready).toHaveLength(1));
    expect(actions(prepare)).toEqual([
      "clock-challenge",
      "clock-challenge",
      "compare-clocks",
      "select",
    ]);
  });

  it("the language changes on the waiting page", async () => {
    fakeClock();
    const el = await mount(box());
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    vi.advanceTimersByTime(2_000);
    await el.updateComplete;
    expect(timer(el)).toBe("1:30");
    el.locale = "es";
    await el.updateComplete;
    expect(text(el)).toContain("La restauración empieza sola en 1:30");
    vi.advanceTimersByTime(1_000);
    await el.updateComplete;
    expect(timer(el)).toBe("1:29");
  });

  it("Confirm the time pressed from the keyboard hands focus to the countdown that replaces it", async () => {
    fakeClock();
    const el = await mount(box([waiting, selected], noInternet));
    await pressConfirm(el);
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    const status = el.shadowRoot!.querySelector<HTMLElement>("[data-test=hour-wait] [role=status]");
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(status));
    expect(status!.textContent!.trim()).toBe(
      "The box needs a short wait to make new invoice numbers.",
    );
  });

  it("Confirm the time refused hands focus to the Check again that replaces it", async () => {
    const el = await mount(refusedAfterConfirm());
    await pressConfirm(el);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=minute-not-later]")).not.toBeNull(),
    );
    await vi.waitFor(() =>
      expect(el.shadowRoot!.activeElement).toBe(
        el.shadowRoot!.querySelector("[data-test=compare]"),
      ),
    );
  });

  it.each([
    ["a countdown", clock, "[data-test=hour-wait] [role=status]"],
    ["the clock question again", noInternet, "wt-box-time-dialog"],
  ] as const)(
    "Check again pressed from the keyboard hands focus to %s that replaces it",
    async (_answer, again, selector) => {
      fakeClock();
      const el = await mount(confirmThen("later", again));
      await pressConfirm(el);
      const compare = el.shadowRoot!.querySelector<LitElement>("[data-test=compare]")!;
      await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(compare));
      await userEvent.keyboard("{Enter}");
      await vi.waitFor(() => expect(el.shadowRoot!.querySelector(selector)).not.toBeNull());
      await vi.waitFor(() =>
        expect(el.shadowRoot!.activeElement).toBe(el.shadowRoot!.querySelector(selector)),
      );
    },
  );

  it("Confirm the time answered with the wait for a second clock hands focus to that wait", async () => {
    const el = await mount(confirmThen("second-clock"));
    await pressConfirm(el);
    const status = "[data-test=clock-wait] [role=status]";
    await vi.waitFor(() => expect(el.shadowRoot!.querySelector(status)).not.toBeNull());
    const dialog = el.shadowRoot!.querySelector("wt-box-time-dialog")!;
    expect(dialog.querySelector(status)).not.toBeNull();
    await vi.waitFor(() => expect(el.shadowRoot!.activeElement).toBe(dialog));
    expect(dialog.shadowRoot!.activeElement).toBe(dialog.shadowRoot!.querySelector("[autofocus]"));
  });

  it("answering which time is correct hands focus to the Check again left", async () => {
    const el = await mount(box([selected], { ...clock, disagreement: true }));
    const root = () => el.shadowRoot!.querySelector("wt-box-time-dialog")?.shadowRoot;
    await vi.waitFor(() => expect(root()?.querySelector("[data-box-time=server]")).toBeTruthy());
    await userEvent.click(root()!.querySelector<HTMLElement>("[data-box-time=server]")!);
    await vi.waitFor(() => {
      const check = root()?.querySelector("[data-box-time=check-again]");
      expect(check).toBeTruthy();
      expect(root()?.activeElement).toBe(check);
    });
  });

  it("keeps Close available while Yes awaits a reply", async () => {
    let release!: () => void;
    const el = await mount(
      refusedAfterConfirm(new Promise<void>((resolve) => (release = resolve))),
    );
    const cancelled = events(el, "recovery-cancel");
    try {
      await pressConfirm(el);
      const dialog = el.shadowRoot!.querySelector("wt-box-time-dialog")!;
      expect(dialog.view.kind).toBe("loading");
      await userEvent.click(
        dialog.shadowRoot!.querySelector<HTMLElement>("[data-box-time=close]")!,
      );
      expect(cancelled).toHaveLength(1);
    } finally {
      release();
    }
  });

  it("waits for a second clock when the box and internet disagree without a device reading", async () => {
    const el = await mount(
      box([selected], {
        ...clock,
        usable: clock.usable.filter((r) => r.source !== "browser"),
        disagreement: true,
      }),
    );
    await vi.waitFor(() =>
      expect(
        el.shadowRoot!.querySelector("wt-box-time-dialog [data-test=clock-wait]"),
      ).toBeTruthy(),
    );
  });

  it("focus moved to another dialog while Yes is answered stays there", async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => (release = resolve));
    const el = await mount(refusedAfterConfirm(hold));
    const elsewhere = document.createElement("dialog");
    document.body.append(elsewhere);
    hosts.push(elsewhere);
    await pressConfirm(el);
    elsewhere.showModal();
    release();
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=compare]")).not.toBeNull(),
    );
    await el.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(elsewhere);
  });

  it("an automatic entry leaves nothing unsaved", async () => {
    class Shell extends LitElement {
      readonly leave = new LeaveController(this);
      override render() {
        return html`<slot></slot>`;
      }
    }
    customElements.define("recovery-hour-automatic-shell", Shell);
    const shell = document.createElement("recovery-hour-automatic-shell") as Shell;
    document.body.append(shell);
    await shell.updateComplete;
    const register = vi.spyOn(shell.leave.coordinator, "register");
    fakeClock();
    const el = await mount(box(), { parent: shell });
    await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
    expect(register).not.toHaveBeenCalled();
    expect(shell.leave.coordinator.isDirty([el])).toBe(false);
  });
});
