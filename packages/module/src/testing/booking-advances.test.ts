import { expect, it } from "vitest";
import type { Database, Transaction } from "@waitron/db";
import { decimal } from "@waitron/shared";
import { unusedBookingAdvances } from "./booking-advances.js";

it("refuses every booking payment verb and describes no payments", async () => {
  const advances = unusedBookingAdvances();
  const tx = {} as Transaction;
  const refusal = new Error("unused booking payments");
  await expect(advances.withIssuance({} as Database, async () => "ran")).rejects.toEqual(refusal);
  await expect(advances.readBookingPaymentDelivery(tx, null)).rejects.toEqual(refusal);
  await expect(
    advances.issueBookingAdvance(tx, {
      bookingId: "b",
      tableId: null,
      amount: decimal("1.00"),
      place: "outside_waitron",
      receivedOn: "2026-12-07",
      bookingDate: "2026-12-08",
      partySize: 2,
      invoice: { kind: "ticket" },
      delivery: null,
      operatorId: "p",
    }),
  ).rejects.toEqual(refusal);
  await expect(
    advances.emailBookingAdvance(tx, "s", { requestKey: "k", personId: "p", recipient: "r" }),
  ).rejects.toEqual(refusal);
  await expect(
    advances.creditBookingAdvances(tx, {
      saleIds: ["s"],
      payments: [],
      outcome: "kept",
      authz: { managementSessionId: "m" },
      personId: "p",
    }),
  ).rejects.toEqual(refusal);
  await expect(
    advances.giveBackBookingAdvance(tx, {
      place: "outside_waitron",
      saleId: "s",
      payment: { saleId: "s", amount: decimal("1.00"), invoiceNumber: "S/1" },
      authz: { managementSessionId: "m" },
      personId: "p",
    }),
  ).rejects.toEqual(refusal);
  await expect(advances.refuseWaitingAdvances(tx, ["s"])).rejects.toEqual(refusal);
  await expect(advances.describeAdvances(tx, ["s"])).resolves.toEqual([]);
});
