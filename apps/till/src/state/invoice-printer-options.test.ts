import { afterEach, expect, it } from "vitest";
import { setLocale } from "../i18n/t.js";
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

it.each([
  [
    "en-GB",
    [
      ["a4", "Office", "A4", "A4 printers", "This device's invoice printer"],
      ["bar", "Bar", "receipt paper", "Receipt printers", "This device's receipt printer"],
      ["patio", "Patio", "receipt paper", "Receipt printers", undefined],
    ],
  ],
  [
    "es-ES",
    [
      ["a4", "Office", "A4", "Impresoras A4", "La impresora de facturas de este dispositivo"],
      [
        "bar",
        "Bar",
        "papel de ticket",
        "Impresoras de tickets",
        "La impresora de tickets de este dispositivo",
      ],
      ["patio", "Patio", "papel de ticket", "Impresoras de tickets", undefined],
    ],
  ],
])("names each printer plainly, with its paper in grey open and closed (%s)", (locale, rows) => {
  setLocale(locale);
  const listed = invoicePrinterOptions(options);
  expect(
    listed.map((row) => [row.value, row.label, row.trailing, row.group, row.description]),
  ).toEqual(rows);
  expect(listed.every((row) => row.valueLabel === undefined)).toBe(true);
});
