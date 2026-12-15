import { describe, expect, it, vi } from "vitest";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import { storedDish } from "../screens/till-table-order-screen.sent-fallback.test-helpers.js";
import type { OrderLine } from "../state/working-order.js";
import { stationMove } from "./basket-listed-lines.js";

const croquettes: TillProduct = {
  id: "croquettes",
  name: "Croquettes",
  customerName: { en: "Croquettes" },
  pricingUnit: "each",
  unitPrice: "3.00",
  category: null,
  allergens: null,
};

const sentDish = (over: Partial<TabLine> & Pick<TabLine, "id" | "lineNo">): TabLine => ({
  ...storedDish,
  stationId: "grill",
  movable: true,
  sentAt: "2026-12-14T12:00:00.000Z",
  firedAt: "2026-12-14T12:00:00.000Z",
  ...over,
});

const listing = (...lines: TabLine[]) => ({ orderId: "order-1", revision: 4, lines });
const basketLine = (over: Partial<OrderLine> = {}): OrderLine => ({
  workingOrderLineId: "d-1",
  product: croquettes,
  quantity: "1",
  ...over,
});
const named = () => vi.fn(() => "Croquettes, large");

describe("stationMove", () => {
  it("moves a sent, movable dish of one portion to another station, without lineIds", () => {
    const name = named();
    const move = stationMove(basketLine(), listing(sentDish({ id: "d-1", lineNo: 1 })), name);
    expect(move).toStrictEqual({
      workingOrderId: "order-1",
      lineId: "d-1",
      name: "Croquettes, large",
      stationId: "grill",
      counter: true,
    });
    expect(name).toHaveBeenCalledOnce();
  });

  it("moves every portion of a grouped row together, naming each in lineIds", () => {
    const move = stationMove(
      basketLine({ quantity: "2", portionLineIds: ["d-1", "d-2"] }),
      listing(
        sentDish({ id: "d-1", lineNo: 1 }),
        sentDish({ id: "d-2", lineNo: 2, stationId: "fryer" }),
      ),
      named(),
    );
    expect(move).toStrictEqual({
      workingOrderId: "order-1",
      lineId: "d-1",
      lineIds: ["d-1", "d-2"],
      name: "Croquettes, large",
      stationId: "grill",
      counter: true,
    });
  });

  it("moves a dish fired but not yet sent", () => {
    const move = stationMove(
      basketLine(),
      listing(sentDish({ id: "d-1", lineNo: 1, sentAt: null })),
      named(),
    );
    expect(move?.lineId).toBe("d-1");
  });

  it("moves a dish sent but not yet fired", () => {
    const move = stationMove(
      basketLine(),
      listing(sentDish({ id: "d-1", lineNo: 1, firedAt: null })),
      named(),
    );
    expect(move?.lineId).toBe("d-1");
  });

  describe("offers no move, and never reads the dish's name,", () => {
    const refused: [string, OrderLine, ReturnType<typeof listing> | null][] = [
      ["with no listing", basketLine(), null],
      [
        "for a dish missing from the listing",
        basketLine({ workingOrderLineId: "gone" }),
        listing(sentDish({ id: "d-1", lineNo: 1 })),
      ],
      [
        "for an extra listed under a dish",
        basketLine(),
        listing(sentDish({ id: "d-1", lineNo: 2, parentLineNo: 1 })),
      ],
      [
        "for a dish neither sent nor fired",
        basketLine(),
        listing(sentDish({ id: "d-1", lineNo: 1, sentAt: null, firedAt: null })),
      ],
      [
        "for a dish that cannot move",
        basketLine(),
        listing(sentDish({ id: "d-1", lineNo: 1, movable: false })),
      ],
      [
        "for a grouped row with one portion that cannot move",
        basketLine({ quantity: "2", portionLineIds: ["d-1", "d-2"] }),
        listing(
          sentDish({ id: "d-1", lineNo: 1 }),
          sentDish({ id: "d-2", lineNo: 2, movable: false }),
        ),
      ],
    ];

    it.each(refused)("%s", (_case, line, stored) => {
      const name = vi.fn((): string => {
        throw new Error("the name is read only for a move");
      });
      expect(stationMove(line, stored, name)).toBeNull();
      expect(name).not.toHaveBeenCalled();
    });
  });
});
