// Layer: the pure rule for whether a sent dish's Change… shows, and which step it opens.
import { describe, expect, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { TabLine } from "../api/kitchen-api.js";
import { recallOffer } from "./recall-offer.js";

function line(fields: Partial<TabLine>): TabLine {
  return {
    id: "dish",
    customerName: "Sirloin steak",
    stationId: "grill",
    changesAfterSending: null,
    movable: true,
    lineNo: 1,
    productId: "steak",
    quantity: "1",
    unitPriceGross: "20.00",
    servedAt: null,
    courseId: null,
    sentAt: "2026-12-03T12:00:00.000Z",
    firedAt: "2026-12-03T12:00:00.000Z",
    state: "queued",
    groupId: null,
    note: null,
    listId: null,
    menuItemId: "item-steak",
    parentProductId: null,
    ...fields,
  };
}

const extra = (fields: Partial<TabLine> = {}) =>
  line({ id: "extra", lineNo: 2, parentLineNo: 1, productId: "chips", listId: "sides", ...fields });

type Discount = Pick<PendingDiscountView, "lines" | "target">;

function discountOn(lineId: string): Discount {
  return { lines: [{ lineId, takes: "1.00" }], target: { kind: "line", lineId } };
}

const noBillFacts = { discounts: [] };
const noSetMenus = new Map<string, unknown>();

function offer(
  row: { dishes?: TabLine[]; extras?: TabLine[]; held?: boolean } = {},
  bill: {
    holdsMoney?: true;
    hasPayments?: boolean;
    discounts: Discount[];
  } = noBillFacts,
  setMenuDishes: ReadonlyMap<string, unknown> = noSetMenus,
) {
  return recallOffer(
    { dishes: row.dishes ?? [line({})], extras: row.extras ?? [extra()], held: row.held ?? false },
    bill,
    setMenuDishes,
  );
}

describe("the Change… offer on a sent dish", () => {
  it("recalls a held dish straight away", () => {
    expect(offer({ held: true, dishes: [line({ firedAt: null })] })).toBe("recall");
  });

  it("asks about a fired dish the kitchen has not started", () => {
    expect(offer()).toBe("ask");
  });

  it.each(["preparing", "ready"] as const)("goes to the started step for a %s dish", (state) => {
    expect(offer({ dishes: [line({ state })] })).toBe("started");
  });

  it("goes to the started step when an extra's own ticket is started", () => {
    expect(offer({ extras: [extra({ state: "preparing" })] })).toBe("started");
  });

  it("still offers on a bill whose payment was given back in full", () => {
    expect(offer({}, { hasPayments: true, discounts: [] })).toBe("ask");
  });

  it.each([
    ["the bill holds money", offer({}, { holdsMoney: true, discounts: [] })],
    ["the dish's price was cut", offer({ dishes: [line({ listUnitPriceGross: "25.00" })] })],
    ["an extra's price was cut", offer({ extras: [extra({ listUnitPriceGross: "4.00" })] })],
    ["a held discount names the dish", offer({}, { discounts: [discountOn("dish")] })],
    ["a held discount names an extra", offer({}, { discounts: [discountOn("extra")] })],
    [
      "a discount given on it and its twin together names the twin",
      offer(
        {},
        {
          discounts: [
            {
              lines: [
                { lineId: "dish", takes: "1.00" },
                { lineId: "twin", takes: "1.00" },
              ],
              target: { kind: "line", lineId: "twin" },
            },
          ],
        },
      ),
    ],
    [
      "a set-menu discount names the dish as its set menu's line",
      offer({}, { discounts: [{ lines: [], target: { kind: "set_menu", lineId: "dish" } }] }),
    ],
    ["the dish has its own price", offer({ dishes: [line({ custom: true })] })],
    ["part of the dish is cancelled", offer({ dishes: [line({ cancelledQuantity: "1" })] })],
    ["part of an extra is cancelled", offer({ extras: [extra({ cancelledQuantity: "0.5" })] })],
    ["the dish is in a set menu", offer({}, noBillFacts, new Map([["dish", {}]]))],
  ])("is hidden when %s", (_reason, step) => {
    expect(step).toBeUndefined();
  });

  it("is not hidden by a discount on another dish, a zero cancelled count or a bill discount", () => {
    const bill = {
      discounts: [discountOn("other"), { lines: [], target: { kind: "bill" as const } }],
    };
    expect(offer({ dishes: [line({ cancelledQuantity: "0" })] }, bill)).toBe("ask");
  });
});
