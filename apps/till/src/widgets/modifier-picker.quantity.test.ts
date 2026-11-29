import { afterEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import type { WtInput, WtButton, WtStepper } from "@waitron/ui";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { TillProduct } from "../api/menu-api.js";
import type { TillModifierPicker, ModifierConfirmDetail } from "./modifier-picker.js";
import { cleanupWidgets, mountWidget, quantityButton, stepPortionsTo } from "./test-helpers.js";
import "./modifier-picker.js";

const product: TillProduct = {
  id: "dish",
  name: "Staff soup",
  unitPrice: "5.00",
  pricingUnit: "each",
  category: null,
  allergens: null,
};
afterEach(cleanupWidgets);

it("A738 a retained Save cannot confirm after the picker becomes read-only", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    quantity: "2",
    lineDetails: true,
    initialSelections: {},
  });
  const sent: ModifierConfirmDetail[] = [];
  el.addEventListener("wt-modifier-confirm", (e) =>
    sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
  );
  await stepPortionsTo(el, 3);
  const save = el.shadowRoot!.querySelector<WtButton>(".confirm")!;
  expect(save.disabled).toBe(false);
  el.readOnly = true;
  await el.updateComplete;
  save.click();
  expect(sent).toEqual([]);
});

it.each([
  ["en-GB", "each", "2", "Quantity: 2"],
  ["es-ES", "each", "2", "Cantidad: 2"],
  ["en-GB", "weight", "0.350", "Quantity: 0.350 kg"],
  ["es-ES", "weight", "0.350", "Cantidad: 0,350 kg"],
] as const)(
  "names a sent row's quantity in %s, sold by %s, with a weighed amount's unit",
  async (locale, pricingUnit, quantity, shown) => {
    const prior = currentLocale();
    setLocale(locale);
    try {
      const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
        product: { ...product, pricingUnit },
        quantity,
        lineDetails: true,
        readOnly: true,
        initialSelections: {},
      });
      const paragraphs = [...el.shadowRoot!.querySelectorAll(".dish-options-details p")].map((p) =>
        p.textContent!.replace(/\s+/g, " ").trim(),
      );
      expect(paragraphs).toContain(shown);
    } finally {
      setLocale(prior);
    }
  },
);

it("A738 reconnecting keeps a quantity draft and its unsaved baseline", async () => {
  const { el, host } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product,
    quantity: "2",
    lineDetails: true,
    initialSelections: {},
  });
  await stepPortionsTo(el, 3);
  el.remove();
  host.appendChild(el);
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector<WtStepper>(".dish-options-foot wt-stepper")!.value).toBe(3);
  expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(false);
  const sent: ModifierConfirmDetail[] = [];
  el.addEventListener("wt-modifier-confirm", (e) =>
    sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
  );
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
  expect(sent[0]?.quantity).toBe("3");
});

it.each(["0", "-1", "2.5", "abc", "1.2.3", ""])(
  "A738 invalid whole-unit quantity %s never confirms and explains the field",
  async (value) => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      quantity: "1.5",
      lineDetails: true,
      initialSelections: {},
    });
    const field = el.shadowRoot!.querySelector<WtInput>('[name="quantity"]');
    expect(field).not.toBeNull();
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    field!.dispatchEvent(new CustomEvent("wt-change", { detail: { value } }));
    await el.updateComplete;
    el.shadowRoot!.querySelector<WtButton>(".confirm")!.click();
    await el.updateComplete;
    expect(sent).toEqual([]);
    expect(field!.error).not.toBe("");
    expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(true);
  },
);

it("A738 a decimal quantity changes Save and running price without rounding", async () => {
  const prior = currentLocale();
  setLocale("es-ES");
  try {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product: {
        ...product,
        unit: {
          id: "kg",
          staffName: "Staff unit",
          staffAbbreviation: "su",
          name: { en: "Kilograms" },
          abbreviation: { en: "kg" },
          precision: 3,
          hardwareUnit: null,
        },
      },
      quantity: "1.250",
      lineDetails: true,
      initialSelections: {},
    });
    const field = el.shadowRoot!.querySelector<WtInput>('[name="quantity"]');
    expect(field).not.toBeNull();
    await userEvent.fill(field!.shadowRoot!.querySelector("input")!, "2,375");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector<WtButton>(".confirm")!.disabled).toBe(false);
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
    expect(sent[0]?.quantity).toBe("2.375");
    expect(el.shadowRoot!.querySelector(".confirm")!.textContent).toContain("11,88");
  } finally {
    setLocale(prior);
  }
});

it("starts a read-only row's first section one --wt-space-3 below the top bar, as the note does", async () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 844);
  try {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      quantity: "1",
      lineDetails: true,
      readOnly: true,
      initialSelections: {},
      nutrition: { allergens: { milk: {} }, dietaryDeclarations: [] },
    });
    await el.updateComplete;
    const root = el.shadowRoot!;
    const bar = root.querySelector("wt-top-bar")!.getBoundingClientRect();
    const first = root.querySelector("[data-line-nutrition] h3")!.getBoundingClientRect();
    const probe = document.createElement("div");
    probe.style.blockSize = "var(--wt-space-3)";
    root.append(probe);
    const gap = probe.getBoundingClientRect().height;
    probe.remove();
    expect(gap).toBeGreaterThan(0);
    expect(root.querySelector('[data-test="line-note"]')).toBeNull();
    expect(first.top - bar.bottom).toBeCloseTo(gap, 0);
  } finally {
    await page.viewport(size.width, size.height);
  }
});

it.each([
  ["an opened row", { quantity: "2", lineDetails: true, initialSelections: {} }, 3],
  ["a new dish", { quantity: "1" }, 2],
] as const)(
  "on %s, the portion stepper refuses steps while the picker is busy, so the count shown is the count saved",
  async (_, props, stepped) => {
    const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
      product,
      ...props,
    });
    const stepper = el.shadowRoot!.querySelector<WtStepper>(".dish-options-foot wt-stepper")!;
    await userEvent.click(quantityButton(stepper, 1));
    await el.updateComplete;
    expect(stepper.value).toBe(stepped);
    el.disabled = true;
    await el.updateComplete;
    await stepper.updateComplete;
    expect
      .soft([quantityButton(stepper, -1).disabled, quantityButton(stepper, 1).disabled])
      .toEqual([true, true]);
    // A disabled button would hold userEvent until it timed out, so only an enabled one is pressed.
    if (!quantityButton(stepper, 1).disabled) await userEvent.click(quantityButton(stepper, 1));
    el.disabled = false;
    await el.updateComplete;
    const sent: ModifierConfirmDetail[] = [];
    el.addEventListener("wt-modifier-confirm", (e) =>
      sent.push((e as CustomEvent<ModifierConfirmDetail>).detail),
    );
    await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>(".confirm")!);
    expect({ shown: stepper.value, saved: sent[0]?.quantity }).toEqual({
      shown: stepped,
      saved: String(stepped),
    });
  },
);
