import { render, type TemplateResult } from "lit";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import type { HardwareUnit } from "@waitron/shared";
import { applyTokens } from "@waitron/ui";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale, t } from "../i18n/t.js";
import { WorkingOrderStore, type OrderLine, type SelectedExtra } from "../state/working-order.js";
import { mount as mountOrder, resized } from "../screens/till-table-order-screen.test-helpers.js";
import "./basket.js";
import type { StoredLines, TillBasket } from "./basket.js";
import { transferLocalCopy } from "./department-transfers.js";
import { draftFamilyHeader } from "./draft-portions.js";
import { orderExtraLabel } from "./draft-row.js";
import "./last-added.js";
import type { TillLastAdded } from "./last-added.js";
import { lateSendPrompt } from "./late-send-prompts.js";
import type { TillModifierPicker } from "./modifier-picker.js";
import "./modifier-picker.js";
import { draftSelectLabel } from "./row-selection.js";
import { cleanupWidgets, mountWidget, openCounterDish, resizeTestWindow } from "./test-helpers.js";

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanupWidgets();
  setLocale("en");
});

const item = (
  productId: string,
  name: string,
  portion: string,
  unit: { short: string; precision: number; hardwareUnit?: HardwareUnit },
) => ({
  presentation: {
    name,
    customerName: null,
    kitchenName: null,
    variantName: null,
    variantCustomerName: null,
    variantKitchenName: null,
  },
  productId,
  name,
  customerName: null,
  kitchenName: null,
  price: "1.00",
  portion,
  unit: {
    id: `unit-${unit.short}`,
    staffName: unit.short,
    staffAbbreviation: unit.short,
    name: {},
    abbreviation: {},
    precision: unit.precision,
    hardwareUnit: unit.hardwareUnit ?? null,
  },
  maxQuantity: null,
  preselected: false,
  addAllergens: null,
  suitableFor: [],
});
const kg = { short: "kg", precision: 3, hardwareUnit: "kg" as const };

const board: TillProduct = {
  id: "board",
  menuItemId: "offer-board",
  name: "Board",
  unitPrice: "10.00",
  pricingUnit: "each",
  category: null,
  allergens: {},
  offeredModifiers: [
    {
      kind: "extras",
      id: "cheeses",
      name: "Cheeses",
      customerName: null,
      kitchenName: null,
      minPicks: 0,
      maxPicks: null,
      items: [
        item("manchego", "Manchego", "0.200", kg),
        item("cabrales", "Cabrales", "0.050", kg),
        item("oil", "Oil", "0.5", { short: "sp", precision: 1 }),
        item("bread", "Bread", "1", { short: "ea", precision: 0 }),
      ],
    },
  ],
};
const pick = (productId: string, name: string, quantity: number): SelectedExtra => ({
  listId: "cheeses",
  productId,
  name,
  price: "1.00",
  quantity,
});
const extras = [
  pick("manchego", "Manchego", 1),
  pick("cabrales", "Cabrales", 2),
  pick("bread", "Bread", 2),
];
const words = ["Manchego 200 g", "Cabrales 100 g", "Bread × 2"];
const line = (over: Partial<OrderLine> = {}): OrderLine => ({
  product: board,
  quantity: "1",
  extras,
  ...over,
});

const read = (node: Element) => node.textContent!.replace(/\s+/g, " ").trim();
const texts = (root: ParentNode, selector: string) =>
  [...root.querySelectorAll(selector)].map(read);

async function basketOf(lines: OrderLine[], props: Partial<TillBasket> = {}) {
  const store = new WorkingOrderStore();
  store.loadFrom("wo-9", lines, undefined, 4);
  const { el } = await mountWidget<TillBasket>("till-basket", {
    store,
    lineDetails: true,
    ...props,
  });
  return el;
}

function drawn(template: TemplateResult): HTMLElement {
  const host = document.createElement("div");
  applyTokens(host);
  document.body.append(host);
  render(template, host);
  onTestFinished(() => host.remove());
  return host;
}

it.each<[string, OrderLine]>([
  ["one dish", line()],
  ["three of the dish", line({ quantity: "3" })],
  [
    "half a kilogram of the dish",
    line({ product: { ...board, pricingUnit: "weight" }, quantity: "0.500" }),
  ],
])("shows an unsent extra's portion times its count for one dish, on %s", async (_name, each) => {
  const el = await basketOf([each], { compactRows: true, stacked: true });
  expect(texts(el.shadowRoot!, "[data-draft-extra]")).toEqual(words);
});

it.each([
  ["en", 5, "Manchego 1 kg"],
  ["en", 6, "Manchego 1.2 kg"],
  ["es", 6, "Manchego 1,2 kg"],
])("reads kilograms from one up, in %s for %s picks", (locale, quantity, text) => {
  setLocale(locale);
  expect(orderExtraLabel(line(), pick("manchego", "Manchego", quantity))).toBe(text);
});

it("shows a venue's own measured unit, and leaves an extra no list offers as a count", () => {
  expect(orderExtraLabel(line(), pick("oil", "Oil", 3))).toBe("Oil 1.5 sp");
  expect(orderExtraLabel(line(), pick("gone", "Gone", 2))).toBe("Gone × 2");
  expect(orderExtraLabel(line(), pick("bread", "Bread", 1))).toBe("Bread");
});

it("shows the weight on the basket's full row and on the box that selects a row", async () => {
  const el = await basketOf([line()]);
  expect(texts(el.shadowRoot!, ".option > .name")).toEqual(words);
  expect(draftSelectLabel(line(), undefined).replaceAll(" ", " ")).toBe(
    [t("table.select_line"), "Board", ...words].join(" · "),
  );
});

it("shows the weight on the heading over matching unsent dishes", () => {
  const host = drawn(
    draftFamilyHeader({
      family: [line(), line()],
      indexes: [0, 1],
      expanded: false,
      canToggle: () => true,
      toggle: () => undefined,
    }),
  );
  for (const each of words) expect(read(host)).toContain(each);
});

it("shows the weight on Last added", async () => {
  const store = new WorkingOrderStore();
  store.addProduct(board, "1", { extras });
  const { el } = await mountWidget<TillLastAdded>("till-last-added", { store });
  expect(texts(el.shadowRoot!, ".modifier-answer")).toEqual(words);
});

it("shows the weight in a colleague's unsent order", async () => {
  const { el, host } = await mountOrder({
    otherDrafts: [
      { id: "draft-alex", revision: 3, ownerName: "Alex", takenFromYou: false, lines: [line()] },
    ],
  });
  await resizeTestWindow(1280);
  host.style.width = "1280px";
  await resized(el);
  expect(texts(el.shadowRoot!, "[data-other-draft-line] .modifier-answer")).toEqual(words);
});

it("shows the weight in the copy kept when an order moved to another department", () => {
  const host = drawn(
    transferLocalCopy(
      { label: "Lunch", lines: [line({ notOfferedExtras: [pick("gone", "Gone", 2)] })] },
      () => undefined,
    ),
  );
  expect(texts(host, "[data-local-line] > div")).toEqual([...words, "Gone × 2"]);
});

it("shows the weight of extras sent after a kitchen has closed", () => {
  const prompt = lateSendPrompt([line()], [], "extras", vi.fn(), vi.fn());
  expect(prompt.dishes[0]!.extras!.map((each) => each.replaceAll(" ", " "))).toEqual(words);
});

it("shows the weight on the dish options sheet when it can only be read", async () => {
  const { el } = await mountWidget<TillModifierPicker>("till-modifier-picker", {
    product: board,
    quantity: "1",
    initialSelections: { extras },
    lineDetails: true,
    readOnly: true,
  });
  expect(texts(el.shadowRoot!, ".recorded-value")).toEqual(expect.arrayContaining(words));
});

const stored = (over: Partial<TabLine>): TabLine => ({
  id: "l-1",
  lineNo: 1,
  customerName: "Board",
  changesAfterSending: null,
  stationId: null,
  movable: false,
  name: "Board",
  productId: "board",
  parentLineNo: null,
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "10.00",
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
  ...over,
});

it("shows the weight in the sheet of a saved dish not yet sent", async () => {
  const store = new WorkingOrderStore();
  store.loadFrom("wo-9", [line({ workingOrderLineId: "l-1" })], undefined, 4);
  const { controls } = await openCounterDish({
    store,
    storedLines: { orderId: "wo-9", revision: 4, lines: [stored({})] },
  });
  expect(read(controls.querySelector("[data-sent-facts]")!)).toContain(words.join(" · "));
});

it.each([
  ["compact", { compactRows: true, counterTicket: true, counterRound: true }, "[data-draft-extra]"],
  ["full", {}, ".option > .name"],
] as const)(
  "keeps the weight a sent dish was sent with after the menu's portion changes, on its %s row",
  async (_name, props, selector) => {
    const sent = { sentAt: "2026-12-24T12:00:00.000Z", firedAt: "2026-12-24T12:00:00.000Z" };
    const storedLines: StoredLines = {
      orderId: "wo-9",
      revision: 4,
      lines: [
        stored({ ...sent, quantity: "2.000" }),
        stored({
          ...sent,
          id: "l-2",
          lineNo: 2,
          name: "Cabrales",
          productId: "cabrales",
          parentLineNo: 1,
          listId: "cheeses",
          quantity: "1.200",
          unitName: { en: "kg" },
          hardwareUnit: "kg",
        }),
      ],
    };
    const el = await basketOf(
      [
        line({
          workingOrderLineId: "l-1",
          quantity: "2",
          extras: [pick("cabrales", "Cabrales", 2)],
        }),
      ],
      { storedLines, ...props },
    );
    expect(texts(el.shadowRoot!, selector)).toEqual(["Cabrales 600 g"]);
  },
);
