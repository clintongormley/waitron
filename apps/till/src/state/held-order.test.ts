import { describe, expect, it } from "vitest";
import type { HeldOrder } from "../api/orders-api.js";
import { basketLinesOf } from "./held-order.js";

const order = (lines: HeldOrder["lines"]): HeldOrder => ({
  id: "wo-1",
  zoneId: null,
  expectedEdit: null,
  kitchenNote: { scope: { workingOrderId: "wo-1" }, note: null, revision: 0, ownerRevision: 0 },
  orderNumber: 5,
  label: null,
  revision: 2,
  total: "25.00",
  invoiceType: "F2",
  dining: "eat_in",
  diningChoice: "none",
  discounts: [],
  lines,
});

describe("basketLinesOf: a stored custom line", () => {
  it("keeps its note, sends Nowhere as no station, and gives each line its own stand-in", () => {
    const { lines, banner } = basketLinesOf(
      order([
        {
          workingOrderLineId: "l1",
          custom: true,
          productId: "hidden",
          name: "Birthday cake",
          unitPriceGross: "12.50",
          quantity: "2.000",
          makeAt: null,
          note: "No candles",
        },
        {
          workingOrderLineId: "l2",
          custom: true,
          productId: "hidden",
          name: "Bottle of white wine",
          unitPriceGross: "12.50",
          quantity: "1.000",
          makeAt: "kitchen",
        },
      ]),
      null,
      [],
      () => undefined,
    );
    expect(banner).toBeUndefined();
    expect(lines).toEqual([
      {
        product: {
          id: "l1",
          name: "Birthday cake",
          pricingUnit: "each",
          unitPrice: "12.50",
          category: null,
          allergens: null,
        },
        quantity: "2",
        custom: true,
        workingOrderLineId: "l1",
        note: "No candles",
      },
      {
        product: {
          id: "l2",
          name: "Bottle of white wine",
          pricingUnit: "each",
          unitPrice: "12.50",
          category: null,
          allergens: null,
        },
        quantity: "1",
        custom: true,
        workingOrderLineId: "l2",
        makeAt: "kitchen",
      },
    ]);
  });
});
