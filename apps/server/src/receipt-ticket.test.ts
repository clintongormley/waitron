import { qrModules } from "@waitron/shared/src/qr.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { joinCustomerPresentationText } from "@waitron/menu";
import {
  FEED_BEFORE_CUT,
  LOGO_MAX_HEIGHT_DOTS,
  drawTextBand,
  esc,
  safeWidthDots,
  textGrid,
  withQuietZone,
  type EscSetting,
  type MonoRaster,
} from "@waitron/printing";
import { compareDecimal, decimal, resolveSnapshotText, sumDecimals } from "@waitron/shared";
import { describe, expect, it } from "vitest";

import { drawReceipt, formatReceipt } from "./receipt-ticket.js";
import type { ReceiptIssuer, ReceiptTrim } from "./receipt-ticket.js";
import { formatAmount, formatVatRate } from "./receipt-money.js";
import {
  bytesInclude,
  decodeTicket,
  printedCommands,
  printedLines,
  withoutRules,
} from "./testing/decode-ticket.js";
import { buildReceiptDocument, type ReceiptDocumentInput } from "./receipt-document.js";
import { FULL_INVOICE_FIXTURE } from "./testing/full-invoice-fixture.js";
type TillSaleResult = ReceiptDocumentInput["result"];

// `formatReceipt` is pure, so these are unit tests. `printedLines` and `decodeTicket` read the text
// back from the images each line is drawn as; `printedCommands` lists the commands themselves.
//
// The printed paper is a simplified invoice, a legal document: the completeness test pins that it
// carries every mandated art. 7.1 / arts. 20-21 element, never fewer than the on-screen receipt.

/** GS V 0 (full cut) — the final three bytes of every ticket (`escpos.ts` / `escpos.test.ts`). */
const CUT_BYTES = [0x1d, 0x56, 0x00];
/** ESC d n — the shared feed before every cut (`FEED_BEFORE_CUT`), so the tear-off clears the head. */
const FEED_THEN_CUT = [0x1b, 0x64, FEED_BEFORE_CUT, ...CUT_BYTES];

/** The receipt's commands from the first image that is not a drawn line of text: its QR code. */
function fromQr(bytes: Uint8Array): ReturnType<typeof printedCommands> {
  const commands = printedCommands(bytes);
  return commands.slice(commands.findIndex((c) => c.name === "GS v 0" && c.text === undefined));
}

const PRINTER_80: EscSetting = {
  paperWidth: "80mm",
  resolution: "180dpi",
};
const PRINTER_58: EscSetting = {
  paperWidth: "58mm",
  resolution: "180dpi",
};

/**
 * A realistic filed sale: multi-line, two VAT rates, a non-empty cotejo `qr`. The figures are exact
 * and self-consistent — Σ(line.gross) === total, Σ(base + tax) === total, and total + change === the
 * cash tendered — so every printed amount can be asserted by its digit portion.
 */
const FILED_WITHOUT_TEXT: TillSaleResult = {
  locale: "es-ES",
  orderLabel: "Mesa 6",
  orderNumber: 41,
  invoiceNumber: "A/1",
  issuedAt: "2026-08-17T12:34:00.000Z",
  total: "20.90",
  vatBreakdown: [
    { rate: "21", base: "10.00", tax: "2.10" },
    { rate: "10", base: "8.00", tax: "0.80" },
  ],
  lines: [
    {
      descriptions: { "es-ES": "Menú del día", "en-GB": "Set menu" },
      quantity: "1",
      gross: "12.10",
    },
    {
      descriptions: { "es-ES": "Agua mineral", "en-GB": "Mineral water" },
      quantity: "2",
      gross: "8.80",
      unitPriceGross: "4.40",
    },
  ],
  tender: { method: "cash", change: "9.10" },
  qr: "https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=B12345678&numserie=A%2F1&fecha=17-08-2026&importe=20.90",
};

const FILED_SALE: TillSaleResult = {
  ...FILED_WITHOUT_TEXT,
  qrText: { caption: "QR tributario:", legend: "VERI*FACTU" },
};

/** The same sale from a regime that minted no verification link and supplies no words for one. */
const NO_QR_SALE: TillSaleResult = { ...FILED_WITHOUT_TEXT, qr: "" };

const ISSUER: ReceiptIssuer = { venueName: "Charcutería La Buena", nif: "B12345678" };
const TRIM: ReceiptTrim = {
  headerSubtitle: "Calle Mayor 1, Madrid",
  footerMessage: "¡Gracias por su visita!",
};

describe("saved F1 issue offset", () => {
  it.each([
    [120, "15 Oct 2026, 01:30"],
    [0, "14 Oct 2026, 23:30"],
  ])("prints the recorded F2 issue offset %s", (offset, want) => {
    const input = {
      result: {
        ...FILED_SALE,
        invoiceType: "F2" as const,
        issuedAt: "2026-10-14T23:30:00.000Z",
        issuedOffsetMinutes: offset,
      },
      issuer: ISSUER,
      receipt: {},
      invoiceLocale: "en-GB",
      printer: PRINTER_80,
    };
    expect(printedLines(formatReceipt(input)).join(" ").replace(/\s+/g, " ")).toContain(want);
  });

  it.each(
    [PRINTER_58, PRINTER_80].flatMap((printer) =>
      [false, true].flatMap((duplicate) =>
        [
          { offset: 60, want: "1 mar 2026, 00:05" },
          { offset: 0, want: "28 feb 2026, 23:05" },
          { offset: -480, want: "28 feb 2026, 15:05" },
        ].map((clock) => ({ printer, duplicate, ...clock })),
      ),
    ),
  )(
    "prints saved issue offset $offset on $printer.paperWidth, duplicate=$duplicate",
    ({ printer, duplicate, offset, want }) => {
      const lines = drawn(
        formatReceipt({
          result: {
            ...FILED_SALE,
            invoiceType: "F1",
            issuedAt: "2026-02-28T23:05:00.000Z",
            issuedOffsetMinutes: offset,
          },
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: "es-ES",
          printer,
          duplicate,
        }),
      );
      const at = lines.findIndex((line) => /^Mesa 6 +Pedido 41$/u.test(line));
      expect(at).toBeGreaterThanOrEqual(0);
      expect(lines[at + 1]).toMatch(/^FACTURA +A\/1$/u);
      expect(lines[at + 2]).toMatch(new RegExp(`^Fecha +${want}$`, "u"));
    },
  );
});

describe("receipt dates", () => {
  it.each(
    [PRINTER_58, PRINTER_80].flatMap((printer) =>
      [false, true].flatMap((duplicate) =>
        [
          ["es-ES", "1 mar 2026, 00:05"],
          ["ca-ES", "1 de març 2026, 00:05"],
          ["gl-ES", "1 de mar. de 2026, 00:05"],
          ["eu-ES", "2026(e)ko mar. 1(a) (00:05)"],
          ["en-GB", "1 Mar 2026, 00:05"],
        ].map(([locale, date]) => ({ printer, duplicate, locale: locale!, date: date! })),
      ),
    ),
  )(
    "prints an F1's heading and whole date row in $locale on $printer.paperWidth, duplicate=$duplicate",
    ({ printer, duplicate, locale, date }) => {
      const lines = drawn(
        formatReceipt({
          result: {
            ...FILED_SALE,
            invoiceType: "F1",
            issuedAt: "2026-03-01T00:05:00.000+01:00",
            issuedOffsetMinutes: 60,
          },
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: locale,
          printer,
          duplicate,
        }),
      );
      const content = lines.join(" ").replace(/\s+/g, " ");
      const labels = receiptLabelsFor(locale);
      expect(content).toContain(`${labels.invoiceHeading} A/1`);
      expect(content).toContain(`${labels.date} ${date}`);
    },
  );

  it.each([undefined, "F1", "F2"] as const)("prints only the issue date for %s", (invoiceType) => {
    const lines = drawn(
      formatReceipt({
        result: { ...FILED_SALE, invoiceType },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    expect(lines.join("\n")).not.toContain("Fecha de operación");
    const at = lines.findIndex((line) => /^Mesa 6 +Pedido 41$/u.test(line));
    expect(at).toBeGreaterThanOrEqual(0);
    expect(
      lines
        .slice(at + 1, at + 3)
        .join(" ")
        .replace(/ +/gu, " "),
    ).toContain(invoiceType === "F1" ? "Fecha 17 ago 2026" : "17/08/2026");
  });
});

it.each(
  [PRINTER_58, PRINTER_80].flatMap((printer) =>
    [
      ["es-ES", "IVA incluido", "Descuento"],
      ["ca-ES", "IVA inclòs", "Descompte"],
      ["gl-ES", "IVE incluído", "Desconto"],
      ["eu-ES", "BEZa barne", "Deskontua"],
      ["en-GB", "VAT included", "Discount"],
    ].map(([locale, included, discount]) => ({
      printer,
      locale: locale!,
      included: included!,
      discount: discount!,
    })),
  ),
)(
  "prints F1 reductions before VAT, at their rate, on $printer.paperWidth in $locale",
  ({ printer, locale, included, discount }) => {
    const invoice = {
      ...FILED_SALE,
      total: "10.30",
      vatBreakdown: [{ rate: "21.00", base: "8.51", tax: "1.79" }],
      lines: [
        {
          descriptions: { "es-ES": "Plato", en: "Plato" },
          quantity: "1",
          gross: "10.30",
          listGross: "12.00",
          listUnitPriceGross: "12.00",
          net: {
            unitPrice: "8.51",
            priceQuantity: "1.000",
            base: "8.51",
            rate: "21.00",
            tax: "1.79",
          },
          adjustments: [{ kind: "discount" as const, percentBp: 1000, amount: "1.20" }],
        },
        {
          descriptions: { "es-ES": "Extra", en: "Extra" },
          quantity: "1",
          gross: "0.00",
          listGross: "1.10",
          listUnitPriceGross: "1.10",
          parentLineNo: 1,
          net: {
            unitPrice: "0.00",
            priceQuantity: "1.000",
            base: "0.00",
            rate: "10.00",
            tax: "0.00",
          },
          adjustments: [{ kind: "comp" as const, amount: "1.10" }],
        },
      ],
      billAdjustments: [{ kind: "discount" as const, amount: "0.50" }],
    };
    const renderLines = (invoiceType: "F1" | "F2") =>
      drawn(
        formatReceipt({
          result: { ...invoice, invoiceType },
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: locale,
          printer,
        }),
      ).map((line) => line.trim().replace(/\s+/g, " "));
    const fullLines = renderLines("F1");
    const full = fullLines.join(" ");
    // Before VAT: the dish's list price 12,00 at 21% is 9,92; its own 10% and the
    // bill's 0,50 come to one row down to the filed base 8,51; the comped extra's 1,10 at 10% is
    // 1,00, taken off in full.
    const figure = (value: string) => (locale === "en-GB" ? value : value.replace(".", ","));
    const rate = (value: string) =>
      locale === "en-GB" ? `${value}%` : locale === "eu-ES" ? `% ${value}` : `${value} %`;
    expect(full).not.toContain(`(${included})`);
    expect(full).toContain(`1 Plato ${figure("9.92")} ${figure("9.92")} ${rate("21")}`);
    expect(full).toContain(`1 Extra ${figure("1.00")} ${figure("1.00")} ${rate("10")}`);
    expect(full).toContain(`${discount} -${figure("1.41")} ${rate("21")}`);
    const comp = `${discount} ${rate("100")} -${figure("1.00")} ${rate("10")}`;
    if (locale === "eu-ES" && printer.paperWidth === "80mm") expect(fullLines).toContain(comp);
    else expect(full).toContain(comp);
    expect(full).toMatch(/10[,.]?0? ?%|% 10/);
    expect(renderLines("F2").join(" ")).not.toContain(`(${included})`);
  },
);

it.each([PRINTER_58, PRINTER_80])(
  "prints each F1 dish's and extra's VAT rate in its row, and the VAT per rate, on $paperWidth",
  (printer) => {
    const content = drawn(
      formatReceipt({
        result: {
          ...FILED_SALE,
          invoiceType: "F1",
          lines: [
            {
              descriptions: { "es-ES": "Plato" },
              quantity: "1",
              gross: "12.10",
              net: {
                unitPrice: "10.00",
                priceQuantity: "1.000",
                base: "10.00",
                rate: "21.00",
                tax: "2.10",
              },
            },
            {
              descriptions: { "es-ES": "Extra" },
              quantity: "2",
              gross: "8.80",
              parentLineNo: 1,
              net: {
                unitPrice: "4.00",
                priceQuantity: "1.000",
                base: "8.00",
                rate: "10.00",
                tax: "0.80",
              },
            },
          ],
        },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer,
      }),
    )
      .join(" ")
      .replace(/\s+/g, " ");
    const table = content.slice(content.indexOf("Plato") - 2, content.indexOf("Precios sin IVA"));
    expect(table).toContain("1 Plato 10,00 10,00 21 %");
    expect(table).toContain("2 Extra 4,00 8,00 10 %");
    const totals = content.slice(content.indexOf("Precios sin IVA"), content.indexOf("TOTAL"));
    expect(totals).toContain("Base imponible 21 % 10,00 € IVA 21 % 2,10 €");
    expect(totals).toContain("Base imponible 10 % 8,00 € IVA 10 % 0,80 €");
  },
);

it("keeps the F2 gross layout even when net facts are present", () => {
  const lines = drawn(
    formatReceipt({
      result: {
        ...FILED_SALE,
        invoiceType: "F2",
        lines: [
          {
            ...FILED_SALE.lines[0]!,
            net: { unitPrice: "10.00", priceQuantity: "1.000", base: "10.00", rate: "21.00" },
          },
        ],
      },
      issuer: ISSUER,
      receipt: {},
      invoiceLocale: "es-ES",
      printer: PRINTER_58,
    }),
  ).join(" ");
  expect(lines).toContain("12,10");
  expect(lines).not.toContain("FACTURA");
  expect(lines).not.toContain("Precios sin IVA");
});

it.each([
  ["es-ES", "FACTURA A/1", "Precios sin IVA"],
  ["ca-ES", "FACTURA A/1", "Preus sense IVA"],
  ["gl-ES", "FACTURA A/1", "Prezos sen IVE"],
  ["eu-ES", "FAKTURA A/1", "Prezioak BEZik gabe"],
])(
  "labels F1 net lines in %s and prints a sub-unit price with no quantity after it",
  (locale, title, priceLabel) => {
    const lines = drawn(
      formatReceipt({
        result: {
          ...FILED_SALE,
          invoiceType: "F1",
          lines: [
            {
              descriptions: { [locale]: "Jamón" },
              quantity: "0.32",
              gross: "8.80",
              unitName: { es: "kg" },
              net: { unitPrice: "2.50", priceQuantity: "0.100", base: "8.00", rate: "10.00" },
            },
          ],
        },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: locale,
        printer: PRINTER_58,
      }),
    )
      .join(" ")
      .replace(/\s+/g, " ");
    expect(lines).toContain(title);
    expect(lines).toContain(priceLabel);
    // 0.32 kg is 3.2 portions of 0.100 kg, not whole, so the row keeps the quantity and unit and
    // prints the price alone.
    expect(lines).toContain("0,32 kg Jamón 2,50 8,00");
    expect(lines).not.toContain("/ 0.1");
    expect(lines).not.toContain(" / ");
    expect(lines).toContain("8,00");
  },
);

it("prints the filed combined quantity for an F1 extra rather than its per-dish count", () => {
  const lines = drawn(
    formatReceipt({
      result: {
        ...FILED_SALE,
        invoiceType: "F1",
        lines: [
          {
            descriptions: { "es-ES": "Plato" },
            quantity: "2",
            gross: "12.10",
            net: { unitPrice: "5.00", priceQuantity: "1.000", base: "10.00", rate: "21.00" },
          },
          {
            descriptions: { "es-ES": "Extra" },
            quantity: "4",
            gross: "8.80",
            parentLineNo: 1,
            net: { unitPrice: "2.00", priceQuantity: "1.000", base: "8.00", rate: "10.00" },
          },
        ],
      },
      issuer: ISSUER,
      receipt: {},
      invoiceLocale: "es-ES",
      printer: PRINTER_58,
    }),
  )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  expect(lines).toContain("4 Extra 2,00 8,00 10 %");
  expect(lines).not.toContain(" / ");
  expect(lines).not.toContain("2 Extra");
});

it.each([PRINTER_58, PRINTER_80])(
  "prints distinct F1 net prices and a weighed quantity on $paperWidth",
  (printer) => {
    const result: TillSaleResult = {
      ...FILED_SALE,
      invoiceType: "F1",
      lines: [
        {
          descriptions: { "es-ES": "Plato", "en-GB": "Dish" },
          quantity: "1",
          gross: "12.10",
          net: { unitPrice: "10.00", priceQuantity: "1.000", base: "10.00", rate: "21.00" },
        },
        {
          descriptions: { "es-ES": "Jamón", "en-GB": "Ham" },
          quantity: "0.32",
          unitName: { es: "kg" },
          gross: "8.80",
          net: { unitPrice: "25.00", priceQuantity: "1.000", base: "8.00", rate: "10.00" },
        },
      ],
    };
    for (const invoiceLocale of ["es-ES", "en-GB"]) {
      const lines = drawn(
        formatReceipt({ result, issuer: ISSUER, receipt: {}, invoiceLocale, printer }),
      );
      const content = lines.join(" ").replace(/\s+/g, " ").trim();
      expect(content).toContain(`${receiptLabelsFor(invoiceLocale).invoiceHeading} A/1`);
      const spanish = invoiceLocale === "es-ES";
      expect(content).toContain(spanish ? "1 Plato 10,00 10,00 21 %" : "1 Dish 10.00 10.00 21%");
      expect(content).toContain(
        spanish ? "0,32 kg Jamón 25,00 8,00 10 %" : "0.32 kg Ham 25.00 8.00 10%",
      );
      const hamStart = content.indexOf(spanish ? "Jamón" : "Ham");
      const hamEnd = content.indexOf(
        `${receiptLabelsFor(invoiceLocale).taxableBase} ${spanish ? "21 %" : "21%"}`,
        hamStart,
      );
      expect(hamStart).toBeGreaterThan(-1);
      expect(hamEnd).toBeGreaterThan(hamStart);
      expect(content.slice(hamEnd)).toContain(
        `${receiptLabelsFor(invoiceLocale).taxableBase} ${spanish ? "10 % 8,00 €" : "10% €8.00"}`,
      );
      expect(content).not.toContain(invoiceLocale === "es-ES" ? "8,80" : "8.80");
      const tableAt = lines.findIndex((line) => /Uds Concepto|Units Item/u.test(line));
      const tableEnd = lines.indexOf(rule(printer), tableAt);
      expect(lines.slice(tableAt, tableEnd)).toEqual(
        printer.paperWidth === "58mm"
          ? spanish
            ? [
                "    Uds Concepto",
                "           Precio Importe  IVA",
                "      1 Plato",
                "            10,00   10,00 21 %",
                "0,32 kg Jamón",
                "            25,00    8,00 10 %",
                "    Precios sin IVA",
              ]
            : [
                "  Units Item",
                "              Price Amount VAT",
                "      1 Dish",
                "              10.00  10.00 21%",
                "0.32 kg Ham",
                "              25.00   8.00 10%",
                "    Prices exclude VAT",
              ]
          : spanish
            ? [
                "    Uds Concepto       Precio Importe  IVA",
                "      1 Plato           10,00   10,00 21 %",
                "0,32 kg Jamón           25,00    8,00 10 %",
                "    Precios sin IVA",
              ]
            : [
                "  Units Item              Price Amount VAT",
                "      1 Dish              10.00  10.00 21%",
                "0.32 kg Ham               25.00   8.00 10%",
                "    Prices exclude VAT",
              ],
      );
    }
  },
);

it.each([PRINTER_58, PRINTER_80])(
  "prints the current thermal address separately from filed F1 domicile on $paperWidth",
  (printer) => {
    for (const invoiceLocale of ["es-ES", "en-GB"]) {
      for (const duplicate of [false, true]) {
        for (const { invoiceType, domicile, showVenueAddress } of [
          { invoiceType: "F1", domicile: "Calle Fiscal 27", showVenueAddress: true },
          { invoiceType: "F1", domicile: undefined, showVenueAddress: true },
          { invoiceType: "F2", domicile: "Calle Fiscal 27", showVenueAddress: true },
          { invoiceType: "F2", domicile: undefined, showVenueAddress: true },
        ] as const) {
          const printed = drawn(
            formatReceipt({
              result: {
                ...FILED_SALE,
                invoiceType,
                issuer: { ...ISSUER, ...(domicile === undefined ? {} : { domicile }) },
              },
              issuer: { ...ISSUER, domicile: "Current Fiscal 99" },
              venueAddress: ["Location Street 45", "28001 Madrid"],
              receipt: { phone: "910000000", email: "venue@example.com" },
              invoiceLocale,
              printer,
              duplicate,
            }),
          ).join(" ");
          expect(printed.includes("Location Street 45")).toBe(showVenueAddress);
          expect(printed.includes("28001 Madrid")).toBe(showVenueAddress);
          expect(printed.replace(/\s+/g, " ").includes("Calle Fiscal 27")).toBe(
            invoiceType === "F1" && domicile !== undefined,
          );
          expect(printed).not.toContain("Current Fiscal 99");
          expect(printed).toContain("910000000");
          expect(printed).toContain("venue@example.com");
        }
      }
    }
  },
);

it.each([PRINTER_58, PRINTER_80])(
  "prints the filed F1 issuer domicile and recipient on $paperWidth with Spanish and English formats",
  (printer) => {
    const result: TillSaleResult = {
      ...FILED_SALE,
      invoiceType: "F1",
      invoiceNumber: "FF/1",
      issuer: {
        venueName: "Filed Issuer SL",
        nif: "B87654321",
        domicile: "Calle del domicilio fiscal original 27, Madrid",
      },
      recipient: {
        legalName: "Original Customer SL",
        taxId: "B11223344",
        address: "Avenida del cliente original 123, Madrid",
        countryCode: "ES",
      },
    };
    for (const invoiceLocale of ["es-ES", "en-GB"]) {
      const bytes = formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale,
        printer,
        duplicate: true,
      });
      const lines = drawn(bytes);
      const printed = lines.join(" ").replace(/\s+/g, " ");
      expect(printed).toContain("Filed Issuer SL");
      expect(printed).toContain("NIF: B87654321");
      expect(printed).toContain("Calle del domicilio fiscal original 27, Madrid");
      expect(printed).toContain("Original Customer SL");
      expect(printed).toContain("NIF: B11223344");
      expect(printed).toContain("Avenida del cliente original 123, Madrid");
      expect(printed).toContain("FF/1");
      expect(printed.indexOf("FF/1")).toBeLessThan(printed.indexOf("Original Customer SL"));
      expect(printed).toContain(receiptLabelsFor(invoiceLocale).duplicate);
      expect(printed).not.toContain(ISSUER.venueName);
      const domicileAt = lines.findIndex((line) => line.includes("Calle del domicilio fiscal"));
      expect(lines.slice(domicileAt, domicileAt + 2)).toEqual(
        printer.paperWidth === "58mm"
          ? ["  Calle del domicilio fiscal", "     original 27, Madrid"]
          : [" Calle del domicilio fiscal original 27,", "                  Madrid"],
      );
      const addressAt = lines.indexOf("NIF: B11223344") + 1;
      expect(lines.slice(addressAt, addressAt + (printer.paperWidth === "58mm" ? 2 : 1))).toEqual(
        printer.paperWidth === "58mm"
          ? ["Avenida del cliente original", "123, Madrid"]
          : ["Avenida del cliente original 123, Madrid"],
      );
      const commands = printedCommands(bytes);
      expect(commands.filter((c) => c.name === "GS v 0" && c.text === undefined)).toHaveLength(1);
      expect(commands.findIndex((c) => c.name === "GS v 0" && c.text === undefined)).toBeLessThan(
        commands.findIndex((c) => c.text?.includes("Filed Issuer SL")),
      );
    }
  },
);

it.each([PRINTER_58, PRINTER_80])(
  "prints a distinct enabled department trading name above the legal issuer on $paperWidth",
  (printer) => {
    const lines = drawn(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        receiptHeader: { tradingName: "Bar La Buena", printTradingName: true },
        invoiceLocale: "es-ES",
        printer,
      }),
    );
    expect(lines.slice(0, 2 + legal(printer).length)).toEqual([
      centred(printer, "Bar La Buena"),
      centred(printer, TRIM.headerSubtitle!),
      ...legal(printer),
    ]);
  },
);

it.each([
  { tradingName: "", printTradingName: true },
  { tradingName: ISSUER.venueName, printTradingName: true },
  { tradingName: ` ${ISSUER.venueName} `, printTradingName: true },
  { tradingName: "Bar La Buena", printTradingName: false },
])(
  "prints the legal issuer once when the trading name is $tradingName and enabled=$printTradingName",
  (receiptHeader) => {
    const lines = drawn(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        receiptHeader,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(lines.slice(0, 1 + legal(PRINTER_80).length)).toEqual([
      centred(PRINTER_80, TRIM.headerSubtitle!),
      ...legal(PRINTER_80),
    ]);
    expect(lines.filter((line) => line.includes(ISSUER.venueName))).toHaveLength(1);
  },
);

it.each([PRINTER_80, PRINTER_58])("draws section rules as solid lines ($paperWidth)", (printer) => {
  const { bytes, rules } = drawReceipt({
    result: FILED_SALE,
    issuer: ISSUER,
    receipt: TRIM,
    invoiceLocale: "es-ES",
    printer,
  });
  const pictures = printedCommands(bytes).filter((c) => c.name === "GS v 0");
  const solid = [...esc(printer).rule().bytes()];
  expect(rules.length).toBeGreaterThan(1);
  for (const index of rules) expect([...pictures[index]!.bytes]).toEqual(solid);
  expect(pictures.filter((p) => p.text === rule(printer))).toHaveLength(rules.length);
});

it("puts the QR legend immediately after the raster and a rule after it", () => {
  const bytes = formatReceipt({
    result: FILED_SALE,
    issuer: ISSUER,
    receipt: TRIM,
    invoiceLocale: "es-ES",
    printer: PRINTER_80,
  });
  const [qr, legend, ruled] = fromQr(bytes);
  expect(qr?.name).toBe("GS v 0");
  expect(legend?.text?.trimStart()).toBe("VERI*FACTU");
  expect(ruled?.text).toBe(rule(PRINTER_80));
});

it.each([PRINTER_80, PRINTER_58])(
  "prints «QR tributario:» centred on its own line immediately above the QR on $paperWidth",
  (printer) => {
    for (const invoiceLocale of ["es-ES", "en-GB"]) {
      const commands = printedCommands(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: TRIM,
          invoiceLocale,
          printer,
        }),
      );
      const qrAt = commands.findIndex((c) => c.name === "GS v 0" && c.text === undefined);
      const { columns } = textGrid(printer.paperWidth, printer.resolution);
      const label = "QR tributario:";
      expect(commands[qrAt - 1]?.text).toBe(
        `${" ".repeat(Math.floor((columns - label.length) / 2))}${label}`,
      );
    }
  },
);

it("prints neither the caption nor the legend when no QR is printed, even if the words are given", () => {
  const s = decodeTicket(
    formatReceipt({
      result: { ...FILED_SALE, qr: "" },
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    }),
  );
  expect(s).not.toContain("QR tributario");
  expect(s).not.toContain("VERI*FACTU");
});

it("prints the caption and the legend the sale carries, not words of its own", () => {
  const lines = drawn(
    formatReceipt({
      result: { ...FILED_SALE, qrText: { caption: "CAP-X", legend: "LEG-Y" } },
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    }),
  );
  expect(lines.slice(0, 4)).toEqual([
    centred(PRINTER_80, "CAP-X"),
    "<QR>",
    centred(PRINTER_80, "LEG-Y"),
    rule(PRINTER_80),
  ]);
  expect(lines.join("\n")).not.toContain("VERI*FACTU");
  expect(lines.join("\n")).not.toContain("QR tributario");
});

it.each([PRINTER_58, PRINTER_80])(
  "wraps a caption and a legend wider than the paper on $paperWidth, losing no word",
  (printer) => {
    const caption = "Alpha bravo charlie delta echo foxtrot golf hotel india juliet";
    const legend = "Kilo lima mike november oscar papa quebec romeo sierra tango";
    const lines = drawn(
      formatReceipt({
        result: { ...FILED_SALE, qrText: { caption, legend } },
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer,
      }),
    );
    const qrAt = lines.indexOf("<QR>");
    expect(lines.slice(0, lines.indexOf(rule(printer)))).toEqual(
      printer.paperWidth === "58mm"
        ? [
            "Alpha bravo charlie delta echo",
            "   foxtrot golf hotel india",
            "            juliet",
            "<QR>",
            "Kilo lima mike november oscar",
            "papa quebec romeo sierra tango",
          ]
        : [
            "  Alpha bravo charlie delta echo foxtrot",
            "         golf hotel india juliet",
            "<QR>",
            "Kilo lima mike november oscar papa quebec",
            "            romeo sierra tango",
          ],
    );
    const words = (from: string[]): string[] => from.join(" ").trim().split(/\s+/);
    expect(words(lines.slice(0, qrAt))).toEqual(caption.split(" "));
    const ruleAfterLegend = lines.indexOf(rule(printer), qrAt);
    expect(words(lines.slice(qrAt + 1, ruleAfterLegend))).toEqual(legend.split(" "));
    for (const line of [...lines.slice(0, qrAt), ...lines.slice(qrAt + 1, ruleAfterLegend)]) {
      expect(line).toBe(centred(printer, line.trim()));
    }
  },
);

it("prints a QR the regime gives no words for on its own, before the issuer", () => {
  const lines = drawn(
    formatReceipt({
      result: { ...FILED_WITHOUT_TEXT, qr: FILED_SALE.qr },
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    }),
  );
  expect(lines.slice(0, 3 + legal(PRINTER_80).length)).toEqual([
    "<QR>",
    rule(PRINTER_80),
    centred(PRINTER_80, TRIM.headerSubtitle!),
    ...legal(PRINTER_80),
  ]);
});

/** A centred line on `printer`'s paper, padded as the receipt pads it. */
function centred(printer: EscSetting, s: string): string {
  const { columns } = textGrid(printer.paperWidth, printer.resolution);
  return `${" ".repeat(Math.floor((columns - s.length) / 2))}${s}`;
}

/** The issuer's legal name and tax ID, each on its own centred line. */
function legal(printer: EscSetting): string[] {
  return [centred(printer, ISSUER.venueName), centred(printer, `NIF: ${ISSUER.nif}`)];
}

/** The ruled line that ends a section, across the paper. */
function rule(printer: EscSetting): string {
  return "-".repeat(textGrid(printer.paperWidth, printer.resolution).columns);
}

/** The receipt's images in order: each drawn line of text, and the QR code as `"<QR>"`. */
function drawn(bytes: Uint8Array): string[] {
  return printedCommands(bytes)
    .filter((c) => c.name === "GS v 0")
    .map((c) => c.text ?? "<QR>");
}

// AEAT's QR specification v0.5.0 §3: the QR goes at the start of the invoice, before the invoice's
// own content, with «QR tributario:» above it and VERI*FACTU directly under it.
describe("the QR comes first on an invoice that carries one", () => {
  it.each([PRINTER_58, PRINTER_80])(
    "prints the caption, the QR and the legend before the issuer on $paperWidth",
    (printer) => {
      const bytes = formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer,
      });
      expect(drawn(bytes).slice(0, 5 + legal(printer).length)).toEqual([
        centred(printer, "QR tributario:"),
        "<QR>",
        centred(printer, "VERI*FACTU"),
        rule(printer),
        centred(printer, TRIM.headerSubtitle!),
        ...legal(printer),
      ]);
    },
  );

  it("prints the Basque practice banner and the cash change on a 58 mm receipt", () => {
    const printed = printedLines(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "eu-ES",
        printer: PRINTER_58,
        simulated: true,
      }),
    ).map((line) => line.trim().replace(/ +/g, " "));
    expect(printed.filter((line) => line === "PROBA")).toHaveLength(2);
    expect(printed).toContain("Atzerakoak 9,10 €");
  });

  it("prints nothing of the QR block after the tender: a rule, then the footer", () => {
    const lines = printedLines(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    ).map((line) => line.trim().replace(/\s+/g, " "));
    const change = lines.indexOf("Cambio 9,10 €");
    expect(change).toBeGreaterThan(0);
    expect(lines.slice(change + 1)).toEqual([rule(PRINTER_80), TRIM.footerMessage!, ""]);
  });

  it("keeps the practice warning above the QR block on a simulated ticket, and at the tear-off end", () => {
    const lines = drawn(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
        simulated: true,
      }),
    );
    expect(lines.slice(0, 6 + legal(PRINTER_80).length)).toEqual([
      "DOCUMENTO DE PRUEBA",
      rule(PRINTER_80),
      centred(PRINTER_80, "QR tributario:"),
      "<QR>",
      centred(PRINTER_80, "VERI*FACTU"),
      rule(PRINTER_80),
      ...legal(PRINTER_80),
    ]);
    expect(lines.at(-1)).toBe("DOCUMENTO DE PRUEBA");
  });

  it("prints a sale with no QR subtitle-first, and no legend anywhere: the footer follows the tender", () => {
    const lines = drawn(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(lines[0]).toBe(centred(PRINTER_80, TRIM.headerSubtitle!));
    expect(lines.slice(1, 1 + legal(PRINTER_80).length)).toEqual(legal(PRINTER_80));
    const change = lines.findIndex((line) => line.startsWith("Cambio"));
    expect(change).toBeGreaterThan(0);
    expect(lines.slice(change + 1)).toEqual([
      rule(PRINTER_80),
      centred(PRINTER_80, TRIM.footerMessage!),
    ]);
    expect(lines.join("\n")).not.toContain("VERI*FACTU");
  });
});

/** A ticket's printed lines with each run of spaces closed up, so a row reads `caption amount`. */
function paymentLines(bytes: Uint8Array): string[] {
  return printedLines(bytes).map((line) => line.trim().replace(/\s+/g, " "));
}

/** A line's goods name as the receipt resolves it for an `es-ES` invoice. */
function lineName(line: TillSaleResult["lines"][number]): string {
  return resolveSnapshotText(line.descriptions, "es-ES", "es-ES");
}

describe("formatReceipt — the faithful, legally-complete customer receipt", () => {
  it.each([
    [PRINTER_58, 0x68, 0x01],
    [PRINTER_80, 0x00, 0x02],
  ] as const)(
    "anchors a $paperWidth print area to the left, as wide as the image each line is drawn to",
    (printer, widthLowByte, widthHighByte) => {
      const bytes = formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer,
      });
      expect([...bytes.slice(0, 10)]).toEqual([
        0x1b,
        0x40,
        0x1d,
        0x4c,
        0x00,
        0x00,
        0x1d,
        0x57,
        widthLowByte,
        widthHighByte,
      ]);
      const widthDots = widthLowByte + 256 * widthHighByte;
      const lines = printedCommands(bytes).filter((command) => command.text !== undefined);
      expect(lines.length).toBeGreaterThan(0);
      for (const line of lines) expect(line.widthDots).toBe(widthDots);
    },
  );
  it.each([
    PRINTER_80,
    PRINTER_58,
    { paperWidth: "80mm", resolution: "203dpi" } as const,
    { paperWidth: "58mm", resolution: "203dpi" } as const,
  ])(
    "selects no character table, sends no text and pulses no drawer ($paperWidth, $resolution)",
    (printer) => {
      const names = printedCommands(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: TRIM,
          invoiceLocale: "es-ES",
          printer,
        }),
      ).map((command) => command.name);
      for (const name of ["ESC t", "FS .", "ESC p", "DLE DC4", "text", "LF"])
        expect(names).not.toContain(name);
    },
  );
  it.each([PRINTER_80, PRINTER_58])(
    "centres the QR legend on $paperWidth and starts the body at the grid's first column",
    (printer) => {
      const bytes = formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer,
      });
      const lines = printedLines(bytes).filter(Boolean);
      const { columns } = textGrid(printer.paperWidth, printer.resolution);
      const legend = `${" ".repeat(Math.floor((columns - 10) / 2))}VERI*FACTU`;
      expect(lines).toContain(legend);
      for (const line of legal(printer)) expect(lines).toContain(line);
      expect(lines.some((line) => /^Mesa 6 +Pedido 41$/u.test(line))).toBe(true);
      expect(lines.at(-1)).toBe(centred(printer, TRIM.footerMessage!));
    },
  );
  it.each([PRINTER_80, PRINTER_58])(
    "reproduces every mandated art. 7.1 / arts. 20-21 element of a filed receipt on $paperWidth paper",
    (printer) => {
      const bytes = formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer,
      });
      const s = printedLines(bytes).join("\n");

      // Issuer identity — venue name + NIF (RD 1619/2012 art. 7.1.d).
      expect(s).toContain(ISSUER.venueName);
      expect(s).toContain(`NIF: ${ISSUER.nif}`);

      // Series and number (7.1.a).
      expect(s).toContain(FILED_SALE.invoiceNumber);

      // Issue date (7.1.b): no caption on a simplified receipt, so the day itself.
      expect(s).toContain(printer.paperWidth === "58mm" ? "17/08/2026" : "17 ago 2026");
      expect(s).toContain("2026");

      // Identification of the goods (7.1.e): one row per filed line, resolved in the invoice locale.
      for (const line of FILED_SALE.lines) expect(s).toContain(lineName(line));

      // Tax rates and taxable base per rate, plus the tax amount (allowed extra) (7.1.f).
      for (const v of FILED_SALE.vatBreakdown) {
        const comma = (value: string): string => value.replace(".", ",");
        expect(s).toMatch(new RegExp(` ${v.rate} % +${comma(v.base)} +${comma(v.tax)} `, "u"));
      }

      // Total amount (7.1.g).
      expect(s).toContain("TOTAL");

      // Allowed operational extras: cash tendered (= total + change) and change.
      expect(s).toContain("Efectivo");
      expect(s).toContain("Cambio");

      // AEAT's caption above the QR (its QR specification v0.5.0, §3).
      expect(s).toContain("QR tributario:");

      // The Veri*Factu legend — a FIXED legal string (Orden HAC/1177/2024 art. 20.1.b).
      expect(s).toContain("VERI*FACTU");

      expect(s).toContain("12,10"); // line 1 gross
      expect(s).toContain("8,80"); // line 2 gross
      expect(s).toContain("10,00");
      // Rate and amount on one line: a bare "2,10" would match inside line 1's "12,10".
      expect(s).toMatch(/21 % +10,00 +2,10 /u);
      expect(s).toContain("8,00");
      expect(s).toContain("0,80");
      expect(s).toContain("20,90"); // TOTAL
      expect(s).toContain("30,00"); // Efectivo = total + change
      expect(s).toContain("9,10"); // Cambio

      // The QR (arts. 20-21): the raster image of the sale's link, with its 4-square border, at 6 dots
      // per square (this 41-square link at 180 dpi) must appear verbatim in the receipt bytes.
      expect(
        bytesInclude(
          bytes,
          esc()
            .qrRaster(withQuietZone(qrModules(FILED_SALE.qr), 4), { moduleSize: 6 })
            .bytes(),
        ),
      ).toBe(true);
    },
  );

  it("emits the mandated elements in the art. 7.1 order", () => {
    const s = decodeTicket(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    const order = [
      "VERI*FACTU",
      TRIM.headerSubtitle!,
      ISSUER.venueName,
      `NIF: ${ISSUER.nif}`,
      FILED_SALE.invoiceNumber,
      "17 ago 2026",
      lineName(FILED_SALE.lines[0]!),
      "TOTAL",
      "A 21 %",
      "Efectivo",
      TRIM.footerMessage!,
    ];
    const positions = order.map((token) => s.indexOf(token));
    for (const p of positions) expect(p).toBeGreaterThanOrEqual(0);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
  });

  it("renders the non-fiscal header subtitle and footer message when present", () => {
    const s = decodeTicket(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(s).toContain(TRIM.headerSubtitle!);
    expect(s).toContain(TRIM.footerMessage!);
  });

  it("marks a simulated receipt as a practice transaction outside the fiscal core", () => {
    const s = decodeTicket(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
        simulated: true,
      }),
    );

    expect(s.match(/DOCUMENTO DE PRUEBA/g)).toHaveLength(2);
    expect(s).toContain("VERI*FACTU");
  });

  it("omits the header subtitle and footer message when the trim is empty, keeping the core", () => {
    const s = decodeTicket(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(s).not.toContain(TRIM.headerSubtitle!);
    expect(s).not.toContain(TRIM.footerMessage!);
    // The immutable art. 7.1 / legend core is never gated on the trim.
    expect(s).toContain("VERI*FACTU");
    expect(s).toContain("TOTAL");
    expect(s).toContain(`NIF: ${ISSUER.nif}`);
  });

  it("prints no QR command and no legend when the regime minted no QR", () => {
    const bytes = formatReceipt({
      result: NO_QR_SALE,
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    });
    // No QR image or native QR command is emitted (mirrors `qrSvg("") === ""` on the screen)...
    const commands = printedCommands(bytes);
    expect(commands.filter((c) => c.name === "GS v 0" && c.text === undefined)).toEqual([]);
    expect(commands.map((c) => c.name)).not.toContain("GS ( k");
    expect(decodeTicket(bytes)).not.toContain("VERI*FACTU");
  });

  it("resolves a line name to another description when the invoice locale is missing, and to empty for an empty map", () => {
    const result: TillSaleResult = {
      ...FILED_SALE,
      lines: [
        { descriptions: { "en-GB": "Fallback only" }, quantity: "1", gross: "1.00" },
        { descriptions: {}, quantity: "1", gross: "1.00" },
      ],
    };
    const s = decodeTicket(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    // The es-ES-less line degrades to its only description; the empty-map line prints nothing but
    // does not throw (a menu defect must never block the paper).
    expect(s).toContain("Fallback only");
    expect(s).toContain("VERI*FACTU");
  });

  it("prints the snapshotted localized unit beside an exact fractional quantity", () => {
    const result: TillSaleResult = {
      ...FILED_SALE,
      lines: [
        {
          descriptions: { "es-ES": "Jamón" },
          quantity: "0.375",
          gross: "4.50",
          // Keyed by a bare content-language code, as the dashboard writes it;
          // `resolveSnapshotText` answers either shape. See the multi-language case below.
          unitName: { es: "kg" },
          unitPrecision: 3,
        },
      ],
      total: "4.50",
    };
    const text = decodeTicket(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(text).toMatch(/Jamón 0,375 kg[^\n]*4,50/u);
  });

  it("prints a weighted extra's filed physical amount and frozen unit beneath its dish", () => {
    const result: TillSaleResult = {
      ...FILED_SALE,
      lines: [
        {
          descriptions: { "es-ES": "Tostada" },
          quantity: "1",
          gross: "2.00",
          parentLineNo: null,
        },
        {
          descriptions: { "es-ES": "Jamón" },
          quantity: "0.150",
          gross: "0.03",
          unitName: { es: "kg" },
          unitPrecision: 3,
          parentLineNo: 1,
        },
      ],
      total: "2.03",
    };

    const text = decodeTicket(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(text).toMatch(/Tostada[\s\S]*^ {2}Jamón 0,15 kg[^\n]*0,03/mu);
  });

  it.each([
    ["es-ES", /Pescado 0,35 kg[^\n]*9,10/u, /^ {2}Ensalada 1 rac[^\n]*2,00/mu],
    ["en-GB", /Fish 0\.35 kg[^\n]*9\.10/u, /^ {2}Salad 1 srv[^\n]*2\.00/mu],
  ])(
    "writes a weighed dish and a portioned extra with the %s decimal mark",
    (invoiceLocale, dish, extra) => {
      const result: TillSaleResult = {
        ...FILED_SALE,
        lines: [
          {
            descriptions: { "es-ES": "Pescado", "en-GB": "Fish" },
            quantity: "0.350",
            gross: "9.10",
            unitName: { es: "kg", en: "kg" },
            unitPrecision: 3,
            parentLineNo: null,
          },
          {
            descriptions: { "es-ES": "Ensalada", "en-GB": "Salad" },
            quantity: "1.000",
            gross: "2.00",
            unitName: { es: "rac", en: "srv" },
            unitPrecision: 2,
            parentLineNo: 1,
          },
        ],
        total: "11.10",
      };
      const text = decodeTicket(
        formatReceipt({ result, issuer: ISSUER, receipt: {}, invoiceLocale, printer: PRINTER_80 }),
      );
      expect(text).toMatch(dish);
      expect(text).toMatch(extra);
    },
  );

  it("prints the unit abbreviation of the invoice language, not whichever one is stored first", () => {
    // A unit's abbreviation map keeps bare content-language keys, never the invoice locales a line's
    // `descriptions` are keyed by, so the receipt must match the tag "es-ES" against the bare key
    // "es"; reading the first entry prints whichever language happens to come first. The first
    // line's pairs are `EACH_UNIT`'s (`packages/menu/src/units.ts`), which print a count
    // with no unit name, so a venue's own unit carries the check.
    const result: TillSaleResult = {
      ...FILED_SALE,
      lines: [
        {
          descriptions: { "es-ES": "Agua mineral" },
          quantity: "2",
          gross: "3.00",
          unitName: { ca: "u", en: "ea", es: "ud", eu: "u", gl: "u" },
          unitPrecision: 0,
        },
        {
          descriptions: { "es-ES": "Vino de la casa" },
          quantity: "3",
          gross: "6.00",
          unitName: { ca: "cop.", en: "gl.", es: "copa", eu: "kop.", gl: "cop." },
          unitPrecision: 0,
        },
      ],
      total: "9.00",
    };
    const text = decodeTicket(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(text).toMatch(/^ *Agua mineral × 2 /mu);
    expect(text).toMatch(/^ *Vino de la casa 3 copa /mu);
    expect(text).not.toMatch(/\b(ud|ea|u|gl\.|cop\.|kop\.)\s+(Agua|Vino)/u);
  });

  it.each([PRINTER_58, PRINTER_80])(
    "prints the count before an Each extra for one dish on $paperWidth",
    (printer) => {
      const result: TillSaleResult = {
        ...FILED_SALE,
        lines: [
          {
            descriptions: { "es-ES": "Tostada" },
            quantity: "1",
            gross: "2.00",
            parentLineNo: null,
          },
          {
            descriptions: { "es-ES": "Queso" },
            quantity: "3",
            gross: "1.50",
            parentLineNo: 1,
            unitName: { es: "pzas" },
            unitPrecision: 0,
            soldInEach: true,
          },
        ],
        total: "3.50",
      };
      const text = decodeTicket(
        formatReceipt({
          result,
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: "es-ES",
          printer,
        }),
      );
      expect(text).toMatch(/^ {2}Queso × 3 +1,50$/mu);
      expect(text).not.toContain("3 pzas");
    },
  );

  it("keeps an integral volume amount and its unit when the stored identity is not Each", () => {
    const result: TillSaleResult = {
      ...FILED_SALE,
      lines: [
        { descriptions: { "en-GB": "Tea" }, quantity: "1", gross: "2.00", parentLineNo: null },
        {
          descriptions: { "en-GB": "Milk" },
          quantity: "150",
          gross: "1.50",
          parentLineNo: 1,
          unitName: { en: "ml" },
          unitPrecision: 0,
        },
      ],
      total: "3.50",
    };
    const text = decodeTicket(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "en-GB",
        printer: PRINTER_80,
      }),
    );
    expect(text).toContain("Milk 150 ml");
    expect(text).not.toContain("Milk × 150");
  });

  it("groups modifier lines under their dish — dish at its price, options indented at their delta, and the lines reconcile with the filed breakdown", () => {
    // The dish is a PARENT line and each option a CHILD line pointing at it, each a filed sale
    // line. Σ(line.gross) === total and Σ(base + tax) === total: the receipt groups the filed lines
    // and never recomputes a fiscal figure.
    const withOptions: TillSaleResult = {
      locale: "es-ES",
      orderLabel: null,
      orderNumber: 1,
      invoiceNumber: "A/7",
      issuedAt: "2026-08-17T12:34:00.000Z",
      total: "10.50",
      vatBreakdown: [{ rate: "21", base: "8.67", tax: "1.83" }],
      lines: [
        {
          descriptions: { "es-ES": "Hamburguesa" },
          quantity: "1",
          gross: "10.00",
          parentLineNo: null,
        },
        // A PAID option (+0.50) and a FREE option (0.00), both children of the dish above (lineNo 1).
        { descriptions: { "es-ES": "Extra queso" }, quantity: "1", gross: "0.50", parentLineNo: 1 },
        { descriptions: { "es-ES": "Sin cebolla" }, quantity: "1", gross: "0.00", parentLineNo: 1 },
      ],
      tender: { method: "cash", change: "0.00" },
      qr: FILED_SALE.qr,
      qrText: FILED_SALE.qrText,
    };
    const s = decodeTicket(
      formatReceipt({
        result: withOptions,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );

    expect(s).toMatch(/Hamburguesa[^\n]*10,00/u);

    expect(s).toMatch(/\n {2,}Extra queso[^\n]*0,50/u);
    expect(s).toMatch(/\n {2,}Sin cebolla[^\n]*0,00/u);

    // The printed total, and the reconciliation the receipt must preserve: the filed lines (dish + both
    // options) sum to the total, and the filed breakdown (base + tax) sums to the same total.
    expect(s).toContain("10,50");
    const lineSum = sumDecimals(withOptions.lines.map((l) => decimal(l.gross)));
    expect(compareDecimal(lineSum, decimal(withOptions.total))).toBe(0);
    const desgloseSum = sumDecimals(
      withOptions.vatBreakdown.flatMap((v) => [decimal(v.base), decimal(v.tax)]),
    );
    expect(compareDecimal(desgloseSum, decimal(withOptions.total))).toBe(0);
  });

  it.each([
    {
      printer: PRINTER_58,
      wrapped: /^ {2}Salsa de pimientos asados y\n {2}cebolla caramelizada × 2\n {26}0,00$/mu,
    },
    {
      printer: PRINTER_80,
      wrapped: /^ {2}Salsa de pimientos asados y cebolla\n {2}caramelizada × 2 +0,00$/mu,
    },
  ])(
    "prints and wraps the combined extra count on $printer.paperWidth paper",
    ({ printer, wrapped }) => {
      const dish = {
        descriptions: { "es-ES": "Pollo asado con patatas" },
        quantity: "1",
        gross: "9.50",
      };
      const extras = (parentLineNo: number) => [
        {
          descriptions: { "es-ES": "Pimientos de Padrón" },
          quantity: "1",
          gross: "2.00",
          parentLineNo,
        },
        {
          descriptions: { "es-ES": "Salsa de pimientos asados y cebolla caramelizada" },
          quantity: "1",
          gross: "0.00",
          parentLineNo,
        },
      ];
      const text = decodeTicket(
        formatReceipt({
          result: {
            ...NO_QR_SALE,
            total: "23.00",
            vatBreakdown: [{ rate: "10.00", base: "20.91", tax: "2.09" }],
            lines: [dish, ...extras(1), dish, ...extras(4)],
          },
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: "es-ES",
          printer,
        }),
      );
      expect(text).toMatch(/^Pollo asado con patatas × 2\n? +19,00$/mu);
      expect(text).toMatch(/^ {2}Pimientos de Padrón × 2 +4,00$/mu);
      expect(text).toMatch(wrapped);
      expect(text).toMatch(/^TOTAL +23,00 €/mu);
    },
  );

  it("ends in the full-cut command", () => {
    const bytes = formatReceipt({
      result: FILED_SALE,
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    });
    expect([...bytes.slice(-FEED_THEN_CUT.length)]).toEqual(FEED_THEN_CUT);
  });

  it("prints a blank between the amount and the € sign", () => {
    // A no-break space is drawn exactly like a space, so the read-back cannot tell them apart and
    // this case passes with `formatMoney`'s rewrite deleted; `receipt-money.test.ts` is what fails.
    const s = decodeTicket(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(s).not.toMatch(/[\u00a0\u202f]/u);
    const idx = s.indexOf("20,90");
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(s[idx + "20,90".length]).toBe(" ");
  });

  it("names a contactless card and its authorisation on the ticket", () => {
    const bytes = formatReceipt({
      result: {
        ...FILED_SALE,
        tender: {
          method: "card",
          charged: "20.90",
          tip: "0.00",
          card: { scheme: "VISA", last4: "5838", entryMode: "contactless", authCode: "328600" },
          reference: null,
        },
      },
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    });
    const lines = paymentLines(bytes);
    expect(lines).toContain("Visa ****5838 (Sin contacto) 20,90 €");
    expect(lines[lines.indexOf("Visa ****5838 (Sin contacto) 20,90 €") + 1]).toBe(
      "Autorización 328600",
    );
    const s = decodeTicket(bytes);
    expect(s).not.toContain("Tarjeta");
    expect(s).not.toContain("VISA");
    expect(s).not.toContain("Efectivo");
  });

  it("names a chip card and its authorisation on the invoice", () => {
    const bytes = formatReceipt({
      result: {
        ...FILED_SALE,
        tender: {
          method: "card",
          charged: "20.90",
          tip: "0.00",
          card: { scheme: "MASTERCARD", last4: "4291", entryMode: "chip", authCode: "911234" },
          reference: null,
        },
      },
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    });
    const lines = paymentLines(bytes);
    expect(lines).toContain("Mastercard ****4291 (Chip) 20,90 €");
    expect(lines[lines.indexOf("Mastercard ****4291 (Chip) 20,90 €") + 1]).toBe(
      "Autorización 911234",
    );
    expect(decodeTicket(bytes)).not.toContain("MASTERCARD");
  });

  it("names a card of unknown type with the receipt's own word for card", () => {
    const bytes = formatReceipt({
      result: {
        ...FILED_SALE,
        tender: {
          method: "card",
          charged: "20.90",
          tip: "0.00",
          card: { scheme: "UNKNOWN", last4: "5838", entryMode: "chip", authCode: null },
          reference: null,
        },
      },
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    });
    expect(paymentLines(bytes)).toContain("Tarjeta ****5838 (Chip) 20,90 €");
    expect(decodeTicket(bytes)).not.toMatch(/unknown/i);
  });

  it("names a card whose entry mode is unknown without a bracket or authorisation", () => {
    const bytes = formatReceipt({
      result: {
        ...FILED_SALE,
        tender: {
          method: "card",
          charged: "20.90",
          tip: "0.00",
          card: { scheme: "VISA", last4: "5838", entryMode: "unknown", authCode: null },
          reference: null,
        },
      },
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    });
    expect(paymentLines(bytes)).toContain("Visa ****5838 20,90 €");
    const s = decodeTicket(bytes);
    expect(s).not.toContain("****5838 (");
    expect(s).not.toContain("VISA");
    expect(s).not.toContain("Autorización");
  });

  it("prints the tip and charged lines only when a tip rode on the card", () => {
    const s = decodeTicket(
      formatReceipt({
        result: {
          ...FILED_SALE,
          tender: {
            method: "card",
            charged: "21.40",
            tip: "0.50",
            card: { scheme: "VISA", last4: "5838", entryMode: "contactless", authCode: "328600" },
            reference: null,
          },
        },
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(s).toContain("Propina");
    expect(s).toContain("Cobrado");
  });

  it("omits the tip/charged lines when there is no tip", () => {
    const s = decodeTicket(
      formatReceipt({
        result: {
          ...FILED_SALE,
          tender: {
            method: "card",
            charged: "20.90",
            tip: "0.00",
            card: { scheme: "VISA", last4: "5838", entryMode: "unknown", authCode: null },
            reference: null,
          },
        },
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(s).not.toContain("Cobrado");
    expect(s).not.toContain("Propina");
  });

  it("prints Tarjeta alone when no card facts are known", () => {
    const s = decodeTicket(
      formatReceipt({
        result: {
          ...FILED_SALE,
          tender: { method: "card", charged: "20.90", tip: "0.00", reference: null },
        },
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(s).toContain("Tarjeta");
    expect(s).not.toContain("****");
  });

  it("prints a manual card reference when present", () => {
    const s = decodeTicket(
      formatReceipt({
        result: {
          ...FILED_SALE,
          tender: { method: "card", charged: "20.90", tip: "0.00", reference: "4471" },
        },
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(s).toContain("Ref. 4471");
  });

  it("still prints the cash block for a cash sale", () => {
    const s = decodeTicket(
      formatReceipt({
        result: { ...FILED_SALE, tender: { method: "cash", change: "9.10" } },
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(s).toContain("Efectivo");
    expect(s).toContain("Cambio");
  });
});

it("adds only the duplicate marker and preserves the order grouping and QR bytes", () => {
  const input = {
    result: FILED_SALE,
    issuer: ISSUER,
    receipt: TRIM,
    invoiceLocale: "es-ES",
    printer: PRINTER_80,
  };
  const original = formatReceipt(input);
  const duplicate = formatReceipt({ ...input, duplicate: true });
  expect(printedLines(original)).toContainEqual(expect.stringMatching(/^Mesa 6 +Pedido 41$/u));
  expect(decodeTicket(original)).not.toContain("DUPLICADO");
  const commands = printedCommands(duplicate);
  const marker = centred(PRINTER_80, "DUPLICADO");
  expect(commands.filter((c) => c.text === marker)).toHaveLength(1);
  expect(Buffer.concat(commands.filter((c) => c.text !== marker).map((c) => c.bytes))).toEqual(
    Buffer.from(original),
  );
  expect(decodeTicket(duplicate)).toContain("DUPLICADO");
});

it("prints an unpaid invoice without claiming a cash or card payment", () => {
  const text = decodeTicket(
    formatReceipt({
      result: { ...FILED_SALE, tender: { method: "unpaid" } },
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    }),
  );
  expect(text).toContain("TOTAL");
  for (const label of ["Efectivo", "Cambio", "Tarjeta", "Propina", "Cobrado", "Ref."])
    expect(text).not.toContain(label);
});

// Two answers on one dish: the first stores customer text, the second none. Every name differs, and
// each kitchen name differs again, so no assertion passes while the receipt reads the staff name
// where a customer name exists, or the kitchen name at all. Keyed by bare content-language codes,
// as `buildLineExtras` (`apps/server/src/modifier-selection.ts`) writes them, so the invoice tags
// asked for below are not keys: the assertions tell a locale resolve from an exact-key lookup.
const ANSWERED_DISH: TillSaleResult = {
  ...FILED_SALE,
  lines: [
    {
      ...FILED_SALE.lines[0]!,
      optionSnapshots: [
        {
          listName: { es: "Tamano personal" },
          listCustomerName: { es: "Tamano cliente", en: "Size guest" },
          listKitchenName: "Tamano cocina",
          labelName: { es: "Grande personal" },
          labelCustomerName: { es: "Grande cliente", en: "Large guest" },
          labelKitchenName: "Grande cocina",
        },
        {
          listName: { es: "Coccion personal" },
          listCustomerName: null,
          listKitchenName: "Coccion cocina",
          labelName: { es: "Poco hecha personal" },
          labelCustomerName: null,
          labelKitchenName: "Poco hecha cocina",
        },
      ],
    },
  ],
};

it("prints each options answer under its dish in the invoice locale, indented by two", () => {
  const lines = printedLines(
    formatReceipt({
      result: ANSWERED_DISH,
      issuer: ISSUER,
      receipt: TRIM,
      invoiceLocale: "es-ES",
      printer: PRINTER_80,
    }),
  );
  // Directly beneath the dish, in order, each indented by two: the first answer takes the stored
  // customer text, the second has none stored and falls back to the STAFF name — never the kitchen
  // one, which is a cook's word and has no place on a diner's receipt.
  const dish = lines.findIndex((line) => line.includes("Menú del día"));
  expect(dish).toBeGreaterThanOrEqual(0);
  expect(lines.slice(dish + 1, dish + 3)).toEqual([
    "  Tamano cliente: Grande cliente",
    "  Coccion personal: Poco hecha personal",
  ]);
});

it("prints the answers in the requested locale, on a duplicate as on the original", () => {
  for (const duplicate of [false, true]) {
    const paper = decodeTicket(
      formatReceipt({
        result: ANSWERED_DISH,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "en-GB",
        printer: PRINTER_80,
        duplicate,
      }),
    );
    // The requested locale picks the English customer text; the answer that stored no customer text
    // at all still falls back to its Spanish staff name, which is the only text it has.
    expect(paper).toContain("Size guest: Large guest");
    expect(paper).not.toContain("Tamano cliente");
    expect(paper).toContain("Coccion personal: Poco hecha personal");
  }
});

describe("formatReceipt — printer layout", () => {
  const LONG_SALE: TillSaleResult = {
    ...FILED_SALE,
    orderLabel: "Terraza mesa del fondo junto a la fuente",
    total: "13.00",
    vatBreakdown: [{ rate: "10", base: "11.82", tax: "1.18" }],
    lines: [
      {
        descriptions: { "es-ES": "Tostada con tomate y jamón ibérico de bellota" },
        quantity: "1",
        gross: "12.50",
        parentLineNo: null,
        optionSnapshots: [],
      },
      {
        descriptions: { "es-ES": "Aceite de oliva virgen extra de la casa" },
        quantity: "1",
        gross: "0.50",
        parentLineNo: 1,
      },
    ],
    tender: { method: "cash", change: "7.00" },
  };
  const LONG_ISSUER: ReceiptIssuer = {
    venueName: "Charcutería y Bodega La Buena Mesa de Madrid",
    nif: "B12345678",
  };
  const LONG_TRIM: ReceiptTrim = {
    headerSubtitle: "Calle Mayor 1, 28013 Madrid \u{2014} abierto todos los días",
    footerMessage:
      "¡Gracias por su visita! Vuelva pronto\u{2026} \u{201c}La Buena\u{201d} le espera",
  };

  it.each([
    PRINTER_80,
    PRINTER_58,
    { paperWidth: "58mm", resolution: "203dpi" } as const,
    { paperWidth: "80mm", resolution: "203dpi" } as const,
  ])("prints the complete wrapped text rows ($paperWidth, $resolution)", (printer) => {
    const lines = printedLines(
      formatReceipt({
        result: LONG_SALE,
        issuer: LONG_ISSUER,
        receipt: LONG_TRIM,
        invoiceLocale: "es-ES",
        printer,
        simulated: true,
        duplicate: true,
      }),
    );
    const wrappedRows = [
      ...lines.slice(5, 10),
      ...lines.slice(12, 14),
      ...lines.slice(16, 20),
      ...lines.slice(29, 31),
    ];
    expect(wrappedRows).toEqual(
      printer.paperWidth === "58mm"
        ? [
            "Calle Mayor 1, 28013 Madrid —",
            "    abierto todos los días",
            "Charcutería y Bodega La Buena",
            "        Mesa de Madrid",
            "        NIF: B12345678",
            "Terraza mesa del fondo junto a",
            "la fuente            Pedido 41",
            "Tostada con tomate y jamón",
            "ibérico de bellota       12,50",
            "  Aceite de oliva virgen extra",
            "  de la casa              0,50",
            "¡Gracias por su visita! Vuelva",
            " pronto… “La Buena” le espera",
          ]
        : [
            "  Calle Mayor 1, 28013 Madrid — abierto",
            "              todos los días",
            "  Charcutería y Bodega La Buena Mesa de",
            "                  Madrid",
            "              NIF: B12345678",
            "Terraza mesa del fondo junto a la fuente",
            "                                 Pedido 41",
            "Tostada con tomate y jamón ibérico de",
            "bellota                              12,50",
            "  Aceite de oliva virgen extra de la casa",
            "                                      0,50",
            "¡Gracias por su visita! Vuelva pronto… “La",
            "             Buena” le espera",
          ],
    );
    expect(lines.join("\n")).toContain("VERI*FACTU");
  });

  it("wraps a long product name under the name and right-aligns its price on the last line", () => {
    const lines = printedLines(
      formatReceipt({
        result: LONG_SALE,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const first = lines.indexOf("Tostada con tomate y jamón");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(lines.slice(first, first + 4)).toEqual([
      "Tostada con tomate y jamón",
      "ibérico de bellota       12,50",
      "  Aceite de oliva virgen extra",
      `  de la casa${" ".repeat(14)}0,50`,
    ]);
  });

  it("wraps a long options answer, keeping every continuation line indented by two", () => {
    // An answer line longer than 30 columns must wrap AND keep its 2-space indent on every
    // continuation line — the answers sit under the dish, not flush against the paper's left edge.
    const result: TillSaleResult = {
      ...FILED_SALE,
      total: "10.00",
      vatBreakdown: [{ rate: "10", base: "9.09", tax: "0.91" }],
      lines: [
        {
          descriptions: { "es-ES": "Cafe" },
          quantity: "1",
          gross: "10.00",
          parentLineNo: null,
          optionSnapshots: [
            {
              listName: { "es-ES": "Nota" },
              listCustomerName: null,
              listKitchenName: null,
              labelName: { "es-ES": "sin cebolla y con mucho tomate natural bien picado" },
              labelCustomerName: null,
              labelKitchenName: null,
            },
          ],
        },
      ],
      tender: { method: "cash", change: "0.00" },
    };
    const lines = printedLines(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const first = lines.indexOf("  Nota: sin cebolla y con");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(lines.slice(first, first + 3)).toEqual([
      "  Nota: sin cebolla y con",
      "  mucho tomate natural bien",
      "  picado",
    ]);
  });

  it("wraps a long manual card reference at 30 columns", () => {
    // `Ref. <reference>` longer than the 30-column paper must wrap onto continuation lines rather than
    // print a single over-width line.
    const result: TillSaleResult = {
      ...FILED_SALE,
      total: "10.00",
      vatBreakdown: [{ rate: "10", base: "9.09", tax: "0.91" }],
      lines: [
        { descriptions: { "es-ES": "Cafe" }, quantity: "1", gross: "10.00", parentLineNo: null },
      ],
      tender: {
        method: "card",
        charged: "10.00",
        tip: "0.00",
        reference: "AUTORIZACION 123456 TERMINAL 0042 LOTE 17",
      },
    };
    const lines = printedLines(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const first = lines.indexOf("Ref. AUTORIZACION 123456");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(lines.slice(first, first + 2)).toEqual([
      "Ref. AUTORIZACION 123456",
      "TERMINAL 0042 LOTE 17",
    ]);
  });

  it("wraps a long unit name from the left margin, not one glyph per line", () => {
    const result: TillSaleResult = {
      ...FILED_SALE,
      total: "9.99",
      vatBreakdown: [{ rate: "10", base: "9.08", tax: "0.91" }],
      lines: [
        {
          descriptions: { "es-ES": "Queso manchego curado en aceite" },
          quantity: "123456.789",
          gross: "9.99",
          unitName: { es: "kilogramos-de-queso-manchego-curado" },
          unitPrecision: 3,
          parentLineNo: null,
        },
      ],
      tender: { method: "cash", change: "0.00" },
    };
    const lines = printedLines(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const dishAt = lines.indexOf("Queso manchego curado en");
    expect(dishAt, lines.join("\n")).toBeGreaterThanOrEqual(0);
    const rows = lines.slice(dishAt, dishAt + 3);
    expect(rows).toEqual([
      "Queso manchego curado en",
      "aceite 123456,789 kilogramos-d",
      "e-queso-manchego-curado   9,99",
    ]);
    expect(lines.filter((l) => /^ *\S$/u.test(l))).toEqual([]);
    const cont = rows.slice(1);
    expect(cont.length).toBeGreaterThan(0);
    for (const l of cont) expect(l.trimStart().length, l).toBeGreaterThan(2);
  });

  it("measures the euro sign as the one column it is drawn in", () => {
    const lines = printedLines(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    expect(lines).toContain(`TOTAL${" ".repeat(3)}20,90 €`);
    expect(lines).toContain(`Efectivo${" ".repeat(15)}30,00 €`);
  });

  it.each([
    ["180dpi", 6, 294, 37],
    ["203dpi", 7, 343, 43],
  ] as const)(
    "prints the QR as a %s raster image of the sale's link, 30-40 mm, with no native QR command",
    (resolution, dots, heightDots, widthBytes) => {
      for (const paperWidth of ["58mm", "80mm"] as const) {
        const bytes = formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: "es-ES",
          printer: { paperWidth, resolution },
        });
        expect(printedCommands(bytes).map((c) => c.name)).not.toContain("GS ( k");
        const qr = fromQr(bytes)[0]!;
        expect(qr.widthDots).toBe(widthBytes * 8);
        expect(qr.heightDots).toBe(heightDots);
        const squares = qrModules(FILED_SALE.qr).length;
        expect(squares).toBe(41);
        expect(heightDots).toBe((squares + 8) * dots);
        const mm = (squares * dots * 25.4) / (resolution === "203dpi" ? 203 : 180);
        expect(mm).toBeGreaterThanOrEqual(30);
        expect(mm).toBeLessThanOrEqual(40);
        const image = esc()
          .qrRaster(withQuietZone(qrModules(FILED_SALE.qr), 4), { moduleSize: dots })
          .bytes();
        expect(bytesInclude(bytes, image)).toBe(true);
      }
    },
  );
});

/** Cents from a printed amount such as `-1.234,50 €`. */
function printedCents(line: string): number {
  const amount = /(-?[\d.]+,\d{2})(?: €)?$/.exec(line)?.[1];
  if (amount === undefined) throw new Error(`no amount on "${line}"`);
  return Number(amount.replace(/[.,]/g, ""));
}

/**
 * A bill-payment ticket's payment rows must come to its TOTAL: money handed over or charged, less
 * change, tip and refunds (a refund row is already printed negative).
 */
function expectPaymentRowsToAddUpToTotal(printed: string[]): void {
  const start = printed.findIndex((line) => line.startsWith("TOTAL"));
  expect(start).toBeGreaterThanOrEqual(0);
  let paid = 0;
  for (const line of printed.slice(start + 1)) {
    if (/^(Efectivo|Tarjeta|Devolución) /.test(line)) paid += printedCents(line);
    else if (/^(Cambio|Propina) /.test(line)) paid -= printedCents(line);
  }
  expect(paid).toBe(printedCents(printed[start]!));
}

describe("names the card on a card payment", () => {
  const CARD = {
    scheme: "VISA",
    last4: "4034",
    entryMode: "contactless",
    authCode: "354739",
  } as const;
  const CARD_SALE: TillSaleResult = {
    ...FILED_SALE,
    total: "26.50",
    vatBreakdown: [{ rate: "10", base: "24.09", tax: "2.41" }],
    lines: [
      { descriptions: { "es-ES": "Paella" }, quantity: "1", gross: "26.50", parentLineNo: null },
    ],
    tender: { method: "card", charged: "26.50", tip: "0.00", reference: null, card: CARD },
  };
  const BILL_LINE_SALE: TillSaleResult = {
    ...CARD_SALE,
    tender: { method: "card", charged: "26.50", tip: "0.00", reference: null },
    payments: [
      { method: "card", amount: "26.50", tip: "0.00", reference: null, card: CARD, refunds: [] },
    ],
  };
  function lines(result: TillSaleResult, printer: EscSetting = PRINTER_80): string[] {
    return paymentLines(
      formatReceipt({ result, issuer: ISSUER, receipt: {}, invoiceLocale: "es-ES", printer }),
    );
  }
  function after(printed: string[], first: string, count: number): string[] {
    const at = printed.indexOf(first);
    expect(at, `"${first}" in ${JSON.stringify(printed)}`).toBeGreaterThanOrEqual(0);
    return printed.slice(at, at + count);
  }

  it.each([
    ["the single card tender", CARD_SALE],
    ["a card bill payment", BILL_LINE_SALE],
  ])("names the card on a card payment: %s at 80 mm", (_name, result) => {
    expect(after(lines(result), "Visa ****4034 (Sin contacto) 26,50 €", 2)).toEqual([
      "Visa ****4034 (Sin contacto) 26,50 €",
      "Autorización 354739",
    ]);
    expect(lines(result).some((line) => line.startsWith("Tarjeta"))).toBe(false);
  });

  it.each([
    ["the single card tender", CARD_SALE],
    ["a card bill payment", BILL_LINE_SALE],
  ])("names the card on a card payment: %s at 58 mm", (_name, result) => {
    const printed = lines(result, PRINTER_58);
    expect(after(printed, "Visa ****4034 (Sin contacto)", 3)).toEqual([
      "Visa ****4034 (Sin contacto)",
      "26,50 €",
      "Autorización 354739",
    ]);
    for (const line of printedLines(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    ))
      expect(line.length).toBeLessThanOrEqual(
        textGrid(PRINTER_58.paperWidth, PRINTER_58.resolution).columns,
      );
  });

  it("names the card on a card payment and keeps a typed reference", () => {
    const single = lines({
      ...CARD_SALE,
      tender: { method: "card", charged: "26.50", tip: "0.00", reference: "OP-9", card: CARD },
    });
    const billLine = lines({
      ...BILL_LINE_SALE,
      payments: [
        {
          method: "card",
          amount: "26.50",
          tip: "0.00",
          reference: "OP-9",
          card: CARD,
          refunds: [],
        },
      ],
    });
    for (const printed of [single, billLine])
      expect(after(printed, "Visa ****4034 (Sin contacto) 26,50 €", 3)).toEqual([
        "Visa ****4034 (Sin contacto) 26,50 €",
        "Autorización 354739",
        "Ref. OP-9",
      ]);
  });

  it("names the card on a card payment with no bracket when its entry mode is unknown", () => {
    const unknown = { ...CARD, entryMode: "unknown", authCode: null } as const;
    const printed = lines({
      ...BILL_LINE_SALE,
      payments: [
        {
          method: "card",
          amount: "26.50",
          tip: "0.00",
          reference: null,
          card: unknown,
          refunds: [],
        },
      ],
    });
    expect(printed).toContain("Visa ****4034 26,50 €");
    expect(printed.some((line) => line.startsWith("Autorización"))).toBe(false);
  });

  it("names the card on a card payment and capitalises each word of the scheme", () => {
    const printed = lines({
      ...CARD_SALE,
      tender: {
        method: "card",
        charged: "26.50",
        tip: "0.00",
        reference: null,
        card: { ...CARD, scheme: "AMERICAN EXPRESS", entryMode: "chip" },
      },
    });
    expect(printed).toContain("American Express ****4034 (Chip) 26,50 €");
  });

  it("names the card on a card payment: the card row holds what went on the card, tip included", () => {
    const printed = lines({
      ...CARD_SALE,
      tender: { method: "card", charged: "28.50", tip: "2.00", reference: null, card: CARD },
    });
    expect(after(printed, "Visa ****4034 (Sin contacto) 28,50 €", 4)).toEqual([
      "Visa ****4034 (Sin contacto) 28,50 €",
      "Autorización 354739",
      "Propina 2,00 €",
      "Cobrado 28,50 €",
    ]);
  });
});

describe("a bill paid in parts before its invoice", () => {
  // €20.90 paid as €10.00 cash from a €50.00 note, then €10.90 by hand-keyed card with a €1.00
  // tip: each payment prints on its own, with the change it gave when it was taken.
  const PAID_IN_PARTS: TillSaleResult = {
    ...FILED_SALE,
    tender: { method: "cash", change: "40.00" },
    payments: [
      {
        method: "cash",
        amount: "10.00",
        tip: "0.00",
        tendered: "50.00",
        change: "40.00",
        refunds: [],
      },
      { method: "card", amount: "11.90", tip: "1.00", reference: "OP-9", refunds: [] },
    ],
  };

  function lines(): string[] {
    return printedLines(
      formatReceipt({
        result: PAID_IN_PARTS,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    ).map((line) => line.trim().replace(/\s+/g, " "));
  }

  it("prints each payment with what was handed over, the change it gave and its tip", () => {
    const printed = lines();
    const start = printed.findIndex((line) => line.startsWith("TOTAL"));

    expect(withoutRules(printed.slice(start + 1))).toEqual([
      "Tipo Base IVA Total",
      "A 21 % 10,00 2,10 12,10",
      "B 10 % 8,00 0,80 8,80",
      "Efectivo 50,00 €",
      "Cambio 40,00 €",
      "Tarjeta 11,90 €",
      "Ref. OP-9",
      "Propina 1,00 €",
      TRIM.footerMessage!,
    ]);
    expectPaymentRowsToAddUpToTotal(printed);
  });

  it("never derives cash from the total and the change, as a single payment's ticket does", () => {
    expect(lines().some((line) => line === "Efectivo 60,90 €")).toBe(false);
  });
});

describe("a bill payment partly given back before its invoice", () => {
  // €50.00 cash handed over exactly against a €60.00 bill, €10.00 of it given back in two refunds
  // when items were voided, and the €40.00 invoice then issued (design §8 test 11).
  it("prints the cash as it was handed over and each refund as its own line", () => {
    const printed = printedLines(
      formatReceipt({
        result: {
          ...FILED_SALE,
          total: "40.00",
          tender: { method: "cash", change: "0.00" },
          payments: [
            {
              method: "cash",
              amount: "40.00",
              tip: "0.00",
              tendered: "50.00",
              change: "0.00",
              refunds: [
                { method: "cash", amount: "6.00", tip: "0.00" },
                { method: "cash", amount: "4.00", tip: "0.00" },
              ],
            },
          ],
        },
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    ).map((line) => line.trim().replace(/\s+/g, " "));
    const start = printed.findIndex((line) => line.startsWith("TOTAL"));

    expect(withoutRules(printed.slice(start + 1))).toEqual([
      "Tipo Base IVA Total",
      "A 21 % 10,00 2,10 12,10",
      "B 10 % 8,00 0,80 8,80",
      "Efectivo 50,00 €",
      "Devolución -6,00 €",
      "Devolución -4,00 €",
      TRIM.footerMessage!,
    ]);
    expectPaymentRowsToAddUpToTotal(printed);
  });

  // The card's tender amount is already net of its refunds, so the card row prints the original
  // charge: €20.00 charged, €5.00 given back, €15.00 invoiced.
  it("prints a card payment's original charge and its refund under it", () => {
    const printed = printedLines(
      formatReceipt({
        result: {
          ...FILED_SALE,
          total: "15.00",
          tender: { method: "card", charged: "15.00", tip: "0.00", reference: "OP-3" },
          payments: [
            {
              method: "card",
              amount: "15.00",
              tip: "0.00",
              reference: "OP-3",
              refunds: [{ method: "card", amount: "5.00", tip: "0.00" }],
            },
          ],
        },
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    ).map((line) => line.trim().replace(/\s+/g, " "));
    const start = printed.findIndex((line) => line.startsWith("TOTAL"));

    expect(withoutRules(printed.slice(start + 1))).toEqual([
      "Tipo Base IVA Total",
      "A 21 % 10,00 2,10 12,10",
      "B 10 % 8,00 0,80 8,80",
      "Tarjeta 20,00 €",
      "Ref. OP-3",
      "Devolución -5,00 €",
      TRIM.footerMessage!,
    ]);
    expectPaymentRowsToAddUpToTotal(printed);
  });
});

describe("a comped or discounted dish (owner decision 2026-09-30)", () => {
  /** An 80 mm row: the label, then the amount right-aligned in 42 columns. */
  const at80 = (label: string, amount: string): string =>
    label + " ".repeat(42 - label.length - amount.length) + amount;

  const ADJUSTED: TillSaleResult = {
    ...FILED_SALE,
    total: "22.60",
    vatBreakdown: [{ rate: "10", base: "20.55", tax: "2.05" }],
    lines: [
      {
        descriptions: { "es-ES": "Hamburguesa" },
        quantity: "1",
        gross: "0.00",
        listGross: "12.00",
        parentLineNo: null,
        adjustments: [{ kind: "comp", amount: "12.00" }],
      },
      {
        descriptions: { "es-ES": "Tabla de quesos" },
        quantity: "1",
        gross: "9.60",
        listGross: "12.00",
        parentLineNo: null,
        adjustments: [{ kind: "discount", percentBp: 2000, amount: "2.40" }],
      },
      {
        descriptions: { "es-ES": "Agua mineral" },
        quantity: "2",
        gross: "4.00",
        unitPriceGross: "2.00",
        parentLineNo: null,
      },
      {
        descriptions: { "es-ES": "Pizza margarita" },
        quantity: "1",
        gross: "0.00",
        listGross: "9.00",
        parentLineNo: null,
        adjustments: [{ kind: "comp", amount: "10.50" }],
      },
      {
        descriptions: { "es-ES": "Aceitunas" },
        quantity: "1",
        gross: "0.00",
        listGross: "1.50",
        parentLineNo: 4,
      },
      {
        descriptions: { "es-ES": "Croquetas" },
        quantity: "3",
        gross: "9.00",
        listGross: "9.99",
        listUnitPriceGross: "3.33",
        parentLineNo: null,
        adjustments: [{ kind: "discount", amount: "0.99" }],
      },
    ],
    tender: { method: "cash", change: "0.00" },
  };

  /** 12.5% off the whole bill, spread over its two lines. */
  const BILL_DISCOUNT: TillSaleResult = {
    ...FILED_SALE,
    total: "5.69",
    vatBreakdown: [{ rate: "10", base: "5.17", tax: "0.52" }],
    lines: [
      {
        descriptions: { "es-ES": "Agua mineral" },
        quantity: "2",
        gross: "3.50",
        listGross: "4.00",
        listUnitPriceGross: "2.00",
        parentLineNo: null,
      },
      {
        descriptions: { "es-ES": "Pan de pueblo" },
        quantity: "1",
        gross: "2.19",
        listGross: "2.50",
        parentLineNo: null,
      },
    ],
    billAdjustments: [{ kind: "discount", percentBp: 1250, amount: "0.81" }],
    tender: { method: "cash", change: "0.00" },
  };

  function printed80(result: TillSaleResult): string[] {
    return printedLines(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
  }

  it("prints each dish at its list price, with its comp or discount on its own line beneath", () => {
    const lines = printed80(ADJUSTED);
    const first = lines.indexOf(at80("Hamburguesa", "12,00"));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(lines.slice(first, first + 13)).toEqual([
      at80("Hamburguesa", "12,00"),
      at80("  Descuento 100 %", "-12,00"),
      at80("Tabla de quesos", "12,00"),
      at80("  Descuento 20 %", "-2,40"),
      at80("Agua mineral × 2", "4,00"),
      "  2,00 € por unidad",
      at80("Pizza margarita", "9,00"),
      // The comp covers the dish and its extras, so it prints after them.
      at80("  Aceitunas", "1,50"),
      at80("  Descuento 100 %", "-10,50"),
      at80("Croquetas × 3", "9,99"),
      "  3,33 € por unidad",
      at80("  Descuento", "-0,99"),
      rule(PRINTER_80),
    ]);
    expect(lines).toContain(`TOTAL${" ".repeat(9)}22,60 €`);
  });

  it("prints a whole-bill discount once, after the goods and before the VAT breakdown", () => {
    const lines = printed80(BILL_DISCOUNT);
    const first = lines.indexOf(at80("Agua mineral × 2", "4,00"));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(lines.slice(first, first + 9)).toEqual([
      at80("Agua mineral × 2", "4,00"),
      "  2,00 € por unidad",
      at80("Pan de pueblo", "2,50"),
      at80("Descuento 12,5 %", "-0,81"),
      rule(PRINTER_80),
      `TOTAL${" ".repeat(10)}5,69 €`,
      rule(PRINTER_80),
      "Tipo         Base         IVA        Total",
      "10 %         5,17        0,52         5,69",
    ]);
    expect(lines.filter((line) => line.startsWith("Descuento"))).toHaveLength(1);
  });

  it.each([
    ["line", ADJUSTED],
    ["bill", BILL_DISCOUNT],
  ] as const)("writes no arrow, and its %s amounts add up to the TOTAL", (_, result) => {
    const lines = printed80(result);
    expect(lines.filter((line) => line.includes("->"))).toEqual([]);
    const start = lines.findIndex((line) => line.startsWith(`${result.invoiceNumber} `)) + 2;
    const end = lines.indexOf(rule(PRINTER_80), start);
    const goods = lines
      .slice(start, end)
      .filter((line) => !line.endsWith(" por unidad"))
      .map((line) => printedCents(line.trimEnd()));
    const total = lines.find((line) => line.startsWith("TOTAL"))!;
    expect(goods.reduce((sum, cents) => sum + cents, 0)).toBe(printedCents(total.trimEnd()));
  });

  it.each([PRINTER_80, { paperWidth: "80mm", resolution: "203dpi" } as const])(
    "prints a full comp as Descuento 100 % ($resolution)",
    (printer) => {
      const lines = printedLines(
        formatReceipt({
          result: ADJUSTED,
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: "es-ES",
          printer,
        }),
      );
      expect(lines.filter((line) => line.startsWith("  Descuento 100 % "))).toHaveLength(2);
    },
  );

  it("prints a long name at its list price and the comp on its own line on the narrow roll", () => {
    const lines = printedLines(
      formatReceipt({
        result: {
          ...ADJUSTED,
          total: "0.00",
          lines: [
            {
              descriptions: { "es-ES": "Tostada con tomate y jamón ibérico de bellota" },
              quantity: "1",
              gross: "0.00",
              listGross: "12.50",
              parentLineNo: null,
              adjustments: [{ kind: "comp", amount: "12.50" }],
            },
          ],
        },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const first = lines.indexOf("Tostada con tomate y jamón");
    expect(first).toBeGreaterThanOrEqual(0);
    expect(lines.slice(first, first + 3)).toEqual([
      "Tostada con tomate y jamón",
      "ibérico de bellota       12,50",
      `  Descuento 100 %${" ".repeat(7)}-12,50`,
    ]);
  });

  it.each([
    PRINTER_80,
    PRINTER_58,
    { paperWidth: "58mm", resolution: "203dpi" } as const,
    { paperWidth: "80mm", resolution: "203dpi" } as const,
  ])("prints every complete changed-price row on $paperWidth ($resolution)", (printer) => {
    const lines = printedLines(
      formatReceipt({
        result: {
          ...ADJUSTED,
          lines: [
            ...ADJUSTED.lines,
            {
              descriptions: { "es-ES": "Chuletón de buey madurado a la brasa con guarnición" },
              quantity: "12",
              gross: "1111.11",
              listGross: "1234.56",
              listUnitPriceGross: "102.88",
              parentLineNo: null,
              adjustments: [{ kind: "discount", percentBp: 1000, amount: "123.45" }],
            },
          ],
          billAdjustments: [{ kind: "discount", percentBp: 1250, amount: "1000.00" }],
        },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer,
      }),
    );
    const goodsAt = lines.findIndex((line) => line.startsWith("Hamburguesa"));
    expect(lines.slice(goodsAt, lines.indexOf(rule(printer), goodsAt))).toEqual(
      printer.paperWidth === "58mm"
        ? [
            "Hamburguesa              12,00",
            "  Descuento 100 %       -12,00",
            "Tabla de quesos          12,00",
            "  Descuento 20 %         -2,40",
            "Agua mineral × 2          4,00",
            "  2,00 € por unidad",
            "Pizza margarita           9,00",
            "  Aceitunas               1,50",
            "  Descuento 100 %       -10,50",
            "Croquetas × 3             9,99",
            "  3,33 € por unidad",
            "  Descuento              -0,99",
            "Chuletón de buey madurado a la",
            "brasa con guarnición × 12",
            "                       1234,56",
            "  102,88 € por unidad",
            "  Descuento 10 %       -123,45",
            "Descuento 12,5 %      -1000,00",
          ]
        : [
            "Hamburguesa                          12,00",
            "  Descuento 100 %                   -12,00",
            "Tabla de quesos                      12,00",
            "  Descuento 20 %                     -2,40",
            "Agua mineral × 2                      4,00",
            "  2,00 € por unidad",
            "Pizza margarita                       9,00",
            "  Aceitunas                           1,50",
            "  Descuento 100 %                   -10,50",
            "Croquetas × 3                         9,99",
            "  3,33 € por unidad",
            "  Descuento                          -0,99",
            "Chuletón de buey madurado a la brasa con",
            "guarnición × 12                    1234,56",
            "  102,88 € por unidad",
            "  Descuento 10 %                   -123,45",
            "Descuento 12,5 %                  -1000,00",
          ],
    );
    expect(lines.filter((line) => line.endsWith("1234,56"))).toHaveLength(1);
    expect(lines.filter((line) => line.endsWith("-123,45"))).toHaveLength(1);
    expect(lines.filter((line) => line.endsWith("-1000,00"))).toHaveLength(1);
  });

  it("prints a full comp on the whole bill as Descuento 100 % at the foot", () => {
    const lines = printed80({
      ...BILL_DISCOUNT,
      total: "0.00",
      vatBreakdown: [{ rate: "10", base: "0.00", tax: "0.00" }],
      lines: BILL_DISCOUNT.lines.map((line) => ({ ...line, gross: "0.00" })),
      billAdjustments: [{ kind: "comp", amount: "6.50" }],
    });
    const first = lines.indexOf(at80("Agua mineral × 2", "4,00"));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(lines.slice(first, first + 5)).toEqual([
      at80("Agua mineral × 2", "4,00"),
      "  2,00 € por unidad",
      at80("Pan de pueblo", "2,50"),
      at80("Descuento 100 %", "-6,50"),
      rule(PRINTER_80),
    ]);
  });

  const DISCOUNT_WORDS: Record<string, string> = {
    "es-ES": "Descuento",
    "ca-ES": "Descompte",
    "gl-ES": "Desconto",
    "eu-ES": "Deskontua",
  };

  it.each(
    (["F1", "F2"] as const).flatMap((invoiceType) =>
      ["es-ES", "ca-ES", "gl-ES", "eu-ES"].map((locale) => ({ invoiceType, locale })),
    ),
  )(
    "prints a full comp's complete rows on 58 mm in $locale ($invoiceType)",
    ({ invoiceType, locale }) => {
      const lines = printedLines(
        formatReceipt({
          result: { ...ADJUSTED, invoiceType },
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: locale,
          printer: PRINTER_58,
        }),
      );
      const full = locale === "eu-ES" ? "% 100" : "100 %";
      const compAt = lines.findIndex((line) => line.includes(full));
      const expected: Record<"F1" | "F2", Record<string, string[]>> = {
        F1: {
          "es-ES": ["  Descuento 100 % (IVA", "  incluido)           -12,00 €"],
          "ca-ES": ["  Descompte 100 % (IVA inclòs)", "                      -12,00 €"],
          "gl-ES": ["  Desconto 100 % (IVE", "  incluído)           -12,00 €"],
          "eu-ES": ["  Deskontua % 100 (BEZa barne)", "                      -12,00 €"],
        },
        F2: {
          "es-ES": ["  Descuento 100 %       -12,00"],
          "ca-ES": ["  Descompte 100 %       -12,00"],
          "gl-ES": ["  Desconto 100 %        -12,00"],
          "eu-ES": ["  Deskontua % 100       -12,00"],
        },
      };
      expect(lines.slice(compAt, compAt + expected[invoiceType][locale]!.length)).toEqual(
        expected[invoiceType][locale],
      );
      if (locale === "eu-ES") expect(lines.join("\n")).toContain("Deskontua % 100");
      const word = DISCOUNT_WORDS[locale]!;
      expect(lines.some((line) => line.includes(word) && line.includes(full))).toBe(true);
    },
  );
});

describe("the receipt's fixed words follow its language", () => {
  // Every fixed word the receipt can print: a comp and a 12.5% discount, a bill paid in parts by
  // cash with change and by card with a tip, a reference and a refund, on a duplicate practice
  // ticket. A single card tender with a tip adds the charged line.
  const LABELLED_SALE: TillSaleResult = {
    ...FILED_SALE,
    lines: [
      {
        descriptions: { "es-ES": "Hamburguesa" },
        quantity: "1",
        gross: "0.00",
        listGross: "12.00",
        parentLineNo: null,
        adjustments: [{ kind: "comp", amount: "12.00" }],
      },
      {
        descriptions: { "es-ES": "Tabla de quesos" },
        quantity: "1",
        gross: "10.50",
        listGross: "12.00",
        parentLineNo: null,
        adjustments: [{ kind: "discount", percentBp: 1250, amount: "1.50" }],
      },
    ],
    payments: [
      {
        method: "cash",
        amount: "10.00",
        tip: "0.00",
        tendered: "50.00",
        change: "40.00",
        refunds: [],
      },
      {
        method: "card",
        amount: "10.90",
        tip: "1.00",
        reference: "OP-9",
        refunds: [{ method: "card", amount: "2.00", tip: "0.00" }],
      },
    ],
  };
  const CARD_WITH_TIP: TillSaleResult = {
    ...FILED_SALE,
    tender: { method: "card", charged: "21.90", tip: "1.00", reference: "4471" },
  };
  // The same sale as a full invoice with its lines' before-VAT figures, so it prints the item
  // table's header; a customer; and a filed domicile unlike the venue's address below.
  const FULL_SALE: TillSaleResult = {
    ...LABELLED_SALE,
    invoiceType: "F1",
    issuer: { ...ISSUER, domicile: "Calle Fiscal 27, Madrid" },
    recipient: {
      legalName: "Buyer Company SL",
      taxId: "B11223344",
      address: "Avenida 123, Madrid",
      countryCode: "ES",
    },
    lines: [
      {
        ...LABELLED_SALE.lines[0]!,
        net: { unitPrice: "0.00", priceQuantity: "1.000", base: "0.00", rate: "21.00" },
      },
      {
        ...LABELLED_SALE.lines[1]!,
        net: { unitPrice: "8.68", priceQuantity: "1.000", base: "8.68", rate: "21.00" },
      },
    ],
  };
  const VENUE_ADDRESS = ["Calle Mayor 1", "28001 Madrid"];

  function printed(
    result: TillSaleResult,
    invoiceLocale: string,
    venueAddress?: readonly string[],
  ): string[] {
    return printedLines(
      formatReceipt({
        result,
        issuer: ISSUER,
        ...(venueAddress === undefined ? {} : { venueAddress }),
        receipt: TRIM,
        invoiceLocale,
        printer: PRINTER_80,
        simulated: true,
        duplicate: true,
      }),
    ).map((line) => line.trim().replace(/\s+/g, " "));
  }

  it.each([
    {
      locale: "ca-ES",
      words: {
        practice: "PROVA",
        duplicate: "DUPLICAT",
        name: "Charcutería La Buena",
        nif: "NIF: B12345678",
        order: "Mesa 6 Comanda 41",
        date: "Data",
        day: "17 d’ag. 2026",
        fullBase: "Base imposable 21 % 10,00 €",
        heading: "FACTURA A/1",
        customer: "Client",
        header: "Uts. Concepte Preu Import",
        registeredAddress: "Domicili fiscal: Calle Fiscal 27, Madrid",
        comp: "Descompte 100 % -12,00",
        discount: "Descompte 12,5 % -1,50",
        taxHeader: "Tipus Base IVA Total",
        taxRow: "A 21 % 10,00 2,10 12,10",
        total: "TOTAL 20,90 €",
        cash: "Efectiu 50,00 €",
        change: "Canvi 40,00 €",
        card: "Targeta 12,90 €",
        reference: "Ref. OP-9",
        tip: "Propina 1,00 €",
        refund: "Devolució -2,00 €",
        charged: "Cobrat 21,90 €",
      },
      single: {
        cash: "Efectiu 30,00 €",
        change: "Canvi 9,10 €",
        card: "Targeta",
        reference: "Ref. 4471",
      },
    },
    {
      locale: "gl-ES",
      words: {
        practice: "PROBA",
        duplicate: "DUPLICADO",
        name: "Charcutería La Buena",
        nif: "NIF: B12345678",
        order: "Mesa 6 Pedido 41",
        date: "Data",
        day: "17 de ago. de 2026",
        fullBase: "Base impoñible 21 % 10,00 €",
        heading: "FACTURA A/1",
        customer: "Cliente",
        header: "Uds. Concepto Prezo Importe",
        registeredAddress: "Domicilio fiscal: Calle Fiscal 27, Madrid",
        comp: "Desconto 100 % -12,00",
        discount: "Desconto 12,5 % -1,50",
        taxHeader: "Tipo Base IVE Total",
        taxRow: "A 21 % 10,00 2,10 12,10",
        total: "TOTAL 20,90 €",
        cash: "Efectivo 50,00 €",
        change: "Cambio 40,00 €",
        card: "Tarxeta 12,90 €",
        reference: "Ref. OP-9",
        tip: "Propina 1,00 €",
        refund: "Devolución -2,00 €",
        charged: "Cobrado 21,90 €",
      },
      single: {
        cash: "Efectivo 30,00 €",
        change: "Cambio 9,10 €",
        card: "Tarxeta",
        reference: "Ref. 4471",
      },
    },
    {
      locale: "eu-ES",
      words: {
        practice: "PROBA",
        duplicate: "BIKOIZKARIA",
        name: "Charcutería La Buena",
        nif: "IFZ: B12345678",
        order: "Mesa 6 Eskaera 41",
        date: "Data",
        day: "2026(e)ko abu. 17(a)",
        fullBase: "Zerga-oinarria % 21 10,00 €",
        heading: "FAKTURA A/1",
        customer: "Bezeroa",
        header: "Kop. Kontzeptua Prezioa Zenbatekoa",
        registeredAddress: "Helbide fiskala: Calle Fiscal 27, Madrid",
        comp: "Deskontua % 100 -12,00",
        discount: "Deskontua % 12,5 -1,50",
        taxHeader: "Tasa Oinarria BEZ Guztira",
        taxRow: "A % 21 10,00 2,10 12,10",
        total: "GUZTIRA 20,90 €",
        cash: "Eskudirua 50,00 €",
        change: "Atzerakoak 40,00 €",
        card: "Txartela 12,90 €",
        reference: "Erref. OP-9",
        tip: "Eskupekoa 1,00 €",
        refund: "Itzulketa -2,00 €",
        charged: "Kobratua 21,90 €",
      },
      single: {
        cash: "Eskudirua 30,00 €",
        change: "Atzerakoak 9,10 €",
        card: "Txartela",
        reference: "Erref. 4471",
      },
    },
  ])("prints every fixed word in $locale", ({ locale, words, single }) => {
    const sale = printed(LABELLED_SALE, locale);
    const card = printed(CARD_WITH_TIP, locale);
    const cash = printed(FILED_SALE, locale);
    const {
      charged,
      heading,
      date,
      day,
      order,
      practice,
      fullBase,
      customer,
      header,
      registeredAddress,
      ...rows
    } = words;
    for (const [key, row] of Object.entries(rows)) expect(sale, key).toContain(row);
    expect(sale.filter((line) => line === practice)).toHaveLength(2);
    const orderAt = sale.indexOf(order);
    expect(orderAt).toBeGreaterThanOrEqual(0);
    expect(sale[orderAt + 1]).toContain(`A/1 ${day}`);
    const full = printed(FULL_SALE, locale, VENUE_ADDRESS);
    const fullOrderAt = full.indexOf(order);
    expect(fullOrderAt).toBeGreaterThanOrEqual(0);
    expect(full[fullOrderAt + 1]).toBe(heading);
    expect(full[fullOrderAt + 2]).toContain(`${date} ${day}`);
    expect(full).toContain(fullBase);
    expect(full).toContain(customer);
    expect(full).toContain(header);
    expect(full).toContain(registeredAddress);
    expect(card).toContain(charged);
    expect(card).toContain(single.card);
    expect(card).toContain(single.reference);
    expect(cash).toContain(single.cash);
    expect(cash).toContain(single.change);
    const spanishSale = printed(LABELLED_SALE, "es-ES").join("\n");
    for (const spanish of ["Descuento", "Tarjeta", "PRUEBA"]) {
      expect(spanishSale).toContain(spanish);
    }
    for (const [name, ticket] of Object.entries({ sale, card, cash, full })) {
      for (const spanish of ["Descuento", "Tarjeta", "PRUEBA"]) {
        expect(ticket.join("\n"), `${name}: ${spanish}`).not.toContain(spanish);
      }
    }
  });

  it("prints a full invoice's complete comp rows on 58 mm in Basque", () => {
    const lines = printedLines(
      formatReceipt({
        result: {
          ...FULL_SALE,
          lines: [
            { ...FULL_SALE.lines[0]!, listUnitPriceGross: "12.00" },
            ...FULL_SALE.lines.slice(1),
          ],
        },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "eu-ES",
        printer: PRINTER_58,
      }),
    );
    const compAt = lines.findIndex((line) => line.includes("Deskontua % 100"));
    expect(lines.slice(compAt, compAt + 2)).toEqual([
      "       Deskontua % 100",
      "                         -9,92",
    ]);
    expect(lines.some((line) => line.includes("Deskontua % 100"))).toBe(true);
  });

  it("prints the Veri*Factu legend and the QR caption identically in every language", () => {
    const fromQrText = (invoiceLocale: string) =>
      fromQr(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: TRIM,
          invoiceLocale,
          printer: PRINTER_80,
        }),
      );
    const spanish = printedCommands(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    const caption =
      spanish[spanish.findIndex((c) => c.name === "GS v 0" && c.text === undefined) - 1];
    expect(caption?.text?.trim()).toBe("QR tributario:");
    for (const locale of ["ca-ES", "gl-ES", "eu-ES"]) {
      const commands = printedCommands(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: TRIM,
          invoiceLocale: locale,
          printer: PRINTER_80,
        }),
      );
      const qrAt = commands.findIndex((c) => c.name === "GS v 0" && c.text === undefined);
      expect(Buffer.from(commands[qrAt - 1]!.bytes), locale).toEqual(Buffer.from(caption!.bytes));
      const [qr, legend] = fromQrText(locale);
      const [spanishQr, spanishLegend] = fromQrText("es-ES");
      expect(Buffer.from(qr!.bytes), locale).toEqual(Buffer.from(spanishQr!.bytes));
      expect(Buffer.from(legend!.bytes), locale).toEqual(Buffer.from(spanishLegend!.bytes));
      expect(legend?.text?.trim()).toBe("VERI*FACTU");
    }
  });
});

describe("a receipt's goods names can be looked up in another language than its fixed words", () => {
  // A reprint in another language keeps the names the sale was filed with: every translated name below
  // differs between the two languages, and each option name between its staff, customer and kitchen
  // wording, so a lookup in the wrong language or the wrong wording prints a name the assertions
  // refuse.
  const BILINGUAL: TillSaleResult = {
    ...FILED_SALE,
    total: "4.00",
    vatBreakdown: [{ rate: "10", base: "3.64", tax: "0.36" }],
    lines: [
      {
        descriptions: { "ca-ES": "Pa amb tomàquet", "es-ES": "Pan con tomate" },
        quantity: "2",
        gross: "3.50",
        parentLineNo: null,
        unitName: { ca: "llesca", es: "rebanada" },
        unitPrecision: 0,
        optionSnapshots: [
          {
            listName: { "ca-ES": "Pa", "es-ES": "Pan" },
            listCustomerName: { "ca-ES": "Tipus de pa", "es-ES": "Tipo de pan" },
            listKitchenName: "Cocina pan",
            labelName: { "ca-ES": "Integral de sègol", "es-ES": "Integral de centeno" },
            labelCustomerName: { "ca-ES": "Sègol sencer", "es-ES": "Centeno entero" },
            labelKitchenName: "Cocina centeno",
          },
        ],
      },
      {
        descriptions: { "ca-ES": "Pernil extra", "es-ES": "Jamón extra" },
        quantity: "2",
        gross: "0.50",
        parentLineNo: 1,
      },
    ],
    tender: { method: "cash", change: "0.00" },
  };

  it("prints Catalan fixed words with the Spanish names when the names' language is Spanish", () => {
    const text = printedLines(
      formatReceipt({
        result: BILINGUAL,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "ca-ES",
        namesLocale: "es-ES",
        printer: PRINTER_80,
      }),
    )
      .map((line) => line.trim().replace(/\s+/g, " "))
      .join("\n");
    expect(text).toContain("Tipus Base IVA Total");
    expect(text).toContain("10 % 3,64 0,36 4,00");
    expect(text).toContain("Efectiu 4,00 €");
    expect(text).toMatch(/^Pan con tomate 2 rebanada 3,50$/mu);
    expect(text).toContain("Tipo de pan: Centeno entero");
    expect(text).toMatch(/^Jamón extra × 2 0,50$/mu);
    for (const other of [
      "Pa amb tomàquet",
      "llesca",
      "Tipus de pa",
      "Sègol sencer",
      "Integral",
      "Cocina",
      "Pernil extra",
    ]) {
      expect(text).not.toContain(other);
    }
    expect(text).not.toContain("Base imponible 10 %");
  });

  it("looks the names up in the fixed words' language when no names' language is given", () => {
    const text = printedLines(
      formatReceipt({
        result: BILINGUAL,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "ca-ES",
        printer: PRINTER_80,
      }),
    )
      .map((line) => line.trim().replace(/\s+/g, " "))
      .join("\n");
    expect(text).toMatch(/^Pa amb tomàquet 2 llesca 3,50$/mu);
    expect(text).toContain("Tipus de pa: Sègol sencer");
    expect(text).toMatch(/^Pernil extra × 2 0,50$/mu);
  });
});

describe("the top block is centred: logo, names, slogan, legal name and NIF, address, contact (W111)", () => {
  const ADDRESS = ["Calle Mayor 1", "28013 Madrid"] as const;
  const FULL_TRIM: ReceiptTrim = {
    ...TRIM,
    phone: "912 345 678",
    email: "hola@labuena.es",
  };

  /** A logo as tall and as wide as the paper allows, with a pattern a text band never has. */
  function logoFor(printer: EscSetting): MonoRaster {
    const widthDots = safeWidthDots(printer.paperWidth);
    const heightDots = LOGO_MAX_HEIGHT_DOTS;
    return {
      widthDots,
      heightDots,
      bits: new Uint8Array(Math.ceil(widthDots / 8) * heightDots).fill(0xa5),
    };
  }

  /** Each image from the QR on: a drawn line of text as what it reads, any other as its size. */
  function afterQr(bytes: Uint8Array): string[] {
    return fromQr(bytes)
      .filter((c) => c.name === "GS v 0")
      .slice(1)
      .map((c) => c.text ?? `<${c.widthDots}×${c.heightDots}>`);
  }

  it.each([PRINTER_58, PRINTER_80])(
    "prints the block in its order, every line centred, after the QR block on $paperWidth",
    (printer) => {
      const logo = logoFor(printer);
      const lines = afterQr(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receiptHeader: { tradingName: "Bar La Buena", printTradingName: true },
          receipt: FULL_TRIM,
          venueAddress: ADDRESS,
          logo,
          invoiceLocale: "es-ES",
          printer,
          duplicate: true,
        }),
      );
      const block = [
        centred(printer, "VERI*FACTU"),
        rule(printer),
        `<${logo.widthDots}×${logo.heightDots}>`,
        "",
        centred(printer, "Bar La Buena"),
        centred(printer, TRIM.headerSubtitle!),
        ...legal(printer),
        centred(printer, "Calle Mayor 1"),
        centred(printer, "28013 Madrid"),
        centred(printer, "Tel. 912 345 678"),
        centred(printer, "hola@labuena.es"),
        centred(printer, "DUPLICADO"),
        rule(printer),
        expect.stringMatching(/^Mesa 6 +Pedido 41$/u),
        printer === PRINTER_80
          ? expect.stringMatching(/^A\/1 +17 ago 2026, \d{2}:34$/u)
          : expect.stringMatching(/^A\/1 +17\/08\/2026 \d{2}:34$/u),
      ];
      expect(lines.slice(0, block.length)).toEqual(block);
    },
  );

  it.each([PRINTER_58, PRINTER_80])(
    "turns centring on before the logo and back off before the order line on $paperWidth",
    (printer) => {
      const logo = logoFor(printer);
      const commands = fromQr(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: FULL_TRIM,
          logo,
          invoiceLocale: "es-ES",
          printer,
        }),
      );
      const logoAt = commands.findIndex(
        (c) => c.widthDots === logo.widthDots && c.text === undefined,
      );
      expect(logoAt).toBeGreaterThan(0);
      const lastAlignBeforeLogo = commands
        .slice(0, logoAt)
        .filter((c) => c.name === "ESC a")
        .at(-1);
      expect([...lastAlignBeforeLogo!.bytes]).toEqual([0x1b, 0x61, 1]);
      expect(Buffer.from(commands[logoAt]!.bytes)).toEqual(Buffer.from(esc().bitmap(logo).bytes()));
      const nifAt = commands.findIndex((c) => c.text?.trim().endsWith("NIF: B12345678"));
      const orderAt = commands.findIndex((c) => /^Mesa 6 +Pedido 41$/u.test(c.text ?? ""));
      const aligns = commands.slice(nifAt, orderAt).filter((c) => c.name === "ESC a");
      expect(aligns.map((c) => [...c.bytes])).toEqual([[0x1b, 0x61, 0]]);
    },
  );

  it("prints the logo first, centred, on a sale with no QR", () => {
    const logo = logoFor(PRINTER_80);
    const commands = printedCommands(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: ISSUER,
        receipt: {},
        logo,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    ).filter((c) => c.name === "ESC a" || c.name === "GS v 0");
    expect([...commands[0]!.bytes]).toEqual([0x1b, 0x61, 1]);
    expect(commands[1]!.text).toBe("");
    expect(commands[2]).toMatchObject({ widthDots: logo.widthDots, heightDots: logo.heightDots });
    expect(commands[2]!.text).toBeUndefined();
    expect(commands[3]!.text).toBe("");
    expect(commands[4]!.text).toBe(legal(PRINTER_80)[0]);
  });

  it.each([
    { name: "nothing", receipt: {}, venueAddress: undefined, logo: undefined, extra: [] },
    {
      name: "a null logo and no address lines",
      receipt: {},
      venueAddress: [],
      logo: null,
      extra: [],
    },
    { name: "a phone", receipt: { phone: "912 345 678" }, extra: ["Tel. 912 345 678"] },
    { name: "an email", receipt: { email: "hola@labuena.es" }, extra: ["hola@labuena.es"] },
    {
      name: "a slogan",
      receipt: { headerSubtitle: "Desde 1952" },
      extra: [],
      before: ["Desde 1952"],
    },
    { name: "an address", receipt: {}, venueAddress: ["Calle Mayor 1"], extra: ["Calle Mayor 1"] },
  ])(
    "prints only the lines that are set: $name",
    ({ receipt, venueAddress, logo, extra, before }) => {
      const lines = afterQr(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt,
          ...(venueAddress === undefined ? {} : { venueAddress }),
          ...(logo === undefined ? {} : { logo }),
          invoiceLocale: "es-ES",
          printer: PRINTER_80,
        }),
      );
      const block = [
        ...(before ?? []).map((s) => centred(PRINTER_80, s)),
        ...legal(PRINTER_80),
        ...extra.map((s) => centred(PRINTER_80, s)),
      ];
      expect(lines.slice(0, block.length + 4)).toEqual([
        centred(PRINTER_80, "VERI*FACTU"),
        rule(PRINTER_80),
        ...block,
        rule(PRINTER_80),
        expect.stringMatching(/^Mesa 6 +Pedido 41$/u),
      ]);
    },
  );

  it("wraps a long address line like other text, each part centred and no word lost", () => {
    const long = "Polígono Industrial Las Mercedes, Nave 14, Calle de la Fundición 27";
    const lines = afterQr(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: {},
        venueAddress: [long],
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const start = lines.indexOf(legal(PRINTER_58).at(-1)!) + 1;
    const end = lines.indexOf(rule(PRINTER_58), start);
    const parts = lines.slice(start, end);
    expect(parts.length).toBeGreaterThan(1);
    for (const part of parts) expect(part).toBe(centred(PRINTER_58, part.trim()));
    expect(parts.map((part) => part.trim()).join(" ")).toBe(long);
  });

  it("keeps the goods, the VAT breakdown and the total in left-aligned columns", () => {
    const lines = afterQr(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: FULL_TRIM,
        venueAddress: ADDRESS,
        logo: logoFor(PRINTER_80),
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    const { columns } = textGrid(PRINTER_80.paperWidth, PRINTER_80.resolution);
    for (const start of ["Menú del día", "Agua mineral × 2", "Tipo", "A 21 %", "B 10 %", "TOTAL"]) {
      const line = lines.find((l) => l.startsWith(start));
      expect(line, start).toBeDefined();
      expect(line!.length, start).toBe(start === "TOTAL" ? Math.floor(columns / 2) : columns);
    }
  });

  it.each([PRINTER_58, PRINTER_80])(
    "centres the footer message, then returns to the left on $paperWidth",
    (printer) => {
      const commands = printedCommands(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: TRIM,
          invoiceLocale: "es-ES",
          printer,
        }),
      );
      const footerAt = commands.findIndex((c) => c.text?.trim() === TRIM.footerMessage);
      expect(commands[footerAt]!.text).toBe(centred(printer, TRIM.footerMessage!));
      const aligns = (from: typeof commands) =>
        from.filter((c) => c.name === "ESC a").map((c) => [...c.bytes]);
      expect(aligns(commands.slice(0, footerAt)).at(-1)).toEqual([0x1b, 0x61, 1]);
      expect(aligns(commands.slice(footerAt + 1))).toEqual([[0x1b, 0x61, 0]]);
    },
  );

  it("keeps the practice warning at the tear-off end left-aligned after a centred footer", () => {
    const lines = drawn(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
        simulated: true,
      }),
    );
    expect(lines.slice(-3)).toEqual([
      centred(PRINTER_80, TRIM.footerMessage!),
      rule(PRINTER_80),
      "DOCUMENTO DE PRUEBA",
    ]);
  });

  it.each(["es-ES", "ca-ES", "gl-ES", "eu-ES"])(
    "prints the phone under the receipt language's label in %s",
    (invoiceLocale) => {
      const lines = afterQr(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: { phone: "912 345 678" },
          invoiceLocale,
          printer: PRINTER_80,
        }),
      );
      expect(lines).toContain(centred(PRINTER_80, "Tel. 912 345 678"));
    },
  );
});

describe("relative variant names on paper", () => {
  it.each([PRINTER_58, PRINTER_80])(
    "wraps a complete frozen customer pair on $paperWidth",
    (printer) => {
      const descriptions = joinCustomerPresentationText(
        { "es-ES": "Seagrams Gin reserva especial de la casa" },
        { "es-ES": "Single con hielo y rodaja de lima" },
        "Single",
      );
      const lines = printedLines(
        formatReceipt({
          result: {
            ...FILED_WITHOUT_TEXT,
            lines: FILED_WITHOUT_TEXT.lines.map((line, index) =>
              index === 0 ? { ...line, descriptions } : line,
            ),
          },
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: "es-ES",
          printer,
        }),
      );
      const pairAt = lines.findIndex((line) => line.startsWith("Seagrams"));
      expect(
        lines.slice(
          pairAt,
          lines.findIndex((line, at) => at > pairAt && line.startsWith("Agua mineral × 2")),
        ),
      ).toEqual(
        printer.paperWidth === "58mm"
          ? [
              "Seagrams Gin reserva especial",
              "de la casa (Single con hielo y",
              "rodaja de lima)          12,10",
            ]
          : [
              "Seagrams Gin reserva especial de la casa",
              "(Single con hielo y rodaja de lima)  12,10",
            ],
      );
      expect(lines.map((line) => line.trim()).join(" ")).toContain(
        "Seagrams Gin reserva especial de la casa (Single con hielo y rodaja de lima)",
      );
    },
  );
});

describe("the roll's spacing and rule (A497)", () => {
  const LOGO: MonoRaster = { widthDots: 64, heightDots: 8, bits: new Uint8Array(64).fill(0xa5) };
  const images = (bytes: Uint8Array): string[] =>
    printedCommands(bytes)
      .filter((c) => c.name === "GS v 0")
      .map((c) => c.text ?? (c.widthDots === LOGO.widthDots ? "<LOGO>" : "<QR>"));

  it.each([PRINTER_58, PRINTER_80])(
    "prints a rule across the $paperWidth roll's text width directly above TOTAL",
    (printer) => {
      const lines = images(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: {},
          invoiceLocale: "es-ES",
          printer,
        }),
      );
      const { columns } = textGrid(printer.paperWidth, printer.resolution);
      const total = lines.findIndex((line) => line.startsWith("TOTAL"));
      expect(lines[total - 1]).toBe("-".repeat(columns));
      expect(lines[total - 2]).toBe("  4,40 € por unidad");
      expect(lines[total - 3]).toMatch(/^Agua mineral × 2 +8,80$/u);
    },
  );

  it.each([
    { name: "a simplified invoice with no QR", result: NO_QR_SALE, before: [] as string[] },
    {
      name: "a full invoice",
      result: { ...NO_QR_SALE, invoiceType: "F1" as const },
      before: [] as string[],
    },
  ])("puts one blank line above and below the logo on $name", ({ result, before }) => {
    const lines = images(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        logo: LOGO,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(lines.slice(0, before.length + 4)).toEqual([
      ...before,
      "",
      "<LOGO>",
      "",
      legal(PRINTER_80)[0],
    ]);
    expect(lines.some((line) => /^FACTURA +A\/1$/u.test(line))).toBe(result.invoiceType === "F1");
  });

  it("keeps the rule, and adds no blank line, between the QR legend and the logo", () => {
    const lines = images(
      formatReceipt({
        result: FILED_SALE,
        issuer: ISSUER,
        receipt: {},
        logo: LOGO,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    const logoAt = lines.indexOf("<LOGO>");
    expect(lines.slice(logoAt - 2, logoAt + 3)).toEqual([
      centred(PRINTER_80, "VERI*FACTU"),
      rule(PRINTER_80),
      "<LOGO>",
      "",
      legal(PRINTER_80)[0],
    ]);
  });

  it.each([undefined, null])("adds no blank line where a %s logo draws nothing", (logo) => {
    const lines = images(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: ISSUER,
        receipt: {},
        ...(logo === undefined ? {} : { logo }),
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    );
    expect(lines[0]).toBe(legal(PRINTER_80)[0]);
  });
});

describe("the top block on a narrow roll (A497)", () => {
  it("keeps the tax ID with its label and the phone whole, each on its own line", () => {
    const lines = printedLines(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: ISSUER,
        receipt: { phone: "912 345 678", email: "reservas@charcuterialabuena.es" },
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    expect(lines.slice(0, 4)).toEqual([
      centred(PRINTER_58, ISSUER.venueName),
      centred(PRINTER_58, `NIF: ${ISSUER.nif}`),
      centred(PRINTER_58, "Tel. 912 345 678"),
      centred(PRINTER_58, "reservas@charcuterialabuena.es"),
    ]);
  });

  it("prints the name and the tax ID on their own lines even where they would fit on one", () => {
    const lines = printedLines(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: { venueName: "La Buena", nif: "B12345678" },
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    expect(lines.slice(0, 2)).toEqual([
      centred(PRINTER_58, "La Buena"),
      centred(PRINTER_58, "NIF: B12345678"),
    ]);
  });

  it("wraps the owner's own text word by word, keeping every separator the owner typed", () => {
    const owner = "Bar · Restaurante · Cafetería tradicional desde 1952";
    const lines = printedLines(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: ISSUER,
        receipt: { headerSubtitle: owner, footerMessage: owner },
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const wrapped = [
      centred(PRINTER_58, "Bar · Restaurante · Cafetería"),
      centred(PRINTER_58, "tradicional desde 1952"),
    ];
    expect(lines.slice(0, 2)).toEqual(wrapped);
    const footer = lines.lastIndexOf(wrapped[0]!);
    expect(footer).toBeGreaterThan(1);
    expect(lines.slice(footer, footer + 2)).toEqual(wrapped);
  });

  it("wraps the order line word by word", () => {
    const lines = printedLines(
      formatReceipt({
        result: {
          ...NO_QR_SALE,
          orderLabel: "Terraza interior · Mesa del fondo junto a la ventana 6",
        },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const at = lines.indexOf("Terraza interior · Mesa del");
    expect(at).toBeGreaterThan(-1);
    expect(lines[at + 1]).toBe("fondo junto a la ventana 6");
    expect(lines[at + 2]).toBe(`${" ".repeat(21)}Pedido 41`);
  });
});

describe("TOTAL drawn double size", () => {
  function doubleLines(result: TillSaleResult, printer: EscSetting): string[] {
    return printedCommands(
      formatReceipt({ result, issuer: ISSUER, receipt: {}, invoiceLocale: "es-ES", printer }),
    )
      .filter((command) => command.heightDots === 60)
      .map((command) => (command.text ?? "<not text>").trim().replace(/\s+/g, " "));
  }

  it.each([PRINTER_58, PRINTER_80])(
    "draws TOTAL double size on one line when it fits ($paperWidth)",
    (printer) => {
      expect(doubleLines(FILED_WITHOUT_TEXT, printer)).toEqual(["TOTAL 20,90 €"]);
    },
  );

  it("puts a wide TOTAL's amount on its own double line on 58 mm", () => {
    const result = { ...FILED_WITHOUT_TEXT, total: "10000.00" };
    expect(doubleLines(result, PRINTER_58)).toEqual(["TOTAL", "10.000,00 €"]);
    const amountLine = printedCommands(
      formatReceipt({
        result,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    ).filter((command) => command.heightDots === 60)[1]!;
    expect(amountLine.text).toBe(`${" ".repeat(4)}10.000,00 €`);
  });

  it("keeps a wide TOTAL on one double line on 80 mm", () => {
    expect(doubleLines({ ...FILED_WITHOUT_TEXT, total: "10000.00" }, PRINTER_80)).toEqual([
      "TOTAL 10.000,00 €",
    ]);
  });

  it("prints TOTAL at normal size when even its amount is wider than half the paper", () => {
    const huge = { ...FILED_WITHOUT_TEXT, total: "1234567890123.00" };
    const bytes = formatReceipt({
      result: huge,
      issuer: ISSUER,
      receipt: {},
      invoiceLocale: "es-ES",
      printer: PRINTER_58,
    });
    expect(decodeTicket(bytes)).toContain("1.234.567.890.123,00 €");
    expect(doubleLines(huge, PRINTER_58)).toEqual([]);
  });
});

describe("a long name in the business block wraps in bold (A663)", () => {
  it.each([
    {
      who: "trading name",
      name: "Restaurante y Marisquería La Gran Bahía del Mediterráneo Sur",
      receiptHeader: {
        tradingName: "Restaurante y Marisquería La Gran Bahía del Mediterráneo Sur",
        printTradingName: true,
      },
      issuer: ISSUER,
    },
    {
      who: "legal name",
      name: "Sociedad Cooperativa de Hostelería La Gran Bahía del Sur, SL",
      receiptHeader: undefined,
      issuer: {
        ...ISSUER,
        venueName: "Sociedad Cooperativa de Hostelería La Gran Bahía del Sur, SL",
      },
    },
  ])("wraps a 60-character $who on 58 mm over bold lines that read back as its words", (c) => {
    expect(c.name).toHaveLength(60);
    const commands = printedCommands(
      formatReceipt({
        result: NO_QR_SALE,
        issuer: c.issuer,
        receiptHeader: c.receiptHeader,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    ).filter((command) => command.text !== undefined && command.text.trim() !== "");
    const grid = esc(PRINTER_58).grid;
    const words = c.name.split(" ");
    const first = commands.findIndex((command) => command.text!.trim().startsWith(words[0]!));
    const lines: string[] = [];
    for (const command of commands.slice(first)) {
      if (lines.join(" ").split(" ").length >= words.length) break;
      lines.push(command.text!.trim());
      expect(command.bytes.subarray(8), command.text).toEqual(
        drawTextBand(command.text!.trim(), grid, "center", { bold: true }),
      );
    }
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.join(" ")).toBe(c.name);
  });
});

describe("the simplified receipt's own layout (A663)", () => {
  const ONE_RATE: TillSaleResult = {
    locale: "es-ES",
    orderLabel: "Mesa 12",
    orderNumber: 112,
    invoiceNumber: "T-2026/000112",
    issuedAt: "2026-10-13T16:53:00.000Z",
    total: "39.00",
    vatBreakdown: [{ rate: "10.00", base: "35.45", tax: "3.55" }],
    lines: [
      {
        descriptions: { "es-ES": "Bloody Mary" },
        unitName: { es: "ud" },
        quantity: "1",
        gross: "15.00",
      },
      {
        descriptions: { "es-ES": "Agua, pan y aceite" },
        unitName: { es: "ud" },
        quantity: "4",
        gross: "24.00",
        unitPriceGross: "6.00",
      },
    ],
    tender: { method: "cash", change: "11.00" },
    qr: "https://example.invalid/qr",
    qrText: { caption: "QR tributario:", legend: "VERI*FACTU" },
  };

  const squeezed = (result: TillSaleResult, printer: EscSetting): string[] =>
    printedLines(
      formatReceipt({ result, issuer: ISSUER, receipt: {}, invoiceLocale: "es-ES", printer }),
    ).map((line) => line.trim().replace(/\s+/g, " "));

  it.each([PRINTER_58, PRINTER_80])(
    "lays out a one-rate simplified receipt as approved ($paperWidth)",
    (printer) => {
      const lines = squeezed(ONE_RATE, printer);
      const at = (prefix: string) => lines.findIndex((line) => line.startsWith(prefix));
      const number = at("T-2026/000112");
      if (printer === PRINTER_80) {
        expect(lines[number]).toMatch(/^T-2026\/000112 13 oct 2026, \d{2}:53$/u);
      } else {
        // 13 + 2 + 16 characters do not fit 30 columns: the date moves to its own line.
        expect(lines[number]).toBe("T-2026/000112");
        expect(lines[number + 1]).toMatch(/^13\/10\/2026 \d{2}:53$/u);
      }
      const heading = lines.indexOf("Mesa 12 Pedido 112");
      expect(heading).toBe(number - 1);
      expect(lines).toContain("Bloody Mary 15,00");
      expect(lines).toContain("Agua, pan y aceite × 4 24,00");
      expect(lines).toContain("TOTAL 39,00 €");
      expect(lines).toContain("Tipo Base IVA Total");
      expect(lines).toContain("10 % 35,45 3,55 39,00");
      expect(lines).not.toContain("Factura T-2026/000112");
      expect(lines.some((line) => line.startsWith("Fecha"))).toBe(false);
      expect(lines.some((line) => line.startsWith("Factura simplificada"))).toBe(false);
      expect(number).toBeLessThan(at("Bloody Mary"));
      expect(at("Bloody Mary")).toBeLessThan(at("TOTAL"));
      expect(at("TOTAL")).toBeLessThan(at("Tipo"));
      expect(at("Tipo")).toBeLessThan(at("10 %"));
      expect(at("10 %")).toBeLessThan(at("Efectivo"));
      expect(at("VERI*FACTU")).toBeGreaterThanOrEqual(0);
      expect(at("VERI*FACTU")).toBeLessThan(heading);
    },
  );

  it.each([PRINTER_58, PRINTER_80])(
    "prints a count in «ud» with no unit name and keeps any other unit's name ($paperWidth)",
    (printer) => {
      const lines = squeezed(
        {
          ...ONE_RATE,
          lines: [
            ONE_RATE.lines[1]!,
            {
              descriptions: { "es-ES": "Jamón ibérico" },
              unitName: { es: "kg" },
              quantity: "0.35",
              gross: "15.00",
            },
          ],
        },
        printer,
      );
      expect(lines.some((line) => line.startsWith("Agua, pan y aceite × 4"))).toBe(true);
      expect(lines.some((line) => line.startsWith("Jamón ibérico 0,35 kg"))).toBe(true);
      expect(lines.some((line) => line.includes("4 ud"))).toBe(false);
    },
  );

  const headingRow = (
    invoiceNumber: string,
    invoiceType: TillSaleResult["invoiceType"] = ONE_RATE.invoiceType,
  ): [string, string | undefined] => {
    const lines = printedLines(
      formatReceipt({
        result: { ...ONE_RATE, orderLabel: null, invoiceNumber, invoiceType },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_58,
      }),
    );
    const at = lines.findIndex((line) => /^ +Pedido 112$/u.test(line)) + 1;
    expect(at, "the order line").toBeGreaterThan(0);
    return [lines[at]!, lines[at + 1]];
  };

  it("puts the date on its own right-aligned line when two spaces would not separate it from the number (58mm)", () => {
    const [heading, next] = headingRow("T-2026/000112");
    expect(heading).toBe("T-2026/000112");
    expect(next).toHaveLength(30);
    expect(next).toMatch(/^ +13\/10\/2026 \d{2}:53$/u);
  });

  it("keeps a full invoice's date on its own captioned line under FACTURA (58mm)", () => {
    const [heading, next] = headingRow("T/112", "F1");
    expect(heading).toMatch(/^FACTURA +T\/112$/u);
    expect(next).toMatch(/^Fecha +13 oct 2026, \d{2}:53$/u);
  });

  it("keeps the number and the date on one line when two spaces fit between them (58mm)", () => {
    const [heading] = headingRow("T-2026/00112");
    expect(heading).toMatch(/^T-2026\/00112 {2}13\/10\/2026 \d{2}:53$/u);
    expect(heading).toHaveLength(30);
  });

  it("draws TOTAL double size and rules off the items before it", () => {
    const commands = printedCommands(
      formatReceipt({
        result: ONE_RATE,
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    ).filter((command) => command.text !== undefined && command.text.trim() !== "");
    const total = commands.findIndex((command) => command.text!.trim().startsWith("TOTAL"));
    expect(commands[total - 1]!.text!.trim()).toMatch(/^-+$/);
    expect(commands[total - 2]!.text!.trim()).toBe("6,00 € por unidad");
    expect(commands[total - 3]!.text!.trim().replace(/\s+/g, " ")).toBe(
      "Agua, pan y aceite × 4 24,00",
    );
    const grid = esc(PRINTER_80).grid;
    expect(commands[total]!.bytes.subarray(8)).not.toEqual(
      drawTextBand(commands[total]!.text!, grid),
    );
  });

  it("prints a tax-table row for each of several rates", () => {
    const lines = squeezed(FILED_WITHOUT_TEXT, PRINTER_80);
    expect(lines).toEqual(
      expect.arrayContaining([
        "Tipo Base IVA Total",
        "A 21 % 10,00 2,10 12,10",
        "B 10 % 8,00 0,80 8,80",
      ]),
    );
    expect(lines.some((line) => line.includes("incluido"))).toBe(false);
    expect(lines.findIndex((l) => l.startsWith("TOTAL"))).toBeLessThan(
      lines.findIndex((l) => l.startsWith("A 21 %")),
    );
    expect(lines.findIndex((l) => l.startsWith("B 10 %"))).toBeLessThan(
      lines.findIndex((l) => l.startsWith("Efectivo")),
    );
  });

  it.each([PRINTER_58, PRINTER_80])(
    "prints no tax table on a zero-total sale ($paperWidth)",
    (printer) => {
      const lines = squeezed(
        {
          ...ONE_RATE,
          total: "0.00",
          vatBreakdown: [],
          lines: [{ ...ONE_RATE.lines[0]!, gross: "0.00" }],
          tender: { method: "cash", change: "0.00" },
        },
        printer,
      );
      expect(lines).toContain("TOTAL 0,00 €");
      expect(lines.some((line) => /^(Tipo|Base|IVA)\b/u.test(line))).toBe(false);
    },
  );

  it.each([PRINTER_58, PRINTER_80])(
    "prints a bill-wide discount without € after the items and before the rule ($paperWidth)",
    (printer) => {
      const lines = squeezed(
        {
          ...ONE_RATE,
          total: "35.10",
          vatBreakdown: [{ rate: "10.00", base: "31.91", tax: "3.19" }],
          billAdjustments: [{ kind: "discount", percentBp: 1000, amount: "3.90" }],
          tender: { method: "cash", change: "14.90" },
        },
        printer,
      );
      const discount = lines.indexOf("Descuento 10 % -3,90");
      expect(discount).toBeGreaterThan(lines.indexOf("Agua, pan y aceite × 4 24,00"));
      expect(lines[discount + 1]).toMatch(/^-+$/);
      expect(lines[discount + 2]).toBe("TOTAL 35,10 €");
    },
  );

  it("prints a weighed line whole on 58 mm", () => {
    const lines = squeezed(
      {
        ...ONE_RATE,
        total: "8.40",
        vatBreakdown: [{ rate: "10.00", base: "7.64", tax: "0.76" }],
        lines: [
          {
            descriptions: { "es-ES": "Jamón ibérico" },
            unitName: { es: "kg" },
            quantity: "0.35",
            gross: "8.40",
          },
        ],
        tender: { method: "cash", change: "1.60" },
      },
      PRINTER_58,
    );
    expect(lines).toContain("Jamón ibérico 0,35 kg 8,40");
  });
});

describe("a rule between TOTAL and the tax table on a simplified receipt (owner, 2026-11-05)", () => {
  it.each([PRINTER_58, PRINTER_80])(
    "prints it on a simplified receipt on $paperWidth",
    (printer) => {
      const lines = printedLines(
        formatReceipt({
          result: FILED_SALE,
          issuer: ISSUER,
          receipt: TRIM,
          invoiceLocale: "es-ES",
          printer,
        }),
      );
      const totalAt = lines.findIndex((line) => line.trim().startsWith("TOTAL"));
      const taxAt = lines.findIndex((line) => line.startsWith("Tipo "));
      expect(totalAt).toBeGreaterThan(0);
      expect(lines[taxAt - 1]).toBe(rule(printer));
      expect(lines.slice(totalAt, taxAt - 1).every((line) => /TOTAL|€/.test(line))).toBe(true);
      expect(taxAt - 1 - totalAt).toBeLessThanOrEqual(2);
    },
  );
});

describe("the full invoice's item table on roll paper (A663)", () => {
  it("prints the 80 mm table's header and its first row", () => {
    const lines = printedLines(formatReceipt(FULL_INVOICE_FIXTURE));
    expect(lines).toContain("Uds Concepto           Precio Importe  IVA");
    expect(lines).toContain("  1 Menú del día con    10,00   10,00 21 %");
  });

  it.each([
    {
      printer: PRINTER_80,
      rows: ["200 g Iberian ham with    81,82/kg   16,36", "      olive bread"],
    },
    {
      printer: PRINTER_58,
      rows: ["200 g Iberian ham with olive", "      bread", "              81,82/kg   16,36"],
    },
  ])("reads a weighed dish in grams and prices it per kg on $printer.paperWidth", (paper) => {
    const input = structuredClone(FULL_INVOICE_FIXTURE);
    input.printer = paper.printer;
    input.result.lines = [
      {
        descriptions: { "es-ES": "Iberian ham with olive bread" },
        quantity: "0.2",
        unitName: { es: "kg" },
        hardwareUnit: "kg",
        gross: "18.00",
        net: { unitPrice: "81.82", priceQuantity: "1.000", base: "16.36", tax: "1.64", rate: "10" },
      },
    ];
    const lines = printedLines(formatReceipt(input));
    const at = lines.findIndex((line) => line.includes("200 g"));
    expect(lines.slice(at, at + paper.rows.length)).toEqual(paper.rows);
  });

  it("prints a line whose unit's abbreviation nearly fills a 58 mm roll", () => {
    const input = structuredClone(FULL_INVOICE_FIXTURE);
    input.printer = { paperWidth: "58mm", resolution: "203dpi" };
    input.result.lines[0]!.unitName = { es: "raciones de menú degustación" };
    const lines = printedLines(formatReceipt(input));
    expect(lines).toContain("1 raciones de menú degustación");
  });
});

describe("guests and the amount per person on roll paper", () => {
  it("drops the amount to its own line on 58 mm", () => {
    const lines = printedLines(
      formatReceipt({
        ...FULL_INVOICE_FIXTURE,
        guests: 4,
        printer: { paperWidth: "58mm", resolution: "180dpi" },
      }),
    );
    const at = lines.findIndex((line) => line.includes("4 comensales · por persona"));
    expect(at).toBeGreaterThan(-1);
    expect(lines[at]).not.toContain("4,92 €");
    expect(lines[at + 1]).toContain("4,92 €");
  });

  it("prints the amount on the same line on 80 mm", () => {
    const lines = printedLines(formatReceipt({ ...FULL_INVOICE_FIXTURE, guests: 4 }));
    expect(lines.find((line) => line.includes("4 comensales · por persona"))).toMatch(
      /4 comensales · por persona +4,92 €$/u,
    );
  });
});

describe("the header rows on paper (A754)", () => {
  const header = (
    printer: EscSetting,
    result: Partial<TillSaleResult>,
  ): { lines: string[]; at: number } => {
    const lines = printedLines(
      formatReceipt({
        result: {
          ...FILED_SALE,
          invoiceType: "F2",
          orderLabel: "Mesa 12",
          orderNumber: 123,
          invoiceNumber: "T/123",
          ...result,
        },
        issuer: ISSUER,
        receipt: {},
        invoiceLocale: "es-ES",
        printer,
      }),
    );
    return { lines, at: lines.findIndex((line) => line.endsWith("Pedido 123")) };
  };
  const WORDS = /^1[78] ago 2026, \d{2}:34$/u;
  const NUMBERS = /^1[78]\/08\/2026 \d{2}:34$/u;

  it.each([
    { printer: PRINTER_58, columns: 30, date: NUMBERS },
    { printer: PRINTER_80, columns: 42, date: WORDS },
  ])(
    "prints the order, then the number and the date on one line, on $printer.paperWidth",
    ({ printer, columns, date }) => {
      const { lines, at } = header(printer, {});
      expect(lines[at]).toMatch(/^Mesa 12 +Pedido 123$/u);
      expect(lines[at]).toHaveLength(columns);
      const [number, ...rest] = lines[at + 1]!.split(/ {2,}/u);
      expect(number).toBe("T/123");
      expect(rest.join("  ")).toMatch(date);
      expect(lines[at + 1]).toHaveLength(columns);
      expect(lines.some((line) => line.startsWith("Factura simplificada"))).toBe(false);
    },
  );

  it("drops the numeric date to its own right-aligned line beside a 13-character number (58mm)", () => {
    const { lines, at } = header(PRINTER_58, { invoiceNumber: "T-S123456/123" });
    expect(lines[at + 1]).toBe("T-S123456/123");
    expect(lines[at + 2]).toHaveLength(30);
    expect(lines[at + 2]!.trimStart()).toMatch(NUMBERS);
    expect(lines[at + 2]!.startsWith(" ")).toBe(true);
  });

  it.each([
    { printer: PRINTER_58, columns: 30 },
    { printer: PRINTER_80, columns: 42 },
  ])("puts a table-less order on the right on $printer.paperWidth", ({ printer, columns }) => {
    const { lines, at } = header(printer, { orderLabel: null });
    expect(lines[at]).toMatch(/^ +Pedido 123$/u);
    expect(lines[at]).toHaveLength(columns);
  });

  it.each([PRINTER_58, PRINTER_80])(
    "keeps a full invoice's FACTURA and Fecha on two lines on $paperWidth",
    (printer) => {
      const { lines, at } = header(printer, {
        invoiceType: "F1",
        invoiceNumber: "FF/1",
        issuedAt: "2026-08-17T22:34:00.000Z",
        issuedOffsetMinutes: 120,
      });
      expect(lines.slice(at + 1, at + 3).map((line) => line.replace(/ +/gu, " "))).toEqual([
        "FACTURA FF/1",
        "Fecha 18 ago 2026, 00:34",
      ]);
    },
  );
});

describe("a takeaway sale's printed receipt", () => {
  // Fails if the printed receipt of a takeaway sale stops saying so under its order line, says it
  // in a language other than the receipt's, or an eat-in receipt gains the line.
  it.each(
    [PRINTER_58, PRINTER_80].flatMap((printer) =>
      [
        { invoiceLocale: "es-ES", words: "Para llevar", order: "Pedido 41" },
        { invoiceLocale: "en-GB", words: "Take away", order: "Order 41" },
        { invoiceLocale: "ca-ES-valencia", words: "Per a emportar", order: "Comanda 41" },
      ].map((language) => ({ printer, ...language })),
    ),
  )(
    "says $words under the order line on $printer.paperWidth paper",
    ({ printer, invoiceLocale, words, order }) => {
      const input = (result: TillSaleResult) => ({
        result,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale,
        printer,
      });
      const eatIn = printedLines(formatReceipt(input(FILED_SALE))).map((line) => line.trim());
      const takeaway = printedLines(formatReceipt(input({ ...FILED_SALE, takeAway: true }))).map(
        (line) => line.trim(),
      );
      expect(eatIn).not.toContain(words);
      const at = eatIn.findIndex((line) => line.endsWith(order));
      expect(at).toBeGreaterThan(-1);
      expect(takeaway).toEqual([...eatIn.slice(0, at + 1), words, ...eatIn.slice(at + 1)]);
    },
  );
});

describe("simplified receipt: price each and rate letters", () => {
  const ONE_RATE = [{ rate: "10", base: "4.91", tax: "0.49" }];
  const TWO_RATES = [
    { rate: "10", base: "5.00", tax: "0.50" },
    { rate: "21", base: "2.23", tax: "0.47" },
  ];
  const simplified = (
    lines: TillSaleResult["lines"],
    vatBreakdown: TillSaleResult["vatBreakdown"] = ONE_RATE,
    extra: Partial<TillSaleResult> = {},
  ): TillSaleResult => ({ ...FILED_SALE, invoiceType: "F2", lines, vatBreakdown, ...extra });
  const print = (result: TillSaleResult, printer: EscSetting = PRINTER_80): string[] =>
    printedLines(
      formatReceipt({ result, issuer: ISSUER, receipt: TRIM, invoiceLocale: "es-ES", printer }),
    );
  const lineAfter = (lines: string[], name: string): string =>
    lines[lines.findIndex((line) => line.includes(name)) + 1]!;
  const lineWith = (lines: string[], text: string): string =>
    lines.find((line) => line.includes(text))!;
  const mahou = (
    quantity: string,
    gross: string,
    unitPriceGross = "2.70",
  ): TillSaleResult["lines"][number] => ({
    descriptions: { "es-ES": "Mahou caña" },
    quantity,
    gross,
    unitPriceGross,
    parentLineNo: null,
  });
  const mixed: TillSaleResult["lines"] = [
    {
      descriptions: { "es-ES": "Tortilla" },
      quantity: "1",
      gross: "4.50",
      listGross: "5.00",
      vatRate: "10.00",
      parentLineNo: null,
      adjustments: [{ kind: "discount", percentBp: 1000, amount: "0.50" }],
    },
    {
      descriptions: { "es-ES": "Extra queso" },
      quantity: "1",
      gross: "1.00",
      vatRate: "10.00",
      parentLineNo: 1,
    },
    { ...mahou("1", "2.70"), vatRate: "21.00" },
  ];

  it("prints the price each under a line of two", () => {
    const after = lineAfter(print(simplified([mahou("2", "5.40")])), "Mahou caña");
    expect(after).toMatch(/^ +2,70 € por unidad$/u);
  });

  it("prints a weighed line's price per its unit", () => {
    const lines = print(
      simplified([
        {
          descriptions: { "es-ES": "Jamón" },
          quantity: "0.5",
          unitName: { "es-ES": "kg" },
          gross: "12.00",
          unitPriceGross: "24.00",
          parentLineNo: null,
        },
      ]),
    );
    expect(lineAfter(lines, "Jamón")).toMatch(/^ +24,00 € \/ kg$/u);
  });

  it("prints a line counted in the each unit's name as a count", () => {
    const lines = print(simplified([{ ...mahou("2", "5.40"), unitName: { es: "ud" } }]));
    expect(lineAfter(lines, "Mahou caña")).toMatch(/^ +2,70 € por unidad$/u);
  });

  it("prints no price each when it does not divide exactly", () => {
    expect(print(simplified([mahou("3", "10.00", "3.33")])).join("\n")).not.toContain("por unidad");
  });

  it("prints no price each for one", () => {
    expect(print(simplified([mahou("1", "2.70")])).join("\n")).not.toContain("por unidad");
  });

  it("prints no price each for a weighed line that was not charged its price times its weight", () => {
    const lines = print(
      simplified([
        {
          descriptions: { "es-ES": "Jamón" },
          quantity: "0.333",
          unitName: { "es-ES": "kg" },
          gross: "7.98",
          unitPriceGross: "24.00",
          parentLineNo: null,
        },
      ]),
    );
    expect(lines.join("\n")).not.toContain("/ kg");
  });

  it("prints no price each for a free line", () => {
    expect(print(simplified([mahou("2", "0.00", "0.00")])).join("\n")).not.toContain("por unidad");
  });

  it.each([
    ["in full", "-5.00"],
    ["in part", "-3.00"],
  ])("prints no price each on a corrective that returns money %s", (_, gross) => {
    const corrective = simplified(
      [
        {
          descriptions: { "es-ES": "Croquetas" },
          quantity: "-1",
          gross,
          unitPriceGross: gross.slice(1),
          parentLineNo: null,
        },
      ],
      ONE_RATE,
      {
        invoiceType: "R5",
        corrects: { invoiceNumber: "T-2026-000041", issuedAt: "2026-10-14T20:00:00.000Z" },
      },
    );
    const lines = print(corrective);
    expect(lineWith(lines, "Croquetas")).toMatch(/^Croquetas × -1 +-\d,00$/u);
    expect(lines.join("\n")).not.toContain("por unidad");
  });

  it("uses the list price before a discount", () => {
    const lines = print(
      simplified([
        {
          ...mahou("2", "5.40"),
          listGross: "6.00",
          listUnitPriceGross: "3.00",
          adjustments: [{ kind: "discount", amount: "0.60" }],
        },
      ]),
    );
    expect(lineAfter(lines, "Mahou caña")).toMatch(/^ +3,00 € por unidad$/u);
  });

  const ham = {
    descriptions: { "es-ES": "Ham" },
    unitName: { "es-ES": "kg" },
    hardwareUnit: "kg" as const,
    unitPriceGross: "90.00",
    parentLineNo: null,
  };

  it("prints a discounted weighed dish's price per kilogram above its discount", () => {
    const lines = print(
      simplified([
        {
          ...ham,
          quantity: "0.2",
          gross: "16.20",
          unitPriceGross: "81.00",
          listGross: "18.00",
          listUnitPriceGross: "90.00",
          adjustments: [{ kind: "discount", percentBp: 1000, amount: "1.80" }],
        },
      ]),
    );
    expect(lineWith(lines, "Ham")).toMatch(/^Ham 200 g +18,00$/u);
    expect(lineAfter(lines, "Ham")).toMatch(/^ +90,00 € \/ kg$/u);
    expect(lineAfter(lines, "90,00 € / kg")).toMatch(/^ +Descuento 10 % +-1,80$/u);
  });

  it("prints a weighed dish given back in grams, with no price per kilogram", () => {
    const lines = print(
      simplified([{ ...ham, quantity: "-0.35", gross: "-31.50" }], ONE_RATE, {
        invoiceType: "R5",
        corrects: { invoiceNumber: "T-2026-000041", issuedAt: "2026-10-14T20:00:00.000Z" },
      }),
    );
    expect(lineWith(lines, "Ham")).toMatch(/^Ham -350 g +-31,50$/u);
    expect(lines.join("\n")).not.toContain("/ kg");
  });

  it("letters each line by its rate on a mixed-rate bill", () => {
    const lines = print(simplified(mixed, TWO_RATES));
    expect(lineWith(lines, "Tortilla")).toMatch(/ 5,00 A$/u);
    expect(lineWith(lines, "Extra queso")).toMatch(/ 1,00 A$/u);
    expect(lineWith(lines, "Descuento 10 %")).toMatch(/ -0,50 A$/u);
    expect(lineWith(lines, "Mahou caña")).toMatch(/ 2,70 B$/u);
  });

  it("prints no letter on a dish's discount that also covers an extra at another rate", () => {
    const lines = print(
      simplified(
        [
          {
            descriptions: { "es-ES": "Margherita" },
            quantity: "1",
            gross: "0.00",
            listGross: "9.00",
            vatRate: "21.00",
            parentLineNo: null,
            adjustments: [{ kind: "discount", percentBp: 10000, amount: "10.50" }],
          },
          {
            descriptions: { "es-ES": "Aceitunas aliñadas" },
            quantity: "1",
            gross: "0.00",
            listGross: "1.50",
            vatRate: "10.00",
            parentLineNo: 1,
          },
        ],
        TWO_RATES,
      ),
    );
    expect(lineWith(lines, "Margherita")).toMatch(/ 9,00 B$/u);
    expect(lineWith(lines, "Aceitunas aliñadas")).toMatch(/ 1,50 A$/u);
    expect(lineWith(lines, "Descuento 100 %")).toMatch(/ -10,50$/u);
  });

  it("letters an extra's own discount by the extra's rate", () => {
    const lines = print(
      simplified(
        [
          {
            descriptions: { "es-ES": "Margherita" },
            quantity: "1",
            gross: "9.00",
            vatRate: "21.00",
            parentLineNo: null,
          },
          {
            descriptions: { "es-ES": "Aceitunas aliñadas" },
            quantity: "1",
            gross: "0.00",
            listGross: "1.50",
            vatRate: "10.00",
            parentLineNo: 1,
            adjustments: [{ kind: "discount", percentBp: 10000, amount: "1.50" }],
          },
        ],
        TWO_RATES,
      ),
    );
    expect(lineWith(lines, "Descuento 100 %")).toMatch(/ -1,50 A$/u);
  });

  it("prints no letters on a single-rate bill", () => {
    const lines = print(
      simplified(
        mixed.map((line) => ({ ...line, vatRate: "10.00" })),
        ONE_RATE,
      ),
    );
    expect(lineWith(lines, "Tortilla")).toMatch(/ 5,00$/u);
    expect(lineWith(lines, "Extra queso")).toMatch(/ 1,00$/u);
    expect(lineWith(lines, "Descuento 10 %")).toMatch(/ -0,50$/u);
    expect(lineWith(lines, "Mahou caña")).toMatch(/ 2,70$/u);
  });

  it("prints no letter on a bill-wide discount", () => {
    const lines = print(
      simplified(
        mixed.map((line) => {
          const plain = { ...line };
          delete plain.adjustments;
          delete plain.listGross;
          return plain;
        }),
        TWO_RATES,
        { billAdjustments: [{ kind: "discount", amount: "0.80" }] },
      ),
    );
    expect(lineWith(lines, "Tortilla")).toMatch(/ 4,50 A$/u);
    expect(lineWith(lines, "Descuento")).toMatch(/ -0,80$/u);
  });

  it("fits 58 mm", () => {
    const lines = print(
      simplified(
        [
          ...mixed.slice(0, 2),
          { ...mahou("1", "1234.56"), vatRate: "21.00" },
          { ...mahou("2", "5.40"), vatRate: "21.00" },
        ],
        TWO_RATES,
      ),
      PRINTER_58,
    );
    const rules = lines.flatMap((line, at) => (/^-+$/u.test(line) ? [at] : []));
    expect(lines.slice(rules[2]! + 1, rules[3])).toEqual([
      "Tortilla                5,00 A",
      "  Extra queso           1,00 A",
      "  Descuento 10 %       -0,50 A",
      "Mahou caña           1234,56 B",
      "Mahou caña × 2          5,40 B",
      "  2,70 € por unidad",
    ]);
  });
});

describe("simplified receipt: tax table", () => {
  const santet: TillSaleResult = {
    ...FILED_SALE,
    invoiceType: "F2",
    total: "26.50",
    vatBreakdown: [{ rate: "10", base: "24.09", tax: "2.41" }],
    lines: [
      {
        descriptions: { "es-ES": "Bocadillo de jamón" },
        quantity: "1",
        gross: "26.50",
        vatRate: "10.00",
        parentLineNo: null,
      },
    ],
    tender: { method: "card", reference: null, tip: "0.00", charged: "26.50" },
  };
  const mixed: TillSaleResult = {
    ...santet,
    total: "33.76",
    vatBreakdown: [
      { rate: "10", base: "24.09", tax: "2.41" },
      { rate: "21", base: "6.00", tax: "1.26" },
    ],
    lines: [
      ...santet.lines,
      {
        descriptions: { "es-ES": "Vino" },
        quantity: "1",
        gross: "7.26",
        vatRate: "21.00",
        parentLineNo: null,
      },
    ],
  };
  const print = (result: TillSaleResult, printer: EscSetting): string[] =>
    printedLines(
      formatReceipt({ result, issuer: ISSUER, receipt: TRIM, invoiceLocale: "es-ES", printer }),
    );
  const taxTable = (lines: string[], totalLabel = "TOTAL"): string[] => {
    const total = lines.findIndex((line) => line.startsWith(totalLabel));
    const ruleAfter = (from: number): number =>
      lines.findIndex((line, at) => at > from && /^-+$/u.test(line));
    const start = ruleAfter(total);
    return lines.slice(start + 1, ruleAfter(start));
  };

  it.each([PRINTER_80, PRINTER_58])(
    "prints the simplified tax summary as one row per rate ($paperWidth)",
    (printer) => {
      const lines = print(santet, printer);
      const columns = esc(printer).grid.columns;
      const table = taxTable(lines);
      expect(table).toHaveLength(2);
      expect(table[0]!.split(/ +/u)).toEqual(["Tipo", "Base", "IVA", "Total"]);
      expect(table[1]!.split(/ +/u)).toEqual(["10", "%", "24,09", "2,41", "26,50"]);
      for (const line of table) expect(line).toHaveLength(columns);
      expect(lines.join("\n")).not.toContain("Base imponible");
      expect(lines.join("\n")).not.toContain("IVA 10 %");
    },
  );

  it.each([PRINTER_80, PRINTER_58])(
    "prints the simplified tax summary's rows with their letters on a mixed-rate bill ($paperWidth)",
    (printer) => {
      const table = taxTable(print(mixed, printer));
      expect(table.slice(1).map((line) => line.split(/ +/u))).toEqual([
        ["A", "10", "%", "24,09", "2,41", "26,50"],
        ["B", "21", "%", "6,00", "1,26", "7,26"],
      ]);
      expect(table[1]!.indexOf("24,09") + 5).toBe(table[0]!.indexOf("Base") + 4);
      expect(table[2]!.indexOf("6,00") + 4).toBe(table[0]!.indexOf("Base") + 4);
      expect(table[1]!.indexOf("2,41") + 4).toBe(table[0]!.indexOf("IVA") + 3);
      expect(table[2]!.indexOf("1,26") + 4).toBe(table[0]!.indexOf("IVA") + 3);
    },
  );

  it("fits a two-rate tax table with four-figure amounts on 58 mm", () => {
    const large: TillSaleResult = {
      ...mixed,
      total: "2568.02",
      vatBreakdown: [
        { rate: "10", base: "1234.56", tax: "123.46" },
        { rate: "21", base: "1000.00", tax: "210.00" },
      ],
    };
    const table = taxTable(print(large, PRINTER_58));
    const { columns } = esc(PRINTER_58).grid;
    expect(table.map((line) => line.split(/ +/u))).toEqual([
      ["Tipo", "Base", "IVA", "Total"],
      ["A", "10", "%", "1234,56", "123,46", "1358,02"],
      ["B", "21", "%", "1000,00", "210,00", "1210,00"],
    ]);
    for (const line of table) expect(line).toHaveLength(columns);
  });

  it.each(["en-GB", "es-ES", "ca-ES", "gl-ES", "eu-ES"])(
    "prints every figure of a mixed-rate refund of about 3,000 a rate whole on 58 mm (%s)",
    (invoiceLocale) => {
      const refund: TillSaleResult = {
        ...mixed,
        invoiceType: "R5",
        corrects: { invoiceNumber: "T-2026-000041", issuedAt: "2026-10-14T20:00:00.000Z" },
        total: "-6000.00",
        vatBreakdown: [
          { rate: "10", base: "-2727.27", tax: "-272.73" },
          { rate: "21", base: "-2479.34", tax: "-520.66" },
        ],
        lines: [
          { ...mixed.lines[0]!, quantity: "-1", gross: "-3000.00" },
          { ...mixed.lines[1]!, quantity: "-1", gross: "-3000.00" },
        ],
      };
      const lines = printedLines(
        formatReceipt({
          result: refund,
          issuer: ISSUER,
          receipt: TRIM,
          invoiceLocale,
          printer: PRINTER_58,
        }),
      );
      const labels = receiptLabelsFor(invoiceLocale);
      const table = taxTable(lines, labels.total);
      const words = [
        labels.taxRateColumn,
        labels.taxBaseColumn,
        labels.taxAmountColumn,
        labels.taxTotalColumn,
        `A ${formatVatRate("10", invoiceLocale).replace("\u00a0", " ")}`,
        `B ${formatVatRate("21", invoiceLocale).replace("\u00a0", " ")}`,
        ...["-2727.27", "-272.73", "-2479.34", "-520.66", "-3000.00"].map((amount) =>
          formatAmount(amount, invoiceLocale).replaceAll("\u00a0", " "),
        ),
      ];
      for (const word of words) {
        expect(
          table.some((line) => ` ${line} `.includes(` ${word} `)),
          `${word} in\n${table.join("\n")}`,
        ).toBe(true);
      }
      for (const line of table) expect(line.length).toBeLessThanOrEqual(30);
    },
  );

  it("prints no tax table when the sale has no tax summary", () => {
    const lines = print({ ...santet, total: "0.00", vatBreakdown: [] }, PRINTER_80);
    expect(lines.some((line) => line.startsWith("Tipo "))).toBe(false);
  });

  it("prints the tax summary's header in bold", () => {
    const commands = printedCommands(
      formatReceipt({
        result: santet,
        issuer: ISSUER,
        receipt: TRIM,
        invoiceLocale: "es-ES",
        printer: PRINTER_80,
      }),
    ).filter((command) => command.text !== undefined);
    const grid = esc(PRINTER_80).grid;
    const header = commands.find((command) => command.text!.startsWith("Tipo"))!;
    const row = commands.find((command) => command.text!.startsWith("10 %"))!;
    expect(header.bytes.subarray(8)).toEqual(
      drawTextBand(header.text!, grid, "left", { bold: true }),
    );
    expect(row.bytes.subarray(8)).toEqual(drawTextBand(row.text!, grid, "left", {}));
  });

  it("leaves a full invoice's tax rows as they were", () => {
    const lines = printedLines(formatReceipt(FULL_INVOICE_FIXTURE));
    expect(lines.join("\n")).toContain("Base imponible 21 %");
    expect(lines.join("\n")).toContain("IVA 21 %");
    expect(lines.some((line) => line.startsWith("Tipo "))).toBe(false);
  });
});

describe("what is still owed", () => {
  const CARD = {
    scheme: "VISA",
    last4: "4034",
    entryMode: "contactless",
    authCode: "354739",
  } as const;
  const UNPAID: TillSaleResult = {
    ...FILED_SALE,
    total: "60.00",
    vatBreakdown: [{ rate: "10", base: "54.55", tax: "5.45" }],
    lines: [{ descriptions: { "es-ES": "Paella" }, quantity: "1", gross: "60.00" }],
    tender: { method: "unpaid" },
    owed: "60.00",
  };
  const PART_PAID: TillSaleResult = {
    ...UNPAID,
    payments: [
      {
        method: "cash",
        amount: "10.00",
        tip: "0.00",
        tendered: "10.00",
        change: "0.00",
        refunds: [],
      },
      { method: "card", amount: "21.00", tip: "1.00", reference: null, card: CARD, refunds: [] },
    ],
    owed: "30.00",
  };
  const input = (
    result: TillSaleResult,
    printer: EscSetting = PRINTER_80,
    duplicate = false,
  ): ReceiptDocumentInput & { printer: EscSetting } => ({
    result,
    issuer: ISSUER,
    receipt: TRIM,
    invoiceLocale: "es-ES",
    printer,
    duplicate,
  });
  const printed = (result: TillSaleResult, printer: EscSetting = PRINTER_80): string[] =>
    paymentLines(formatReceipt(input(result, printer)));

  it("prints Pendiente on an unpaid receipt", () => {
    const lines = printed(UNPAID);
    const tax = lines.findIndex((line) => line.startsWith("10 %"));
    expect(withoutRules(lines.slice(tax + 1))).toEqual(["Pendiente 60,00 €", TRIM.footerMessage!]);
    expect(
      buildReceiptDocument(input(UNPAID)).elements.filter(
        (element) => element.kind === "amount" && element.caption === "Pendiente",
      ),
    ).toEqual([
      { kind: "amount", caption: "Pendiente", amount: "60,00 €", indent: 0, style: { bold: true } },
    ]);
  });

  it("prints payments then Pendiente on a part-paid receipt", () => {
    const lines = printed(PART_PAID);
    const cash = lines.indexOf("Efectivo 10,00 €");
    expect(withoutRules(lines.slice(cash))).toEqual([
      "Efectivo 10,00 €",
      "Visa ****4034 (Sin contacto) 21,00 €",
      "Autorización 354739",
      "Propina 1,00 €",
      "Pendiente 30,00 €",
      TRIM.footerMessage!,
    ]);
  });

  it("prints payments then Pendiente on a part-paid receipt within 58 mm's columns", () => {
    const bytes = formatReceipt(input(PART_PAID, PRINTER_58));
    const { columns } = textGrid(PRINTER_58.paperWidth, PRINTER_58.resolution);
    for (const line of printedLines(bytes)) expect(line.length).toBeLessThanOrEqual(columns);
    const lines = paymentLines(bytes);
    const cash = lines.indexOf("Efectivo 10,00 €");
    expect(withoutRules(lines.slice(cash))).toEqual([
      "Efectivo 10,00 €",
      "Visa ****4034 (Sin contacto)",
      "21,00 €",
      "Autorización 354739",
      "Propina 1,00 €",
      "Pendiente 30,00 €",
      TRIM.footerMessage!,
    ]);
    expect(printedLines(bytes)).toContainEqual(expect.stringMatching(/^Pendiente +30,00 €$/u));
  });

  it("a duplicate of a settled sale prints no Pendiente", () => {
    const { payments = [] } = PART_PAID;
    const settled: TillSaleResult = {
      ...FILED_SALE,
      total: UNPAID.total,
      vatBreakdown: UNPAID.vatBreakdown,
      lines: UNPAID.lines,
      tender: { method: "cash", change: "0.00" },
      payments: [
        ...payments,
        {
          method: "cash",
          amount: "30.00",
          tip: "0.00",
          tendered: "30.00",
          change: "0.00",
          refunds: [],
        },
      ],
    };
    const text = decodeTicket(formatReceipt(input(settled, PRINTER_80, true)));
    expect(text).toContain("DUPLICADO");
    expect(text).toContain("30,00");
    expect(text).not.toContain("Pendiente");
  });
});
