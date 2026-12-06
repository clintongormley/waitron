import { useLocale } from "../testing/locale-setup.js";
import { afterEach, expect, it } from "vitest";
import { cleanupWidgets, mountWidget } from "./test-helpers.js";
import { allergensFromChoices } from "./allergen-choices.js";
import { AllergenDietaryPicker } from "./allergen-dietary-picker.js";

useLocale("es-ES");

afterEach(cleanupWidgets);

it("lets a product choose each cereal and nut separately", async () => {
  const { el } = await mountWidget<AllergenDietaryPicker>("dashboard-allergen-dietary-picker", {
    value: { allergens: ["gluten:wheat", "gluten:barley"], dietary: [] },
  });
  expect(el.shadowRoot!.querySelector('[data-test="allergens-summary"]')!.textContent).toContain(
    "Trigo",
  );
  el.shadowRoot!.querySelector<HTMLElement>('[data-test="allergens-line"]')!.click();
  await el.updateComplete;
  const box =
    el.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-combobox"]>('[data-test="allergens"]')!;
  expect(box.options).toContainEqual({
    value: "nuts:walnuts",
    label: "Frutos de cáscara (Nueces)",
  });
  expect(box.options.some((o) => o.value === "gluten" || o.value === "nuts")).toBe(false);
});

it("rebuilds declarations from valid choices without duplicating kinds", () => {
  const result = allergensFromChoices([
    "gluten:wheat",
    "gluten:barley",
    "milk",
    "gluten:wheat",
    "nuts:walnuts",
    "gluten",
    "milk:wheat",
    "unknown",
  ]);
  expect(result).toEqual({
    gluten: { kinds: ["wheat", "barley"] },
    milk: {},
    nuts: { kinds: ["walnuts"] },
  });
});
