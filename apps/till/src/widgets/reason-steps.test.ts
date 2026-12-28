import { html, render } from "lit";
import { literal } from "lit/static-html.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { AdjustmentReason } from "../api/payments-api.js";
import { setLocale, t } from "../i18n/t.js";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import {
  type FewWordsStepView,
  type ReasonStepView,
  fewWordsStep,
  goStep,
  reasonStep,
} from "./reason-steps.js";
import { holdPressClock, pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const reason = (id: string, name: string, noteRequired = false): AdjustmentReason => ({
  id,
  name,
  actions: ["cancel"],
  noteRequired,
  maxPercentBp: null,
  maxAmount: null,
  kind: "void",
});
const house = reason("house", "House");
const other = reason("other", "Other", true);

async function draw(template: unknown): Promise<HTMLElement> {
  const { host } = await mountWidget<HTMLDivElement>("div", {});
  render(html`${template}`, host);
  await Promise.all(
    [...host.querySelectorAll("wt-answer-row, wt-input, wt-button")].map(
      (el) => (el as HTMLElement & { updateComplete: Promise<unknown> }).updateComplete,
    ),
  );
  return host;
}

function reasons(over: Partial<ReasonStepView> = {}) {
  const picked: (AdjustmentReason | null)[] = [];
  let retried = 0;
  const view: ReasonStepView = {
    reasons: [house, other],
    loading: false,
    need: "optional",
    sending: null,
    pick: (chosen) => picked.push(chosen),
    retry: () => (retried += 1),
    ...over,
  };
  return { view, picked, retried: () => retried };
}

const rows = (host: HTMLElement) =>
  [...host.querySelectorAll("wt-answer-row")].map((row) => row.getAttribute("label"));

async function tap(host: HTMLElement, selector: string) {
  const row = host.querySelector<HTMLElement>(selector);
  expect(row).not.toBeNull();
  await userEvent.click(page.elementLocator(row!));
}

it("the required step lists the reasons, with no No reason row", async () => {
  const { view, picked } = reasons({ need: "required" });
  const host = await draw(reasonStep(view));
  expect(rows(host)).toEqual(["House", "Other"]);
  expect(host.querySelector("[data-no-reason]")).toBeNull();
  expect(host.textContent).not.toContain(t("adjust.no_reasons"));
  await tap(host, '[data-reason="house"]');
  expect(picked).toEqual([house]);
});

it("draws a chevron on a reason that steps to a few words, and on none that finishes on the tap", async () => {
  const chevrons = (host: HTMLElement) =>
    [...host.querySelectorAll<HTMLElementTagNameMap["wt-answer-row"]>("wt-answer-row")].map(
      (row) => [row.getAttribute("label"), row.chevron],
    );
  const host = await draw(reasonStep(reasons().view));
  expect(chevrons(host)).toEqual([
    ["House", false],
    ["Other", true],
    [t("cancel.no_reason"), false],
  ]);
  const own = await draw(
    reasonStep(reasons({ reasons: null, opensStep: (chosen) => chosen.id === "house" }).view),
  );
  expect(chevrons(own)).toEqual([
    [t("find_page.retry"), false],
    [t("cancel.no_reason"), false],
  ]);
  const asked = await draw(
    reasonStep(reasons({ opensStep: (chosen) => chosen.id === "house" }).view),
  );
  expect(chevrons(asked)).toEqual([
    ["House", true],
    ["Other", false],
    [t("cancel.no_reason"), false],
  ]);
});

it("a reason that needs a note has no explanation under its name", async () => {
  const host = await draw(reasonStep(reasons().view));
  expect(host.querySelector('[data-reason="other"]')!.getAttribute("description")).toBe("");
  expect(host.querySelector('[data-reason="house"]')!.getAttribute("description")).toBe("");
});

it("the required step says no reason allows this when the list is empty", async () => {
  const host = await draw(reasonStep(reasons({ need: "required", reasons: [] }).view));
  expect(host.querySelector("[data-no-reasons] .empty-read-message")!.textContent).toBe(
    t("adjust.no_reasons"),
  );
  expect(host.querySelector("wt-answer-row")).toBeNull();
});

it("the optional step never says no reason allows this, and ends with No reason", async () => {
  const { view, picked } = reasons({ reasons: [] });
  const host = await draw(reasonStep(view));
  expect(host.querySelector("[data-no-reasons]")).toBeNull();
  expect(rows(host)).toEqual([t("cancel.no_reason")]);
  await tap(host, "[data-no-reason]");
  expect(picked).toEqual([null]);
});

it("the optional step lists the reasons with No reason last", async () => {
  const host = await draw(reasonStep(reasons().view));
  expect(rows(host)).toEqual(["House", "Other", t("cancel.no_reason")]);
});

it("names the failed reasons list", async () => {
  const host = await draw(
    reasonStep(reasons({ reasons: null, failure: { failed: "adjust.reasons_error" } }).view),
  );
  expect(host.querySelector("[data-first-read-failed]")!.textContent!.trim()).toContain(
    "The reasons could not be loaded.",
  );
});

it("No reason can be tapped while the reasons are loading", async () => {
  const { view, picked } = reasons({ reasons: null, loading: true });
  const host = await draw(reasonStep(view));
  expect(host.querySelector("[data-reasons-retry]")).toBeNull();
  await tap(host, "[data-no-reason]");
  expect(picked).toEqual([null]);
});

it("after a failed load, Retry asks again and No reason can still be tapped", async () => {
  const { view, picked, retried } = reasons({ reasons: null, loading: false });
  const host = await draw(reasonStep(view));
  expect(host.querySelector("[data-reasons-retry]")!.getAttribute("label")).toBe(
    t("find_page.retry"),
  );
  await tap(host, "[data-reasons-retry]");
  expect(retried()).toBe(1);
  await tap(host, "[data-no-reason]");
  expect(picked).toEqual([null]);
});

it("the row being sent is busy, the others are not", async () => {
  const host = await draw(reasonStep(reasons({ sending: { reasonId: "house" } }).view));
  expect(host.querySelector('[data-reason="house"]')!.hasAttribute("busy")).toBe(true);
  expect(host.querySelector('[data-reason="other"]')!.hasAttribute("busy")).toBe(false);
  expect(host.querySelector("[data-no-reason]")!.hasAttribute("busy")).toBe(false);
  const none = await draw(reasonStep(reasons({ sending: { reasonId: null } }).view));
  expect(none.querySelector("[data-no-reason]")!.hasAttribute("busy")).toBe(true);
});

function fewWords(over: Partial<FewWordsStepView> = {}) {
  const sent: string[] = [];
  const typed: string[] = [];
  const view: FewWordsStepView = {
    note: "",
    confirm: "Cancel 2 Croquettes",
    busy: false,
    refusal: "",
    error: "",
    attempted: false,
    missing: () => {},
    input: (note) => typed.push(note),
    send: (note) => sent.push(note),
    ...over,
  };
  return { view, sent, typed };
}

it("the few-words step's button sends the trimmed note", async () => {
  const { view, sent } = fewWords({ note: "  burnt on the pass  " });
  const host = await draw(fewWordsStep(view));
  const input = host.querySelector("wt-input")!;
  expect(input.maxlength).toBe(500);
  const button = host.querySelector("wt-button")!;
  expect(button.textContent!.trim()).toBe("Cancel 2 Croquettes");
  expect(button.getAttribute("variant")).toBe("danger");
  await tap(host, "[data-few-words-confirm]");
  expect(sent).toEqual(["burnt on the pass"]);
});

it("the few-words step's button cannot send a blank note", async () => {
  const { view, sent } = fewWords({ note: "   " });
  const host = await draw(fewWordsStep(view));
  expect(host.querySelector("wt-button")!.disabled).toBe(false);
  await tap(host, "[data-few-words-confirm]");
  expect(sent).toEqual([]);
});

it("typing in the few-words step reports the note", async () => {
  const { view, typed } = fewWords();
  const host = await draw(fewWordsStep(view));
  host
    .querySelector("wt-input")!
    .dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "cold" }, bubbles: true, composed: true }),
    );
  expect(typed).toEqual(["cold"]);
});

it("the few-words step's button is loading while busy", async () => {
  const host = await draw(fewWordsStep(fewWords({ note: "cold", busy: true }).view));
  expect(host.querySelector("wt-button")!.loading).toBe(true);
});

it("the few-words step shows a refusal of the note under the note", async () => {
  const host = await draw(fewWordsStep(fewWords({ error: "This reason needs a note" }).view));
  expect(host.querySelector("wt-input")!.error).toBe("This reason needs a note");
  const clear = await draw(fewWordsStep(fewWords().view));
  expect(clear.querySelector("wt-input")!.error).toBe("");
});

it("a describe option replaces each reason's line, the few-words line among them", async () => {
  const host = await draw(
    reasonStep(reasons({ need: "required", describe: (chosen) => `${chosen.name} words` }).view),
  );
  expect(host.querySelector('[data-reason="house"]')!.getAttribute("description")).toBe(
    "House words",
  );
  expect(host.querySelector('[data-reason="other"]')!.getAttribute("description")).toBe(
    "Other words",
  );
});

it("the few-words step's button can be primary", async () => {
  const host = await draw(fewWordsStep(fewWords({ note: "cold", variant: "primary" }).view));
  expect(host.querySelector("wt-button")!.getAttribute("variant")).toBe("primary");
});

it("draws the few-words step's button at the large till size, as a sheet's last-step button", async () => {
  const host = await draw(
    html`${fewWordsStep(fewWords({ note: "cold" }).view)}<wt-button
        data-large
        size="lg"
        variant="danger"
        >Cancel 2 Croquettes</wt-button
      >`,
  );
  const height = (selector: string) =>
    host.querySelector<HTMLElement>(selector)!.getBoundingClientRect().height;
  expect(height("[data-large]")).toBeGreaterThan(44);
  expect(height("[data-few-words-confirm]")).toBe(height("[data-large]"));
});

describe("the go step's button", () => {
  usePressClock();

  async function goButton({ fresh = false } = {}) {
    let presses = 0;
    const host = await draw(
      goStep({
        refusal: "",
        facts: ["The bill goes from €8.50 to €2.50"],
        mark: literal`data-fact`,
        button: html`<wt-button data-go variant="danger" @click=${() => (presses += 1)}
          >Cancel</wt-button
        >`,
      }),
    );
    const button = host.querySelector<HTMLElement>("[data-go]")!;
    button.focus();
    if (!fresh) pastEarlyPress();
    return { presses: () => presses, button };
  }

  it("is pressed once by a held Enter, and again by a fresh one", async () => {
    const { presses } = await goButton();
    await userEvent.keyboard("{Enter>5}");
    expect(presses()).toBe(1);
    await userEvent.keyboard("{Enter}");
    expect(presses()).toBe(2);
  });

  it("ignores a press that begins within half a second of it being drawn", async () => {
    holdPressClock();
    const { presses, button } = await goButton({ fresh: true });
    await userEvent.click(button);
    await userEvent.keyboard("{Enter}");
    await userEvent.keyboard("{ >1}");
    pastEarlyPress();
    await userEvent.keyboard("{/ }");
    expect(presses()).toBe(0);

    await userEvent.click(button);
    expect(presses()).toBe(1);
    await userEvent.keyboard("{Enter}");
    expect(presses()).toBe(2);
  });

  it("is pressed by a later click when an early touch became a scroll", async () => {
    holdPressClock();
    const { presses, button } = await goButton({ fresh: true });
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    button.dispatchEvent(new PointerEvent("pointercancel", { bubbles: true, composed: true }));
    pastEarlyPress();
    button.click();
    expect(presses()).toBe(1);
  });

  it("is pressed by a later click when an early Space was let go elsewhere", async () => {
    holdPressClock();
    const { presses, button } = await goButton({ fresh: true });
    await userEvent.keyboard("{ >1}");
    button.blur();
    await userEvent.keyboard("{/ }");
    pastEarlyPress();
    button.click();
    expect(presses()).toBe(1);
  });

  it("is pressed by a later click after an early key that presses nothing", async () => {
    holdPressClock();
    const { presses, button } = await goButton({ fresh: true });
    await userEvent.keyboard("a");
    pastEarlyPress();
    button.click();
    expect(presses()).toBe(1);
  });

  it("is pressed at once by a click with no press before it", async () => {
    const { presses, button } = await goButton({ fresh: true });
    button.click();
    expect(presses()).toBe(1);
  });

  it("is pressed once by a held Space on its release, and again by a fresh one", async () => {
    const { presses } = await goButton();
    await userEvent.keyboard("{ >5/}");
    expect(presses()).toBe(1);
    await userEvent.keyboard("{ }");
    expect(presses()).toBe(2);
  });
});
