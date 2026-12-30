import { randomUUID } from "node:crypto";
import { captureError, triggerRaised, orderEvents } from "@waitron/db";
import { bookingAdvanceServices } from "./booking-advance.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { bookingReleaseDetail } from "./booking-release.js";
import { BOOKINGS_CUSTOMERS, BOOKINGS_PERMISSIONS } from "@waitron/bookings";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send } from "./testing/bill-venue.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { bookedParty, issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingPaymentCredit } from "./testing/booking-payment-credit.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import {
  answerNotPaid,
  comesBack,
  provisionOldBox,
  returnedTo,
  standInAgency,
  takeOverOnCopy,
} from "./testing/taken-over-box.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import "./errors.js";

const main = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 120_000,
});
const on = (b: AdvanceVenue) => dayCloseReopenedSteps(() => b);
async function tables() {
  const old = await provisionOldBox(main.db);
  const dishes = Array<string>(3).fill("Small plate");
  const b = await bookedParty(old, "Set dinner", { dishes, amount: "10.00", invoice: "ticket" });
  return { old, ...b, mia: b.advanceSaleId, other: await on(old).advances.seated(...dishes) };
}
const take = (box: AdvanceVenue, billId: string, advanceSaleId: string) =>
  send(box.venue.app, box.venue.cookie, "POST", `/api/working-orders/${billId}/booking-payments`, {
    submissionId: randomUUID(),
    advanceSaleId,
  });
const cash = (box: AdvanceVenue, id: string, n: string) => on(box).settled.pay(id, "cash", n);
const papersGone = ({ venue: { db } }: AdvanceVenue) => {
  db.run(sql`update print_jobs set status='done', delivered_at=created_at where status='queued'`);
  db.run(sql`update invoice_deliveries set status='sent' where status='queued'`);
};
async function adminSession(box: AdvanceVenue): Promise<string> {
  registerModulePermissions(BOOKINGS_PERMISSIONS);
  return (
    await inTx(box.venue, (tx) =>
      startManagementSession(tx, { method: "password", personId: box.venue.adminId }),
    )
  ).token;
}

async function paidThere() {
  const { old, billId, other, mia, bookingId } = await tables();
  const now = await takeOverOnCopy(old);
  on(old).ok(await take(old, other, mia));
  await cash(old, other, "5.00");
  return { now, old, billId, other, mia, bookingId };
}

async function offered({ venue }: AdvanceVenue, id: string) {
  const response = await send(venue.app, venue.cookie, "GET", `/api/working-orders/${id}/payments`);
  expect(response.status).toBe(200);
  const waiting = response.json.bookingPaymentsWaiting as { left: string }[];
  return waiting.map(({ left }) => left);
}

async function filed(box: AdvanceVenue) {
  const agency = standInAgency();
  await agency.file(box);
  return agency.holds(box);
}

it("refuses to move a payment once the old box returns a receipt using it", async () => {
  const { now, old, billId, mia, bookingId } = await paidThere();
  await answerNotPaid(now, billId);
  on(now).ok(await take(now, billId, mia));
  const detail = () =>
    inTx(now.venue, (tx) => bookingReleaseDetail(tx, BOOKINGS_CUSTOMERS, billId, bookingId));
  expect((await detail()).payments).toMatchObject([
    {
      advanceSaleId: mia,
      applied: 1000,
      requestedBy: now.venue.operatorId,
      source: "device",
      deviceId: now.venue.deviceId,
    },
  ]);
  await returnedTo(now, old);
  await expect(detail()).rejects.toMatchObject({ code: "booking.payments_changed" });
  expect(await offered(now, billId)).toEqual([]);
  await cash(now, billId, "5.00");
  papersGone(now);
  await on(now).reopen(billId);
  expect((await on(now).onAdvance.balance(billId)).outstanding).toBe("10.00");
  expect(await offered(now, billId)).toEqual([]);
  await cash(now, billId, "10.00");
  expect(await filed(now)).toBe("30.00");
});

it("drops a payment spent on another bill from Pay and refuses a stale selection", async () => {
  const { now, old, billId, mia } = await paidThere();
  await answerNotPaid(now, billId);
  expect(await offered(now, billId)).toEqual(["10.00"]);
  await returnedTo(now, old);
  expect.soft(await offered(now, billId)).toEqual([]);
  expect(await take(now, billId, mia)).toMatchObject({
    status: 409,
    json: { code: "advance.not_waiting" },
  });
  expect((await on(now).onAdvance.balance(billId)).payments).toEqual([]);
  await cash(now, billId, "15.00");
  expect(await filed(now)).toBe("30.00");
});

it.each(["given_back", "kept"] as const)(
  "shows the payment as used and omits it from Dashboard credits (%s)",
  async (outcome) => {
    const { now, old, mia } = await paidThere();
    await returnedTo(now, old);
    const session = await adminSession(now);
    const dashboard = bookingPaymentCredit(
      () => now.venue,
      () => session,
    );
    const details = await inTx(now.venue, (tx) => dashboard.services().describeAdvances(tx, [mia]));
    expect(details).toMatchObject([{ waiting: false, left: null, usedOn: { table: null } }]);
    expect(await dashboard.credit([mia], { outcome })).toEqual([]);
    expect(await filed(now)).toBe("15.00");
  },
);

it.each([true, false])(
  "still offers the payment when continuing the same bill or after charging the other bill here (same bill %s)",
  async (same) => {
    const { now, old, billId, other, mia } = await paidThere();
    await returnedTo(now, old);
    await answerNotPaid(now, other);
    if (!same) {
      await answerNotPaid(now, billId);
      await cash(now, other, "15.00");
      papersGone(now);
    }
    const id = same ? other : billId;
    expect(await offered(now, id)).toEqual(["10.00"]);
    on(now).ok(await take(now, id, mia));
    await cash(now, id, "5.00");
    expect((await on(now).onAdvance.balance(id)).outstanding).toBe("0.00");
  },
);

it.each([true, false])(
  "keeps the other payment available on its own bill (both used there %s)",
  async (both) => {
    const { old, billId, other, mia, bookingId, tableId } = await tables();
    const second = await issueBookingPayment(
      old,
      { bookingId, tableId, day: venueToday() },
      { amount: "4.00", invoice: "ticket" },
    );
    const now = await takeOverOnCopy(old);
    on(old).ok(await take(old, other, mia));
    if (both) on(old).ok(await take(old, other, second));
    await cash(old, other, both ? "1.00" : "5.00");
    await returnedTo(now, old);
    await answerNotPaid(now, other);
    if (both) {
      on(now).ok(await take(now, other, mia));
      expect(await offered(now, other)).toEqual(["4.00"]);
      on(now).ok(await take(now, other, second));
      expect((await on(now).onAdvance.balance(other)).outstanding).toBe("1.00");
      return;
    }
    await answerNotPaid(now, billId);
    expect(await offered(now, billId)).toEqual(["4.00"]);
    on(now).ok(await take(now, billId, second));
    expect(await offered(now, other)).toEqual(["10.00"]);
    await cash(now, billId, "11.00");
    expect(await filed(now)).toBe("30.00");
  },
);

it("cannot distinguish a split from another table opened after the copy", async () => {
  const { old, billId, mia } = await tables();
  const now = await takeOverOnCopy(old);
  const half = await on(old).moveToNewBill(billId, 3);
  await on(old).moveDish(billId, half, 2);
  on(old).ok(await take(old, half, mia));
  on(old).ok(await pressClose(old.venue, old.venue.cookie, half));
  await returnedTo(now, old);
  await answerNotPaid(now, billId);
  expect(await offered(now, billId)).toEqual([]);
  await cash(now, billId, "15.00");
  expect(await filed(now)).toBe("25.00");
});

it.each([3, 2])(
  "offers the payment only if the day close freed all of it (%i dishes removed)",
  async (n) => {
    const { now, old, billId, other, mia } = await paidThere();
    papersGone(old);
    await on(old).reopen(other);
    for (let i = 0; i < n; i++) await on(old).onAdvance.cancel(other, "Small plate");
    const pay = (await on(old).onAdvance.balance(other)).payments.find((p) => p.method === "cash")!;
    on(old).ok(await on(old).settled.refund(other, pay.id, "5.00", { overpaid: true }));
    await newDayCloseJob(old.venue, { at: new Date(Date.now() + 86400000) }).pass();
    await comesBack(old, now, new Date(Date.now() + 2 * 86400000));
    await answerNotPaid(now, billId);
    const freed = n === 3;
    expect(await offered(now, billId)).toEqual(freed ? ["10.00"] : []);
    if (freed) on(now).ok(await take(now, billId, mia));
    await cash(now, billId, freed ? "5.00" : "15.00");
    expect(await filed(now)).toBe(freed ? "15.00" : "25.00");
  },
);

it.each(["kept", "given_back", "used"] as const)(
  "preserves the local payment history when records arrive (%s)",
  async (action) => {
    const { now, old, billId, mia } = await paidThere();
    const session = await adminSession(now);
    const dashboard = bookingPaymentCredit(
      () => now.venue,
      () => session,
    );
    if (action === "used") {
      await answerNotPaid(now, billId);
      on(now).ok(await take(now, billId, mia));
    } else {
      await dashboard.credit([mia], { outcome: action });
    }
    const describe = async () =>
      (await inTx(now.venue, (tx) => dashboard.services().describeAdvances(tx, [mia])))[0]!;
    const before = await describe();
    if (action === "used") expect(before.usedOn?.table).toEqual(expect.any(String));
    else expect(before.outcome?.kind).toBe(action);
    await returnedTo(now, old);
    expect(await describe()).toMatchObject({ outcome: before.outcome, usedOn: before.usedOn });
  },
);

it("keeps only the destination payment after the original box returns its receipt", async () => {
  const { old, billId, other, mia, bookingId } = await tables();
  on(old).ok(await take(old, billId, mia));
  const now = await takeOverOnCopy(old);
  const db = now.venue.db;

  await answerNotPaid(now, other);
  const detail = await inTx(now.venue, (tx) =>
    bookingReleaseDetail(tx, BOOKINGS_CUSTOMERS, billId, bookingId),
  );
  const original = detail.payments[0]!.billPaymentId;
  const count = () => db.all(sql`select id from bill_payments where id=${original}`);
  expect(count()).toHaveLength(1);
  const event = {
    kind: "booking.released",
    actorId: now.venue.operatorId,
    fromOrderId: billId,
    detail,
  } as const;
  expect(
    triggerRaised(
      await captureError(() => db.insert(orderEvents).values(event)),
      "booking release refused",
    ),
  ).toBe(true);
  await answerNotPaid(now, billId);
  await cash(old, billId, "5.00");
  await inTx(now.venue, async (tx) => {
    await tx.insert(orderEvents).values(event);
    const services = bookingAdvanceServices(now.venue.cfg, {
      ...now.venue,
      admission: testTradingAdmission(),
    });
    await services.applySeatedAdvances(tx, other, now.venue.adminId, [mia]);
  });
  expect(count()).toEqual([]);

  const links = () =>
    db.all(
      sql`select working_order_id, bill_payment_id from bill_advances where advance_sale_id=${mia}`,
    );
  const before = links();
  expect(before).toMatchObject([{ working_order_id: other }]);
  const returned = await returnedTo(now, old);
  expect(returned.length).toBeGreaterThan(0);
  expect(returned.every(Boolean)).toBe(true);
  expect(count()).toEqual([]);
  expect(links()).toEqual(before);
  expect(await offered(now, other)).toEqual([]);
  await expect(
    inTx(now.venue, (tx) => bookingReleaseDetail(tx, BOOKINGS_CUSTOMERS, other, bookingId)),
  ).rejects.toMatchObject({ code: "booking.payments_changed" });
});
