import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import {
  groupByParent,
  isCoveredDish,
  isSurcharge,
  mergeIdenticalGroups,
  printsOnTicket,
  ticketLinesFrom,
  withReceiptListPrices,
  quantityForDisplay,
} from "./receipt-lines.js";
import type { TillSaleLine } from "./receipt-lines.js";

describe("groupByParent", () => {
  it("keeps a later added extra under its recorded parent instead of the intervening dish", () => {
    const first = { descriptions: { en: "First dish" }, quantity: "1", gross: "10.00" };
    const second = { descriptions: { en: "Second dish" }, quantity: "1", gross: "20.00" };
    const extra = {
      descriptions: { en: "First dish extra" },
      quantity: "1",
      gross: "4.00",
      parentLineNo: 1,
    };
    expect(groupByParent([first, second, extra])).toEqual([
      { dish: first, options: [extra] },
      { dish: second, options: [] },
    ]);
  });
  it("retains a leading orphan as a separate charged line", () => {
    const extra = {
      descriptions: { en: "Unmatched extra" },
      quantity: "1",
      gross: "4.00",
      parentLineNo: 99,
    };
    const dish = { descriptions: { en: "Dish" }, quantity: "1", gross: "10.00" };
    expect(groupByParent([extra, dish])).toEqual([
      { dish: extra, options: [] },
      { dish, options: [] },
    ]);
  });
});

// The receipt's line list, projected from the lines a sale filed (ruling R13's list prices).
function filed(quantity: string, lineGross: string) {
  return {
    lineNo: 1,
    descriptions: { "es-ES": "Hake" },
    variantDescriptions: null,
    variantName: null,
    optionSnapshots: [],
    quantity,
    unitName: null,
    unitPrecision: 3,
    lineGross: decimal(lineGross),
    parentLineNo: null,
  };
}

describe("withReceiptListPrices", () => {
  it("snapshots weighted and portion-priced list totals while leaving unadjusted lines absent", () => {
    const lines = [
      filed("1.000", "3.00"),
      filed("2.500", "29.23"),
      { ...filed("0.150", "0.02"), priceQuantity: "0.050" },
    ];
    const saved = withReceiptListPrices(
      lines,
      [null, decimal("12.99"), decimal("0.01")].map((listUnitGross) => ({ listUnitGross })),
    );
    expect(saved.map((line) => line.listGross)).toEqual([undefined, "32.48", "0.03"]);
    expect(saved.map((line) => line.lineGross)).toEqual(["3.00", "29.23", "0.02"]);
  });

  it("hands over the unit price before any discount exactly where it hands over the list total", () => {
    const [discounted, unchanged, unadjusted] = withReceiptListPrices(
      [filed("0.123", "2.66"), filed("1.000", "3.33"), filed("1.000", "3.00")],
      [decimal("24.00"), decimal("3.33"), null].map((listUnitGross) => ({ listUnitGross })),
    );

    expect(discounted).toMatchObject({ listGross: "2.95", listUnitPriceGross: "24.00" });
    expect(unchanged).not.toHaveProperty("listGross");
    expect(unchanged).not.toHaveProperty("listUnitPriceGross");
    expect(unadjusted).not.toHaveProperty("listGross");
    expect(unadjusted).not.toHaveProperty("listUnitPriceGross");
  });
  it("hands over both on a comped line charged nothing", () => {
    const [comped] = withReceiptListPrices(
      [filed("1.000", "0.00")],
      [{ listUnitGross: decimal("12.00") }],
    );

    expect(comped).toMatchObject({ listGross: "12.00", listUnitPriceGross: "12.00" });
  });

  it("hands over the price per price unit on a line priced by portions, its total scaled by them", () => {
    // 0.150 kg at €0.01 per 0.050 kg is €0.03 before the discount, charged €0.02.
    const [portioned] = withReceiptListPrices(
      [{ ...filed("0.150", "0.02"), priceQuantity: "0.050" }],
      [{ listUnitGross: decimal("0.01") }],
    );

    expect(portioned).toMatchObject({ listGross: "0.03", listUnitPriceGross: "0.01" });
  });

  it("compares a divided set menu's list prices with the amounts its rows were sold at", () => {
    // VAT rates piece B, S9: the plan's worked example, with a 2.00 supplement on hake.
    const [menu, hake, discounted] = withReceiptListPrices(
      [
        { ...filed("1.000", "0.00"), setMenuPart: decimal("-14.00") },
        { ...filed("1.000", "10.14"), setMenuPart: decimal("8.14") },
        { ...filed("1.000", "0.00"), setMenuPart: decimal("-12.60") },
      ],
      [decimal("14.00"), decimal("2.00"), decimal("14.00")].map((listUnitGross) => ({
        listUnitGross,
      })),
    );

    expect(menu).not.toHaveProperty("listGross");
    expect(hake).not.toHaveProperty("listGross");
    expect(discounted).toMatchObject({ listGross: "14.00", listUnitPriceGross: "14.00" });
  });
});

describe("ticketLinesFrom", () => {
  it("joins frozen parent and relative variant names without consulting live names", () => {
    const lines = ticketLinesFrom(
      {
        lines: [
          {
            ...filed("1.000", "2.00"),
            descriptions: { en: "Customer gin", es: "ES customer gin" },
            variantDescriptions: { en: "Customer single", es: "ES customer single" },
            variantName: "Single",
          },
        ],
      },
      [{ listUnitGross: null }],
    );
    expect(lines[0]!.descriptions).toEqual({
      en: "Customer gin (Customer single)",
      es: "ES customer gin (ES customer single)",
    });
  });
  it("keeps a weighted extra's filed thousandths for the amount printed beneath its dish", () => {
    const dish = filed("1.000", "2.00");
    const child = {
      ...filed("0.150", "0.03"),
      descriptions: { "es-ES": "Ham" },
      unitName: { es: "kg" },
      parentLineNo: 1,
    };
    const lines = ticketLinesFrom({ lines: [dish, child] }, [
      { listUnitGross: null },
      { listUnitGross: null },
    ]);

    expect(lines[1]).toMatchObject({ quantity: "0.150", unitName: { es: "kg" } });
  });

  it("carries the code of a line in one of Waitron's units, and none for any other", () => {
    const weighed = { ...filed("0.200", "18.00"), hardwareUnit: "kg" as const };
    const lines = ticketLinesFrom({ lines: [weighed, filed("1.000", "2.00")] }, [
      { listUnitGross: null },
      { listUnitGross: null },
    ]);
    expect(lines[0]).toMatchObject({ quantity: "0.2", hardwareUnit: "kg" });
    expect(lines[1]).not.toHaveProperty("hardwareUnit");
  });

  it("prints a whole-unit extra without thousandths", () => {
    const child = {
      ...filed("3.000", "0.90"),
      descriptions: { "es-ES": "Olives" },
      unitName: { es: "pc" },
      unitPrecision: 0,
      parentLineNo: 1,
    };
    const lines = ticketLinesFrom({ lines: [filed("1.000", "2.00"), child] }, [
      { listUnitGross: null },
      { listUnitGross: null },
    ]);

    expect(lines[1]).toMatchObject({ quantity: "3", unitName: { es: "pc" } });
  });

  it("carries a line's total at its list price only where a comp or a discount changed it", () => {
    const lines = ticketLinesFrom(
      { lines: [filed("1.000", "3.00"), filed("1.000", "3.33"), filed("2.500", "29.23")] },
      [null, decimal("3.33"), decimal("12.99")].map((listUnitGross) => ({ listUnitGross })),
    );

    expect(lines.map((line) => [line.gross, line.listGross])).toEqual([
      ["3.00", undefined],
      ["3.33", undefined],
      // 2.5 kg at €12.99 is €32.475, rounded as a line total is.
      ["29.23", "32.48"],
    ]);
    expect(lines.map((line) => Object.hasOwn(line, "listGross"))).toEqual([false, false, true]);
  });

  it("carries the gross unit price and price quantity a stored line was sold at, and none without one", () => {
    const [sold, perPortion, rebuilt] = ticketLinesFrom(
      {
        lines: [
          { ...filed("0.010", "0.07"), grossUnitPrice: decimal("6.60"), priceQuantity: "1.000" },
          { ...filed("0.500", "6.00"), grossUnitPrice: decimal("1.20"), priceQuantity: "0.100" },
          { ...filed("0.010", "0.07"), priceQuantity: "0.100" },
        ],
      },
      [{ listUnitGross: null }, { listUnitGross: null }, { listUnitGross: null }],
    );

    expect(sold).toMatchObject({ unitPriceGross: "6.60" });
    expect(sold).not.toHaveProperty("priceQuantity");
    expect(perPortion).toMatchObject({ unitPriceGross: "1.20", priceQuantity: "0.100" });
    for (const key of ["unitPriceGross", "listUnitPriceGross", "priceQuantity"])
      expect(rebuilt).not.toHaveProperty(key);
  });

  it("shows the list total for a discounted extra priced by frozen portions", () => {
    const child = {
      ...filed("0.150", "0.02"),
      descriptions: { "es-ES": "Ham" },
      unitName: { "es-ES": "kg" },
      priceQuantity: "0.050",
      parentLineNo: 1,
    };
    const [line] = ticketLinesFrom({ lines: [child] }, [{ listUnitGross: decimal("0.01") }]);

    expect(line).toMatchObject({ quantity: "0.150", gross: "0.02", listGross: "0.03" });
  });

  it("gives the screen and the simplified receipt the list total and the unit price behind it", () => {
    const [line] = ticketLinesFrom({ lines: [filed("0.123", "2.66")] }, [
      { listUnitGross: decimal("24.00") },
    ]);

    expect(line).toMatchObject({ listGross: "2.95", listUnitPriceGross: "24.00" });
  });
});

describe("set-menu dishes", () => {
  const dish: TillSaleLine = {
    descriptions: { en: "Soup" },
    quantity: "1",
    gross: "0.00",
    setMenuRole: "dish",
  };

  it("omits a covered dish with a free extra and prints it with a charged extra", () => {
    const extra = { descriptions: { en: "Bread" }, quantity: "1", gross: "0.00" };
    expect(isCoveredDish(dish)).toBe(true);
    expect(printsOnTicket({ dish, options: [extra] })).toBe(false);
    expect(printsOnTicket({ dish, options: [{ ...extra, gross: "1.00" }] })).toBe(true);
  });

  it.each<Partial<TillSaleLine>>([
    { listGross: "3.00" },
    { correctsPricedDish: true },
    { adjustments: [{ kind: "comp", amount: "3.00" }] },
  ])("prints a zero-gross dish with %o", (pricing) => {
    expect(printsOnTicket({ dish: { ...dish, ...pricing }, options: [] })).toBe(true);
  });

  it("marks only a positive set-menu dish amount as a surcharge", () => {
    expect(isSurcharge({ ...dish, gross: "1.50" }, decimal("1.50"))).toBe(true);
    expect(isSurcharge(dish, decimal("0.00"))).toBe(false);
    expect(isSurcharge({ ...dish, gross: "-1.50" }, decimal("-1.50"))).toBe(false);
    expect(isSurcharge({ ...dish, gross: "1.50", setMenuRole: undefined }, decimal("1.50"))).toBe(
      false,
    );
  });
});

describe("mergeIdenticalGroups", () => {
  const row = (
    name: string,
    quantity: string,
    gross: string,
    over: Partial<TillSaleLine> = {},
  ) => ({
    descriptions: { "es-ES": name },
    quantity,
    gross,
    ...over,
  });
  const printed = (lines: TillSaleLine[], oneRate = true) =>
    mergeIdenticalGroups(groupByParent(lines), oneRate).map(({ dish, options }) => [
      dish.descriptions["es-ES"],
      dish.quantity,
      dish.gross,
      ...options.map((option) => [option.descriptions["es-ES"], option.quantity, option.gross]),
    ]);

  it("A803 portion grouping: two filed rows of Beer at 1.50 print as one row of 2 at 3.00", () => {
    expect(
      printed([row("Beer", "1", "1.50"), row("Anchovies", "1", "6.00"), row("Beer", "1", "1.50")]),
    ).toEqual([
      ["Beer", "2", "3.00"],
      ["Anchovies", "1", "6.00"],
    ]);
  });

  it("keeps apart two unfiled rows on a one-rate bill whose rates differ, and merges those with no rate", () => {
    expect(
      printed([
        row("Agua", "1", "2.00", { vatRate: "10.00" }),
        row("Agua", "1", "2.00", { vatRate: "21.00" }),
        row("Agua", "1", "2.00", { vatRate: "10" }),
        row("Pan", "1", "1.00"),
        row("Pan", "1", "1.00"),
      ]),
    ).toEqual([
      ["Agua", "2", "4.00"],
      ["Agua", "1", "2.00"],
      ["Pan", "2", "2.00"],
    ]);
  });

  it("keeps the recorded price each on merged rows only when every row was sold at it", () => {
    const merged = (prices: (string | undefined)[]) =>
      mergeIdenticalGroups(
        groupByParent(
          prices.map((unitPriceGross) =>
            row("Beer", "1", "1.50", unitPriceGross === undefined ? {} : { unitPriceGross }),
          ),
        ),
        true,
      ).map(({ dish }) => [dish.quantity, dish.unitPriceGross]);
    expect(merged(["1.50", "1.50"])).toEqual([["2", "1.50"]]);
    expect(merged(["1.50", undefined])).toEqual([["2", undefined]]);
    expect(merged([undefined, "1.50"])).toEqual([["2", undefined]]);
  });

  it("joins two rows given back in part, but never a row given back in part with a whole one", () => {
    const part = row("Beer", "1", "1.50", { givenBackInPart: true });
    expect(printed([part, { ...part }])).toEqual([["Beer", "2", "3.00"]]);
    expect(printed([part, row("Beer", "1", "1.50")])).toEqual([
      ["Beer", "1", "1.50"],
      ["Beer", "1", "1.50"],
    ]);
    expect(printed([row("Beer", "1", "1.50"), part])).toEqual([
      ["Beer", "1", "1.50"],
      ["Beer", "1", "1.50"],
    ]);
  });

  it("never joins rows whose only difference is an extra given back in part", () => {
    const dish = row("Burger", "1", "10.00", { givenBackInPart: true });
    const cheese = row("Cheese", "1", "1.00", { parentLineNo: 1 });
    const partCheese = { ...cheese, givenBackInPart: true as const };
    expect(printed([dish, partCheese, { ...dish }, { ...partCheese, parentLineNo: 3 }])).toEqual([
      ["Burger", "2", "20.00", ["Cheese", "2", "2.00"]],
    ]);
    expect(printed([dish, partCheese, { ...dish }, { ...cheese, parentLineNo: 3 }])).toEqual([
      ["Burger", "1", "10.00", ["Cheese", "1", "1.00"]],
      ["Burger", "1", "10.00", ["Cheese", "1", "1.00"]],
    ]);
  });

  it("A803 portion grouping: rows at one unit price group whatever each row's count", () => {
    expect(printed([row("Beer", "2", "3.00"), row("Beer", "1", "1.50")])).toEqual([
      ["Beer", "3", "4.50"],
    ]);
  });

  it("A803 portion grouping: a different price, VAT rate, list price or adjustment entry keeps rows apart", () => {
    const beer = row("Beer", "1", "1.50");
    const apart = (other: TillSaleLine, oneRate = true) =>
      expect(printed([beer, other], oneRate)).toEqual([
        ["Beer", "1", "1.50"],
        ["Beer", other.quantity, other.gross],
      ]);
    apart(row("Beer", "1", "1.60"));
    apart(row("Beer", "2", "3.10"));
    apart(row("Beer", "1", "1.50", { listGross: "2.00" }));
    apart(row("Beer", "1", "1.50", { adjustments: [{ kind: "discount", amount: "0.50" }] }));
    apart(row("Beer", "1", "1.50", { descriptions: { "es-ES": "Beer", en: "Small beer" } }));
    // A sale filing several rates gives the receipt no rate per row, so none of its rows group.
    apart(row("Beer", "1", "1.50"), false);
    const rated = (rate: string) =>
      row("Beer", "1", "1.50", {
        net: { unitPrice: "1.36", priceQuantity: "1.000", base: "1.36", rate },
      });
    expect(printed([rated("10"), rated("21")], false)).toEqual([
      ["Beer", "1", "1.50"],
      ["Beer", "1", "1.50"],
    ]);
    expect(printed([rated("10"), rated("10.00")], false)).toEqual([["Beer", "2", "3.00"]]);
  });

  it("A803 portion grouping: dishes group only with identical extras, whose quantities add", () => {
    const burger = (extra?: TillSaleLine) => [
      row("Burger", "1", "10.00"),
      ...(extra === undefined ? [] : [{ ...extra, parentLineNo: 1 }]),
    ];
    const cheese = row("Cheese", "1", "1.00");
    const lines = [
      ...burger(cheese),
      { ...row("Burger", "1", "10.00") },
      { ...cheese, parentLineNo: 3 },
      row("Burger", "1", "10.00"),
      row("Burger", "1", "10.00"),
      { ...row("Bacon", "1", "1.00"), parentLineNo: 6 },
      row("Burger", "1", "10.00"),
      { ...row("Cheese", "2", "2.00"), parentLineNo: 8 },
    ];
    expect(printed(lines)).toEqual([
      ["Burger", "2", "20.00", ["Cheese", "2", "2.00"]],
      ["Burger", "1", "10.00"],
      ["Burger", "1", "10.00", ["Bacon", "1", "1.00"]],
      ["Burger", "1", "10.00", ["Cheese", "2", "2.00"]],
    ]);
  });

  it("A803 portion grouping: dishes with the same answers group and different answers stay apart", () => {
    const answered = (choice: string) =>
      row("Steak", "1", "20.00", {
        optionSnapshots: [
          {
            listName: { es: "Doneness" },
            listCustomerName: null,
            listKitchenName: null,
            labelName: { es: choice },
            labelCustomerName: null,
            labelKitchenName: null,
          },
        ],
      });
    expect(printed([answered("Rare"), answered("Well done"), answered("Rare")])).toEqual([
      ["Steak", "2", "40.00"],
      ["Steak", "1", "20.00"],
    ]);
    const [snapshot] = answered("Rare").optionSnapshots!;
    const reordered = Object.fromEntries(Object.entries(snapshot!).reverse()) as typeof snapshot;
    const sameAnswer = row("Steak", "1", "20.00", { optionSnapshots: [reordered!] });
    expect(printed([answered("Rare"), sameAnswer])).toEqual([["Steak", "2", "40.00"]]);
  });

  it("A803 portion grouping: measured rows never group", () => {
    const ham = row("Ham", "0.150", "4.50", { unitName: { es: "kg" }, unitPrecision: 3 });
    expect(printed([ham, ham])).toEqual([
      ["Ham", "0.150", "4.50"],
      ["Ham", "0.150", "4.50"],
    ]);
    const kilo = row("Ham", "1", "30.00", { unitName: { es: "kg" }, unitPrecision: 3 });
    expect(printed([kilo, kilo])).toEqual([
      ["Ham", "1", "30.00"],
      ["Ham", "1", "30.00"],
    ]);
    const half = row("Omelette", "0.5", "5.00");
    expect(printed([half, half])).toEqual([
      ["Omelette", "0.5", "5.00"],
      ["Omelette", "0.5", "5.00"],
    ]);
    const weighed = (lineNo: number) => ({
      ...row("Ham", "0.050", "1.50", { unitName: { es: "kg" }, unitPrecision: 3 }),
      parentLineNo: lineNo,
    });
    expect(
      printed([row("Toast", "1", "3.00"), weighed(1), row("Toast", "1", "3.00"), weighed(3)]),
    ).toEqual([
      ["Toast", "1", "3.00", ["Ham", "0.050", "1.50"]],
      ["Toast", "1", "3.00", ["Ham", "0.050", "1.50"]],
    ]);
  });

  it("A803 portion grouping: leaves the groups it is given untouched", () => {
    const lines = [row("Beer", "1", "1.50"), row("Beer", "1", "1.50")];
    const groups = groupByParent(lines);
    const before = structuredClone(groups);
    mergeIdenticalGroups(groups, true);
    expect(groups).toEqual(before);
  });
});

describe("quantityForDisplay", () => {
  it.each([
    ["es-ES", "0.350", "0,35"],
    ["en-GB", "0.350", "0.35"],
    ["ca-ES", "0.350", "0,35"],
    ["gl-ES", "0.350", "0,35"],
    ["es-ES", "-0.350", "-0,35"],
    ["es-ES", "2.000", "2"],
    ["es-ES", "10", "10"],
    ["es-ES", 1.5, "1,5"],
  ])("writes in %s the amount %s as %s", (locale, quantity, shown) => {
    expect(quantityForDisplay(quantity, locale)).toBe(shown);
  });
});
