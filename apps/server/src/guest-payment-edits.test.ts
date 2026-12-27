import { TORTE } from "./testing/venue-dessert.js";
import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { cancelItemHttp, cancelReasonId } from "./testing/cancel-line.js";
import { placeTableOrder } from "./guest-send.js";
import { VENUE_SERVICE } from "./modules.js";
import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { adjustments, kitchenCourses, floorZones } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readRows } from "./adjustment-rows.js";
import { readBillEditState } from "./bill-editing.js";
import { changeGuestDish } from "./guest-dish.js";
import { reserveOnlinePayment } from "./online-payment.js";
import {
  inTx,
  provisionBillVenue,
  seatedHeldWith,
  seatedWith,
  send,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { scanTable } from "./testing/guest-scan.js";
import { revisionOf } from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

async function checkout(seat: typeof seatedWith) {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tableId, partyId, tabId: billId } = await seat(venue, "Octopus");
  await db.update(floorZones).set({ tableOrdering: "once_seated" });
  await takeCashContribution(venue, billId, "3.50");
  const first = await scanTable(db, tableId);
  await setPhonePaymentForTest(db, true, first.ring);
  const other = await scanTable(db, tableId);
  await reserveOnlinePayment(
    {
      db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      invoiceEmailAvailable: async () => true,
    },
    venue.cfg,
    {
      workingOrderId: billId,
      submissionId: randomUUID(),
      applied: decimal("16.50"),
      tip: decimal("0.00"),
      receiptEmail: "first@example.org",
      visit: { ring: first.ring, pass: first.pass, language: "en" },
    },
  );
  const rows = () => inTx(venue, (tx) => readRows(tx, billId));
  const [original] = await rows();
  const removeStarted = async (lineNo: number) =>
    cancelItemHttp(db, venue.app, venue.cookie, billId, lineNo, undefined, {
      preparationStarted: true,
      outcome: "remove_charge",
      reasonId: await inTx(venue, cancelReasonId),
      approver: { personId: venue.adminId, pin: "1234" },
    });
  return { db, venue, partyId, billId, other, rows, original, removeStarted };
}

it("refuses even an approved started cancellation that would leave the phone payment uncovered", async () => {
  const { rows, original, removeStarted } = await checkout(seatedWith);
  expect(await removeStarted(original!.lineNo)).toMatchObject({
    status: 409,
    json: { code: "order.payment_in_flight" },
  });
  expect(await rows()).toEqual([original]);
});

it("keeps cash and the first phone's reservation covered when a waiter adds food and another phone cancels", async () => {
  const { db, venue, partyId, billId, other, rows, original, removeStarted } =
    await checkout(seatedHeldWith);
  const courseId = randomUUID();
  await db.insert(kitchenCourses).values({ id: courseId, name: "Dessert", displayOrder: 1 });
  const add = async (release: "hold" | "fire") =>
    send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, partyId),
      groups: [
        {
          release,
          lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1", courseId }],
        },
      ],
    });
  const added = await add("hold");
  expect(added.status, JSON.stringify(added.json)).toBe(200);
  const extra = (await rows()).find((row) => row.id !== original!.id)!;
  const deps = { db, ring: other.ring, now: () => new Date(), cfg: venue.cfg, serving: () => true };
  expect(
    await changeGuestDish(deps, other.pass, original!.id, {
      submissionId: randomUUID(),
      billId,
      change: {
        kind: "edit",
        saved: { quantity: 1, options: [], extras: [] },
        options: [],
        extras: [],
        quantity: 1,
        expectedPrice: "20.00",
        courseId,
      },
    }),
  ).toMatchObject({
    table: {
      bill: {
        total: "38.00",
        owed: "18.00",
        courses: [{ courseId, dishes: [{ state: "held" }, { state: "held" }] }],
      },
    },
  });
  const cancel = (id: string) =>
    changeGuestDish(deps, other.pass, id, {
      submissionId: randomUUID(),
      billId,
      change: { kind: "cancel", saved: { quantity: 1, options: [], extras: [] } },
    });
  expect(await cancel(original!.id)).toMatchObject({
    status: 409,
    error: { code: "bill.covered" },
  });
  expect(await cancel(extra.id)).toMatchObject({
    table: {
      bill: {
        total: "20.00",
        paid: "3.50",
        waiting: "16.50",
        owed: "0.00",
        cancelledDishes: [{ name: "Cheesecake", quantity: 1, choices: [], price: "0.00" }],
      },
    },
  });
  expect((await rows()).map((row) => row.id)).toEqual([original!.id]);

  const at = new Date();
  const offers = await inTx(venue, (tx) => VENUE_SERVICE.listZoneOffers(tx, venue.zoneId, { at }));
  const order = await placeTableOrder(deps, other.pass, {
    submissionId: randomUUID(),
    table: { bill: { billId }, party: null },
    menuVersionId: offers.menus[0]!.versionId,
    expectedTotal: "18.00",
    dishes: [
      {
        key: "a",
        kind: "dish",
        menuItemId: venue.offerFor(TORTE),
        quantity: 1,
        variantId: null,
        options: [],
        extras: [],
      },
    ],
  });
  expect(order).toMatchObject({
    table: { bill: { total: "38.00", paid: "3.50", waiting: "16.50", owed: "18.00" } },
  });

  const waiterCancel = (lineNo: number) =>
    cancelItemHttp(db, venue.app, venue.cookie, billId, lineNo);
  const later = (await rows()).find((row) => row.id !== original!.id)!;
  expect(await waiterCancel(original!.lineNo)).toMatchObject({
    status: 409,
    json: { code: "order.payment_in_flight" },
  });
  const removed = await waiterCancel(later.lineNo);
  expect(removed.status, JSON.stringify(removed.json)).toBe(200);
  expect((await rows()).map((row) => row.id)).toEqual([original!.id]);

  expect((await add("fire")).status).toBe(200);
  const fired = (await rows()).find((row) => row.id !== original!.id)!;
  const cancelled = await removeStarted(fired.lineNo);
  expect(cancelled.status, JSON.stringify(cancelled.json)).toBe(200);
  expect((await rows()).map((row) => row.id)).toEqual([original!.id]);

  expect((await add("fire")).status).toBe(200);
  const started = (await rows()).find((row) => row.id !== original!.id)!;
  const kept = await cancelItemHttp(
    db,
    venue.app,
    venue.cookie,
    billId,
    started.lineNo,
    undefined,
    {
      preparationStarted: true,
      outcome: "keep_charge",
    },
  );
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
  expect((await rows()).map((row) => row.id)).toContain(started.id);
  expect(await db.select().from(adjustments)).toContainEqual(
    expect.objectContaining({ action: "cancel", chargeKept: true, preparationStarted: true }),
  );
});
