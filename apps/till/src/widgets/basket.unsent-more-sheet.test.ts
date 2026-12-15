import { afterEach, beforeEach, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { type LitElement, nothing } from "lit";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore } from "../state/working-order.js";
import { sentCurrent, sentDish } from "../../test/sent-row-fixtures.js";
import { actionSheetPart, endSlide, frames } from "@waitron/ui/src/test-helpers.js";
import { cleanupWidgets, menuOpen, mountWidget, openUnsentMore } from "./test-helpers.js";
import { sentDishSheet } from "./sent-dish-sheet.js";
import type { TillSentOrders } from "./sent-orders.js";
import type { StoredLines, TillBasket } from "./basket.js";
import "./basket.js";
import "../screens/till-counter-screen.js";
import "./sent-orders.js";

// A saved dish not yet sent, opened on the Counter: its ⋮ sheet says what the opened row says about
// the dish's allergens, and draws its last choice as the sent dish's sheet draws its own.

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
          id: "each",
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

async function openedRow(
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
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    storedLines,
    counterTicket: true,
    compactRows: true,
  });
  el.openedLine = store.lines[0]!;
  await el.updateComplete;
  return el.shadowRoot!.querySelector<HTMLElement>(".draft-row[data-open]")!;
}

async function openedSheet(
  allergens: TillProduct["allergens"],
  cheesePerDish = 0,
  dishes: readonly [TabLine, ...TabLine[]] = [listed],
) {
  const row = await openedRow(allergens, cheesePerDish, dishes);
  return { row, more: await openUnsentMore(row) };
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

it("keeps a parked dish's ⋮ sheet as it was while it slides away", async () => {
  const { more } = await openedSheet({ gluten: { kinds: ["wheat"] } });
  const popup = more.shadowRoot!.querySelector<HTMLElement>("[popover]")!;
  const text = said(more);
  more.style.setProperty("--wt-duration-move", "9s");
  more.hide();
  await more.updateComplete;
  await frames(2);
  expect(popup.matches(":popover-open")).toBe(true);
  expect(popup.hasAttribute("data-leaving")).toBe(true);
  expect(said(more)).toBe(text);
  await endSlide(popup, actionSheetPart(popup));
  expect(popup.matches(":popover-open")).toBe(false);
});

it("keeps the dish and extra allergens together when tapping a parked Counter dish", async () => {
  const row = await openedRow({ gluten: { kinds: ["wheat"] } }, 1);
  const { store, storedLines } = (row.getRootNode() as ShadowRoot).host as TillBasket;
  const { el } = await mountWidget<HTMLElementTagNameMap["till-counter-screen"]>(
    "till-counter-screen",
    { store, storedLines },
  );
  const basket = el.shadowRoot!.querySelector("till-basket")!;
  await userEvent.click(basket.shadowRoot!.querySelector<HTMLElement>("[data-draft-row]")!);
  const controls = basket.querySelector("[data-draft-open]")!;
  expect(chips(controls)).toEqual(["Cereals containing gluten (Wheat)", "Milk"]);
  expect(said(controls.querySelector("wt-dish-facts")!)).toContain("Cheese");
});

it("names a parked dish's allergens in its ⋮ sheet, as its opened row does", async () => {
  const { more } = await openedSheet({ gluten: { kinds: ["wheat"] } });
  expect(chips(more)).toEqual(["Cereals containing gluten (Wheat)"]);
});

it("names the allergens an extra adds in the parked dish's ⋮ sheet, as its opened row does", async () => {
  const { row, more } = await openedSheet({ gluten: { kinds: ["wheat"] } }, 1);
  expect(said(row)).toContain("Milk");
  expect(chips(more)).toEqual(["Cereals containing gluten (Wheat)", "Milk"]);
  expect(said(facts(more))).toBe("Cheese");
});

it("shows the extra count per dish in More for two matching parked dishes", async () => {
  const { more } = await openedSheet({}, 2, [listed, { ...listed, id: "l-3", lineNo: 3 }]);
  expect(said(facts(more))).toBe("2 × Cheese");
});

it("says a parked dish's allergens are not yet reviewed in its ⋮ sheet, as its opened row does", async () => {
  const { row, more } = await openedSheet(null);
  expect(said(row)).toContain(t("product_info.not_reviewed"));
  expect(said(facts(more))).toContain(t("product_info.not_reviewed"));
  expect(chips(more)).toEqual([]);
});

it("says a parked dish's allergens are not yet reviewed in its ⋮ sheet, as its opened row does, even where its bill listing names some", async () => {
  const { row, more } = await openedSheet(null, 0, [
    {
      ...listed,
      nutrition: { allergens: { gluten: {}, sulphites: {} }, dietaryDeclarations: ["no_meat"] },
    },
  ]);
  expect(said(row)).toContain(t("product_info.not_reviewed"));
  expect(row.querySelector('wt-icon[name^="allergen-"], wt-icon[name^="diet-"]')).toBeNull();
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

/** The last choice in an opened sent dish's ⋮ sheet on the table screen's panel. */
async function sentLastChoice(): Promise<HTMLElement> {
  const more = await sentMore();
  await tapOpen(more);
  return [...more.querySelectorAll<HTMLElement>("[data-row-choice]")].at(-1)!;
}

const bottomLine = (choice: HTMLElement) => {
  const style = getComputedStyle(choice);
  return { width: style.borderBottomWidth, style: style.borderBottomStyle };
};

it.each([
  [390, 844],
  [1024, 768],
])(
  "at %i wide leaves out the line under the ⋮ sheet's last choice, as the sent dish's sheet does",
  async (width, height) => {
    await page.viewport(width, height);
    const sent = bottomLine(await sentLastChoice());
    const { more } = await openedSheet(null);
    const unsent = [...more.querySelectorAll<HTMLElement>("[data-row-choice]")].at(-1)!;
    expect(unsent.hasAttribute("data-comp-line")).toBe(true);
    expect(bottomLine(unsent)).toEqual(sent);
    expect(
      unsent.assignedSlot!.assignedSlot!.parentElement!.hasAttribute("data-ends-in-line"),
    ).toBe(true);
  },
);

/** The element holding focus, through every shadow root. */
function focused(): Element | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}

/** The sheet's own surface, named for the dish, which `more` draws its bottom sheet in. */
const sheetOf = (more: Element) =>
  more.shadowRoot!.querySelector("wt-step-sheet")!.shadowRoot!.querySelector("[part=sheet]")!;

const counterMore = async () =>
  (await openedRow({ gluten: { kinds: ["wheat"] } })).querySelector<More>("[data-unsent-more]")!;

it.each([
  ["the table screen's sent dish", sentMore],
  ["the Counter's parked dish", counterMore],
])(
  "opens %s's ⋮ sheet with focus on the sheet itself, not on a control in the dish's facts, then Tab reaches that control",
  async (_, drawn) => {
    const more = await drawn();
    await more.updateComplete;
    await tapOpen(more);
    const dishFacts = facts(more) as LitElement;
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
    expect(focused()).toBe(control);
  },
);
