import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import type { WtChoiceTile } from "@waitron/ui";
import { offeredExtra, side, sirloin } from "../../test/dish-options.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale, t } from "../i18n/t.js";
import type { MenuFilters } from "../menu-filter.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import {
  cleanupWidgets,
  expectNoA11yViolations,
  mountWidget,
  pageAt,
  resetPage,
} from "./test-helpers.js";
import "./modifier-picker.js";

const noNuts: MenuFilters = { diets: [], exclude: { nuts: "all" } };

/** A required bread with its default, which an operator can untick to leave the group unmet. */
const withBread: TillProduct = {
  ...sirloin,
  offeredModifiers: [
    ...sirloin.offeredModifiers!,
    {
      kind: "extras",
      id: "bread",
      name: "Bread",
      customerName: { es: "Pan" },
      kitchenName: "Bread KDS",
      minPicks: 1,
      maxPicks: 1,
      items: [offeredExtra("white", "White", "0.00"), offeredExtra("rye", "Rye", "0.50")],
    },
  ],
};

/** A default topping the diet filter excludes, so the panel asks before removing it. */
const withWalnuts: TillProduct = {
  ...sirloin,
  offeredModifiers: [
    {
      ...side,
      id: "topping",
      name: "Topping",
      items: [
        offeredExtra("walnuts", "Walnuts", "1.00", {
          preselected: true,
          addAllergens: { nuts: { kinds: ["walnuts"] } },
        }),
        offeredExtra("seeds", "Seeds", "0.50", { addAllergens: {} }),
      ],
    },
  ],
};

beforeEach(async () => {
  setLocale("en");
  await pageAt(390, 844);
});
afterEach(async () => {
  cleanupWidgets();
  await resetPage();
});

async function mount(theme: "light" | "dark", product = sirloin, filters?: MenuFilters) {
  const { el, host } = await mountWidget<TillModifierPicker>(
    "till-modifier-picker",
    { product, ...(filters ? { filters } : {}) },
    theme,
  );
  await el.shadowRoot!.querySelector("wt-dialog")!.updateComplete;
  return { el, host };
}

const tap = async (el: TillModifierPicker, id: string) => {
  el.shadowRoot!.querySelector<WtChoiceTile>(`#${id}`)!.click();
  await el.updateComplete;
};

describe.each(["light", "dark"] as const)("the dish options panel (%s theme)", (theme) => {
  it("has no violations as it opens, defaults chosen", async () => {
    const { host } = await mount(theme);
    await expectNoA11yViolations(host);
  });

  it("has no violations with a required group unmet and Add greyed", async () => {
    const { el, host } = await mount(theme, withBread);
    el.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".choice-group .error")).not.toBeNull();
    expect(
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".confirm")!.disabled,
    ).toBe(true);
    await expectNoA11yViolations(host);
  });

  it("has no violations with a list at its maximum, its other tiles disabled", async () => {
    const { el, host } = await mount(theme);
    await tap(el, "pick-side-chips");
    await tap(el, "pick-side-salad");
    expect(el.shadowRoot!.querySelector<WtChoiceTile>("#pick-side-rice")!.disabled).toBe(true);
    await expectNoA11yViolations(host);
  });

  it("has no violations while it asks whether to remove an excluded default", async () => {
    const { el, host } = await mount(theme, withWalnuts, noNuts);
    expect(el.shadowRoot!.querySelector(".allergen-removal")!.textContent).toContain("Walnuts");
    await expectNoA11yViolations(host);
  });
});

it("names each group by its heading and rule", async () => {
  const { el } = await mount("light");
  const panel = page.elementLocator(el);
  for (const name of [
    `Doneness, ${t("modifier.rule_one")}`,
    `Sauce, ${t("modifier.rule_up_to_one")}`,
    `Side, ${t("modifier.rule_up_to").replace("{n}", "2")}`,
    `Cheese, ${t("modifier.rule_optional")}`,
  ])
    await expect.element(panel.getByRole("group", { name, exact: true })).toBeInTheDocument();
});

it("names an extra's tile by its name, the amount one pick supplies and its price", async () => {
  const { el } = await mount("light");
  const panel = page.elementLocator(el);
  await expect
    .element(panel.getByRole("button", { name: "Pepper 1 ea +€1.50", exact: true }))
    .toBeInTheDocument();
  await expect
    .element(panel.getByRole("button", { name: "Bearnaise 1 ea Eggs +€1.50", exact: true }))
    .toBeInTheDocument();
});
