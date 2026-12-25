import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { EACH_UNIT_ID } from "@waitron/menu/src/unit-validation.js";
import { type LitElement, nothing } from "lit";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { sentCurrent, sentDish } from "../../test/sent-row-fixtures.js";
import { actionSheetPart, endSlide, frames, slidIn } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, menuOpen, mountWidget, openCounterDish } from "./test-helpers.js";
import { sentDishSheet } from "./sent-dish-sheet.js";
import type { TillSentOrders } from "./sent-orders.js";
import type { StoredLines } from "./basket.js";
import "./basket.js";
import "../screens/till-counter-screen.js";
import "./sent-orders.js";

const viewport = [innerWidth, innerHeight] as const;
beforeEach(() => setLocale("en"));
afterEach(async () => {
  cleanupWidgets();
  setLocale("en");
  await page.viewport(...viewport);
});

const product = (
  allergens: TillProduct["allergens"],
  over: Partial<TillProduct> = {},
): TillProduct => ({
  id: "bocadillo",
  name: "Bocadillo",
  customerName: { es: "Bocadillo carta" },
  pricingUnit: "each",
  unitPrice: "4.00",
  category: null,
  allergens,
  ...over,
});

/** Cheese, offered on the dish, adding milk. */
const toppings: NonNullable<TillProduct["offeredModifiers"]> = [
  {
    kind: "extras",
    id: "toppings",
    name: "Toppings",
    customerName: null,
    kitchenName: null,
    minPicks: 0,
    maxPicks: 3,
    items: [
      {
        presentation: {
          name: "Cheese",
          customerName: null,
          kitchenName: null,
          variantName: null,
          variantCustomerName: null,
          variantKitchenName: null,
        },
        productId: "cheese",
        name: "Cheese",
        customerName: null,
        kitchenName: null,
        price: "1.00",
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
        maxQuantity: 3,
        preselected: false,
        addAllergens: { milk: {} },
        suitableFor: [],
      },
    ],
  },
];

// As the server lists a parked dish not yet sent whose allergens are unreviewed: no nutrition.
const listed: TabLine = {
  id: "l-1",
  lineNo: 1,
  customerName: "Bocadillo carta",
  changesAfterSending: null,
  stationId: null,
  movable: false,
  name: "Bocadillo",
  productId: "bocadillo",
  parentLineNo: null,
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "4.00",
  servedAt: null,
  courseId: null,
  sentAt: null,
  firedAt: null,
  state: null,
  groupId: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
};

const cheeseLine: TabLine = {
  ...listed,
  id: "l-2",
  lineNo: 2,
  name: "Cheese",
  customerName: "Cheese",
  productId: "cheese",
  parentLineNo: 1,
  listId: "toppings",
  unitPriceGross: "1.00",
};

async function openedSheet(
  allergens: TillProduct["allergens"],
  cheesePerDish = 0,
  dishes: readonly [TabLine, ...TabLine[]] = [listed],
) {
  const withCheese = cheesePerDish > 0;
  const [dish, ...rest] = dishes;
  const store = new WorkingOrderStore();
  store.loadFrom(
    "wo-9",
    [
      {
        workingOrderLineId: dish.id,
        product: product(allergens, withCheese ? { offeredModifiers: toppings } : {}),
        quantity: String(dishes.length),
        ...(rest.length === 0 ? {} : { portionLineIds: dishes.map((portion) => portion.id) }),
        ...(withCheese
          ? {
              extras: [
                {
                  listId: "toppings",
                  productId: "cheese",
                  name: "Cheese",
                  price: "1.00",
                  quantity: cheesePerDish,
                },
              ],
            }
          : {}),
      },
    ],
    undefined,
    4,
  );
  const storedLines: StoredLines = {
    orderId: "wo-9",
    revision: 4,
    lines: withCheese
      ? dishes.flatMap((portion) => [
          portion,
          {
            ...cheeseLine,
            id: `${portion.id}-cheese`,
            lineNo: portion.lineNo + 1,
            parentLineNo: portion.lineNo,
            quantity: `${cheesePerDish}.000`,
          },
        ])
      : dishes,
  };
  return openCounterDish({ store, storedLines });
}

const facts = (more: Element) => more.querySelector("[data-sent-facts]")!;
const said = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
/** The allergen and diet names the dish facts' icon row inside `node` carries. */
const chips = (node: Element) =>
  [...node.querySelectorAll("wt-dish-facts")].flatMap((each) =>
    [...each.shadowRoot!.querySelectorAll('wt-icon[role="img"]')].map((icon) =>
      icon.getAttribute("aria-label"),
    ),
  );

it("keeps a parked dish's sheet as it was while it slides away", async () => {
  const { basket, controls } = await openedSheet({ gluten: { kinds: ["wheat"] } });
  const more =
    basket.shadowRoot!.querySelector<HTMLElementTagNameMap["wt-row-actions"]>(
      "[data-draft-dish-sheet]",
    )!;
  const popup = more.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  await slidIn(actionSheetPart(popup));
  const text = said(controls);
  more.style.setProperty("--wt-duration-move", "9s");
  more.hide();
  await more.updateComplete;
  await frames(2);
  expect(popup.matches(":popover-open")).toBe(true);
  expect(popup.hasAttribute("data-leaving")).toBe(true);
  expect(controls.isConnected).toBe(true);
  expect(said(controls)).toBe(text);
  await endSlide(popup, actionSheetPart(popup));
  expect(popup.matches(":popover-open")).toBe(false);
  expect(controls.isConnected).toBe(false);
});

it("names a parked dish's allergens in its sheet", async () => {
  const { controls: more } = await openedSheet({ gluten: { kinds: ["wheat"] } });
  expect(chips(more)).toEqual(["Cereals containing gluten (Wheat)"]);
});

it("heads a parked weighed dish's sheet with its amount in grams", async () => {
  const store = new WorkingOrderStore();
  const weighed = product({}, { pricingUnit: "weight" });
  const line = { workingOrderLineId: listed.id, product: weighed, quantity: "0.200" };
  store.loadFrom("wo-9", [line], undefined, 4);
  const dish: TabLine = {
    ...listed,
    quantity: "0.200",
    unitPrecision: 3,
    countsWholePortions: false,
    unitName: { en: "kg" },
    hardwareUnit: "kg",
  };
  const storedLines: StoredLines = { orderId: "wo-9", revision: 4, lines: [dish] };
  const { controls } = await openCounterDish({ store, storedLines });
  expect(facts(controls).getAttribute("heading")).toBe("Bocadillo\u00a0200\u00a0g");
});

it("names the allergens an extra adds in the parked dish's sheet", async () => {
  const { controls: more } = await openedSheet({ gluten: { kinds: ["wheat"] } }, 1);
  expect(chips(more)).toEqual(["Cereals containing gluten (Wheat)", "Milk"]);
  expect(said(facts(more))).toBe("Cheese");
});

it("shows the extra count per dish in the sheet for two matching parked dishes", async () => {
  const { controls: more } = await openedSheet({}, 2, [
    listed,
    { ...listed, id: "l-3", lineNo: 3 },
  ]);
  expect(said(facts(more))).toBe("Cheese × 2");
});

it("says a parked dish's allergens are not yet reviewed in its sheet", async () => {
  const { controls: more } = await openedSheet(null);
  expect(said(facts(more))).toContain(t("product_info.not_reviewed"));
  expect(chips(more)).toEqual([]);
});

it("says a parked dish's allergens are not yet reviewed in its sheet, even where its bill listing names some", async () => {
  const { controls: more } = await openedSheet(null, 0, [
    {
      ...listed,
      nutrition: { allergens: { gluten: {}, sulphites: {} }, dietaryDeclarations: ["no_meat"] },
    },
  ]);
  expect(said(facts(more))).toContain(t("product_info.not_reviewed"));
  expect(chips(more)).toEqual([]);
});

type Panel = LitElement & {
  scope: string;
  billId: string;
  snapshot: unknown;
  busy: boolean;
  now: number;
  sheetFor?: TillSentOrders["sheetFor"];
};

type More = HTMLElement & { updateComplete: Promise<unknown> };

/** The sheet opened by tapping a sent dish. */
async function sentMore(): Promise<More> {
  const bravas = sentDish("bravas", {
    nutrition: { allergens: { gluten: {} }, dietaryDeclarations: [] },
  });
  const { el } = await mountWidget<Panel>("till-sent-orders", {
    scope: "visit-1",
    billId: "b1",
    snapshot: { scope: "visit-1", billId: "b1", current: sentCurrent([bravas]) },
    busy: false,
    sheetFor: (row) =>
      sentDishSheet({
        row: row.lead.row,
        line: undefined,
        extraLine: () => undefined,
        group: undefined,
        station: undefined,
        quantity: row.lead.row.quantity,
        price: "",
        state: nothing,
        served: undefined,
        allergy: undefined,
        disabled: false,
        choices: [{ action: "comp", act: () => {} }],
      }),
  });
  await userEvent.click(el.shadowRoot!.querySelector<HTMLElement>('[data-sent-row="bravas"]')!);
  await el.updateComplete;
  const more = el.shadowRoot!.querySelector<More>("li[data-open] [data-sent-more]")!;
  await more.updateComplete;
  return more;
}

/** Opens `more`'s sheet with a tap on ⋮. */
async function tapOpen(more: More): Promise<void> {
  if (!menuOpen(more))
    await userEvent.click(more.shadowRoot!.querySelector<HTMLElement>("button[part=trigger]")!);
  await more.updateComplete;
}

/** The element holding focus, through every shadow root. */
function focused(): Element | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

/** The sheet's own surface, named for the dish, which `more` draws its bottom sheet in. */
const sheetOf = (more: Element) =>
  more.shadowRoot!.querySelector("wt-step-sheet")!.shadowRoot!.querySelector("[part=sheet]")!;

it.each(["sent", "parked"])(
  "focuses the %s dish sheet before Tab reaches the dish facts",
  async (kind) => {
    const parked =
      kind === "parked" ? await openedSheet({ gluten: { kinds: ["wheat"] } }) : undefined;
    const more = parked
      ? parked.basket.shadowRoot!.querySelector<More>("[data-draft-dish-sheet]")!
      : await sentMore();
    if (!parked) await tapOpen(more);
    const dishFacts = facts(parked?.controls ?? more) as LitElement;
    await dishFacts.updateComplete;
    const disclosure = dishFacts.shadowRoot!.querySelector<LitElement>("wt-disclosure")!;
    await disclosure.updateComplete;
    const control = disclosure.shadowRoot!.querySelector('[part="header"]');
    expect(control).not.toBeNull();
    // The sheet focuses its start once its rows have drawn.
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    expect(focused()).toBe(sheetOf(more));
    expect(sheetOf(more).getAttribute("aria-label")).toBe(more.getAttribute("sheet-label"));
    await userEvent.keyboard("{Tab}");
    if (parked) {
      expect(focused()).toHaveAttribute("data-step", "-1");
      await userEvent.keyboard("{Tab}");
      expect(focused()).toHaveAttribute("data-step", "1");
      await userEvent.keyboard("{Tab}");
    }
    expect(focused()).toBe(control);
  },
);
