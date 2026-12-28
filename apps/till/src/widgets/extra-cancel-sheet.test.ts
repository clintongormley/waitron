// Layer: the extra's Cancel sheet's steps, taps and events. The host previews, applies and asks for
// a PIN; these check only which step shows what and what each tap sends.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EMPTY_REQUIRED } from "@waitron/ui";
import { page, userEvent } from "vitest/browser";
import { actionSheetPart, slidIn } from "@waitron/ui/src/test-helpers.js";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import { codeMessage } from "../i18n/codes.js";
import { fill, setLocale, t } from "../i18n/t.js";
import type { AdjustTarget, AdjustmentChoice } from "../state/adjust-target.js";
import type { DiscountPreviewDetail } from "./discount-sheet.js";
import { sheetRefusal, cleanupWidgets, mountWidget } from "./test-helpers.js";
import type { TillExtraCancelSheet } from "./extra-cancel-sheet.js";
import "./extra-cancel-sheet.js";
import type { TillSupervisorOverrideDialog } from "./supervisor-override-dialog.js";
import { pastEarlyPress, usePressClock } from "./early-press.test-helpers.js";
import {
  expectApprovalStepFits,
  expectApprovalStepFollowsTheScreen,
  standInForFootBar,
} from "./approval-step.test-helpers.js";

usePressClock();
beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const reason = (
  id: string,
  actions: AdjustmentReason["actions"],
  over: Partial<AdjustmentReason> = {},
): AdjustmentReason => ({
  id,
  name: id,
  kind: actions.includes("cancel") ? "void" : "comp",
  actions,
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
  ...over,
});
const mistake = reason("Mistake", ["cancel"]);
const other = reason("Other", ["cancel"], { noteRequired: true });
const complaint = reason("Complaint", ["comp", "discount_percent"]);
const reasons = [mistake, other, complaint];

const cheese: AdjustTarget = {
  lineId: "l-extra",
  name: "Cheese (with Croquetas)",
  quantity: "1",
  total: "2.00",
  unitTotal: null,
  extra: true,
};

const preview = (over: Partial<AdjustmentPreview> = {}): AdjustmentPreview => ({
  reduction: "2.00",
  nominalValue: "2.00",
  needsApproval: null,
  billTotal: { before: "10.00", after: "8.00" },
  lines: [],
  ...over,
});

async function mount(props: Partial<TillExtraCancelSheet> = {}) {
  const { el } = await mountWidget<TillExtraCancelSheet>("till-extra-cancel-sheet", {
    target: cheese,
    reasons,
    ...props,
  });
  const previews: DiscountPreviewDetail[] = [];
  const confirms: AdjustmentChoice[] = [];
  const events: string[] = [];
  el.addEventListener("adjust-preview", (event) =>
    previews.push((event as CustomEvent<DiscountPreviewDetail>).detail),
  );
  el.addEventListener("adjust-confirm", (event) =>
    confirms.push((event as CustomEvent<AdjustmentChoice>).detail),
  );
  for (const name of ["adjust-back", "adjust-close"])
    el.addEventListener(name, () => events.push(name));
  await settle(el);
  await slidIn(actionSheetPart(root(el)));
  return { el, previews, confirms, events };
}
const root = (el: TillExtraCancelSheet) => el.shadowRoot!;
const sheet = (el: TillExtraCancelSheet) => root(el).querySelector("wt-step-sheet")!;
const find = <T extends Element = HTMLElement>(el: TillExtraCancelSheet, selector: string) =>
  root(el).querySelector<T & HTMLElement>(selector);
async function settle(el: TillExtraCancelSheet) {
  for (let pass = 0; pass < 2; pass++) {
    await el.updateComplete;
    await Promise.all(
      [...root(el).querySelectorAll("*")]
        .filter((node) => node.localName.includes("-"))
        .map(
          (node) => (node as HTMLElement & { updateComplete?: Promise<unknown> }).updateComplete,
        ),
    );
  }
}
async function tap(el: TillExtraCancelSheet, selector: string) {
  await settle(el);
  pastEarlyPress();
  const control = find(el, selector);
  expect(control, selector).not.toBeNull();
  await userEvent.click(page.elementLocator(control!));
  await settle(el);
}
async function type(el: TillExtraCancelSheet, value: string) {
  find(el, "wt-input")!.dispatchEvent(
    new CustomEvent("wt-change", { detail: { value }, bubbles: true, composed: true }),
  );
  await settle(el);
}
/** The host's answer to the last `adjust-preview`: busy while it is read, then its outcome. */
async function answer(
  el: TillExtraCancelSheet,
  outcome: { preview?: AdjustmentPreview; stop?: boolean; refusal?: string },
) {
  el.busy = true;
  await settle(el);
  el.busy = false;
  el.preview = outcome.preview ?? null;
  el.stop = outcome.stop ?? false;
  el.refusal = outcome.refusal ?? null;
  await settle(el);
}
const back = (el: TillExtraCancelSheet) =>
  sheet(el).shadowRoot!.querySelector<HTMLElement>(".back");
const onReasons = (el: TillExtraCancelSheet) =>
  find(el, "[data-reason]") !== null &&
  find(el, "[data-few-words-confirm]") === null &&
  find(el, "[data-cancel-confirm]") === null;

it.each([
  [{ started: true, kitchenTold: true }, "table.cancel_started"],
  [{ kitchenTold: true }, "table.cancel_extra_told"],
  [{}, "table.cancel_sent"],
] as const)("an extra marked %j leads with %s under its heading", async (marks, key) => {
  const { el } = await mount({ target: { ...cheese, ...marks } });
  expect(sheet(el).heading).toBe("Cancel Cheese (with Croquetas)");
  expect(find(el, "[data-cancel-lead]")!.textContent!.trim()).toBe(t(key));
  expect(find(el, "[data-cancel-lead]")!.hasAttribute("data-sheet-message")).toBe(true);
  expect(back(el), "the first step has no Back").toBeNull();
});

it("offers only the reasons that cancel, and says so when none does", async () => {
  const { el } = await mount();
  expect(
    [...root(el).querySelectorAll("[data-reason]")].map((row) => row.getAttribute("data-reason")),
  ).toEqual(["Mistake", "Other"]);
  const { el: none } = await mount({ reasons: [complaint] });
  expect(find(none, "[data-reason]")).toBeNull();
  expect(find(none, "[data-no-reasons]")!.textContent!.trim()).toBe(t("adjust.no_reasons"));
});

it("a tap on a reason needing no note sends adjust-preview at once, the row busy; a second tap while busy sends nothing", async () => {
  const { el, previews, confirms } = await mount();
  await tap(el, '[data-reason="Mistake"]');
  expect(previews).toEqual([{ action: "cancel", reasonId: "Mistake", note: null, oneTap: true }]);
  el.busy = true;
  await settle(el);
  expect(find(el, '[data-reason="Mistake"]')!.hasAttribute("busy")).toBe(true);
  await tap(el, '[data-reason="Mistake"]');
  await tap(el, '[data-reason="Other"]');
  expect(previews).toHaveLength(1);
  expect(confirms).toEqual([]);
});

it("stays on the reasons when the host applies the previewed cancel itself, and a tap after asks again", async () => {
  const { el, previews, confirms } = await mount();
  await tap(el, '[data-reason="Mistake"]');
  await answer(el, { preview: preview() });
  expect(onReasons(el)).toBe(true);
  expect(find(el, '[data-reason="Mistake"]')!.hasAttribute("busy")).toBe(false);
  await tap(el, '[data-reason="Mistake"]');
  expect(previews).toHaveLength(2);
  expect(confirms).toEqual([]);
});

it("a reason needing a note steps to few words, named back to the reason and the extra, and sends the trimmed note", async () => {
  const { el, previews, events } = await mount();
  await tap(el, '[data-reason="Other"]');
  expect(previews).toEqual([]);
  expect(sheet(el).heading).toBe(t("cancel.few_words"));
  expect(sheet(el).backLabel).toBe("Other · Cheese (with Croquetas)");
  await tap(el, "[data-few-words-confirm]");
  expect(previews).toEqual([]);
  expect(root(el).querySelector("wt-input")!.error).toBe(EMPTY_REQUIRED);
  expect(root(el).querySelector("[data-few-words-confirm]")).toHaveProperty("disabled", true);
  sheet(el).dispatchEvent(new CustomEvent("wt-step-sheet-back"));
  await tap(el, '[data-reason="Other"]');
  expect(root(el).querySelector("wt-input")!.error).toBe("");
  const confirm = find<HTMLElement & { variant: string }>(el, "[data-few-words-confirm]")!;
  expect(confirm.variant).toBe("danger");
  expect(confirm.textContent!.trim()).toBe("Cancel Cheese (with Croquetas)");
  await type(el, "  wrong table  ");
  await tap(el, "[data-few-words-confirm]");
  expect(previews).toEqual([
    { action: "cancel", reasonId: "Other", note: "wrong table", oneTap: true },
  ]);
  await answer(el, {});
  back(el)!.click();
  await settle(el);
  expect(onReasons(el)).toBe(true);
  expect(events).toEqual([]);
});

it("stops with the bill's before and after and a danger button when the host says the cancel would close the bill", async () => {
  const { el, confirms } = await mount({ received: "8.00" });
  await tap(el, '[data-reason="Mistake"]');
  await answer(el, { preview: preview(), stop: true });
  expect(find(el, "[data-cancel-fact]")!.textContent!.trim()).toBe(
    "The bill goes from €10.00 to €8.00",
  );
  const button = find<HTMLElement & { variant: string }>(el, "[data-cancel-confirm]")!;
  expect(button.variant).toBe("danger");
  expect(button.textContent!.trim()).toBe("Cancel Cheese (with Croquetas)");
  expect(sheet(el).backLabel).toBe("Mistake · Cheese (with Croquetas)");
  await tap(el, "[data-cancel-confirm]");
  expect(confirms).toEqual([{ action: "cancel", reasonId: "Mistake", note: null }]);
  el.busy = true;
  await settle(el);
  await tap(el, "[data-cancel-confirm]");
  expect(confirms).toHaveLength(1);
});

it("draws the stop with no heading, as the Discount sheet's stop, named for its button", async () => {
  const { el } = await mount({ received: "8.00" });
  await tap(el, '[data-reason="Mistake"]');
  await answer(el, { preview: preview(), stop: true });
  expect(find(el, "[data-cancel-confirm]")).not.toBeNull();
  expect(sheet(el).heading).toBe("");
  expect(sheet(el).shadowRoot!.querySelector("h2")).toBeNull();
  expect(sheet(el).ariaLabel).toBe("Cancel Cheese (with Croquetas)");
});

it("draws the lead in the stop's muted facts style", async () => {
  const { el } = await mount({ received: "8.00", target: { ...cheese, kitchenTold: true } });
  const token = getComputedStyle(el).getPropertyValue("--wt-color-text-muted").trim();
  const probe = document.createElement("span");
  root(el).append(probe);
  probe.style.color = token;
  const muted = getComputedStyle(probe).color;
  const style = (selector: string) => {
    const { color, fontSize, fontWeight } = getComputedStyle(find(el, selector)!);
    return { color, fontSize, fontWeight };
  };
  const lead = style("[data-cancel-lead]");
  expect(lead.color).toBe(muted);
  await tap(el, '[data-reason="Mistake"]');
  await answer(el, { preview: preview(), stop: true });
  expect(lead).toEqual(style("[data-cancel-fact]"));
});

it("draws the few-words button at the stop button's height", async () => {
  const { el } = await mount({ received: "8.00" });
  await tap(el, '[data-reason="Other"]');
  await type(el, "cold");
  const height = (selector: string) => find(el, selector)!.getBoundingClientRect().height;
  const fewWords = height("[data-few-words-confirm]");
  await tap(el, "[data-few-words-confirm]");
  await answer(el, { preview: preview(), stop: true });
  expect(fewWords).toBe(height("[data-cancel-confirm]"));
});

it("stops with the bill's before and after when what the bill has taken is unknown", async () => {
  const { el } = await mount({ received: undefined });
  await tap(el, '[data-reason="Mistake"]');
  await answer(el, { preview: preview(), stop: true });
  expect(find(el, "[data-cancel-fact]")!.textContent!.trim()).toBe(
    "The bill goes from €10.00 to €8.00",
  );
});

it("Back from the stop returns to the reasons, or to few words for a reason needing a note", async () => {
  const { el, events } = await mount({ received: "8.00" });
  await tap(el, '[data-reason="Mistake"]');
  await answer(el, { preview: preview(), stop: true });
  back(el)!.click();
  await settle(el);
  expect(onReasons(el)).toBe(true);
  await tap(el, '[data-reason="Other"]');
  await type(el, "cold");
  await tap(el, "[data-few-words-confirm]");
  await answer(el, { preview: preview(), stop: true });
  expect(find(el, "[data-cancel-confirm]")).not.toBeNull();
  back(el)!.click();
  await settle(el);
  expect(find(el, "[data-few-words-confirm]")).not.toBeNull();
  expect(events).toEqual([]);
});

const booked = {
  code: "advance.exceeds_bill" as const,
  advances: "10.00",
  mealTotal: "5.00",
  reason: "finish",
};
it.each([
  [
    "adjustment.action_not_allowed",
    "Mistake",
    "reasons",
    codeMessage("adjustment.action_not_allowed"),
  ],
  ["adjustment_reason.not_found", "Mistake", "reasons", codeMessage("adjustment_reason.not_found")],
  ["management.request_invalid", "Mistake", "reasons", "Request unsuccessful, please try again."],
  ["bill.paid", "Mistake", "reasons", codeMessage("bill.paid")],
  ["management.request_invalid", "Other", "few-words", "Request unsuccessful, please try again."],
  ["advance.exceeds_bill", "Mistake", "reasons", codeMessage("advance.exceeds_bill", "en", booked)],
] as const)(
  "the refusal %s after %s shows on the %s step as the sheet's alert",
  async (code, picked, step, words) => {
    const { el } = await mount({ refusalBooking: booked });
    await tap(el, `[data-reason="${picked}"]`);
    if (picked === "Other") {
      await type(el, "cold");
      await tap(el, "[data-few-words-confirm]");
    }
    await answer(el, { refusal: code });
    expect(sheetRefusal(sheet(el))).toBe(words);
    expect(sheet(el).querySelector(".form-message [data-danger-icon]")).not.toBeNull();
    expect(step === "reasons" ? onReasons(el) : find(el, "[data-few-words-confirm]") !== null).toBe(
      true,
    );
  },
);

it("a refusal on the stop for a reason no longer allowed goes back to the reasons", async () => {
  const { el } = await mount({ received: "8.00" });
  await tap(el, '[data-reason="Mistake"]');
  await answer(el, { preview: preview(), stop: true });
  await tap(el, "[data-cancel-confirm]");
  el.refusal = "adjustment.action_not_allowed";
  await settle(el);
  expect(onReasons(el)).toBe(true);
  expect(sheetRefusal(sheet(el))).toBe(codeMessage("adjustment.action_not_allowed"));
});

it("the refusal of a missing note lands on few words beside the note, not as the sheet's alert", async () => {
  const { el } = await mount();
  await tap(el, '[data-reason="Other"]');
  await type(el, "x");
  await tap(el, "[data-few-words-confirm]");
  await answer(el, { refusal: "adjustment.note_required" });
  expect(find(el, "[data-few-words-confirm]")).not.toBeNull();
  expect(sheetRefusal(sheet(el))).toBe("");
  expect(find<HTMLElement & { error: string }>(el, "wt-input")!.error).toBe(
    codeMessage("adjustment.note_required"),
  );
  await type(el, "cold");
  expect(find<HTMLElement & { error: string }>(el, "wt-input")!.error).toBe("");
});

it("Escape sends adjust-close, and nothing while busy", async () => {
  const { el, events } = await mount();
  await tap(el, '[data-reason="Mistake"]');
  el.busy = true;
  await settle(el);
  sheet(el).dispatchEvent(
    new CustomEvent("wt-step-sheet-dismiss", { detail: {}, bubbles: true, composed: true }),
  );
  expect(events).toEqual([]);
  el.busy = false;
  await settle(el);
  await userEvent.keyboard("{Escape}");
  expect(events).toEqual(["adjust-close"]);
});

it("in Spanish, heads the reasons with the extra's name", async () => {
  setLocale("es-ES");
  const { el } = await mount();
  expect(sheet(el).heading).toBe("Cancelar Cheese (with Croquetas)");
});

describe("the approval step", () => {
  const marta = { personId: "m-1", displayName: "Marta" };
  const step = (el: TillExtraCancelSheet) =>
    root(el).querySelector<TillSupervisorOverrideDialog>("till-supervisor-override-dialog");
  const what = (el: TillExtraCancelSheet) => find(el, "[data-approval-what]")?.textContent?.trim();
  async function askApproval(el: TillExtraCancelSheet) {
    el.approval = { authorizers: [marta], error: null, reason: "Over the bill's limit" };
    await settle(el);
  }
  async function dropApproval(el: TillExtraCancelSheet) {
    el.approval = null;
    await settle(el);
  }

  it("moves the step between the side panel and the bottom as the screen turns, keeping what was typed", async () => {
    await page.viewport(1280, 800);
    const dish = document.createElement("button");
    document.body.append(dish);
    try {
      const { el } = await mount({ anchor: dish });
      standInForFootBar(el);
      await tap(el, '[data-reason="Mistake"]');
      await answer(el, { refusal: "management.request_invalid" });
      await askApproval(el);
      await expectApprovalStepFollowsTheScreen(el);
    } finally {
      dish.remove();
      await page.viewport(1280, 900);
    }
  });

  it("on a sideways phone keeps the buttons at the sheet's foot with every key above them, what is approved muted", async () => {
    await page.viewport(844, 390);
    try {
      const { el } = await mount();
      await tap(el, '[data-reason="Mistake"]');
      await answer(el, { refusal: "management.request_invalid" });
      await askApproval(el);
      await expectApprovalStepFits(el);
    } finally {
      await page.viewport(1280, 900);
    }
  });

  it.each(["en", "es"] as const)(
    "draws Approval needed, what is approved and why in place of the reasons, with nothing else (%s)",
    async (locale) => {
      setLocale(locale);
      const { el } = await mount();
      await tap(el, '[data-reason="Mistake"]');
      await answer(el, { refusal: "management.request_invalid" });
      await askApproval(el);
      const words = `${fill(t("cancel.heading"), { dish: cheese.name })} · Mistake`;
      expect(sheet(el).heading).toBe(t("override.title"));
      expect(what(el)).toBe(words);
      expect(sheet(el).nameDetail).toBe(words);
      expect(step(el)!.hasAttribute("step")).toBe(true);
      expect(step(el)!.hasAttribute("data-sheet-keep")).toBe(true);
      expect(step(el)!.authorizers).toEqual([marta]);
      expect(
        step(el)!.shadowRoot!.querySelector("[data-override-reason]")!.textContent!.trim(),
      ).toBe("Over the bill's limit");
      expect(find(el, "[data-reason], [data-cancel-lead]")).toBeNull();
      expect(sheetRefusal(sheet(el))).toBe("");
      expect(sheet(el).backLabel).toBe("");
    },
  );

  it("goes back to the reasons after one tap when the approval goes", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Mistake"]');
    await answer(el, { preview: preview() });
    await askApproval(el);
    expect(find(el, "[data-reason]")).toBeNull();
    await dropApproval(el);
    expect(step(el)).toBeNull();
    expect(onReasons(el)).toBe(true);
    expect(sheet(el).heading).toBe("Cancel Cheese (with Croquetas)");
  });

  it("goes back to a few words with the note still there", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Other"]');
    await type(el, "cold");
    await tap(el, "[data-few-words-confirm]");
    await answer(el, { preview: preview() });
    await askApproval(el);
    expect(what(el)).toBe("Cancel Cheese (with Croquetas) · Other");
    await dropApproval(el);
    expect(find<HTMLElement & { value: string }>(el, "wt-input")!.value).toBe("cold");
  });

  it("goes back to the stop it came from, whose button sends the same cancel again", async () => {
    const { el, confirms } = await mount({ received: "8.00" });
    await tap(el, '[data-reason="Mistake"]');
    await answer(el, { preview: preview(), stop: true });
    await tap(el, "[data-cancel-confirm]");
    await askApproval(el);
    expect(find(el, "[data-cancel-confirm]")).toBeNull();
    await dropApproval(el);
    await tap(el, "[data-cancel-confirm]");
    expect(confirms).toEqual([
      { action: "cancel", reasonId: "Mistake", note: null },
      { action: "cancel", reasonId: "Mistake", note: null },
    ]);
  });

  it("passes the host's busy to the step, and a dismiss while busy closes nothing", async () => {
    const { el, events } = await mount();
    await tap(el, '[data-reason="Mistake"]');
    await answer(el, { preview: preview() });
    await askApproval(el);
    el.busy = true;
    await settle(el);
    expect(step(el)!.busy).toBe(true);
    await userEvent.keyboard("{Escape}");
    await settle(el);
    expect(events).toEqual([]);
    el.busy = false;
    await settle(el);
    expect(step(el)!.busy).toBe(false);
    await userEvent.keyboard("{Escape}");
    expect(events).toEqual(["adjust-close"]);
  });
});
