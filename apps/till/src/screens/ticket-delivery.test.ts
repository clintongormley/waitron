import { expect, it } from "vitest";
import type { TillSaleResult } from "../api/payments-api.js";
import type { InvoiceDeliveryStatus } from "../api/invoice-delivery-api.js";
import {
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
