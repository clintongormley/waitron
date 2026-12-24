import { addDecimal, decimal, type Decimal } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import { adjustmentLabel, receiptLabelsFor } from "@waitron/country-packs";
import {
  rateLetters,
  receiptFacts,
  receiptFigures,
  type ReceiptDocumentInput,
  type ReceiptFigures,
} from "./receipt-facts.js";
import { columnText } from "./receipt-figures.js";
import type { TillSaleLine } from "./receipt-lines.js";
import { FULL_INVOICE_DOCUMENT_FIXTURE } from "../test/full-invoice-fixture.js";
import {
  advanceTakenOff,
  billDiscountOverTwoRates,
  billDiscountOverTwoRatesWithAnUnfiledLine,
  billDiscountWithAnUnfiledLineAndASharedFreeItem,
  burgerAndBread,
  burgerAndBreadWithBillDiscount,
  correctiveWithPartLine,
  dishDiscountOverExtraAtAnotherRate,
  fullComp,
  ownAdjustmentAboveWhatTheDishLost,
  ownPartCompUnderBillComp,
  recordsNotPlaced,
  simplifiedAdvanceTakenOff,
  simplifiedDishDiscountOverExtraAtAnotherRate,
  threeCentRows,
  unfiledDish,
} from "../test/receipt-cases.js";

const charged = (figures: ReceiptFigures): Decimal[] =>
  figures.sections.flatMap((section) => {
    switch (section.kind) {
      case "filed":
        return section.rows.flatMap((row) =>
          row.chargedWithVat === undefined ? [] : [row.chargedWithVat],
        );
      case "withVat": {
        const { amount, options, adjustments } = section.group;
        return [
          ...(amount === undefined ? [] : [amount]),
          ...options.map((option) => option.amount),
          ...adjustments.map((adjustment) => adjustment.amount),
        ];
      }
      case "takenOff":
        return section.rows.map((row) => row.amount);
    }
  });

const fixtureName = (index: number): string =>
  FULL_INVOICE_DOCUMENT_FIXTURE.result.lines[index]!.descriptions["es-ES"]!;

const sum = (amounts: readonly Decimal[]): Decimal =>
  amounts.reduce((total, amount) => addDecimal(total, amount), decimal("0.00"));

const ownFigures = (base: string, rate: string, tax: string): string =>
  receiptLabelsFor("es-ES")
    .advanceOwnFigures.replace("{base}", base)
    .replace("{rate}", rate)
    .replace("{tax}", tax);

describe("receiptFigures", () => {
  it("charges the fixture's rows 12,10, −1,21 and 8,80, which come to TOTAL", () => {
    const figures = receiptFigures(FULL_INVOICE_DOCUMENT_FIXTURE);
    expect(charged(figures)).toEqual(["12.10", "-1.21", "8.80"]);
    expect(sum(charged(figures))).toBe("19.69");
    expect(figures.total).toBe("19.69");
    expect(figures.simplified).toBe(false);
  });

  it("keeps the fixture's raw VAT-exclusive figures and rates on its filed rows", () => {
    const [section] = receiptFigures(FULL_INVOICE_DOCUMENT_FIXTURE).sections;
    expect(section).toEqual({
      kind: "filed",
      rows: [
        {
          kind: "line",
          units: "1",
          item: fixtureName(0),
          indent: 0,
          unitPrice: "10.00",
          amountExVat: "10.00",
          rate: "21",
          chargedWithVat: "12.10",
        },
        {
          kind: "discount",
          units: "",
          item: expect.any(String),
          indent: 2,
          amountExVat: "-1.00",
          rate: "21",
          chargedWithVat: "-1.21",
        },
        {
          kind: "line",
          units: "2",
          item: fixtureName(1),
          indent: 0,
          unitPrice: "4.00",
          amountExVat: "8.00",
          rate: "10",
          chargedWithVat: "8.80",
        },
      ],
    });
  });

  it("gives the VAT summary as the record's raw rates, bases and VAT", () => {
    expect(receiptFigures(FULL_INVOICE_DOCUMENT_FIXTURE).vat).toEqual([
      { rate: "21", base: "9.00", tax: "1.89" },
      { rate: "10", base: "8.00", tax: "0.80" },
    ]);
  });

  it("charges each 0,03 € row 0,03 €, so three come to TOTAL rather than a cent over", () => {
    const figures = receiptFigures(threeCentRows());
    expect(charged(figures)).toEqual(["0.03", "0.03", "0.03"]);
    expect(sum(charged(figures))).toBe(figures.total);
  });

  it("puts a bill discount's share at each rate on the end rows, VAT included", () => {
    const figures = receiptFigures(billDiscountOverTwoRates());
    expect(charged(figures)).toEqual(["30.00", "2.50", "-3.00", "-0.25"]);
  });

  it("takes an unfiled line's share of a bill discount off under that line, VAT included", () => {
    const figures = receiptFigures(billDiscountOverTwoRatesWithAnUnfiledLine());
    expect(charged(figures)).toEqual(["30.00", "-3.00", "2.50", "-0.25"]);
    const [unfiled] = figures.sections.flatMap((section) =>
      section.kind === "withVat" ? [section.group] : [],
    );
    expect(unfiled!.adjustments).toEqual([
      {
        item: adjustmentLabel(
          { kind: "discount", percentBp: 1000 },
          "es-ES",
          receiptLabelsFor("es-ES"),
        ),
        amount: "-0.25",
        rateLetter: "",
      },
    ]);
  });

  // The unfiled line's row follows the end rows: a free item holding a share of the price paid
  // means the bill discount's "10%" no longer describes what either takes off.
  it("names an unfiled line's share of a bill discount as the end rows do when a free item holds a share", () => {
    const figures = receiptFigures(billDiscountWithAnUnfiledLineAndASharedFreeItem());
    const [unfiled] = figures.sections.flatMap((section) =>
      section.kind === "withVat" ? [section.group] : [],
    );
    const discount = receiptLabelsFor("es-ES").discount;
    expect(unfiled!.adjustments).toEqual([{ item: discount, amount: "-0.38", rateLetter: "" }]);
    const filedDiscounts = figures.sections.flatMap((section) =>
      section.kind === "filed"
        ? section.rows.flatMap(({ kind, item, rate }) =>
            kind === "discount" ? [[item, rate]] : [],
          )
        : [],
    );
    // The water's own row, then the 21% end row.
    expect(filedDiscounts).toEqual([
      [discount, "21.00"],
      [discount, "21.00"],
    ]);
    expect(sum(charged(figures))).toBe(figures.total);
  });

  it("splits a dish's own discount over its extra at another rate, VAT included", () => {
    const figures = receiptFigures(dishDiscountOverExtraAtAnotherRate());
    expect(charged(figures)).toEqual(["10.00", "2.00", "-1.00", "-0.20"]);
  });

  it("charges an own part comp what its adjustment took and the bill comp the rest", () => {
    expect(charged(receiptFigures(ownPartCompUnderBillComp()))).toEqual([
      "10.00",
      "-6.00",
      "-4.00",
    ]);
  });

  it("prints one plain discount caption for two steps that take a dish to zero", () => {
    const input = ownPartCompUnderBillComp();
    input.invoiceLocale = "es-ES";
    delete input.result.billAdjustments;
    input.result.lines[0]!.adjustments = [
      { kind: "discount", percentBp: 5000, amount: "5.00" },
      { kind: "comp", amount: "5.00" },
    ];
    const [section] = receiptFigures(input).sections;
    expect(
      section?.kind === "filed" &&
        section.rows.filter((row) => row.kind === "discount").map((row) => row.item),
    ).toEqual(["Descuento"]);
  });

  it("caps a dish's own row at what the dish lost when its adjustment says more", () => {
    expect(charged(receiptFigures(ownAdjustmentAboveWhatTheDishLost()))).toEqual([
      "10.00",
      "-1.00",
      "0.00",
    ]);
  });

  it("charges the advance taken off after the bill's discount at its rate", () => {
    expect(charged(receiptFigures(advanceTakenOff()))).toEqual(["120.00", "-12.00", "-30.00"]);
  });

  it("charges a dish's own discount what it took and the bill's share at each rate the rest", () => {
    expect(charged(receiptFigures(burgerAndBreadWithBillDiscount()))).toEqual([
      "12.00",
      "-1.20",
      "2.50",
      "-1.08",
      "-0.25",
    ]);
  });

  it("charges a row whose list price could not be priced before VAT what it was charged", () => {
    const input = burgerAndBreadWithBillDiscount();
    delete input.result.lines[1]!.listUnitPriceGross;
    const figures = receiptFigures(input);
    expect(charged(figures)).toEqual(["12.00", "-1.20", "2.25", "-1.08"]);
    expect(sum(charged(figures))).toBe(figures.total);
  });

  it.each<[string, () => ReceiptDocumentInput]>([
    ["the fixture", () => FULL_INVOICE_DOCUMENT_FIXTURE],
    ["a dish discount over extras at another rate", dishDiscountOverExtraAtAnotherRate],
    ["the same on a simplified ticket", simplifiedDishDiscountOverExtraAtAnotherRate],
    ["a full comp", fullComp],
    ["an own part comp under a bill comp", ownPartCompUnderBillComp],
    ["an advance taken off", advanceTakenOff],
    ["an advance taken off a simplified ticket", simplifiedAdvanceTakenOff],
    ["records that could not be placed", recordsNotPlaced],
    ["an unfiled dish", unfiledDish],
    ["burgerAndBread", burgerAndBread],
    ["burgerAndBread with a bill discount", burgerAndBreadWithBillDiscount],
    ["a bill discount split over two rates", billDiscountOverTwoRates],
    ["the same with one line unfiled", billDiscountOverTwoRatesWithAnUnfiledLine],
    ["three 0,03 € rows", threeCentRows],
    ["an own adjustment above what the dish lost", ownAdjustmentAboveWhatTheDishLost],
  ])("adds up to TOTAL exactly: %s", (_name, input) => {
    const figures = receiptFigures(input());
    expect(sum(charged(figures))).toBe(sum([figures.total]));
  });
});

describe("rateLetters", () => {
  it("letters each rate once, however its digits are written", () => {
    expect([...rateLetters([{ rate: "21" }, { rate: "21.00" }, { rate: "10" }])!]).toEqual([
      ["21", "A"],
      ["10", "B"],
    ]);
  });

  it("letters nothing on a bill with one rate", () => {
    expect(rateLetters([{ rate: "10" }, { rate: "10.00" }])).toBeNull();
  });
});

describe("receiptFacts", () => {
  const fixture = (): ReceiptDocumentInput => structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);

  it("carries the fixture's filed issuer, customer, band and cash tender as raw values", () => {
    const facts = receiptFacts(FULL_INVOICE_DOCUMENT_FIXTURE);
    const { result } = FULL_INVOICE_DOCUMENT_FIXTURE;
    expect(facts.labels).toEqual(receiptLabelsFor("es-ES"));
    expect(facts.locale).toBe("es-ES");
    expect(facts.letterhead).toEqual({
      tradingName: "La Buena",
      headerSubtitle: FULL_INVOICE_DOCUMENT_FIXTURE.receipt.headerSubtitle,
      legalName: result.issuer!.venueName,
      nif: result.issuer!.nif,
      domicile: result.issuer!.domicile,
      venueAddress: FULL_INVOICE_DOCUMENT_FIXTURE.venueAddress,
      phone: FULL_INVOICE_DOCUMENT_FIXTURE.receipt.phone,
      email: FULL_INVOICE_DOCUMENT_FIXTURE.receipt.email,
    });
    expect(facts.band).toEqual({
      invoiceNumber: "FF/1",
      issuedAt: result.issuedAt,
      issuedOffsetMinutes: 120,
      orderLabel: result.orderLabel,
      orderNumber: 41,
      takeAway: false,
      duplicate: false,
    });
    expect(facts.customer).toEqual({
      legalName: result.recipient!.legalName,
      taxId: "B11223344",
      address: result.recipient!.address,
      countryCode: "ES",
    });
    expect(facts.payment).toEqual({ tender: { method: "cash", change: "0.31" } });
    expect(facts.qr).toEqual({ text: result.qr, ...result.qrText });
    expect(facts.footerMessage).toBe(FULL_INVOICE_DOCUMENT_FIXTURE.receipt.footerMessage);
    expect(facts.total).toBe("19.69");
    expect(facts.corrects).toBeUndefined();
    expect(facts.practice).toBeUndefined();
    expect(facts.testPage).toBeUndefined();
    expect(facts.guests).toBeUndefined();
  });

  it("carries the recipient's identifier type", () => {
    const input = fixture();
    input.result.recipient!.identifierType = "passport";
    expect(receiptFacts(input).customer).toHaveProperty("identifierType", "passport");
  });

  it("leaves out trim text that is empty", () => {
    const input = fixture();
    input.receipt = { headerSubtitle: "", phone: "", email: "", footerMessage: "" };
    const facts = receiptFacts(input);
    expect(Object.keys(facts.letterhead)).not.toContain("headerSubtitle");
    expect(Object.keys(facts.letterhead)).not.toContain("phone");
    expect(Object.keys(facts.letterhead)).not.toContain("email");
    expect(Object.keys(facts)).not.toContain("footerMessage");
  });

  it("names no customer on a simplified invoice, even one the record gives a recipient", () => {
    const input = fixture();
    input.result.invoiceType = "F2";
    expect(receiptFacts(input).customer).toBeUndefined();
  });

  it("leaves out a trading name the venue does not print, or one that repeats its legal name", () => {
    const off = fixture();
    off.receiptHeader = { tradingName: "La Buena", printTradingName: false };
    expect(receiptFacts(off).letterhead.tradingName).toBeUndefined();
    const same = fixture();
    same.receiptHeader = {
      tradingName: ` ${same.result.issuer!.venueName} `,
      printTradingName: true,
    };
    expect(receiptFacts(same).letterhead.tradingName).toBeUndefined();
  });

  it("falls back to the current issuer when the record names none", () => {
    const input = fixture();
    delete input.result.issuer;
    expect(receiptFacts(input).letterhead).toMatchObject({
      legalName: "Current mutable issuer",
      nif: "B87654321",
      domicile: "Current mutable domicile",
    });
  });

  it("carries a duplicate, a take-away, a sale day and the invoice a corrective corrects", () => {
    const input = fixture();
    input.duplicate = true;
    input.result.takeAway = true;
    input.result.saleDay = "2026-08-16";
    input.result.invoiceType = "R5";
    input.result.corrects = {
      invoiceNumber: "A/7",
      issuedAt: "2026-08-16T20:00:00.000Z",
      issuedOffsetMinutes: 120,
      inFull: true,
    };
    const facts = receiptFacts(input);
    expect(facts.band).toMatchObject({ duplicate: true, takeAway: true, saleDay: "2026-08-16" });
    expect(facts.corrects).toEqual({
      invoiceNumber: "A/7",
      issuedAt: "2026-08-16T20:00:00.000Z",
      issuedOffsetMinutes: 120,
      inFull: true,
    });
    delete input.result.corrects!.inFull;
    expect(receiptFacts(input).corrects!.inFull).toBe(false);
  });

  it("carries the amount of the correction a corrective in full states, and none on one by differences", () => {
    const input = fixture();
    input.result.invoiceType = "R5";
    const named = {
      invoiceNumber: "A/7",
      issuedAt: "2026-08-16T20:00:00.000Z",
      issuedOffsetMinutes: 120,
    };
    input.result.corrects = { ...named, inFull: true, rectificationAmount: "-3.00" };
    expect(receiptFacts(input).corrects).toEqual({
      ...named,
      inFull: true,
      rectificationAmount: "-3.00",
    });
    input.result.corrects = named;
    expect(receiptFacts(input).corrects).toEqual({ ...named, inFull: false });
  });

  it("carries practice, a test page, guests, what is owed and every bill payment", () => {
    const input = fixture();
    input.simulated = true;
    input.simulatedCardPayment = true;
    input.testPage = { printer: "Bar" };
    input.guests = 3;
    input.result.owed = "4.00";
    input.result.qr = "";
    delete input.result.qrText;
    input.result.payments = [
      {
        method: "cash",
        amount: "19.69",
        tendered: "20.00",
        change: "0.31",
        tip: "0.00",
        refunds: [],
      },
    ];
    const facts = receiptFacts(input);
    expect(facts.practice).toEqual({ noRealCharge: true });
    expect(facts.testPage).toEqual({ printer: "Bar" });
    expect(facts.guests).toBe(3);
    expect(facts.qr).toBeUndefined();
    expect(facts.payment).toEqual({
      payments: input.result.payments,
      tender: { method: "cash", change: "0.31" },
      owed: "4.00",
    });
    input.simulatedCardPayment = false;
    expect(receiptFacts(input).practice).toEqual({ noRealCharge: false });
  });
});

describe("receipt figure details", () => {
  it("takes the remaining bill share off the unfiled dish and its priced extra", () => {
    const input = billDiscountOverTwoRatesWithAnUnfiledLine();
    const bread = input.result.lines[1]!;
    bread.gross = "2.07";
    bread.adjustments = [{ kind: "discount", amount: "0.20" }];
    input.result.lines.push({
      descriptions: { en: "Butter" },
      quantity: "1",
      gross: "0.90",
      listGross: "1.00",
      parentLineNo: 2,
    });
    input.result.billAdjustments = [{ kind: "discount", percentBp: 1000, amount: "3.33" }];
    input.result.vatBreakdown[1] = { rate: "10.00", base: "2.70", tax: "0.27" };
    input.result.total = "29.97";

    const figures = receiptFigures(input);
    expect(charged(figures)).toEqual(["30.00", "-3.00", "2.50", "1.00", "-0.20", "-0.33"]);
    expect(sum(charged(figures))).toBe(figures.total);
  });

  it("shows the priced extra and answer of a covered dish and keeps the next dish's figures", () => {
    const line = (name: string, gross: string, base: string, tax: string) => ({
      descriptions: { en: name },
      quantity: "1",
      gross,
      net: { unitPrice: base, priceQuantity: "1", base, tax, rate: "10" },
    });
    const input: ReceiptDocumentInput = {
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      invoiceLocale: "en-GB",
      result: {
        ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
        total: "5.50",
        vatBreakdown: [{ rate: "10", base: "5.00", tax: "0.50" }],
        lines: [
          { ...line("Salad", "0.00", "0.00", "0.00"), setMenuRole: "dish" },
          {
            ...line("Soup", "0.00", "0.00", "0.00"),
            setMenuRole: "dish",
            optionSnapshots: [
              {
                listName: { en: "Temperature staff" },
                listCustomerName: { en: "Temperature" },
                listKitchenName: "Temperature kitchen",
                labelName: { en: "Hot staff" },
                labelCustomerName: { en: "Hot" },
                labelKitchenName: "Hot kitchen",
              },
            ],
          },
          { ...line("Croutons", "1.10", "1.00", "0.10"), parentLineNo: 2 },
          line("Pie", "4.40", "4.00", "0.40"),
        ],
      },
    };
    expect(receiptFigures(input).sections).toEqual([
      {
        kind: "filed",
        rows: [
          { kind: "line", units: "1", item: "Soup", indent: 0, rate: "10" },
          { kind: "answer", units: "", item: "Temperature: Hot", indent: 2 },
          {
            kind: "option",
            units: "1",
            item: "Croutons",
            indent: 2,
            rate: "10",
            unitPrice: "1.00",
            amountExVat: "1.00",
            chargedWithVat: "1.10",
          },
          {
            kind: "line",
            units: "1",
            item: "Pie",
            indent: 0,
            rate: "10",
            unitPrice: "4.00",
            amountExVat: "4.00",
            chargedWithVat: "4.40",
          },
        ],
      },
    ]);
  });

  it.each([
    ["counted", "2", "10.00", undefined, { price: "5.00" }],
    ["weighed", "0.4", "2.00", { en: "kg" }, { price: "5.00", unitName: "kg" }],
    ["weighed and rounded", "0.333", "1.67", { en: "kg" }, { price: "5.00", unitName: "kg" }],
    ["weighed and not charged the price", "0.333", "1.66", { en: "kg" }, undefined],
  ])(
    "shows a %s surcharge's unit price only when it gives back the amount",
    (_kind, quantity, gross, unitName, perUnit) => {
      const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
      input.invoiceLocale = "en-GB";
      input.result.invoiceType = "F2";
      input.result.lines = [
        {
          descriptions: { en: "Sirloin" },
          quantity,
          gross,
          unitName,
          unitPriceGross: "5.00",
          setMenuRole: "dish",
        },
      ];
      const [section] = receiptFigures(input).sections;
      expect(section).toMatchObject({
        kind: "withVat",
        group: { item: "Sirloin", surcharge: true, amount: gross },
      });
      expect(section?.kind === "withVat" && section.group.perUnit).toEqual(perUnit);
    },
  );

  it.each([
    ["one charged portion", "1", "5.00", "5.00", false],
    ["two free portions", "2", "0.00", "0.00", false],
    ["a credited portion", "-1", "-5.00", "5.00", true],
  ])("omits the unit price for %s", (_kind, quantity, gross, unitPriceGross, credit) => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = "en-GB";
    input.result.invoiceType = credit ? "R5" : "F2";
    input.result.total = gross;
    if (credit)
      input.result.corrects = { invoiceNumber: "T/37", issuedAt: "2026-08-16T20:00:00.000Z" };
    input.result.lines = [{ descriptions: { en: "Pie" }, quantity, gross, unitPriceGross }];

    const [section] = receiptFigures(input).sections;
    expect(section).toMatchObject({
      kind: "withVat",
      group: { item: "Pie", quantity: { amount: quantity, unit: null }, amount: gross },
    });
    expect(section?.kind === "withVat" && section.group).not.toHaveProperty("perUnit");
  });

  const ham = (line: Partial<TillSaleLine>): TillSaleLine => ({
    descriptions: { en: "Ham" },
    quantity: "0.235",
    gross: "20.92",
    unitName: { en: "kg" },
    unitPrecision: 3,
    hardwareUnit: "kg",
    unitPriceGross: "89.00",
    ...line,
  });
  const perUnitOf = (line: TillSaleLine, corrected = false) => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = "en-GB";
    input.result.invoiceType = corrected ? "R5" : "F2";
    if (corrected)
      input.result.corrects = { invoiceNumber: "T/37", issuedAt: "2026-08-16T20:00:00.000Z" };
    input.result.lines = [line];
    const [section] = receiptFigures(input).sections;
    if (section?.kind !== "withVat") throw new Error("no dish priced with VAT");
    return section.group.perUnit;
  };

  it.each<[string, Partial<TillSaleLine>]>([
    ["an amount whose price is rounded to the cent", {}],
    ["exactly one kilogram", { quantity: "1", gross: "89.00" }],
    [
      "a discounted dish, at its list price",
      { gross: "18.83", listGross: "20.92", unitPriceGross: "80.10", listUnitPriceGross: "89.00" },
    ],
  ])("prices a dish weighed in kilograms per kg: %s", (_kind, line) => {
    expect(perUnitOf(ham(line))).toEqual({ price: "89.00", unitName: "kg" });
  });

  it.each<[string, TillSaleLine, boolean?]>([
    [
      "one of a venue's own unit",
      ham({ quantity: "1", gross: "89.00", unitName: { en: "tray" }, hardwareUnit: undefined }),
    ],
    ["an amount that is not the price times the weight", ham({ gross: "20.91" })],
    ["a free dish", ham({ gross: "0.00", unitPriceGross: "0.00" })],
    ["a correction", ham({ quantity: "-0.235", gross: "-20.92" }), true],
  ])("prints no price per unit for %s", (_kind, line, corrected) => {
    expect(perUnitOf(line, corrected)).toBeUndefined();
  });

  it("names a filed row's price unit only where the price is for one of Waitron's units", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    const net = { unitPrice: "81.82", base: "16.36", tax: "1.64", rate: "10" };
    const extra = { gross: "3.50", parentLineNo: 1, quantity: "0.350", unitPriceGross: undefined };
    const portion = { unitPrice: "3.18", base: "3.18", tax: "0.32", rate: "10" };
    input.result.lines = [
      ham({ quantity: "0.2", gross: "18.00", net: { ...net, priceQuantity: "1.000" } }),
      ham({ ...extra, net: { ...portion, priceQuantity: "0.350" } }),
      ham({ quantity: "0.2", net: { ...net, priceQuantity: "1.000" }, hardwareUnit: undefined }),
      ham({ givenBackInPart: true, net: { ...net, priceQuantity: "1.000" } }),
    ];
    const [section] = receiptFigures(input).sections;
    const rows = section?.kind === "filed" ? section.rows : [];
    expect(rows.map(({ units, unitPrice, priceUnit }) => [units, unitPrice, priceUnit])).toEqual([
      ["200 g", "81.82", "kg"],
      ["1", "3.18", undefined],
      ["0,2 kg", "81.82", undefined],
      ["", undefined, undefined],
    ]);
  });

  it("reads a weighed extra under a dish in grams", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = "en-GB";
    input.result.invoiceType = "F2";
    input.result.lines = [
      { descriptions: { en: "Toast" }, quantity: "1", gross: "2.00" },
      ham({ quantity: "0.150", gross: "3.00", parentLineNo: 1 }),
    ];
    const [section] = receiptFigures(input).sections;
    expect(section?.kind === "withVat" && section.group.options).toEqual([
      { item: "Ham", quantity: { amount: "150", unit: "g" }, amount: "3.00", rateLetter: "" },
    ]);
  });

  it("carries every extra's total, counted or measured", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = "en-GB";
    input.result.invoiceType = "F2";
    input.result.lines = [
      {
        descriptions: { en: "Sundae" },
        quantity: "2",
        gross: "8.00",
        unitName: { en: "ea" },
        soldInEach: true,
      },
      { descriptions: { en: "Wafer" }, quantity: "4", gross: "2.00", parentLineNo: 1 },
      { descriptions: { en: "Cherry" }, quantity: "2", gross: "1.00", parentLineNo: 1 },
      {
        descriptions: { en: "Berries" },
        quantity: "0.250",
        gross: "3.00",
        parentLineNo: 1,
        unitName: { en: "kg" },
      },
    ];
    const [section] = receiptFigures(input).sections;
    expect(section?.kind === "withVat" && section.group).not.toHaveProperty("surcharge");
    expect(section?.kind === "withVat" && section.group.options).toEqual([
      { item: "Wafer", quantity: { amount: "4", unit: null }, amount: "2.00", rateLetter: "" },
      { item: "Cherry", quantity: { amount: "2", unit: null }, amount: "1.00", rateLetter: "" },
      { item: "Berries", quantity: { amount: "0.25", unit: "kg" }, amount: "3.00", rateLetter: "" },
    ]);
  });

  it.each([
    ["two named portions", "2", "4", "2.00"],
    ["one dish", "1", "2", "2.00"],
    ["half a dish", "0.5", "1", "2.00"],
    ["two refunded portions", "-2", "-4", "-2.00"],
  ] as const)("carries the expected extra count for %s", (_kind, dishCount, quantity, amount) => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = "en-GB";
    input.result.invoiceType = dishCount === "-2" ? "R5" : "F2";
    if (input.result.invoiceType === "R5") {
      input.result.corrects = { invoiceNumber: "T/37", issuedAt: "2026-08-16T20:00:00.000Z" };
    }
    input.result.lines = [
      {
        descriptions: { en: "Pie" },
        quantity: dishCount,
        gross: dishCount === "-2" ? "-8.00" : "8.00",
        unitName: { en: "slice" },
        unitPrecision: 0,
      },
      { descriptions: { en: "Gravy" }, quantity, gross: amount, parentLineNo: 1 },
    ];

    const [section] = receiptFigures(input).sections;
    expect(section?.kind === "withVat" && section.group.options).toEqual([
      {
        item: "Gravy",
        quantity: { amount: quantity, unit: null },
        amount,
        rateLetter: "",
      },
    ]);
  });

  it.each([
    ["half a unit", "1", "0.500", undefined, { amount: "0.5", unit: "ea" }],
    ["one and a half", "1", "1.500", undefined, { amount: "1.5", unit: "ea" }],
    ["one and a half credited", "-1", "-1.500", undefined, { amount: "-1.5", unit: "ea" }],
    ["two", "1", "2.000", undefined, { amount: "2", unit: null }],
    ["one on one dish", "1", "1.000", undefined, { amount: "", unit: null }],
    ["two of the real Each unit", "1", "2", true, { amount: "2", unit: null }],
  ] as const)(
    "counts a whole extra, and keeps a fraction's unit, in a unit only named like Each: %s",
    (_kind, dishCount, extraCount, soldInEach, quantity) => {
      const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
      input.invoiceLocale = "en-GB";
      input.result.invoiceType = "F2";
      input.result.lines = [
        { descriptions: { en: "Toast" }, quantity: dishCount, gross: "2.00" },
        {
          descriptions: { en: "Eggs" },
          quantity: extraCount,
          gross: "1.00",
          parentLineNo: 1,
          unitName: { es: "ud", en: "ea" },
          ...(soldInEach && { soldInEach }),
        },
      ];
      const [section] = receiptFigures(input).sections;
      expect(section?.kind === "withVat" && section.group.options).toEqual([
        { item: "Eggs", quantity, amount: "1.00", rateLetter: "" },
      ]);
    },
  );
});

it("carries the original issue and deferred account alongside the current issuer's available details", () => {
  const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
  delete input.result.issuer;
  delete input.result.issuedOffsetMinutes;
  delete input.result.qrText;
  delete input.venueAddress;
  delete input.issuer.domicile;
  input.result.tender = { method: "deferred" };
  const account = { iban: "ES9121000418450200051332", bankName: "Example Bank" };
  input.deferredPayment = { account };

  const facts = receiptFacts(input);
  expect(facts.letterhead).toMatchObject({
    legalName: input.issuer.venueName,
    nif: input.issuer.nif,
    venueAddress: [],
  });
  expect(facts.letterhead).not.toHaveProperty("domicile");
  expect(facts.band.issuedAt).toBe(input.result.issuedAt);
  expect(facts.band).not.toHaveProperty("issuedOffsetMinutes");
  expect(facts.qr).toEqual({ text: input.result.qr });
  expect(facts.payment).toEqual({ tender: { method: "deferred" }, deferred: { account } });
});

// VAT rates piece B, S9: a takeaway set menu whose price was divided between dishes at two rates.
describe("a simplified ticket of a divided set menu", () => {
  const dish = (
    name: string,
    gross: string,
    setMenuPart: string,
    vatRate: string,
    extra: Partial<TillSaleLine> = {},
  ): TillSaleLine => ({
    descriptions: { en: name },
    quantity: "1",
    gross,
    setMenuPart,
    vatRate,
    setMenuRole: "dish",
    parentLineNo: null,
    ...extra,
  });
  const menu = (extra: Partial<TillSaleLine> = {}): TillSaleLine => ({
    descriptions: { en: "Daily menu" },
    quantity: "1",
    gross: "0.00",
    setMenuPart: "-14.00",
    vatRate: "10.00",
    setMenuRole: "set_menu",
    parentLineNo: null,
    ...extra,
  });
  // The plan's worked example: 3.58, 8.14 and 2.28 of 14.00.
  const workedExample = (): TillSaleLine[] => [
    menu(),
    dish("Soup", "3.58", "3.58", "10.00"),
    dish("Hake", "8.14", "8.14", "10.00"),
    dish("Lemonade", "2.28", "2.28", "21.00"),
  ];
  function ticket(
    lines: TillSaleLine[],
    total: string,
    vatBreakdown: { rate: string; base: string; tax: string }[],
  ): ReceiptDocumentInput {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = "en-GB";
    input.result.invoiceType = "F2";
    input.result.total = total;
    input.result.vatBreakdown = vatBreakdown;
    input.result.lines = lines;
    delete input.result.billAdjustments;
    return input;
  }
  const printed = (input: ReceiptDocumentInput) =>
    receiptFigures(input).sections.map((section) => {
      if (section.kind !== "withVat") return section;
      const { item, amount, surcharge, rateLetter, adjustments } = section.group;
      return { item, amount, surcharge, rateLetter, adjustments };
    });
  const named = (item: string, rateLetter: string) => ({
    item,
    amount: undefined,
    surcharge: undefined,
    rateLetter,
    adjustments: [],
  });
  const VAT = [
    { rate: "10.00", base: "10.65", tax: "1.07" },
    { rate: "21.00", base: "1.88", tax: "0.40" },
  ];

  it("prints the set menu at 14.00 with no letter, then each dish by name with its letter and no amount", () => {
    const input = ticket(workedExample(), "14.00", VAT);
    const figures = receiptFigures(input);
    expect(printed(input)).toEqual([
      { ...named("Daily menu", ""), amount: "14.00" },
      named("Soup", "A"),
      named("Hake", "A"),
      named("Lemonade", "B"),
    ]);
    expect(figures.vat).toEqual([
      { rate: "10.00", base: "10.65", tax: "1.07", letter: "A" },
      { rate: "21.00", base: "1.88", tax: "0.40", letter: "B" },
    ]);
    expect(figures.total).toBe("14.00");
  });

  it("prints a 2.00 supplement on hake with a plus and hake's letter", () => {
    const lines = workedExample();
    lines[2] = dish("Hake", "10.14", "8.14", "10.00");
    const vat = [
      { rate: "10.00", base: "12.47", tax: "1.25" },
      { rate: "21.00", base: "1.88", tax: "0.40" },
    ];
    expect(printed(ticket(lines, "16.00", vat))).toEqual([
      { ...named("Daily menu", ""), amount: "14.00" },
      named("Soup", "A"),
      { ...named("Hake", "A"), amount: "2.00", surcharge: true },
      named("Lemonade", "B"),
    ]);
  });

  it("prints a 10% discount on the set menu as 14.00 and −1.40, with no letter", () => {
    const lines = [
      menu({
        setMenuPart: "-12.60",
        listGross: "14.00",
        listUnitPriceGross: "14.00",
        adjustments: [{ kind: "discount", percentBp: 1000, amount: "1.40" }],
      }),
      dish("Soup", "3.22", "3.22", "10.00"),
      dish("Hake", "7.33", "7.33", "10.00"),
      dish("Lemonade", "2.05", "2.05", "21.00"),
    ];
    const vat = [
      { rate: "10.00", base: "9.59", tax: "0.96" },
      { rate: "21.00", base: "1.69", tax: "0.36" },
    ];
    expect(printed(ticket(lines, "12.60", vat))).toEqual([
      {
        ...named("Daily menu", ""),
        amount: "14.00",
        adjustments: [{ item: "Discount 10%", amount: "-1.40", rateLetter: "" }],
      },
      named("Soup", "A"),
      named("Hake", "A"),
      named("Lemonade", "B"),
    ]);
  });

  it("prints a corrective with no one-line mark dish by dish, negated", () => {
    const negate = (amount: string) => (amount.startsWith("-") ? amount.slice(1) : `-${amount}`);
    const lines = workedExample().map((line) => ({
      ...line,
      quantity: "-1",
      gross: negate(line.gross),
      setMenuPart: negate(line.setMenuPart!),
    }));
    const input = ticket(
      lines,
      "-14.00",
      VAT.map(({ rate, base, tax }) => ({ rate, base: negate(base), tax: negate(tax) })),
    );
    input.result.invoiceType = "R5";
    input.result.corrects = { invoiceNumber: "T/37", issuedAt: "2026-08-16T20:00:00.000Z" };
    expect(printed(input)).toEqual([
      { ...named("Daily menu", ""), amount: "-14.00" },
      named("Soup", "A"),
      named("Hake", "A"),
      named("Lemonade", "B"),
    ]);
  });

  it("adds up two divided set menus merged on a ticket with one VAT row", () => {
    // Lemonade's part of each 14.00 rounded to 0.00, so its row files at the lead rate (S4).
    const lines = [
      menu(),
      menu(),
      dish("Soup", "14.00", "14.00", "10.00"),
      dish("Soup", "14.00", "14.00", "10.00"),
      dish("Lemonade", "0.00", "0.00", "10.00"),
      dish("Lemonade", "0.00", "0.00", "10.00"),
    ];
    const input = ticket(lines, "28.00", [{ rate: "10.00", base: "25.45", tax: "2.55" }]);
    expect(printed(input)).toEqual([
      { ...named("Daily menu", ""), amount: "28.00" },
      named("Soup", ""),
      named("Lemonade", ""),
    ]);
    expect(
      receiptFigures(input).sections.map((section) =>
        section.kind === "withVat" ? columnText(section.group.quantity) : section.kind,
      ),
    ).toEqual(["2", "2", "2"]);
  });

  it("prints a set menu whose dishes share one rate as today (control)", () => {
    const lines: TillSaleLine[] = [
      { ...menu(), gross: "14.00" },
      dish("Soup", "0.00", "0", "10.00"),
      dish("Hake", "0.00", "0", "10.00"),
    ];
    for (const line of lines) delete line.setMenuPart;
    expect(
      printed(ticket(lines, "14.00", [{ rate: "10.00", base: "12.73", tax: "1.27" }])),
    ).toEqual([{ ...named("Daily menu", ""), amount: "14.00" }]);
  });
});

// VAT rates piece B, S9: the full invoice of the same set menu states the filed figures.
describe("a full invoice of a divided set menu", () => {
  const row = (
    name: string,
    role: "set_menu" | "dish",
    filed: { gross: string; base: string; rate: string; setMenuPart?: string },
    extra: Partial<TillSaleLine> = {},
  ): TillSaleLine => ({
    descriptions: { en: name },
    quantity: "1",
    gross: filed.gross,
    vatRate: filed.rate,
    setMenuRole: role,
    parentLineNo: null,
    ...(filed.setMenuPart === undefined ? {} : { setMenuPart: filed.setMenuPart }),
    net: {
      unitPrice: filed.base,
      priceQuantity: "1.000",
      base: filed.base,
      rate: filed.rate,
      tax: (Number(filed.gross) - Number(filed.base)).toFixed(2),
    },
    ...extra,
  });
  function invoice(
    lines: TillSaleLine[],
    total: string,
    vatBreakdown: { rate: string; base: string; tax: string }[],
  ): ReceiptDocumentInput {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = "en-GB";
    input.result.total = total;
    input.result.vatBreakdown = vatBreakdown;
    input.result.lines = lines;
    delete input.result.billAdjustments;
    return input;
  }
  const table = (input: ReceiptDocumentInput): object[] =>
    receiptFigures(input).sections.flatMap((section): object[] =>
      section.kind === "filed"
        ? section.rows.map(({ kind, item, unitPrice, amountExVat, rate, chargedWithVat }) => ({
            kind,
            item,
            unitPrice,
            amountExVat,
            rate,
            chargedWithVat,
          }))
        : [{ kind: section.kind }],
    );
  const heading = (item: string) => ({
    kind: "line",
    item,
    unitPrice: undefined,
    amountExVat: undefined,
    rate: undefined,
    chargedWithVat: undefined,
  });
  const part = (item: string, base: string, rate: string, gross: string) => ({
    kind: "line",
    item,
    unitPrice: base,
    amountExVat: base,
    rate,
    chargedWithVat: gross,
  });
  const VAT = [
    { rate: "10.00", base: "10.65", tax: "1.07" },
    { rate: "21.00", base: "1.88", tax: "0.40" },
  ];

  it("prints the set menu as a heading and each dish's part, base and rate", () => {
    const input = invoice(
      [
        row("Daily menu", "set_menu", {
          gross: "0.00",
          base: "0.00",
          rate: "10.00",
          setMenuPart: "-14.00",
        }),
        row("Soup", "dish", { gross: "3.58", base: "3.25", rate: "10.00", setMenuPart: "3.58" }),
        row("Hake", "dish", { gross: "8.14", base: "7.40", rate: "10.00", setMenuPart: "8.14" }),
        row("Lemonade", "dish", {
          gross: "2.28",
          base: "1.88",
          rate: "21.00",
          setMenuPart: "2.28",
        }),
      ],
      "14.00",
      VAT,
    );
    expect(table(input)).toEqual([
      heading("Daily menu"),
      part("Soup", "3.25", "10.00", "3.58"),
      part("Hake", "7.40", "10.00", "8.14"),
      part("Lemonade", "1.88", "21.00", "2.28"),
    ]);
    expect(receiptFigures(input).vat).toEqual(VAT);
    expect(receiptFigures(input).total).toBe("14.00");
  });

  it("prints no discount row for 10% off the set menu, and the parts of what was charged", () => {
    const input = invoice(
      [
        row(
          "Daily menu",
          "set_menu",
          { gross: "0.00", base: "0.00", rate: "10.00", setMenuPart: "-12.60" },
          {
            listGross: "14.00",
            listUnitPriceGross: "14.00",
            adjustments: [{ kind: "discount", percentBp: 1000, amount: "1.40" }],
          },
        ),
        row("Soup", "dish", { gross: "3.22", base: "2.93", rate: "10.00", setMenuPart: "3.22" }),
        row("Hake", "dish", { gross: "7.33", base: "6.66", rate: "10.00", setMenuPart: "7.33" }),
        row("Lemonade", "dish", {
          gross: "2.05",
          base: "1.69",
          rate: "21.00",
          setMenuPart: "2.05",
        }),
      ],
      "12.60",
      [
        { rate: "10.00", base: "9.59", tax: "0.96" },
        { rate: "21.00", base: "1.69", tax: "0.36" },
      ],
    );
    expect(table(input)).toEqual([
      heading("Daily menu"),
      part("Soup", "2.93", "10.00", "3.22"),
      part("Hake", "6.66", "10.00", "7.33"),
      part("Lemonade", "1.69", "21.00", "2.05"),
    ]);
  });

  it("adds up to the filed bases with 10% off the whole bill beside the set menu", () => {
    const input = invoice(
      [
        row(
          "Daily menu",
          "set_menu",
          { gross: "0.00", base: "0.00", rate: "10.00", setMenuPart: "-12.60" },
          { listGross: "14.00", listUnitPriceGross: "14.00" },
        ),
        row("Soup", "dish", { gross: "3.22", base: "2.93", rate: "10.00", setMenuPart: "3.22" }),
        row("Hake", "dish", { gross: "7.33", base: "6.66", rate: "10.00", setMenuPart: "7.33" }),
        row("Lemonade", "dish", {
          gross: "2.05",
          base: "1.69",
          rate: "21.00",
          setMenuPart: "2.05",
        }),
        {
          ...row("Water", "dish", { gross: "1.80", base: "1.64", rate: "10.00" }),
          listGross: "2.00",
          listUnitPriceGross: "2.00",
        },
      ],
      "14.40",
      [
        { rate: "10.00", base: "11.23", tax: "1.12" },
        { rate: "21.00", base: "1.69", tax: "0.36" },
      ],
    );
    delete input.result.lines[4]!.setMenuRole;
    input.result.billAdjustments = [{ kind: "discount", percentBp: 1000, amount: "1.60" }];
    expect(table(input)).toEqual([
      heading("Daily menu"),
      part("Soup", "2.93", "10.00", "3.22"),
      part("Hake", "6.66", "10.00", "7.33"),
      part("Lemonade", "1.69", "21.00", "2.05"),
      part("Water", "1.82", "10.00", "2.00"),
      {
        kind: "discount",
        item: "Discount 10%",
        unitPrice: undefined,
        amountExVat: "-0.18",
        rate: "10.00",
        chargedWithVat: "-0.20",
      },
    ]);
    const rows = receiptFigures(input).sections.flatMap((section) =>
      section.kind === "filed" ? section.rows : [],
    );
    const at = (rate: string, figure: "amountExVat" | "chargedWithVat") =>
      rows
        .filter((one) => one.rate === rate)
        .reduce((sum, one) => sum + Number(one[figure] ?? 0), 0)
        .toFixed(2);
    expect([at("10.00", "amountExVat"), at("21.00", "amountExVat")]).toEqual(["11.23", "1.69"]);
    expect([at("10.00", "chargedWithVat"), at("21.00", "chargedWithVat")]).toEqual([
      "12.35",
      "2.05",
    ]);
  });

  it("leaves out a dish whose part filed nothing", () => {
    const input = invoice(
      [
        row("Daily menu", "set_menu", {
          gross: "0.00",
          base: "0.00",
          rate: "10.00",
          setMenuPart: "-14.00",
        }),
        row("Soup", "dish", { gross: "14.00", base: "12.73", rate: "10.00", setMenuPart: "14.00" }),
        row("Lemonade", "dish", {
          gross: "0.00",
          base: "0.00",
          rate: "10.00",
          setMenuPart: "0.00",
        }),
      ],
      "14.00",
      [{ rate: "10.00", base: "12.73", tax: "1.27" }],
    );
    expect(table(input)).toEqual([heading("Daily menu"), part("Soup", "12.73", "10.00", "14.00")]);
  });

  it("prints a set menu whose dishes share one rate as today (control)", () => {
    const input = invoice(
      [
        row("Daily menu", "set_menu", { gross: "14.00", base: "12.73", rate: "10.00" }),
        row("Soup", "dish", { gross: "0.00", base: "0.00", rate: "10.00" }),
        row("Hake", "dish", { gross: "0.00", base: "0.00", rate: "10.00" }),
      ],
      "14.00",
      [{ rate: "10.00", base: "12.73", tax: "1.27" }],
    );
    expect(table(input)).toEqual([part("Daily menu", "12.73", "10.00", "14.00")]);
  });
});

// Owner's answer 4 (correct-full-invoice design §6): a line given back only in part prints its
// amount without a quantity or a unit price.
describe("a corrective holding a whole line and a line given back in part", () => {
  it("leaves the quantity and unit price off the part row of a full invoice's table", () => {
    const [table] = receiptFigures(correctiveWithPartLine("R1")).sections;
    expect(table).toEqual({
      kind: "filed",
      rows: [
        {
          kind: "line",
          units: "-1",
          item: "Croquetas",
          indent: 0,
          rate: decimal("10.00"),
          unitPrice: decimal("5.45"),
          amountExVat: decimal("-5.45"),
          chargedWithVat: decimal("-6.00"),
        },
        {
          kind: "line",
          units: "",
          item: "Paella",
          indent: 0,
          rate: decimal("10.00"),
          amountExVat: decimal("-6.20"),
          chargedWithVat: decimal("-6.82"),
        },
      ],
    });
  });

  it("leaves the quantity off the part line of a corrective receipt", () => {
    const groups = receiptFigures(correctiveWithPartLine("R5")).sections.map((section) =>
      section.kind === "withVat"
        ? [
            columnText(section.group.quantity),
            section.group.item,
            section.group.amount,
            section.group.perUnit,
          ]
        : section.kind,
    );
    expect(groups).toEqual([
      ["-1", "Croquetas", decimal("-6.00"), undefined],
      ["", "Paella", decimal("-6.82"), undefined],
    ]);
  });

  it("leaves the count off an extra given back in part, and keeps a whole extra's", () => {
    const input = correctiveWithPartLine("R5");
    const [whole, part] = input.result.lines;
    const extra = (givenBackInPart: boolean): TillSaleLine => ({
      descriptions: { "es-ES": "Huevo" },
      quantity: "-2",
      gross: givenBackInPart ? "-0.50" : "-2.00",
      vatRate: "10.00",
      parentLineNo: 1,
      ...(givenBackInPart ? { givenBackInPart: true as const } : {}),
    });
    input.result.lines = [whole!, extra(false), part!, extra(true)];
    input.result.lines[3]!.parentLineNo = 3;
    const counts = receiptFigures(input).sections.flatMap((section) =>
      section.kind === "withVat"
        ? section.group.options.map((option) => columnText(option.quantity))
        : [],
    );
    expect(counts).toEqual(["-2", ""]);
  });
});

describe("a restatement's reductions", () => {
  // A/41 restated: croquetas 6.00 at 10%, bread 1.04 at 4% and a beer 3.63 at 21%, with 1.00 back
  // at 10% and 3.63 at 21% naming no dish, so nothing is left at 21%.
  const restatedReceipt = (): ReceiptDocumentInput => ({
    result: {
      locale: "es-ES",
      orderLabel: null,
      orderNumber: 0,
      invoiceType: "R5",
      invoiceNumber: "R/7",
      issuedAt: "2026-11-12T19:05:00.000Z",
      issuedOffsetMinutes: 60,
      corrects: {
        invoiceNumber: "A/41",
        issuedAt: "2026-11-10T13:20:00.000Z",
        issuedOffsetMinutes: 60,
        inFull: true,
        rectificationAmount: "-4.63",
      },
      total: "6.04",
      vatBreakdown: [
        { rate: "10.00", base: "4.55", tax: "0.45" },
        { rate: "4.00", base: "1.00", tax: "0.04" },
      ],
      lines: [
        { descriptions: { "es-ES": "Croquetas" }, quantity: "1", vatRate: "10.00", gross: "6.00" },
        { descriptions: { "es-ES": "Pan" }, quantity: "1", vatRate: "4.00", gross: "1.04" },
        { descriptions: { "es-ES": "Beer" }, quantity: "1", vatRate: "21.00", gross: "3.63" },
      ],
      reductions: [
        { rate: "10.00", gross: "1.00", base: "0.91", tax: "0.09" },
        { rate: "21.00", gross: "3.63", base: "3.00", tax: "0.63" },
      ],
      tender: { method: "unpaid" },
      qr: "",
    },
    issuer: { venueName: "Venue", nif: "B12345678" },
    receipt: {},
    invoiceLocale: "es-ES",
  });
  const label = receiptLabelsFor("es-ES");
  const takenOff = (figures: ReceiptFigures) =>
    figures.sections.flatMap((section) => (section.kind === "takenOff" ? section.rows : []));
  const filedTables = (figures: ReceiptFigures) =>
    figures.sections.flatMap((section) => (section.kind === "filed" ? [section.rows] : []));

  it("takes each reduction off a receipt by what it charged, with its rate's letter, and names a rate the VAT table no longer holds", () => {
    const figures = receiptFigures(restatedReceipt());
    expect(takenOff(figures)).toEqual([
      { item: label.reduction, amount: decimal("-1.00"), rateLetter: "A" },
      { item: label.reduction, amount: decimal("-3.63"), rateLetter: "21\u00a0%" },
    ]);
    expect(figures.vat.map((row) => [row.rate, row.letter])).toEqual([
      [decimal("10.00"), "A"],
      [decimal("4.00"), "B"],
    ]);
  });

  it("takes the reductions off in the order of their letters, then those the VAT table no longer holds", () => {
    const input = restatedReceipt();
    input.result.vatBreakdown.reverse();
    input.result.reductions!.reverse();
    input.result.reductions!.push({ rate: "4.00", gross: "1.04", base: "1.00", tax: "0.04" });
    expect(takenOff(receiptFigures(input)).map((row) => row.rateLetter)).toEqual([
      "A",
      "B",
      "21\u00a0%",
    ]);
    expect(takenOff(receiptFigures(input)).map((row) => row.amount)).toEqual([
      decimal("-1.04"),
      decimal("-1.00"),
      decimal("-3.63"),
    ]);
  });

  it("names a reduction's rate in the receipt's own language", () => {
    const input = restatedReceipt();
    input.invoiceLocale = "en-GB";
    input.result.reductions![1]!.rate = "5.5";
    expect(takenOff(receiptFigures(input)).map((row) => row.rateLetter)).toEqual(["A", "5.5%"]);
    input.invoiceLocale = "es-ES";
    expect(takenOff(receiptFigures(input)).map((row) => row.rateLetter)).toEqual([
      "A",
      "5,5\u00a0%",
    ]);
  });

  it("leaves a reduction off a receipt with one rate unlettered and unnamed, as every row on it", () => {
    const input = restatedReceipt();
    input.result.lines = input.result.lines.slice(0, 1);
    input.result.vatBreakdown = [{ rate: "10.00", base: "4.55", tax: "0.45" }];
    input.result.reductions = input.result.reductions!.slice(0, 1);
    input.result.total = "5.00";
    expect(takenOff(receiptFigures(input))).toEqual([
      { item: label.reduction, amount: decimal("-1.00"), rateLetter: "" },
    ]);
  });

  it("names the rate of a reduction on a receipt with one rate when the reduction is at another", () => {
    const input = restatedReceipt();
    input.result.lines = [input.result.lines[0]!, input.result.lines[2]!];
    input.result.vatBreakdown = [{ rate: "10.00", base: "4.55", tax: "0.45" }];
    input.result.total = "5.00";
    expect(takenOff(receiptFigures(input))).toEqual([
      { item: label.reduction, amount: decimal("-1.00"), rateLetter: "" },
      { item: label.reduction, amount: decimal("-3.63"), rateLetter: "21\u00a0%" },
    ]);
  });

  const withVatRows = (figures: ReceiptFigures) =>
    figures.sections.flatMap((section) => (section.kind === "withVat" ? [section.group] : []));

  it("names on a receipt the rate of a dish whose rate has no VAT row, and letters the others", () => {
    const figures = receiptFigures(restatedReceipt());
    expect(
      withVatRows(figures).map(({ item, amount, rateLetter }) => [item, amount, rateLetter]),
    ).toEqual([
      ["Croquetas", decimal("6.00"), "A"],
      ["Pan", decimal("1.04"), "B"],
      ["Beer", decimal("3.63"), "21\u00a0%"],
    ]);
  });

  it("names the rate of an extra, and of a discount under it, whose rate has no VAT row", () => {
    const input = restatedReceipt();
    input.result.lines = [
      { ...input.result.lines[0]!, gross: "5.40", listGross: "6.00" },
      {
        descriptions: { "es-ES": "Beer" },
        quantity: "1",
        vatRate: "21.00",
        gross: "3.63",
        parentLineNo: 1,
      },
    ];
    input.result.lines[0]!.adjustments = [{ kind: "discount", amount: "0.60" }];
    const [group] = withVatRows(receiptFigures(input));
    expect(group!.rateLetter).toBe("A");
    expect(group!.options.map((option) => [option.item, option.rateLetter])).toEqual([
      ["Beer", "21\u00a0%"],
    ]);
    expect(group!.adjustments.map((adjustment) => adjustment.rateLetter)).toEqual([""]);
    input.result.lines[0]!.vatRate = "21.00";
    const [alone] = withVatRows(receiptFigures(input));
    expect(alone!.adjustments.map((adjustment) => adjustment.rateLetter)).toEqual(["21\u00a0%"]);
  });

  it("names the rate of a dish on a receipt with one VAT row when the dish is at another", () => {
    const input = restatedReceipt();
    input.result.lines = [input.result.lines[0]!, input.result.lines[2]!];
    input.result.vatBreakdown = [{ rate: "10.00", base: "4.55", tax: "0.45" }];
    input.result.total = "5.00";
    expect(withVatRows(receiptFigures(input)).map((group) => group.rateLetter)).toEqual([
      "",
      "21\u00a0%",
    ]);
  });

  it("names a divided set menu's dish whose rate has no VAT row, the set menu itself unlettered", () => {
    const input = restatedReceipt();
    input.result.lines = [
      {
        descriptions: { "es-ES": "Set menu" },
        quantity: "1",
        gross: "0.00",
        setMenuPart: "-9.63",
        vatRate: "10.00",
        setMenuRole: "set_menu",
        parentLineNo: null,
      },
      {
        descriptions: { "es-ES": "Sopa" },
        quantity: "1",
        gross: "6.00",
        setMenuPart: "6.00",
        vatRate: "10.00",
        setMenuRole: "dish",
        parentLineNo: null,
      },
      {
        descriptions: { "es-ES": "Beer" },
        quantity: "1",
        gross: "3.63",
        setMenuPart: "3.63",
        vatRate: "21.00",
        setMenuRole: "dish",
        parentLineNo: null,
      },
    ];
    input.result.vatBreakdown = [
      { rate: "10.00", base: "4.55", tax: "0.45" },
      { rate: "4.00", base: "0.00", tax: "0.00" },
    ];
    expect(
      withVatRows(receiptFigures(input)).map((group) => [group.item, group.rateLetter]),
    ).toEqual([
      ["Set menu", ""],
      ["Sopa", "A"],
      ["Beer", "21\u00a0%"],
    ]);
  });

  it("leaves a full invoice's unfiled dish unlettered whatever its rate", () => {
    const input = fullRestatement();
    input.result.lines[1]!.vatRate = "4.00";
    delete input.result.lines[1]!.net;
    expect(withVatRows(receiptFigures(input)).map((group) => group.rateLetter)).toEqual([""]);
  });

  it("keeps a water at a rate with no VAT row apart from one at the bill's one rate, and names its rate", () => {
    const input = restatedReceipt();
    const water = (vatRate: string): TillSaleLine => ({
      descriptions: { "es-ES": "Agua" },
      quantity: "1",
      vatRate,
      gross: "2.00",
    });
    input.result.lines = [water("10.00"), water("21.00")];
    input.result.vatBreakdown = [{ rate: "10.00", base: "1.82", tax: "0.18" }];
    input.result.reductions = [{ rate: "21.00", gross: "2.00", base: "1.65", tax: "0.35" }];
    input.result.total = "2.00";
    const figures = receiptFigures(input);
    expect(
      withVatRows(figures).map(({ item, quantity, amount, rateLetter }) => [
        item,
        columnText(quantity),
        amount,
        rateLetter,
      ]),
    ).toEqual([
      ["Agua", "1", decimal("2.00"), ""],
      ["Agua", "1", decimal("2.00"), "21\u00a0%"],
    ]);
    expect(takenOff(figures)).toEqual([
      { item: label.reduction, amount: decimal("-2.00"), rateLetter: "21\u00a0%" },
    ]);
  });

  it("leaves off a receipt a reduction that charged nothing", () => {
    const input = restatedReceipt();
    input.result.reductions!.push({ rate: "4.00", gross: "0.00", base: "0.01", tax: "-0.01" });
    expect(takenOff(receiptFigures(input)).map((row) => row.rateLetter)).toEqual([
      "A",
      "21\u00a0%",
    ]);
  });

  it("gives a bill adjustment beside a reduction no letter", () => {
    const input = restatedReceipt();
    input.result.billAdjustments = [{ kind: "discount", amount: "0.50" }];
    expect(takenOff(receiptFigures(input))[0]).toEqual({
      item: label.discount,
      amount: decimal("-0.50"),
      rateLetter: "",
    });
  });

  const fullRestatement = (): ReceiptDocumentInput => {
    const input = burgerAndBread();
    input.result.invoiceType = "R4";
    input.result.reductions = [{ rate: "21.00", gross: "1.21", base: "1.00", tax: "0.21" }];
    return input;
  };
  const reductionRow = (rate: string, base: string, gross: string) => ({
    kind: "discount",
    units: "",
    item: label.reduction,
    indent: 0,
    amountExVat: decimal(`-${base}`),
    rate: decimal(rate),
    chargedWithVat: decimal(`-${gross}`),
  });

  it("ends a full invoice's last table with a reduction at its rate, by its base", () => {
    const tables = filedTables(receiptFigures(fullRestatement()));
    expect(tables).toHaveLength(1);
    expect(tables[0]!.at(-1)).toEqual(reductionRow("21.00", "1.00", "1.21"));
  });

  it("states the rate of a reduction on a full invoice whose VAT table no longer holds that rate", () => {
    const input = fullRestatement();
    input.result.reductions = [{ rate: "4.00", gross: "1.04", base: "1.00", tax: "0.04" }];
    expect(filedTables(receiptFigures(input))[0]!.at(-1)).toEqual(
      reductionRow("4.00", "1.00", "1.04"),
    );
  });

  it("leaves off a full invoice a reduction whose base did not move", () => {
    const input = fullRestatement();
    input.result.reductions!.push({ rate: "10.00", gross: "0.01", base: "0.00", tax: "0.01" });
    const rows = filedTables(receiptFigures(input)).flat();
    expect(rows.filter((row) => row.item === label.reduction)).toEqual([
      reductionRow("21.00", "1.00", "1.21"),
    ]);
  });

  it("prints a full invoice's reduction in a table of its own when no filed table holds a group", () => {
    // The burger unfiled and the bread its filed extra: the group is not filed whole.
    const input = fullRestatement();
    delete input.result.lines[0]!.net;
    input.result.lines[1]!.parentLineNo = 1;
    const figures = receiptFigures(input);
    expect(figures.sections.map((section) => section.kind)).toEqual(["withVat", "filed"]);
    expect(filedTables(figures)).toEqual([[reductionRow("21.00", "1.00", "1.21")]]);
  });

  it("prints a full invoice's reduction before an advance that is its only filed row", () => {
    const input = advanceTakenOff();
    input.result.invoiceType = "R4";
    delete input.result.lines[0]!.net;
    input.result.reductions = [{ rate: "10.00", gross: "1.10", base: "1.00", tax: "0.10" }];
    const tables = filedTables(receiptFigures(input));
    expect(tables.flat().map((row) => row.kind)).toEqual(["discount", "advance", "answer"]);
    expect(tables.flat()[0]).toEqual(reductionRow("10.00", "1.00", "1.10"));
    expect(tables.flat()[2]).toEqual({
      kind: "answer",
      units: "",
      item: ownFigures("27,27", "10\u00a0%", "2,73"),
      indent: 2,
    });
  });
});

describe("the advance's own base and VAT, beneath the line taking it off", () => {
  const advanceGroups = (figures: ReceiptFigures) =>
    figures.sections.flatMap((section) =>
      section.kind === "withVat" && section.group.amount?.startsWith("-") === true
        ? [section.group]
        : [],
    );

  it("prints on the ticket as the one line beneath the advance", () => {
    const groups = advanceGroups(receiptFigures(simplifiedAdvanceTakenOff()));
    expect(groups).toHaveLength(1);
    expect(groups[0]!.answers).toEqual([ownFigures("27,27", "10\u00a0%", "2,73")]);
  });

  it("prints on the full invoice as the one row beneath the advance's row", () => {
    const rows = receiptFigures(advanceTakenOff()).sections.flatMap((section) =>
      section.kind === "filed" ? section.rows : [],
    );
    const at = rows.findIndex((row) => row.kind === "advance");
    expect(rows.slice(at + 1)).toEqual([
      { kind: "answer", units: "", item: ownFigures("27,27", "10\u00a0%", "2,73"), indent: 2 },
    ]);
    expect(rows[at]).toMatchObject({ amountExVat: decimal("-27.27") });
  });

  it("prints each advance's own figures under its own line, never merged", () => {
    const input = simplifiedAdvanceTakenOff();
    const first = input.result.lines[1]!;
    input.result.lines.push({
      ...first,
      gross: "-10.00",
      advance: { invoiceNumber: "A/13", issuedOn: "2026-11-20", base: "9.09", tax: "0.91" },
    });
    input.result.total = "68.00";
    input.result.vatBreakdown = [{ rate: "10.00", base: "61.82", tax: "6.18" }];

    const groups = advanceGroups(receiptFigures(input));
    expect(groups.map((group) => [group.amount, group.answers])).toEqual([
      [decimal("-30.00"), [ownFigures("27,27", "10\u00a0%", "2,73")]],
      [decimal("-10.00"), [ownFigures("9,09", "10\u00a0%", "0,91")]],
    ]);
  });

  it("prints nothing beneath an advance whose own figures at the line's rate were not read", () => {
    const input = simplifiedAdvanceTakenOff();
    const line = input.result.lines[1]!;
    line.advance = { invoiceNumber: line.advance!.invoiceNumber, issuedOn: line.advance!.issuedOn };

    const groups = advanceGroups(receiptFigures(input));
    expect(groups.map((group) => [group.amount, group.answers])).toEqual([[decimal("-30.00"), []]]);
  });
});
