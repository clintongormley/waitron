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
  instant,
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
/** The box: a challenge, an internet reading, then each queued answer to `select` in turn. */
function box(answers: unknown[] = [waiting, selected], decision: unknown = clock): Prepare {
  return vi.fn(async (request: { proposal: unknown }) => {
    const action = (request.proposal as { action: string }).action;
    if (action === "clock-challenge")
      return { id: "challenge", boxInstantMs: instant, expiresInMs: 5000 };
    if (action === "compare-clocks") return { id: "comparison", clock: decision };
    if (action === "select") return answers.length > 1 ? answers.shift() : answers[0];
    throw new Error("unexpected proposal");
  });
}
async function mount(prepare: Prepare, options: { locale?: string; parent?: HTMLElement } = {}) {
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
    confirmed: { oldBoxGone: true, soleRecovery: true },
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
    expect(el.shadowRoot!.querySelector("[data-test=selected-hour]")).toBeNull();
    expect(text(el)).not.toContain("A-0CSQW");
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
    const key = `waitron.invoiceEvidence.v1:${JSON.stringify([selection.taxId, selection.environment, "A-0CNNY"])}`;
    localStorage.setItem(
      key,
      JSON.stringify({
        taxpayerId: selection.taxId,
        environment: selection.environment,
        series: "A-0CNNY",
        invoiceNumber: "A-0CNNY/9007199254740993",
        issuedDate: "2026-10-16",
        recordEvidence: "A".repeat(64),
      }),
    );
    try {
      fakeClock();
      const el = await mount(box());
      await vi.waitFor(() => expect(timer(el)).toBe("1:32"));
      expect(el.shadowRoot!.querySelector("vf-device-invoices")).toBeNull();
      expect(el.shadowRoot!.querySelector("[data-test=device-invoices]")).toBeNull();
      expect(text(el)).not.toContain("9007199254740993");
    } finally {
      localStorage.removeItem(key);
    }
  });

  it("shows the clock question unchanged when the box cannot check its time", async () => {
    const prepare = box([selected], noInternet);
    const el = await mount(prepare);
    await vi.waitFor(() =>
      expect(el.shadowRoot!.querySelector("[data-test=clock-confirm]")).not.toBeNull(),
    );
    expect(actions(prepare)).toEqual(["clock-challenge", "compare-clocks"]);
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
      ).toBe("Could not complete this step."),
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
