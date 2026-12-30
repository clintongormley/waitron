import { expect, it } from "vitest";
import type { TillSaleResult } from "../api/payments-api.js";
import type { InvoiceDeliveryStatus } from "../api/invoice-delivery-api.js";
import {
  originalMayHaveArrived,
  deliversAsFullInvoice,
  receiptUndelivered,
  standsAsFullInvoice,
} from "./ticket-delivery.js";

const corrects = { invoiceNumber: "F/1", issuedAt: "2026-10-14T21:30:00Z" };
const cases: [
  string,
  Pick<TillSaleResult, "invoiceType" | "corrects"> | undefined,
  boolean,
  boolean,
][] = [
  ["an F1", { invoiceType: "F1" }, true, true],
  ["an F2", { invoiceType: "F2" }, false, false],
  ["an R1", { invoiceType: "R1", corrects }, true, false],
  ["an R4 by differences", { invoiceType: "R4", corrects }, true, false],
  [
    "an R4 replacing in full",
    {
      invoiceType: "R4",
      corrects: { ...corrects, inFull: true, rectificationAmount: "0.00", replacement: true },
    },
    true,
    true,
  ],
  [
    "an R4 restating in full",
    { invoiceType: "R4", corrects: { ...corrects, inFull: true, rectificationAmount: "-3.00" } },
    true,
    false,
  ],
  ["an R5", { invoiceType: "R5", corrects }, false, false],
  ["no ticket", undefined, false, false],
];

it.each(cases)(
  "%s delivers as a full invoice: %s; stands as one: %s",
  (_name, result, delivers, stands) => {
    expect(deliversAsFullInvoice(result)).toBe(delivers);
    expect(standsAsFullInvoice(result)).toBe(stands);
  },
);

it("says a receipt was not delivered in Bills, not on Paid while its print waits", () => {
  const deliveries = { undelivered: true } as InvoiceDeliveryStatus;
  const says = (historical: boolean) =>
    receiptUndelivered({ historical, result: { invoiceType: "F2" }, deliveries });
  expect([says(true), says(false)]).toEqual([true, false]);
});

const tried = (medium: "email" | "a4", status: "sent" | "failed" | "unknown") => ({
  ...{ id: null, medium, designation: "original" as const, status, failureCode: null },
  ...{ requestedAt: corrects.issuedAt, at: null, personId: null, printerHold: null },
  lateSuccess: false,
});
it.each([
  ["an email of unknown outcome", [tried("email", "unknown")], false],
  [
    "a failed email after one of unknown outcome",
    [tried("email", "failed"), tried("email", "unknown")],
    false,
  ],
  [
    "a failed email after a print that may have come out",
    [tried("email", "failed"), tried("a4", "unknown")],
    true,
  ],
  [
    "an email of unknown outcome after a print that came out",
    [tried("email", "unknown"), tried("a4", "sent")],
    true,
  ],
])(
  "says whether a full invoice's original may be in the customer's hands: %s",
  (_, history, may) => {
    const status = {
      ...{ current: history[0]!, history, originalCompleted: false, originalPrinterId: null },
      actions: { print: null, retryOriginal: null, receiptInstead: null, email: null },
    } satisfies InvoiceDeliveryStatus;
    expect(originalMayHaveArrived(status, true)).toBe(may);
  },
);
