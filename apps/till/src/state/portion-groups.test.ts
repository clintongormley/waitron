import { describe, expect, it } from "vitest";
import type { PendingDiscountView } from "@waitron/shared";
import type { CurrentOrderRow, LineNutrition, TabLine } from "../api/kitchen-api.js";
import type { SentSlice } from "./sent-panel.js";
import {
  portionGroups,
  sentPortionsApart,
  sentRowId,
  sentRowPortionKey,
  tabLineHeldDiscountIds,
  tabLinePortionKey,
} from "./portion-groups.js";
import { withRowRequestedAt } from "../../test/kitchen-stamps.js";

function line(id: string, lineNo: number, over: Partial<TabLine> = {}): TabLine {
  return {
    customerName: "Customer name",
    id,
    lineNo,
    stationId: "grill",
    changesAfterSending: null,
    movable: true,
    name: "Burger",
    productId: "burger",
    parentProductId: null,
    parentLineNo: null,
    quantity: "1.000",
    priceQuantity: "1.000",
    unitPrecision: 0,
    unitPriceGross: "9.50",
    servedAt: null,
    courseId: "mains",
    sentAt: "2026-10-28T12:00:00.000Z",
    firedAt: "2026-10-28T12:00:00.000Z",
    state: "queued",
    groupId: "g1",
    note: null,
    listId: null,
    menuItemId: "offer-burger",
    portion: true,
    ...over,
  };
}
const cheese = (id: string, parentLineNo: number, over: Partial<TabLine> = {}) =>
  line(id, parentLineNo + 100, {
    name: "Cheese",
    productId: "cheese",
    parentLineNo,
    unitPriceGross: "1.00",
    listId: "toppings",
    stationId: null,
    state: null,
    ...over,
  });
const keyOf = (lines: TabLine[]) => (dish: TabLine) => tabLinePortionKey(dish, lines);
const ids = (groups: TabLine[][]) => groups.map((group) => group.map((member) => member.id));

describe("A803 portion grouping: bill lines", () => {
  it.each<[string, Partial<TabLine>]>([
    ["false", { portion: false }],
    ["absent", { portion: undefined }],
  ])("never groups two identical one-unit lines whose portion fact is %s", (_, over) => {
    const lines = [line("b1", 1, over), line("b2", 2, over)];
    expect(lines.map((dish) => tabLinePortionKey(dish, lines))).toEqual([null, null]);
  });

  it("puts identical whole portions in one group at the first one's place, members by line number", () => {
    const lines = [
      line("b3", 3),
      line("water", 2, { name: "Water", productId: "water", unitPriceGross: "2.00" }),
      line("b1", 1),
    ];
    expect(ids(portionGroups(lines, keyOf(lines), (dish) => dish.lineNo))).toEqual([
      ["b1", "b3"],
      ["water"],
    ]);
  });

  it.each<[string, Partial<TabLine>]>([
    ["product", { productId: "burger-2" }],
    ["variant's parent", { parentProductId: "burger-family" }],
    ["offer", { menuItemId: "offer-burger-2" }],
    ["name", { name: "Burger deluxe" }],
    [
      "answers",
      {
        optionSnapshots: [
          {
            listName: { en: "Doneness" },
            listCustomerName: null,
            listKitchenName: null,
            labelName: { en: "Rare" },
            labelCustomerName: null,
            labelKitchenName: null,
          },
        ],
      },
    ],
    ["note", { note: "no onion" }],
    ["course", { courseId: "starters" }],
    ["release group", { groupId: "g2" }],
    ["station", { stationId: "kitchen" }],
    ["kitchen state", { state: "ready" }],
    ["first send", { sentAt: null }],
    ["fired time", { firedAt: "2026-10-28T12:05:00.000Z" }],
    ["served", { servedAt: "2026-10-28T12:20:00.000Z" }],
    ["cancelled with its charge kept", { cancelledQuantity: "1.000" }],
    ["unit price", { unitPriceGross: "9.00" }],
    ["list price", { listUnitPriceGross: "10.00" }],
    ["movable", { movable: false }],
  ])("keeps two portions apart when their %s differs", (_field, over) => {
    const lines = [line("b1", 1), line("b2", 2, over)];
    expect(ids(portionGroups(lines, keyOf(lines), (dish) => dish.lineNo))).toEqual([
      ["b1"],
      ["b2"],
    ]);
  });

  it("keeps two portions apart when what the caller shows of them differs", () => {
    const lines = [line("b1", 1), line("b2", 2)];
    const shown = (dish: TabLine) =>
      tabLinePortionKey(dish, lines, dish.id === "b2" ? "Ana" : null);
    expect(ids(portionGroups(lines, shown, (dish) => dish.lineNo))).toEqual([["b1"], ["b2"]]);
  });

  it("groups dishes only when their extras are the same, in any order, with the same counts", () => {
    const bacon = (id: string, parent: number, over: Partial<TabLine> = {}) =>
      cheese(id, parent, { name: "Bacon", productId: "bacon", ...over });
    const lines = [
      line("b1", 1),
      cheese("b1-cheese", 1),
      bacon("b1-bacon", 1),
      line("b2", 2),
      bacon("b2-bacon", 2),
      cheese("b2-cheese", 2),
      line("b3", 3),
      cheese("b3-cheese", 3, { quantity: "2.000" }),
      bacon("b3-bacon", 3),
      line("b4", 4),
      cheese("b4-cheese", 4),
      line("b5", 5),
      cheese("b5-cheese", 5, { unitPriceGross: "0.00", listUnitPriceGross: "1.00" }),
      bacon("b5-bacon", 5),
      line("b6", 6),
      cheese("b6-cheese", 6, { listId: "sides" }),
      bacon("b6-bacon", 6),
      line("b7", 7),
      cheese("b7-cheese", 7, { priceQuantity: "2.000" }),
      bacon("b7-bacon", 7),
    ];
    const dishes = lines.filter((dish) => dish.parentLineNo === null);
    expect(ids(portionGroups(dishes, keyOf(lines), (dish) => dish.lineNo))).toEqual([
      ["b1", "b2"],
      ["b3"],
      ["b4"],
      ["b5"],
      ["b6"],
      ["b7"],
    ]);
  });

  it.each<[string, Partial<TabLine>]>([
    ["more than one", { quantity: "2.000" }],
    ["a part", { quantity: "0.500" }],
    ["weighed", { unitPrecision: 3 }],
    ["of an unknown unit", { unitPrecision: undefined }],
    ["priced per more than one unit", { priceQuantity: "100.000" }],
  ])("never groups a line %s", (_case, over) => {
    const lines = [line("b1", 1, over), line("b2", 2, over)];
    expect(tabLinePortionKey(lines[0]!, lines)).toBeNull();
    expect(ids(portionGroups(lines, keyOf(lines), (dish) => dish.lineNo))).toEqual([
      ["b1"],
      ["b2"],
    ]);
  });

  it("groups a custom item's portions only within the item as it was rung; a menu dish's across rounds", () => {
    const cake = (id: string, lineNo: number, portionGroup: string) =>
      line(id, lineNo, { custom: true, name: "Cake", menuItemId: null, portionGroup });
    const bill = [
      cake("k1", 1, "g1"),
      cake("k2", 2, "g1"),
      cake("k3", 3, "g2"),
      line("b1", 4, { portionGroup: "g3" }),
      line("b2", 5, { portionGroup: "g4" }),
    ];
    expect(ids(portionGroups(bill, keyOf(bill), (dish) => dish.lineNo))).toEqual([
      ["k1", "k2"],
      ["k3"],
      ["b1", "b2"],
    ]);
  });

  it("never groups an extra on its own", () => {
    const lines = [line("b1", 1), cheese("c1", 1)];
    expect(tabLinePortionKey(lines[1]!, lines)).toBeNull();
  });
});

describe("A803 portion grouping: sent rows", () => {
  function row(id: string, lineNo: number, over: Partial<CurrentOrderRow> = {}): CurrentOrderRow {
    return withRowRequestedAt({
      billStatus: "open",
      netAmount: "9.50",
      readyAt: null,
      firedAt: "2026-10-28T12:00:00.000Z",
      lineId: id,
      workingOrderId: "bill-1",
      lineNo,
      courseId: "mains",
      name: "Burger",
      quantity: "1.000",
      unitPrecision: 0,
      servedQuantity: "0.000",
      servedAt: null,
      released: true,
      kitchen: {
        state: "queued",
        firedAt: "2026-10-28T12:00:00.000Z",
        stationId: "grill",
        movable: true,
        phase: "waiting",
        requestedAt: "2026-10-28T12:00:00.000Z",
      },
      note: null,
      extras: [],
      ...over,
    });
  }
  const slice = (of: CurrentOrderRow, over: Partial<Omit<SentSlice, "row">> = {}): SentSlice => ({
    row: of,
    kind: "fired",
    quantity: "1",
    amount: of.netAmount,
    ...over,
  });
  const lines = [line("b1", 1), line("b2", 2)];
  const group = (slices: SentSlice[], known = lines) =>
    slices
      .reduce<SentSlice[][]>((rows, entry) => {
        const key = sentRowPortionKey(entry, known);
        const same = rows.find((members) => {
          const other = sentRowPortionKey(members[0]!, known);
          return key !== null && other !== null && sentRowId(key) === sentRowId(other);
        });
        if (same) same.push(entry);
        else rows.push([entry]);
        return rows;
      }, [])
      .map((members) => members.map((entry) => entry.row.lineId).sort());

  it("groups two identical sent portions", () => {
    expect(group([slice(row("b2", 2)), slice(row("b1", 1))])).toEqual([["b1", "b2"]]);
  });

  it.each([
    ["kg", "kg", [["b1", "b2"]]],
    ["lb", "kg", [["b1"], ["b2"]]],
    ["kg", undefined, [["b1"], ["b2"]]],
  ] as const)(
    "folds a kg extra coded kg with a %s extra coded %s only if their units match",
    (secondUnit, hardwareUnit, expected) => {
      const withExtra = (
        dish: string,
        lineNo: number,
        extra: string,
        unit: string,
        hardwareUnit: "kg" | undefined,
      ) =>
        slice(
          row(dish, lineNo, {
            extras: [
              {
                lineId: extra,
                name: "Cheese",
                quantity: "0.250",
                amount: "0.250",
                unitName: { en: unit },
                hardwareUnit,
                netAmount: "0.25",
                unitPriceGross: "1.00",
                priceQuantity: "1.000",
              },
            ],
          }),
        );
      const bill = [
        ...lines,
        cheese("c1", 1, { quantity: "0.250" }),
        cheese("c2", 2, { quantity: "0.250" }),
      ];
      expect(
        group(
          [
            withExtra("b1", 1, "c1", "kg", "kg"),
            withExtra("b2", 2, "c2", secondUnit, hardwareUnit),
          ],
          bill,
        ),
      ).toEqual(expected);
    },
  );

  it("keeps two sent custom items rung apart as two rows, and one item's portions together", () => {
    const cake = (id: string, lineNo: number, portionGroup: string) =>
      line(id, lineNo, { custom: true, name: "Cake", menuItemId: null, portionGroup });
    const known = [cake("k1", 1, "g1"), cake("k2", 2, "g1"), cake("k3", 3, "g2")];
    const sent = (id: string, lineNo: number) => slice(row(id, lineNo, { name: "Cake" }));
    expect(group([sent("k1", 1), sent("k2", 2), sent("k3", 3)], known)).toEqual([
      ["k1", "k2"],
      ["k3"],
    ]);
  });

  it.each<[string, Partial<CurrentOrderRow>, Partial<Omit<SentSlice, "row">>]>([
    ["kind", {}, { kind: "served" }],
    ["readiness", { readyAt: "2026-10-28T12:10:00.000Z" }, {}],
    ["release", { released: false }, {}],
    ["first send", { sentAt: "2026-10-28T12:00:00.000Z" }, {}],
    ["kitchen record", { kitchen: null }, {}],
    ["amount", { netAmount: "9.00" }, { amount: "9.00" }],
    ["firing", { firedAt: "2026-10-28T12:03:00.000Z" }, {}],
    ["bill", { workingOrderId: "bill-2" }, {}],
  ])("keeps two sent portions apart when their %s differs", (_field, rowOver, sliceOver) => {
    expect(group([slice(row("b1", 1)), slice(row("b2", 2, rowOver), sliceOver)])).toEqual([
      ["b1"],
      ["b2"],
    ]);
  });

  it("keeps the Sent row's own displayed declarations separate even when the bill lines match", () => {
    expect(
      group([
        slice(row("b1", 1, { nutrition: { allergens: { milk: {} }, dietaryDeclarations: [] } })),
        slice(row("b2", 2, { nutrition: { allergens: { eggs: {} }, dietaryDeclarations: [] } })),
      ]),
    ).toEqual([["b1"], ["b2"]]);
  });

  it("never groups a slice of a line of more than one, or a row whose bill line is not known", () => {
    expect(
      sentRowPortionKey(slice(row("b1", 1, { quantity: "3.000" })), [
        line("b1", 1, { quantity: "3.000" }),
      ]),
    ).toBeNull();
    expect(sentRowPortionKey(slice(row("b1", 1)), [line("b1", 2)])).toBeNull();
    expect(sentRowPortionKey(slice(row("b1", 1, { quantity: "3.000" })), lines)).toBeNull();
    expect(
      sentRowPortionKey(slice(row("b1", 1)), [line("b1", 1, { quantity: "2.000" })]),
    ).toBeNull();
    expect(
      sentRowPortionKey(
        slice(row("b1", 1, { servedQuantity: "0.500" }), { quantity: "0.5" }),
        lines,
      ),
    ).toBeNull();
    expect(group([slice(row("b1", 1)), slice(row("b2", 2))], [line("b1", 1)])).toEqual([
      ["b1"],
      ["b2"],
    ]);
  });

  describe("one row per dish, served or not (PR 8a)", () => {
    const servedRow = (id: string, lineNo: number, over: Partial<CurrentOrderRow> = {}) =>
      row(id, lineNo, {
        servedQuantity: "1.000",
        servedAt: "2026-10-28T12:20:00.000Z",
        readyAt: "2026-10-28T12:15:00.000Z",
        kitchen: {
          state: "ready",
          firedAt: "2026-10-28T12:00:00.000Z",
          stationId: "grill",
          movable: false,
          phase: "ready",
          requestedAt: "2026-10-28T12:00:00.000Z",
        },
        ...over,
      });
    const servedLines = [
      line("b1", 1),
      line("b2", 2, { servedAt: "2026-10-28T12:20:00.000Z", state: "ready" }),
    ];
    const key = (entry: SentSlice, known = servedLines) => sentRowPortionKey(entry, known)!;

    it("gives a served portion its unserved twin's dish, however far the kitchen got with it", () => {
      const served = key(slice(servedRow("b2", 2), { kind: "served" }));
      const unserved = key(slice(row("b1", 1)));
      expect(served).toEqual({ dish: unserved.dish, progress: null });
      expect(unserved.progress).not.toBeNull();
    });

    it("joins two served portions that became ready at different times", () => {
      const first = key(slice(servedRow("b1", 1), { kind: "served" }));
      const later = servedRow("b2", 2, { readyAt: "2026-10-28T12:18:00.000Z" });
      expect(sentRowId(key(slice(later, { kind: "served" })))).toBe(sentRowId(first));
    });

    it("keeps two unserved portions' progress apart when their readiness differs", () => {
      const ready = key(slice(row("b2", 2, { readyAt: "2026-10-28T12:10:00.000Z" })), lines);
      const queued = key(slice(row("b1", 1)), lines);
      expect(ready.dish).toBe(queued.dish);
      expect(ready.progress).not.toBe(queued.progress);
    });

    it.each<[string, Partial<CurrentOrderRow>, Partial<Omit<SentSlice, "row">>]>([
      ["release", { released: false }, {}],
      ["amount", { netAmount: "9.00" }, { amount: "9.00" }],
      ["firing", { firedAt: "2026-10-28T12:03:00.000Z" }, {}],
      ["bill", { workingOrderId: "bill-2" }, {}],
      ["first send", { sentAt: "2026-10-28T12:00:00.000Z" }, {}],
      ["kitchen record", { kitchen: null }, {}],
      ["cancelled charge", {}, { kind: "cancelled_charged" }],
    ])("keeps two portions' dish apart when their %s differs", (_field, rowOver, sliceOver) => {
      expect(key(slice(row("b2", 2, rowOver), sliceOver), lines).dish).not.toBe(
        key(slice(row("b1", 1)), lines).dish,
      );
    });

    it("keeps a served portion's station apart from its twin's", () => {
      const elsewhere = servedRow("b2", 2, {
        kitchen: { ...servedRow("x", 9).kitchen!, stationId: "bar" },
      });
      expect(key(slice(elsewhere, { kind: "served" })).dish).not.toBe(
        key(slice(row("b1", 1))).dish,
      );
    });
  });

  describe("portions holding different discounts (A1762)", () => {
    const free = (id: string, lineIds: string[]): PendingDiscountView => ({
      id,
      lines: lineIds.map((lineId) => ({ lineId, takes: "9.50" })),
      target: { kind: "line", lineId: lineIds[0]! },
      action: "comp",
      percentBp: null,
      amount: null,
      takes: "9.50",
      holds: "yes",
      origin: "given",
      reasonName: "Free",
    });
    const withCheese = (id: string, lineNo: number, cheeseId: string) =>
      slice(
        row(id, lineNo, {
          extras: [
            {
              lineId: cheeseId,
              name: "Cheese",
              quantity: "1.000",
              netAmount: "1.00",
              unitPriceGross: "1.00",
              priceQuantity: "1.000",
            },
          ],
        }),
      );
    const rowsOf = (
      slices: SentSlice[],
      discounts: readonly PendingDiscountView[],
      known: TabLine[] = lines,
    ) => {
      const shown = sentPortionsApart(null, new Map(), discounts);
      const ids = new Map<string, string[]>();
      for (const entry of slices) {
        const id = sentRowId(sentRowPortionKey(entry, known, shown(entry))!);
        ids.set(id, [...(ids.get(id) ?? []), entry.row.lineId]);
      }
      return [...ids.values()];
    };
    const twoBurgers = [slice(row("b1", 1)), slice(row("b2", 2))];

    it("draws a free portion and its unfree twin as two rows", () => {
      expect(rowsOf(twoBurgers, [free("d1", ["b1"])])).toEqual([["b1"], ["b2"]]);
    });

    it("keeps one row when one Free was given to both portions", () => {
      expect(rowsOf(twoBurgers, [free("d1", ["b1", "b2"])])).toEqual([["b1", "b2"]]);
    });

    it("draws two rows when a Free sits on one portion's extra", () => {
      const known = [...lines, cheese("c1", 1), cheese("c2", 2)];
      const slices = [withCheese("b1", 1, "c1"), withCheese("b2", 2, "c2")];
      expect(rowsOf(slices, [], known)).toEqual([["b1", "b2"]]);
      expect(rowsOf(slices, [free("d1", ["c1"])], known)).toEqual([["b1"], ["b2"]]);
    });

    it("tabLineHeldDiscountIds finds a bill line's discounts on it and on its own extras only", () => {
      const bill = [line("b1", 1), cheese("c1", 1), line("b2", 2), cheese("c2", 2)];
      const discounts = [free("d2", ["c2"]), free("d1", ["c1"]), free("d0", ["b1"])];
      expect(tabLineHeldDiscountIds(bill[0]!, bill, discounts)).toEqual(["d0", "d1"]);
      expect(tabLineHeldDiscountIds(bill[2]!, bill, discounts)).toEqual(["d2"]);
    });

    it("draws one row per portion once a moved whole-bill discount gives each line its own share", () => {
      const share = (id: string, lineId: string) => ({
        ...free(id, [lineId]),
        action: "discount_percent" as const,
        percentBp: 1000,
        origin: "bill_share" as const,
      });
      expect(rowsOf(twoBurgers, [share("s1", "b1"), share("s2", "b2")])).toEqual([["b1"], ["b2"]]);
    });
  });
});

describe("recorded declarations in portion grouping", () => {
  it.each<[string, LineNutrition | undefined, LineNutrition | undefined]>([
    [
      "allergens",
      { allergens: { milk: {} }, dietaryDeclarations: [] },
      { allergens: { eggs: {} }, dietaryDeclarations: [] },
    ],
    [
      "kinds",
      { allergens: { gluten: { kinds: ["rye"] } }, dietaryDeclarations: [] },
      { allergens: { gluten: { kinds: ["wheat"] } }, dietaryDeclarations: [] },
    ],
    [
      "diet",
      { allergens: {}, dietaryDeclarations: ["vegan"] },
      { allergens: {}, dietaryDeclarations: ["halal"] },
    ],
    [
      "unreviewed versus reviewed empty",
      { allergens: null, dietaryDeclarations: [] },
      { allergens: {}, dietaryDeclarations: [] },
    ],
    ["missing versus unreviewed capture", undefined, { allergens: null, dietaryDeclarations: [] }],
  ])("keeps portions with different %s separate", (_, left, right) => {
    const lines = [line("b1", 1, { nutrition: left }), line("b2", 2, { nutrition: right })];
    expect(ids(portionGroups(lines, keyOf(lines), (dish) => dish.lineNo))).toEqual([
      ["b1"],
      ["b2"],
    ]);
  });

  it("groups equal declarations regardless of allergen, kind and diet order", () => {
    const lines = [
      line("b1", 1, {
        nutrition: {
          allergens: { milk: {}, gluten: { kinds: ["rye", "wheat"] } },
          dietaryDeclarations: ["halal", "kosher"],
        },
      }),
      line("b2", 2, {
        nutrition: {
          allergens: { gluten: { kinds: ["wheat", "rye"] }, milk: {} },
          dietaryDeclarations: ["kosher", "halal"],
        },
      }),
    ];
    expect(ids(portionGroups(lines, keyOf(lines), (dish) => dish.lineNo))).toEqual([["b1", "b2"]]);
  });
});
