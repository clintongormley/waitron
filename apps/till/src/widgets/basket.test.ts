import { dish as listedDish } from "../screens/till-table-order-screen.sent-prices.test-helpers.js";
import { page, userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";
import { endSlideOf } from "@waitron/ui/src/test-helpers.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { currentLocale, setLocale, t } from "../i18n/t.js";
import { type WtTextarea, currentContentLanguages, setContentLanguages } from "@waitron/ui";
import { formatMoney, allergenName } from "@waitron/shared";
import {
  choiceSelected,
  cleanupWidgets,
  expectNoA11yViolations,
  expectSlidesAway,
  mountWidget,
} from "./test-helpers.js";
import { TillBasket } from "./basket.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import { productAsVariant } from "../state/order-line.js";
import type { OfferedExtraItem, OfferedModifier } from "../api/client.js";
import { sellingValuesOf, type TillProduct } from "../api/menu-api.js";
import type { SelectedExtra } from "../state/working-order.js";

/**
 * One product an extras list offers. Its three names are DIFFERENT texts, so a surface reading the
 * customer or kitchen wording where it should read the staff name fails (CLAUDE.md §3).
 */
function offeredItem(
  productId: string,
  staff: string,
  price: string,
  declarations: Partial<Pick<OfferedExtraItem, "addAllergens" | "suitableFor">> = {},
): OfferedExtraItem {
  return {
    presentation: {
      name: staff,
      customerName: { es: `${staff} menu` },
      kitchenName: `${staff} KDS`,
      variantName: null,
      variantCustomerName: null,
      variantKitchenName: null,
    },
    portion: "1",
    unit: {
      staffName: "Staff unit",
      staffAbbreviation: "su",
      name: { en: "Each", es: "Each (es)", ca: "Each (ca)", eu: "Each (eu)", gl: "Each (gl)" },
      hardwareUnit: null,
      id: "00000000-0000-0000-0000-000000000001",
      abbreviation: { en: "ea", es: "pc", ca: "u", eu: "u", gl: "u" },
      precision: 0,
    },
    productId,
    name: staff,
    customerName: { es: `${staff} menu` },
    kitchenName: `${staff} KDS`,
    price,
    maxQuantity: 3,
    preselected: false,
    addAllergens: null,
    suitableFor: [],
    ...declarations,
  };
}

/** One extras list on offer, holding the given products. */
function offeredExtras(id: string, staff: string, items: OfferedExtraItem[]): OfferedModifier {
  return {
    kind: "extras",
    id,
    name: staff,
    customerName: { es: `${staff} menu` },
    kitchenName: `${staff} KDS`,
    minPicks: 0,
    maxPicks: null,
    items,
  };
}

/** One pick of an offered product, as a confirmed line carries it. */
function pick(listId: string, item: OfferedExtraItem, quantity = 1): SelectedExtra {
  return { listId, productId: item.productId, name: item.name, price: item.price, quantity };
}

const coffee: TillProduct = {
  id: "coffee",
  name: "Coffee",
  customerName: { es: "Coffee for the customer" },
  pricingUnit: "each",
  unitPrice: "1.50",
  category: null,
  allergens: null,
};

const ham: TillProduct = {
  id: "ham",
  name: "Ham",
  customerName: { es: "Ham for the customer" },
  pricingUnit: "weight",
  unitPrice: "10.00",
  category: "cured meats",
  allergens: null,
};

afterEach(cleanupWidgets);

describe("till-basket", () => {
  it("names a retrieved AND a new line by the staff name, whatever the content languages say", async () => {
    // The till's operator reads the venue's internal name. Both products here carry customer text in
    // the locale the till is showing AND in the only enabled content language, so a basket that
    // resolved a customer map would read "Village loaf (customer)" and "Country bread (customer)" instead.
    const previousLocale = currentLocale();
    setLocale("en-GB");
    setContentLanguages({ defaultLanguage: "ca", languages: ["ca"] });
    try {
      const store = new WorkingOrderStore();
      store.loadFrom("held", [
        {
          workingOrderLineId: "stored-line",
          product: {
            ...coffee,
            name: "Village bread",
            customerName: { "en-GB": "Village loaf (customer)", ca: "Village loaf (customer)" },
          },
          quantity: "1",
          extras: [
            {
              listId: "list-spread",
              productId: "p-butter",
              name: "Butter",
              price: "0.50",
              quantity: 1,
            },
          ],
        },
      ]);
      store.addProduct(
        {
          ...coffee,
          id: "fresh",
          name: "Bread",
          customerName: { "en-GB": "Country bread (customer)", ca: "Country bread (customer)" },
        },
        "1",
      );
      const { el } = await mountWidget<TillBasket>("till-basket", { store });
      expect(
        [...el.shadowRoot!.querySelectorAll(".line > .name")].map((node) => node.textContent),
      ).toEqual(["Village bread", "Bread"]);
      expect(el.shadowRoot!.querySelector(".option .name")!.textContent).toContain("Butter");
      expect(el.shadowRoot!.querySelector(".step-inc")!.getAttribute("aria-label")).toContain(
        "Village bread",
      );
    } finally {
      setLocale(previousLocale);
    }
  });

  it("names the line by the chosen variant's staff name, not its customer translation", async () => {
    const previousLocale = currentLocale();
    setLocale("es-ES");
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    try {
      const store = new WorkingOrderStore();
      store.addProduct(
        {
          ...coffee,
          variantId: "large",
          variantName: "Large",
          variantCustomerName: { es: "Large cup", "es-ES": "Large cup" },
        },
        "1",
      );
      const { el } = await mountWidget<TillBasket>("till-basket", { store });
      expect(el.shadowRoot!.querySelector(".line > .name")!.textContent).toBe("Coffee (Large)");
    } finally {
      setLocale(previousLocale);
    }
  });

  it("registers as a custom element", () => {
    expect(customElements.get("till-basket")).toBe(TillBasket);
  });

  it("shows the empty placeholder when there are no lines", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.querySelectorAll(".line")).toHaveLength(0);
    const message = el.shadowRoot!.querySelector('[role="status"]')!;
    expect(message.textContent).toBe(t("basket.empty"));
    expect(getComputedStyle(message).textAlign).toBe("center");
  });

  it("renders a row per line with name, quantity and gross line total", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const rows = el.shadowRoot!.querySelectorAll(".line");
    expect(rows).toHaveLength(1);
    expect(rows[0]!.textContent).toContain("Coffee");
    expect(rows[0]!.textContent).toContain("2");
    // 1.50 × 2, rounded to money scale.
    expect(rows[0]!.textContent).toContain(formatMoney("3.00", currentLocale()));
  });

  it("keeps the amount button for a weighed dish until it is sent", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(ham, "0.320");
    const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
    const button = () => el.shadowRoot!.querySelector("wt-button[data-edit-amount]");
    expect(button()?.textContent?.trim()).toBe("320 g");
    store.loadFrom("bill", [{ ...store.lines[0]!, workingOrderLineId: "sent" }], undefined, 4);
    el.storedLines = {
      orderId: "bill",
      revision: 4,
      lines: [
        {
          ...listedDish,
          id: "sent",
          productId: ham.id,
          quantity: "0.320",
          unitPrecision: 3,
          unitName: { en: "kg" },
          sentAt: "2026-11-12T08:00:00Z",
        },
      ],
    };
    await el.updateComplete;
    expect(button()).toBeNull();
    expect(el.shadowRoot!.querySelector(".product-name")?.textContent).toBe(
      ham.name + "\u00a0320\u00a0g",
    );
  });

  it("labels a weight line's quantity in grams and prices it by weight", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(ham, "0.320");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const row = el.shadowRoot!.querySelector(".line")!;
    expect(row.textContent).toContain("320\u00a0g");
    expect(row.textContent).not.toContain("kg");
    // 10.00 × 0.320 = 3.20.
    expect(row.textContent).toContain(formatMoney("3.20", currentLocale()));
  });

  it("re-renders when the store changes after mount", async () => {
    const store = new WorkingOrderStore();
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.textContent).toContain(t("basket.empty"));
    store.addProduct(coffee, "1");
    await el.updateComplete;
    expect(el.shadowRoot!.querySelectorAll(".line")).toHaveLength(1);
  });

  it("a remove control drops its own line from the basket", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    store.addProduct(ham, "0.100");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const removeButtons = el.shadowRoot!.querySelectorAll<HTMLElement>(".remove");
    expect(removeButtons).toHaveLength(2);
    removeButtons[0]!.click();
    await el.updateComplete;
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]!.product).toBe(ham);
  });

  it("a sold-out row disables plus", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    store.setBlocked(["unavailable"]);
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.querySelector<HTMLButtonElement>(".step-inc")!.disabled).toBe(true);
  });

  it("period selection disables plus while keeping decrease and remove usable", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    store.canSelectProduct = () => false;
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const plus = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".step-inc")!;
    expect(plus.disabled).toBe(true);
    const minus = el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".step-dec")!;
    expect(minus.disabled).toBe(false);
    minus.click();
    await el.updateComplete;
    expect(store.lines[0]?.quantity).toBe("1");
    el.shadowRoot!.querySelector<HTMLElement>(".remove")!.click();
    expect(store.lines).toEqual([]);
  });

  it("an each line renders a −/count/+ stepper and + increments the line quantity via the store", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const row = el.shadowRoot!.querySelector(".line")!;
    expect(row.querySelector(".count")!.textContent).toContain("2");
    row.querySelector<HTMLElement>(".step-inc")!.click();
    await el.updateComplete;
    expect(store.lines[0]!.quantity).toBe("3");
    expect(el.shadowRoot!.querySelector(".count")!.textContent).toContain("3");
  });

  it("the − step decrements the line quantity but is DISABLED at quantity 1 (delete is via ×, not −)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const dec = () =>
      el.shadowRoot!.querySelector<HTMLElement & { disabled: boolean }>(".step-dec")!;
    expect(dec().disabled).toBe(false);
    dec().click();
    await el.updateComplete;
    expect(store.lines[0]!.quantity).toBe("1");
    // At 1, the − is disabled and the line is NOT removed (deletion is the × control's job).
    expect(dec().disabled).toBe(true);
    expect(store.lines).toHaveLength(1);
  });

  it("a weight line keeps the static weight label and shows no stepper (a measured weight has no +/-)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(ham, "0.320");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const row = el.shadowRoot!.querySelector(".line")!;
    expect(row.textContent).toContain("320\u00a0g");
    expect(row.textContent).not.toContain("kg");
    expect(row.querySelector(".step-inc")).toBeNull();
    expect(row.querySelector(".step-dec")).toBeNull();
  });

  it("keeps a custom fractional unit static even without a hardware mapping", async () => {
    const portion: TillProduct = {
      ...coffee,
      id: "portion",
      unit: {
        staffName: "Staff unit",
        staffAbbreviation: "su",
        id: "unit-portion",
        name: { en: "tray" },
        abbreviation: { en: "tray" },
        precision: 2,
        hardwareUnit: null,
      },
    };
    const store = new WorkingOrderStore();
    store.addProduct(portion, "0.25");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const row = el.shadowRoot!.querySelector(".line")!;
    expect(row.textContent).toContain("0.25\u00a0tray");
    expect(row.querySelector(".step-inc")).toBeNull();
    expect(row.querySelector(".step-dec")).toBeNull();
  });

  it("groups a line's extras under the dish — dish at its own price, picks indented, no per-pick remove", async () => {
    const cheese = offeredItem("p-cheese", "Extra cheese", "0.50");
    const noOnion = offeredItem("p-noonion", "No onion", "0.00"); // a FREE pick
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      customerName: { es: "Hamburger for the customer" },
      unitPrice: "10.00",
      offeredModifiers: [offeredExtras("list-extras", "Extras", [cheese, noOnion])],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "1", {
      extras: [pick("list-extras", cheese), pick("list-extras", noOnion)],
    });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });

    // One dish row and two indented pick rows.
    const dishRows = el.shadowRoot!.querySelectorAll(".line");
    const optionRows = el.shadowRoot!.querySelectorAll(".option");
    expect(dishRows).toHaveLength(1);
    expect(optionRows).toHaveLength(2);

    // The dish shows its OWN gross (10.00 × 1), never the dish+picks running total (10.50).
    expect(dishRows[0]!.textContent).toContain("Hamburger");
    expect(dishRows[0]!.textContent).toContain(formatMoney("10.00", currentLocale()));

    // Each pick is indented under the dish at its own gross, by its STAFF name; the free one is 0.00.
    expect(optionRows[0]!.textContent).toContain("Extra cheese");
    expect(optionRows[0]!.textContent).not.toContain("Extra cheese menu");
    expect(optionRows[0]!.textContent).toContain(formatMoney("0.50", currentLocale()));
    expect(optionRows[1]!.textContent).toContain("No onion");
    expect(optionRows[1]!.textContent).toContain(formatMoney("0.00", currentLocale()));

    // A child is NOT independently deletable: only the dish carries a remove control, and no pick row
    // carries a stepper (a pick is counted through the picker, not the basket).
    expect(el.shadowRoot!.querySelectorAll(".remove")).toHaveLength(1);
    expect(el.shadowRoot!.querySelectorAll(".option .step-inc")).toHaveLength(0);
  });

  it("names a repeated pick by its count per dish and shows a single pick by name", async () => {
    const shot = offeredItem("p-shot", "Extra shot", "0.50");
    const plain = offeredItem("p-plain", "No onion", "0.00");
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      customerName: { es: "Hamburger for the customer" },
      unitPrice: "10.00",
      offeredModifiers: [offeredExtras("list-extras", "Extras", [shot, plain])],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "2", {
      extras: [pick("list-extras", shot, 2), pick("list-extras", plain)],
    });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const optionRows = el.shadowRoot!.querySelectorAll(".option");
    expect(optionRows[0]!.querySelector(".name")?.textContent?.trim()).toBe(
      "Extra shot\u00a0×\u00a02",
    );
    expect(optionRows[0]!.textContent).toContain(formatMoney("2.00", currentLocale()));
    expect(optionRows[1]!.querySelector(".name")?.textContent?.trim()).toBe("No onion");

    store.loadFrom("round", [{ ...store.lines[0]!, workingOrderLineId: "sent" }]);
    el.counterTicket = el.counterRound = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector("[data-draft-extra]")?.textContent?.trim()).toBe(
      "Extra shot\u00a0×\u00a02",
    );
  });

  it("removing the parent dish removes its picks with it", async () => {
    const cheese = offeredItem("p-cheese", "Extra cheese", "0.50");
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      customerName: { es: "Hamburger for the customer" },
      unitPrice: "10.00",
      offeredModifiers: [offeredExtras("list-extras", "Extras", [cheese])],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "1", { extras: [pick("list-extras", cheese)] });
    store.addProduct(coffee, "1"); // a second, plain line
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.querySelectorAll(".option")).toHaveLength(1);

    // Remove the dish that carries the pick (the first remove control).
    el.shadowRoot!.querySelectorAll<HTMLElement>(".remove")[0]!.click();
    await el.updateComplete;

    // The whole line — dish and its pick — is gone; only the plain coffee line remains.
    expect(store.lines).toHaveLength(1);
    expect(store.lines[0]!.product).toBe(coffee);
    expect(el.shadowRoot!.querySelectorAll(".option")).toHaveLength(0);
  });

  // ── As-served allergens (modifier↔allergen) ──────────────────────────────────────────────────

  it("shows the dish's OWN allergens, ignoring a gluten-free bun picked as an extra", async () => {
    const bun = offeredItem("p-gf-bun", "Gluten-free bun", "0.00");
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      customerName: { es: "Hamburger for the customer" },
      unitPrice: "10.00",
      allergens: { gluten: { kinds: ["wheat" as const] } }, // base REVIEWED, declares gluten
      offeredModifiers: [offeredExtras("list-bun", "Bun", [bun])],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "1", { extras: [pick("list-bun", bun)] });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });

    const asServed = el.shadowRoot!.querySelector(`.line > .name .nutrition-icons`);
    expect(asServed).not.toBeNull();
    // The pick no longer strips the dish's gluten — the dish shows its OWN gluten (the label "Cereales
    // con gluten"/"Cereals containing gluten" both contain the word, so its presence proves it stayed).
    expect(
      [...asServed!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).toMatch(/gluten/i);
    // The base was reviewed, so nothing is pending: no "not fully reviewed" note.
    expect(
      [...asServed!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).not.toMatch(/review|pendiente/i);
  });

  it("shows each pick's own allergens and diet, distinct from the dish's own", async () => {
    const bacon = offeredItem("p-bacon", "Bacon", "1.00", {
      addAllergens: { milk: {} }, // the PICK's own allergen
      suitableFor: ["halal"], // the PICK's own positive diet claim
    });
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      unitPrice: "10.00",
      allergens: { gluten: { kinds: ["wheat" as const] } }, // the DISH's own allergen (not milk)
      offeredModifiers: [offeredExtras("list-extras", "Extras", [bacon])],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "1", { extras: [pick("list-extras", bacon)] });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const milkName = allergenName("milk", currentLocale());

    // The pick's OWN allergen node carries its milk, NOT the dish's gluten — a node distinct from the
    // dish's own allergen row.
    const optionAllergens = el.shadowRoot!.querySelector(`[data-test="option-allergens-0-0"]`);
    expect(optionAllergens).not.toBeNull();
    expect(optionAllergens!.textContent).toContain(milkName);
    expect(optionAllergens!.textContent).not.toMatch(/gluten/i);

    // The dish's OWN allergen row still shows gluten and NOT the pick's milk (no fold, distinct nodes).
    const dishAllergens = el.shadowRoot!.querySelector(`.line > .name .nutrition-icons`);
    expect(
      [...dishAllergens!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).toMatch(/gluten/i);
    expect(
      [...dishAllergens!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).not.toContain(milkName);

    // The pick's OWN diet badge shows its positive suitability (halal).
    const optionDiet = el.shadowRoot!.querySelector(`[data-test="option-diet-0-0"]`);
    expect(optionDiet).not.toBeNull();
    expect(optionDiet!.querySelector("[data-diet='halal']")).not.toBeNull();
    expect(optionDiet!.textContent).toContain(t("diet.halal"));
  });

  it("shows a pick's allergens from the list it was taken from when two lists offer its product", async () => {
    const first = offeredItem("p-cheese", "Cheese", "1.00", { addAllergens: { eggs: {} } });
    const second = offeredItem("p-cheese", "Cheese", "1.00", { addAllergens: { milk: {} } });
    const store = new WorkingOrderStore();
    store.addProduct(
      {
        ...coffee,
        id: "burger",
        name: "Hamburger",
        offeredModifiers: [
          offeredExtras("list-toppings", "Toppings", [first]),
          offeredExtras("list-sides", "Sides", [second]),
        ],
      },
      "1",
      { extras: [pick("list-sides", second)] },
    );
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const shown = el.shadowRoot!.querySelector(`[data-test="option-allergens-0-0"]`)!.textContent;
    expect(shown).toContain(allergenName("milk", currentLocale()));
    expect(shown).not.toContain(allergenName("eggs", currentLocale()));
  });

  it("renders no per-pick nutrition chrome for a pick that declares neither", async () => {
    const bun = offeredItem("p-plain-bun", "Plain bun", "0.00");
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      unitPrice: "10.00",
      allergens: { gluten: { kinds: ["wheat" as const] } },
      offeredModifiers: [offeredExtras("list-bun", "Bun", [bun])],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "1", { extras: [pick("list-bun", bun)] });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.querySelector(`[data-test="option-allergens-0-0"]`)).toBeNull();
    expect(el.shadowRoot!.querySelector(`[data-test="option-diet-0-0"]`)).toBeNull();
  });

  it("resolves a pick's own nutrition by the PICKED PRODUCT, across the dish's offered lists", async () => {
    // Two lists offer two products; the basket must read the declarations of the one actually picked,
    // and find it in the second list rather than stopping at the first.
    const cheese = offeredItem("p-cheese", "Cheese", "1.00", {
      addAllergens: { gluten: { kinds: ["wheat" as const] } },
      suitableFor: ["vegetarian"],
    });
    const bacon = offeredItem("p-bacon", "Bacon", "1.00", {
      addAllergens: { milk: {} },
      suitableFor: ["kosher"],
    });
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      unitPrice: "10.00",
      allergens: null,
      offeredModifiers: [
        offeredExtras("list-cheese", "Cheeses", [cheese]),
        offeredExtras("list-meat", "Meats", [bacon]),
      ],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "1", { extras: [pick("list-meat", bacon)] });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const allergens = el.shadowRoot!.querySelector(`[data-test="option-allergens-0-0"]`)!;
    expect(allergens.textContent).toContain(allergenName("milk", currentLocale()));
    expect(allergens.textContent).not.toMatch(/gluten/i);
    expect(
      el.shadowRoot!.querySelector(`[data-test="option-diet-0-0"] [data-diet='kosher']`),
    ).not.toBeNull();
  });

  it("shows no dish icons for unreviewed allergens, retaining the extra's own milk declaration", async () => {
    const cheese = offeredItem("p-cheese", "Extra cheese", "0.50", {
      addAllergens: { milk: {} },
    });
    const burger: TillProduct = {
      ...coffee,
      id: "burger",
      name: "Hamburger",
      customerName: { es: "Hamburger for the customer" },
      unitPrice: "10.00",
      allergens: null, // base UNREVIEWED → the plate stays pending
      offeredModifiers: [offeredExtras("list-extras", "Extras", [cheese])],
    };
    const store = new WorkingOrderStore();
    store.addProduct(burger, "1", { extras: [pick("list-extras", cheese)] });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });

    expect(el.shadowRoot!.querySelector(".line > .name .nutrition-icons")).toBeNull();
    const extra = el.shadowRoot!.querySelector('[data-test="option-allergens-0-0"]')!;
    expect(extra.textContent).toMatch(/milk|leche/i);
  });

  it("shows the as-served set for a plain dish that carries allergens even with no modifiers", async () => {
    const toast: TillProduct = {
      ...coffee,
      id: "toast",
      name: "Toast",
      customerName: { es: "Toast for the customer" },
      allergens: { gluten: { kinds: ["wheat" as const] } },
    };
    const store = new WorkingOrderStore();
    store.addProduct(toast, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });

    const asServed = el.shadowRoot!.querySelector(`.line > .name .nutrition-icons`);
    expect(asServed).not.toBeNull();
    expect(
      [...asServed!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).toMatch(/gluten/i);
    expect(
      [...asServed!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).not.toMatch(/review|pendiente/i);
  });

  it("renders NO allergen row for a plain no-allergen line (avoids noise)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1"); // allergens: null, no options
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.querySelector(`.line > .name .nutrition-icons`)).toBeNull();
  });

  // A pick the dish no longer offers must NOT change the dish's own allergen row, and must not crash
  // the row either: the dish shows its OWN reviewed gluten and the pick simply gets no chrome.
  it("shows the dish's own allergens beside a pick it no longer offers, no fold", async () => {
    const cheese = offeredItem("p-real-cheese", "Extra cheese", "0.50", {
      addAllergens: { milk: {} },
    });
    const toast: TillProduct = {
      ...coffee,
      id: "toast-stale",
      name: "Toast",
      customerName: { es: "Toast for the customer" },
      allergens: { gluten: { kinds: ["wheat" as const] } }, // base REVIEWED → the row renders
      offeredModifiers: [offeredExtras("list-extras", "Extras", [cheese])],
    };
    const store = new WorkingOrderStore();
    // The pick names a product NO offered list carries any more (withdrawn since it was chosen).
    const stale: SelectedExtra = {
      listId: "list-extras",
      productId: "p-ghost",
      name: "Ghost",
      price: "0.00",
      quantity: 1,
    };
    store.addProduct(toast, "1", { extras: [stale] });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });

    const asServed = el.shadowRoot!.querySelector(`.line > .name .nutrition-icons`);
    expect(asServed).not.toBeNull();
    // The dish's own gluten shows; the offered cheese's milk is NOT folded in (it was not picked).
    expect(
      [...asServed!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).toMatch(/gluten/i);
    expect(
      [...asServed!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).not.toMatch(/milk|leche/i);
    expect(
      [...asServed!.querySelectorAll("wt-icon")]
        .map((icon) => icon.getAttribute("aria-label"))
        .join(" "),
    ).not.toMatch(/review|pendiente/i);
    // An unresolvable pick gets no nutrition chrome rather than an empty declaration.
    expect(el.shadowRoot!.querySelector(`[data-test="option-allergens-0-0"]`)).toBeNull();
  });

  it("marks a retrieved pick and a retrieved dish that are not offered now, pricing the pick per dish", async () => {
    const store = new WorkingOrderStore();
    store.loadFrom("held", [
      {
        workingOrderLineId: "stored-coffee",
        product: coffee,
        quantity: "2",
        notOfferedExtras: [
          {
            productId: "p-oat",
            listId: "list-milk",
            name: "Oat milk",
            price: "0.40",
            quantity: 2,
          },
        ],
      },
      {
        workingOrderLineId: "stored-gone",
        product: { ...coffee, id: "gone", name: "Flat white" },
        quantity: "1",
        notOffered: true,
      },
    ]);
    const { el } = await mountWidget<TillBasket>("till-basket", { store });

    const tag = t("basket.not_offered");
    const pickRow = el.shadowRoot!.querySelector(".option")!;
    expect(pickRow.textContent).toContain("Oat milk\u00a0×\u00a02");
    // 0.40 × 2 coffees × 2 per coffee.
    expect(pickRow.textContent).toContain(formatMoney("1.60", currentLocale()));
    expect(pickRow.textContent).toContain(tag);
    const names = [...el.shadowRoot!.querySelectorAll(".line > .name")];
    expect(names[0]!.textContent).not.toContain(tag);
    expect(names[1]!.textContent).toContain("Flat white");
    expect(names[1]!.textContent).toContain(tag);

    el.lineDetails = true;
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".option .name")?.textContent).toContain(
      "Oat milk\u00a0×\u00a02",
    );
  });

  it("marks each line a menu change blocks, in words for why, and leaves the others unmarked", async () => {
    const previousLocale = currentLocale();
    try {
      setLocale("en-GB");
      const store = new WorkingOrderStore();
      store.addProduct(coffee, "1");
      store.addProduct({ ...coffee, id: "burger", name: "Burger" }, "1");
      store.addProduct({ ...coffee, id: "wine", name: "Wine" }, "1");
      store.addProduct({ ...coffee, id: "soup", name: "Soup" }, "1");
      store.setBlocked([undefined, "unavailable", "removed", "extra_unavailable"]);
      const { el } = await mountWidget<TillBasket>("till-basket", { store });
      const names = [...el.shadowRoot!.querySelectorAll(".line > .name")].map((name) =>
        (name.textContent ?? "").replace(/\s+/g, " ").trim(),
      );
      expect(names).toEqual([
        "Coffee",
        "Burger Sold out",
        "Wine No longer on the menu",
        "Soup An extra or choice has changed",
      ]);
    } finally {
      setLocale(previousLocale);
    }
  });

  it("shows a block rather than the ended-period mark on a line that has both", async () => {
    const previousLocale = currentLocale();
    try {
      setLocale("en-GB");
      const store = new WorkingOrderStore();
      store.addProduct({ ...coffee, id: "soup", name: "Soup" }, "1");
      store.addProduct({ ...coffee, id: "toast", name: "Toast" }, "1");
      const breakfast = { menuId: "breakfast", periodName: "Breakfast" };
      store.setEndedPeriods([breakfast, breakfast]);
      store.setBlocked(["extra_removed", undefined]);
      const { el } = await mountWidget<TillBasket>("till-basket", { store });
      const entries = [...el.shadowRoot!.querySelectorAll(".entry")];
      expect(
        entries.map((entry) => [
          (entry.querySelector(".line > .name")?.textContent ?? "").replace(/\s+/g, " ").trim(),
          entry.querySelector("[data-period-ended]") !== null,
          entry.classList.contains("period-ended-entry"),
        ]),
      ).toEqual([
        ["Soup An extra or choice has changed", false, false],
        ["Toast ⚠ Breakfast ended", true, true],
      ]);
    } finally {
      setLocale(previousLocale);
    }
  });

  it("marks a line whose dish is sold only as an extra, in English and in Spanish", async () => {
    const previousLocale = currentLocale();
    try {
      const store = new WorkingOrderStore();
      store.addProduct({ ...coffee, id: "bacon", name: "Bacon" }, "1");
      store.setBlocked(["not_sold_separately"]);
      const said = async (locale: string) => {
        setLocale(locale);
        const { el } = await mountWidget<TillBasket>("till-basket", { store });
        return el.shadowRoot!.querySelector(".line > .name .not-offered")!.textContent!.trim();
      };
      expect(await said("en-GB")).toBe("Only sold as an extra");
      expect(await said("es-ES")).toBe("Solo se vende como extra");
    } finally {
      setLocale(previousLocale);
    }
  });

  it.each([
    {
      name: "plant-only reviewed",
      override: { vegan: "yes", vegetarian: "yes" },
      labels: ["vegan", "vegetarian"],
    },
    {
      name: "meat",
      override: { vegan: "no", vegetarian: "no", addContains: ["meat"] },
      labels: [],
    },
    { name: "pending diet", override: null, labels: [] },
    {
      name: "halal and kosher overrides",
      override: {
        vegan: "no",
        vegetarian: "no",
        addContains: ["meat"],
        halal: "yes",
        kosher: "yes",
      },
      labels: ["halal", "kosher"],
    },
    { name: "partly resolved pending diet", override: { vegan: "no" }, labels: [] },
    { name: "other animal", override: { vegan: "no", vegetarian: "no" }, labels: [] },
  ])("shows only positive inline diet icons for $name", async ({ override, labels }) => {
    const store = new WorkingOrderStore();
    store.addProduct(
      {
        ...coffee,
        allergens: {},
        dietOverride: override as TillProduct["dietOverride"],
      },
      "1",
    );
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const name = el.shadowRoot!.querySelector(".line > .name")!;
    expect([...name.querySelectorAll("wt-icon")].map((icon) => icon.getAttribute("name"))).toEqual(
      labels.map((label) => `diet-${label}`),
    );
    expect(el.shadowRoot!.querySelector(".line-diet")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-diet-pending]")).toBeNull();
    expect(el.shadowRoot!.querySelector("[data-diet-contains]")).toBeNull();
  });

  it("keeps the dish's own vegan and vegetarian icons beside a meat-adding extra", async () => {
    const bacon = offeredItem("p-bacon", "Streaky bacon", "1.00");
    const store = new WorkingOrderStore();
    store.addProduct(
      {
        ...coffee,
        allergens: {},
        dietaryDeclarations: ["vegan"],
        offeredModifiers: [offeredExtras("list-extras", "Extras", [bacon])],
      },
      "1",
      { extras: [pick("list-extras", bacon)] },
    );
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const name = el.shadowRoot!.querySelector(".line > .name")!;
    expect([...name.querySelectorAll("wt-icon")].map((icon) => icon.getAttribute("name"))).toEqual([
      "diet-vegan",
      "diet-vegetarian",
      "diet-no_meat",
      "diet-no_fish",
    ]);
  });

  it("shows no diet icons for a product carrying no diet data", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.querySelector(".nutrition-icons")).toBeNull();
  });

  // ── Per-line note ─────────────────────────────────────────────────────────────────────────

  function noteButton(el: TillBasket, index: number): HTMLElement | null {
    return el.shadowRoot!.querySelector<HTMLElement>(`[data-test="line-note-button-${index}"]`);
  }
  /** The note's own textarea; null only when there is no note field at all. */
  function noteBox(el: TillBasket): HTMLTextAreaElement | null {
    const field = el.shadowRoot!.querySelector('[data-test="line-note"]');
    if (field === null) return null;
    const box = field.shadowRoot?.querySelector("textarea");
    if (!box) throw new Error("the note field is on screen but has not drawn its textarea");
    return box;
  }
  const steak: TillProduct = {
    ...coffee,
    id: "steak",
    name: "Steak",
    customerName: { es: "Steak for the customer" },
    unitPrice: "18.00",
    diet: { vegan: "no", vegetarian: "no", contains: ["meat"] },
  };
  const seabass: TillProduct = {
    ...coffee,
    id: "seabass",
    name: "Sea bass",
    customerName: { es: "Sea bass for the customer" },
    unitPrice: "16.00",
    diet: { vegan: "no", vegetarian: "no", contains: ["fish"] },
  };

  it("shows a Note affordance on EVERY line, including a plain no-modifier fast-added product", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1"); // fast-added, no options, no diet
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(noteButton(el, 0)).not.toBeNull();
  });

  it("opens the shared editor for that line and records a typed note via setLineExtras", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    // Closed until the Note button is tapped.
    expect(noteBox(el)).toBeNull();
    noteButton(el, 0)!.click();
    await el.updateComplete;
    const note = noteBox(el)!;
    expect(note).not.toBeNull();
    expect(note.maxLength).toBe(200);
    note.value = "extra hot";
    note.dispatchEvent(new Event("input"));
    await el.updateComplete;
    expect(store.lines[0]!.note).toBe("extra hot");
  });

  it("takes the kitchen note in the shared multi-line field, capped at the server's 200 characters", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1", { note: "no foam" });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    noteButton(el, 0)!.click();
    await el.updateComplete;
    const field = el.shadowRoot!.querySelector<WtTextarea>('wt-textarea[data-test="line-note"]');
    expect(field).not.toBeNull();
    expect(field!.name).toBe("note");
    expect(field!.label).toBe(t("line.note.kitchen"));
    expect(field!.placeholder).toBe(t("line.note.placeholder"));
    expect(field!.maxlength).toBe(200);
    expect(field!.value).toBe("no foam");
    await field!.updateComplete;
    const control = field!.shadowRoot!.querySelector("textarea")!;
    expect(control.maxLength).toBe(200);
    control.value = "extra hot";
    control.dispatchEvent(new Event("input"));
    await el.updateComplete;
    expect(store.lines[0]!.note).toBe("extra hot");
  });

  it("renders the line's set note as an indented sub-row (at a glance)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(steak, "1", { note: "no butter" });
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const sub = el.shadowRoot!.querySelector(`[data-test="line-extras-0"]`);
    expect(sub).not.toBeNull();
    expect(sub!.textContent).toContain(t("line.note.kitchen"));
    expect(sub!.textContent).toContain("no butter");
  });

  it("renders NO extras sub-row for a line with no note (avoids noise)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.querySelector(`[data-test="line-extras-0"]`)).toBeNull();
  });

  it("follows the open editor to its line when an EARLIER line is removed (note lands on the right dish)", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1"); // A — index 0
    store.addProduct(steak, "1"); // B — index 1, the one we edit
    store.addProduct(seabass, "1"); // C — index 2
    const { el } = await mountWidget<TillBasket>("till-basket", { store });

    // Open B's (steak's) editor.
    noteButton(el, 1)!.click();
    await el.updateComplete;
    expect(noteBox(el)).not.toBeNull();

    el.shadowRoot!.querySelectorAll<HTMLElement>(".remove")[0]!.click();
    await el.updateComplete;
    expect(store.lines.map((l) => l.product)).toEqual([steak, seabass]);

    // The editor is still open and now sits on steak (index 0). Type a note.
    const note = noteBox(el)!;
    expect(note).not.toBeNull();
    note.value = "allergy — nut";
    note.dispatchEvent(new Event("input"));
    await el.updateComplete;

    // The note lands on steak, NOT on seabass.
    expect(store.lines[0]!.note).toBe("allergy — nut"); // steak
    expect(store.lines[1]!.note).toBeUndefined(); // seabass untouched
  });

  it("closes the open editor when the edited line ITSELF is removed", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1"); // index 0
    store.addProduct(steak, "1"); // index 1 — edited then removed
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    noteButton(el, 1)!.click();
    await el.updateComplete;
    expect(noteBox(el)).not.toBeNull();
    // Remove the edited line (steak, index 1).
    el.shadowRoot!.querySelectorAll<HTMLElement>(".remove")[1]!.click();
    await el.updateComplete;
    // The editor is gone — no dangling editor on the surviving line.
    expect(noteBox(el)).toBeNull();
  });

  it("closes the open editor when the whole basket is swapped (clear then re-fill)", async () => {
    // clear() mints a fresh working-order id and loadFrom() adopts a retrieved order's id, so either is a
    // whole-basket swap: the lines under an open editor are gone and its index is meaningless. The basket
    // watches store.id and closes the editor, so a re-filled basket never opens an editor uninvited.
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    noteButton(el, 0)!.click();
    await el.updateComplete;
    expect(noteBox(el)).not.toBeNull();
    // Empty the basket (fresh id) then ring up a new line at the same index 0.
    store.clear();
    store.addProduct(seabass, "1");
    await el.updateComplete;
    // No editor opens for the new line — the swap closed it.
    expect(noteBox(el)).toBeNull();
  });

  it("closes the open editor when the basket is handed another store", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    noteButton(el, 0)!.click();
    await el.updateComplete;
    expect(noteBox(el)).not.toBeNull();
    el.store = new WorkingOrderStore();
    await el.updateComplete;
    el.store = store;
    await el.updateComplete;
    expect(noteBox(el)).toBeNull();
  });

  it("unsubscribes on disconnect so a later change does not re-render it", async () => {
    const store = new WorkingOrderStore();
    const { el, host } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.textContent).toContain(t("basket.empty"));
    host.remove(); // disconnectedCallback → unsubscribe
    store.addProduct(coffee, "1");
    await el.updateComplete;
    // Still empty: a disconnected basket never heard the change.
    expect(el.shadowRoot!.querySelectorAll(".line")).toHaveLength(0);
  });
});

/** One options list on offer, three DIFFERENT texts per name and per label (CLAUDE.md §3). */
const cutList: OfferedModifier = {
  kind: "options",
  id: "list-cut",
  name: "Slice",
  customerName: { es: "Slice menu" },
  kitchenName: "Slice KDS",
  defaultLabelId: "label-thin",
  labels: [
    {
      id: "label-thin",
      name: "Thin",
      customerName: { es: "Thin menu" },
      kitchenName: "Thin KDS",
      available: true,
    },
    {
      id: "label-thick",
      name: "Thick",
      customerName: { es: "Thick menu" },
      kitchenName: "Thick KDS",
      available: true,
    },
  ],
};

/** The line as the picker confirms it: the answer for the wire, and the six names for the basket. */
function answered(labelId: string, labelName: string) {
  return {
    options: [{ listId: "list-cut", labelId }],
    optionSnapshots: [
      {
        listName: { es: "Slice" },
        listCustomerName: { es: "Slice menu" },
        listKitchenName: "Slice KDS",
        labelName: { es: labelName },
        labelCustomerName: { es: `${labelName} menu` },
        labelKitchenName: `${labelName} KDS`,
      },
    ],
  };
}

it("keeps each line's own answer through a quantity edit, and shows it in STAFF wording", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(coffee, "1", answered("label-thin", "Thin"));
  store.addProduct(coffee, "1", answered("label-thick", "Thick"));
  const { el } = await mountWidget<TillBasket>("till-basket", { store });
  store.setLineQuantity(0, "2");
  await el.updateComplete;
  expect(store.lines.map((line) => line.options)).toEqual([
    [{ listId: "list-cut", labelId: "label-thin" }],
    [{ listId: "list-cut", labelId: "label-thick" }],
  ]);
  // Each line keeps its own answer, read as the list's staff name and the chosen label's.
  expect(
    [...el.shadowRoot!.querySelectorAll(".modifier-answer")].map((answer) => answer.textContent),
  ).toEqual(["Slice: Thin", "Slice: Thick"]);
});

const sizes: NonNullable<TillProduct["variants"]> = [
  {
    ...sellingValuesOf(coffee),
    id: "v-small",
    name: "Small",
    unitPrice: "1.50",
    available: true,
  },
  {
    ...sellingValuesOf(coffee),
    id: "v-large",
    name: "Large",
    unitPrice: "2.50",
    available: true,
  },
];
const sizedCoffee: TillProduct = { ...coffee, variants: sizes };

async function reopenedPicker(el: TillBasket) {
  el.shadowRoot!.querySelector<HTMLElement>('[data-line-detail="0"]')!.click();
  await el.updateComplete;
  const picker = el.shadowRoot!.querySelector<TillModifierPicker>("till-modifier-picker")!;
  await picker.updateComplete;
  return picker;
}
const variantTile = (picker: TillModifierPicker, id: string) =>
  picker.shadowRoot!.querySelector<HTMLElement>(`#variant-${id}`)!;

it("closes a reopened line's details at once on Escape, and they slide away", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(productAsVariant(sizedCoffee, sizes[1]!), "1");
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    readOrderSheetInsets: () => ({ start: 200, end: 0 }),
  });
  el.style.setProperty("--wt-duration-move", "9s");
  const picker = await reopenedPicker(el);
  const dialog = picker.shadowRoot!.querySelector("wt-dialog")!;
  await dialog.updateComplete;
  expect(dialog.querySelector("wt-full-screen-panel[rising]")).not.toBeNull();
  await endSlideOf(picker);
  await userEvent.keyboard("{Escape}");
  await vi.waitFor(() => expect(picker.inert || !picker.isConnected).toBe(true));
  await expectSlidesAway(picker);
});

it("opens the details of a line whose only question was its variant on that variant", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(productAsVariant(sizedCoffee, sizes[1]!), "1");
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
  const picker = await reopenedPicker(el);
  expect(choiceSelected(variantTile(picker, "v-large"))).toBe(true);
  expect(choiceSelected(variantTile(picker, "v-small"))).toBe(false);
});

it("keeps a finished staff menu’s Small off a running main menu’s Large", async () => {
  const large = sizes[1]!;
  const main = { ...coffee, menuId: "main", menuItemId: "all-day", variants: [large] };
  const staff = { ...sizedCoffee, menuId: "staff", menuItemId: "drinks" };
  const store = new WorkingOrderStore();
  store.addProduct(productAsVariant(main, large), "1");
  const zone = {
    products: [staff, main],
    menus: [
      {
        id: "main",
        audience: "customer",
        isDefault: true,
        orderable: true,
        endedPeriodName: null,
        pricingMenuId: "main",
      },
      {
        id: "staff",
        audience: "staff",
        isDefault: false,
        orderable: false,
        endedPeriodName: "Lunch",
        pricingMenuId: "main",
      },
    ],
  } as const;
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true, zone });
  const picker = await reopenedPicker(el);
  expect(variantTile(picker, "v-small")).toBeNull();
});

it.each([
  ["main", false],
  ["staff", false],
  ["main", true],
  ["staff", true],
  ["staff", "closed"],
  ["main", "closed"],
] as const)("edits an unsent %s size at the other menu's price (late %s)", async (start, late) => {
  const large = { ...sizes[1]!, unitPrice: "3.50", allergens: { milk: {} } };
  const main = {
    ...coffee,
    menuId: "main",
    menuItemId: "lunch",
    menuVersionId: "v1",
    variants: [large],
  };
  const staff = { ...sizedCoffee, menuId: "staff", menuItemId: "drinks", menuVersionId: "v2" };
  const store = new WorkingOrderStore();
  store.addProduct(
    start === "main" ? productAsVariant(main, large) : productAsVariant(staff, sizes[0]!),
    "1",
  );
  const zone = {
    products: [staff, main],
    menus: [
      {
        id: "staff",
        audience: "staff",
        isDefault: false,
        orderable: late !== "closed",
        endedPeriodName: late ? "Lunch" : null,
        pricingMenuId: "main",
      },
      {
        id: "main",
        audience: "customer",
        isDefault: true,
        orderable: late !== "closed",
        endedPeriodName: late === "closed" ? "Lunch" : null,
        pricingMenuId: "main",
      },
    ],
  } as const;
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true, zone });
  const picker = await reopenedPicker(el);
  const target = variantTile(picker, start === "main" ? "v-small" : "v-large");
  expect(target).not.toBeNull();
  target.click();
  await picker.updateComplete;
  picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
  expect(store.lines[0]!.product).toMatchObject(
    start === "main"
      ? { menuItemId: "drinks", menuVersionId: "v2", unitPrice: "1.50", variantId: "v-small" }
      : {
          menuItemId: "lunch",
          menuVersionId: "v1",
          unitPrice: "3.50",
          variantId: "v-large",
          allergens: { milk: {} },
        },
  );
});

it("saves a variant changed on a reopened line into the line, its price and its name", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(
    productAsVariant({ ...sizedCoffee, offeredModifiers: [cutList] }, sizes[0]!),
    "1",
    answered("label-thin", "Thin"),
  );
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
  const picker = await reopenedPicker(el);
  expect(choiceSelected(variantTile(picker, "v-small"))).toBe(true);
  variantTile(picker, "v-large").click();
  await picker.updateComplete;
  picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
  expect(store.lines[0]!.product.variantId).toBe("v-large");
  expect(store.lines[0]!.options).toEqual([{ listId: "list-cut", labelId: "label-thin" }]);
  const shown = el.shadowRoot!.textContent!;
  expect(shown).toContain("Large");
  expect(shown).not.toContain("Small");
  expect(shown).toContain(formatMoney("2.50", currentLocale()));
});

it("keeps the picker open on its changed variant when the change is refused", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(productAsVariant(sizedCoffee, sizes[0]!), "1");
  store.canSelectProduct = () => false;
  const refusals: unknown[] = [];
  store.on("refused", (value) => refusals.push(value));
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
  const picker = await reopenedPicker(el);
  variantTile(picker, "v-large").click();
  await picker.updateComplete;
  picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
  await el.updateComplete;
  await picker.updateComplete;
  expect(refusals).toEqual([{ code: "menu_period.not_running" }]);
  expect(el.shadowRoot!.querySelector("till-modifier-picker")).toBe(picker);
  expect(choiceSelected(variantTile(picker, "v-large"))).toBe(true);
  expect(store.lines[0]!.product.variantId).toBe("v-small");
});

it("reopens a weighed line's picker on its options list without its extras list", async () => {
  const store = new WorkingOrderStore();
  const product: TillProduct = {
    ...ham,
    offeredModifiers: [
      offeredExtras("list-extras", "Extras", [offeredItem("p-cheese", "Cheese", "1.00")]),
      cutList,
    ],
  };
  store.addProduct(product, "0.250", answered("label-thin", "Thin"));
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
  el.shadowRoot!.querySelector<HTMLElement>('[data-line-detail="0"]')!.click();
  await el.updateComplete;
  const picker =
    el.shadowRoot!.querySelector<import("./modifier-picker.js").TillModifierPicker>(
      "till-modifier-picker",
    )!;
  await picker.updateComplete;
  expect(picker.shadowRoot!.querySelector("#label-list-cut-label-thin")).not.toBeNull();
  expect(picker.shadowRoot!.querySelector('[id^="pick-list-extras-"]')).toBeNull();
});

it("reopens the picker on one line's answer and changes only that line", async () => {
  const store = new WorkingOrderStore();
  const product: TillProduct = { ...coffee, offeredModifiers: [cutList] };
  for (let index = 0; index < 2; index++)
    store.addProduct(product, "1", answered("label-thin", "Thin"));
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
  el.shadowRoot!.querySelector<HTMLElement>('[data-line-detail="0"]')!.click();
  await el.updateComplete;
  const picker =
    el.shadowRoot!.querySelector<import("./modifier-picker.js").TillModifierPicker>(
      "till-modifier-picker",
    )!;
  await picker.updateComplete;
  // The reopened answer is "Thin"; switch this line alone to "Thick".
  const chosen = picker.shadowRoot!.querySelector<HTMLElement>("#label-list-cut-label-thin")!;
  expect(choiceSelected(chosen)).toBe(true);
  picker.shadowRoot!.querySelector<HTMLElement>("#label-list-cut-label-thick")!.click();
  await picker.updateComplete;
  picker.shadowRoot!.querySelector<HTMLElement>(".confirm")!.click();
  await el.updateComplete;
  expect(el.shadowRoot!.querySelector("till-modifier-picker")).toBeNull();
  expect(store.lines.map((line) => line.options)).toEqual([
    [{ listId: "list-cut", labelId: "label-thick" }],
    [{ listId: "list-cut", labelId: "label-thin" }],
  ]);
  // The re-answer re-freezes the six names, so the basket reads the NEW label.
  expect(
    [...el.shadowRoot!.querySelectorAll(".modifier-answer")].map((answer) => answer.textContent),
  ).toEqual(["Slice: Thick", "Slice: Thin"]);
});

it("hands the open picker ONE seed object, not a fresh one per basket render", async () => {
  // Lit's reactive-property `hasChanged` is an identity check, so a seed rebuilt inside `render()`
  // would re-render the open dialog on every basket render — note keystrokes included.
  const store = new WorkingOrderStore();
  const product: TillProduct = { ...coffee, offeredModifiers: [cutList] };
  store.addProduct(product, "1", answered("label-thin", "Thin"));
  const { el } = await mountWidget<TillBasket>("till-basket", { store, lineDetails: true });
  el.shadowRoot!.querySelector<HTMLElement>('[data-line-detail="0"]')!.click();
  await el.updateComplete;
  const picker =
    el.shadowRoot!.querySelector<import("./modifier-picker.js").TillModifierPicker>(
      "till-modifier-picker",
    )!;
  const seed = picker.initialSelections;
  expect(seed).toBeDefined();
  el.requestUpdate();
  await el.updateComplete;
  expect(picker.initialSelections).toBe(seed);
});

it("shows a retrieved line's frozen options answers in the STAFF wording", async () => {
  // Three different texts per name, so the assertion fails if the basket reads the kitchen or the
  // customer side by mistake (CLAUDE.md §3).
  const store = new WorkingOrderStore();
  store.loadFrom("wo-1", [
    {
      product: coffee,
      quantity: "1",
      workingOrderLineId: "wol-1",
      optionSnapshots: [
        {
          listName: { es: "Doneness personal" },
          listCustomerName: { "es-ES": "How would you like it? (es)" },
          listKitchenName: "DONE",
          labelName: { es: "Rare personal" },
          labelCustomerName: { "es-ES": "Rare (customer)" },
          labelKitchenName: "RARE",
        },
      ],
    },
  ]);
  const { el } = await mountWidget<TillBasket>("till-basket", { store });
  expect(
    [...el.shadowRoot!.querySelectorAll(".modifier-answer")].map((answer) => answer.textContent),
  ).toEqual(["Doneness personal: Rare personal"]);
});

describe("till-basket: a line name's language", () => {
  const original = currentContentLanguages();
  afterEach(async () => {
    setContentLanguages(original);
    await page.viewport(414, 896);
  });

  /** Each line box the name's text is drawn in, rounded to whole pixels. */
  function textBoxes(own: HTMLElement): string[] {
    const range = document.createRange();
    range.selectNodeContents(own);
    return [...range.getClientRects()].map(
      (rect) =>
        `${Math.round(rect.left)},${Math.round(rect.top)},${Math.round(rect.width)}x${Math.round(rect.height)}`,
    );
  }

  it("a bill line's own name carries the content language; its markers do not", async () => {
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    const store = new WorkingOrderStore();
    store.loadFrom("held", [
      {
        workingOrderLineId: "stored-gone",
        product: { ...coffee, id: "gone", name: "Flat white" },
        quantity: "1",
        notOffered: true,
      },
    ]);
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const name = el.shadowRoot!.querySelector(".line > .name")!;
    const own = name.querySelector<HTMLElement>(".product-name")!;
    expect(own.getAttribute("lang")).toBe("es");
    expect(getComputedStyle(own).hyphens).toBe("auto");
    // A word under 8 letters is never hyphenated, as on the product buttons.
    expect(getComputedStyle(own).getPropertyValue("hyphenate-limit-chars")).toBe("8");
    expect(own.textContent).toBe("Flat white");
    expect(own.textContent).not.toContain(t("basket.not_offered"));
    expect(name.textContent).toContain(t("basket.not_offered"));
  });

  it("the name's language follows a change of the content languages", async () => {
    setContentLanguages({ defaultLanguage: "es", languages: ["es"] });
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
    await el.updateComplete;
    expect(el.shadowRoot!.querySelector(".product-name")!.getAttribute("lang")).toBe("en");
  });

  it("an English venue's names break as with no language set", async () => {
    setContentLanguages({ defaultLanguage: "en", languages: ["en"] });
    const store = new WorkingOrderStore();
    store.addProduct({ ...coffee, id: "long", name: "Strawberries" }, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    el.style.width = "70px";
    await new Promise((resolve) => requestAnimationFrame(resolve));
    const own = el.shadowRoot!.querySelector<HTMLElement>(".product-name")!;
    expect(own.getAttribute("lang")).toBe("en");
    const asEnglish = textBoxes(own);
    expect(asEnglish.length).toBeGreaterThan(1);
    own.removeAttribute("lang");
    own.style.hyphens = "manual";
    expect(textBoxes(own)).toEqual(asEnglish);
    // Control: under Spanish the same word breaks elsewhere, with a hyphen.
    own.style.hyphens = "";
    own.setAttribute("lang", "es");
    expect(textBoxes(own)).not.toEqual(asEnglish);
  });
});

describe("till-basket: a subset of the order's lines", () => {
  const flan: TillProduct = { ...coffee, id: "flan", name: "Flan" };

  it("shows only the lines it is given, each by its place in the order", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    store.addProduct(ham, "0.100");
    store.addProduct(flan, "2");
    const { el } = await mountWidget<TillBasket>("till-basket", { store, lineIndexes: [2, 0] });
    const names = [...el.shadowRoot!.querySelectorAll(".line .name")].map((name) =>
      name.textContent!.trim(),
    );
    expect(names).toEqual(["Flan", "Coffee"]);
    expect(
      [...el.shadowRoot!.querySelectorAll("[data-test^='line-note-button-']")].map((button) =>
        button.getAttribute("data-test"),
      ),
    ).toEqual(["line-note-button-2", "line-note-button-0"]);

    el.shadowRoot!.querySelectorAll<HTMLElement>(".remove")[0]!.click();
    await el.updateComplete;
    expect(store.lines.map((line) => line.product.name)).toEqual(["Coffee", "Ham"]);
  });

  it("skips a place the order no longer has", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store, lineIndexes: [0, 3] });
    expect(el.shadowRoot!.querySelectorAll(".line")).toHaveLength(1);
  });

  it("puts what is slotted as lead-<n> in place of line n's name, and after-<n> under line n", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    store.addProduct(flan, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const lead = document.createElement("button");
    lead.slot = "lead-1";
    lead.textContent = "Flan, ticked";
    const after = document.createElement("span");
    after.slot = "after-0";
    after.textContent = "Course";
    el.append(lead, after);
    await el.updateComplete;

    const rows = el.shadowRoot!.querySelectorAll(".line");
    const leadSlot = rows[1]!.querySelector<HTMLSlotElement>(".name slot")!;
    expect(leadSlot.assignedElements()).toEqual([lead]);
    expect(rows[0]!.querySelector<HTMLSlotElement>(".name slot")!.assignedElements()).toEqual([]);
    const afterSlot = el.shadowRoot!.querySelector<HTMLSlotElement>("slot[name='after-0']")!;
    expect(afterSlot.assignedElements()).toEqual([after]);
    const order = [rows[0]!, afterSlot, rows[1]!];
    expect(
      [...el.shadowRoot!.querySelectorAll(".line, slot[name='after-0']")].map((node) =>
        order.indexOf(node as HTMLElement),
      ),
    ).toEqual([0, 1, 2]);
  });
});

describe("till-basket: stacked", () => {
  async function rowOf(stacked: boolean) {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "2");
    const { el } = await mountWidget<TillBasket>("till-basket", { store, stacked });
    const name = el.shadowRoot!.querySelector(".line .name")!.getBoundingClientRect();
    const stepper = el.shadowRoot!.querySelector(".line .stepper")!.getBoundingClientRect();
    return { name, stepper };
  }

  it("puts the name on a row of its own above the line's controls", async () => {
    const { name, stepper } = await rowOf(true);
    expect(name.bottom).toBeLessThanOrEqual(stepper.top);
  });

  it("keeps the name beside the controls when not stacked", async () => {
    const { name, stepper } = await rowOf(false);
    expect(name.bottom).toBeGreaterThan(stepper.top);
  });
});

describe("till-basket: the ended-period mark", () => {
  /** The counter's basket at 1280 px wide, and a phone's, which stacks each name above its
   * controls. */
  it.each([
    ["the counter at 1280", "396px", false],
    ["a phone at 390", "374px", true],
  ] as const)("keeps the Spanish mark on one line in %s", async (_where, width, stacked) => {
    const previousLocale = currentLocale();
    try {
      setLocale("es-ES");
      const store = new WorkingOrderStore();
      for (const name of ["Croquettes", "Prawns", "Beer"])
        store.addProduct({ ...coffee, id: name, name }, "1");
      const open = { menuId: "open", periodName: "Open" };
      store.setEndedPeriods([open, open, open]);
      const { el } = await mountWidget<TillBasket>("till-basket", {
        store,
        lineDetails: true,
        stacked,
      });
      el.style.width = width;
      await new Promise((resolve) => requestAnimationFrame(resolve));
      const marks = [...el.shadowRoot!.querySelectorAll<HTMLElement>("[data-period-ended]")];
      expect(marks.map((mark) => mark.textContent!.replace(/\s+/g, " ").trim())).toEqual(
        Array(3).fill("⚠ Ha terminado Open"),
      );
      const right = el.getBoundingClientRect().right;
      for (const mark of marks) {
        const wrapped = mark.getBoundingClientRect().height;
        mark.style.whiteSpace = "nowrap";
        const oneLine = mark.getBoundingClientRect();
        mark.style.whiteSpace = "";
        expect(wrapped).toBe(oneLine.height);
        expect(oneLine.right).toBeLessThanOrEqual(right);
      }
    } finally {
      setLocale(previousLocale);
    }
  });
});

describe("till-basket: the note editor keeps to its line", () => {
  const flan: TillProduct = { ...coffee, id: "flan", name: "Flan" };

  async function typeNote(el: TillBasket, text: string): Promise<void> {
    const box = el
      .shadowRoot!.querySelector('[data-test="line-note"]')!
      .shadowRoot!.querySelector("textarea")!;
    box.value = text;
    box.dispatchEvent(new Event("input"));
    await el.updateComplete;
  }

  it("writes the note to the line it was opened on, wherever that line now is", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(coffee, "1");
    store.addProduct(flan, "1");
    store.addProduct(ham, "0.100");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    el.shadowRoot!.querySelector<HTMLElement>('[data-test="line-note-button-1"]')!.click();
    await el.updateComplete;

    store.removeLine(0);
    await el.updateComplete;
    await typeNote(el, "no cream");

    expect(store.lines.map((line) => [line.product.name, line.note])).toEqual([
      ["Flan", "no cream"],
      ["Ham", undefined],
    ]);
  });
});

for (const locale of ["en-GB", "es-ES"] as const) {
  for (const theme of ["light", "dark"] as const) {
    for (const width of [390, 1280]) {
      it(`shows two relative Single variants with their products in ${locale}/${theme}/${width}`, async () => {
        const previous = currentLocale();
        await page.viewport(width, 900);
        try {
          setLocale(locale);
          const store = new WorkingOrderStore();
          for (const name of ["Seagrams Gin", "London Gin"])
            store.addProduct(
              {
                ...coffee,
                id: name,
                name,
                customerName: { en: `Customer ${name}` },
                kitchenName: `KITCHEN ${name}`,
                variantId: `${name}-single`,
                variantName: "Single",
                variantCustomerName: { en: "Customer single" },
                variantKitchenName: "SGL",
              },
              "1",
            );
          const { el, host } = await mountWidget<TillBasket>("till-basket", { store }, theme);
          expect(
            [...el.shadowRoot!.querySelectorAll(".line > .name")].map((node) => node.textContent),
          ).toEqual(["Seagrams Gin (Single)", "London Gin (Single)"]);
          await expectNoA11yViolations(host);
          await page.screenshot({
            path: `../../__screenshots__/a357/basket-${locale}-${theme}-${width}.png`,
          });
        } finally {
          setLocale(previous);
          await page.viewport(1280, 768);
        }
      });
    }
  }
}

describe("A668 nutrition beside the dish name", () => {
  it("shows declared allergen and diet icons in the name instead of the As served and Diet rows", async () => {
    const store = new WorkingOrderStore();
    store.addProduct(
      { ...coffee, allergens: { nuts: { kinds: ["almonds"] } }, dietaryDeclarations: ["no_fish"] },
      "1",
    );
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    const name = el.shadowRoot!.querySelector(".line > .name")!;
    const nuts = name.querySelector('wt-icon[name="allergen-nuts"]');
    expect(nuts?.getAttribute("role")).toBe("img");
    expect(nuts?.getAttribute("aria-label")).toMatch(/almond|almendra/i);
    expect(name.querySelector('wt-icon[name="diet-no_fish"]')).not.toBeNull();
    expect(el.shadowRoot!.querySelector(".line-allergens")).toBeNull();
    expect(el.shadowRoot!.querySelector(".line-diet")).toBeNull();
  });
  it("an unreviewed dish shows no icons even when a diet is declared", async () => {
    const store = new WorkingOrderStore();
    store.addProduct({ ...coffee, allergens: null, dietaryDeclarations: ["vegan"] }, "1");
    const { el } = await mountWidget<TillBasket>("till-basket", { store });
    expect(el.shadowRoot!.querySelector(".nutrition-icons")).toBeNull();
  });
});
