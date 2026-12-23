import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { billPayments } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { decimal } from "@waitron/shared";
import { inTx, provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { createOpenOrder } from "./working-order-open.js";
import { reserveOnlinePayment } from "./online-payment.js";
import "./errors.js";

let venue: BillVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

it("reuses the committed payment on retry and refuses changed or competing holds", async () => {
  const workingOrderId = randomUUID();
  await inTx(venue, (tx) =>
    createOpenOrder(
      tx,
      { ...venue.cfg, origin: { source: "customer", deviceId: null } },
      workingOrderId,
      [{ menuItemId: venue.offerFor("Steak"), quantity: "1" }],
      null,
    ),
  );
  const request = {
    workingOrderId,
    submissionId: randomUUID(),
    applied: decimal("25"),
    tip: decimal("2"),
    receiptEmail: "guest@example.org",
  };
  const reserve = (input = request) =>
    inTx(venue, (tx) => reserveOnlinePayment(tx, venue.cfg.nodeId, input));
  const committed = await reserve();
  const retry = await reserve();
  expect(retry).toEqual({ paymentRef: expect.any(String), created: false });
  expect(committed).toEqual({ paymentRef: retry.paymentRef, created: true });
  await expect(reserve({ ...request, tip: decimal("3") })).rejects.toMatchObject({
    code: "submission.id_reused",
  });
  await expect(reserve({ ...request, submissionId: randomUUID() })).rejects.toMatchObject({
    code: "bill.payments_received",
  });
  const holds = await venue.db
    .select()
    .from(billPayments)
    .where(eq(billPayments.workingOrderId, workingOrderId));
  expect(holds).toMatchObject([
    {
      state: "pending",
      applied: 2500,
      tip: 200,
      receiptEmail: request.receiptEmail,
      source: "customer",
    },
  ]);
  expect(
    await venue.db.select().from(payments).where(eq(payments.workingOrderId, workingOrderId)),
  ).toMatchObject([
    {
      state: "initiated",
      amount: 2700,
      provider: "sumup",
      paymentRef: retry.paymentRef,
      billPaymentId: holds[0]!.id,
      externalRef: null,
      checkoutId: null,
      source: "customer",
    },
  ]);
});
