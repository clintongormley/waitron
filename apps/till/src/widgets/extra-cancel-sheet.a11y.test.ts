import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import { setLocale } from "../i18n/t.js";
import type { AdjustTarget } from "../state/adjust-target.js";
import {
  sheetRefusal,
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
} from "./test-helpers.js";
import type { TillExtraCancelSheet } from "./extra-cancel-sheet.js";
import "./extra-cancel-sheet.js";

beforeEach(() => setLocale("es-ES"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const reason = (id: string, over: Partial<AdjustmentReason> = {}): AdjustmentReason => ({
  id,
  name: id,
  kind: "void",
  actions: ["cancel"],
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
  ...over,
});
const reasons = [reason("Order error"), reason("Other", { noteRequired: true })];
const target: AdjustTarget = {
  lineId: "l-extra",
  name: "Cheese (with Iberian ham croquettes)",
  quantity: "1",
  total: "2.00",
  unitTotal: null,
  extra: true,
  kitchenTold: true,
};
const preview: AdjustmentPreview = {
  reduction: "2.00",
  nominalValue: "2.00",
  needsApproval: null,
  billTotal: { before: "10.00", after: "8.00" },
  lines: [],
};

describe.each(["light", "dark"] as const)("Extra's Cancel sheet accessibility (%s)", (theme) => {
  const mount = (over: Partial<TillExtraCancelSheet> = {}) =>
    mountWidget<TillExtraCancelSheet>(
      "till-extra-cancel-sheet",
      { target, reasons, ...over },
      theme,
    );
  const root = (el: TillExtraCancelSheet) => el.shadowRoot!;
  async function settle(el: TillExtraCancelSheet) {
    await el.updateComplete;
    await Promise.all(
      [...root(el).querySelectorAll("*")]
        .filter((node) => node.localName.includes("-"))
        .map(
          (node) => (node as HTMLElement & { updateComplete?: Promise<unknown> }).updateComplete,
        ),
    );
  }
  async function tap(el: TillExtraCancelSheet, selector: string) {
    await settle(el);
    const control = root(el).querySelector<HTMLElement>(selector);
    expect(control, selector).not.toBeNull();
    await userEvent.click(page.elementLocator(control!));
    await settle(el);
  }

  it("has no violations on the reasons with the lead line", async () => {
    const { el } = await mount();
    await settle(el);
    expect(root(el).querySelector("[data-cancel-lead]")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations with no reasons", async () => {
    const { el } = await mount({ reasons: [] });
    await settle(el);
    expect(root(el).querySelector("[data-no-reasons]")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations with a reason busy", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Order error"]');
    el.busy = true;
    await settle(el);
    expect(root(el).querySelector('[data-reason="Order error"]')!.hasAttribute("busy")).toBe(true);
    await expectNoA11yViolations(el);
  });

  it("has no violations on the few-words step", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Other"]');
    expect(root(el).querySelector("wt-input")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations on the stop, then busy", async () => {
    const { el } = await mount({ received: "8.00" });
    await tap(el, '[data-reason="Order error"]');
    el.preview = preview;
    el.stop = true;
    await settle(el);
    expect(root(el).querySelector("[data-cancel-fact]")).not.toBeNull();
    await expectNoA11yViolations(el);
    el.busy = true;
    await settle(el);
    await expectNoA11yViolations(el);
  });

  it("has no violations with a refusal as the sheet's alert", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Order error"]');
    el.refusal = "adjustment_reason.not_found";
    await settle(el);
    expect(sheetRefusal(root(el).querySelector("wt-step-sheet")!)).not.toBe("");
    await expectNoA11yViolations(el);
  });
});
