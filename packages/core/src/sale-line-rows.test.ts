import { describe, expect, it } from "vitest";
import { decimal } from "@waitron/shared";
import type { saleLines } from "@waitron/db";
import type { OptionSnapshot } from "@waitron/shared";
import { saleLineRows, storedLineFacts } from "./sale-line-rows.js";
import type { RecordSaleLine } from "./record-sale.js";

// The three names differ from each other so an assertion cannot pass while the wrong one is read.
const cookedRare: OptionSnapshot = {
  listName: { en: "Cooked" },
  listCustomerName: { en: "How would you like it?" },
  listKitchenName: "COOK",
  labelName: { en: "Rare" },
  labelCustomerName: { en: "Rare - pink throughout" },
  labelKitchenName: "R",
};

describe("saleLineRows", () => {
  it("stores the undiscounted gross line total in cents without changing its filed net base", () => {
    const line: RecordSaleLine = {
      lineNo: 1,
      name: "Burger",
      descriptions: { "en-GB": "Burger" },
      quantity: "1",
      unitPrice: "8.93",
      vatRate: "21.00",
      lineTotal: "8.93",
      lineGross: "10.80",
      listGross: "12.00",
    };
    expect(saleLineRows("sale-1", [line])[0]).toMatchObject({
      listGross: 1200,
      lineGross: 1080,
      lineTotal: 893,
    });
  });

  it("stores the unit price before any discount in cents", () => {
    const line: RecordSaleLine = {
      lineNo: 1,
      name: "Ham",
      descriptions: { "es-ES": "Ham" },
      quantity: "0.123",
      unitPrice: "17.63",
      vatRate: "10.00",
      lineTotal: "2.16",
      lineGross: "2.38",
      listGross: "2.95",
      listUnitPriceGross: "24.00",
    };
    expect(saleLineRows("sale-1", [line])[0]).toMatchObject({
      listUnitPriceGross: 2400,
      listGross: 295,
    });
  });

  it("leaves the unit price before any discount unset when none is given", () => {
    const line: RecordSaleLine = {
      lineNo: 1,
      name: "Burger",
      descriptions: { "en-GB": "Burger" },
      quantity: "1",
      unitPrice: "8.93",
      vatRate: "21.00",
      lineTotal: "8.93",
      listUnitPriceGross: null,
    };
    expect(saleLineRows("sale-1", [line])[0]).not.toHaveProperty("listUnitPriceGross");
  });

  it("leaves an explicitly absent list total unset on a corrective line", () => {
    const line = {
      lineNo: 1,
      name: "Burger",
      descriptions: { "en-GB": "Burger" },
      quantity: "-1",
      unitPrice: "8.93",
      vatRate: "21.00",
      lineTotal: "-8.93",
      listGross: null,
    };
    expect(saleLineRows("credit-1", [line], { corrective: true })[0]).not.toHaveProperty(
      "listGross",
    );
  });

  it("stores a priced portion separately from a sale line's physical quantity", () => {
    const [row] = saleLineRows("sale-1", [
      {
        lineNo: 1,
        name: "Ham",
        descriptions: { en: "Ham" },
        quantity: "0.150",
        priceQuantity: "0.050",
        unitPrice: "0.01",
        vatRate: "10.00",
        lineTotal: "0.03",
      },
    ]);
    expect(row).toMatchObject({ quantity: 150, priceQuantity: 50, unitPrice: 1, lineTotal: 3 });
  });

  it("stores the unit's code", () => {
    const [row] = saleLineRows("sale-1", [
      {
        lineNo: 1,
        name: "Wine",
        descriptions: { en: "Wine" },
        unitName: { en: "ml" },
        hardwareUnit: "ml",
        unitPrecision: 0,
        quantity: "200",
        unitPrice: "0.09",
        vatRate: "10.00",
        lineTotal: "18.00",
      },
    ]);
    expect(row!.hardwareUnit).toBe("ml");
    const stored = {
      ...row!,
      priceQuantity: 1000,
      listUnitPriceGross: null,
    } as typeof saleLines.$inferSelect;
    expect(storedLineFacts(stored).hardwareUnit).toBe("ml");
  });

  it("carries the frozen name, the variant's three names and the frozen options answers onto the row", () => {
    const line: RecordSaleLine = {
      lineNo: 1,
      name: "Flat white",
      descriptions: { "en-GB": "Flat white", "en-US": "Flat white" },
      kitchenName: "FW",
      variantName: "Large",
      variantDescriptions: { "en-GB": "Large", "en-US": "Large" },
      variantKitchenName: "LG",
      unitName: { "en-GB": "cup" },
      unitPrecision: 0,
      quantity: "1",
      unitPrice: "3.00",
      vatRate: "10.00",
      lineTotal: "3.00",
      category: "Drinks",
      optionSnapshots: [cookedRare],
    };

    const [row] = saleLineRows("sale-1", [line]);

    expect(row).toEqual({
      id: row!.id,
      saleId: "sale-1",
      lineNo: 1,
      parentLineId: null,
      name: "Flat white",
      descriptions: { "en-GB": "Flat white", "en-US": "Flat white" },
      kitchenName: "FW",
      variantName: "Large",
      variantDescriptions: { "en-GB": "Large", "en-US": "Large" },
      variantKitchenName: "LG",
      optionSnapshots: [cookedRare],
      unitName: { "en-GB": "cup" },
      hardwareUnit: null,
      unitPrecision: 0,
      // Whole numbers at each column's scale: 1000 thousandths for the "1" quantity, 300 cents for
      // "3.00", 1000 basis points for the "10.00" rate.
      quantity: 1000,
      unitPrice: 300,
      vatRate: 1000,
      lineTotal: 300,
      category: "Drinks",
      productId: null,
      parentProductId: null,
      menuId: null,
      menuVersionId: null,
      lineGross: null,
      classification: null,
      correctsLineId: null,
    });
  });

  it("counts a quantity in whole thousandths and a rate in whole basis points", () => {
    // Five grams is the case that separates the quantity scale from the money scale: at two places
    // 0.005 rounds to 0.01 and at three it is exactly 5 thousandths, so only 5 here shows the third
    // place survived. The four expected numbers differ from each other and from the amounts on the
    // same rows, so a conversion at the wrong scale for either column cannot produce this set.
    const lines: RecordSaleLine[] = [
      {
        lineNo: 1,
        name: "Ham",
        descriptions: { "es-ES": "Ham" },
        quantity: "1.5",
        unitPrice: "20.00",
        vatRate: "21.00",
        lineTotal: "30.00",
      },
      {
        lineNo: 2,
        name: "Saffron",
        descriptions: { "es-ES": "Saffron" },
        quantity: "0.005",
        unitPrice: "2000.00",
        vatRate: "10.50",
        lineTotal: "10.00",
      },
    ];

    const rows = saleLineRows("sale-1", lines);

    expect(rows.map((row) => row.quantity)).toEqual([1500, 5]);
    expect(rows.map((row) => row.vatRate)).toEqual([2100, 1050]);
  });

  it("defaults the variant names to null and the options answers to an empty list when the line omits them", () => {
    const line: RecordSaleLine = {
      lineNo: 1,
      name: "Water",
      descriptions: { "en-GB": "Water" },
      quantity: "1",
      unitPrice: "1.00",
      vatRate: "10.00",
      lineTotal: "1.00",
    };

    const [row] = saleLineRows("sale-1", [line]);

    expect(row).toEqual({
      id: row!.id,
      saleId: "sale-1",
      lineNo: 1,
      parentLineId: null,
      name: "Water",
      descriptions: { "en-GB": "Water" },
      kitchenName: null,
      variantName: null,
      variantDescriptions: null,
      variantKitchenName: null,
      optionSnapshots: [],
      unitName: null,
      hardwareUnit: null,
      unitPrecision: null,
      quantity: 1000,
      unitPrice: 100,
      vatRate: 1000,
      lineTotal: 100,
      category: null,
      productId: null,
      parentProductId: null,
      menuId: null,
      menuVersionId: null,
      lineGross: null,
      classification: null,
      correctsLineId: null,
    });
  });

  it("carries what was sold, where from, its gross and its classification onto the row", () => {
    const classification = {
      reporting: [
        { id: "cat-drinks", name: "Drinks" },
        { id: "cat-wine", name: "Wine" },
      ],
    };
    const line: RecordSaleLine = {
      lineNo: 1,
      name: "175 ml",
      descriptions: { "en-GB": "Wine" },
      quantity: "2",
      unitPrice: "3.72",
      vatRate: "21.00",
      lineTotal: "7.44",
      productId: "product-variant",
      parentProductId: "product-parent",
      menuId: "menu-lunch",
      menuVersionId: "menu-lunch-v3",
      lineGross: "9.00",
      classification,
    };

    const [row] = saleLineRows("sale-1", [line]);

    expect(row).toMatchObject({
      productId: "product-variant",
      parentProductId: "product-parent",
      menuId: "menu-lunch",
      menuVersionId: "menu-lunch-v3",
      // Whole cents, and the VAT-inclusive figure: the net line total on the same row is 744.
      lineGross: 900,
      lineTotal: 744,
      classification,
    });
  });

  it("stores the line a corrective line reverses only when told the sale is corrective", () => {
    const line: RecordSaleLine = {
      lineNo: 1,
      name: "Coffee",
      descriptions: { "es-ES": "Coffee" },
      quantity: "-1",
      unitPrice: "5.00",
      vatRate: "21.00",
      lineTotal: "-5.00",
      correctsLineId: "original-line-1",
    };

    const [corrective] = saleLineRows("sale-1", [line], { corrective: true });
    const [ordinary] = saleLineRows("sale-1", [line]);

    expect(corrective!.correctsLineId).toBe("original-line-1");
    expect(ordinary!.correctsLineId).toBeNull();
  });

  it("writes a line's advance role and the sale it deducts", () => {
    const base = {
      name: "Advance",
      descriptions: { "es-ES": "Anticipo" },
      quantity: "1",
      unitPrice: "45.45",
      vatRate: "10.00",
    };
    const [advance, deduction, dish] = saleLineRows("rest-1", [
      { ...base, lineNo: 1, lineTotal: "45.45", advanceRole: "payment_on_account" },
      {
        ...base,
        lineNo: 2,
        quantity: "-1",
        lineTotal: "-45.45",
        advanceRole: "deduction",
        deductsSaleId: "advance-sale-1",
      },
      { ...base, lineNo: 3, name: "Steak", lineTotal: "45.45" },
    ]);
    expect(advance).toMatchObject({ advanceRole: "payment_on_account" });
    expect(advance).not.toHaveProperty("deductsSaleId");
    expect(deduction).toMatchObject({ advanceRole: "deduction", deductsSaleId: "advance-sale-1" });
    expect(dish).not.toHaveProperty("advanceRole");
    expect(dish).not.toHaveProperty("deductsSaleId");
  });

  it("writes a line's set-menu role, and none on a line without one", () => {
    const base = {
      descriptions: { "es-ES": "Menu" },
      quantity: "1",
      unitPrice: "12.73",
      vatRate: "10.00",
      lineTotal: "12.73",
    };
    const [setMenu, dish, extra] = saleLineRows("sale-1", [
      { ...base, lineNo: 1, name: "Daily menu", setMenuRole: "set_menu" },
      { ...base, lineNo: 2, name: "Soup", setMenuRole: "dish" },
      { ...base, lineNo: 3, name: "Bread", parentLineNo: 2, setMenuRole: null },
    ]);
    expect(setMenu).toMatchObject({ setMenuRole: "set_menu" });
    expect(dish).toMatchObject({ setMenuRole: "dish" });
    expect(extra).not.toHaveProperty("setMenuRole");
  });

  it("writes a line's set-menu part in cents, and none on a line without one", () => {
    const base = {
      descriptions: { "es-ES": "Menu" },
      quantity: "1",
      unitPrice: "3.25",
      vatRate: "10.00",
      lineTotal: "3.25",
    };
    const [setMenu, dish, plain] = saleLineRows("sale-1", [
      { ...base, lineNo: 1, name: "Daily menu", setMenuPart: decimal("-14.00") },
      { ...base, lineNo: 2, name: "Soup", setMenuPart: decimal("3.58") },
      { ...base, lineNo: 3, name: "Bread" },
    ]);
    expect(setMenu).toMatchObject({ setMenuPart: -1400 });
    expect(dish).toMatchObject({ setMenuPart: 358 });
    expect(plain).not.toHaveProperty("setMenuPart");
  });
});
