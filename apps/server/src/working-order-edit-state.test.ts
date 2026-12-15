import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { cancelItemHttp } from "./testing/cancel-line.js";
import { inTx, provisionBillVenue, type BillVenue } from "./testing/bill-venue.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { dishesOf } from "./testing/split-after-print-fixture.js";
import { refuseRefundInProgress } from "./working-order-edit-state.js";
import "./errors.js";

// One refund window (plan Task 2c.1): nothing is under way on a bill while a refund given back
// through the tender one of its payments became is pending.
let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

const { refund, settledCardBill, reopenedWithDiscount } = settledBillSteps(() => venue);

/** A €30 card bill reopened with €9.50 off, whose €9.50 refund to the card is pending. */
async function pendingTenderRefund() {
  const bill = await settledCardBill();
  await reopenedWithDiscount(bill.tabId);
  venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
  expect(
    await refund(bill.tabId, bill.cardId, "9.50", { overpaid: true, submissionId: randomUUID() }),
  ).toMatchObject({ status: 200, json: { refund: { state: "pending" } } });
  return bill;
}

describe("a refund through a tender still pending", () => {
  it("is a refund in progress on its bill", async () => {
    const { tabId } = await pendingTenderRefund();

    await expect(inTx(venue, (tx) => refuseRefundInProgress(tx, [tabId]))).rejects.toMatchObject({
      code: "bill.refund_in_progress",
      params: { workingOrderId: tabId },
    });
  });

  it("refuses a line edit on the reopened bill, writing nothing", async () => {
    const { tabId } = await pendingTenderRefund();
    const before = await dishesOf(venue, tabId);

    const cancelled = await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2);

    expect({ status: cancelled.status, json: cancelled.json }).toEqual({
      status: 409,
      json: { code: "bill.refund_in_progress", params: { workingOrderId: tabId } },
    });
    expect(await dishesOf(venue, tabId)).toEqual(before);
  });

  it("is no refund in progress on another bill", async () => {
    await pendingTenderRefund();
    const other = await settledCardBill();

    await expect(
      inTx(venue, (tx) => refuseRefundInProgress(tx, [other.tabId])),
    ).resolves.toBeUndefined();
  });
});
