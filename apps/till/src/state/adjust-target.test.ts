import { describe, expect, it } from "vitest";
import type { TabLine } from "../api/kitchen-api.js";
import type { CancellationContext } from "../api/line-cancel-types.js";
import { grossLockedLines } from "@waitron/menu/src/pricing.js";
import {
  cancelPrice,
  counterCancelAmounts,
  extraKitchenMarks,
  lineAdjustTarget,
  listedGross,
  rowAdjustTarget,
  tabLineGross,
} from "./adjust-target.js";

function line(over: Partial<TabLine>): TabLine {
  return {
    customerName: "Customer name",
    changesAfterSending: null,
    stationId: null,
    movable: false,
    id: "line-1",
    lineNo: 1,
    productId: "p-pizza",
    parentLineNo: null,
    quantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "9.00",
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
  };
}

const sent = { sentAt: "2026-10-01T12:00:00.000Z", firedAt: "2026-10-01T12:00:00.000Z" };
const olives = line({
  id: "line-2",
  lineNo: 2,
  productId: "p-olives",
  parentLineNo: 1,
  unitPrecision: null,
  unitPriceGross: "1.50",
  listId: "list-1",
});

describe("tabLineGross", () => {
  const boxGross = (row: TabLine) =>
    grossLockedLines([
      {
        grossUnitPrice: row.unitPriceGross,
        quantity: row.quantity,
        ...(row.priceQuantity === undefined ? {} : { priceQuantity: row.priceQuantity }),
        name: "",
        descriptions: {},
        category: null,
      },
    ]).lines[0]!.lineGross;

  it.each<[string, Partial<TabLine>, string]>([
    ["half a kilo at 1.20 per 100 g", { quantity: "0.500", priceQuantity: "0.100" }, "6.00"],
    ["an extra of 50 g at 1.20 a portion", { quantity: "50.000", priceQuantity: "50.000" }, "1.20"],
    ["a third of a kilo at 1.20 per 100 g", { quantity: "0.333", priceQuantity: "0.100" }, "4.00"],
    ["half a kilo at 1.20 per kg", { quantity: "0.500", priceQuantity: "1.000" }, "0.60"],
    ["10 g at 6.60 per kg", { quantity: "0.010", unitPriceGross: "6.60" }, "0.07"],
  ])("prices %s as the box does", (_, over, gross) => {
    const row = line({ unitPriceGross: "1.20", unitPrecision: 3, ...over });
    expect(tabLineGross(row)).toBe(gross);
    expect(tabLineGross(row)).toBe(boxGross(row));
  });

  it("prices a line's list price per the quantity it buys", () => {
    const row = line({
      quantity: "0.500",
      priceQuantity: "0.100",
      unitPriceGross: "0.00",
      listUnitPriceGross: "1.20",
    });
    expect(listedGross(row)).toBe("6.00");
  });

  it("totals a dish with a measured extra at the box's prices", () => {
    const cheese = line({
      id: "line-2",
      lineNo: 2,
      parentLineNo: 1,
      quantity: "50.000",
      priceQuantity: "50.000",
      unitPriceGross: "1.20",
    });
    expect(lineAdjustTarget(line({}), [line({}), cheese], "Pizza").total).toBe("10.20");
  });
});

describe("lineAdjustTarget", () => {
  it("offers the whole measure for discount and still splits counted dishes", () => {
    const juice = line({
      quantity: "250.000",
      priceQuantity: "100.000",
      unitPriceGross: "1.20",
      countsWholePortions: false,
    });
    const bottles = line({ quantity: "2.000", countsWholePortions: true });
    expect(lineAdjustTarget(juice, [juice], "Juice")).toMatchObject({
      quantity: "250",
      total: "3.00",
      unitTotal: null,
      weighed: true,
    });
    expect(lineAdjustTarget(bottles, [bottles], "Bottles")).toMatchObject({ unitTotal: "9.00" });
  });

  it("keeps a counted extra whole without a weight-or-measure hint", () => {
    const pizza = line({});
    const extra = { ...olives, quantity: "2.000", countsWholePortions: false };
    const target = lineAdjustTarget(extra, [pizza, extra], "Olives");
    expect(target).toMatchObject({ extra: true, unitTotal: null });
    expect(target).not.toHaveProperty("weighed");
  });

  // Fails if an extra of a dish the kitchen has is not marked, so the dialog cannot say the kitchen
  // is told.
  it("marks an extra of a fired dish as one the kitchen is told about", () => {
    const pizza = line({ ...sent, state: "queued" });
    expect(lineAdjustTarget(olives, [pizza, olives], "Olives").kitchenTold).toBe(true);
  });

  it("leaves unmarked an extra of a dish not fired, and a fired dish itself", () => {
    const held = line({ groupId: "g-1", state: "queued" });
    const fired = line({ ...sent, state: "queued" });
    expect(lineAdjustTarget(olives, [held, olives], "Olives")).not.toHaveProperty("kitchenTold");
    expect(lineAdjustTarget(fired, [fired, olives], "Pizza")).not.toHaveProperty("kitchenTold");
  });

  it("marks a fired split-off extra of a no-preparation dish as told", () => {
    const dish = line({ sentAt: sent.sentAt });
    const chips = { ...olives, ...sent, state: "queued" as const };
    expect(lineAdjustTarget(chips, [dish, chips], "Chips").kitchenTold).toBe(true);
  });

  it("marks a started split-off extra as started", () => {
    const dish = line({ ...sent, state: "queued" });
    const chips = { ...olives, ...sent, state: "preparing" as const };
    expect(lineAdjustTarget(chips, [dish, chips], "Chips").started).toBe(true);
  });

  it("marks an extra as started when the station has started its dish", () => {
    const started = line({ ...sent, state: "preparing" });
    const queued = line({ ...sent, state: "queued" });
    expect(lineAdjustTarget(olives, [started, olives], "Olives").started).toBe(true);
    expect(lineAdjustTarget(olives, [queued, olives], "Olives").started).toBe(false);
  });

  it("leaves a split-off extra still queued at its own station unstarted when its dish has started", () => {
    const dish = line({ ...sent, state: "preparing" });
    const chips = { ...olives, ...sent, state: "queued" as const };
    expect(lineAdjustTarget(chips, [dish, chips], "Chips").started).toBe(false);
  });

  it("marks a dish as started when only its split-off extra has started", () => {
    const dish = line({ ...sent, state: "queued" });
    const chips = { ...olives, ...sent, state: "preparing" as const };
    expect(lineAdjustTarget(dish, [dish, chips], "Pizza").started).toBe(true);
  });
});

describe("extraKitchenMarks", () => {
  type Component = CancellationContext["components"][number];
  const component = (over: Partial<Component>): Component => ({
    id: null,
    lineId: "dish",
    state: null,
    firedAt: null,
    requestedAt: null,
    stationId: null,
    quantity: "1.000",
    kitchenQuantity: null,
    servedQuantity: "0.000",
    cancelledQuantity: "0.000",
    ...over,
  });
  const fired = "2026-09-30T09:00:00.000Z";
  const marks = (dish: Partial<Component>, extra: Partial<Component>) =>
    extraKitchenMarks(
      {
        billStatus: "open",
        stage: "not_started",
        components: [component(dish), component({ ...extra, lineId: "extra" })],
      },
      "extra",
      "dish",
    );

  it("tells the station only for held work the box put on paper", () => {
    expect(marks({}, { holdPaperQueued: true }).kitchenTold).toBe(true);
    expect(marks({ holdPaperQueued: true }, {}).kitchenTold).toBe(true);
    expect(marks({ requestedAt: fired }, {}).kitchenTold).toBe(false);
  });

  it("marks an extra made with its dish started and told as its dish is", () => {
    expect(marks({ id: "t-1", state: "preparing", firedAt: fired }, {})).toEqual({
      started: true,
      kitchenTold: true,
    });
    expect(marks({ id: "t-1", state: "queued", firedAt: fired }, {})).toEqual({
      started: false,
      kitchenTold: true,
    });
    expect(marks({ id: "t-1", state: "queued" }, {})).toEqual({
      started: false,
      kitchenTold: false,
    });
  });

  it("marks a split-off extra started by its own state only", () => {
    const dish = { id: "t-1", state: "preparing" as const, firedAt: fired };
    expect(marks(dish, { id: "t-2", state: "queued", firedAt: fired }).started).toBe(false);
    expect(
      marks({ ...dish, state: "queued" }, { id: "t-2", state: "ready", firedAt: fired }).started,
    ).toBe(true);
  });

  it("marks a fired split-off extra of a dish with no ticket as told", () => {
    expect(marks({}, { id: "t-2", state: "queued", firedAt: fired }).kitchenTold).toBe(true);
  });
});

describe("cancelPrice", () => {
  it("prices an extra by its pricing unit, as the box does", () => {
    const pizza = line({});
    const oil = line({
      id: "line-2",
      lineNo: 2,
      parentLineNo: 1,
      unitPrecision: 3,
      unitPriceGross: "1.50",
      quantity: "0.150",
      priceQuantity: "0.050",
    });
    expect(cancelPrice([pizza], [pizza, oil])).toEqual({
      totals: { "line-1": "13.50" },
      quantity: "1.000",
    });
  });
});

describe("counterCancelAmounts", () => {
  const pizza = line(sent);
  const listing = { orderId: "wo-1", revision: 4, lines: [pizza, olives] };
  const discounts = [
    {
      id: "d-1",
      lines: [{ lineId: "line-1", takes: "1.05" }],
      target: { kind: "line" as const, lineId: "line-1" },
      action: "discount_percent" as const,
      percentBp: 1000,
      amount: null,
      takes: "1.05",
      holds: "yes" as const,
      origin: "given" as const,
      reasonName: "Complaint",
    },
  ];

  it("prices the dishes from the Counter's lines, with the discounts read at their revision", () => {
    expect(
      counterCancelAmounts(
        listing,
        ["line-1"],
        { read: { revision: 4, discounts }, setMenus: undefined },
        4,
      ),
    ).toEqual({
      price: { totals: { "line-1": "10.50" }, quantity: "1.000" },
      discounts,
      setMenuDishes: new Map(),
    });
  });

  it.each([
    ["no listing the basket can adjust", null, { revision: 4, discounts }, ["line-1"], 4],
    ["no discounts read for the order", listing, undefined, ["line-1"], 4],
    ["discounts read at another revision", listing, { revision: 3, discounts }, ["line-1"], 4],
    ["a dish the lines do not hold", listing, { revision: 4, discounts }, ["line-9"], 4],
    [
      "the cancellation read at a later revision",
      listing,
      { revision: 4, discounts },
      ["line-1"],
      5,
    ],
    [
      "the cancellation read at an earlier revision",
      listing,
      { revision: 4, discounts },
      ["line-1"],
      3,
    ],
  ] as const)("has none with %s", (_case, listed, read, ids, revision) => {
    expect(
      counterCancelAmounts(listed, ids, { read, setMenus: undefined }, revision),
    ).toBeUndefined();
  });
});

describe("A803 portion grouping: rowAdjustTarget", () => {
  const pizza = (n: number, over: Partial<TabLine> = {}) =>
    line({ ...sent, id: `pizza-${n}`, lineNo: n, state: "queued", portion: true, ...over });
  const olivesOf = (n: number) =>
    line({
      ...sent,
      id: `olives-${n}`,
      lineNo: n + 10,
      productId: "p-olives",
      parentLineNo: n,
      unitPriceGross: "1.50",
      listId: "list-1",
    });
  const row = [pizza(3), pizza(1), pizza(2)];
  const lines = [...row, olivesOf(1), olivesOf(2), olivesOf(3)];

  it("names every member by line number, counts them and totals them with their extras", () => {
    const target = rowAdjustTarget(row, lines, "Pizza");
    expect(target).toMatchObject({
      lineId: "pizza-1",
      lineIds: ["pizza-1", "pizza-2", "pizza-3"],
      name: "Pizza",
      quantity: "3",
      total: "31.50",
      unitTotal: "10.50",
      started: false,
    });
  });

  it("is started when any member is", () => {
    const started = [pizza(1), pizza(2, { state: "preparing" })];
    expect(rowAdjustTarget(started, [...started, olivesOf(1), olivesOf(2)], "Pizza").started).toBe(
      true,
    );
  });

  it("offers one extra product as one target naming that extra on every member", () => {
    const target = rowAdjustTarget(row, lines, "Pizza", (extra) => extra.productId ?? "");
    expect(target.extras).toEqual([
      {
        lineId: "olives-1",
        lineIds: ["olives-1", "olives-2", "olives-3"],
        name: "p-olives",
        quantity: "3",
        total: "4.50",
        unitTotal: null,
        started: false,
        extra: true,
        kitchenTold: true,
      },
    ]);
  });

  it("pairs one product offered by two lists list by list, whatever order each member stores them in", () => {
    const dishes = [pizza(1), pizza(2)];
    const fromList = (n: number, listId: string, lineNo: number) =>
      line({
        ...sent,
        id: `olives-${n}-${listId}`,
        lineNo,
        productId: "p-olives",
        parentLineNo: n,
        unitPriceGross: "1.50",
        listId,
      });
    const target = rowAdjustTarget(
      dishes,
      [
        ...dishes,
        fromList(1, "list-1", 11),
        fromList(1, "list-2", 12),
        fromList(2, "list-2", 13),
        fromList(2, "list-1", 14),
      ],
      "Pizza",
    );
    expect(target.extras!.map((extra) => extra.lineIds)).toEqual([
      ["olives-1-list-1", "olives-2-list-1"],
      ["olives-1-list-2", "olives-2-list-2"],
    ]);
  });
});
