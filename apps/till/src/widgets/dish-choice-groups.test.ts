import { afterEach, describe, expect, it, vi } from "vitest";
import { render, type TemplateResult } from "lit";
import { page } from "vitest/browser";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { formatMoney, allergenName } from "@waitron/shared";
import {
  currentContentLanguages,
  setContentLanguages,
  type WtChoiceTile,
  type WtStepper,
} from "@waitron/ui";
import { currentLocale, setLocale } from "../i18n/t.js";
import type { OfferedExtraItem, OfferedExtrasList, OfferedOptionsList } from "../api/client.js";
import {
  dishChoiceGroupStyles,
  extraChoiceName,
  renderExtraChoices,
  renderOptionChoices,
  renderVariantChoices,
} from "./dish-choice-groups.js";

it("marks the list only below its minimum portion count", async () => {
  const list = { ...sides([item("chips", "0.00", { maxQuantity: 3 })]), minPicks: 2, maxPicks: 3 };
  for (const count of [1, 2]) {
    const host = await drawn(
      renderExtraChoices({ ...extrasProps(list, { chips: count }), attemptedTotal: count }),
    );
    expect(host.querySelector(".required")?.textContent).toBe("*");
    expect(host.querySelector(".error") !== null).toBe(count === 1);
  }
});

const hosts: HTMLElement[] = [];
afterEach(() => {
  for (const host of hosts.splice(0)) host.remove();
});

async function drawn(template: TemplateResult): Promise<HTMLElement> {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  render(template, host);
  await Promise.all(
    [...host.querySelectorAll<HTMLElement & { updateComplete?: Promise<unknown> }>("*")].map(
      (el) => el.updateComplete,
    ),
  );
  return host;
}

const tile = (host: HTMLElement, id: string) => host.querySelector<WtChoiceTile>(`#${id}`)!;

const item = (
  productId: string,
  price: string,
  over: Partial<OfferedExtraItem> = {},
): OfferedExtraItem => {
  const name = productId[0]!.toUpperCase() + productId.slice(1);
  return {
    productId,
    name,
    customerName: { en: `${name} on the menu` },
    kitchenName: `${name} KDS`,
    presentation: {
      name,
      customerName: { en: `${name} on the menu` },
      kitchenName: `${name} KDS`,
      variantName: null,
      variantCustomerName: null,
      variantKitchenName: null,
    },
    portion: "1",
    unit: {
      id: EACH_UNIT_ID,
      staffName: "Each",
      staffAbbreviation: "ea",
      name: { en: "Each" },
      abbreviation: { en: "ea" },
      precision: 0,
      hardwareUnit: null,
    },
    price,
    maxQuantity: 1,
    preselected: false,
    addAllergens: null,
    suitableFor: [],
    ...over,
  };
};

const sides = (items: OfferedExtraItem[]): OfferedExtrasList => ({
  kind: "extras",
  id: "sides",
  name: "Side",
  customerName: { en: "Side on the menu" },
  kitchenName: "Side KDS",
  minPicks: 0,
  maxPicks: 2,
  items,
});

const answer = (id: string, name: string) => ({
  id,
  name,
  customerName: { en: `${name} on the menu` },
  kitchenName: `${name} KDS`,
  available: true,
});

const doneness: OfferedOptionsList = {
  kind: "options",
  id: "doneness",
  name: "Doneness",
  customerName: { en: "Doneness on the menu" },
  kitchenName: "Doneness KDS",
  defaultLabelId: "medium",
  labels: [answer("rare", "Rare"), answer("medium", "Medium")],
};

const extrasProps = (list: OfferedExtrasList, counts: Record<string, number> = {}) => ({
  list,
  countOf: (productId: string) => counts[productId] ?? 0,
  atListMax: false,
  onToggle: vi.fn(),
  onCount: vi.fn(),
});

describe("an options group", () => {
  it("is a group named by its heading and its rule", async () => {
    const host = await drawn(
      renderOptionChoices({ list: doneness, selectedId: "medium", onPick: () => {} }),
    );
    const group = host.querySelector('[role="group"]')!;
    expect(group.getAttribute("aria-label")).toBe("Doneness, Choose one");
    expect(group.querySelector(".choice-heading-name")!.textContent!.trim()).toBe("Doneness");
    expect(group.querySelector(".choice-heading-rule")!.textContent!.trim()).toBe("Choose one");
  });

  it("draws one tile per answer under today's ids, with the chosen one selected and no hint", async () => {
    const onPick = vi.fn();
    const host = await drawn(renderOptionChoices({ list: doneness, selectedId: "medium", onPick }));
    expect(tile(host, "label-doneness-rare").label).toBe("Rare");
    expect(tile(host, "label-doneness-rare").selected).toBe(false);
    expect(tile(host, "label-doneness-medium").selected).toBe(true);
    expect(tile(host, "label-doneness-medium").hint).toBe("");
    tile(host, "label-doneness-rare").click();
    expect(onPick).toHaveBeenCalledWith("rare");
  });

  it("refuses a list with no available answers", async () => {
    const host = await drawn(
      renderOptionChoices({
        list: { ...doneness, labels: [] },
        selectedId: undefined,
        onPick: () => {},
      }),
    );
    expect(host.querySelector('[role="alert"]')!.textContent).toContain(
      "No available choices. This product cannot be added.",
    );
  });
});

describe("a size group", () => {
  const variants = [
    { id: "half", name: "Half", unitPrice: "6.00", pricingUnit: "each", available: true },
    { id: "whole", name: "Whole", unitPrice: "11.50", pricingUnit: "each", available: false },
  ] as const;

  it("hints each size with its full price, never an added amount", async () => {
    const host = await drawn(
      renderVariantChoices({ variants, selectedId: "half", onPick: () => {} }),
    );
    expect(host.querySelector('[role="group"]')!.getAttribute("aria-label")).toBe(
      "Variant, Choose one",
    );
    expect(tile(host, "variant-half").hint).toBe(formatMoney("6.00", currentLocale()));
    expect(tile(host, "variant-whole").hint).toBe(formatMoney("11.50", currentLocale()));
    expect(tile(host, "variant-half").hint.startsWith("+")).toBe(false);
  });

  it.each([
    ["en-GB", "€48.00/kg", "€12.00"],
    ["es-ES", "48,00\u00a0€/kg", "12,00\u00a0€"],
  ])(
    "hints a weighed size with its unit beside a counted one in %s",
    async (locale, kilo, piece) => {
      const before = currentLocale();
      setLocale(locale);
      try {
        const sizes = [
          { id: "cut", name: "Cut", unitPrice: "48.00", pricingUnit: "weight", available: true },
          { id: "plate", name: "Plate", unitPrice: "12.00", pricingUnit: "each", available: true },
        ] as const;
        const host = await drawn(
          renderVariantChoices({ variants: sizes, selectedId: "cut", onPick: () => {} }),
        );
        expect(tile(host, "variant-cut").hint).toBe(kilo);
        expect(tile(host, "variant-plate").hint).toBe(piece);
      } finally {
        setLocale(before);
      }
    },
  );

  it("selects the chosen size and disables one not available", async () => {
    const onPick = vi.fn();
    const host = await drawn(renderVariantChoices({ variants, selectedId: "half", onPick }));
    expect(tile(host, "variant-half").selected).toBe(true);
    expect(tile(host, "variant-half").disabled).toBe(false);
    expect(tile(host, "variant-whole").disabled).toBe(true);
    tile(host, "variant-half").click();
    expect(onPick).toHaveBeenCalledWith("half");
  });
});

describe("an extras group", () => {
  it("is named by its heading and its own rule", async () => {
    const host = await drawn(renderExtraChoices(extrasProps(sides([item("chips", "0.00")]))));
    expect(host.querySelector('[role="group"]')!.getAttribute("aria-label")).toBe(
      "Side, Choose up to 2",
    );
  });

  it("hints a priced extra with the amount it adds and a free one with nothing", async () => {
    const host = await drawn(
      renderExtraChoices(extrasProps(sides([item("chips", "0.00"), item("peppers", "1.50")]))),
    );
    expect(tile(host, "pick-sides-peppers").hint).toBe(`+${formatMoney("1.50", currentLocale())}`);
    expect(tile(host, "pick-sides-chips").hint).toBe("");
    expect(tile(host, "pick-sides-chips").label).toBe("Chips");
  });

  it("labels the built-in piece unit in Spanish with Catalan-only menu content", async () => {
    const locale = currentLocale();
    const languages = currentContentLanguages();
    setLocale("es-ES");
    setContentLanguages({ defaultLanguage: "ca", languages: ["ca"] });
    try {
      const piece = {
        ...item("bread", "0.80").unit!,
        id: "00000000-0000-0000-0000-000000000001",
        abbreviation: { en: "ea", es: "ud", ca: "u" },
      };
      const host = await drawn(
        renderExtraChoices(
          extrasProps(sides([item("bread", "0.80", { portion: "2", unit: piece })])),
        ),
      );
      expect(
        tile(host, "pick-sides-bread").querySelector(".choice-portion")!.textContent!.trim(),
      ).toBe("2 ud");
    } finally {
      setLocale(locale);
      setContentLanguages(languages);
    }
  });

  it("carries an extra's portion, then its allergen marks, in the tile's detail slot", async () => {
    const host = await drawn(
      renderExtraChoices(
        extrasProps(
          sides([
            item("walnuts", "1.00", { addAllergens: { nuts: { kinds: ["walnuts"] } } }),
            item("chips", "0.00", { addAllergens: {} }),
          ]),
        ),
      ),
    );
    const detail = tile(host, "pick-sides-walnuts").querySelector('[slot="detail"]')!;
    expect(detail.firstElementChild!.textContent!.trim()).toBe("1 ea");
    expect(detail.querySelector('[data-test="pick-sides-walnuts-allergens"]')).not.toBeNull();
    expect(detail.textContent!.replace(/\s+/g, " ").trim()).toBe(
      `1 ea ${allergenName("nuts", currentLocale())}`,
    );
    const plain = tile(host, "pick-sides-chips").querySelector('[slot="detail"]')!;
    expect(plain.textContent!.trim()).toBe("1 ea");
    expect(plain.querySelector('[data-test="pick-sides-chips-allergens"]')).toBeNull();
  });

  it("draws an extra's amount only when it is not a single piece, keeping it in the tile's name", async () => {
    const grams = {
      id: "g",
      staffName: "Grams",
      staffAbbreviation: "g",
      name: { en: "Grams" },
      abbreviation: { en: "g" },
      precision: 0,
      hardwareUnit: null,
      measure: true,
    } as OfferedExtraItem["unit"];
    const outer = document.createElement("div");
    document.body.append(outer);
    hosts.push(outer);
    const root = outer.attachShadow({ mode: "open" });
    root.adoptedStyleSheets = [dishChoiceGroupStyles.styleSheet!];
    const host = document.createElement("div");
    root.append(host);
    render(
      renderExtraChoices(
        extrasProps(
          sides([
            item("chips", "0.00"),
            item("prawns", "3.00", { portion: "2" }),
            item("ham", "4.00", { portion: "200", unit: grams }),
            item("bread", "0.80", { maxQuantity: 3 }),
          ]),
        ),
      ),
      host,
    );
    await Promise.all(
      [...host.querySelectorAll<WtChoiceTile>("wt-choice-tile")].map((el) => el.updateComplete),
    );
    const portion = (id: string) => host.querySelector<HTMLElement>(`#${id} .choice-portion`)!;
    const shown = (element: HTMLElement) => element.getBoundingClientRect().width > 1;
    expect(portion("pick-sides-chips").textContent!.trim()).toBe("1 ea");
    expect(shown(portion("pick-sides-chips"))).toBe(false);
    expect(shown(portion("pick-sides-bread"))).toBe(false);
    expect(portion("pick-sides-prawns").textContent!.trim()).toBe("2 ea");
    expect(shown(portion("pick-sides-prawns"))).toBe(true);
    expect(portion("pick-sides-ham").textContent!.trim()).toBe("200 g");
    expect(shown(portion("pick-sides-ham"))).toBe(true);
    const chips = tile(host, "pick-sides-chips").shadowRoot!.querySelector("button")!;
    expect(page.getByRole("button", { name: "Chips 1 ea" }).query()).toBe(chips);
  });

  it("says a weighed extra's portion in grams, and in a venue's own unit as saved", async () => {
    const own = {
      ...item("x", "0.00").unit!,
      staffAbbreviation: "tub",
      abbreviation: {},
      precision: 3,
    };
    const kilograms = { ...own, staffAbbreviation: "kg", hardwareUnit: "kg" as const };
    expect(extraChoiceName(item("ham", "1.00", { portion: "0.050", unit: kilograms }))).toBe(
      "Ham · 50 g",
    );
    expect(extraChoiceName(item("ham", "1.00", { portion: "0.050", unit: own }))).toBe(
      "Ham · 0.050 tub",
    );
  });

  it("draws no small line for an extra naming neither an amount nor allergens", async () => {
    const unmeasured = { portion: undefined, unit: undefined } as unknown as OfferedExtraItem;
    const host = await drawn(
      renderExtraChoices(
        extrasProps(
          sides([
            item("water", "0.00", unmeasured),
            item("walnuts", "1.00", { ...unmeasured, addAllergens: { nuts: {} } }),
          ]),
        ),
      ),
    );
    expect(tile(host, "pick-sides-water").label).toBe("Water");
    expect(tile(host, "pick-sides-water").querySelector('[slot="detail"]')).toBeNull();
    const detail = tile(host, "pick-sides-walnuts").querySelector('[slot="detail"]')!;
    expect(detail.querySelector(".choice-portion")).toBeNull();
    expect(detail.textContent!.trim()).toBe(allergenName("nuts", currentLocale()));
  });

  it("selects a picked extra, toggles on a tap, and disables the unpicked ones at the list's maximum", async () => {
    const props = {
      ...extrasProps(sides([item("chips", "0.00"), item("rice", "0.00")]), { chips: 1 }),
      atListMax: true,
    };
    const host = await drawn(renderExtraChoices(props));
    expect(tile(host, "pick-sides-chips").selected).toBe(true);
    expect(tile(host, "pick-sides-chips").disabled).toBe(false);
    expect(tile(host, "pick-sides-rice").selected).toBe(false);
    expect(tile(host, "pick-sides-rice").disabled).toBe(true);
    tile(host, "pick-sides-chips").click();
    expect(props.onToggle).toHaveBeenCalledWith("chips", false);
  });

  it("tells a tap on an unpicked extra to pick it", async () => {
    const props = extrasProps(sides([item("rice", "0.00")]));
    const host = await drawn(renderExtraChoices(props));
    tile(host, "pick-sides-rice").click();
    expect(props.onToggle).toHaveBeenCalledWith("rice", true);
  });

  it.each([3, null])(
    "draws an extra allowed %s times as a full-width counted row with a stepper, not a tile",
    async (maxQuantity) => {
      const props = extrasProps(
        sides([
          item("bread", "0.80", {
            maxQuantity,
            addAllergens: { gluten: { kinds: ["wheat"] } },
          }),
        ]),
        { bread: 2 },
      );
      const host = await drawn(renderExtraChoices(props));
      expect(host.querySelector("wt-choice-tile")).toBeNull();
      const row = host.querySelector<HTMLElement>("#pick-sides-bread")!;
      expect(row.classList.contains("counted-choice")).toBe(true);
      expect(row.querySelector(".counted-choice-name")!.textContent!.trim()).toBe("Bread");
      const detail = row.querySelector('.counted-choice-label [slot="detail"]')!;
      expect(detail.firstElementChild!.textContent!.trim()).toBe("1 ea");
      expect(detail.textContent!.replace(/\s+/g, " ").trim()).toBe(
        `1 ea ${allergenName("gluten", currentLocale())}`,
      );
      expect(row.querySelector(".counted-choice-hint")!.textContent!.trim()).toBe(
        `+${formatMoney("0.80", currentLocale())}`,
      );
      expect(row.querySelector('[data-test="pick-sides-bread-allergens"]')).not.toBeNull();
      const stepper = row.querySelector<WtStepper>("wt-stepper")!;
      expect(stepper.value).toBe(2);
      expect(stepper.min).toBe(0);
      expect(stepper.max).toBe(maxQuantity);
      expect(stepper.label).toBe("Bread");
      stepper.dispatchEvent(
        new CustomEvent("wt-change", { detail: { value: 3 }, bubbles: true, composed: true }),
      );
      expect(props.onCount).toHaveBeenCalledWith("bread", 3);
    },
  );

  it("stops a counted row's + at the list's maximum", async () => {
    const props = {
      ...extrasProps(sides([item("bread", "0.80", { maxQuantity: 3 })]), { bread: 2 }),
      atListMax: true,
    };
    const host = await drawn(renderExtraChoices(props));
    expect(host.querySelector<WtStepper>("#pick-sides-bread wt-stepper")!.max).toBe(2);
  });

  it("draws a free counted extra with no hint", async () => {
    const host = await drawn(
      renderExtraChoices(extrasProps(sides([item("bread", "0.00", { maxQuantity: 3 })]))),
    );
    expect(host.querySelector("#pick-sides-bread .counted-choice-hint")).toBeNull();
  });

  it("words its heading in Spanish", async () => {
    const before = currentLocale();
    setLocale("es-ES");
    try {
      const host = await drawn(renderExtraChoices(extrasProps(sides([item("chips", "0.00")]))));
      expect(host.querySelector('[role="group"]')!.getAttribute("aria-label")).toBe(
        "Side, Elige hasta 2",
      );
    } finally {
      setLocale(before);
    }
  });
});
