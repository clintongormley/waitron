import type { PendingDiscountView } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import type { TabLine } from "../api/kitchen-api.js";
import type { TillProduct } from "../api/menu-api.js";
import type { SaleLine } from "../api/order-types.js";
import type { StoredLines } from "../widgets/basket.js";
import { foldRetrievedPortions, portionWireLines } from "./counter-portion-rows.js";
import type { OrderLine } from "./working-order.js";

const beer: TillProduct = {
  id: "cana",
  name: "Beer",
  menuItemId: "offer-cana",
  unit: {
    staffName: "Staff unit",
    staffAbbreviation: "su",
    id: "unit-each",
    name: { en: "unit", es: "unidad" },
    abbreviation: { en: "ea", es: "ud" },
    precision: 0,
    hardwareUnit: null,
  },
  unitPrice: "2.00",
  category: null,
  allergens: null,
};

function stored(id: string, lineNo: number, over: Partial<TabLine> = {}): TabLine {
  return {
    customerName: "Customer name",
    id,
    lineNo,
    stationId: "bar",
    changesAfterSending: null,
    movable: true,
    name: "Beer",
    productId: "cana",
    parentProductId: null,
    parentLineNo: null,
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "2.00",
    servedAt: null,
    courseId: null,
    sentAt: null,
    firedAt: null,
    state: null,
    groupId: null,
    note: null,
    listId: null,
    menuItemId: "offer-cana",
    portion: true,
    ...over,
  };
}

const basketLine = (id: string, over: Partial<OrderLine> = {}): OrderLine => ({
  product: beer,
  quantity: "1",
  workingOrderLineId: id,
  ...over,
});

const listing = (lines: TabLine[]): StoredLines => ({ orderId: "o1", revision: 4, lines });

describe("A1208 counter rows: folding a retrieved order's portions", () => {
  it("shows three identical bound portions as one row of three, its members in line order", () => {
    const listed = listing([stored("c3", 3), stored("c1", 1), stored("c2", 2)]);
    const folded = foldRetrievedPortions(
      [basketLine("c3"), basketLine("c1"), basketLine("c2")],
      listed,
      false,
      [],
    );
    expect(folded).toEqual([
      basketLine("c1", { quantity: "3", portionLineIds: ["c1", "c2", "c3"] }),
    ]);
  });

  it("keeps two custom items rung apart as two rows, however alike, and folds a menu dish's portions across rounds", () => {
    const cake = (id: string) =>
      basketLine(id, { custom: { name: "Cake", unitPriceGross: "2.00", takeawayRateBp: null } });
    const hidden = { productId: "hidden", name: "Cake", menuItemId: null, custom: true as const };
    const listed = listing([
      stored("k1", 1, { ...hidden, portionGroup: "g1" }),
      stored("k2", 2, { ...hidden, portionGroup: "g1" }),
      stored("k3", 3, { ...hidden, portionGroup: "g2" }),
      stored("c1", 4, { portionGroup: "g3" }),
      stored("c2", 5, { portionGroup: "g4" }),
    ]);
    const folded = foldRetrievedPortions(
      [cake("k1"), cake("k2"), cake("k3"), basketLine("c1"), basketLine("c2")],
      listed,
      false,
      [],
    );
    expect(folded.map((line) => [line.quantity, line.portionLineIds])).toEqual([
      ["2", ["k1", "k2"]],
      ["1", undefined],
      ["2", ["c1", "c2"]],
    ]);
  });

  it.each<[string, Partial<TabLine>]>([
    ["another note", { note: "no foam" }],
    ["another kitchen state", { state: "ready", firedAt: "2026-10-29T12:00:00.000Z" }],
    ["another price", { unitPriceGross: "2.50" }],
  ])("keeps a portion with %s as a row of its own", (_, over) => {
    const listed = listing([stored("c1", 1), stored("c2", 2), stored("c3", 3, over)]);
    const lines = [basketLine("c1"), basketLine("c2"), basketLine("c3")];
    expect(foldRetrievedPortions(lines, listed, false, [])).toEqual([
      basketLine("c1", { quantity: "2", portionLineIds: ["c1", "c2"] }),
      basketLine("c3"),
    ]);
  });

  it("keeps a portion carrying an extra the others lack as a row of its own", () => {
    const cheese = stored("x2", 102, {
      name: "Cheese",
      productId: "cheese",
      parentLineNo: 2,
      listId: "toppings",
      stationId: null,
      menuItemId: null,
    });
    const listed = listing([stored("c1", 1), stored("c2", 2), cheese, stored("c3", 3)]);
    const withCheese = basketLine("c2", {
      extras: [
        { listId: "toppings", productId: "cheese", name: "Cheese", price: "1.00", quantity: 1 },
      ],
    });
    expect(
      foldRetrievedPortions([basketLine("c1"), withCheese, basketLine("c3")], listed, false, []),
    ).toEqual([basketLine("c1", { quantity: "2", portionLineIds: ["c1", "c3"] }), withCheese]);
  });

  it("leaves a line no portion is bound to, and a line the listing does not name, alone", () => {
    const listed = listing([
      stored("c1", 1, { portion: false }),
      stored("c2", 2, { portion: false }),
    ]);
    const lines = [basketLine("c1"), basketLine("c2"), basketLine("gone")];
    expect(foldRetrievedPortions(lines, listed, false, [])).toEqual(lines);
  });

  it("keeps a portion the basket makes at another station as a row of its own", () => {
    const listed = listing([stored("c1", 1), stored("c2", 2), stored("c3", 3)]);
    const terrace = basketLine("c3", { makeAt: "terrace" });
    expect(
      foldRetrievedPortions([basketLine("c1"), basketLine("c2"), terrace], listed, false, []),
    ).toEqual([basketLine("c1", { quantity: "2", portionLineIds: ["c1", "c2"] }), terrace]);
  });

  it("keeps a line with no stored id apart from the row its neighbours fold into", () => {
    const listed = listing([stored("c1", 1), stored("c2", 2)]);
    const unsaved: OrderLine = { product: beer, quantity: "1" };
    expect(
      foldRetrievedPortions([basketLine("c1"), unsaved, basketLine("c2")], listed, false, []),
    ).toEqual([basketLine("c1", { quantity: "2", portionLineIds: ["c1", "c2"] }), unsaved]);
  });

  it("A1762: keeps a portion made free as a row of its own, and two portions both made free as one", () => {
    const free = (id: string, lineIds: string[]): PendingDiscountView => ({
      id,
      lines: lineIds.map((lineId) => ({ lineId, takes: "2.00" })),
      target: { kind: "line", lineId: lineIds[0]! },
      action: "comp",
      percentBp: null,
      amount: null,
      takes: "2.00",
      holds: "yes",
      origin: "given",
      reasonName: "Free",
    });
    const listed = listing([stored("c1", 1), stored("c2", 2)]);
    const lines = [basketLine("c1"), basketLine("c2")];
    expect(foldRetrievedPortions(lines, listed, false, [free("d1", ["c1"])])).toEqual(lines);
    expect(foldRetrievedPortions(lines, listed, false, [free("d1", ["c1", "c2"])])).toEqual([
      basketLine("c1", { quantity: "2", portionLineIds: ["c1", "c2"] }),
    ]);
  });

  it("returns the lines as given when the listing is unknown or the order holds money", () => {
    const listed = listing([stored("c1", 1), stored("c2", 2)]);
    const lines = [basketLine("c1"), basketLine("c2")];
    expect(foldRetrievedPortions(lines, null, false, [])).toEqual(lines);
    expect(foldRetrievedPortions(lines, listed, true, [])).toEqual(lines);
  });

  describe("dishes in the bill's set menus", () => {
    const sentAt = "2026-12-30T12:00:00.000Z";
    /** Each named dish in a set menu of its own, of the kind and at the supplement given. */
    const placed = (dishes: Record<string, [kind: string, priceCents?: number]>) => ({
      copies: ["daily", "special"].map((kind) => ({
        id: `${kind}-copy`,
        setMenuId: kind,
        versionId: "v1",
        name: kind,
        priceCents: 1400,
        lines: [],
        dishes: [],
      })),
      recorded: {},
      setMenus: Object.entries(dishes).map(([id, [kind]], index) => ({
        lineId: `menu-${id}`,
        copyId: `${kind}-copy`,
        lineNo: 10 + index,
      })),
      dishes: Object.entries(dishes).map(([lineId, [, priceCents = 0]]) => ({
        lineId,
        setMenuLineId: `menu-${lineId}`,
        place: 0,
        productId: "cana",
        variantId: null,
        priceCents,
        countsAsCourseId: "drink",
        movable: true,
      })),
      exact: true,
    });
    const lines = ["c1", "c2", "c3", "c4"].map((id) => basketLine(id));
    const listedAs = (over: Partial<TabLine>) =>
      listing(lines.map((line, index) => stored(line.workingOrderLineId!, index + 1, over)));
    const rows = (folded: readonly OrderLine[]) =>
      folded.map((line) => [line.quantity, line.portionLineIds ?? [line.workingOrderLineId]]);

    it.each<[string, Parameters<typeof placed>[0]]>([
      ["loose ones", { c1: ["daily"], c3: ["daily"] }],
      [
        "ones in another kind of set menu",
        { c1: ["daily"], c2: ["special"], c3: ["daily"], c4: ["special"] },
      ],
      [
        "ones with a supplement",
        { c1: ["daily"], c2: ["daily", 500], c3: ["daily"], c4: ["daily", 500] },
      ],
    ])("folds sent ones in set menus of one kind, apart from %s", (_name, menus) => {
      const folded = foldRetrievedPortions(lines, listedAs({ sentAt }), false, [], placed(menus));
      expect(rows(folded)).toEqual([
        ["2", ["c1", "c3"]],
        ["2", ["c2", "c4"]],
      ]);
    });

    it("folds them while the order is not sent", () => {
      const menus = placed({ c1: ["daily"], c3: ["special"] });
      expect(rows(foldRetrievedPortions(lines, listedAs({}), false, [], menus))).toEqual([
        ["4", ["c1", "c2", "c3", "c4"]],
      ]);
    });

    it("folds dishes chosen from a set menu once sent, those ordered from one menu version together", () => {
      const chosen = lines.map((line, index) => ({
        ...line,
        setMenuId: "daily",
        product: { ...beer, menuVersionId: index === 3 ? "v2" : "v1" },
      }));
      const menus = placed({ c1: ["daily"], c2: ["daily"], c3: ["daily"], c4: ["daily"] });
      const folded = (over: Partial<TabLine>) =>
        rows(foldRetrievedPortions(chosen, listedAs(over), false, [], menus));
      expect(folded({ sentAt })).toEqual([
        ["3", ["c1", "c2", "c3"]],
        ["1", ["c4"]],
      ]);
      expect(folded({})).toEqual(lines.map((line) => ["1", [line.workingOrderLineId]]));
    });

    it("counts them in their collection row, so the next row's dishes stay with it", () => {
      const source = [
        basketLine("c1"),
        basketLine("c2", { quantity: "2", portionLineIds: ["c2", "c3"] }),
        basketLine("c4"),
      ];
      const collected = (menus: ReturnType<typeof placed>) =>
        rows(foldRetrievedPortions(lines, listedAs({ sentAt }), false, [], menus, source));
      expect(collected(placed({ c1: ["daily"], c2: ["daily"], c3: ["daily"] }))).toEqual([
        ["1", ["c1"]],
        ["2", ["c2", "c3"]],
        ["1", ["c4"]],
      ]);
      expect(collected(placed({ c2: ["daily"], c3: ["special"] }))).toEqual(
        lines.map((line) => ["1", [line.workingOrderLineId]]),
      );
    });
  });
});

describe("A1208 counter rows: the wire lines a row is saved as", () => {
  const wire: SaleLine = {
    menuItemId: "offer-cana",
    workingOrderLineId: "c1",
    quantity: "3",
    makeAt: "bar-2",
    note: "cold glass",
    extras: [{ listId: "toppings", picks: [{ productId: "lemon", quantity: 1 }] }],
    options: [{ listId: "size", labelId: "large" }],
  };
  const row = (quantity: string) =>
    basketLine("c1", { quantity, portionLineIds: ["c1", "c2", "c3"] });
  const sent = (lines: SaleLine[]) => lines.map((line) => [line.workingOrderLineId, line.quantity]);

  it("sends a line of one unchanged", () => {
    expect(portionWireLines(basketLine("c1"), wire)).toEqual([wire]);
  });

  it("sends a row of three at three as one line of one per member", () => {
    expect(sent(portionWireLines(row("3"), wire))).toEqual([
      ["c1", "1"],
      ["c2", "1"],
      ["c3", "1"],
    ]);
  });

  it("sends a row of three raised to five with the last member carrying the three added", () => {
    expect(sent(portionWireLines(row("5"), { ...wire, quantity: "5" }))).toEqual([
      ["c1", "1"],
      ["c2", "1"],
      ["c3", "3"],
    ]);
  });

  it("sends a row of three lowered to two as its first two members, leaving the last out", () => {
    expect(sent(portionWireLines(row("2"), { ...wire, quantity: "2" }))).toEqual([
      ["c1", "1"],
      ["c2", "1"],
    ]);
  });

  it("sends a row of three lowered to one as its first member alone", () => {
    expect(sent(portionWireLines(row("1"), { ...wire, quantity: "1" }))).toEqual([["c1", "1"]]);
  });

  it("carries the row's extras, answers, note and making station on every member", () => {
    for (const line of portionWireLines(row("3"), wire))
      expect(line).toEqual({ ...wire, workingOrderLineId: line.workingOrderLineId, quantity: "1" });
  });
});
