import { adjustmentLabel, getCountryPack, receiptLabelsFor } from "@waitron/country-packs";
import { grossLockedLines, type LockedLine } from "@waitron/menu";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatReceipt } from "./receipt-ticket.js";
import { layoutA4Invoice } from "./invoice-layout.js";
import {
  buildReceiptDocument,
  type ReceiptDocumentInput,
  type ReceiptElement,
} from "./receipt-document.js";
import {
  FULL_INVOICE_FIXTURE,
  FULL_INVOICE_DOCUMENT_FIXTURE,
} from "./testing/full-invoice-fixture.js";
import { printedCommands, printedLines } from "./testing/decode-ticket.js";
import { pageRows } from "./testing/invoice-page-rows.js";
import {
  burgerAndBread,
  billDiscountOverTwoRatesWithAnUnfiledLine,
} from "./testing/receipt-cases.js";
import {
  receiptDateTime,
  receiptDateTimeNumeric,
  receiptDay,
  receiptDayNumeric,
} from "./receipt-dates.js";
import { formatAmount, formatMoney } from "./receipt-money.js";
import { ticketLinesFrom } from "./receipt-lines.js";
import { RESTATEMENTS } from "../scripts/receipt-look-restatements.js";

const rateIn = (locale: string, rate: string): string =>
  locale === "en-GB" ? `${rate}%` : `${rate} %`;

describe("format-neutral invoice content", () => {
  it.each([false, true])(
    "prints no invented order for an orderless invoice, duplicate=%s",
    (duplicate) => {
      const input = {
        ...FULL_INVOICE_FIXTURE,
        duplicate,
        result: { ...FULL_INVOICE_FIXTURE.result, orderLabel: null, orderNumber: 0 },
      };
      const text = printedLines(formatReceipt(input)).join("\n");
      expect(text).not.toContain("Pedido 0");
      expect(text).toMatch(/^FACTURA +FF\/1$/m);
      expect(text.includes("DUPLICADO")).toBe(duplicate);
    },
  );

  it("shows a fully outstanding bill without inventing a cash payment on a reprint", () => {
    const input = {
      ...FULL_INVOICE_FIXTURE,
      invoiceLocale: "en-GB",
      duplicate: true,
      result: {
        ...FULL_INVOICE_FIXTURE.result,
        total: "5.00",
        owed: "5.00",
        payments: undefined,
        tender: { method: "cash" as const, change: "0.00" },
      },
    };
    const texts = [
      printedLines(formatReceipt(input)).join(" "),
      layoutA4Invoice(input)
        .flatMap(({ elements }) => elements.flatMap((e) => (e.kind === "text" ? [e.text] : [])))
        .join(" "),
    ];
    for (const text of texts) {
      expect.soft(text).not.toContain("Cash");
      expect.soft(text.replace(/\s+/g, " ")).toContain(receiptLabelsFor("en-GB").owed + " €5.00");
    }
  });

  it.each(["es-ES", "en-GB", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "names the part paid from a tip on the ticket and A4 invoice in %s",
    (invoiceLocale) => {
      const input = {
        ...FULL_INVOICE_FIXTURE,
        invoiceLocale,
        result: {
          ...FULL_INVOICE_FIXTURE.result,
          payments: [
            {
              method: "cash" as const,
              tipAdvance: "A/17",
              amount: "5.00",
              tendered: "5.00",
              tip: "0.00",
              change: "0.00",
              refunds: [],
            },
          ],
        },
      };
      const labels = receiptLabelsFor(invoiceLocale);
      const ticket = printedLines(formatReceipt(input)).join(" ");
      const page = layoutA4Invoice(input)
        .flatMap(({ elements }) => elements.flatMap((e) => (e.kind === "text" ? [e.text] : [])))
        .join(" ");
      for (const text of [ticket, page]) {
        expect.soft(text).not.toContain(labels.cash);
        expect
          .soft(text.replace(/\s+/g, " "))
          .toContain(
            `${labels.fromTip.replace("{number}", "A/17")} ${formatMoney("5.00", invoiceLocale)}`.replace(
              /\s+/g,
              " ",
            ),
          );
      }
    },
  );

  it.each(["es-ES", "en-GB", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "prints cash with no change line when the change is nothing, in %s",
    (locale) => {
      const { cash, change } = receiptLabelsFor(locale);
      const printedWith = (given: string) =>
        printedLines(
          formatReceipt({
            ...FULL_INVOICE_FIXTURE,
            invoiceLocale: locale,
            result: {
              ...FULL_INVOICE_FIXTURE.result,
              total: "8.00",
              payments: undefined,
              tender: { method: "cash", change: given },
            },
          }),
        ).map((line) => line.replace(/\s+/g, " ").trim());

      const exact = printedWith("0.00");
      expect(exact).toContain(`${cash} ${formatMoney("8.00", locale)}`.replace(/\s+/g, " "));
      expect(exact.join("\n")).not.toContain(change);
      expect(printedWith("2.00")).toEqual(
        expect.arrayContaining([
          `${cash} ${formatMoney("10.00", locale)}`.replace(/\s+/g, " "),
          `${change} ${formatMoney("2.00", locale)}`.replace(/\s+/g, " "),
        ]),
      );
    },
  );

  it("keeps separate filed discount families when two positions reuse the same line object", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    const line = {
      descriptions: { "es-ES": "Repeated dish" },
      quantity: "1",
      gross: "8.00",
      net: { unitPrice: "8.00", priceQuantity: "1.000", base: "8.00", tax: "0.00", rate: "0" },
      listGross: "10.00",
      listUnitPriceGross: "10.00",
      adjustments: [{ kind: "discount" as const, amount: "2.00" }],
    };
    input.result.total = "16.00";
    input.result.vatBreakdown = [{ rate: "0", base: "16.00", tax: "0.00" }];
    input.result.lines = [line, line];
    const rows = buildReceiptDocument(input).elements.flatMap((element) =>
      element.kind === "table" ? element.table.rows : [],
    );
    expect(rows.map((row) => [row.item, row.amount])).toEqual([
      ["Repeated dish", "10,00"],
      ["Descuento", "-2,00"],
      ["Repeated dish", "10,00"],
      ["Descuento", "-2,00"],
    ]);
  });

  it("keeps late extras and their neighbours' separate discount families on the invoice", () => {
    const row = (name: string, amount: string, list?: string) => ({
      descriptions: { "es-ES": name },
      quantity: "1",
      gross: amount,
      net: { unitPrice: amount, priceQuantity: "1.000", base: amount, tax: "0.00", rate: "0" },
      ...(list === undefined
        ? {}
        : {
            listGross: list,
            listUnitPriceGross: list,
            adjustments: [{ kind: "discount" as const, amount: "5.00" }],
          }),
    });
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.total = "36.00";
    input.result.vatBreakdown = [{ rate: "0", base: "36.00", tax: "0.00" }];
    input.result.lines = [
      row("First", "10.00"),
      row("Independent", "15.00", "20.00"),
      { ...row("Split first", "5.00", "10.00"), dishFamily: 2 },
      { ...row("Split second", "5.00", "10.00"), dishFamily: 2 },
      { ...row("Extra for first", "1.00"), parentLineNo: 1 },
    ];
    const rows = buildReceiptDocument(input).elements.flatMap((element) =>
      element.kind === "table" ? element.table.rows : [],
    );
    expect(rows[1]).toMatchObject({ item: "Extra for first", amount: "1,00", itemIndent: 2 });
    const independent = rows.findIndex((line) => line.item === "Independent");
    const split = rows.findIndex((line) => line.item === "Split first");
    expect(rows[independent + 1]).toMatchObject({ amount: "-5,00" });
    expect(rows[split + 1]).toMatchObject({ amount: "-10,00" });
  });

  it.each(["58mm", "80mm"] as const)("keeps the captured F1 paper bytes on %s", (paperWidth) => {
    const bytes = formatReceipt({
      ...FULL_INVOICE_FIXTURE,
      printer: { paperWidth, resolution: "180dpi" },
    });
    expect(Buffer.from(bytes)).toEqual(
      readFileSync(new URL(`./testing/full-invoice-${paperWidth}.bin`, import.meta.url)),
    );
    const text = printedLines(bytes).join(" ").replace(/\s+/g, " ");
    expect(text).toContain("Charcutería La Buena SL");
    expect(text).toContain("Cliente de nombre largo y completo Sociedad Limitada");
    expect(text).toContain("segunda planta, Madrid 28001");
    expect(text).toContain("tercera planta, Madrid 28002");
    expect(text).toContain("19,69");
    expect(text).not.toContain("Current mutable issuer");
    expect(text).not.toContain("Current mutable domicile");
    expect(text).toContain("Current mutable location address");
  });

  it("exposes the saved invoice figures and names without choosing a printer or wrapping the text", () => {
    const document = buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      receipt: { headerSubtitle: "Gracias por su visita", footerMessage: "Hasta pronto" },
    });
    const text = document.elements.flatMap((element) =>
      element.kind === "text" ? [element.text] : [],
    );
    const rows = document.elements.flatMap((element) =>
      element.kind === "amount" ? [[element.caption, element.amount]] : [],
    );
    expect(text[text.indexOf("Charcutería La Buena SL") + 1]).toBe("NIF: B12345678");
    expect(text).toContain(
      `${receiptLabelsFor("es-ES").registeredAddress}: ${FULL_INVOICE_DOCUMENT_FIXTURE.result.issuer!.domicile}`,
    );
    expect(text).toContain("Cliente de nombre largo y completo Sociedad Limitada");
    expect(text).toContain(
      "Avenida del cliente original número 123, edificio de la estación, tercera planta, Madrid 28002",
    );
    expect(
      document.elements.flatMap((element) => (element.kind === "table" ? element.table.rows : [])),
    ).toContainEqual(
      expect.objectContaining({
        units: "1",
        item: "Menú del día con un nombre especialmente largo",
      }),
    );
    expect(text).not.toContain("Current mutable issuer");
    expect(text).not.toContain("Current mutable domicile");
    expect(text).toContain("Current mutable location address");
    const page = layoutA4Invoice({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      receipt: { headerSubtitle: "Gracias por su visita", footerMessage: "Hasta pronto" },
    }).flatMap(({ elements }) => elements.flatMap((e) => (e.kind === "text" ? [e.text] : [])));
    expect(page.join("\n")).not.toContain("Current mutable location address");
    expect(rows).toEqual([
      ["Mesa 6", "Pedido 41"],
      ["FACTURA", "FF/1"],
      ["Fecha", "18 ago 2026, 00:34"],
      ["Base imponible 21\u00a0%", "9,00 €"],
      ["IVA 21\u00a0%", "1,89 €"],
      ["Base imponible 10\u00a0%", "8,00 €"],
      ["IVA 10\u00a0%", "0,80 €"],
      ["TOTAL", "19,69 €"],
      ["Efectivo", "20,00 €"],
      ["Cambio", "0,31 €"],
    ]);
    expect(document.elements.filter((element) => element.kind === "qr")).toEqual([
      { kind: "qr", text: FULL_INVOICE_FIXTURE.result.qr },
    ]);
  });

  it("writes a filed line's two-decimal rate with significant digits only", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines[0]!.net!.rate = "21.00";
    input.result.lines[1]!.net!.rate = "17.50";
    input.result.vatBreakdown = [
      { rate: "21.00", base: "9.00", tax: "1.89" },
      { rate: "17.50", base: "8.00", tax: "0.80" },
    ];
    const captions = buildReceiptDocument(input).elements.flatMap((e) =>
      e.kind === "amount" ? [e.caption] : [],
    );
    expect(captions).toEqual(
      expect.arrayContaining([
        "Base imponible 21\u00a0%",
        "IVA 21\u00a0%",
        "Base imponible 17,5\u00a0%",
        "IVA 17,5\u00a0%",
      ]),
    );
    expect(captions.some((c) => c.includes(".00%") || c.includes("17.5"))).toBe(false);
  });

  it("keeps a full invoice's base and VAT lines when it has only one rate", () => {
    const rows = buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      result: {
        ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
        vatBreakdown: [{ rate: "10.00", base: "17.90", tax: "1.79" }],
      },
    }).elements.flatMap((e): unknown[] =>
      e.kind === "amount" ? [[e.caption, e.amount]] : e.kind === "rule" ? ["rule"] : [],
    );
    const totalAt = rows.findIndex((row) => Array.isArray(row) && row[0] === "TOTAL");
    expect(rows.slice(totalAt - 4, totalAt + 1)).toEqual([
      "rule",
      ["Base imponible 10\u00a0%", "17,90 €"],
      ["IVA 10\u00a0%", "1,79 €"],
      "rule",
      ["TOTAL", "19,69 €"],
    ]);
    expect(rows).not.toContainEqual(["IVA 10\u00a0% incluido", "1,79 €"]);
  });
});

it("keeps filed domicile separate from optional current address on the roll", () => {
  for (const domicile of ["Filed domicile", undefined]) {
    const document = buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      result: {
        ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
        issuer: {
          venueName: "Filed issuer",
          nif: "B12345678",
          ...(domicile === undefined ? {} : { domicile }),
        },
      },
      venueAddress: ["Current address"],
    });
    const text = document.elements.flatMap((e) => (e.kind === "text" ? [e.text] : []));
    expect(text.includes("Current address")).toBe(true);
    expect(text.some((line) => line.endsWith("Filed domicile"))).toBe(domicile !== undefined);
    expect(text[text.indexOf("Filed issuer") + 1]).toBe("NIF: B12345678");
    expect(text).not.toContain("Current mutable issuer");
    expect(text).not.toContain("Current mutable domicile");
  }
});

describe("the top block (A497)", () => {
  const SIMPLIFIED = {
    ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
    invoiceType: "F2" as const,
    qr: "",
    issuer: { venueName: "The Good Deli SL", nif: "B12345678", domicile: "Filed domicile" },
  };
  const FULL = { ...SIMPLIFIED, invoiceType: "F1" as const };

  /** The elements from the logo up to the rule that closes the block. */
  function topBlock(document: ReturnType<typeof buildReceiptDocument>): unknown[] {
    const start = document.elements.findIndex((e) => e.kind === "logo");
    const end = document.elements.findIndex((e, i) => i > start && e.kind === "rule");
    return document.elements.slice(start, end);
  }

  const input = {
    ...FULL_INVOICE_DOCUMENT_FIXTURE,
    receiptHeader: { tradingName: "Bar La Buena", printTradingName: true },
    receipt: { headerSubtitle: "Desde 1952", phone: "912 345 678", email: "hola@labuena.es" },
    venueAddress: ["Calle Mayor 1, Local 2", "03001 Alicante, Alicante/Alacant"],
    duplicate: true,
  };
  const t = (text: string) => ({ kind: "text", text, indent: 0 });
  const bold = (text: string) => ({ ...t(text), style: { bold: true } });

  it.each([false, true])(
    "keeps a practice mark and limits the no-charge line to a simulator payment (%s)",
    (simulatedCardPayment) => {
      const document = buildReceiptDocument({
        ...input,
        result: SIMPLIFIED,
        invoiceLocale: "es-ES",
        simulated: true,
        simulatedCardPayment,
      });
      const text = document.elements
        .filter((element) => element.kind === "text")
        .map((element) => element.text);
      expect(text.filter((line) => line === "DOCUMENTO DE PRUEBA")).toHaveLength(2);
      expect(text.filter((line) => line === "SIN COBRO REAL")).toHaveLength(
        simulatedCardPayment ? 2 : 0,
      );
    },
  );

  it("prints a simplified invoice's block in order, one fact a line, in the language's own labels", () => {
    expect(
      topBlock(buildReceiptDocument({ ...input, result: SIMPLIFIED, invoiceLocale: "eu-ES" })),
    ).toEqual([
      { kind: "logo" },
      bold("Bar La Buena"),
      t("Desde 1952"),
      t("The Good Deli SL"),
      t("IFZ: B12345678"),
      t("Calle Mayor 1, Local 2"),
      t("03001 Alicante, Alicante/Alacant"),
      t("Tel. 912 345 678"),
      t("hola@labuena.es"),
      t("BIKOIZKARIA"),
    ]);
  });

  it("prints a full invoice's filed domicile after the contact lines and before the duplicate mark", () => {
    expect(
      topBlock(buildReceiptDocument({ ...input, result: FULL, invoiceLocale: "es-ES" })),
    ).toEqual([
      { kind: "logo" },
      bold("Bar La Buena"),
      t("Desde 1952"),
      t("The Good Deli SL"),
      t("NIF: B12345678"),
      t("Calle Mayor 1, Local 2"),
      t("03001 Alicante, Alicante/Alacant"),
      t("Tel. 912 345 678"),
      t("hola@labuena.es"),
      t("Domicilio fiscal: Filed domicile"),
      t("DUPLICADO"),
    ]);
  });

  it.each([
    { receipt: { phone: "912 345 678" }, want: "Tel. 912 345 678" },
    { receipt: { email: "hola@labuena.es" }, want: "hola@labuena.es" },
  ])("prints only the contact line that is set: $want", ({ receipt, want }) => {
    const block = topBlock(
      buildReceiptDocument({
        ...input,
        receiptHeader: undefined,
        receipt,
        venueAddress: [],
        duplicate: false,
        result: SIMPLIFIED,
        invoiceLocale: "es-ES",
      }),
    );
    expect(block).toEqual([
      { kind: "logo" },
      bold("The Good Deli SL"),
      t("NIF: B12345678"),
      t(want),
    ]);
  });

  it("draws a rule, not a blank line, directly above TOTAL on the roll", () => {
    const { elements } = buildReceiptDocument(FULL_INVOICE_DOCUMENT_FIXTURE);
    const total = elements.findIndex((e) => e.kind === "amount" && e.caption === "TOTAL");
    expect(elements[total - 1]).toEqual({ kind: "rule" });
    expect(elements[total - 2]).not.toEqual({ kind: "rule" });
  });
});

describe("the business block, one fact per line, and ruled sections (A663)", () => {
  it("puts one fact on each line of the business block, the first one bold", () => {
    const document = buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      receiptHeader: { tradingName: "Santet Deli Co", printTradingName: true },
      receipt: { phone: "910000000", email: "hola@santet.example" },
      venueAddress: ["Avinguda d'Icària 215, Bajos", "08005 Barcelona"],
      result: {
        ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
        invoiceType: "F2",
        issuer: { venueName: "SANTET DELI CO S.L.", nif: "B00000000" },
      },
    });
    const start = document.elements.findIndex((e) => e.kind === "logo");
    const end = document.elements.findIndex((e, i) => i > start && e.kind === "rule");
    expect(document.elements.slice(start + 1, end).filter((e) => e.kind === "text")).toEqual([
      { kind: "text", text: "Santet Deli Co", indent: 0, style: { bold: true } },
      { kind: "text", text: "SANTET DELI CO S.L.", indent: 0 },
      { kind: "text", text: "NIF: B00000000", indent: 0 },
      { kind: "text", text: "Avinguda d'Icària 215, Bajos", indent: 0 },
      { kind: "text", text: "08005 Barcelona", indent: 0 },
      { kind: "text", text: "Tel. 910000000", indent: 0 },
      { kind: "text", text: "hola@santet.example", indent: 0 },
    ]);
  });

  it("bolds the legal name when no trading name prints", () => {
    const document = buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      receiptHeader: undefined,
    });
    const first = document.elements.find(
      (e) => e.kind === "text" && e.text.includes("Charcutería"),
    );
    expect(first).toMatchObject({ text: "Charcutería La Buena SL", style: { bold: true } });
  });

  /** The kinds of the elements that draw something, alignment changes left out. */
  const drawn = (input: Parameters<typeof buildReceiptDocument>[0]) =>
    buildReceiptDocument(input)
      .elements.filter((e) => e.kind !== "align")
      .map((e) => (e.kind === "text" ? e.text : e.kind));

  it("separates every section with a rule", () => {
    const kinds = buildReceiptDocument(FULL_INVOICE_DOCUMENT_FIXTURE).elements.map((e) => e.kind);
    expect(kinds.filter((k) => k === "rule").length).toBeGreaterThanOrEqual(5);
  });

  it("never draws two rules in a row, or a rule first or last, whichever sections are empty", () => {
    const fixture = FULL_INVOICE_DOCUMENT_FIXTURE;
    let inputs = 0;
    for (const simulated of [false, true])
      for (const testPage of [undefined, { printer: "Front Epson · 58mm · 203dpi" }])
        for (const footerMessage of [undefined, "Hasta pronto"])
          for (const qr of ["", fixture.result.qr])
            for (const tender of [{ method: "unpaid" as const }, fixture.result.tender])
              for (const lines of [[], fixture.result.lines])
                for (const vatBreakdown of [[], fixture.result.vatBreakdown]) {
                  const kinds = drawn({
                    ...fixture,
                    simulated,
                    testPage,
                    receipt: { ...fixture.receipt, footerMessage },
                    result: { ...fixture.result, qr, tender, lines, vatBreakdown },
                  });
                  const input = JSON.stringify({
                    simulated,
                    testPage: testPage !== undefined,
                    footerMessage,
                    qr: qr !== "",
                    tender: tender.method,
                    lines: lines.length,
                    vat: vatBreakdown.length,
                  });
                  expect(kinds[0], input).not.toBe("rule");
                  expect(kinds.at(-1), input).not.toBe("rule");
                  for (const [at, kind] of kinds.entries())
                    if (kind === "rule")
                      expect(kinds[at + 1], `${input} at ${at}`).not.toBe("rule");
                  inputs++;
                }
    expect(inputs).toBe(128);
  });

  it("draws one rule, not two, above a practice receipt's closing mark when there is no footer", () => {
    const kinds = drawn({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      simulated: true,
      receipt: { ...FULL_INVOICE_DOCUMENT_FIXTURE.receipt, footerMessage: undefined },
      result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, qr: "" },
    });
    expect(kinds.slice(-4)).toEqual(["amount", "amount", "rule", "DOCUMENTO DE PRUEBA"]);
  });

  it.each([
    [false, undefined],
    [true, undefined],
    [false, "Hasta pronto"],
    [true, "Hasta pronto"],
  ])(
    "draws one rule after a test page's top marks and one before its closing marks, practice=%s, footer=%s",
    (simulated, footerMessage) => {
      const kinds = drawn({
        ...FULL_INVOICE_DOCUMENT_FIXTURE,
        simulated,
        testPage: { printer: "Front Epson · 58mm · 203dpi" },
        receipt: { ...FULL_INVOICE_DOCUMENT_FIXTURE.receipt, footerMessage },
        result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, qr: "" },
      });
      const marks = simulated
        ? ["DOCUMENTO DE PRUEBA", "Este documento no es una factura"]
        : ["Este documento no es una factura"];
      const top = kinds.indexOf(marks[0]!);
      expect(kinds[top - 1]).not.toBe("rule");
      expect(kinds.slice(top, top + marks.length + 1)).toEqual([...marks, "rule"]);
      expect(kinds[top + marks.length + 1]).not.toBe("rule");
      expect(kinds.slice(-(marks.length + 3))).toEqual([
        footerMessage ?? "amount",
        "rule",
        ...marks,
        "Front Epson · 58mm · 203dpi",
      ]);
    },
  );

  const withAddresses = (venueAddress: string[], domicile: string) =>
    buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      venueAddress,
      result: {
        ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
        issuer: { venueName: "Santet SL", nif: "B00000000", domicile },
      },
    }).elements.flatMap((e) => (e.kind === "text" ? [e.text] : []));

  it("prints a matching address once, ignoring case, commas and spacing", () => {
    const text = withAddresses(
      ["Avinguda d'Icària 215, Bajos", "08005 Barcelona"],
      "AVINGUDA D'ICÀRIA 215 BAJOS,  08005 Barcelona",
    );
    expect(text.filter((t) => /Icària/i.test(t))).toEqual(["Avinguda d'Icària 215, Bajos"]);
    expect(text.some((t) => t.startsWith("Domicilio fiscal:"))).toBe(false);
  });

  it("prints both, the registered one labelled, when they differ by one real character", () => {
    const text = withAddresses(
      ["Avinguda d'Icària 215, Bajos", "08005 Barcelona"],
      "Avinguda d'Icària 217, Bajos, 08005 Barcelona",
    );
    expect(text).toContain("Avinguda d'Icària 215, Bajos");
    expect(text).toContain("Domicilio fiscal: Avinguda d'Icària 217, Bajos, 08005 Barcelona");
  });

  it("prints the address once when the registered address names a province the venue's lines leave out", () => {
    const text = buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      venueAddress: ["Carrer de Mallorca 123", "08010 Barcelona"],
      venueAddressLine: "Carrer de Mallorca 123, 08010 Barcelona, Barcelona",
      result: {
        ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
        issuer: {
          venueName: "Santet SL",
          nif: "B00000000",
          domicile: "Carrer de Mallorca 123, 08010 Barcelona, Barcelona",
        },
      },
    }).elements.flatMap((e) => (e.kind === "text" ? [e.text] : []));
    expect(text.filter((t) => /Mallorca|Barcelona/.test(t))).toEqual([
      "Carrer de Mallorca 123",
      "08010 Barcelona",
    ]);
    expect(text.some((t) => t.startsWith("Domicilio fiscal:"))).toBe(false);
  });

  it("prints the registered address unlabelled when it is the only one", () => {
    const text = withAddresses([], "Avinguda d'Icària 215, Bajos, 08005 Barcelona");
    expect(text).toContain("Avinguda d'Icària 215, Bajos, 08005 Barcelona");
  });
});

describe("the simplified receipt's own layout (A663)", () => {
  const SIMPLIFIED = {
    ...FULL_INVOICE_DOCUMENT_FIXTURE,
    result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, invoiceType: "F2" as const },
  };
  const rows = (input: Parameters<typeof buildReceiptDocument>[0]) =>
    buildReceiptDocument(input).elements.flatMap((e): unknown[] =>
      e.kind === "amount"
        ? [[e.caption, e.amount, e.style]]
        : e.kind === "rule"
          ? ["rule"]
          : e.kind === "taxTable"
            ? [["taxTable", e.header, ...e.rows]]
            : [],
    );
  const ES_TAX_HEADER = { rate: "Tipo", base: "Base", tax: "IVA", total: "Total" };

  it("heads with the order, then the number and date, and prints TOTAL before each rate's base and VAT", () => {
    expect(rows(SIMPLIFIED)).toEqual([
      "rule",
      "rule",
      ["Mesa 6", "Pedido 41", undefined],
      ["FF/1", expect.stringMatching(/^1[78] ago 2026, \d{2}:34$/u), undefined],
      "rule",
      ["Menú del día con un nombre especialmente largo", "12,10", undefined],
      ["  Descuento 10\u00a0%", "-1,21", undefined],
      ["Agua mineral\u00a0×\u00a02", "8,80", undefined],
      "rule",
      ["TOTAL", "19,69 €", { double: true }],
      "rule",
      [
        "taxTable",
        ES_TAX_HEADER,
        { rate: "A 21\u00a0%", base: "9,00", tax: "1,89", total: "10,89" },
        { rate: "B 10\u00a0%", base: "8,00", tax: "0,80", total: "8,80" },
      ],
      "rule",
      ["Efectivo", "20,00 €", undefined],
      ["Cambio", "0,31 €", undefined],
      "rule",
    ]);
  });

  it("prints the base and the VAT under TOTAL for a single rate, in the receipt's language", () => {
    const oneRate = (invoiceLocale: string) =>
      rows({
        ...SIMPLIFIED,
        invoiceLocale,
        result: {
          ...SIMPLIFIED.result,
          vatBreakdown: [{ rate: "10.00", base: "17.90", tax: "1.79" }],
        },
      });
    const es = oneRate("es-ES");
    const oneRow = { rate: "10\u00a0%", base: "17,90", tax: "1,79", total: "19,69" };
    expect(es.slice(es.indexOf("rule", 5) + 1, es.indexOf("rule", 5) + 5)).toEqual([
      ["TOTAL", "19,69 €", { double: true }],
      "rule",
      ["taxTable", ES_TAX_HEADER, oneRow],
      "rule",
    ]);
    const ca = oneRate("ca-ES");
    expect(ca).toContainEqual([
      "taxTable",
      { rate: "Tipus", base: "Base", tax: "IVA", total: "Total" },
      oneRow,
    ]);
    const captions = [...es, ...ca].flatMap((row) => (Array.isArray(row) ? [String(row[0])] : []));
    expect(captions.filter((caption) => /incluido|inclòs/u.test(caption))).toEqual([]);
  });

  it("prints a dish priced per pack by its quantity and unit, not its count of packs", () => {
    const input = structuredClone(SIMPLIFIED);
    input.result.lines = [
      {
        descriptions: { "es-ES": "Cured ham" },
        unitName: { es: "kg" },
        quantity: "0.300",
        gross: "9.00",
        net: { unitPrice: "2.73", priceQuantity: "0.100", base: "8.18", tax: "0.82", rate: "10" },
      },
    ];
    expect(rows(input)).toContainEqual(["Cured ham\u00a00,3\u00a0kg", "9,00", undefined]);
  });

  it("names a line missing the receipt's language by the non-blank text whose language code sorts first", () => {
    const named = (descriptions: Record<string, string>) => {
      const input = structuredClone(SIMPLIFIED);
      input.namesLocale = "en-GB";
      input.result.lines = [{ descriptions, quantity: "1", gross: "1.50" }];
      return rows(input);
    };
    expect(named({ "fr-FR": "Pain", "es-ES": "Pan" })).toContainEqual(["Pan", "1,50", undefined]);
    expect(named({ "es-ES": " ", "fr-FR": "Pain" })).toContainEqual(["Pain", "1,50", undefined]);
  });

  it("never draws two rules in a row, or a rule first or last, on a simplified receipt", () => {
    for (const vatBreakdown of [[], SIMPLIFIED.result.vatBreakdown.slice(0, 1)])
      for (const lines of [[], SIMPLIFIED.result.lines])
        for (const tender of [{ method: "unpaid" as const }, SIMPLIFIED.result.tender]) {
          const kinds = buildReceiptDocument({
            ...SIMPLIFIED,
            receipt: { ...SIMPLIFIED.receipt, footerMessage: undefined },
            result: { ...SIMPLIFIED.result, vatBreakdown, lines, tender },
          }).elements.flatMap((e) => (e.kind === "align" ? [] : [e.kind]));
          const input = JSON.stringify({ vat: vatBreakdown.length, lines: lines.length, tender });
          expect(kinds[0], input).not.toBe("rule");
          expect(kinds.at(-1), input).not.toBe("rule");
          for (const [at, kind] of kinds.entries())
            if (kind === "rule") expect(kinds[at + 1], `${input} at ${at}`).not.toBe("rule");
        }
  });

  it("names a bill closed as a deferred payment as still to be paid, never as card or charged", () => {
    const printed = JSON.stringify(
      buildReceiptDocument({
        ...SIMPLIFIED,
        result: { ...SIMPLIFIED.result, tender: { method: "deferred" } },
      }).elements,
    );
    expect(printed).toContain("Pago aplazado");
    for (const word of ["Tarjeta", "Cobrado", "Ref.", "Efectivo"])
      expect(printed).not.toContain(word);
  });
});

describe("the simplified receipt's price each is the price the line was sold at", () => {
  const SIMPLIFIED = {
    ...FULL_INVOICE_DOCUMENT_FIXTURE,
    result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, invoiceType: "F2" as const },
  };
  const locked = (overrides: Partial<LockedLine>): LockedLine => ({
    grossUnitPrice: "1.00",
    quantity: "1",
    name: "Ham",
    descriptions: { "es-ES": "Ham" },
    category: null,
    unitName: { es: "kg" },
    unitPrecision: 3,
    ...overrides,
  });
  // The stored line as the till's receipt reads it: through the lock and onto the receipt.
  const texts = (line: LockedLine): string[] => {
    const gross = grossLockedLines([line]);
    const input = structuredClone(SIMPLIFIED);
    input.result.lines = ticketLinesFrom(gross, [{ listUnitGross: null }]);
    return buildReceiptDocument(input).elements.flatMap((e) =>
      e.kind === "text" ? [e.text.trim()] : [],
    );
  };

  it("prints 6,60 € / kg for 0,01 kg sold at it and charged 0,07 €", () => {
    const line = locked({ grossUnitPrice: "6.60", quantity: "0.010" });
    expect(grossLockedLines([line]).lines[0]!.lineGross).toBe("0.07");
    expect(texts(line).filter((text) => text.includes("€"))).toEqual(["6,60 € / kg"]);
  });

  it("prints 12,00 € / kg for half a kilo sold at 12,00 € / kg", () => {
    expect(texts(locked({ grossUnitPrice: "12.00", quantity: "0.500" }))).toContain("12,00 € / kg");
  });

  it("prints a counted line's price each", () => {
    expect(
      texts(locked({ grossUnitPrice: "2.70", quantity: "2", unitName: null, unitPrecision: null })),
    ).toContain("2,70 € por unidad");
  });

  it("prints none for a price recorded per a quantity other than one", () => {
    const line = locked({ grossUnitPrice: "1.20", quantity: "0.500", priceQuantity: "0.100" });
    expect(grossLockedLines([line]).lines[0]!.lineGross).toBe("6.00");
    expect(texts(line).filter((text) => text.includes("€"))).toEqual([]);
  });

  it("prints none for a line that carries no recorded price", () => {
    const input = structuredClone(SIMPLIFIED);
    input.result.lines = [{ descriptions: { "es-ES": "Beer" }, quantity: "2", gross: "5.40" }];
    const printed = buildReceiptDocument(input).elements.flatMap((e) =>
      e.kind === "text" ? [e.text] : [],
    );
    expect(printed.join("\n")).not.toContain("por unidad");
  });
});

describe("the full invoice's heading, customer block, table and totals (A663)", () => {
  const tableOf = (document: ReturnType<typeof buildReceiptDocument>) => {
    const table = document.elements.find((e) => e.kind === "table");
    if (table?.kind !== "table") throw new Error("no table");
    return table.table;
  };
  const amountRows = (document: ReturnType<typeof buildReceiptDocument>) =>
    document.elements.flatMap((e) => (e.kind === "amount" ? [[e.caption.trim(), e.amount]] : []));
  const ownerMenu = (vatBreakdown: { rate: string; base: string; tax: string }[]) => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines = [
      {
        descriptions: { "es-ES": "Set lunch" },
        unitName: { es: "ud" },
        quantity: "1",
        gross: "9.00",
        listGross: "10.00",
        listUnitPriceGross: "10.00",
        net: {
          unitPrice: "8.18",
          priceQuantity: "1.000",
          base: "8.18",
          tax: "0.82",
          rate: "10.00",
        },
        adjustments: [{ kind: "discount", percentBp: 1000, amount: "1.00" }],
      },
    ];
    input.result.vatBreakdown = vatBreakdown;
    input.result.total = "9.00";
    return buildReceiptDocument(input);
  };

  it("heads a full invoice with FACTURA and its number, in bold", () => {
    const elements = buildReceiptDocument(FULL_INVOICE_DOCUMENT_FIXTURE).elements;
    expect(elements).toContainEqual({
      kind: "amount",
      caption: "FACTURA",
      amount: "FF/1",
      indent: 0,
      style: { bold: true },
    });
    expect(elements.some((e) => e.kind === "text" && e.text === "Factura completa")).toBe(false);
  });

  it("lists a full invoice's items one row each, before VAT, with the discount as its own row", () => {
    const table = tableOf(buildReceiptDocument(FULL_INVOICE_DOCUMENT_FIXTURE));
    expect(table.header).toEqual({
      units: "Uds",
      item: "Concepto",
      price: "Precio",
      amount: "Importe",
      rate: "IVA",
    });
    expect(table.withRate).toBe(true);
    expect(table.rows).toEqual([
      {
        units: "1",
        item: "Menú del día con un nombre especialmente largo",
        price: "10,00",
        amount: "10,00",
        rate: "21\u00a0%",
      },
      {
        units: "",
        item: "Descuento 10\u00a0%",
        itemIndent: 2,
        price: "",
        amount: "-1,00",
        rate: "21\u00a0%",
      },
      { units: "2", item: "Agua mineral", price: "4,00", amount: "8,00", rate: "10\u00a0%" },
    ]);
  });

  it("prints the owner's set lunch: 9,09, less 0,91, tax base 8,18, VAT 0,82", () => {
    const document = ownerMenu([{ rate: "10.00", base: "8.18", tax: "0.82" }]);
    expect(tableOf(document).withRate).toBe(false);
    expect(tableOf(document).rows).toMatchObject([
      { units: "1", item: "Set lunch", price: "9,09", amount: "9,09" },
      { units: "", item: "Descuento 10\u00a0%", price: "", amount: "-0,91" },
    ]);
    expect(amountRows(document)).toEqual(
      expect.arrayContaining([
        ["Base imponible 10\u00a0%", "8,18 €"],
        ["IVA 10\u00a0%", "0,82 €"],
      ]),
    );
    expect(JSON.stringify(document.elements)).not.toContain("IVA incluido");
  });

  it("prints the record's base and VAT, not the table's, when the two differ", () => {
    // No till path files this record; it pins that the totals are never a sum of the table.
    const document = ownerMenu([{ rate: "10.00", base: "8.19", tax: "0.81" }]);
    expect(amountRows(document)).toEqual(
      expect.arrayContaining([
        ["Base imponible 10\u00a0%", "8,19 €"],
        ["IVA 10\u00a0%", "0,81 €"],
      ]),
    );
    expect(tableOf(document).rows[1]).toMatchObject({ amount: "-0,91" });
  });

  it("prints a count in «ud» with no unit name and keeps any other unit's name", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines[0]!.unitName = { es: "ud" };
    input.result.lines[1] = {
      descriptions: { "es-ES": "Cured ham" },
      unitName: { es: "kg" },
      quantity: "0.35",
      gross: "42.00",
      net: { unitPrice: "109.09", priceQuantity: "1.000", base: "38.18", tax: "3.82", rate: "10" },
    };
    const rows = tableOf(buildReceiptDocument(input)).rows;
    expect(rows[0]).toMatchObject({ units: "1" });
    expect(rows.find((r) => r.item === "Cured ham")).toMatchObject({
      units: "0,35 kg",
      price: "109,09",
      amount: "38,18",
    });
  });

  it("prints an extra priced per portion at its price per portion and nothing after it", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines.push({
      descriptions: { "es-ES": "Extra cheese" },
      parentLineNo: 2,
      unitName: { es: "kg" },
      quantity: "0.100",
      gross: "3.00",
      net: { unitPrice: "1.24", priceQuantity: "0.050", base: "2.48", tax: "0.52", rate: "21" },
    });
    const rows = tableOf(buildReceiptDocument(input)).rows;
    expect(rows.find((r) => r.item === "Extra cheese")).toMatchObject({
      units: "2",
      itemIndent: 2,
      price: "1,24",
      amount: "2,48",
    });
    expect(rows.some((r) => r.price.includes("/"))).toBe(false);
  });

  it("prints a whole-bill discount once per rate at the end of the table (owner, Q10)", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines = [
      {
        descriptions: { "es-ES": "Rioja crianza" },
        quantity: "1",
        gross: "27.00",
        listGross: "30.00",
        listUnitPriceGross: "30.00",
        net: {
          unitPrice: "22.31",
          priceQuantity: "1.000",
          base: "22.31",
          tax: "4.69",
          rate: "21.00",
        },
      },
      {
        descriptions: { "es-ES": "Farmhouse bread" },
        quantity: "1",
        gross: "2.25",
        listGross: "2.50",
        listUnitPriceGross: "2.50",
        net: {
          unitPrice: "2.05",
          priceQuantity: "1.000",
          base: "2.05",
          tax: "0.20",
          rate: "10.00",
        },
      },
    ];
    input.result.billAdjustments = [{ kind: "discount", percentBp: 1000, amount: "3.25" }];
    input.result.vatBreakdown = [
      { rate: "21.00", base: "22.31", tax: "4.69" },
      { rate: "10.00", base: "2.05", tax: "0.20" },
    ];
    input.result.total = "29.25";
    const document = buildReceiptDocument(input);
    const rows = tableOf(document).rows;
    expect(rows.map((r) => [r.item, r.amount, r.rate])).toEqual([
      ["Rioja crianza", "24,79", "21\u00a0%"],
      ["Farmhouse bread", "2,27", "10\u00a0%"],
      ["Descuento 10\u00a0%", "-2,48", "21\u00a0%"],
      ["Descuento 10\u00a0%", "-0,22", "10\u00a0%"],
    ]);
    expect(rows.slice(2).map((r) => r.itemIndent)).toEqual([undefined, undefined]);
    expect(amountRows(document).some(([caption]) => caption!.startsWith("Descuento"))).toBe(false);
  });

  it("keeps a dish's own discount under it and its bill share at the end", () => {
    const input = burgerAndBread();
    input.result.billAdjustments = [{ kind: "discount", percentBp: 1000, amount: "1.33" }];
    expect(
      tableOf(buildReceiptDocument(input)).rows.map((r) => [r.item, r.amount, r.rate]),
    ).toEqual([
      ["Hamburguesa", "9,92", "21\u00a0%"],
      ["Descuento 10\u00a0%", "-0,99", "21\u00a0%"],
      ["Pan de pueblo", "2,27", "10\u00a0%"],
      ["Descuento 10\u00a0%", "-0,90", "21\u00a0%"],
      ["Descuento 10\u00a0%", "-0,22", "10\u00a0%"],
    ]);
  });

  it("puts the end rows in the table with the header, before «Precios sin IVA», when an unfiled dish comes last", () => {
    const input = burgerAndBread();
    input.result.billAdjustments = [{ kind: "discount", percentBp: 1000, amount: "1.33" }];
    input.result.lines.push({ descriptions: { "es-ES": "Coffee" }, quantity: "1", gross: "1.50" });
    const elements = buildReceiptDocument(input).elements;
    const tables = elements.flatMap((e) => (e.kind === "table" ? [e.table] : []));
    expect(tables).toHaveLength(1);
    expect(tables[0]!.header).toBeDefined();
    expect(tables[0]!.rows.slice(-2).map((r) => [r.item, r.amount, r.rate])).toEqual([
      ["Descuento 10\u00a0%", "-0,90", "21\u00a0%"],
      ["Descuento 10\u00a0%", "-0,22", "10\u00a0%"],
    ]);
    const at = (found: (e: (typeof elements)[number]) => boolean) => elements.findIndex(found);
    expect(at((e) => e.kind === "table")).toBeLessThan(
      at((e) => e.kind === "text" && e.text.trim() === "Precios sin IVA"),
    );
  });

  it("prints one plain discount for everything a dish lost when the records could not be placed", () => {
    const input = burgerAndBread();
    input.result.lines[0]!.adjustments = [{ kind: "discount", amount: "2.28" }];
    delete input.result.lines[1]!.listGross;
    delete input.result.lines[1]!.listUnitPriceGross;
    delete input.result.billAdjustments;
    expect(tableOf(buildReceiptDocument(input)).rows.map((r) => [r.item, r.amount])).toEqual([
      ["Hamburguesa", "9,92"],
      ["Descuento", "-1,89"],
      ["Pan de pueblo", "2,05"],
    ]);
  });

  const hamRows = (comped: boolean) => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines = [
      {
        descriptions: { "es-ES": "Cured ham" },
        unitName: { es: "kg" },
        quantity: "0.123",
        gross: comped ? "0.00" : "2.65",
        listGross: "2.95",
        listUnitPriceGross: "24.00",
        net: comped
          ? { unitPrice: "0.00", priceQuantity: "1.000", base: "0.00", tax: "0.00", rate: "10.00" }
          : {
              unitPrice: "19.62",
              priceQuantity: "1.000",
              base: "2.41",
              tax: "0.24",
              rate: "10.00",
            },
        adjustments: [
          comped
            ? { kind: "comp", amount: "2.95" }
            : { kind: "discount", percentBp: 1000, amount: "0.30" },
        ],
      },
    ];
    input.result.vatBreakdown = [
      comped
        ? { rate: "10.00", base: "0.00", tax: "0.00" }
        : { rate: "10.00", base: "2.41", tax: "0.24" },
    ];
    input.result.total = comped ? "0.00" : "2.65";
    return tableOf(buildReceiptDocument(input)).rows;
  };

  it("prints the ham under a kilo at its price, with its own discount (owner, Q9)", () => {
    expect(hamRows(false)).toMatchObject([
      { units: "0,123 kg", item: "Cured ham", price: "21,82", amount: "2,68" },
      { item: "Descuento 10\u00a0%", amount: "-0,27" },
    ]);
  });

  it("prints a comped ham's value and Descuento 100 %", () => {
    expect(hamRows(true)).toMatchObject([
      { units: "0,123 kg", item: "Cured ham", price: "21,82", amount: "2,68" },
      { item: "Descuento 100\u00a0%", amount: "-2,68" },
    ]);
  });

  it("names a dish's row by its own part comp when a bill comp took the rest", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines = [
      {
        descriptions: { "es-ES": "Burger" },
        quantity: "1",
        gross: "0.00",
        listGross: "10.00",
        listUnitPriceGross: "10.00",
        net: {
          unitPrice: "0.00",
          priceQuantity: "1.000",
          base: "0.00",
          tax: "0.00",
          rate: "10.00",
        },
        adjustments: [{ kind: "discount", amount: "6.00" }],
      },
    ];
    input.result.billAdjustments = [{ kind: "discount", percentBp: 10000, amount: "4.00" }];
    input.result.vatBreakdown = [{ rate: "10.00", base: "0.00", tax: "0.00" }];
    input.result.total = "0.00";
    expect(tableOf(buildReceiptDocument(input)).rows.map((r) => r.item)).toEqual([
      "Burger",
      "Descuento",
      "Descuento 100\u00a0%",
    ]);
  });

  it("prints no «Precio sin IVA» line and no per-item Base or IVA line", () => {
    const captions = amountRows(buildReceiptDocument(FULL_INVOICE_DOCUMENT_FIXTURE)).map(
      ([c]) => c,
    );
    expect(captions).not.toContain("Precio sin IVA");
    expect(captions.filter((c) => c!.startsWith("Base"))).toEqual([
      "Base imponible 21\u00a0%",
      "Base imponible 10\u00a0%",
    ]);
  });

  it("prints only the dish with no filed net figures as a with-VAT row, the rest as a table", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    delete input.result.lines[0]!.net;
    const document = buildReceiptDocument(input);
    expect(amountRows(document)).toEqual(
      expect.arrayContaining([
        ["1 × Menú del día con un nombre especialmente largo (IVA incluido)", "12,10 €"],
        ["Descuento 10\u00a0% (IVA incluido)", "-1,21 €"],
      ]),
    );
    const tables = document.elements.flatMap((e) => (e.kind === "table" ? [e.table] : []));
    expect(tables.flatMap((t) => t.rows.map((r) => r.item))).toEqual(["Agua mineral"]);
  });

  it("prints an unfiled dish's share of a bill discount under it, VAT included", () => {
    const label = receiptLabelsFor("es-ES");
    const billDiscount = adjustmentLabel({ kind: "discount", percentBp: 1000 }, "es-ES", label);
    const rows = amountRows(buildReceiptDocument(billDiscountOverTwoRatesWithAnUnfiledLine()));
    expect(rows).toContainEqual([
      `${billDiscount} (${label.vatIncluded})`,
      formatMoney("-0.25", "es-ES"),
    ]);
  });

  it("prints a with-VAT dish priced per pack by its quantity and unit, not its count of packs", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines = [
      {
        descriptions: { "es-ES": "Cured ham" },
        unitName: { es: "kg" },
        quantity: "0.300",
        gross: "9.00",
        net: { unitPrice: "2.73", priceQuantity: "0.100", base: "8.18", tax: "0.82", rate: "10" },
      },
      {
        descriptions: { "es-ES": "Pan" },
        parentLineNo: 1,
        unitName: { es: "ud" },
        quantity: "1",
        gross: "1.00",
      },
    ];
    expect(amountRows(buildReceiptDocument(input))).toContainEqual([
      "0,3 kg Cured ham (IVA incluido)",
      "9,00 €",
    ]);
  });

  it("prints a with-VAT group's extra as the dish prints its quantity: a count in Each names no unit", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result.lines = [
      {
        descriptions: { "es-ES": "Toast" },
        unitName: { es: "ud" },
        quantity: "1",
        gross: "3.00",
      },
      {
        descriptions: { "es-ES": "Pan" },
        parentLineNo: 1,
        unitName: { es: "ud" },
        quantity: "2",
        gross: "1.00",
      },
      {
        descriptions: { "es-ES": "Ham" },
        parentLineNo: 1,
        unitName: { es: "kg" },
        quantity: "0.050",
        gross: "2.00",
      },
    ];
    expect(amountRows(buildReceiptDocument(input))).toEqual(
      expect.arrayContaining([
        ["2 × Pan", "1,00 €"],
        ["0,05 kg Ham", "2,00 €"],
      ]),
    );
  });
});

describe("guests and the amount per person", () => {
  const amounts = (input: ReceiptDocumentInput) =>
    buildReceiptDocument(input).elements.flatMap((e) =>
      e.kind === "amount" ? [[e.caption, e.amount]] : [],
    );
  const guestsAt = (elements: readonly ReceiptElement[], caption: string) =>
    elements.findIndex((e) => e.kind === "amount" && e.caption === caption);

  it("prints guests and the amount per person after the payment, in its own section", () => {
    const { elements } = buildReceiptDocument({ ...FULL_INVOICE_DOCUMENT_FIXTURE, guests: 4 });
    const at = guestsAt(elements, "4 comensales · por persona");
    expect(elements[at]).toMatchObject({ amount: "4,92 €" }); // 19,69 ÷ 4 = 4,9225 → 4,92
    const change = guestsAt(elements, "Cambio");
    expect(at).toBeGreaterThan(change);
    expect(elements[at - 1]).toEqual({ kind: "rule" });
    expect(elements[at + 1]).toEqual({ kind: "rule" }); // the fixture's footer «Hasta pronto» follows
  });

  it("prints no guests line without guests", () => {
    expect(
      JSON.stringify(buildReceiptDocument(FULL_INVOICE_DOCUMENT_FIXTURE).elements),
    ).not.toContain("comensal");
  });

  it("says comensal for one guest", () => {
    expect(amounts({ ...FULL_INVOICE_DOCUMENT_FIXTURE, guests: 1 })).toContainEqual([
      "1 comensal · por persona",
      "19,69 €",
    ]);
  });

  it("rounds a half cent away from zero", () => {
    const input = {
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      guests: 2,
      result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, total: "0.05" },
    };
    expect(amounts(input)).toContainEqual(["2 comensales · por persona", "0,03 €"]);
  });

  it("prints the line in the receipt's language", () => {
    expect(
      amounts({ ...FULL_INVOICE_DOCUMENT_FIXTURE, guests: 3, invoiceLocale: "ca-ES" }),
    ).toContainEqual(["3 comensals · per persona", "6,56 €"]); // 19,69 ÷ 3 = 6,5633 → 6,56
  });

  it.each(["es-ES", "en-GB", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
    "leaves guests off a total of zero or below in %s",
    (invoiceLocale) => {
      const { perPerson } = receiptLabelsFor(invoiceLocale);
      const captions = (total: string) =>
        amounts({
          ...FULL_INVOICE_DOCUMENT_FIXTURE,
          guests: 2,
          invoiceLocale,
          result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, total },
        }).map(([caption]) => caption);
      const guestLine = expect.stringContaining(perPerson);
      expect(captions("30.00")).toContainEqual(guestLine);
      expect(captions("0.00")).not.toContainEqual(guestLine);
      expect(captions("-30.00")).not.toContainEqual(guestLine);
    },
  );

  it("prints it after the payment on a simplified receipt too", () => {
    const { elements } = buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      guests: 4,
      result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, invoiceType: "F2" },
    });
    const at = guestsAt(elements, "4 comensales · por persona");
    expect(elements[at]).toMatchObject({ amount: "4,92 €" });
    expect(at).toBeGreaterThan(guestsAt(elements, "Cambio"));
    expect(elements[at - 1]).toEqual({ kind: "rule" });
    expect(elements[at + 1]).toEqual({ kind: "rule" });
  });

  it("follows the TOTAL section's rule when no payment is printed", () => {
    expect(FULL_INVOICE_DOCUMENT_FIXTURE.result.payments).toBeUndefined();
    const { elements } = buildReceiptDocument({
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      guests: 4,
      result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, tender: { method: "unpaid" } },
    });
    const at = guestsAt(elements, "4 comensales · por persona");
    expect(elements[at]).toMatchObject({ amount: "4,92 €" });
    expect(elements[at - 1]).toEqual({ kind: "rule" });
    expect(elements[at - 2]).toMatchObject({ kind: "amount", caption: "TOTAL" });
  });
});

describe("the header rows: order, number and date (A754)", () => {
  const ISSUED = FULL_INVOICE_DOCUMENT_FIXTURE.result.issuedAt;
  const SIMPLIFIED: ReceiptDocumentInput = {
    ...FULL_INVOICE_DOCUMENT_FIXTURE,
    result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, invoiceType: "F2" },
  };
  const header = (input: ReceiptDocumentInput): unknown[] => {
    const elements = buildReceiptDocument(input).elements;
    const first = elements.findIndex((e) => e.kind === "amount");
    const end = elements.findIndex((e, at) => at > first && e.kind === "rule");
    return elements.slice(first, end);
  };
  const amount = (
    caption: string,
    value: string,
    extra: { style?: { bold: true }; gap?: number } = {},
  ): ReceiptElement => ({ kind: "amount", caption, amount: value, indent: 0, ...extra });

  it.each([
    { paperWidth: undefined, date: () => receiptDateTime(ISSUED, "es-ES", 120) },
    { paperWidth: "80mm" as const, date: () => receiptDateTime(ISSUED, "es-ES", 120) },
    { paperWidth: "58mm" as const, date: () => receiptDateTimeNumeric(ISSUED, "es-ES", 120) },
  ])("puts the number and the date on one row on paper $paperWidth", ({ paperWidth, date }) => {
    expect(date()).toMatch(
      paperWidth === "58mm" ? /^1[78]\/08\/2026 \d{2}:34$/u : /ago 2026, \d{2}:34$/u,
    );
    expect(header({ ...SIMPLIFIED, ...(paperWidth ? { paperWidth } : {}) })).toEqual([
      amount("Mesa 6", "Pedido 41", { gap: 2 }),
      amount("FF/1", date(), { gap: 2 }),
    ]);
  });

  it("puts a table-less order on the right of the first row", () => {
    expect(
      header({ ...SIMPLIFIED, result: { ...SIMPLIFIED.result, orderLabel: null } })[0],
    ).toEqual(amount("", "Pedido 41", { gap: 2 }));
  });

  // Fails if a takeaway sale's receipt stops saying so, says it in the wrong language, an eat-in
  // one gains the line, or the takeaway line changes the goods table.
  it.each([
    { invoiceLocale: "es-ES", words: "Para llevar" },
    { invoiceLocale: "en-GB", words: "Take away" },
  ])("says $words under the order row of a takeaway sale", ({ invoiceLocale, words }) => {
    const eatIn = { ...SIMPLIFIED, invoiceLocale };
    const takeaway = { ...eatIn, result: { ...eatIn.result, takeAway: true as const } };
    const [order, ...rest] = header(eatIn);
    expect(header(takeaway)).toEqual([
      order,
      { kind: "text", text: words, indent: 0, style: { bold: true } },
      ...rest,
    ]);
    const texts = (input: ReceiptDocumentInput) =>
      buildReceiptDocument(input).elements.flatMap((e) => (e.kind === "text" ? [e.text] : []));
    expect(texts(eatIn)).not.toContain(words);
    const tables = (input: ReceiptDocumentInput) =>
      buildReceiptDocument(input).elements.filter((e) => e.kind === "table");
    expect(tables(takeaway)).toEqual(tables(eatIn));
  });

  it("keeps a full invoice's rate column on a takeaway sale", () => {
    const takeaway = {
      ...FULL_INVOICE_DOCUMENT_FIXTURE,
      result: { ...FULL_INVOICE_DOCUMENT_FIXTURE.result, takeAway: true as const },
    };
    const tables = (input: ReceiptDocumentInput) =>
      buildReceiptDocument(input).elements.filter((e) => e.kind === "table");
    expect(tables(takeaway)).toEqual(tables(FULL_INVOICE_DOCUMENT_FIXTURE));
    expect(
      buildReceiptDocument(takeaway).elements.some(
        (e) => e.kind === "text" && e.text === "Para llevar",
      ),
    ).toBe(true);
  });

  describe("with a five-symbol installation name in the invoice number", () => {
    const printedHeader = (
      paperWidth: "58mm" | "80mm",
      invoiceNumber: string,
      issuedAt = ISSUED,
    ): string[] => {
      const lines = printedLines(
        formatReceipt({
          ...SIMPLIFIED,
          result: { ...SIMPLIFIED.result, invoiceNumber, issuedAt },
          printer: { paperWidth, resolution: "180dpi" },
        }),
      );
      const first = lines.findIndex((line) => line.startsWith("Mesa 6"));
      return lines.slice(first, lines.indexOf("-".repeat(lines[first]!.length), first));
    };

    it("prints a four-digit counter and the numeric date on one line on 58 mm", () => {
      const date = receiptDateTimeNumeric(ISSUED, "es-ES", 120);
      expect(printedHeader("58mm", "A-0CZZW/9999")).toEqual([
        "Mesa 6               Pedido 41",
        `A-0CZZW/9999  ${date}`,
      ]);
    });

    it("moves the date to its own right-aligned line on 58 mm at five digits, cutting nothing", () => {
      const date = receiptDateTimeNumeric(ISSUED, "es-ES", 120);
      expect(printedHeader("58mm", "A-0CZZW/10000")).toEqual([
        "Mesa 6               Pedido 41",
        "A-0CZZW/10000",
        date.padStart(30),
      ]);
    });

    it("fits a ten-digit counter beside the longest Spanish date on 80 mm", () => {
      const september = "2026-09-28T20:34:00.000Z";
      const date = receiptDateTime(september, "es-ES", 120);
      for (let month = 0; month < 12; month++) {
        const other = new Date(Date.UTC(2026, month, 28, 20, 34)).toISOString();
        expect(date.length).toBeGreaterThanOrEqual(receiptDateTime(other, "es-ES", 120).length);
      }
      expect(printedHeader("80mm", "A-0CZZW/9999999999", september)).toEqual([
        "Mesa 6                           Pedido 41",
        `A-0CZZW/9999999999${date.padStart(42 - 18)}`,
      ]);
    });
  });

  it.each([undefined, "80mm" as const, "58mm" as const])(
    "keeps a full invoice's FACTURA and Fecha on rows of their own on paper %s",
    (paperWidth) => {
      expect(
        header({ ...FULL_INVOICE_DOCUMENT_FIXTURE, ...(paperWidth ? { paperWidth } : {}) }),
      ).toEqual([
        amount("Mesa 6", "Pedido 41", { gap: 2 }),
        amount("FACTURA", "FF/1", { style: { bold: true } }),
        amount("Fecha", "18 ago 2026, 00:34"),
      ]);
    },
  );
});

describe("recipient country presentation", () => {
  it.each(["es-ES", "ca-ES", "gl-ES", "eu-ES", "en-GB", "es", "unknown"])(
    "uses receipt language %s independently of raw address shape",
    (locale) => {
      const names = getCountryPack("ES")!.countryNames!;
      const country =
        names[
          locale === "en-GB" || locale === "ca-ES" || locale === "gl-ES" || locale === "eu-ES"
            ? locale
            : "es-ES"
        ]!;
      for (const [address, shown] of [
        ["2 Main Street, 28013 Madrid, Madrid", "2 Main Street, 28013 Madrid"],
        ["Saved customer address", "Saved customer address"],
        [
          `2 Main Street, 08860 Castelldefels, Barcelona, ${names["es-ES"]}`,
          `2 Main Street, 08860 Castelldefels, Barcelona, ${names["es-ES"]}`,
        ],
      ] as const) {
        const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
        input.invoiceLocale = locale;
        input.result.recipient!.address = address;
        const before = structuredClone(input);
        const words = buildReceiptDocument(input).elements.flatMap((e) =>
          e.kind === "text" ? [e.text] : [],
        );
        expect(words).toContain(shown);
        expect(words[words.indexOf(shown) + 1]).toBe(country);
        expect(words.filter((word) => word === country)).toHaveLength(1);
        expect(input).toEqual(before);
      }
    },
  );
  it.each(["58mm", "80mm"] as const)(
    "prints the saved country on %s in every Spain receipt language",
    (paperWidth) => {
      for (const locale of getCountryPack("ES")!.invoiceLocales) {
        const input = structuredClone(FULL_INVOICE_FIXTURE);
        input.invoiceLocale = locale;
        input.result.recipient!.address = "2 Main Street, 28013 Madrid, Madrid";
        input.printer = { paperWidth, resolution: "180dpi" };
        const words = printedLines(formatReceipt(input)).map((line) => line.trim());
        const country = getCountryPack("ES")!.countryNames![locale]!;
        expect(words.filter((word) => word === country)).toHaveLength(1);
        expect(words).not.toContain("Spain");
      }
    },
  );
});

it.each(["es-ES", "ca-ES", "gl-ES", "eu-ES", "en-GB", "unknown"])(
  "renders a French snapshot country using invoice words at %s without changing its address",
  (locale) => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = locale;
    input.result.recipient = {
      taxId: "Passport 123",
      legalName: "Alex Guest",
      address: "2 Main Street, Paris",
      countryCode: "FR",
    };
    const before = structuredClone(input);
    const language = ["en-GB", "es-ES", "ca-ES", "gl-ES", "eu-ES"].includes(locale)
      ? locale
      : "es-ES";
    const country = new Intl.DisplayNames([language], { type: "region" }).of("FR");
    const words = buildReceiptDocument(input).elements.flatMap((element) =>
      element.kind === "text" ? [element.text] : [],
    );
    expect(words[words.indexOf("2 Main Street, Paris") + 1]).toBe(country);
    expect(words.filter((word) => word === country)).toHaveLength(1);
    expect(input).toEqual(before);
  },
);
it.each(["58mm", "80mm"] as const)("prints a foreign snapshot country once on %s", (paperWidth) => {
  const input = structuredClone(FULL_INVOICE_FIXTURE);
  input.invoiceLocale = "ca-ES";
  input.result.recipient = {
    taxId: "Passport 123",
    legalName: "Alex Guest",
    address: "2 Main Street, Paris",
    countryCode: "FR",
  };
  input.printer = { paperWidth, resolution: "180dpi" };
  const country = new Intl.DisplayNames(["ca-ES"], { type: "region" }).of("FR")!;
  const words = printedLines(formatReceipt(input)).map((line) => line.trim());
  expect(words).toContain("2 Main Street, Paris");
  expect(words.filter((word) => word === country)).toHaveLength(1);
});

it.each([
  ["en-GB", "Passport"],
  ["es-ES", "Pasaporte"],
  ["ca-ES", "Passaport"],
  ["gl-ES", "Pasaporte"],
  ["eu-ES", "Pasaportea"],
])("labels an actual passport in receipt language %s", (locale, label) => {
  const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
  input.invoiceLocale = locale;
  input.result.recipient = {
    taxId: " Ab-09 /xy ",
    identifierType: "passport",
    identifierCountryCode: "FR",
    legalName: "Guest",
    address: "2 Main Street, Paris",
    countryCode: "ES",
  };
  const before = structuredClone(input);
  const words = buildReceiptDocument(input).elements.flatMap((e) =>
    e.kind === "text" ? [e.text] : [],
  );
  expect(words).toContain(`${label}:  Ab-09 /xy `);
  expect(words).not.toContain("NIF:  Ab-09 /xy ");
  expect(input).toEqual(before);
});

it.each(["58mm", "80mm"] as const)(
  "prints an actual passport label in English and Spanish on %s",
  (paperWidth) => {
    for (const [locale, label] of [
      ["en-GB", "Passport"],
      ["es-ES", "Pasaporte"],
    ]) {
      const input = structuredClone(FULL_INVOICE_FIXTURE);
      input.invoiceLocale = locale!;
      input.printer = { paperWidth, resolution: "180dpi" };
      input.result.recipient = {
        taxId: "Ab-09/xy",
        identifierType: "passport",
        identifierCountryCode: "FR",
        legalName: "Guest",
        countryCode: "ES",
        address: "2 Main Street, Madrid",
      };
      const lines = printedLines(formatReceipt(input)).map((line) => line.trim());
      expect(lines).toContain(`${label}: Ab-09/xy`);
      expect(lines).not.toContain("NIF: Ab-09/xy");
    }
  },
);

describe("identical dishes on the receipt (A803)", () => {
  const draftBeer = { descriptions: { "es-ES": "Beer" }, quantity: "1", gross: "1.50" };
  const spicyPotatoes = { descriptions: { "es-ES": "Bravas" }, quantity: "1", gross: "6.00" };
  const oneRate = [{ rate: "10.00", base: "8.18", tax: "0.82" }];
  const simplified = (lines: ReceiptDocumentInput["result"]["lines"], vatBreakdown = oneRate) => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.result = {
      ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
      invoiceType: "F2",
      lines,
      total: "9.00",
      vatBreakdown,
      tender: { method: "unpaid" },
    };
    delete input.result.recipient;
    return buildReceiptDocument(input).elements.flatMap((e): [string, string][] =>
      e.kind === "amount"
        ? [[e.caption, e.amount]]
        : e.kind === "taxTable"
          ? e.rows.map((row) => [row.rate, `${row.base} + ${row.tax} = ${row.total}`])
          : [],
    );
  };

  it("A803 portion grouping: two filed rows of Beer at 1.50 print Beer 2 3,00", () => {
    const rows = simplified([draftBeer, spicyPotatoes, draftBeer]);
    expect(rows.slice(2, 4)).toEqual([
      ["Beer\u00a0×\u00a02", "3,00"],
      ["Bravas", "6,00"],
    ]);
  });

  it("A803 portion grouping: a different price, VAT rate, list price or adjustment entry keeps rows apart", () => {
    const rows = simplified([
      draftBeer,
      { ...draftBeer, gross: "1.60" },
      { ...draftBeer, listGross: "2.00" },
      {
        ...draftBeer,
        adjustments: [{ kind: "comp", amount: "1.50" }],
        gross: "0.00",
        listGross: "1.50",
      },
    ]);
    expect(rows.slice(2, 7)).toEqual([
      ["Beer", "1,50"],
      ["Beer", "1,60"],
      ["Beer", "2,00"],
      ["Beer", "1,50"],
      ["  Descuento 100\u00a0%", "-1,50"],
    ]);
    const twoRates = [
      { rate: "10.00", base: "1.36", tax: "0.14" },
      { rate: "21.00", base: "1.24", tax: "0.26" },
    ];
    expect(simplified([draftBeer, draftBeer], twoRates).slice(2, 4)).toEqual([
      ["Beer", "1,50"],
      ["Beer", "1,50"],
    ]);
  });

  it("A803 portion grouping: a dish's extras print once for the group, their quantities added", () => {
    const burger = { descriptions: { "es-ES": "Burger" }, quantity: "1", gross: "10.00" };
    const cheese = (parentLineNo: number) => ({
      descriptions: { "es-ES": "Queso" },
      quantity: "2",
      gross: "2.00",
      parentLineNo,
    });
    expect(simplified([burger, cheese(1), burger, cheese(3)]).slice(2, 4)).toEqual([
      ["Burger\u00a0×\u00a02", "20,00"],
      ["  Queso\u00a0×\u00a04", "4,00"],
    ]);
  });

  it("A803 portion grouping: measured rows never group", () => {
    const ham = {
      descriptions: { "es-ES": "Ham" },
      unitName: { es: "kg" },
      unitPrecision: 3,
      quantity: "0.150",
      gross: "4.50",
    };
    expect(simplified([ham, ham]).slice(2, 4)).toEqual([
      ["Ham\u00a00,15\u00a0kg", "4,50"],
      ["Ham\u00a00,15\u00a0kg", "4,50"],
    ]);
  });

  it("A803 portion grouping: printed totals equal the filed total and breakdown", () => {
    const rows = simplified([draftBeer, spicyPotatoes, draftBeer]);
    const goods = rows.slice(
      2,
      rows.findIndex(([caption]) => caption === "TOTAL"),
    );
    const cents = goods.reduce((sum, [, amount]) => sum + Number(amount.replace(",", "")), 0);
    expect(cents).toBe(900);
    expect(rows.slice(-2)).toEqual([
      ["TOTAL", "9,00 €"],
      ["10\u00a0%", "8,18 + 0,82 = 9,00"],
    ]);
  });

  it("A803 portion grouping: the full invoice lists every filed row", () => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    const filedDraftBeer = {
      ...draftBeer,
      net: { unitPrice: "1.36", priceQuantity: "1.000", base: "1.36", tax: "0.14", rate: "10" },
    };
    input.result.lines = [filedDraftBeer, filedDraftBeer];
    input.result.total = "3.00";
    input.result.vatBreakdown = [{ rate: "10", base: "2.72", tax: "0.28" }];
    const rows = buildReceiptDocument(input).elements.flatMap((e) =>
      e.kind === "table" ? e.table.rows : [],
    );
    expect(rows.map((row) => [row.units, row.item, row.amount])).toEqual([
      ["1", "Beer", "1,36"],
      ["1", "Beer", "1,36"],
    ]);
  });
});

describe("a quantity joined to its name (A1913)", () => {
  type Line = ReceiptDocumentInput["result"]["lines"][number];
  const line = (names: [string, string], quantity: string, extra: Partial<Line> = {}): Line => ({
    descriptions: { "es-ES": names[0], "en-GB": names[1] },
    quantity,
    gross: "2.00",
    ...extra,
  });
  const underDish = { parentLineNo: 1 };
  const weighed = { unitName: { es: "kg", en: "kg" }, unitPrecision: 3 };
  const portioned = { unitName: { es: "rac", en: "srv" }, unitPrecision: 2 };
  const inputOf = (lines: Line[], invoiceLocale: string, invoiceType: "F1" | "F2" | "R5") => {
    const input = structuredClone(FULL_INVOICE_DOCUMENT_FIXTURE);
    input.invoiceLocale = invoiceLocale;
    input.result.invoiceType = invoiceType;
    input.result.lines = lines;
    if (invoiceType === "F2") delete input.result.recipient;
    if (invoiceType === "R5") {
      input.result.corrects = { invoiceNumber: "FF/1", issuedAt: "2026-08-17T22:34:00.000Z" };
    }
    return input;
  };
  it("keeps the count with the last word of a wrapped receipt dish", () => {
    const name = "Slow roasted potato with herbs";
    const { result } = inputOf([line([name, name], "2")], "en-GB", "F2");
    const rows = printedLines(
      formatReceipt({
        ...FULL_INVOICE_FIXTURE,
        result,
        invoiceLocale: "en-GB",
        printer: { paperWidth: "58mm", resolution: "180dpi" },
      }),
    );
    expect(rows.filter((row) => /Slow|herbs/u.test(row))).toEqual([
      "Slow roasted potato with",
      expect.stringMatching(/^herbs × 2 +2\.00$/u),
    ]);
  });

  const goods = (lines: Line[], invoiceLocale: string, invoiceType: "F2" | "R5" = "F2") => {
    const { elements } = buildReceiptDocument(inputOf(lines, invoiceLocale, invoiceType));
    return elements
      .flatMap((element) =>
        element.kind === "amount" ? [{ caption: element.caption, indent: element.indent }] : [],
      )
      .filter(({ caption }) => lines.some((l) => caption.includes(nameOf(l, invoiceLocale))));
  };
  const nameOf = ({ descriptions }: Line, locale: string) =>
    descriptions[locale] ?? descriptions["es-ES"]!;
  const net = {
    unitPrice: "6.67",
    priceQuantity: "1.000",
    base: "1.00",
    tax: "0.10",
    rate: "10",
  };
  const tableUnits = (input: ReceiptDocumentInput) =>
    buildReceiptDocument(input).elements.flatMap((element) =>
      element.kind === "table" ? element.table.rows.map(({ units, item }) => [units, item]) : [],
    );

  it.each([
    ["es-ES", "Gravy\u00a0×\u00a02", "Jamón\u00a00,35\u00a0kg", "Ensalada\u00a01\u00a0rac"],
    ["en-GB", "Gravy\u00a0×\u00a02", "Ham\u00a00.35\u00a0kg", "Salad\u00a01\u00a0srv"],
  ])("puts amounts after extra names in %s", (locale, gravy, ham, salad) => {
    const lines = [
      line(["Tostada", "Toast"], "1"),
      line(["Gravy", "Gravy"], "2", underDish),
      line(["Salsa", "Sauce"], "1", underDish),
      line(["Jamón", "Ham"], "0.350", { ...weighed, ...underDish }),
      line(["Ensalada", "Salad"], "1.000", { ...portioned, ...underDish }),
    ];
    const dish = nameOf(lines[0]!, locale);
    expect(goods(lines, locale)).toEqual([
      { caption: dish, indent: 0 },
      { caption: `  ${gravy}`, indent: 2 },
      { caption: `  ${nameOf(lines[2]!, locale)}`, indent: 2 },
      { caption: `  ${ham}`, indent: 2 },
      { caption: `  ${salad}`, indent: 2 },
    ]);
  });

  it.each([
    ["es-ES", "Jamón\u00a00,35\u00a0kg"],
    ["en-GB", "Ham\u00a00.35\u00a0kg"],
    ["ca-ES", "Jamón\u00a00,35\u00a0kg"],
    ["gl-ES", "Jamón\u00a00,35\u00a0kg"],
  ])("prints a weight after the dish and no count sign in %s", (locale, caption) => {
    const descriptions = { [locale]: caption.split("\u00a0")[0]! };
    expect(goods([{ ...line(["", ""], "0.350", weighed), descriptions }], locale)).toEqual([
      { caption, indent: 0 },
    ]);
  });

  it.each([
    ["es-ES", "Solomillo\u00a0×\u00a0-1", "Jamón\u00a0-0,35\u00a0kg"],
    ["en-GB", "Sirloin\u00a0×\u00a0-1", "Ham\u00a0-0.35\u00a0kg"],
  ])("keeps the minus sign of a corrective's amounts in %s", (locale, counted, measured) => {
    const negative = { gross: "-2.00" };
    const lines = [
      line(["Solomillo", "Sirloin"], "-1", negative),
      line(["Jamón", "Ham"], "-0.350", { ...weighed, ...negative }),
    ];
    expect(goods(lines, locale, "R5").map(({ caption }) => caption)).toEqual([counted, measured]);
  });

  it.each([
    ["es-ES", "0,15 kg", "1 rac"],
    ["en-GB", "0.15 kg", "1 srv"],
  ])("trims a full invoice's table quantities and keeps their column in %s", (locale, kg, srv) => {
    const lines = [
      line(["Tostada", "Toast"], "1", { net }),
      line(["Jamón", "Ham"], "0.150", { ...weighed, ...underDish, net }),
      line(["Ensalada", "Salad"], "1.000", { ...portioned, ...underDish, net }),
    ];
    const input = inputOf(lines, locale, "F1");
    const names = lines.map((l) => nameOf(l, locale));
    expect(tableUnits(input)).toEqual([
      ["1", names[0]],
      [kg, names[1]],
      [srv, names[2]],
    ]);
    expect(pageRows(input).map(([item, units]) => [item, units])).toEqual([
      [names[0], "1"],
      [names[1], kg],
      [names[2], srv],
    ]);
  });

  it.each([
    ["es-ES", "0,35 kg"],
    ["en-GB", "0.35 kg"],
  ])(
    "gives an extra's total in a simplified A4 page's column, with no sign, in %s",
    (locale, kg) => {
      const lines = [
        line(["Hamburguesa", "Burger"], "2"),
        line(["Queso", "Cheese"], "4", underDish),
        line(["Salsa", "Sauce"], "2", underDish),
        line(["Jamón", "Ham"], "0.350", { ...weighed, ...underDish }),
      ];
      const [burger, cheese, sauce, ham] = lines.map((l) => nameOf(l, locale));
      expect(goods(lines, locale).map(({ caption }) => caption)).toEqual([
        `${burger}\u00a0×\u00a02`,
        `  ${cheese}\u00a0×\u00a04`,
        `  ${sauce}\u00a0×\u00a02`,
        `  ${ham}\u00a0${kg.replace(" ", "\u00a0")}`,
      ]);
      expect(pageRows(inputOf(lines, locale, "F2")).map(([item, units]) => [item, units])).toEqual([
        [burger, "2"],
        [cheese, "4"],
        [sauce, "2"],
        [ham, kg],
      ]);
    },
  );

  it.each([
    [
      "es-ES",
      "two dishes, two extras each",
      "-2",
      "-4",
      "Tarta\u00a0×\u00a0-2",
      "Queso\u00a0×\u00a0-4",
      "-4",
    ],
    [
      "en-GB",
      "two dishes, two extras each",
      "-2",
      "-4",
      "Pie\u00a0×\u00a0-2",
      "Cheese\u00a0×\u00a0-4",
      "-4",
    ],
    [
      "es-ES",
      "two dishes, one extra each",
      "-2",
      "-2",
      "Tarta\u00a0×\u00a0-2",
      "Queso\u00a0×\u00a0-2",
      "-2",
    ],
    [
      "en-GB",
      "two dishes, one extra each",
      "-2",
      "-2",
      "Pie\u00a0×\u00a0-2",
      "Cheese\u00a0×\u00a0-2",
      "-2",
    ],
    [
      "es-ES",
      "one dish, two extras",
      "-1",
      "-2",
      "Tarta\u00a0×\u00a0-1",
      "Queso\u00a0×\u00a0-2",
      "-2",
    ],
    [
      "en-GB",
      "one dish, two extras",
      "-1",
      "-2",
      "Pie\u00a0×\u00a0-1",
      "Cheese\u00a0×\u00a0-2",
      "-2",
    ],
    ["es-ES", "one dish, one extra", "-1", "-1", "Tarta\u00a0×\u00a0-1", "Queso", ""],
    ["en-GB", "one dish, one extra", "-1", "-1", "Pie\u00a0×\u00a0-1", "Cheese", ""],
    [
      "es-ES",
      "a part of a dish",
      "-1.5",
      "-3",
      "Tarta\u00a0×\u00a0-1,5",
      "Queso\u00a0×\u00a0-3",
      "-3",
    ],
    [
      "en-GB",
      "a part of a dish",
      "-1.5",
      "-3",
      "Pie\u00a0×\u00a0-1.5",
      "Cheese\u00a0×\u00a0-3",
      "-3",
    ],
  ])(
    "credits an extra's total on the roll and on A4 in %s: %s",
    (locale, _case, dishCount, extraCount, pie, cheese, onA4) => {
      const lines = [
        line(["Tarta", "Pie"], dishCount, { gross: "-8.00" }),
        line(["Queso", "Cheese"], extraCount, { gross: "-4.00", ...underDish }),
      ];
      expect(goods(lines, locale, "R5").map(({ caption }) => caption)).toEqual([
        pie,
        `  ${cheese}`,
      ]);
      expect(pageRows(inputOf(lines, locale, "R5")).map(([item, units]) => [item, units])).toEqual([
        [nameOf(lines[0]!, locale), pie.split("\u00a0")[2]!],
        [nameOf(lines[1]!, locale), onA4],
      ]);
    },
  );

  const namedLikeEach = { unitName: { es: "ud", en: "ea" }, unitPrecision: 1 };

  it.each([
    ["es-ES", "F2", "1", "1.000", "", "1", "", ""],
    ["en-GB", "F2", "1", "1.000", "", "1", "", ""],
    ["es-ES", "F2", "1", "2.000", "", "1", "\u00a0×\u00a02", "2"],
    ["en-GB", "F2", "1", "2.000", "", "1", "\u00a0×\u00a02", "2"],
    ["es-ES", "F2", "1", "0.500", "", "1", "\u00a00,5\u00a0ud", "0,5 ud"],
    ["en-GB", "F2", "1", "0.500", "", "1", "\u00a00.5\u00a0ea", "0.5 ea"],
    ["es-ES", "F2", "0.500", "1.500", "\u00a00,5\u00a0ud", "0,5 ud", "\u00a01,5\u00a0ud", "1,5 ud"],
    ["en-GB", "F2", "0.500", "1.500", "\u00a00.5\u00a0ea", "0.5 ea", "\u00a01.5\u00a0ea", "1.5 ea"],
    ["es-ES", "R5", "-1", "-1.000", "\u00a0×\u00a0-1", "-1", "", ""],
    ["es-ES", "R5", "-1", "-2.000", "\u00a0×\u00a0-1", "-1", "\u00a0×\u00a0-2", "-2"],
    [
      "es-ES",
      "R5",
      "-1.500",
      "-0.500",
      "\u00a0-1,5\u00a0ud",
      "-1,5 ud",
      "\u00a0-0,5\u00a0ud",
      "-0,5 ud",
    ],
    [
      "en-GB",
      "R5",
      "-1.500",
      "-0.500",
      "\u00a0-1.5\u00a0ea",
      "-1.5 ea",
      "\u00a0-0.5\u00a0ea",
      "-0.5 ea",
    ],
  ] as const)(
    "counts whole amounts and keeps a fraction's unit, in a unit only named like Each, in %s: %s, %s with %s",
    (locale, type, dishCount, extraCount, dishSuffix, dishColumn, extraSuffix, extraColumn) => {
      const lines = [
        line(["Hamburguesa", "Burger"], dishCount, namedLikeEach),
        line(["Huevos", "Eggs"], extraCount, { ...namedLikeEach, ...underDish }),
      ];
      const [burger, eggs] = lines.map((l) => nameOf(l, locale));
      expect(goods(lines, locale, type)).toEqual([
        { caption: `${burger}${dishSuffix}`, indent: 0 },
        {
          caption: `  ${eggs}${extraSuffix}`,
          indent: 2,
        },
      ]);
      expect(pageRows(inputOf(lines, locale, type)).map((row) => row.slice(0, 2))).toEqual([
        [burger, dishColumn],
        [eggs, extraColumn],
      ]);
    },
  );

  it("keeps a fraction's unit in a full invoice's table, in a unit only named like Each", () => {
    const lines = [
      line(["Hamburguesa", "Burger"], "0.500", { ...namedLikeEach, net }),
      line(["Huevos", "Eggs"], "2.000", { ...namedLikeEach, ...underDish, net }),
      line(["Queso", "Cheese"], "1.500", { ...namedLikeEach, ...underDish, net }),
    ];
    const input = inputOf(lines, "es-ES", "F1");
    expect(tableUnits(input)).toEqual([
      ["0,5 ud", "Hamburguesa"],
      ["2", "Huevos"],
      ["1,5 ud", "Queso"],
    ]);
    expect(pageRows(input).map((row) => row.slice(0, 2))).toEqual([
      ["Hamburguesa", "0,5 ud"],
      ["Huevos", "2"],
      ["Queso", "1,5 ud"],
    ]);
  });

  it.each([
    ["1.500", "6.00", "4,00 € / ud", "4,00 € / ud"],
    ["2.000", "8.00", "4,00 € por unidad", "4,00 €"],
  ])(
    "prices %s of a dish in a unit only named like Each by the unit it prints",
    (count, gross, onRoll, onA4) => {
      const lines = [
        line(["Hamburguesa", "Burger"], count, { ...namedLikeEach, gross, unitPriceGross: "4.00" }),
      ];
      const input = inputOf(lines, "es-ES", "F2");
      const texts = buildReceiptDocument(input).elements.flatMap((element) =>
        element.kind === "text" ? [element.text.trim()] : [],
      );
      expect(texts).toContain(onRoll);
      expect(pageRows(input)[0]![2]).toBe(onA4);
    },
  );
});

describe("recorded issue offsets on plain F2 receipts", () => {
  it.each(["58mm", "80mm"] as const)("prints the recorded midnight on %s", (paperWidth) => {
    for (const [offset, day, time] of [
      [120, "15", "01:30"],
      [0, "14", "23:30"],
    ] as const) {
      const result = {
        ...FULL_INVOICE_DOCUMENT_FIXTURE.result,
        invoiceType: "F2" as const,
        issuedAt: "2026-10-14T23:30:00.000Z",
        issuedOffsetMinutes: offset,
        qr: "",
      };
      delete result.recipient;
      const input = { ...FULL_INVOICE_DOCUMENT_FIXTURE, invoiceLocale: "en-GB", result };
      const bytes = formatReceipt({ ...input, printer: { paperWidth, resolution: "180dpi" } });
      const printed = printedLines(bytes).join(" ").replace(/\s+/g, " ");
      expect(printed).toContain(
        paperWidth === "58mm" ? `${day}/10/2026 ${time}` : `${day} Oct 2026, ${time}`,
      );
      const document = buildReceiptDocument({ ...input, paperWidth });
      expect(document.elements).toContainEqual(
        expect.objectContaining({
          kind: "amount",
          caption: result.invoiceNumber,
          amount: paperWidth === "58mm" ? `${day}/10/2026 ${time}` : `${day} Oct 2026, ${time}`,
        }),
      );
    }
  });
});

describe("the corrective invoice (R5)", () => {
  const CORRECTIVE: ReceiptDocumentInput["result"] = {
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
    },
    total: "-5.00",
    // Its own stored split, which no sum of the lines below gives.
    vatBreakdown: [{ rate: "21.00", base: "-4.13", tax: "-0.87" }],
    lines: [
      {
        descriptions: { "es-ES": "Croquetas de jamón", "en-GB": "Ham croquettes" },
        quantity: "-1",
        gross: "-6.00",
      },
    ],
    tender: { method: "unpaid" },
    qr: "https://prewww2.aeat.es/wlpl/TIKE-CONT/ValidarQR?nif=B12345678&numserie=R%2F7&fecha=12-11-2026&importe=-5.00",
    qrText: { caption: "QR tributario:", legend: "VERI*FACTU" },
  };
  const corrective = (paperWidth: "58mm" | "80mm", invoiceLocale: string) => {
    const bytes = formatReceipt({
      result: CORRECTIVE,
      issuer: { venueName: "The Good Deli", nif: "B12345678" },
      receipt: {},
      invoiceLocale,
      namesLocale: invoiceLocale,
      printer: { paperWidth, resolution: "180dpi" },
    });
    return {
      lines: printedLines(bytes).map((line) => line.trim().replace(/\s+/g, " ")),
      qrs: printedCommands(bytes).filter((c) => c.name === "GS v 0" && c.text === undefined),
    };
  };

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "prints the title, both numbers and dates, its lines, its own split and the QR on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const [title, correctsLabel] = [label.correctiveInvoice, label.correctsInvoice];
      const dish = CORRECTIVE.lines[0]!.descriptions[locale]!;
      const date = paperWidth === "58mm" ? receiptDateTimeNumeric : receiptDateTime;
      const { lines, qrs } = corrective(paperWidth, locale);
      const at = lines.indexOf(title);
      expect(at, lines.join("\n")).toBeGreaterThan(-1);
      expect(lines.slice(at, at + 4)).toEqual([
        title,
        `R/7 ${date(CORRECTIVE.issuedAt, locale, 60)}`,
        correctsLabel,
        `A/41 ${date(CORRECTIVE.corrects!.issuedAt, locale, 60)}`,
      ]);
      expect(lines).toContain(`${dish} × -1 ${formatAmount("-6.00", locale)}`);
      expect(lines).toContain(
        `${label.taxRateColumn} ${label.taxBaseColumn} ${label.taxAmountColumn} ${label.taxTotalColumn}`,
      );
      expect(lines).toContain(
        `${rateIn(locale, "21")} ${formatAmount("-4.13", locale)} ${formatAmount("-0.87", locale)} ${formatAmount("-5.00", locale)}`,
      );
      expect(qrs).toHaveLength(1);
    },
  );

  // A replacement (TipoRectificativa "S") carries the original's full lines and totals.
  const REPLACEMENT: ReceiptDocumentInput["result"] = {
    ...CORRECTIVE,
    corrects: {
      ...CORRECTIVE.corrects!,
      inFull: true,
      rectificationAmount: "0.00",
      replacement: true,
    },
    total: "6.00",
    vatBreakdown: [{ rate: "21.00", base: "4.96", tax: "1.04" }],
    lines: [{ ...CORRECTIVE.lines[0]!, quantity: "1", gross: "6.00" }],
  };
  const printed = (
    result: ReceiptDocumentInput["result"],
    paperWidth: "58mm" | "80mm",
    locale: string,
  ) =>
    printedLines(
      formatReceipt({
        result,
        issuer: { venueName: "The Good Deli", nif: "B12345678" },
        receipt: {},
        invoiceLocale: locale,
        namesLocale: locale,
        printer: { paperWidth, resolution: "180dpi" },
      }),
    ).map((line) => line.trim().replace(/\s+/g, " "));

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "prints a replacement as replacing the invoice in full, with a zero rectification, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const date = paperWidth === "58mm" ? receiptDateTimeNumeric : receiptDateTime;
      const lines = printed(REPLACEMENT, paperWidth, locale);
      const at = lines.indexOf(label.correctiveInvoice);
      expect(at, lines.join("\n")).toBeGreaterThan(-1);
      // Joined by spaces: at 58 mm the Spanish label and the amount's caption wrap.
      const heading = [
        label.correctiveInvoice,
        `R/7 ${date(CORRECTIVE.issuedAt, locale, 60)}`,
        label.replacesInvoiceInFull,
        `A/41 ${date(CORRECTIVE.corrects!.issuedAt, locale, 60)}`,
        `${label.rectificationAmount} ${formatMoney("0.00", locale)}`,
      ].join(" ");
      expect(lines.slice(at).join(" ").startsWith(`${heading} ---`), lines.join("\n")).toBe(true);
      expect(lines).not.toContain(label.correctsInvoice);
      const dish = CORRECTIVE.lines[0]!.descriptions[locale]!;
      expect(lines).toContain(`${dish} ${formatAmount("6.00", locale)}`);
      expect(lines).toContain(
        `${label.taxRateColumn} ${label.taxBaseColumn} ${label.taxAmountColumn} ${label.taxTotalColumn}`,
      );
      expect(lines).toContain(
        `${rateIn(locale, "21")} ${formatAmount("4.96", locale)} ${formatAmount("1.04", locale)} ${formatAmount("6.00", locale)}`,
      );
    },
  );

  const SALE_DAY = "2026-11-03";
  const joined = (lines: string[]) => lines.join(" ");

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "prints a replacement's real day of sale when it is not the issue day, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const lines = printed({ ...REPLACEMENT, saleDay: SALE_DAY }, paperWidth, locale);
      const date = paperWidth === "58mm" ? receiptDateTimeNumeric : receiptDateTime;
      const day = paperWidth === "58mm" ? receiptDayNumeric : receiptDay;
      expect(joined(lines), lines.join("\n")).toContain(
        `R/7 ${date(CORRECTIVE.issuedAt, locale, 60)} ${label.saleDate} ${day(SALE_DAY, locale)} ${label.replacesInvoiceInFull}`,
      );
    },
  );

  it("carries the real day of sale onto the A4 page", () => {
    const [page] = layoutA4Invoice({
      result: { ...REPLACEMENT, saleDay: SALE_DAY },
      issuer: { venueName: "The Good Deli", nif: "B12345678" },
      receipt: {},
      invoiceLocale: "en-GB",
    });
    const texts = page!.elements.flatMap((element) => (element.kind === "text" ? [element] : []));
    const label = texts.find(({ text }) => text === receiptLabelsFor("en-GB").saleDate)!;
    const below = texts
      .filter(({ x, y }) => x === label.x && y > label.y)
      .sort((one, other) => one.y - other.y);
    expect(below[0]?.text).toBe(receiptDay(SALE_DAY, "en-GB"));
  });

  // A replacement of a full invoice: the original's customer and lines, typed R4.
  const FULL = FULL_INVOICE_DOCUMENT_FIXTURE.result;
  const FULL_REPLACEMENT: ReceiptDocumentInput["result"] = {
    ...FULL,
    invoiceType: "R4",
    invoiceNumber: "R/8",
    issuedAt: "2026-08-20T09:15:00.000Z",
    corrects: {
      invoiceNumber: FULL.invoiceNumber,
      issuedAt: FULL.issuedAt,
      issuedOffsetMinutes: 120,
      inFull: true,
      rectificationAmount: "0.00",
      replacement: true,
    },
  };
  // A restatement of FF/1 names the version it replaces in full, with its change; no `replacement`.
  const restatingFull = (rectificationAmount: string) => ({
    invoiceNumber: FULL.invoiceNumber,
    issuedAt: FULL.issuedAt,
    issuedOffsetMinutes: 120,
    inFull: true as const,
    rectificationAmount,
  });

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "prints a replacement of a full invoice in the full layout, with its customer, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const lines = printed({ ...FULL_REPLACEMENT, saleDay: "2026-08-17" }, paperWidth, locale);
      const text = joined(lines);
      const date = paperWidth === "58mm" ? receiptDateTimeNumeric : receiptDateTime;
      const day = paperWidth === "58mm" ? receiptDayNumeric : receiptDay;
      expect(text, lines.join("\n")).toContain(
        [
          label.correctiveInvoice,
          `${label.invoiceHeading} R/8`,
          `${label.date} ${receiptDateTime(FULL_REPLACEMENT.issuedAt, locale, 120)}`,
          `${label.saleDate} ${day("2026-08-17", locale)}`,
          label.replacesInvoiceInFull,
          `FF/1 ${date(FULL.issuedAt, locale, 120)}`,
          `${label.rectificationAmount} ${formatMoney("0.00", locale)}`,
        ].join(" "),
      );
      expect(text).toContain(`${label.customer} ${FULL.recipient!.legalName}`);
      expect(text).toContain(FULL.recipient!.taxId);
      expect(text).toContain(label.pricesExcludeVat);
      expect(text).toContain(
        `${label.taxableBase} ${rateIn(locale, "21")} ${formatMoney("9.00", locale)}`,
      );
      const table = buildReceiptDocument({
        result: FULL_REPLACEMENT,
        issuer: { venueName: "The Good Deli", nif: "B12345678" },
        receipt: {},
        invoiceLocale: locale,
        paperWidth,
      }).elements.find((e) => e.kind === "table");
      expect(table?.kind === "table" && table.table.header?.rate).toBe(label.rateColumn);
    },
  );

  // A restatement of A/41 (croquettes 6.00 at 10%, a beer 2.00 at 21%): the beer given back whole and
  // 1.00 of goodwill naming no dish, so the bill comes to 5.00 and nothing is left at 21%.
  const RESTATEMENT: ReceiptDocumentInput["result"] = {
    ...CORRECTIVE,
    corrects: { ...CORRECTIVE.corrects!, inFull: true, rectificationAmount: "-3.00" },
    total: "5.00",
    // As stored: a rate left at zero is not kept (core's `restate`).
    vatBreakdown: [{ rate: "10.00", base: "4.55", tax: "0.45" }],
    lines: [
      {
        descriptions: { "es-ES": "Croquetas de jamón", "en-GB": "Ham croquettes" },
        quantity: "1",
        vatRate: "10.00",
        gross: "6.00",
      },
      {
        descriptions: { "es-ES": "Caña", "en-GB": "Small beer" },
        quantity: "1",
        vatRate: "21.00",
        gross: "0.00",
        listGross: "2.00",
        adjustments: [{ kind: "comp", amount: "2.00" }],
      },
    ],
    reductions: [{ rate: "10.00", gross: "1.00", base: "0.91", tax: "0.09" }],
  };

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "prints a restatement as replacing the version in full, with its change, its lines, a reduction above the total and no 0,00, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const date = paperWidth === "58mm" ? receiptDateTimeNumeric : receiptDateTime;
      const lines = printed(RESTATEMENT, paperWidth, locale);
      const at = lines.indexOf(label.correctiveInvoice);
      expect(at, lines.join("\n")).toBeGreaterThan(-1);
      const heading = [
        label.correctiveInvoice,
        `R/7 ${date(CORRECTIVE.issuedAt, locale, 60)}`,
        label.replacesInvoiceInFull,
        `A/41 ${date(CORRECTIVE.corrects!.issuedAt, locale, 60)}`,
        `${label.rectificationAmount} ${formatMoney("-3.00", locale)}`,
      ].join(" ");
      expect(lines.slice(at).join(" ").startsWith(`${heading} ---`), lines.join("\n")).toBe(true);
      const [croquettes, beer] = RESTATEMENT.lines.map((line) => line.descriptions[locale]!);
      expect(lines).toContain(`${croquettes} ${formatAmount("6.00", locale)}`);
      // Nothing is left at 21%, so the beer and its comp name their rate.
      expect(lines).toContain(`${beer} ${formatAmount("2.00", locale)} ${rateIn(locale, "21")}`);
      const comp = adjustmentLabel({ kind: "comp" }, locale, label).replace("\u00a0", " ");
      expect(lines).toContain(`${comp} -${formatAmount("2.00", locale)} ${rateIn(locale, "21")}`);
      const reduction = lines.indexOf(`${label.reduction} -${formatAmount("1.00", locale)}`);
      const total = lines.indexOf(`${label.total} ${formatMoney("5.00", locale)}`);
      expect(reduction, lines.join("\n")).toBeGreaterThan(-1);
      expect(total).toBeGreaterThan(reduction);
      expect(lines).toContain(
        `${rateIn(locale, "10")} ${formatAmount("4.55", locale)} ${formatAmount("0.45", locale)} ${formatAmount("5.00", locale)}`,
      );
      expect(lines.join("\n")).not.toContain(formatAmount("0.00", locale));
    },
  );

  it("prints a reduction that adds a rounding cent without a second minus", () => {
    const lines = printed(
      {
        ...RESTATEMENT,
        total: "6.01",
        vatBreakdown: [{ rate: "10.00", base: "5.46", tax: "0.55" }],
        reductions: [{ rate: "10.00", gross: "-0.01", base: "-0.01", tax: "0.00" }],
      },
      "80mm",
      "en-GB",
    );
    expect(lines).toContain(`${receiptLabelsFor("en-GB").reduction} 0.01`);
  });

  it("prints no reduction on a receipt for one that moved a base but not what was charged", () => {
    const label = receiptLabelsFor("en-GB");
    const lines = printed(
      {
        ...RESTATEMENT,
        total: "6.00",
        vatBreakdown: [{ rate: "10.00", base: "5.44", tax: "0.56" }],
        reductions: [{ rate: "10.00", gross: "0.00", base: "0.01", tax: "-0.01" }],
      },
      "80mm",
      "en-GB",
    );
    expect(
      lines.filter((line) => line.startsWith(label.reduction)),
      lines.join("\n"),
    ).toEqual([]);
    expect(lines.join("\n")).not.toContain("-0.00");
  });

  it("prints a reduction before a payment on account taken off, both above the total", () => {
    const label = receiptLabelsFor("en-GB");
    const lines = printed(
      {
        ...RESTATEMENT,
        total: "3.00",
        vatBreakdown: [{ rate: "10.00", base: "2.73", tax: "0.27" }],
        lines: [
          ...RESTATEMENT.lines,
          {
            descriptions: { "en-GB": "Payment on account" },
            quantity: "1",
            vatRate: "10.00",
            gross: "-2.00",
            advance: { invoiceNumber: "A/12", issuedOn: "2026-11-09", base: "1.82", tax: "0.18" },
          },
        ],
      },
      "80mm",
      "en-GB",
    );
    const reduction = lines.indexOf(`${label.reduction} -${formatAmount("1.00", "en-GB")}`);
    const advance = lines.findIndex((line) => line.includes("A/12"));
    const total = lines.indexOf(`${label.total} ${formatMoney("3.00", "en-GB")}`);
    expect(reduction, lines.join("\n")).toBeGreaterThan(-1);
    expect(advance).toBeGreaterThan(reduction);
    expect(total).toBeGreaterThan(advance);
  });

  // FF/1 restated: 1.10 of goodwill at 10%, its 8.00 base and 0.80 VAT less 1.00 and 0.10.
  const FULL_RESTATEMENT: ReceiptDocumentInput["result"] = {
    ...FULL_REPLACEMENT,
    corrects: restatingFull("-1.10"),
    total: "18.59",
    vatBreakdown: [
      { rate: "21", base: "9.00", tax: "1.89" },
      { rate: "10", base: "7.00", tax: "0.70" },
    ],
    reductions: [{ rate: "10.00", gross: "1.10", base: "1.00", tax: "0.10" }],
  };

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "prints a restatement of a full invoice with its change and a reduction row at its rate ending the table, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const lines = printed(FULL_RESTATEMENT, paperWidth, locale);
      const text = joined(lines);
      expect(text, lines.join("\n")).toContain(
        `${label.rectificationAmount} ${formatMoney("-1.10", locale)}`,
      );
      expect(text).toContain(
        `${label.taxableBase} ${rateIn(locale, "10")} ${formatMoney("7.00", locale)}`,
      );
      expect(text).toContain(`${label.total} ${formatMoney("18.59", locale)}`);
      const table = buildReceiptDocument({
        result: FULL_RESTATEMENT,
        issuer: { venueName: "The Good Deli", nif: "B12345678" },
        receipt: {},
        invoiceLocale: locale,
        paperWidth,
      }).elements.find((e) => e.kind === "table");
      const rows = table?.kind === "table" ? table.table.rows : [];
      expect(rows.at(-1)).toEqual({
        units: "",
        item: label.reduction,
        price: "",
        amount: `-${formatAmount("1.00", locale)}`,
        rate: locale === "en-GB" ? "10%" : "10\u00a0%",
      });
    },
  );

  // A/41 with bread 1.04 at 4% beside it, restated: 1.00 back at 10% and the beer's 3.63 back at
  // 21%, both naming no dish, so the VAT table holds 10% and 4% and nothing at 21%.
  const RESTATED_AWAY: ReceiptDocumentInput["result"] = {
    ...RESTATEMENT,
    corrects: { ...RESTATEMENT.corrects!, rectificationAmount: "-4.63" },
    total: "6.04",
    vatBreakdown: [
      { rate: "10.00", base: "4.55", tax: "0.45" },
      { rate: "4.00", base: "1.00", tax: "0.04" },
    ],
    lines: [
      RESTATEMENT.lines[0]!,
      {
        descriptions: { "es-ES": "Pan", "en-GB": "Bread" },
        quantity: "1",
        vatRate: "4.00",
        gross: "1.04",
      },
      { ...RESTATEMENT.lines[1]!, gross: "3.63", listGross: undefined, adjustments: undefined },
    ],
    reductions: [
      { rate: "10.00", gross: "1.00", base: "0.91", tax: "0.09" },
      { rate: "21.00", gross: "3.63", base: "3.00", tax: "0.63" },
    ],
  };

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "names the rate of a dish and a reduction the VAT table no longer holds, and letters the others, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const lines = printed(RESTATED_AWAY, paperWidth, locale);
      const reductions = lines.filter((line) => line.startsWith(label.reduction));
      expect(reductions, lines.join("\n")).toEqual([
        `${label.reduction} -${formatAmount("1.00", locale)} A`,
        `${label.reduction} -${formatAmount("3.63", locale)} ${rateIn(locale, "21")}`,
      ]);
      const [croquettes, bread, beer] = RESTATED_AWAY.lines.map(
        (line) => line.descriptions[locale]!,
      );
      expect(lines).toContain(`${croquettes} ${formatAmount("6.00", locale)} A`);
      expect(lines).toContain(`${bread} ${formatAmount("1.04", locale)} B`);
      expect(lines).toContain(`${beer} ${formatAmount("3.63", locale)} ${rateIn(locale, "21")}`);
      const vatRows = lines.slice(lines.indexOf(`${label.total} ${formatMoney("6.04", locale)}`));
      expect(vatRows).toContain(
        `B ${rateIn(locale, "4")} ${formatAmount("1.00", locale)} ${formatAmount("0.04", locale)} ${formatAmount("1.04", locale)}`,
      );
      expect(vatRows.join("\n")).not.toContain(rateIn(locale, "21"));
    },
  );

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "keeps a water at a rate with no VAT row apart from one at the bill's one rate, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const water = (vatRate: string) => ({
        descriptions: { "es-ES": "Agua", "en-GB": "Water" },
        quantity: "1",
        vatRate,
        gross: "2.00",
      });
      const lines = printed(
        {
          ...RESTATEMENT,
          total: "2.00",
          vatBreakdown: [{ rate: "10.00", base: "1.82", tax: "0.18" }],
          lines: [water("10.00"), water("21.00")],
          reductions: [{ rate: "21.00", gross: "2.00", base: "1.65", tax: "0.35" }],
        },
        paperWidth,
        locale,
      );
      const name = water("10.00").descriptions[locale];
      expect(lines, lines.join("\n")).toContain(`${name} ${formatAmount("2.00", locale)}`);
      expect(lines).toContain(`${name} ${formatAmount("2.00", locale)} ${rateIn(locale, "21")}`);
      expect(lines).toContain(
        `${label.reduction} -${formatAmount("2.00", locale)} ${rateIn(locale, "21")}`,
      );
    },
  );

  // FF/1 restated: its 10.89 at 21% given back naming no dish, so the VAT table holds only 10%.
  const FULL_RESTATED_AWAY: ReceiptDocumentInput["result"] = {
    ...FULL_REPLACEMENT,
    corrects: restatingFull("-10.89"),
    total: "8.80",
    vatBreakdown: [{ rate: "10", base: "8.00", tax: "0.80" }],
    reductions: [{ rate: "21.00", gross: "10.89", base: "9.00", tax: "1.89" }],
  };

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "states the rate of a full invoice's reduction the VAT table no longer holds, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const text = joined(printed(FULL_RESTATED_AWAY, paperWidth, locale));
      expect(text).not.toContain(`${label.taxableBase} ${rateIn(locale, "21")}`);
      const table = buildReceiptDocument({
        result: FULL_RESTATED_AWAY,
        issuer: { venueName: "The Good Deli", nif: "B12345678" },
        receipt: {},
        invoiceLocale: locale,
        paperWidth,
      }).elements.find((e) => e.kind === "table");
      const rows = table?.kind === "table" ? table.table.rows : [];
      expect(rows.at(-1)).toEqual({
        units: "",
        item: label.reduction,
        price: "",
        amount: `-${formatAmount("9.00", locale)}`,
        rate: locale === "en-GB" ? "21%" : "21\u00a0%",
      });
    },
  );

  it("prints no reduction on a full invoice for one that moved VAT but not a base", () => {
    const label = receiptLabelsFor("es-ES");
    const result = {
      ...FULL_RESTATEMENT,
      reductions: [
        ...FULL_RESTATEMENT.reductions!,
        { rate: "21.00", gross: "0.01", base: "0.00", tax: "0.01" },
      ],
    };
    const lines = printed(result, "80mm", "es-ES");
    expect(lines.join("\n")).not.toContain(`-${formatAmount("0.00", "es-ES")}`);
    const table = buildReceiptDocument({
      result,
      issuer: { venueName: "The Good Deli", nif: "B12345678" },
      receipt: {},
      invoiceLocale: "es-ES",
      paperWidth: "80mm",
    }).elements.find((e) => e.kind === "table");
    const rows = table?.kind === "table" ? table.table.rows : [];
    expect(rows.filter((row) => row.item === label.reduction)).toHaveLength(1);
  });

  it.each(["es-ES", "en-GB"])(
    "prints a by-differences corrective without the replacement's words in %s",
    (locale) => {
      const label = receiptLabelsFor(locale);
      const lines = printed(CORRECTIVE, "58mm", locale).join("\n");
      expect(lines).not.toContain(label.replacesInvoiceInFull);
      expect(lines).not.toContain(label.rectificationAmount);
    },
  );

  // A receipt FS/123 made a full invoice on a later day: the full invoice FF/12 and the credit FS/124.
  const RECEIPT = { invoiceNumber: "FS/123", issuedAt: "2026-08-17T20:00:00.000Z" };
  const REISSUED: ReceiptDocumentInput["result"] = {
    ...FULL,
    invoiceNumber: "FF/12",
    issuedAt: "2026-08-20T09:15:00.000Z",
    saleDay: "2026-08-17",
    replaces: { ...RECEIPT, issuedOffsetMinutes: 120 },
  };
  const CREDIT: ReceiptDocumentInput["result"] = {
    ...CORRECTIVE,
    corrects: undefined,
    invoiceType: "F2",
    invoiceNumber: "FS/124",
    credits: { ...RECEIPT, issuedOffsetMinutes: 60, oneLine: "service" },
  };

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "prints a full invoice made of a receipt as replacing it, with the day of sale, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const lines = printed(REISSUED, paperWidth, locale);
      const date = paperWidth === "58mm" ? receiptDateTimeNumeric : receiptDateTime;
      const day = paperWidth === "58mm" ? receiptDayNumeric : receiptDay;
      expect(joined(lines), lines.join("\n")).toContain(
        [
          `${label.invoiceHeading} FF/12`,
          `${label.date} ${receiptDateTime(REISSUED.issuedAt, locale, 120)}`,
          `${label.saleDate} ${day("2026-08-17", locale)}`,
          label.replacesSimplifiedInvoice,
          `FS/123 ${date(RECEIPT.issuedAt, locale, 120)}`,
        ].join(" "),
      );
      for (const absent of [label.correctiveInvoice, label.rectificationAmount]) {
        expect(lines.join("\n")).not.toContain(absent);
      }
    },
  );

  it.each([
    ["58mm", "es-ES"],
    ["80mm", "es-ES"],
    ["58mm", "en-GB"],
    ["80mm", "en-GB"],
  ] as const)(
    "prints a credit as a receipt with one restaurant-service line naming the receipt it credits, on %s in %s",
    (paperWidth, locale) => {
      const label = receiptLabelsFor(locale);
      const lines = printed(CREDIT, paperWidth, locale);
      const date = paperWidth === "58mm" ? receiptDateTimeNumeric : receiptDateTime;
      expect(joined(lines), lines.join("\n")).toContain(
        [
          `FS/124 ${date(CREDIT.issuedAt, locale, 60)}`,
          label.creditsSimplifiedInvoice,
          `FS/123 ${date(RECEIPT.issuedAt, locale, 60)}`,
        ].join(" "),
      );
      const dish = CREDIT.lines[0]!.descriptions[locale]!;
      expect(lines).toContain(`${label.restaurantService} ${formatAmount("-5.00", locale)}`);
      expect(lines.join("\n")).not.toContain(dish);
      for (const absent of [label.correctiveInvoice, label.rectificationAmount]) {
        expect(lines.join("\n")).not.toContain(absent);
      }
    },
  );

  it.each(["es-ES", "en-GB"])(
    "names the replaced and the credited receipt on the A4 page in %s",
    (locale) => {
      const label = receiptLabelsFor(locale);
      const page = (result: ReceiptDocumentInput["result"]) =>
        layoutA4Invoice({
          result,
          issuer: { venueName: "The Good Deli", nif: "B12345678" },
          receipt: {},
          invoiceLocale: locale,
        })[0]!.elements.flatMap((element) => (element.kind === "text" ? [element.text] : []));
      const reissued = page(REISSUED);
      expect(reissued).toContain(
        `${label.replacesSimplifiedInvoice} FS/123 · ${receiptDateTime(RECEIPT.issuedAt, locale, 120)}`,
      );
      expect(reissued).toContain(label.saleDate);
      expect(reissued).toContain(receiptDay("2026-08-17", locale));
      expect(page(CREDIT)).toContain(
        `${label.creditsSimplifiedInvoice} FS/123 · ${receiptDateTime(RECEIPT.issuedAt, locale, 60)}`,
      );
    },
  );

  it("marks a reprint as a copy", () => {
    const input = {
      result: CORRECTIVE,
      issuer: { venueName: "The Good Deli", nif: "B12345678" },
      receipt: {},
      invoiceLocale: "es-ES",
    };
    const texts = (duplicate: boolean) =>
      buildReceiptDocument({ ...input, duplicate }).elements.flatMap((e) =>
        e.kind === "text" ? [e.text] : [],
      );
    const { duplicate } = receiptLabelsFor("es-ES");
    expect(texts(false)).not.toContain(duplicate);
    expect(texts(true)).toContain(duplicate);
  });
});

describe("restated receipt amounts on narrow paper", () => {
  type Sample = (typeof RESTATEMENTS)[string];
  type SampleLine = Sample["lines"][number];
  const restated = (
    name: string,
    paperWidth: "58mm" | "80mm",
    edit: (sample: Sample) => Sample = (sample) => sample,
  ): string[] => {
    const sample = edit(RESTATEMENTS[name]!);
    return printedLines(
      formatReceipt({
        result: { ...sample, qr: "" },
        issuer: sample.issuer!,
        receipt: sample.receiptTrim,
        venueAddress: [],
        venueAddressLine: sample.venueAddressLine,
        invoiceLocale: "en-GB",
        namesLocale: "en-GB",
        printer: { paperWidth, resolution: "203dpi" },
      }),
    );
  };
  const meal =
    (replace: (line: SampleLine) => SampleLine[]) =>
    (sample: Sample): Sample => ({
      ...sample,
      lines: sample.lines.flatMap((line) =>
        line.descriptions["en-GB"] === "Meal" ? replace(line) : [line],
      ),
    });

  it.each(["58mm", "80mm"] as const)(
    "ends a percent-marked amount in the same column as a lettered one on %s",
    (paperWidth) => {
      const lines = restated("rate-given-back", paperWidth);
      const marked = lines.filter((line) => / -?\d+\.\d{2} +(?:[A-Z]|\d+%) *$/u.test(line));
      expect(marked.some((line) => / 21% *$/u.test(line))).toBe(true);
      expect(marked.some((line) => / A *$/u.test(line))).toBe(true);
      const lastDigit = (line: string): number => line.search(/\d\.\d{2}(?!.*\d\.\d{2})/u) + 3;
      expect(new Set(marked.map(lastDigit)).size).toBe(1);
    },
  );

  it.each(["58mm", "80mm"] as const)(
    "ends an unmarked amount in the same column as a percent-marked one on %s",
    (paperWidth) => {
      const lines = restated("one-rate-left", paperWidth);
      const amounts = lines.filter((line) =>
        /^(?:Meal|Drink|Reduction).* -?\d+\.\d{2}(?: +21%)? *$/u.test(line),
      );
      expect(amounts.filter((line) => / 21% *$/u.test(line))).toHaveLength(2);
      expect(amounts.filter((line) => /\d *$/u.test(line))).toHaveLength(2);
      const lastDigit = (line: string): number => line.search(/\d\.\d{2}(?!.*\d\.\d{2})/u) + 3;
      expect(new Set(amounts.map(lastDigit)).size).toBe(1);
    },
  );

  it.each([
    ["rate-given-back", "58mm", "Grilled sea bass with lemon and garlicky sauce and herbs"],
    ["rate-given-back", "80mm", "Grilled sea bass with lemon butter"],
    ["one-rate-left", "58mm", "Grilled sea bass with lemon and garlicky sauce and herbs"],
    ["one-rate-left", "80mm", "Grilled sea bass with lemon butter"],
  ] as const)(
    "on %s at %s, ends an amount pushed under a long dish name in the same column",
    (name, paperWidth, dish) => {
      const lines = restated(
        name,
        paperWidth,
        meal((line) => [{ ...line, descriptions: { "en-GB": dish } }]),
      );
      const amounts = lines.filter((line) =>
        /^(?:Meal|Drink| +|Reduction).* -?\d+\.\d{2}(?: +(?:[A-Z]|\d+%))? *$/u.test(line),
      );
      expect(amounts).toContainEqual(expect.stringMatching(/^ +10\.00\b/u));
      expect(amounts.length).toBeGreaterThanOrEqual(3);
      const lastDigit = (line: string): number => line.search(/\d\.\d{2}(?!.*\d\.\d{2})/u) + 3;
      expect(new Set(amounts.map(lastDigit)).size).toBe(1);
    },
  );

  it.each(["58mm", "80mm"] as const)(
    "puts the letter of a dish its set menu covers in the letter column on %s",
    (paperWidth) => {
      const lines = restated(
        "rate-given-back",
        paperWidth,
        meal((line) => {
          const dish = (item: string, gross: string): SampleLine => ({
            ...line,
            descriptions: { "en-GB": item },
            gross,
            setMenuPart: gross,
            setMenuRole: "dish",
          });
          return [
            {
              ...line,
              descriptions: { "en-GB": "Daily menu" },
              gross: "0.00",
              setMenuPart: "-10.00",
              setMenuRole: "set_menu",
            },
            dish("Soup", "6.00"),
            dish("Hake", "4.00"),
          ];
        }),
      );
      const lettered = lines.filter((line) => / A *$/u.test(line));
      expect(lettered).toContainEqual(expect.stringMatching(/^Soup +A *$/u));
      expect(lettered).toContainEqual(expect.stringMatching(/^Reduction +-1\.00 A *$/u));
      expect(new Set(lettered.map((line) => line.lastIndexOf("A"))).size).toBe(1);
    },
  );

  it("adds no blank line after a set menu's dish that has no letter on a percent-marked receipt", () => {
    const lines = restated(
      "one-rate-left",
      "58mm",
      meal((line) => [
        {
          ...line,
          descriptions: { "en-GB": "Daily menu" },
          gross: "0.00",
          setMenuPart: "-10.00",
          setMenuRole: "set_menu",
        },
        {
          ...line,
          descriptions: { "en-GB": "Grilled sea bass, lemony" },
          setMenuPart: "10.00",
          setMenuRole: "dish",
        },
      ]),
    );
    const dish = lines.indexOf("Grilled sea bass, lemony");
    expect(dish).toBeGreaterThan(0);
    expect(lines[dish + 1]).toMatch(/^Drink/u);
  });

  // "rate-given-back" without its drink or the 21% reduction: marked with letters only.
  const lettersOnly = (sample: Sample): Sample => ({
    ...sample,
    lines: sample.lines.filter((line) => line.vatRate !== "21.00"),
    reductions: sample.reductions!.filter((reduction) => reduction.rate !== "21.00"),
  });
  const itemAmounts = (lines: string[]): string[] =>
    lines.filter((line) =>
      /^(?:Meal|Drink| +|Reduction).* -?\d+\.\d{2}(?: +(?:[A-Z]|\d+%))? *$/u.test(line),
    );
  const lastDigit = (line: string): number => line.search(/\d\.\d{2}(?!.*\d\.\d{2})/u) + 3;

  it.each(["58mm", "80mm"] as const)(
    "lines up a dish's amount with its extra at 21 percent, given back whole, on %s",
    (paperWidth) => {
      const lines = restated("rate-given-back", paperWidth, (sample) =>
        meal((line) => [
          line,
          {
            ...line,
            descriptions: { "en-GB": "Cava" },
            gross: "0.00",
            listGross: "3.63",
            vatRate: "21.00",
            parentLineNo: 1,
            adjustments: [{ kind: "comp", amount: "3.63" }],
          },
        ])(lettersOnly(sample)),
      );
      const amounts = itemAmounts(lines);
      expect(amounts).toContainEqual(expect.stringMatching(/^Meal +10\.00 A *$/u));
      expect(amounts).toContainEqual(expect.stringMatching(/^ {2}Cava +3\.63 21% *$/u));
      expect(amounts).toContainEqual(expect.stringMatching(/^ {2}\S.* -3\.63 21% *$/u));
      expect(new Set(amounts.map(lastDigit)).size).toBe(1);
    },
  );

  it.each(["58mm", "80mm"] as const)(
    "lines up the amounts with a reduction marked 21 percent when no dish carries it on %s",
    (paperWidth) => {
      const lines = restated("rate-given-back", paperWidth, (sample) => ({
        ...lettersOnly(sample),
        reductions: sample.reductions!,
      }));
      const amounts = itemAmounts(lines);
      expect(amounts.filter((line) => / 21% *$/u.test(line))).toEqual([
        expect.stringMatching(/^Reduction +-3\.63 21% *$/u),
      ]);
      expect(new Set(amounts.map(lastDigit)).size).toBe(1);
    },
  );

  it("prints the reductions in the order of their letters", () => {
    const lines = restated("two-rates", "58mm", (sample) => ({
      ...sample,
      vatBreakdown: [...sample.vatBreakdown].reverse(),
    }));
    expect(
      lines.filter((line) => line.startsWith("Reduction")).map((line) => line.replace(/ +/gu, " ")),
    ).toEqual(["Reduction -1.21 A", "Reduction -2.00 B"]);
  });

  // Both printed byte for byte the same before amounts were padded to the widest mark.
  it.each([
    [
      "58mm",
      [
        "           Cards SL",
        "        NIF: 61000002T",
        "------------------------------",
        "Corrective invoice",
        "R/4           17/08/2026 23:15",
        "Fully replaces invoice",
        "A/3           17/08/2026 23:10",
        "Amount of the correction",
        "                        -€3.21",
        "------------------------------",
        "Meal                   10.00 A",
        "Takeaway drink          3.63 B",
        "Reduction              -2.00 A",
        "Reduction              -1.21 B",
        "------------------------------",
        "TOTAL    €10.42",
        "------------------------------",
        "Rate     Base     VAT    Total",
        "A 10%    7.27    0.73     8.00",
        "B 21%    2.00    0.42     2.42",
        "",
      ],
    ],
    [
      "80mm",
      [
        "                 Cards SL",
        "              NIF: 61000002T",
        "------------------------------------------",
        "Corrective invoice",
        "R/4                     17 Aug 2026, 23:15",
        "Fully replaces invoice",
        "A/3                     17 Aug 2026, 23:10",
        "Amount of the correction            -€3.21",
        "------------------------------------------",
        "Meal                               10.00 A",
        "Takeaway drink                      3.63 B",
        "Reduction                          -2.00 A",
        "Reduction                          -1.21 B",
        "------------------------------------------",
        "TOTAL          €10.42",
        "------------------------------------------",
        "Rate         Base         VAT        Total",
        "A 10%        7.27        0.73         8.00",
        "B 21%        2.00        0.42         2.42",
        "",
      ],
    ],
  ] as const)(
    "prints a restated receipt marked with letters only as before on %s",
    (width, page) => {
      expect(restated("two-rates", width)).toEqual(page);
    },
  );
});
