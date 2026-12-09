import { afterEach, expect, it } from "vitest";
import { printerDetailWords } from "@waitron/ui/src/i18n/printer-detail.js";
import { setLocale, t } from "../i18n/t.js";
import { invoicePrinterOptions } from "./invoice-printer-options.js";

afterEach(() => setLocale("en-GB"));

const options = {
  printers: [
    { id: "office", name: "Office", kind: "a4" as const, own: "invoice" as const },
    { id: "bar", name: "Bar", kind: "receipt" as const, own: "receipt" as const },
    { id: "patio", name: "Patio", kind: "receipt" as const, own: null },
  ],
  emailAvailable: false,
  emailNeedsReceiptContact: false,
};

const english = [
  ["a4", "Office", "A4", "A4 printers", "This device's invoice printer"],
  ["bar", "Bar", "receipt paper", "Receipt printers", "This device's receipt printer"],
  ["patio", "Patio", "receipt paper", "Receipt printers", undefined],
];

/** The rows in `locale`, each word read from where the till and the shared piece keep it. */
function translated(locale: string) {
  const a4 = t("invoice.printers_a4", locale);
  const receipts = t("invoice.printers_receipt", locale);
  const paper = printerDetailWords(locale).receipt;
  return [
    ["a4", "Office", "A4", a4, t("invoice.own_printer", locale)],
    ["bar", "Bar", paper, receipts, t("invoice.own_receipt_printer", locale)],
    ["patio", "Patio", paper, receipts, undefined],
  ];
}

it.each([
  ["en-GB", english],
  ["es-ES", translated("es-ES")],
])("names each printer plainly, with its paper in grey open and closed (%s)", (locale, rows) => {
  setLocale(locale);
  const listed = invoicePrinterOptions(options);
  expect(
    listed.map((row) => [row.value, row.label, row.trailing, row.group, row.description]),
  ).toEqual(rows);
  expect(listed.every((row) => row.valueLabel === undefined)).toBe(true);
});

it("reads the Spanish words from the keys the English comes from, and they are Spanish", () => {
  expect(translated("en-GB")).toEqual(english);
  const spanish = translated("es-ES").flat();
  expect(english.flat().filter((word, index) => word !== spanish[index])).toEqual([
    "A4 printers",
    "This device's invoice printer",
    "receipt paper",
    "Receipt printers",
    "This device's receipt printer",
    "receipt paper",
    "Receipt printers",
  ]);
});
