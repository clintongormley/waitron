import { expect, it } from "vitest";
import { renderSavedPrintJobDocument, supportsPrintJobDocument } from "./print-job-document.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { rollSamples } from "./testing/print-job-samples.js";
import { CATEGORY_SALES_WORDS } from "./i18n/category-sales-page.js";
import { prepareText } from "@waitron/printing";

const printer = { paperWidth: "58mm", resolution: "180dpi" } as const;

const missing = {
  payment_slip: ["amount", "charged", "orderNumber", "invoiceLocale", "tip"],
  category_sales: ["from", "to", "extrasIntoDish"],
  tender_refund: ["method", "invoiceNumber"],
  moved_slip: ["fromNumber", "items"],
  party_name: ["before", "after", "stationNames"],
  kitchen_note: ["orderNumber", "stations"],
  collection_ticket: ["orderNumber", "language"],
};

it.each(rollSamples)(
  "leaves an unknown version or unreadable $builder to the saved bytes",
  ({ builder, input, ...rest }) => {
    expect(supportsPrintJobDocument(1, builder)).toBe(true);
    expect(supportsPrintJobDocument(2, builder)).toBe(false);
    const document = { ...rest, version: 1, builder, input };
    expect(renderSavedPrintJobDocument({ ...document, version: 2 }, printer)).toBeUndefined();
    expect(renderSavedPrintJobDocument({ ...document, input: {} }, printer)).toBeUndefined();
    for (const field of missing[builder]) {
      const partial: Record<string, unknown> = { ...input };
      delete partial[field];
      expect(
        renderSavedPrintJobDocument({ ...document, input: partial }, printer) === undefined,
        field,
      ).toBe(true);
    }
  },
);

const sample = rollSamples.find((s) => s.builder === "tender_refund")!;

it("uses the payment reference for an open bill refund and falls back without it", () => {
  const { refund, issuer, method, last4, customerName, printQueued } = sample.input;
  const input = {
    issuer,
    method,
    last4,
    customerName,
    printQueued,
    parent: "bill",
    workingOrderId: "order",
    refund: { ...refund, paymentId: "P417" },
  };
  const document = { version: 1, builder: sample.builder, language: sample.language, input };
  const bill = { ...document, input: { ...input, paymentReference: "P417" } };
  expect(decodeTicket(renderSavedPrintJobDocument(bill, printer)!)).toContain("P417");
  expect(renderSavedPrintJobDocument(document, printer)).toBeUndefined();
});

it("falls back when the saved refund amount cannot be read", () => {
  expect(
    renderSavedPrintJobDocument(
      {
        version: 1,
        builder: sample.builder,
        language: sample.language,
        input: { ...sample.input, refund: { ...sample.input.refund, appliedAmount: "bad" } },
      },
      printer,
    ),
  ).toBeUndefined();
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "reprints a category sales page saved in %s in that language's words",
  (locale) => {
    const saved = rollSamples.find((s) => s.builder === "category_sales")!;
    const document = { version: 1, builder: saved.builder, input: { ...saved.input, locale } };
    const text = decodeTicket(renderSavedPrintJobDocument(document, printer)!);
    expect(text).toContain(prepareText(CATEGORY_SALES_WORDS[locale].heading.current));
  },
);
