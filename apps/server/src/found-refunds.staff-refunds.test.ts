import { eq } from "drizzle-orm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { incidents, refunds, withTransaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments, recordedRefundRefs } from "@waitron/payments";
import { decimal } from "@waitron/shared";
import { tipOpenings } from "@waitron/workforce";
import { getBillBalance } from "./bill-balance.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { storeFoundRefunds } from "./found-refunds.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { fiscalRecordCount, inTx, seatedWith, takeContribution } from "./testing/bill-venue.js";
import { bookedParty } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { cancelBillOnTill } from "./testing/cancel-bill.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  dayCloseReopenedSteps,
  provisionDayCloseVenue,
} from "./testing/day-close-reopened-steps.js";
import { setTipsForTest } from "./testing/payment-settings.js";

registerModulePermissions(BOOKINGS_PERMISSIONS);

let advanceVenue: AdvanceVenue;
let adminSession: string;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    vi.setSystemTime(new Date("2027-01-12T12:00:00.000Z"));
    advanceVenue = await provisionDayCloseVenue(db);
    adminSession = (
      await inTx(advanceVenue.venue, (tx) =>
        startManagementSession(tx, { method: "password", personId: advanceVenue.venue.adminId }),
      )
    ).token;
  },
});
const venue = () => advanceVenue.venue;
const { settled, ok } = dayCloseReopenedSteps(() => advanceVenue);
const { credit } = bookingPaymentCredit(venue, () => adminSession);

beforeEach(() => {
  vi.setSystemTime(new Date("2027-01-12T12:00:00.000Z"));
  venue().db.update(incidents).set({ acknowledgedAt: new Date().toISOString() }).run();
});
afterEach(async () => {
  await inTx(venue(), (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
  await venue().db.delete(tipOpenings);
  vi.useRealTimers();
});

async function closeDay() {
  vi.setSystemTime(new Date("2027-01-13T05:00:00.000Z"));
  expect(await newDayCloseJob(venue(), { at: new Date() }).pass()).toBeNull();
  vi.setSystemTime(new Date("2027-01-13T11:00:00.000Z"));
}

const captureOf = (billPaymentId: string) =>
  venue().db.select().from(payments).where(eq(payments.billPaymentId, billPaymentId)).get()!;

/** The night's check: the provider lists these refunds, by their ids, for the card payment. */
async function check(cardId: string, listed: Record<string, string>) {
  vi.setSystemTime(new Date("2027-01-14T04:00:00.000Z"));
  const now = new Date();
  const filed = fiscalRecordCount(venue());
  await withTransaction(venue().db, (tx) =>
    storeFoundRefunds(
      tx,
      { nodeId: venue().cfg.nodeId, now },
      captureOf(cardId).id,
      Object.entries(listed).map(([providerRefundRef, amount]) => ({
        providerRefundRef,
        amount: decimal(amount),
        at: new Date("2027-01-13T12:00:00.000Z"),
      })),
    ),
  );
  expect(fiscalRecordCount(venue())).toBe(filed);
}

/** The amounts the open alerts about found refunds name. */
const flagged = () =>
  venue()
    .db.select()
    .from(incidents)
    .where(eq(incidents.code, "bill.refund_found"))
    .all()
    .filter((row) => row.acknowledgedAt === null)
    .map((row) => (row.params as { amount: string }).amount);

async function money(billId: string) {
  const { received, outstanding, overpaid } = await getBillBalance(venue(), billId, { now: null });
  return { received, toPay: outstanding, over: overpaid };
}

/** A 10.00 bill paid 15.00 by card, whose extra 5.00 the day close set aside. */
async function overpaidCard() {
  const { tabId } = await seatedWith(venue(), "Croquettes", "Croquettes");
  const cardId = await takeContribution(venue(), tabId, "15.00", { method: "card" });
  const { db, app, cookie } = venue();
  ok(
    await cancelItemHttp(db, app, cookie, tabId, 1, undefined, {
      reasonId: await inTx(venue(), (tx) => cancelReasonId(tx)),
      approver: settled.ADMIN_PIN(),
    }),
  );
  await closeDay();
  expect(await money(tabId)).toEqual({ received: "10.00", toPay: "0.00", over: "5.00" });
  return { tabId, cardId };
}

/** A cancelled bill that holds 5.00 and a 1.00 tip by card. */
async function cancelledWithTip() {
  await setTipsForTest(venue().db, true);
  const { tabId } = await seatedWith(venue(), "Octopus");
  const cardId = await takeContribution(venue(), tabId, "5.00", { method: "card", tip: "1.00" });
  ok(await cancelBillOnTill(venue(), tabId, { override: settled.ADMIN_PIN() }));
  return { tabId, cardId };
}

const ownRefOf = async (cardId: string) => {
  const [ref] = await inTx(venue(), (tx) => recordedRefundRefs(tx, cardId));
  return ref!;
};
const SQUARE = { received: "10.00", toPay: "0.00", over: "0.00" };
const NOTHING = { received: "0.00", toPay: "0.00", over: "0.00" };

it("counts once an overpaid 5.00 returned in the provider's app, and lets nobody give it again", async () => {
  const { tabId, cardId } = await overpaidCard();
  await check(cardId, { app: "5.00" });
  expect(await money(tabId)).toEqual(SQUARE);
  expect(flagged()).toEqual(["5.00"]);
  const again = await settled.refund(tabId, cardId, "5.00", { overpaid: true, cashInstead: true });
  expect(again.status).toBe(409);
  expect(await money(tabId)).toEqual(SQUARE);
});

it("does not flag an overpaid 5.00 that staff gave back to the card", async () => {
  const { tabId, cardId } = await overpaidCard();
  ok(await settled.refund(tabId, cardId, "5.00", { overpaid: true }));
  await check(cardId, { [await ownRefOf(cardId)]: "5.00" });
  expect(await money(tabId)).toEqual(SQUARE);
  expect(flagged()).toEqual([]);
});

it.each(["before", "after"])(
  "counts once a cancelled bill's 5.00 and 1.00 tip returned in the app and found %s the day close",
  async (when) => {
    const { tabId, cardId } = await cancelledWithTip();
    if (when === "after") {
      await closeDay();
      expect(await money(tabId)).toMatchObject({ over: "6.00" });
    }
    await check(cardId, { app: "6.00" });
    if (when === "before") await closeDay();
    expect(await money(tabId)).toEqual(NOTHING);
    expect(flagged()).toEqual(["6.00"]);
  },
);

it("does not flag a cancelled bill's 6.00 that staff gave back to the card", async () => {
  const { tabId, cardId } = await cancelledWithTip();
  await closeDay();
  ok(await settled.refund(tabId, cardId, "6.00", { overpaid: true }));
  await check(cardId, { [await ownRefOf(cardId)]: "6.00" });
  expect(await money(tabId)).toEqual(NOTHING);
  expect(flagged()).toEqual([]);
});

it("does not flag a refund staff made in the provider's app and recorded as Outside Waitron", async () => {
  const { tabId, cardId } = await overpaidCard();
  ok(await settled.refund(tabId, cardId, "5.00", { overpaid: true, outside: true }));
  await check(cardId, { app: "5.00" });
  expect(await money(tabId)).toEqual(SQUARE);
  expect(flagged()).toEqual([]);

  await check(cardId, { app: "5.00", second: "5.00", other: "4.00" });
  expect(await money(tabId)).toEqual({ received: "1.00", toPay: "9.00", over: "0.00" });
  expect(flagged().sort()).toEqual(["4.00", "5.00"]);
});

it("tells a booking payment refunded outside Waitron from an equal one of the bill's card", async () => {
  const party = await bookedParty(advanceVenue, "Set dinner", {
    dishes: ["Wine box"],
    invoice: "ticket",
    amount: "25.00",
  });
  const cardId = await takeContribution(venue(), party.billId, "25.00", { method: "card" });
  await credit([party.advanceSaleId], { outcome: "given_back" });
  const ofBooking = () =>
    venue().db.select().from(refunds).where(eq(refunds.saleId, party.advanceSaleId)).all();
  expect(ofBooking()).toMatchObject([{ method: "outside_waitron", provider: null }]);
  expect(
    venue().db.select().from(payments).where(eq(payments.saleId, party.advanceSaleId)).all(),
  ).toEqual([]);

  await check(cardId, {});
  expect(flagged()).toEqual([]);
  await check(cardId, { app: "25.00" });
  expect(flagged()).toEqual(["25.00"]);
  expect(await money(party.billId)).toMatchObject({ received: "0.00", toPay: "25.00" });
  expect(ofBooking()).toHaveLength(1);
});
