import { expect, it } from "vitest";
import { receiptLabelsFor } from "@waitron/country-packs";
import { formatTenderRefundAcknowledgment } from "./tender-refund-receipt.js";
import type { TenderRefundAcknowledgment } from "./tender-refund-types.js";
import { decodeTicket, opensDrawer, printedLines } from "./testing/decode-ticket.js";
const acknowledgment: TenderRefundAcknowledgment = {
  parent: "sale",
  printQueued: false,
  refund: {
    id: "refund-id",
    saleId: "sale-id",
    tenderId: "tender-id",
    state: "completed",
    appliedAmount: "12.34",
    tipAmount: "0.56",
    createdAt: "2026-10-16T08:00:00Z",
    completedAt: "2026-10-16T09:05:00Z",
  },
  invoiceNumber: "A/1",
  issuer: { venueName: "Saved issuer", nif: "B12345678" },
  customerName: "Saved customer",
  method: "card",
  last4: "5838",
};
it("labels the tax number on its own line on a narrow roll", () => {
  const lines = printedLines(
    formatTenderRefundAcknowledgment(acknowledgment, "es-ES", {
      paperWidth: "58mm",
      resolution: "180dpi",
    }),
  );
  expect(lines).toContain("Saved issuer");
  expect(lines).toContain("NIF: B12345678");
});

it("names the returned tip on the Spanish refund slip", () => {
  const text = decodeTicket(
    formatTenderRefundAcknowledgment(acknowledgment, "es-ES", {
      paperWidth: "80mm",
      resolution: "180dpi",
    }),
  );
  expect(text).toMatch(/Propina devuelta\s+0,56/);
});
it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "names money given back outside Waitron on the %s refund slip",
  (language) => {
    const name = receiptLabelsFor(language).outsideWaitron;
    expect(name === "Outside Waitron").toBe(language === "en-GB");
    const lines = printedLines(
      formatTenderRefundAcknowledgment(
        { ...acknowledgment, method: "outside_waitron", last4: null },
        language,
        { paperWidth: "80mm", resolution: "180dpi" },
      ),
    );
    expect(lines).toContain(name);
  },
);
it("prints the Valencian refund slip with Catalan headings and the returned amounts", () => {
  const text = decodeTicket(
    formatTenderRefundAcknowledgment(acknowledgment, "ca-ES-valencia", {
      paperWidth: "58mm",
      resolution: "180dpi",
    }),
  ).replace(/\s+/g, " ");
  const catalan = receiptLabelsFor("ca-ES");
  expect(text).toContain(catalan.refundHeading);
  expect(text).toContain(catalan.refundNotice);
  expect(text).toContain("Import 12,34 €");
  expect(text).toContain("Propina 0,56 €");
});

it.each([
  ["es-ES", "es-ES", "es-ES"],
  ["ca-ES", "ca-ES", "ca-ES"],
  ["gl-ES", "gl-ES", "gl-ES"],
  ["eu-ES", "eu-ES", "eu-ES"],
  ["en-GB", "en-GB", "en-GB"],
  ["ca", "ca-ES", "es-ES"],
  ["en", "en-GB", "en-GB"],
  ["fr-FR", "en-GB", "es-ES"],
])(
  "A965 payment language refund %s preserves heading %s and row %s selection",
  (language, headingLocale, rowLocale) => {
    const headings = receiptLabelsFor(headingLocale!);
    const labels = receiptLabelsFor(rowLocale!);
    const bytes = formatTenderRefundAcknowledgment(acknowledgment, language!, {
      paperWidth: "80mm",
      resolution: "180dpi",
    });
    const text = decodeTicket(bytes);
    expect(text).toContain(headings.refundHeading);
    expect(text).toContain(headings.refundNotice);
    expect(text).toContain(labels.refundReference);
    expect(text).toContain(labels.refundAmount);
    expect(text).toContain(labels.refundTip);
    expect(text).toContain(labels.refundTotal);
    expect(text).toContain("A/1");
    expect(text).toContain("5838");
    expect(text).toMatch(/09:05(?:\)| AM)? UTC/);
    expect(opensDrawer(bytes)).toBe(false);
  },
);
