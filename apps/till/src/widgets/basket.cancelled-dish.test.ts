import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { decimal } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { setLocale } from "../i18n/t.js";
import { WorkingOrderStore, type OrderLine } from "../state/working-order.js";
import "./basket.js";
import type { TillBasket } from "./basket.js";
import { cleanupWidgets, mountWidget, resizeTestWindow } from "./test-helpers.js";

const product = (id: string, name: string, unitPrice: string): TillProduct => ({
  id,
  name,
  pricingUnit: "each",
  unitPrice,
  category: null,
  allergens: null,
});

const sentLine = (over: Partial<TabLine> & Pick<TabLine, "id" | "lineNo">): TabLine => ({
  customerName: "Customer name",
  changesAfterSending: null,
  stationId: null,
  movable: false,
  productId: over.id,
  parentLineNo: null,
  quantity: "1.000",
  unitPrecision: 0,
  unitPriceGross: "3.00",
  servedAt: null,
  courseId: null,
  sentAt: "2026-12-30T12:00:00.000Z",
  firedAt: "2026-12-30T12:00:00.000Z",
  state: "queued",
  groupId: null,
  note: null,
  listId: null,
  menuItemId: null,
  parentProductId: null,
  ...over,
});

const bacon = { listId: "extras", productId: "bacon", name: "Bacon", price: "1.50", quantity: 1 };
const lines: OrderLine[] = [
  {
    workingOrderLineId: "moved",
    product: product("moved", "Steak", "7.00"),
    quantity: "1",
    extras: [bacon],
  },
  {
    workingOrderLineId: "whole",
    product: product("whole", "Burger", "3.00"),
    quantity: "1",
    extras: [bacon],
  },
  { workingOrderLineId: "live", product: product("croq", "Croquettes", "3.00"), quantity: "1" },
  { workingOrderLineId: "gone", product: product("croq", "Croquettes", "3.00"), quantity: "1" },
  { workingOrderLineId: "free", product: product("free", "Water", "0.00"), quantity: "1" },
  { workingOrderLineId: "menu", product: product("menu", "Soup", "0.00"), quantity: "1" },
  {
    workingOrderLineId: "row-1",
    portionLineIds: ["row-1", "row-2"],
    product: product("row", "Beer", "2.00"),
    quantity: "2",
  },
  { workingOrderLineId: "part", product: product("part", "Tapas", "3.00"), quantity: "2" },
];
const cancelledQuantity = "1.000";
const listed: TabLine[] = [
  sentLine({ id: "moved", lineNo: 10, servedAt: "2026-12-30T12:05:00Z" }),
  sentLine({ id: "side", productId: "bacon", lineNo: 11, parentLineNo: 10, listId: "extras" }),
  sentLine({ id: "whole", lineNo: 1, cancelledQuantity }),
  sentLine({ id: "bacon", lineNo: 2, parentLineNo: 1, listId: "extras", unitPriceGross: "1.50" }),
  sentLine({ id: "live", lineNo: 3, productId: "croq" }),
  sentLine({ id: "gone", lineNo: 4, productId: "croq", cancelledQuantity }),
  sentLine({ id: "free", lineNo: 5, unitPriceGross: "0.00", cancelledQuantity }),
  sentLine({ id: "menu", lineNo: 6, unitPriceGross: "0.00", cancelledQuantity }),
  sentLine({ id: "row-1", lineNo: 7, productId: "row", unitPriceGross: "2.00", cancelledQuantity }),
  sentLine({ id: "row-2", lineNo: 8, productId: "row", unitPriceGross: "2.00", cancelledQuantity }),
  sentLine({ id: "part", lineNo: 9, quantity: "2.000", cancelledQuantity }),
];

const charged = "Cancelled, charged";

beforeEach(() => setLocale("en"));
afterEach(cleanupWidgets);

describe.each([
  [390, 844],
  [1280, 800],
])("a dish cancelled on a sent Counter order at %i × %i", (width, height) => {
  it.each([
    ["on its own rows", { counterTicket: true, lineDetails: true }],
    ["in a round", { counterTicket: true, counterRound: true, compactRows: true }],
  ])(
    "says so, and whether it is charged, and has no ×, once all of it is: %s",
    async (_n, props) => {
      await resizeTestWindow(width, height);
      const store = new WorkingOrderStore();
      store.loadFrom("wo-9", structuredClone(lines), undefined, 4);
      const { el } = await mountWidget<TillBasket>("till-basket", {
        store,
        storedLines: { orderId: "wo-9", revision: 4, lines: listed },
        coursePrices: new Map([
          [store.lines[5]!, { amount: decimal("0.00"), covered: true, names: ["Daily"] }],
        ]),
        ...props,
      });
      const rows = [...el.shadowRoot!.querySelectorAll<HTMLElement>(".entry")];
      expect(
        rows.map((row) => [
          row.querySelector(".product-name")!.textContent,
          row.textContent!.match(/Cancelled(, charged)?/)?.[0],
          [...row.querySelectorAll("[data-cancel-line], [data-cancel-extra]")].length,
        ]),
      ).toEqual([
        [expect.stringContaining("Steak"), undefined, 0],
        [expect.stringContaining("Burger"), charged, 0],
        [expect.stringContaining("Croquettes"), undefined, 1],
        [expect.stringContaining("Croquettes"), charged, 0],
        [expect.stringContaining("Water"), "Cancelled", 0],
        [expect.stringContaining("Soup"), charged, 0],
        [expect.stringContaining("Beer"), charged, 0],
        // One stored line of two, one of them cancelled.
        [expect.stringContaining("Tapas"), undefined, 1],
      ]);
      const words = page.elementLocator(rows[1]!).getByText(charged, { exact: true });
      await expect.element(words).toBeVisible();
      const box = words.element().getBoundingClientRect();
      expect(box.top).toBeGreaterThanOrEqual(
        rows[1]!.querySelector(".product-name")!.getBoundingClientRect().bottom - 1,
      );
      expect(box.right).toBeLessThanOrEqual(rows[1]!.getBoundingClientRect().right);
    },
  );
});
