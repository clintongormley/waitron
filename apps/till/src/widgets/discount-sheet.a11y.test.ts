import { sheetRefusal } from "./test-helpers.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { AdjustmentPreview, AdjustmentReason } from "../api/payments-api.js";
import { setLocale, t } from "../i18n/t.js";
import type { AdjustTarget } from "../state/adjust-target.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  discountKindRadio,
} from "./test-helpers.js";
import type { TillDiscountSheet } from "./discount-sheet.js";
import "./discount-sheet.js";

beforeEach(() => setLocale("es-ES"));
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
  kind: "comp",
  actions,
  noteRequired: false,
  maxPercentBp: null,
  maxAmount: null,
  ...over,
});
const reasons = [
  reason("Queja", ["comp", "discount_percent"], { maxPercentBp: 2000, maxAmount: "30.00" }),
  reason("Regular customer", ["discount_percent", "discount_amount"]),
  reason("Otro", ["comp", "discount_percent"], { noteRequired: true }),
];
const target: AdjustTarget = {
  lineId: "dish",
  lineIds: ["dish", "dish-2"],
  name: "Solomillo con patatas y salsa de pimienta",
  quantity: "2",
  total: "30.00",
  unitTotal: "15.00",
  extras: [
    { lineId: "egg", name: "Huevo", quantity: "1", total: "2.00", unitTotal: null, extra: true },
  ],
};
const preview: AdjustmentPreview = {
  reduction: "15.00",
  nominalValue: "15.00",
  needsApproval: null,
  billTotal: { before: "15.00", after: "0.00" },
  lines: [],
};

describe.each(["light", "dark"] as const)("Discount sheet accessibility (%s)", (theme) => {
  const mount = (over: Partial<TillDiscountSheet> = {}) =>
    mountWidget<TillDiscountSheet>(
      "till-discount-sheet",
      { target, reasons, backLabel: target.name, ...over },
      theme,
    );
  const root = (el: TillDiscountSheet) => el.shadowRoot!;
  async function settle(el: TillDiscountSheet) {
    await el.updateComplete;
    await Promise.all(
      [...root(el).querySelectorAll("*")]
        .filter((node) => node.localName.includes("-"))
        .map(
          (node) => (node as HTMLElement & { updateComplete?: Promise<unknown> }).updateComplete,
        ),
    );
  }
  async function tap(el: TillDiscountSheet, choice: string | HTMLElement) {
    await settle(el);
    const control =
      typeof choice === "string" ? root(el).querySelector<HTMLElement>(choice) : choice;
    expect(control).not.toBeNull();
    await userEvent.click(page.elementLocator(control!));
    await settle(el);
  }

  it("has no violations on the reasons with How many", async () => {
    const { el } = await mount();
    await settle(el);
    expect(root(el).querySelector("wt-count-row")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations on the few-words step", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Otro"]');
    expect(root(el).querySelector("wt-input")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations on How much while busy, then with the fact line", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Queja"]');
    el.busy = true;
    await settle(el);
    await expectNoA11yViolations(el);
    el.busy = false;
    el.preview = preview;
    await settle(el);
    expect(root(el).querySelector("[data-discount-fact]")).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("has no violations with the quick percentages and the typed field", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Queja"]');
    await tap(el, discountKindRadio(el, "percent"));
    await tap(el, "[data-quick-more]");
    expect(root(el).querySelector('wt-price-input[name="percent"]')).not.toBeNull();
    await expectNoA11yViolations(el);
  });

  it("names the … tile by the typed field it opens", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Queja"]');
    await tap(el, discountKindRadio(el, "percent"));
    const button = root(el)
      .querySelector("[data-quick-more]")!
      .shadowRoot!.querySelector("button")!;
    expect(t("adjust.percent")).toBe("Porcentaje de descuento");
    await expect
      .element(page.elementLocator(button))
      .toHaveAccessibleName("Porcentaje de descuento");
  });

  it("has no violations on the amount's typed field showing its own check after a press", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Regular customer"]');
    await tap(el, discountKindRadio(el, "amount"));
    const field = root(el).querySelector<HTMLElement & { error: string }>(
      'wt-price-input[name="amount"]',
    )!;
    field.dispatchEvent(
      new CustomEvent("wt-change", { detail: { value: "0" }, bubbles: true, composed: true }),
    );
    await settle(el);
    expect(field.error).toBe("");
    field
      .shadowRoot!.querySelector("input")!
      .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, composed: true }));
    await settle(el);
    expect(field.error).not.toBe("");
    await expectNoA11yViolations(el);
  });

  it("has no violations with a refusal as the sheet's alert", async () => {
    const { el } = await mount();
    await tap(el, '[data-reason="Queja"]');
    el.refusal = "adjustment.no_reduction";
    await settle(el);
    expect(sheetRefusal(root(el).querySelector("wt-step-sheet")!)).not.toBe("");
    await expectNoA11yViolations(el);
  });

  it("has no violations on the bill's reasons", async () => {
    const { el } = await mount({
      target: { lineId: null, name: "Cuenta", quantity: null, total: "40.00", unitTotal: null },
      backLabel: "",
    });
    await settle(el);
    await expectNoA11yViolations(el);
  });
});
