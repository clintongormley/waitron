import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import type { VatCorrections } from "@waitron/reporting";
import { decimal } from "@waitron/shared";
import {
  renderCorrectionsWorkbook,
  renderWrongVatRatesWorkbook,
  wrongVatRatesSheet,
} from "./corrections-report.js";
import type { FreeItem } from "./free-items.js";
import { CORRECTIONS_REPORT_WORDS } from "./i18n/corrections-report.js";
import type { OutputLanguage } from "./i18n/output-language.js";
import { row, worksheetRows } from "./testing/xlsx-rows.js";
import type { WrongVatRateBlock, WrongVatRateLine } from "./wrong-vat-rates.js";

function xmlText(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("'", "&apos;")
    .replaceAll('"', "&quot;");
}

async function sheets(
  corrections: VatCorrections,
  language: OutputLanguage,
  free: FreeItem[] = [],
  wrong: WrongVatRateBlock[] = [],
  periodKind: "quarter" | "month" = "quarter",
): Promise<{ workbook: string; summary: string; rows: string; free: string; wrong: string }> {
  const files = unzipSync(
    await renderCorrectionsWorkbook(corrections, free, language, wrong, periodKind),
  );
  return {
    workbook: strFromU8(files["xl/workbook.xml"]!),
    summary: strFromU8(files["xl/worksheets/sheet1.xml"]!),
    rows: strFromU8(files["xl/worksheets/sheet2.xml"]!),
    free: strFromU8(files["xl/worksheets/sheet3.xml"]!),
    wrong: strFromU8(files["xl/worksheets/sheet4.xml"]!),
  };
}

const LATE: VatCorrections = {
  madeIn: "2026-2T",
  rows: [
    {
      madeDay: "2026-04-01",
      kind: "issued_late",
      invoice: { seriesCode: "A", number: 7, issueDate: "2026-04-01" },
      corrects: null,
      belongsTo: "2026-1T",
      rate: decimal("10.00"),
      base: decimal("11.00"),
      tax: decimal("1.10"),
      direction: "addition",
    },
    {
      madeDay: "2026-05-02",
      kind: "void",
      invoice: { seriesCode: "R", number: 3, issueDate: "2026-03-30" },
      corrects: { seriesCode: "A", number: 5, issueDate: "2026-03-20" },
      belongsTo: "2026-1T",
      rate: decimal("21.00"),
      base: decimal("-10.00"),
      tax: decimal("-2.10"),
      direction: "reduction",
    },
  ],
  summary: [
    {
      belongsTo: "2026-1T",
      rate: decimal("10.00"),
      direction: "addition",
      base: decimal("11.00"),
      tax: decimal("1.10"),
    },
    {
      belongsTo: "2026-1T",
      rate: decimal("21.00"),
      direction: "reduction",
      base: decimal("-10.00"),
      tax: decimal("-2.10"),
    },
  ],
};

describe("corrections workbook", () => {
  it.each([
    [
      "en",
      ["Summary", "Corrections"],
      "Issued after its sale&apos;s period",
      "Void",
      "Addition",
      "Reduction",
    ],
    [
      "es",
      [CORRECTIONS_REPORT_WORDS.es.summarySheet, CORRECTIONS_REPORT_WORDS.es.rowsSheet],
      CORRECTIONS_REPORT_WORDS.es.kinds.issued_late,
      CORRECTIONS_REPORT_WORDS.es.kinds.void,
      CORRECTIONS_REPORT_WORDS.es.directions.addition,
      CORRECTIONS_REPORT_WORDS.es.directions.reduction,
    ],
  ] as const)(
    "names each row's kind and direction, with formatted invoice numbers (%s)",
    async (language, [summaryName, rowsName], late, voided, addition, reduction) => {
      const { workbook, summary, rows } = await sheets(LATE, language);
      expect(workbook).toMatch(
        new RegExp(`<sheet name="${summaryName}"[^>]*/><sheet name="${rowsName}"`),
      );
      expect(row(summary, 1)).toHaveLength(6);
      expect(row(summary, 1)).toEqual(
        CORRECTIONS_REPORT_WORDS[language].summaryColumns.map(xmlText),
      );
      expect(row(summary, 2)).toEqual(["2026-2T", "2026-1T", "10.00", addition, "11.00", "1.10"]);
      expect(row(summary, 3)).toEqual([
        "2026-2T",
        "2026-1T",
        "21.00",
        reduction,
        "-10.00",
        "-2.10",
      ]);
      expect(row(rows, 1)).toHaveLength(10);
      expect(row(rows, 1)).toEqual(CORRECTIONS_REPORT_WORDS[language].rowColumns.map(xmlText));
      expect(row(rows, 1)[0]).toBe(
        language === "en" ? "Made on" : CORRECTIONS_REPORT_WORDS.es.rowColumns[0],
      );
      expect(row(rows, 2)).toEqual([
        "2026-04-01",
        late,
        "A/7",
        "",
        "",
        "2026-1T",
        "10.00",
        "11.00",
        "1.10",
        addition,
      ]);
      expect(row(rows, 3)).toEqual([
        "2026-05-02",
        voided,
        "R/3",
        "A/5",
        "2026-03-20",
        "2026-1T",
        "21.00",
        "-10.00",
        "-2.10",
        reduction,
      ]);
      expect(rows).toContain('<c r="H3" t="n" s="1"><v>-10.00</v></c>');
    },
  );

  it.each([
    ["correction", "Corrective", CORRECTIONS_REPORT_WORDS.es.kinds.correction],
    ["date_moved_out", "Date moved out", CORRECTIONS_REPORT_WORDS.es.kinds.date_moved_out],
    ["date_moved_in", "Date moved in", CORRECTIONS_REPORT_WORDS.es.kinds.date_moved_in],
  ] as const)("labels a %s row in English and Spanish", async (kind, english, spanish) => {
    const data: VatCorrections = { ...LATE, rows: [{ ...LATE.rows[0]!, kind }] };
    expect(row((await sheets(data, "en")).rows, 2)[1]).toBe(english);
    expect(row((await sheets(data, "es")).rows, 2)[1]).toBe(spanish);
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
    "names the sheets, columns, kinds and directions in %s",
    async (language) => {
      const words = CORRECTIONS_REPORT_WORDS[language];
      const { workbook, summary, rows, free } = await sheets(LATE, language, FREE);
      expect(workbook).toMatch(
        new RegExp(
          `<sheet name="${words.summarySheet}"[^>]*/><sheet name="${words.rowsSheet}"[^>]*/><sheet name="${words.freeSheet}"`,
        ),
      );
      expect(words.summarySheet).not.toBe(CORRECTIONS_REPORT_WORDS.es.summarySheet);
      expect(row(summary, 1)).toEqual(words.summaryColumns.map(xmlText));
      expect(row(summary, 2)).toEqual([
        "2026-2T",
        "2026-1T",
        "10.00",
        xmlText(words.directions.addition),
        "11.00",
        "1.10",
      ]);
      expect(row(rows, 1)).toEqual(words.rowColumns.map(xmlText));
      expect(row(rows, 2)[1]).toBe(xmlText(words.kinds.issued_late));
      expect(row(rows, 3)[1]).toBe(xmlText(words.kinds.void));
      expect(row(rows, 3)[9]).toBe(xmlText(words.directions.reduction));
      expect(row(free, 1)).toEqual(words.freeColumns.map(xmlText));
      expect(row(free, 2)[4]).toBe(xmlText(words.freeKinds.comp));
      expect(row(free, 3)[2]).toBe(xmlText(words.wholeBill));
      expect(
        row((await sheets({ madeIn: "2026-2T", summary: [], rows: [] }, language)).summary, 2),
      ).toEqual([xmlText(words.nothing)]);
    },
  );

  it.each([
    ["en", "No corrections"],
    ["es", "Sin correcciones"],
  ] as const)(
    "writes one line saying so when the period corrected nothing (%s)",
    async (language, nothing) => {
      const { summary, rows } = await sheets(
        { madeIn: "2026-2T", summary: [], rows: [] },
        language,
      );
      expect(summary.match(/<row /g)).toHaveLength(2);
      expect(row(summary, 2)).toEqual([nothing]);
      expect(rows.match(/<row /g)).toHaveLength(1);
    },
  );

  const FREE: FreeItem[] = [
    {
      adjustmentId: "a",
      date: "2026-04-03",
      invoice: { seriesCode: "A", number: 12 },
      item: "Burger",
      quantity: decimal("1.000"),
      kind: "comp",
      department: "Bar",
      menuPrice: decimal("11.00"),
      amountTakenOff: decimal("11.00"),
      estimatedCost: decimal("7.00"),
      reason: "Complaint",
      note: "Cold",
    },
    {
      adjustmentId: "b",
      date: "2026-04-04",
      invoice: null,
      item: null,
      quantity: null,
      kind: "discount",
      department: null,
      menuPrice: decimal("23.10"),
      amountTakenOff: decimal("23.10"),
      estimatedCost: null,
      reason: "House",
      note: null,
    },
  ];

  it.each(["en", "es"] as const)(
    "lists what was given free on a third sheet, with formatted invoice numbers (%s)",
    async (language) => {
      const words = CORRECTIONS_REPORT_WORDS[language];
      const { workbook, free } = await sheets(LATE, language, FREE);
      expect(workbook).toMatch(
        new RegExp(`<sheet name="${words.rowsSheet}"[^>]*/><sheet name="${words.freeSheet}"`),
      );
      expect(row(free, 1)).toEqual(words.freeColumns.map(xmlText));
      expect(row(free, 2)).toEqual([
        "2026-04-03",
        "A/12",
        "Burger",
        "1.000",
        language === "en" ? "Free" : words.freeKinds.comp,
        "Bar",
        "11.00",
        "11.00",
        "7.00",
        "Complaint",
        "Cold",
      ]);
      expect(row(free, 3)).toEqual([
        "2026-04-04",
        "",
        words.wholeBill,
        "",
        words.freeKinds.discount,
        "",
        "23.10",
        "23.10",
        "",
        "House",
        "",
      ]);
      expect(free.match(/<row /g)).toHaveLength(3);
    },
  );

  it("names the free sheet's words in English and Spanish", () => {
    expect(CORRECTIONS_REPORT_WORDS.en.freeSheet).toBe("Given free");
    expect(CORRECTIONS_REPORT_WORDS.en.wholeBill).toBe("Whole bill");
    expect(CORRECTIONS_REPORT_WORDS.en.freeKinds).toEqual({
      comp: "Free",
      discount: "Discount to zero",
    });
    expect(CORRECTIONS_REPORT_WORDS.es.freeColumns).toHaveLength(11);
    expect(CORRECTIONS_REPORT_WORDS.es.freeSheet).not.toBe(CORRECTIONS_REPORT_WORDS.en.freeSheet);
  });
});

const money = (value: string) => decimal(value);
const figures = (price: string, charged: string, right: string, difference: string) => ({
  priceCharged: money(price),
  vatCharged: money(charged),
  vatAtRightRate: money(right),
  difference: money(difference),
});
const line = (
  period: string,
  mealDay: string,
  invoice: [string, number],
  quantity: string,
  amounts: [string, string, string, string],
  more: Partial<WrongVatRateLine> = {},
): WrongVatRateLine => ({
  period,
  mealDay,
  invoice: { seriesCode: invoice[0], number: invoice[1] },
  corrects: null,
  quantity: decimal(quantity),
  rateCharged: decimal("10.00"),
  ...figures(...amounts),
  ...more,
});

/** Picture 2's block: Bottle of house red, 10% that should have been 21% from 15 Sep 2026. */
const PICTURE: WrongVatRateBlock = {
  correctionId: "c1",
  recordingId: "r1",
  productId: "p1",
  product: "Bottle of house red",
  variant: null,
  recordedBy: "Ana Garcia",
  rightRate: decimal("21.00"),
  startsOn: "2026-09-15",
  recordedOn: "2026-11-29",
  recordedAt: "2026-11-29T10:00:00.000Z",
  ratesCharged: [decimal("10.00")],
  periods: [
    {
      period: "2026-3T",
      lines: [
        line("2026-3T", "2026-09-20", ["T", 101], "2.000", ["16.00", "1.45", "2.78", "1.33"]),
      ],
      totals: figures("16.00", "1.45", "2.78", "1.33"),
    },
    {
      period: "2026-4T",
      lines: [
        line("2026-4T", "2026-11-02", ["T", 412], "1.000", ["8.00", "0.73", "1.39", "0.66"]),
        line("2026-4T", "2026-11-07", ["T", 587], "2.000", ["16.00", "1.45", "2.78", "1.33"]),
        line("2026-4T", "2026-11-14", ["F", 31], "3.000", ["24.00", "2.18", "4.17", "1.99"]),
        line("2026-4T", "2026-11-07", ["R", 9], "-1.000", ["-8.00", "-0.73", "-1.39", "-0.66"], {
          corrects: { seriesCode: "T", number: 587 },
        }),
        line("2026-4T", "2026-11-28", ["T", 1203], "1.000", ["8.00", "0.73", "1.39", "0.66"]),
      ],
      totals: figures("48.00", "4.36", "8.34", "3.98"),
    },
  ],
  totals: figures("64.00", "5.81", "11.12", "5.31"),
  found: [],
  direction: "short",
};

async function wrongSheet(blocks: WrongVatRateBlock[], language: OutputLanguage) {
  const files = unzipSync(await renderWrongVatRatesWorkbook(blocks, language));
  return {
    workbook: strFromU8(files["xl/workbook.xml"]!),
    sheet: strFromU8(files["xl/worksheets/sheet1.xml"]!),
  };
}

const PICTURE_TABLE = [
  ["2026-3T", "2026-09-20", "T/101", "", "2.000", "16.00", "10%", "1.45", "21%", "2.78", "1.33"],
  ["2026-3T", "1 line", "", "", "", "16.00", "", "1.45", "", "2.78", "1.33"],
  ["2026-4T", "2026-11-02", "T/412", "", "1.000", "8.00", "10%", "0.73", "21%", "1.39", "0.66"],
  ["2026-4T", "2026-11-07", "T/587", "", "2.000", "16.00", "10%", "1.45", "21%", "2.78", "1.33"],
  ["2026-4T", "2026-11-14", "F/31", "", "3.000", "24.00", "10%", "2.18", "21%", "4.17", "1.99"],
  [
    "2026-4T",
    "2026-11-07",
    "R/9",
    "T/587",
    "-1.000",
    "-8.00",
    "10%",
    "-0.73",
    "21%",
    "-1.39",
    "-0.66",
  ],
  ["2026-4T", "2026-11-28", "T/1203", "", "1.000", "8.00", "10%", "0.73", "21%", "1.39", "0.66"],
  ["2026-4T", "5 lines", "", "", "", "48.00", "", "4.36", "", "8.34", "3.98"],
];

describe("the Wrong VAT rates sheet", () => {
  it("lays out picture 2's block cell for cell: a bold title, two plain lines, the table and a bold total per period", async () => {
    const { workbook, sheet } = await wrongSheet([PICTURE], "en");
    expect(workbook).toContain('<sheet name="Wrong VAT rates"');
    expect(worksheetRows(sheet)).toEqual([
      ["Wrong takeaway VAT rate — Bottle of house red"],
      [
        "Charged 10%; should have been 21% from 15 Sep 2026. Recorded 29 Nov 2026 by Ana Garcia; the product&apos;s rate was set to 21% from 29 Nov.",
      ],
      [
        "Rate too low: the VAT short is owed. Customers&apos; receipts stay as they were and nothing was sent to AEAT. Each line is worked out treating the price charged as including the right rate.",
      ],
      [
        "Quarter",
        "Meal day",
        "Invoice",
        "Corrects",
        "Qty",
        "Price charged",
        "Rate charged",
        "VAT charged",
        "Right rate",
        "VAT at right rate",
        "VAT short",
        "Note",
      ],
      ...PICTURE_TABLE,
    ]);
    const bold = (reference: string) =>
      new RegExp(`<c r="${reference}" t="(?:inlineStr|n)" s="[34]"`).test(sheet);
    expect(["A1", "A6", "B6", "F6", "K6", "A12", "B12", "K12"].filter(bold)).toEqual([
      "A1",
      "A6",
      "B6",
      "F6",
      "K6",
      "A12",
      "B12",
      "K12",
    ]);
    expect(["A2", "A3", "A4", "A5", "F5", "K11"].filter(bold)).toEqual([]);
  });

  it("names the sheet and its words in Spanish", async () => {
    const { workbook, sheet } = await wrongSheet([PICTURE], "es");
    const words = CORRECTIONS_REPORT_WORDS.es;
    expect(workbook).toContain(`<sheet name="${words.wrongSheet}"`);
    const rows = worksheetRows(sheet);
    expect(rows[0]).toEqual([words.wrongTitle("Bottle of house red")]);
    expect(rows[1]![0]).toContain("15 sep 2026");
    expect(rows[3]).toEqual(
      [words.wrongQuarter, ...words.wrongColumns, words.wrongShort, words.wrongNote].map(xmlText),
    );
    expect(rows[3]).toHaveLength(12);
    expect(rows[4]!.slice(6, 9)).toEqual(["10 %", "1.45", "21 %"]);
    expect(rows[5]![1]).toBe(words.wrongLines(1));
    expect(rows[11]![1]).toBe(words.wrongLines(5));
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
    "names the sheet and its words in %s, with localized rates",
    async (language) => {
      const { workbook, sheet } = await wrongSheet([PICTURE], language);
      const words = CORRECTIONS_REPORT_WORDS[language];
      expect(workbook).toContain(`<sheet name="${xmlText(words.wrongSheet)}"`);
      const rows = worksheetRows(sheet);
      expect(rows[0]).toEqual([xmlText(words.wrongTitle("Bottle of house red"))]);
      expect(rows[1]![0]).toContain(`15 ${words.wrongMonths[8]} 2026`);
      expect(words.wrongMonths).toHaveLength(12);
      expect(rows[3]).toEqual(
        [words.wrongQuarter, ...words.wrongColumns, words.wrongShort, words.wrongNote].map(xmlText),
      );
      if (language === "gl-ES") {
        expect(rows[1]![0]).toContain("15 set. 2026");
        expect(rows[1]![0]).toMatch(/\d+ \w+\.$/u);
        expect(rows[4]!.slice(6, 9)).toEqual(["10 %", "1.45", "21 %"]);
        expect(words.wrongPercent("5.5")).toBe("5,5 %");
      } else {
        expect(rows[4]!.slice(6, 9)).toEqual(["10 %", "1.45", "21 %"]);
        expect(words.wrongPercent("5.5")).toBe(CORRECTIONS_REPORT_WORDS.es.wrongPercent("5.5"));
      }
      expect(rows[5]![1]).toBe(words.wrongLines(1));
      expect(rows[11]![1]).toBe(words.wrongLines(5));
      expect(words.wrongLines(5)).not.toBe(CORRECTIONS_REPORT_WORDS.es.wrongLines(5));
    },
  );

  it.each(["ca-ES", "ca-ES-valencia"] as const)(
    "elides the article before day 1 and day 11 and ends on one full stop after an abbreviated month in %s",
    async (language) => {
      const story = async (startsOn: string, recordedOn: string) =>
        worksheetRows(
          (await wrongSheet([{ ...PICTURE, startsOn, recordedOn }], language)).sheet,
        )[1]![0];
      expect(await story("2026-09-01", "2026-09-11")).toBe(
        "Es va cobrar el 10 %; havia de ser el 21 % des de l’1 set. 2026. Registrat l’11 set. 2026 per Ana Garcia; el tipus del producte va passar a ser el 21 % des de l’11 set.",
      );
      expect(await story("2026-11-11", "2026-12-01")).toBe(
        "Es va cobrar el 10 %; havia de ser el 21 % des de l’11 nov. 2026. Registrat l’1 des. 2026 per Ana Garcia; el tipus del producte va passar a ser el 21 % des de l’1 des.",
      );
      expect(await story("2026-09-15", "2026-05-15")).toBe(
        "Es va cobrar el 10 %; havia de ser el 21 % des del 15 set. 2026. Registrat el 15 maig 2026 per Ana Garcia; el tipus del producte va passar a ser el 21 % des del 15 maig.",
      );
    },
  );

  it("heads an overpaid block's last column VAT overpaid and says the accountant decides on a return already filed", async () => {
    const overpaid: WrongVatRateBlock = {
      ...PICTURE,
      rightRate: decimal("10.00"),
      ratesCharged: [decimal("4.00"), decimal("21.00")],
      direction: "overpaid",
      periods: [PICTURE.periods[0]!],
    };
    const rows = worksheetRows((await wrongSheet([overpaid], "en")).sheet);
    expect(rows[1]![0]).toBe(
      "Charged 4% and 21%; should have been 10% from 15 Sep 2026. Recorded 29 Nov 2026 by Ana Garcia; the product&apos;s rate was set to 10% from 29 Nov.",
    );
    expect(rows[2]![0]).toBe(
      "Rate too high: if the VAT overpaid was declared in a return already filed, your accountant decides whether to ask for that return to be corrected. Customers&apos; receipts stay as they were and nothing was sent to AEAT. Each line is worked out treating the price charged as including the right rate.",
    );
    expect(rows[3]![10]).toBe("VAT overpaid");
  });

  it("names three rates charged with a comma before the last", async () => {
    const block: WrongVatRateBlock = {
      ...PICTURE,
      ratesCharged: [decimal("4.00"), decimal("10.00"), decimal("21.00")],
    };
    expect(worksheetRows((await wrongSheet([block], "en")).sheet)[1]![0]).toMatch(
      /^Charged 4%, 10% and 21%; should have been 21% /,
    );
  });

  it("lays out a block of 150,000 lines listed and found", () => {
    const many = Array.from({ length: 150_000 }, () => PICTURE.periods[0]!.lines[0]!);
    const period = { period: "2026-3T", lines: many, totals: PICTURE.periods[0]!.totals };
    const sheet = wrongVatRatesSheet(
      [{ ...PICTURE, periods: [period], found: [period] }],
      "en",
      "quarter",
    );
    // Title, two plain lines; heading, lines, total; found heading; heading, lines, total.
    expect(sheet.rows).toHaveLength(3 + 150_002 + 1 + 150_002);
  });

  it("names a variant in the title and shows a weighed quantity, a set menu share, a void and a set menu share's void in their rows", async () => {
    const block: WrongVatRateBlock = {
      ...PICTURE,
      variant: "Magnum",
      periods: [
        {
          period: "2026-4T",
          lines: [
            line("2026-4T", "2026-11-02", ["T", 1], "0.350", ["7.00", "0.27", "0.64", "0.37"], {
              rateCharged: decimal("4.00"),
            }),
            line("2026-4T", "2026-11-03", ["T", 2], "1.000", ["2.28", "0.21", "0.40", "0.19"], {
              setMenu: { name: "Lunch menu", price: decimal("14.00") },
            }),
            line(
              "2026-4T",
              "2026-11-03",
              ["T", 2],
              "-1.000",
              ["-2.28", "-0.21", "-0.40", "-0.19"],
              {
                voided: true,
              },
            ),
            line(
              "2026-4T",
              "2026-11-03",
              ["T", 2],
              "-1.000",
              ["-2.28", "-0.21", "-0.40", "-0.19"],
              {
                setMenu: { name: "Lunch menu", price: decimal("14.00") },
                voided: true,
              },
            ),
          ],
          totals: figures("7.00", "0.27", "0.64", "0.37"),
        },
      ],
    };
    const rows = worksheetRows((await wrongSheet([block], "en")).sheet);
    expect(rows[0]).toEqual(["Wrong takeaway VAT rate — Bottle of house red, Magnum"]);
    expect(rows[4]).toEqual([
      "2026-4T",
      "2026-11-02",
      "T/1",
      "",
      "0.350",
      "7.00",
      "4%",
      "0.27",
      "21%",
      "0.64",
      "0.37",
    ]);
    expect(rows[5]).toEqual([
      "2026-4T",
      "2026-11-03",
      "T/2",
      "",
      "1.000",
      "2.28",
      "10%",
      "0.21",
      "21%",
      "0.40",
      "0.19",
      "Share of Lunch menu (set menu 14.00)",
    ]);
    expect(rows[6]![11]).toBe("Invoice voided");
    expect(rows[7]![11]).toBe("Invoice voided. Share of Lunch menu (set menu 14.00)");
    expect(rows[8]![1]).toBe("4 lines");
  });

  it("lists a check-by-hand row with its identifying cells and no figures, out of the totals", async () => {
    const block: WrongVatRateBlock = {
      ...PICTURE,
      periods: [
        {
          period: "2026-4T",
          lines: [
            {
              period: "2026-4T",
              mealDay: "2026-11-03",
              invoice: { seriesCode: "T", number: 2 },
              corrects: null,
              quantity: decimal("1.000"),
              rateCharged: null,
              priceCharged: null,
              vatCharged: null,
              vatAtRightRate: null,
              difference: null,
              setMenu: { name: "Lunch menu", price: null },
              checkByHand: true,
            },
            {
              period: "2026-4T",
              mealDay: "2026-11-03",
              invoice: { seriesCode: "R", number: 4 },
              corrects: { seriesCode: "T", number: 2 },
              quantity: decimal("-1.000"),
              rateCharged: decimal("10.00"),
              priceCharged: null,
              vatCharged: null,
              vatAtRightRate: null,
              difference: null,
              setMenu: { name: "Lunch menu", price: decimal("14.00") },
              checkByHand: true,
            },
            {
              period: "2026-4T",
              mealDay: "2026-11-03",
              invoice: { seriesCode: "T", number: 2 },
              corrects: null,
              quantity: decimal("-1.000"),
              rateCharged: null,
              priceCharged: null,
              vatCharged: null,
              vatAtRightRate: null,
              difference: null,
              setMenu: { name: "Lunch menu", price: null },
              checkByHand: true,
              voided: true,
            },
          ],
          totals: figures("0.00", "0.00", "0.00", "0.00"),
        },
      ],
    };
    const rows = worksheetRows((await wrongSheet([block], "en")).sheet);
    expect(rows[4]).toEqual([
      "2026-4T",
      "2026-11-03",
      "T/2",
      "",
      "1.000",
      "",
      "",
      "",
      "21%",
      "",
      "",
      "Check by hand: share of Lunch menu",
    ]);
    expect(rows[5]).toEqual([
      "2026-4T",
      "2026-11-03",
      "R/4",
      "T/2",
      "-1.000",
      "",
      "10%",
      "",
      "21%",
      "",
      "",
      "Check by hand: share of Lunch menu (set menu 14.00)",
    ]);
    expect(rows[6]![11]).toBe("Invoice voided. Check by hand: share of Lunch menu");
    expect(rows[7]).toEqual([
      "2026-4T",
      "3 lines",
      "",
      "",
      "",
      "0.00",
      "",
      "0.00",
      "",
      "0.00",
      "0.00",
    ]);
  });
});

describe("a Wrong VAT rates block with no lines", () => {
  it("says no takeaway sale was charged another rate, in place of the short or overpaid sentence and the table", async () => {
    const empty: WrongVatRateBlock = {
      ...PICTURE,
      ratesCharged: [],
      periods: [],
      found: [],
      totals: figures("0.00", "0.00", "0.00", "0.00"),
    };
    expect(worksheetRows((await wrongSheet([empty], "en")).sheet)).toEqual([
      ["Wrong takeaway VAT rate — Bottle of house red"],
      [
        "Should have been 21% from 15 Sep 2026. Recorded 29 Nov 2026 by Ana Garcia; the product&apos;s rate was set to 21% from 29 Nov.",
      ],
      ["No takeaway sales were charged another rate on these days"],
    ]);
  });
});

describe("the Wrong VAT rates sheet of the corrections workbook", () => {
  it.each([
    ["en", "No wrong VAT rates recorded in this period"],
    ["es", CORRECTIONS_REPORT_WORDS.es.wrongNothing],
  ] as const)(
    "is the fourth sheet and says when nothing was recorded (%s)",
    async (language, nothing) => {
      const { workbook, wrong } = await sheets(LATE, language);
      expect(workbook).toMatch(
        new RegExp(
          `<sheet name="${CORRECTIONS_REPORT_WORDS[language].freeSheet}"[^>]*/><sheet name="${CORRECTIONS_REPORT_WORDS[language].wrongSheet}"`,
        ),
      );
      expect(worksheetRows(wrong)).toEqual([[nothing]]);
    },
  );

  it("lists under a correction recorded earlier only what was found since, headed so, with a month's heading on a monthly sheet", async () => {
    const earlier: WrongVatRateBlock = {
      ...PICTURE,
      periods: [],
      found: [
        {
          period: "2026-12",
          lines: [
            line(
              "2026-12",
              "2026-11-07",
              ["R", 20],
              "-2.000",
              ["-16.00", "-1.45", "-2.78", "-1.33"],
              {
                corrects: { seriesCode: "T", number: 587 },
              },
            ),
          ],
          totals: figures("-16.00", "-1.45", "-2.78", "-1.33"),
        },
      ],
    };
    const { wrong } = await sheets(
      { ...LATE, madeIn: "2026-12" },
      "en",
      [],
      [PICTURE, earlier],
      "month",
    );
    const rows = worksheetRows(wrong);
    expect(rows.slice(0, 12)).toEqual(
      worksheetRows((await wrongSheet([PICTURE], "en")).sheet).map((cells, index) =>
        index === 3 ? ["Month", ...cells.slice(1)] : cells,
      ),
    );
    expect(rows.slice(12)).toEqual([
      [],
      ["Wrong takeaway VAT rate — Bottle of house red"],
      rows[1],
      rows[2],
      ["Found since it was recorded"],
      ["Month", ...rows[3]!.slice(1)],
      [
        "2026-12",
        "2026-11-07",
        "R/20",
        "T/587",
        "-2.000",
        "-16.00",
        "10%",
        "-1.45",
        "21%",
        "-2.78",
        "-1.33",
      ],
      ["2026-12", "1 line", "", "", "", "-16.00", "", "-1.45", "", "-2.78", "-1.33"],
    ]);
  });
});
