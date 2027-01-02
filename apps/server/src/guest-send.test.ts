import { endMeal } from "./meal-end.js";
import { bookingRoom } from "./booking-room.js";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { readTillPartyBills } from "./till-party-bills.js";
import { readBillBalance } from "./bill-balance.js";
import { issueBookingPayment } from "./testing/booked-party.js";
import { bookingAdvanceServices } from "./booking-advance.js";
import { cancelLine } from "./testing/cancel-line.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { seedManager } from "@waitron/identity/test/fixtures.js";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { openTillSession } from "./testing/session-device.js";
import { refundPayment, type BillRefundDeps } from "./bill-refunds.js";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { createPinThrottle } from "@waitron/identity";
import { recordUnpaidDeparture } from "./unpaid-departure.js";
import { outstandingBills, overpaidReport } from "./overpaid-bills.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { readFindBill, restoredCardIds } from "./find-bill-bills.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import {
  listMenus,
  updateMenuDetails,
  addMember,
  addSetMenuDishes,
  createMenu,
  menuItems,
  requireMenuRoot,
} from "@waitron/menu";
import { CheckoutCreationRefused, payments } from "@waitron/payments";
import {
  refreshOnlinePayment,
  stopPhonePayment,
  collectionPaymentWriter,
  reserveOnlinePayment,
} from "./online-payment.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { answer } from "./collection-send.js";
import { FakeFiscalBackend } from "@waitron/fiscal/src/testing/fake-backend.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { seedNode, seedZone, seedVenueSettings } from "@waitron/db/testing/seed.js";
import { mergeCheckedBills } from "./bill-actions.js";
import { closeZeroBill } from "./bill-payments.js";
import { readBillEditState } from "./bill-editing.js";
import { payingPhone } from "./guest-payment.js";
import { floorDeletionFor } from "./floor-delete.js";
import { moveGuests, joinTables } from "./testing/table-action-fixture.js";
import { removeLiveTables } from "./table-removal.js";
import { recordTableSettlement } from "./till-sale.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { finishTable } from "./testing/party-close-fixture.js";
import { closePartyTables } from "./party-close.js";
import { recentTableOrders, allowTableOrders, tableGuestOrders } from "./guest-approval.js";
import {
  openingHours,
  COLLECTION_PAUSE,
  COLLECTION_SETTINGS,
  readCollectionTimes,
} from "@waitron/venue-service";
import { bookings } from "@waitron/bookings";
import { ALLERGEN_NAMES, KITCHEN_ALLERGY_WORDS } from "./i18n/kitchen-allergy.js";
import { centsToDecimal, decimal, NUT_KINDS, CEREAL_KINDS } from "@waitron/shared";
import {
  reserveApprovedOrder,
  payGuestOrder,
  placeTableOrder,
  acceptTableOrder,
  type TableDeps,
  declineTableOrder,
  tableOrderStatus,
  withdrawTableOrder,
  tableApproval,
  runTableSubmission,
  tableOrderTarget,
  checkTableOrder,
  quoteTableOrder,
} from "./guest-send.js";
import { randomUUID } from "node:crypto";
import {
  diningTables,
  saleSettlements,
  invoiceSeries,
  invoiceDeliveries,
  sales,
  tableMerges,
  billPayments,
  incidents,
  guestTableOrders,
  saveSettings,
  kitchenCourses,
  kitchenStations,
  parties,
  partyTables,
  refunds,
  departments,
  devices,
  printers,
  floorZones,
  serviceCommands,
  floorPlans,
  floorResetTables,
  orderGroups,
  units,
  products,
  ticketItems,
  workingOrderLines,
  workingOrders,
  readVenueClock,
} from "@waitron/db";
import { eq, inArray, sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { readCurrentOrders } from "./order-group-reads.js";
import { releaseWhenNothingOwed } from "./after-staff-change.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { placeGuestGroups } from "./order-group-submission.js";
import {
  ALEX,
  type Venue,
  billCommand,
  db,
  firedTicketLineIds,
  expectRefusedWithNothingWritten,
  printed,
  inTx,
  line,
  revisionOf,
  seated,
  submit,
  onSecondBill,
  setupVenue,
  ticketsOf,
} from "./testing/order-groups.test-support.js";
import { moveBill } from "./testing/move-bill-fixture.js";
import { markServed } from "./working-order-serving.js";
import { resolveVisit, openVisit, tableCodes, tableSummary } from "./guest-visit.js";
import {
  billRefundFields,
  billShare,
  paySavedBillInCash,
  seedCashWithTip,
  seedPendingCardPayment,
} from "./testing/bill-payment-fixture.js";
import { provisionBillVenue, seatedWith } from "./testing/bill-venue.js";
import { printed as printedBill, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { ALL_MODULES, enabledFloorAnnotators, VENUE_SERVICE } from "./modules.js";
import { setNeedsClearingInEveryDepartment } from "./testing/needs-clearing.js";
import { createTable } from "./testing/live-table.js";
import { createOptionList, writeProductModifiers, updateProduct } from "@waitron/menu";
import { publishWorkingMenu } from "./testing/publish-menu.js";

import { serve } from "@hono/node-server";
import { setPhonePaymentForTest, setTipsForTest } from "./testing/payment-settings.js";
import { guestBuild } from "./testing/guest-build.js";
import { createCustomerMenuApp } from "./customer-menu-public.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { readOrderDetail } from "./orders-detail.js";
import { createPartyBill, insertPartyBill, seatTable } from "./parties.js";

it("fires a phone dish once, credits no waiter and keeps the phone off the staff view", async () => {
  const v = await setupVenue();
  const { partyId, tabId } = await seated(v);
  const revision = await revisionOf(partyId);
  const phoneId = randomUUID();
  const ids = await inTx((tx) =>
    placeGuestGroups(tx, v.cfg, partyId, tabId, phoneId, [
      { release: "fire", lines: [line(v, "steak")] },
    ]),
  );
  expect(ids).toHaveLength(1);
  expect(await firedTicketLineIds(partyId)).toEqual(ids);
  expect(await revisionOf(partyId)).toBe(revision + 1);
  expect(await db.select().from(orderGroups).where(eq(orderGroups.partyId, partyId))).toMatchObject(
    [{ submittedByCustomer: true, submittedBy: null, firedBy: null }],
  );
  expect(
    await db.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, tabId)),
  ).toMatchObject([{ id: ids[0], phoneId, creditedTo: null }]);
  const orders = await inTx((tx) => readCurrentOrders(tx, partyId));
  expect(orders.groups[0]!.rows).toMatchObject([{ lineId: ids[0], online: true }]);
  expect(JSON.stringify(orders)).not.toContain(phoneId);
});

it("returns the saved lines for concurrent retries and rejects another pass or changed body", async () => {
  const v = await setupVenue();
  const { partyId, tabId } = await seated(v);
  const phoneId = randomUUID();
  const body = { submissionId: randomUUID(), table: { billId: tabId }, dishes: [line(v, "steak")] };
  const send = (pass = "original", value: unknown = body) =>
    inTx((tx) =>
      runTableSubmission(tx, pass, value, async () => {
        const lineIds = await placeGuestGroups(tx, v.cfg, partyId, tabId, phoneId, [
          { release: "fire", lines: body.dishes },
        ]);
        return { table: body.table, lineIds };
      }),
    );
  const [first, repeat] = await Promise.all([send(), send()]);
  expect(repeat).toEqual(first);
  expect(first.lineIds).toHaveLength(1);
  expect(await firedTicketLineIds(partyId)).toEqual(first.lineIds);
  for (const changed of [
    () => send("other"),
    () => send("original", { ...body, dishes: [] }),
    () => send("original", { ...body, expectedRevision: 2 }),
  ]) {
    await expect(changed()).rejects.toMatchObject({ code: "submission.id_reused" });
  }
});

function accept(deps: TableDeps, tableId: string, submissionId: string) {
  return acceptTableOrder(deps, tableId, submissionId, () => Promise.resolve());
}

const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
const at = new Date("2026-12-23T12:00:00Z");
async function scan(tableId: string, when = at) {
  const code = (await inTx((tx) => tableCodes(tx, ring, false))).get(tableId)!;
  const visit = await openVisit(db, ring, code, when.getTime());
  if ("error" in visit) throw new Error(visit.error);
  return visit;
}

it("authorises the scanned bill only and rechecks the visit and area on each attempt", async () => {
  const v = await setupVenue();
  const seat = await seated(v);
  const other = await seated(v);
  const visit = await scan(seat.tableId);
  const target = (billId = seat.tabId, pass = visit.pass, time = at) =>
    inTx((tx) => tableOrderTarget(tx, ring, pass, time, billId, true));
  await expect(target()).rejects.toMatchObject({
    reply: { status: 409, error: { code: "table.not_open", params: { state: "menu_only" } } },
  });
  await db.update(floorZones).set({ tableOrdering: "on" });
  await expect(target()).resolves.toMatchObject({
    partyId: seat.partyId,
    phoneId: visit.phoneId,
    billId: seat.tabId,
    header: { place: v.zoneId },
  });
  await expect(target(other.tabId)).rejects.toMatchObject({
    reply: { status: 400, error: { code: "request.invalid", params: { field: "billId" } } },
  });
  await expect(target(seat.tabId, "invalid")).rejects.toMatchObject({
    reply: { status: 401, error: { code: "pass.invalid" } },
  });
  await expect(target(seat.tabId, visit.pass, new Date(visit.endsAt))).rejects.toMatchObject({
    reply: { status: 410, error: { code: "visit.ended" } },
  });
});

it("allows a price check but stops a send during card payment even on a presented bill", async () => {
  const v = await setupVenue();
  const { tableId, tabId } = await seated(v);
  await db.update(floorZones).set({ tableOrdering: "on" });
  const { pass } = await scan(tableId);
  const target = (send: boolean) => inTx((tx) => tableOrderTarget(tx, ring, pass, at, tabId, send));
  await db.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, tabId));
  await expect(target(true)).rejects.toMatchObject({
    reply: {
      status: 409,
      error: { code: "bill.closed", params: { billId: tabId, reason: "bill.presented" } },
    },
  });
  await seedPendingCardPayment(db, tabId);
  await expect(target(false)).resolves.toMatchObject({ billId: tabId });
  await expect(target(true)).rejects.toMatchObject({
    reply: { status: 409, error: { code: "bill.payment_in_progress", params: {} } },
  });
});

it.each([
  ["yesterday", 409, 2],
  ["today", undefined, 3],
])(
  "answers an order on a reopened bill whose receipt is from %s",
  async (printedOn, status, dishes) => {
    const venue = await provisionBillVenue(db, { printReceipts: true });
    onTestFinished(() => void vi.useRealTimers());
    if (printedOn === "yesterday") vi.setSystemTime(new Date(Date.now() - 86_400_000));
    const { tableId, tabId } = await printedBill(
      venue,
      await seatedWith(venue, "Octopus", "Croquettes"),
    );
    vi.useRealTimers();
    const approver = { personId: venue.adminId, pin: "1234" };
    expect(await reopenInPlace(venue, tabId, { approver })).toMatchObject({ status: 200 });
    await db.update(floorZones).set({ tableOrdering: "on" });
    const { pass } = await scan(tableId, new Date());
    const { menus } = await inTx((tx) => VENUE_SERVICE.listZoneOffers(tx, venue.zoneId));
    const written = () =>
      db.all(sql`select revision, (select count(*) from working_order_lines) as dishes,
        (select count(*) from print_jobs) as jobs, (select count(*) from order_groups) as groups
        from working_orders where id = ${tabId}`);
    const before = written();

    const answer = await placeTableOrder(
      { db, cfg: venue.cfg, ring, now: () => new Date(), serving: () => true },
      pass,
      {
        submissionId: randomUUID(),
        table: { bill: { billId: tabId }, party: { guests: 2, allergies: [] } },
        menuVersionId: menus[0]!.versionId,
        expectedTotal: "20.00",
        dishes: [
          {
            key: "a",
            kind: "dish",
            menuItemId: venue.offerFor("Octopus"),
            quantity: 1,
            variantId: null,
            options: [],
            extras: [],
          },
        ],
      },
    );

    if (status !== undefined) {
      expect(answer).toEqual({
        status,
        error: { code: "bill.closed", params: { billId: tabId, reason: "bill.reopened_away" } },
      });
      expect(written()).toEqual(before);
    } else expect(answer).toMatchObject({ lineIds: [expect.any(String)] });
    expect(
      await db.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, tabId)),
    ).toHaveLength(dishes);
  },
);

const unanswered = { allergyAnswer: null, allergyAnsweredAt: null, allergyAnsweredBy: null };
const firstBill = { newBill: { name: null, knownSeated: false } };
async function orderFixture() {
  const v = await setupVenue();
  const seat = await seated(v);
  await db.update(floorZones).set({ tableOrdering: "on" });
  const visit = await scan(seat.tableId);
  const offers = await inTx((tx) => VENUE_SERVICE.listZoneOffers(tx, v.zoneId, { at }));
  const body = {
    submissionId: randomUUID(),
    table: { bill: { billId: seat.tabId }, party: null },
    menuVersionId: offers.menus[0]!.versionId,
    expectedTotal: "22.00",
    dishes: [
      {
        key: "a",
        kind: "dish",
        menuItemId: v.offer("steak"),
        quantity: 1,
        variantId: null,
        options: [],
        extras: [],
      },
    ],
  };
  const quoteFirst = { ...body, table: { bill: firstBill, party: null } };
  const sendFirst = { ...body, table: { bill: firstBill, party: { guests: 2, allergies: [] } } };
  const deps = { db, cfg: v.cfg, ring, now: () => at };
  return { quoteFirst, sendFirst, v, seat, visit, body, deps };
}

it("takes a seated guest's phone order while collection orders are paused", async () => {
  const { visit, body, deps } = await orderFixture();
  const { id: zoneId, departmentId } = await seedZone(db, { name: "Counter" });
  await db.update(floorZones).set({ orderStart: "counter" }).where(eq(floorZones.id, zoneId));
  await inTx(async (tx) => {
    await saveSettings(tx, COLLECTION_SETTINGS, {
      doc: {
        [departmentId]: {
          preparationMinutes: 20,
          intervalMinutes: 15,
          limit: 6,
          enabled: true,
          zoneId,
        },
      },
      expectedRevision: 0,
      personId: ALEX,
    });
    await saveSettings(tx, COLLECTION_PAUSE, {
      doc: { [departmentId]: { paused: true, until: null } },
      expectedRevision: 0,
      personId: ALEX,
    });
  });
  expect(await inTx((tx) => readCollectionTimes(tx, at, { live: true }))).toMatchObject({
    enabled: true,
    pause: { state: "paused", opensAt: null },
  });
  expect(await checkTableOrder(deps, visit.pass, body)).toMatchObject({ total: "22.00" });
  expect(await placeTableOrder({ ...deps, serving: () => true }, visit.pass, body)).toMatchObject({
    lineIds: [expect.any(String)],
  });
});

it("ends old scans on replacement but keeps the ordering phone's open bill payable", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  const other = await scan(seat.tableId);
  const send = (pass: string) =>
    placeTableOrder({ ...deps, serving: () => true }, pass, {
      ...body,
      submissionId: randomUUID(),
    });
  expect(await send(visit.pass)).toHaveProperty("lineIds");
  const expectedPartyRevision = await revisionOf(seat.partyId);
  const { billId } = await inTx((tx) =>
    createPartyBill(tx, v.cfg, seat.partyId, { expectedPartyRevision }),
  );
  expect(await resolveVisit(db, ring, visit.pass, at.getTime())).toMatchObject({
    bills: [{ billId: seat.tabId }, { billId }],
  });
  await inTx((tx) => tableCodes(tx, ring, new Set([seat.tableId])));
  const ended = { status: 410, error: "visit.ended" };
  expect(await resolveVisit(db, ring, visit.pass, at.getTime(), billId)).toEqual({
    status: 400,
    error: "request.invalid",
    field: "billId",
  });
  expect(await resolveVisit(db, ring, visit.pass, at.getTime())).toMatchObject({
    bills: [{ billId: seat.tabId }],
  });
  expect(await resolveVisit(db, ring, other.pass, at.getTime(), seat.tabId)).toEqual(ended);
  expect(await resolveVisit(db, ring, other.pass, at.getTime())).toEqual(ended);
  expect(await send(visit.pass)).toMatchObject({ status: 410, error: { code: "visit.ended" } });
  expect(await inTx((tx) => tableSummary(ring)(tx, visit.pass, at, seat.tabId))).toMatchObject({
    table: { bill: { billId: seat.tabId }, ordering: { state: "closed" } },
  });
  expect(
    await inTx((tx) => payingPhone(tx, { ring, pass: visit.pass, language: "en" }, at, seat.tabId)),
  ).toBe(visit.phoneId);
  await expect(
    inTx((tx) => payingPhone(tx, { ring, pass: visit.pass, language: "en" }, at, billId)),
  ).rejects.toMatchObject({ status: 401, code: "pass.invalid" });
  const call = (what: "waiter" | "bill") =>
    inTx((tx) => tableSummary(ring)(tx, visit.pass, at, seat.tabId, "en", what));
  expect(await call("waiter")).toMatchObject({ table: { call: "calling" } });
  expect(await call("bill")).toMatchObject({ table: { billRequested: true } });
  expect(await send((await scan(seat.tableId)).pass)).toHaveProperty("lineIds");
  await inTx(async (tx) =>
    mergeCheckedBills(tx, v.cfg, billId, seat.tabId, {
      operatorId: ALEX,
      expectedEdits: [await readBillEditState(tx, seat.tabId), await readBillEditState(tx, billId)],
      invoiceChoice: undefined,
    }),
  );
  expect(await resolveVisit(db, ring, visit.pass, at.getTime(), seat.tabId)).toMatchObject({
    billId,
  });
  await db.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, billId));
  expect(await resolveVisit(db, ring, visit.pass, at.getTime(), billId)).toMatchObject({ billId });
  await db
    .update(workingOrders)
    .set({ status: "settled", settledAt: at.toISOString() })
    .where(eq(workingOrders.id, billId));
  expect(await resolveVisit(db, ring, visit.pass, at.getTime())).toMatchObject({
    bills: [{ billId, paid: true }],
  });
  expect(await resolveVisit(db, ring, other.pass, at.getTime())).toEqual(ended);
  await db
    .update(parties)
    .set({ state: "closed", closedAt: at.toISOString() })
    .where(eq(parties.id, seat.partyId));
  expect(await resolveVisit(db, ring, visit.pass, at.getTime())).toEqual(ended);
});

it("keeps a moved bill on a current scan but ends a replaced scan at the old table", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  expect(await placeTableOrder({ ...deps, serving: () => true }, visit.pass, body)).toHaveProperty(
    "lineIds",
  );
  const destination = await inTx((tx) => createTable(tx, { label: "Door", zoneId: v.zoneId }));
  await db
    .update(partyTables)
    .set({ leftAt: at.toISOString() })
    .where(eq(partyTables.partyId, seat.partyId));
  await db.insert(partyTables).values({ partyId: seat.partyId, tableId: destination.id });
  const read = () => resolveVisit(db, ring, visit.pass, at.getTime(), seat.tabId);
  expect(await read()).toMatchObject({ tableId: destination.id, billId: seat.tabId });
  await inTx((tx) => tableCodes(tx, ring, new Set([seat.tableId])));
  expect(await read()).toEqual({ status: 410, error: "visit.ended" });
});

it("quotes without a submission id, refuses a stale total on send and hides refund details", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  const check = (value: unknown) => checkTableOrder(deps, visit.pass, value);
  const quote = {
    total: "22.00",
    lines: [{ key: "a", price: "22.00" }],
    warnings: [],
    differences: [],
  };
  expect(await check({ ...body, submissionId: undefined })).toEqual(quote);
  const stale = { ...body, expectedTotal: "2.00" };
  const changed = { ...quote, differences: [{ key: null, what: "price", now: "22.00" }] };
  expect(await check(stale)).toEqual(changed);
  const send = (value: unknown) => inTx((tx) => quoteTableOrder(tx, deps, visit.pass, value, true));
  await expect(send(stale)).rejects.toMatchObject({
    reply: { status: 409, error: { code: "order.changed", params: changed } },
  });
  await staffRefund(seat.tabId, v);
  expect(await check(body)).toEqual(quote);
  await expect(send(body)).rejects.toHaveProperty("reply", {
    status: 409,
    error: { code: "bill.refund_in_progress", params: {} },
  });
  expect(await firedTicketLineIds(seat.partyId)).toEqual([]);
});

async function staffRefund(
  tabId: string,
  v: Venue,
  refund: "partial" | "full" | "waiting" | "tip left" = "partial",
) {
  const completed = refund === "full" || refund === "tip left";
  const billPaymentId = await seedCashWithTip(db, tabId, ALEX);
  await db.insert(refunds).values({
    billPaymentId,
    ...billRefundFields(db, v.cfg.nodeId, billPaymentId),
    submissionId: randomUUID(),
    fingerprint: "refund",
    appliedAmount: refund === "partial" ? 400 : 1000,
    tipAmount: refund === "full" || refund === "waiting" ? 100 : 0,
    reason: "Returned",
    authorizedBy: ALEX,
    requestedBy: ALEX,
    ...v.cfg.origin,
    state: completed ? "completed" : "pending",
    ...(completed && { completedAt: at.toISOString() }),
  });
}

it("checks a free table without seating it and validates the new bill fields", async () => {
  const { v, body, deps } = await orderFixture();
  const start = firstBill.newBill;
  const free = await inTx((tx) => createTable(tx, { label: "Free", zoneId: v.zoneId }));
  const { pass } = await scan(free.id);
  const check = (newBill: unknown) =>
    checkTableOrder(deps, pass, { ...body, table: { bill: { newBill }, party: null } });

  expect(await check(start)).toMatchObject({ total: "22.00" });
  const send = (party: unknown, expectedTotal = body.expectedTotal) =>
    placeTableOrder({ ...deps, serving: () => true }, pass, {
      ...body,
      expectedTotal,
      table: { bill: { newBill: start }, party },
    });
  expect(await send(null)).toEqual({
    status: 409,
    error: { code: "table.guests_needed", params: {} },
  });
  expect(await send({ guests: 2, allergies: [] }, "2.00")).toMatchObject({
    status: 409,
    error: { code: "order.changed", params: { total: "22.00" } },
  });
  for (const field of ["name", "knownSeated"]) {
    expect(await check({ ...start, [field]: 1 })).toEqual({
      status: 400,
      error: { code: "request.invalid", params: { field: "table.bill.newBill." + field } },
    });
  }
  expect(await inTx((tx) => tableSummary(ring)(tx, pass, at))).toMatchObject({
    table: { bills: [], guests: null },
  });
});

it("quotes a first order but returns the current table if staff seated it after the scan", async () => {
  const { v, quoteFirst: start, deps } = await orderFixture();
  const free = await inTx((tx) => createTable(tx, { label: "Free", zoneId: v.zoneId }));
  const { pass } = await scan(free.id, new Date("2026-12-23T22:59:00Z"));
  const after = new Date("2026-12-23T23:01:00Z");
  await setPhonePaymentForTest(db, true, ring);
  const later = { ...deps, now: () => after, payment: { invoiceEmailAvailable: async () => true } };
  expect(await checkTableOrder(later, pass, start)).toMatchObject({ total: "22.00" });
  expect(await inTx((tx) => tableSummary(ring)(tx, pass, after))).toMatchObject({
    table: { bills: [], guests: null },
  });
  const send = (token: string) => placeTableOrder({ ...later, serving: () => true }, token, start);
  const [{ tabId }, refusal] = await Promise.all([
    inTx((tx) => seatTable(tx, v.cfg, { tableId: free.id, guestCount: 3, operatorId: ALEX })),
    send(pass),
  ]);
  expect(refusal).toMatchObject({
    status: 409,
    error: {
      code: "table.seated",
      params: { phonePayment: true, guests: 3, bills: [{ billId: tabId }] },
    },
  });
  expect(await checkTableOrder(later, pass, start)).toMatchObject({ total: "22.00" });
  expect(await inTx((tx) => tableSummary(ring)(tx, pass, after))).toMatchObject({
    table: { bills: [{ billId: tabId }] },
  });
  const named = (token: string, name: string) => {
    const bill = { newBill: { knownSeated: true, name } };
    const party = { guests: 3, allergies: [] };
    const order = { ...start, submissionId: randomUUID(), table: { bill, party } };
    return placeTableOrder({ ...later, serving: () => true }, token, order);
  };
  const bills = [{ billId: tabId }, { name: "Marta" }];
  expect(await named(pass, "Marta")).toMatchObject({ table: { bills } });
  const seated = await scan(free.id, after);
  expect(await checkTableOrder(later, seated.pass, start)).toMatchObject({ total: "22.00" });
  expect(await send(seated.pass)).toMatchObject({
    status: 409,
    error: { code: "table.seated", params: { bills } },
  });
  expect(await named(seated.pass, "Sam")).toMatchObject({
    table: { bill: { number: 3, total: "22.00" }, bills: [...bills, { name: "Sam" }] },
  });
});

it("keeps a phone bill name on one line for staff", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  await submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "beer")] }]);
  const newBill = { name: " Ann\r\n\t\u0000Lee\u2028Smith ", knownSeated: true };
  const result = await placeTableOrder({ ...deps, serving: () => true }, visit.pass, {
    ...body,
    table: { bill: { newBill }, party: null },
  });
  expect(result).toMatchObject({ table: { bills: [{}, { name: "Ann Lee Smith" }] } });
});

it("starts a named bill only with its first order and replays it once", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  await submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "beer")] }]);
  const start = (name: string) => ({
    ...body,
    table: { bill: { newBill: { name, knownSeated: true } }, party: null },
  });
  const read = () => inTx((tx) => tableSummary(ring)(tx, visit.pass, at, seat.tabId));
  const before = await read();
  if (!("table" in before) || !before.table?.bill) throw new Error("Missing original bill");
  expect(await checkTableOrder(deps, visit.pass, start("x".repeat(41)))).toMatchObject({
    status: 400,
    error: { params: { field: "table.bill.newBill.name" } },
  });
  const request = start("  Ann  ");
  expect(await checkTableOrder(deps, visit.pass, request)).toMatchObject({ total: "22.00" });
  expect(await read()).toEqual(before);
  const send = () => placeTableOrder({ ...deps, serving: () => true }, visit.pass, request);
  const write = vi
    .spyOn(VENUE_SERVICE, "setBillName")
    .mockRejectedValueOnce(new Error("write failed"));
  try {
    await expect(send()).rejects.toThrow("write failed");
  } finally {
    write.mockRestore();
  }
  expect(await read()).toEqual(before);
  const first = await send();
  expect(first).toMatchObject({
    table: {
      bill: { number: 2, total: "22.00" },
      bills: [{ billId: seat.tabId }, { name: "Ann" }],
    },
  });
  expect(await send()).toEqual(first);
  expect(
    await db.select().from(workingOrders).where(eq(workingOrders.billName, "Ann")),
  ).toMatchObject([{ partyId: seat.partyId, source: "customer", deviceId: null }]);
  expect(await read()).toMatchObject({
    table: {
      bill: before.table.bill,
      bills: [{ billId: seat.tabId }, { name: "Ann" }],
    },
  });
});

it("rejects malformed guest answers", async () => {
  const { visit, quoteFirst: start, body, deps } = await orderFixture();
  expect(await checkTableOrder(deps, visit.pass, start)).toMatchObject({ total: "22.00" });
  for (const [party, field] of [
    [{ guests: 0, allergies: [] }, "guests"],
    [{ guests: 2, allergies: ["invalid"] }, "allergies"],
  ] as const) {
    expect(
      await checkTableOrder(deps, visit.pass, { ...body, table: { ...body.table, party } }),
    ).toEqual({ status: 400, error: { code: "request.invalid", params: { field } } });
  }
});

it("prices before the party answers but requires a count and answer to send", async () => {
  const { seat, visit, body, deps } = await orderFixture();
  const view = () => inTx((tx) => tableSummary(ring)(tx, visit.pass, at));
  expect(await view()).toHaveProperty("table.guests", 4);
  await db.update(parties).set(unanswered).where(eq(parties.id, seat.partyId));
  expect(await view()).toMatchObject({ table: { askGuests: true, guests: 4 } });
  for (const party of [null, { guests: null, allergies: ["nuts"] }]) {
    const value = { ...body, table: { ...body.table, party } };
    expect(await checkTableOrder(deps, visit.pass, value)).toMatchObject({ total: "22.00" });
    await expect(
      inTx((tx) => quoteTableOrder(tx, deps, visit.pass, value, true)),
    ).rejects.toHaveProperty("reply", {
      status: 409,
      error: { code: "table.guests_needed", params: {} },
    });
  }
  await db.update(floorZones).set({ tableOrdering: "off" });
  expect(await view()).toHaveProperty("table.guests", 4);
  await db.update(floorZones).set({ tableOrdering: "on" });
  await db.update(parties).set({ guestCount: null }).where(eq(parties.id, seat.partyId));
  expect(await view()).toHaveProperty("table.guests", null);
});

it("warns about the waiter's and phone's allergens together without saving a check", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  const menuVersionId = await inTx(async (tx) => {
    await VENUE_SERVICE.writePartyAllergy(
      tx,
      seat.partyId,
      { answer: "allergies", guests: [{ who: "Seat four", allergens: { milk: {} } }] },
      ALEX,
    );
    await updateProduct(tx, v.productId.steak, { allergens: { milk: {}, eggs: {}, fish: {} } });
    const menu = await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at);
    return publishWorkingMenu(tx, menu!);
  });
  const value = {
    ...body,
    menuVersionId,
    table: { ...body.table, party: { guests: null, allergies: ["eggs"] } },
  };
  expect(await checkTableOrder(deps, visit.pass, value)).toEqual({
    total: "22.00",
    lines: [{ key: "a", price: "22.00" }],
    differences: [],
    warnings: [{ key: "a", allergens: ["eggs", "milk"] }],
  });
  expect(await inTx((tx) => VENUE_SERVICE.readPartyAllergy(tx, seat.partyId))).toMatchObject({
    guests: [{ who: "Seat four", allergens: { milk: {} } }],
  });
});

it("requires the new dish and allergen pair when staff record an allergy after Check", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  const menuVersionId = await inTx(async (tx) => {
    await updateProduct(tx, v.productId.steak, { allergens: { milk: {} } });
    return publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
  });
  const basket = { ...body, menuVersionId };
  const quote = await checkTableOrder(deps, visit.pass, basket);
  expect(quote).toHaveProperty("warnings", []);
  await inTx((tx) =>
    VENUE_SERVICE.writePartyAllergy(
      tx,
      seat.partyId,
      { answer: "allergies", guests: [{ who: "Seat four", allergens: { milk: {} } }] },
      ALEX,
    ),
  );
  const send = (table: object) =>
    placeTableOrder({ ...deps, serving: () => true }, visit.pass, {
      ...basket,
      submissionId: randomUUID(),
      table,
    });
  const warnings = [{ key: "a", allergens: ["milk"] }];
  const invalidWarnings = {
    status: 400,
    error: { code: "request.invalid", params: { field: "warnings" } },
  };
  expect(
    await checkTableOrder(deps, visit.pass, {
      ...basket,
      table: { ...body.table, warnings },
    }),
  ).toEqual(invalidWarnings);
  for (const malformed of [
    "milk",
    [{ key: "a", allergens: "milk" }],
    [{ key: 1, allergens: ["milk"] }],
    [{ key: "a", allergens: ["unknown"] }],
  ])
    expect(await send({ ...body.table, warnings: malformed })).toEqual(invalidWarnings);
  expect(await send({ ...body.table, warnings: [{ ...warnings[0], who: "Guest" }] })).toMatchObject(
    { status: 400, error: { params: { field: "who" } } },
  );
  const refusal = {
    status: 409,
    error: { code: "order.changed", params: { ...quote, warnings } },
  };
  expect(await send(body.table)).toEqual(refusal);
  expect(
    await send({
      ...body.table,
      warnings: [
        { key: "a", allergens: ["eggs"] },
        { key: "b", allergens: ["milk"] },
      ],
    }),
  ).toEqual(refusal);
  expect(await firedTicketLineIds(seat.partyId)).toEqual([]);
  expect(await send({ ...body.table, warnings })).toHaveProperty("lineIds");
});

it("fires the starter first, holds the main and replays the saved bill even after expiry", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  await db
    .update(kitchenCourses)
    .set({ heldUntilFired: true })
    .where(eq(kitchenCourses.name, "Mains"));
  const request = {
    ...body,
    expectedTotal: "30.00",
    dishes: [...body.dishes, { ...body.dishes[0]!, key: "b", menuItemId: v.offer("cold") }],
  };
  const send = (serving = true, now = deps.now) =>
    placeTableOrder({ ...deps, serving: () => serving, now }, visit.pass, request);
  expect(await send(false)).toEqual({
    status: 503,
    error: { code: "venue.unavailable", params: {} },
  });
  const first = await send();
  if (!("lineIds" in first)) throw new Error(JSON.stringify(first));
  expect(first.lineIds).toHaveLength(2);
  expect(first.table.bill).toMatchObject({ billId: seat.tabId, total: "30.00" });
  expect(await firedTicketLineIds(seat.partyId)).toEqual([first.lineIds[0]]);
  expect((await inTx((tx) => readCurrentOrders(tx, seat.partyId))).groups).toMatchObject([
    { rows: [{ lineId: first.lineIds[0], name: "Croquettes" }] },
    { rows: [{ lineId: first.lineIds[1], name: "Steak" }] },
  ]);
  expect(first.table.bill?.courses).toMatchObject([
    { dishes: [{ mine: true }] },
    { dishes: [{ mine: true, state: "held" }] },
  ]);
  expect(await send(true, () => new Date(visit.endsAt))).toEqual(first);
});

it("keeps the staff count and both phones' allergy answers, including every nut and cereal", async () => {
  const { seat, visit, body, deps } = await orderFixture();
  const other = await scan(seat.tableId);
  const send = (pass: string, allergies: string[]) =>
    placeTableOrder({ ...deps, serving: () => true }, pass, {
      ...body,
      submissionId: randomUUID(),
      table: { ...body.table, party: { guests: 2, allergies } },
    });
  for (const [pass, codes] of [
    [visit.pass, ["nuts", "gluten"]],
    [other.pass, ["milk"]],
    [other.pass, []],
  ] as const)
    expect(await send(pass, [...codes])).toHaveProperty("lineIds");
  const { guests } = await inTx((tx) => VENUE_SERVICE.readPartyAllergy(tx, seat.partyId));
  expect(guests.map(({ who, allergens }) => ({ who, allergens }))).toEqual([
    { who: "Online 1", allergens: { nuts: { kinds: NUT_KINDS }, gluten: { kinds: CEREAL_KINDS } } },
    { who: "Online 2", allergens: { milk: {} } },
  ]);
  expect(await db.select().from(parties).where(eq(parties.id, seat.partyId))).toMatchObject([
    { guestCount: 4, allergyJobAt: at.toISOString() },
  ]);
});

it("waits for starters on another bill and marks only the ordering phone's dishes", async () => {
  const { seat, v, visit, body, deps } = await orderFixture();
  const other = await scan(seat.tableId);
  await db
    .update(kitchenCourses)
    .set({ heldUntilFired: true })
    .where(eq(kitchenCourses.name, "Mains"));
  await submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "cold"), line(v, "beer")] }]);
  await onSecondBill(v, seat, [{ lineNo: 1 }], await revisionOf(seat.partyId), ALEX);
  const send = (pass: string) =>
    placeTableOrder({ ...deps, serving: () => true }, pass, {
      ...body,
      submissionId: randomUUID(),
    });
  const first = await send(visit.pass);
  const second = await send(other.pass);
  if (!("lineIds" in first) || !("lineIds" in second))
    throw new Error(JSON.stringify({ first, second }));
  expect(second.table.bill?.courses.flatMap((c) => c.dishes)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ lineId: first.lineIds[0], mine: false, state: "held" }),
      expect.objectContaining({ lineId: second.lineIds[0], mine: true, state: "held" }),
    ]),
  );
});

async function guestApp(limit = false) {
  const log = vi.fn();
  const fixture = await orderFixture();
  const { v, deps, visit } = fixture;
  const view = createPublicMenuView(
    db,
    "en",
    {
      zoneId: v.zoneId,
      now: deps.now,
      tables: { ring, annotators: [] },
      payment: { invoiceEmailAvailable: async () => true },
      collection: { ring },
    },
    limit ? { ...v.cfg, simplifiedInvoiceLimit: decimal("30.00") } : v.cfg,
  );
  onTestFinished(() => view.close());
  const origin = "https://guest.example";
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    log,
    undefined,
    async () => origin,
  );
  const headers = (pass = visit.pass) => ({
    Origin: origin,
    Authorization: "Bearer " + pass,
    "Content-Type": "application/json",
  });
  return { ...fixture, app, headers, log };
}

async function listenGuest(app: ReturnType<typeof createCustomerMenuApp>) {
  const server = serve({ fetch: app.fetch, hostname: "127.0.0.1", port: 0 });
  onTestFinished(() => {
    server.close();
  });
  await new Promise<void>((resolve) => server.once("listening", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  return "http://127.0.0.1:" + address.port + "/_order/api/";
}

it("refuses a different bill and an ended visit before saving any phone order", async () => {
  const { app, v, seat, headers, body } = await guestApp();
  const url = await listenGuest(app);
  const other = await seated(v);
  const post = (path: string, billId: string) =>
    fetch(url + path, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ ...body, table: { bill: { billId }, party: null } }),
    });
  for (const path of ["check", "orders"]) {
    const wrong = await post(path, other.tabId);
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).error.params.field).toBe("billId");
  }
  const command = await billCommand(seat.partyId);
  await inTx((tx) => finishTable(tx, { ...command, partyId: seat.partyId }));
  const next = await inTx((tx) =>
    seatTable(tx, v.cfg, { tableId: seat.tableId, guestCount: 2, operatorId: ALEX }),
  );
  for (const path of ["check", "orders"]) {
    expect((await post(path, next.tabId)).status).toBe(400);
    const ended = await post(path, seat.tabId);
    expect(ended.status).toBe(409);
    expect((await ended.json()).error.code).toBe("bill.closed");
  }
  expect(await db.select().from(orderGroups)).toHaveLength(0);
  const fresh = await scan(seat.tableId);
  const checked = await fetch(url + "check", {
    method: "POST",
    headers: headers(fresh.pass),
    body: JSON.stringify({ ...body, table: { bill: { billId: next.tabId }, party: null } }),
  });
  expect(checked.status).toBe(200);
});

it("replays a committed order after losing the HTTP reply without dispatching twice", async () => {
  const { app, body, headers, seat } = await guestApp();
  await setPhonePaymentForTest(db, true, ring);
  const url = (await listenGuest(app)) + "orders";
  const send = () => fetch(url, { method: "POST", headers: headers(), body: JSON.stringify(body) });
  let captured = "";
  const loseReply = async () => {
    const reply = await send();
    expect(reply.status).toBe(200);
    expect(reply.headers.get("cache-control")).toBe("no-store");
    captured = await reply.text();
    throw new Error("Reply lost");
  };
  await expect(loseReply()).rejects.toThrow("Reply lost");
  expect(await db.select().from(orderGroups)).toHaveLength(1);
  const retry = await send();
  expect(retry.status).toBe(200);
  expect(await retry.text()).toBe(captured);
  const { lineIds, table } = JSON.parse(captured);
  expect(table.phonePayment).toBe(true);
  expect(lineIds).toHaveLength(1);
  expect(await firedTicketLineIds(seat.partyId)).toEqual(lineIds);
  for (const rows of [parties, workingOrders, orderGroups])
    expect(await db.select().from(rows)).toHaveLength(1);
});

it("keeps each phone’s price checks separate from sends and reads", async () => {
  const { app, body, headers, seat } = await guestApp();
  const url = await listenGuest(app);
  const other = await scan(seat.tableId);
  const read = (pass?: string) => fetch(url + "table", { headers: headers(pass) });
  const post = (path: string, pass?: string) =>
    fetch(url + path, {
      method: "POST",
      headers: headers(pass),
      body: JSON.stringify(pass === other.pass ? { ...body, submissionId: randomUUID() } : body),
    });
  expect((await post("check", "bad")).status).toBe(401);
  for (let i = 0; i < 20; i++) expect((await post("check")).status).toBe(200);
  expect(await db.select().from(orderGroups)).toHaveLength(0);
  expect((await post("orders")).status).toBe(200);
  for (let i = 20; i < 60; i++) expect((await post("check")).status).toBe(200);
  expect((await post("check")).status).toBe(429);
  for (let i = 1; i < 20; i++) expect((await post("orders")).status).toBe(200);
  const limited = await post("orders");
  expect(limited.status).toBe(429);
  expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
  expect(await db.select().from(orderGroups)).toHaveLength(1);
  for (let i = 0; i < 30; i++) expect((await read()).status).toBe(200);
  expect((await read()).status).toBe(429);
  expect((await read(other.pass)).status).toBe(200);
  expect((await post("check", other.pass)).status).toBe(200);
  expect((await post("orders", other.pass)).status).toBe(200);
});

it("keeps a later phone at the same party while a paid dish is due and lets both order on a staff bill", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  await submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "steak")] }]);
  await db
    .update(workingOrders)
    .set({ status: "settled", settledAt: at.toISOString() })
    .where(eq(workingOrders.id, seat.tabId));
  const later = await scan(seat.tableId);
  expect(later.partyId).toBe(seat.partyId);
  const send = (pass: string, billId: string) =>
    placeTableOrder({ ...deps, serving: () => true }, pass, {
      ...body,
      submissionId: randomUUID(),
      table: { ...body.table, bill: { billId } },
    });
  expect(await send(visit.pass, seat.tabId)).toMatchObject({
    status: 409,
    error: { code: "bill.closed" },
  });
  const expectedPartyRevision = await revisionOf(seat.partyId);
  const { billId } = await inTx((tx) =>
    createPartyBill(tx, v.cfg, seat.partyId, { expectedPartyRevision }),
  );
  for (const phone of [visit, later])
    expect(await send(phone.pass, billId)).toMatchObject({ table: { bill: { billId } } });
  expect(await db.select().from(parties)).toHaveLength(1);
});

it("refuses a stale waiter send after a phone order and accepts the same dishes on refresh", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  const revision = await revisionOf(seat.partyId);
  const submissionId = randomUUID();
  const send = (expected?: number) =>
    submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "beer")] }], {
      submissionId,
      ...(expected !== undefined && { revision: expected }),
    });
  expect(await placeTableOrder({ ...deps, serving: () => true }, visit.pass, body)).toHaveProperty(
    "lineIds",
  );
  await expectRefusedWithNothingWritten(v, seat.partyId, () => send(revision), {
    code: "party.out_of_date",
  });
  await send();
  expect(await firedTicketLineIds(seat.partyId)).toHaveLength(2);
});

it("updates the kitchen for a dish already sent when the next round adds an allergy", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  const menuVersionId = await inTx(async (tx) => {
    await updateProduct(tx, v.productId.steak, { allergens: { milk: {} } });
    return publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
  });
  await submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "steak")] }]);
  const before = await printed(v);
  expect(
    await placeTableOrder({ ...deps, serving: () => true }, visit.pass, {
      ...body,
      menuVersionId,
      table: {
        ...body.table,
        party: { guests: null, allergies: ["milk"] },
        warnings: [{ key: "a", allergens: ["milk"] }],
      },
    }),
  ).toHaveProperty("lineIds");
  const after = await printed(v);
  expect(after).toHaveLength(before.length + 2);
  const update = after
    .slice(before.length)
    .find((ticket) => ticket.includes(KITCHEN_ALLERGY_WORDS.en.changed));
  expect(update).toContain("Online 1: " + ALLERGEN_NAMES.milk.en.toUpperCase());
  expect(update).toContain("K-STEAK");
  expect(after.filter((ticket) => ticket.includes("Online 1"))).toHaveLength(2);
});

it("rejects a missing destination without telling a phone its signed pass is invalid", async () => {
  const { app, headers, body } = await guestApp();
  const basket = { ...body, table: undefined };
  for (const route of ["check", "orders"]) {
    const reply = await app.request("/_order/api/" + route, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(basket),
    });
    expect(reply.status).toBe(400);
    expect(await reply.json()).toMatchObject({ error: { code: "request.invalid" } });
  }
});

it("rejects a bad pass without waiting for a stalled table upload", async () => {
  const { app, headers } = await guestApp();
  const reply = await app.request("/_order/api/check", {
    method: "POST",
    headers: headers("a.b"),
    body: new ReadableStream(),
    duplex: "half",
  } as RequestInit);
  expect(reply.status).toBe(401);
});

it.each(["station", "limit"])(
  "refuses a table order at check and send for the same reason (%s)",
  async (what) => {
    const { app, headers, body, v, seat, log } = await guestApp(true);
    if (what === "station") await db.update(kitchenStations).set({ isDefault: false });
    else await submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "steak")] }]);
    const post = (route: string) =>
      app.request("/_order/api/" + route, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify(body),
      });
    for (const route of ["check", "orders"]) {
      const reply = await post(route);
      expect(reply.status).toBe(409);
      expect(await reply.json()).toEqual({
        error:
          what === "station"
            ? { code: "ordering.not_open", params: { state: "off", opensAt: null } }
            : { code: "bill.limit_reached", params: {} },
      });
    }
    if (what === "station") {
      expect(JSON.stringify(log.mock.calls)).toContain("station.no_default");
      expect(JSON.stringify(log.mock.calls)).not.toContain(headers().Authorization.slice(7));
    } else {
      await db
        .update(workingOrders)
        .set({
          invoiceType: "F1",
          recipientTaxId: "B12345674",
          recipientLegalName: "Customer SL",
          recipientAddress: "2 Main Street",
          recipientCountryCode: "ES",
        })
        .where(eq(workingOrders.id, seat.tabId));
      for (const route of ["check", "orders"]) expect((await post(route)).status).toBe(200);
    }
  },
);

it("refuses pay-first areas and a merged bill even when its replacement is open", async () => {
  const { seat, visit, body, deps, v } = await orderFixture();
  const send = () => placeTableOrder({ ...deps, serving: () => true }, visit.pass, body);
  await db.update(floorZones).set({ tablePayFirst: true });
  expect(await send()).toMatchObject({ status: 409, error: { code: "ordering.not_open" } });
  await db.update(floorZones).set({ tablePayFirst: false });
  const expectedPartyRevision = await revisionOf(seat.partyId);
  const { billId } = await inTx((tx) =>
    createPartyBill(tx, v.cfg, seat.partyId, { expectedPartyRevision }),
  );
  await db
    .update(workingOrders)
    .set({ status: "abandoned", mergedIntoBillId: billId })
    .where(eq(workingOrders.id, seat.tabId));
  expect(await send()).toMatchObject({
    status: 409,
    error: { code: "bill.closed", params: { billId: seat.tabId } },
  });
});

it("uses the first phone count when staff left it blank", async () => {
  const { seat, visit, body, deps } = await orderFixture();
  await db.update(parties).set({ guestCount: null });
  expect(
    await placeTableOrder({ ...deps, serving: () => true }, visit.pass, {
      ...body,
      table: { ...body.table, party: { guests: 3, allergies: [] } },
    }),
  ).toHaveProperty("lineIds");
  expect(await db.select().from(parties).where(eq(parties.id, seat.partyId))).toMatchObject([
    { guestCount: 3, allergyJobAt: null },
  ]);
});

it("asks the second phone to choose when both order again after paying", async () => {
  const { seat, visit, body, deps } = await orderFixture();
  const other = await scan(seat.tableId);
  await db
    .update(workingOrders)
    .set({ status: "settled", settledAt: at.toISOString() })
    .where(eq(workingOrders.id, seat.tabId));
  const replies = await Promise.all(
    [visit, other].map(({ pass }, index) =>
      placeTableOrder({ ...deps, serving: () => true }, pass, {
        ...body,
        submissionId: randomUUID(),
        table: { bill: { newBill: { name: index ? null : "  ", knownSeated: true } }, party: null },
      }),
    ),
  );
  expect(replies.filter((reply) => "lineIds" in reply)).toMatchObject([
    { table: { bill: { name: null } } },
  ]);
  expect(replies.find((reply) => "error" in reply)).toMatchObject({
    status: 409,
    error: { code: "table.seated" },
  });
});

it("hides the previous party and rechecks Finish when they order again", async () => {
  const { seat, visit, quoteFirst: start, body, deps } = await orderFixture();
  await db
    .update(workingOrders)
    .set({ status: "settled", settledAt: at.toISOString() })
    .where(eq(workingOrders.id, seat.tabId));
  await db
    .update(diningTables)
    .set({ callingAt: at.toISOString() })
    .where(eq(diningTables.id, seat.tableId));
  await db
    .update(parties)
    .set({ billRequestedAt: at.toISOString() })
    .where(eq(parties.id, seat.partyId));
  const fresh = await scan(seat.tableId);
  expect(fresh.partyId).toBeNull();
  const read = (pass: string) => inTx((tx) => tableSummary(ring)(tx, pass, at));
  expect(await read(visit.pass)).toMatchObject({ table: { call: "calling", billRequested: true } });
  const hidden = { bills: [], guests: null, askGuests: true, call: "none", billRequested: false };
  expect(await read(fresh.pass)).toMatchObject({
    table: { ...hidden, ordering: { state: "open" } },
  });
  expect(await checkTableOrder(deps, fresh.pass, start)).toMatchObject({ total: "22.00" });
  expect(
    await placeTableOrder({ ...deps, serving: () => true }, visit.pass, {
      ...body,
      submissionId: randomUUID(),
      table: { ...body.table, bill: { newBill: { knownSeated: true, name: null } } },
    }),
  ).toHaveProperty("lineIds");
  expect(await read(fresh.pass)).toMatchObject({
    table: { ...hidden, ordering: { state: "to_clear" } },
  });
  const refusal = { status: 409, error: { code: "table.not_open", params: { state: "to_clear" } } };
  expect(await checkTableOrder(deps, fresh.pass, start)).toMatchObject(refusal);
  expect(await placeTableOrder({ ...deps, serving: () => true }, fresh.pass, start)).toMatchObject(
    refusal,
  );
});

it("checks a booking on a hand-joined table again before quoting and sending", async () => {
  const { v, seat, quoteFirst: start, deps } = await orderFixture();
  const other = await inTx((tx) => createTable(tx, { label: "Door", zoneId: v.zoneId }));
  await db.insert(partyTables).values({ partyId: seat.partyId, tableId: other.id });
  await db
    .update(workingOrders)
    .set({ status: "settled", settledAt: at.toISOString() })
    .where(eq(workingOrders.id, seat.tabId));
  const { pass } = await scan(seat.tableId);
  const view = createPublicMenuView(
    db,
    "en",
    {
      zoneId: v.zoneId,
      now: deps.now,
      tables: { ring, annotators: enabledFloorAnnotators(ALL_MODULES) },
    },
    v.cfg,
  );
  onTestFinished(() => view.close());
  const order = view.ordering!;
  expect(await order.tableOrder!(pass, start)).toMatchObject({ total: "22.00" });
  await seedBooking(db, {
    tableId: other.id,
    ...(await bookingSlot(db, "2026-12-23", "13:25", bookingRoom)),
    partySize: 2,
    contactName: "Pat",
    createdBy: ALEX,
    status: "booked",
  });
  const ordering = { state: "booked_soon", bookedFor: "13:25" };
  const refusal = { status: 409, error: { code: "table.not_open", params: ordering } };
  expect.soft(await order.table!(pass)).toMatchObject({ table: { ordering } });
  expect.soft(await order.tableOrder!(pass, start)).toMatchObject(refusal);
  expect(await order.tableOrder!(pass, start, () => true)).toMatchObject(refusal);
});

it.each([false, true])(
  "seats one party and fires once across two scans and a retry (replacing %s)",
  async (replace) => {
    const { v, seat, visit, body, deps } = await orderFixture();
    body.menuVersionId = await inTx(async (tx) => {
      await updateProduct(tx, v.productId.steak, { allergens: { milk: {} } });
      return publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
    });
    const other = await inTx((tx) => createTable(tx, { label: "Door", zoneId: v.zoneId }));
    if (replace) {
      await inTx((tx) => setNeedsClearingInEveryDepartment(tx, true));
      await db.insert(partyTables).values({ partyId: seat.partyId, tableId: other.id });
      await db
        .update(workingOrders)
        .set({ status: "settled", settledAt: at.toISOString() })
        .where(eq(workingOrders.id, seat.tabId));
    }
    const first = await scan(other.id, new Date(at.getTime() - 1));
    const second = await scan(other.id, new Date(at.getTime() - 1));
    const see = (call?: "waiter") =>
      inTx((tx) => tableSummary(ring)(tx, first.pass, at, undefined, undefined, call));
    await see("waiter");
    expect.soft(await see()).toMatchObject({ table: { call: "calling" } });
    const send = (pass: string, submissionId: string) =>
      placeTableOrder({ ...deps, serving: () => true }, pass, {
        ...body,
        submissionId,
        table: {
          bill: { newBill: { name: null, knownSeated: false } },
          party: { guests: 2, allergies: ["milk"] },
          warnings: [{ key: "a", allergens: ["milk"] }],
        },
      });
    const attempts = [first, second].map(({ pass }) => ({ pass, id: randomUUID() }));
    const replies = await Promise.all(attempts.map(({ pass, id }) => send(pass, id)));
    expect.soft(await see()).toMatchObject({ table: { call: "calling" } });
    const winner = replies.findIndex((reply) => "state" in reply && reply.state === "waiting");
    expect(winner).toBeGreaterThanOrEqual(0);
    const { pass, id } = attempts[winner]!;
    expect(replies[winner]).toEqual({ state: "waiting", submissionId: id });
    expect(replies[1 - winner]).toMatchObject({ status: 409, error: { code: "table.waiting" } });
    expect(await send(pass, id)).toEqual(replies[winner]);
    expect((await scan(other.id)).partyId).toBeNull();
    expect(await db.select().from(workingOrderLines)).toEqual([]);
    expect(await printed(v)).toEqual([]);
    const held = await db.select().from(guestTableOrders);
    expect(held).toMatchObject([
      {
        submissionId: id,
        reason: "first",
        pending: {
          details: {
            guests: 2,
            allergies: ["milk"],
            lines: [{ name: "Steak", quantity: 1, allergens: { milk: {} } }],
          },
          visit: { phoneId: [first, second][winner]!.phoneId },
          body: { table: { party: { guests: 2, allergies: ["milk"] } } },
        },
      },
    ]);
    expect(JSON.stringify(held)).not.toContain(pass);
    const result = await accept(deps, other.id, id);
    expect(result).toMatchObject({
      table: { guests: 2, bills: [expect.anything()] },
      lineIds: [expect.any(String)],
    });
    if (!("lineIds" in result)) throw new Error("Order refused");
    expect(await send(pass, id)).toEqual(replies[winner]);
    const fresh = await scan(other.id);
    expect(await db.select().from(parties).where(eq(parties.id, fresh.partyId!))).toMatchObject([
      {
        openedBy: null,
        openedByCustomer: true,
        satDownAt: null,
        allergyJobAt: at.toISOString(),
        guestCount: 2,
      },
    ]);
    const bills = await db
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.partyId, fresh.partyId!));
    expect(bills).toMatchObject([{ source: "customer", deviceId: null }]);
    const history = (id: string) => inTx((tx) => readOrderDetail(tx, id, "all", false));
    expect((await history(bills[0]!.id)).party).toMatchObject({ openedByCustomer: true });
    expect(await firedTicketLineIds(fresh.partyId!)).toEqual(result.lineIds);
    const tickets = await printed(v);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toContain("Online 1: " + ALLERGEN_NAMES.milk.en.toUpperCase());
    if (replace) {
      expect(
        await db
          .select({ since: diningTables.needsClearingSince })
          .from(diningTables)
          .where(inArray(diningTables.id, [seat.tableId, other.id])),
      ).toEqual([{ since: null }, { since: null }]);
      expect((await history(seat.tabId)).party).toMatchObject({ closedAutomatically: true });
      expect((await scan(seat.tableId)).partyId).toBe(fresh.partyId);
      expect(await db.select().from(parties).where(eq(parties.id, seat.partyId))).toMatchObject([
        { state: "closed", closedBy: null },
      ]);
      expect(await inTx((tx) => tableSummary(ring)(tx, visit.pass, at))).toMatchObject({
        status: 410,
        error: "visit.ended",
      });
    }
  },
);

it.each(["station", "limit"])(
  "keeps a free table empty on a refused first order (%s)",
  async (reason) => {
    const { v, sendFirst: start, deps } = await orderFixture();
    const free = await inTx((tx) => createTable(tx, { label: "Door", zoneId: v.zoneId }));
    const { pass } = await scan(free.id);
    if (reason === "station") await db.update(kitchenStations).set({ isDefault: false });
    const config = {
      ...deps,
      cfg: { ...deps.cfg, simplifiedInvoiceLimit: decimal(reason === "limit" ? "20.00" : "30.00") },
    };
    const check = () => checkTableOrder(config, pass, start);
    const send = () => placeTableOrder({ ...config, serving: () => true }, pass, start);
    if (reason === "station") {
      await expect(check()).rejects.toMatchObject({ code: "station.no_default" });
      await expect(send()).rejects.toMatchObject({ code: "station.no_default" });
    } else {
      const refusal = { status: 409, error: { code: "bill.limit_reached" } };
      expect.soft(await check()).toMatchObject(refusal);
      expect(await send()).toMatchObject(refusal);
    }
    expect((await scan(free.id)).partyId).toBeNull();
  },
);

it.each(["served", "moved", "still waiting", "new bill", "joined", "join pending"])(
  "seats new guests after the last bill is %s without sharing their bill",
  async (reason) => {
    const { v, seat, visit, body, sendFirst: start, deps } = await orderFixture();
    await submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "flan", "2")] }]);
    const lineIds = await firedTicketLineIds(seat.partyId);
    const destination = await seated(v);
    if (reason === "moved") {
      await inTx(async (tx) =>
        moveBill(
          tx,
          v.cfg,
          seat.tabId,
          { tableId: destination.tableId },
          {
            ...(await billCommand(seat.partyId)),
            partyId: seat.partyId,
            otherPartyId: destination.partyId,
            expectedOtherPartyRevision: await revisionOf(destination.partyId),
          },
        ),
      );
    } else {
      await seedCashWithTip(db, seat.tabId, ALEX);
      await db
        .update(workingOrders)
        .set({ status: "settled", settledAt: at.toISOString() })
        .where(eq(workingOrders.id, seat.tabId));
      const waiting = await scan(seat.tableId);
      expect(waiting.partyId).toBe(seat.partyId);
      expect(
        await placeTableOrder({ ...deps, serving: () => true }, waiting.pass, start),
      ).toMatchObject({
        status: 400,
        error: { code: "request.invalid", params: { field: "table.bill" } },
      });
      await inTx((tx) => recordTableSettlement(tx, seat.tabId));
      if (reason === "joined") {
        await db
          .update(workingOrders)
          .set({ status: "abandoned" })
          .where(eq(workingOrders.id, destination.tabId));
      }
      if (reason === "join pending") {
        const { pass } = await scan(seat.tableId);
        const sent = await placeTableOrder({ ...deps, serving: () => true }, pass, start);
        expect(sent).toMatchObject({ state: "waiting" });
      }
      if (reason === "joined" || reason === "join pending") {
        const command = await billCommand(destination.partyId);
        const expectedOtherPartyRevision = await revisionOf(seat.partyId);
        await inTx((tx) =>
          joinTables(tx, v.cfg, destination.partyId, seat.tableId, {
            ...command,
            otherPartyId: seat.partyId,
            expectedOtherPartyRevision,
          }),
        );
        if (reason === "join pending") {
          expect(await accept(deps, seat.tableId, start.submissionId)).toMatchObject({
            table: { bill: { billId: destination.tabId, total: "22.00" } },
          });
          return;
        }
        const fresh = await scan(seat.tableId);
        expect(fresh.partyId).toBe(destination.partyId);
        expect(
          await placeTableOrder({ ...deps, serving: () => true }, fresh.pass, start),
        ).toMatchObject({ state: "waiting" });
        return;
      }
      if (reason === "still waiting" || reason === "new bill") {
        const fresh = await scan(seat.tableId);
        expect.soft(await inTx((tx) => tableSummary(ring)(tx, fresh.pass, at))).toMatchObject({
          table: { bills: [], guests: 4, askGuests: true },
        });
        expect(
          await placeTableOrder({ ...deps, serving: () => true }, fresh.pass, {
            ...body,
            table: { bill: { newBill: { name: null, knownSeated: true } }, party: null },
          }),
        ).toMatchObject({ status: 409, error: { code: "table.guests_needed" } });
        await db
          .update(parties)
          .set({ guestCount: null, ...unanswered })
          .where(eq(parties.id, seat.partyId));
        const late = await scan(seat.tableId);
        const other = await scan(seat.tableId);
        expect(await inTx((tx) => tableSummary(ring)(tx, late.pass, at))).toMatchObject({
          table: { bills: [], guests: null, askGuests: true },
        });
        expect(await checkTableOrder(deps, late.pass, start)).toMatchObject({ total: "22.00" });
        const send = (pass: string, submissionId = randomUUID()) =>
          placeTableOrder({ ...deps, serving: () => true }, pass, { ...start, submissionId });
        const id = randomUUID();
        expect(await send(late.pass, id)).toMatchObject({ state: "waiting", submissionId: id });
        expect(await inTx((tx) => tableGuestOrders(tx, at))).toMatchObject([
          { reasons: ["paid_table"] },
        ]);
        expect(await inTx((tx) => tableSummary(ring)(tx, other.pass, at))).toMatchObject({
          table: { bills: [] },
        });
        if (reason === "new bill") {
          const expectedPartyRevision = await revisionOf(seat.partyId);
          const { billId } = await inTx((tx) =>
            createPartyBill(tx, v.cfg, seat.partyId, { expectedPartyRevision }),
          );
          expect(await accept(deps, seat.tableId, id)).toMatchObject({
            table: { bill: { billId, total: "22.00" }, bills: [{ billId }] },
          });
          return;
        }
        expect(await accept(deps, seat.tableId, id)).toMatchObject({
          table: { bills: [{ name: null }] },
        });
        expect(await send(other.pass)).toMatchObject({
          status: 409,
          error: { code: "table.seated" },
        });
        return;
      }
      await inTx(async (tx) =>
        markServed(
          tx,
          v.cfg,
          seat.partyId,
          lineIds.map((lineId) => ({ lineId, quantity: "1" })),
          {
            ...(await billCommand(seat.partyId)),
            submissionId: randomUUID(),
          },
        ),
      );
    }
    const fresh = await scan(seat.tableId);
    expect(fresh.partyId).toBeNull();
    expect(
      await placeTableOrder({ ...deps, serving: () => true }, fresh.pass, start),
    ).toMatchObject({ state: "waiting" });
    expect(await accept(deps, seat.tableId, start.submissionId)).toHaveProperty("lineIds");
    const read = (billId?: string) =>
      inTx((tx) => resolveVisit(tx, ring, visit.pass, at.getTime(), billId));
    expect(await read()).toMatchObject({ status: 410, error: "visit.ended" });
    expect(
      await placeTableOrder({ ...deps, serving: () => true }, visit.pass, {
        ...body,
        submissionId: randomUUID(),
        table: { ...body.table, bill: { newBill: { knownSeated: true, name: null } } },
      }),
    ).toMatchObject({ status: 410, error: { code: "visit.ended" } });
    if (reason === "moved") {
      expect(await read(seat.tabId)).toMatchObject({
        partyId: destination.partyId,
        movedAlone: true,
        bills: [{ billId: seat.tabId }],
      });
    } else {
      expect(
        await db.select().from(workingOrders).where(eq(workingOrders.id, seat.tabId)),
      ).toMatchObject([{ collectedAt: expect.any(String) }]);
    }
  },
);

it.each(["taken off", "inactive", "moving", "new layout"])(
  "checks today's floor before seating a new party (%s)",
  async (state) => {
    const { v, sendFirst: start, deps } = await orderFixture();
    const zoneId = v.zoneId;
    const { id } = await inTx((tx) => createTable(tx, { label: "Free", zoneId }));
    const { pass } = await scan(id);
    if (state === "new layout") {
      const { setId } = await inTx((tx) => defaultLayout(tx, zoneId));
      await db.insert(floorPlans).values({ zoneId, setId, savedAt: at.toISOString() });
    } else {
      if (state === "moving") {
        await db
          .update(diningTables)
          .set({
            todayX: 1,
            todayY: 2,
            todayWidth: 60,
            todayHeight: 60,
            todayShape: "rect",
            todayRotation: 0,
          })
          .where(eq(diningTables.id, id));
        await db
          .insert(floorResetTables)
          .values({ zoneId, tableId: id, label: "Free", readyToMove: true });
      } else
        await db
          .update(diningTables)
          .set(state === "inactive" ? { onFloor: false } : { takenOff: true })
          .where(eq(diningTables.id, id));
      expect
        .soft(await checkTableOrder(deps, pass, start))
        .toMatchObject({ status: 409, error: { code: "table.not_open" } });
    }
    const result = await placeTableOrder({ ...deps, serving: () => true }, pass, start);
    expect(result).toMatchObject(
      state === "new layout"
        ? { status: 410, error: { code: "visit.ended" } }
        : { status: 409, error: { code: "table.not_open", params: { state: "menu_only" } } },
    );
    expect(await db.select().from(partyTables).where(eq(partyTables.tableId, id))).toEqual([]);
  },
);

it("does not register venue-wide table approval limits", () => {
  expect(ALL_MODULES.flatMap((m) => m.settings ?? []).map((d) => d.module)).not.toContain(
    "table_approval",
  );
});

it("checks first orders and only crosses a seated table's limits above the last dish or cent", async () => {
  const { v, visit, body, deps } = await orderFixture();
  const free = await inTx((tx) => createTable(tx, { label: "Free", zoneId: v.zoneId }));
  const { pass } = await scan(free.id);
  await inTx(async (tx) => {
    const first = await quoteTableOrder(
      tx,
      deps,
      pass,
      {
        ...body,
        table: {
          bill: { newBill: { name: null, knownSeated: false } },
          party: { guests: 2, allergies: [] },
        },
      },
      true,
    );
    expect(await tableApproval(tx, first, { dishes: 0, cents: 0 })).toMatchObject({
      reason: "first",
    });
    const order = await quoteTableOrder(
      tx,
      deps,
      visit.pass,
      {
        ...body,
        dishes: [{ ...body.dishes[0], quantity: 2 }],
        expectedTotal: "44.00",
      },
      true,
    );
    const decide = (dishes: number, cents: number) => tableApproval(tx, order, { dishes, cents });
    expect(await decide(38, 35600)).toEqual({ dishes: 2, cents: 4400, reason: null, reasons: [] });
    expect((await decide(39, 0)).reason).toBe("dishes");
    expect((await decide(0, 35601)).reason).toBe("cents");
    const [other] = await tx
      .insert(departments)
      .values({
        name: "Garden",
        tradingName: "Garden",
        approvalDishes: 2,
        approvalCents: 4400,
      })
      .returning();
    const garden = await seedZone(tx, { name: "Patio", departmentId: other!.id });
    const gardenOrder = { ...order, header: { ...order.header, place: garden.id } };
    expect((await tableApproval(tx, gardenOrder, { dishes: 0, cents: 1 })).reason).toBe("cents");
    expect((await decide(0, 1)).reason).toBeNull();
    await tx.update(departments).set({ approvalDishes: 2, approvalCents: 4400 });
    expect((await decide(0, 0)).reason).toBeNull();
    expect((await decide(1, 0)).reason).toBe("dishes");
    expect((await decide(0, 1)).reason).toBe("cents");
  });
});

it.each([
  [true, null, true],
  [true, false, false],
  [false, true, true],
] as const)(
  "checks a seated order with department Every %s and zone override %s",
  async (department, zone, waits) => {
    const { v, seat, visit, body, deps } = await orderFixture();
    await db.update(departments).set({ approveEveryOrder: department });
    await db.update(floorZones).set({ approveEveryOrder: zone }).where(eq(floorZones.id, v.zoneId));
    const result = await placeTableOrder({ ...deps, serving: () => true }, visit.pass, body);
    if (waits) expect(result).toEqual({ state: "waiting", submissionId: body.submissionId });
    else expect(result).toHaveProperty("lineIds");
    expect(await firedTicketLineIds(seat.partyId)).toHaveLength(waits ? 0 : 1);
  },
);

it("counts a retried send once across joined tables and drops it at ten minutes", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  const other = await inTx((tx) => createTable(tx, { label: "Door", zoneId: v.zoneId }));
  const send = () => placeTableOrder({ ...deps, serving: () => true }, visit.pass, body);
  const [sent, retry] = await Promise.all([send(), send()]);
  expect(sent).toHaveProperty("lineIds");
  expect(retry).toEqual(sent);
  const totals = (elapsed: number) =>
    inTx(async (tx) => recentTableOrders(tx, other.id, new Date(at.getTime() + elapsed)));
  expect(await totals(0)).toEqual({ dishes: 0, cents: 0 });
  await db.insert(partyTables).values({ partyId: seat.partyId, tableId: other.id });
  expect(await totals(599999)).toEqual({ dishes: 1, cents: 2200 });
  expect(await totals(600000)).toEqual({ dishes: 0, cents: 0 });
});

it("holds the second concurrent phone order when their combined price exceeds the limit", async () => {
  const { seat, visit, body, deps } = await orderFixture();
  const other = await scan(seat.tableId);
  await limitToOneSteak();
  const replies = await Promise.all(
    [visit, other].map(({ pass }) =>
      placeTableOrder({ ...deps, serving: () => true }, pass, {
        ...body,
        submissionId: randomUUID(),
      }),
    ),
  );
  expect(replies).toContainEqual({ state: "waiting", submissionId: expect.any(String) });
  expect(await firedTicketLineIds(seat.partyId)).toHaveLength(1);
  const totals = () => inTx(async (tx) => recentTableOrders(tx, seat.tableId, at));
  expect(await totals()).toEqual({ dishes: 1, cents: 2200 });
  const pending = replies.find((reply) => "state" in reply)!;
  await Promise.all([1, 2].map(() => accept(deps, seat.tableId, pending.submissionId)));
  expect(await firedTicketLineIds(seat.partyId)).toHaveLength(2);
  expect(await totals()).toEqual({ dishes: 2, cents: 4400 });
});

it.each(["visit.ended", "order.changed"])(
  "closes a waiting order after %s at acceptance",
  async (code) => {
    const { v, seat, visit, body, deps } = await orderFixture();
    await db.update(departments).set({ approvalCents: 2199 });
    const send = () => placeTableOrder({ ...deps, serving: () => true }, visit.pass, body);
    expect(await send()).toHaveProperty("state", "waiting");
    if (code === "order.changed") {
      body.menuVersionId = await inTx(async (tx) => {
        await updateProduct(tx, v.productId.steak, { allergens: { milk: {} } });
        return publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
      });
    }
    const now = () => (code === "visit.ended" ? new Date(visit.endsAt) : at);
    expect(await accept({ ...deps, now }, seat.tableId, body.submissionId)).toMatchObject({
      error: { code },
    });
    expect(await db.select().from(guestTableOrders)).toMatchObject([
      { pending: null, reason: code, sentAt: null },
    ]);
    expect(await accept({ ...deps, now }, seat.tableId, body.submissionId)).toMatchObject({
      error: { code: "order.not_waiting" },
    });
    expect(await firedTicketLineIds(seat.partyId)).toEqual([]);
    const fresh = await scan(seat.tableId, now());
    expect(
      await placeTableOrder({ ...deps, now, serving: () => true }, fresh.pass, {
        ...body,
        submissionId: randomUUID(),
      }),
    ).toHaveProperty("state", "waiting");
  },
);

async function waitingFirstOrder(
  payFirst = false,
  fixture = orderFixture(),
  allergies: string[] = [],
) {
  const { v, body, deps: base } = await fixture;
  const deps = { ...base, payFirstAvailable: async () => payFirst };
  if (payFirst) await db.update(floorZones).set({ tablePayFirst: true });
  const table = await inTx((tx) => createTable(tx, { label: "Garden", zoneId: v.zoneId }));
  const visit = await scan(table.id);
  const send = (pass: string, submissionId: string, now = deps.now) =>
    placeTableOrder({ ...deps, now, serving: () => true }, pass, {
      ...body,
      submissionId,
      table: {
        bill: { newBill: { name: null, knownSeated: false } },
        party: { guests: 2, allergies },
      },
    });
  const id = body.submissionId;
  expect(await send(visit.pass, id)).toEqual({ state: "waiting", submissionId: id });
  return { deps, id, visit, send, table, v, body };
}

it("keeps an unattended approval until the visit ends without a provider", async () => {
  const { deps, table, id, v, visit } = await waitingFirstOrder(true);
  expect(await accept(deps, table.id, id)).toHaveProperty("state", "pay");
  const order = () =>
    db.select().from(guestTableOrders).where(eq(guestTableOrders.submissionId, id)).get();
  const approval = (await order())!;
  const partyId = approval.pending!.partyId!;
  const bill = () => seatFor(partyId);
  for (const payment of ["pending", "received"]) {
    const billId = await inTx((tx) =>
      insertPartyBill(tx, { ...v.cfg, origin: { source: "customer", deviceId: null } }, partyId),
    );
    await inTx((tx) =>
      placeGuestGroups(
        tx,
        v.cfg,
        partyId,
        billId,
        approval.phoneId,
        [{ release: "fire", lines: [line(v, "steak")] }],
        "pay-and-send",
      ),
    );
    const submissionId = randomUUID();
    await db.insert(guestTableOrders).values({ ...approval, submissionId, acceptedBillId: billId });
    if (payment === "pending") await seedPendingCardPayment(db, billId);
    else await seedCashWithTip(db, billId, ALEX);
    await withdrawTableOrder(deps, visit.pass, submissionId, true);
  }
  expect(await firedTicketLineIds(partyId)).toEqual([]);
  const before = await revisionOf(partyId);
  await inTx((tx) => tableGuestOrders(tx, new Date(at.getTime() + 660000)));
  expect(await order()).toMatchObject({ pending: approval.pending, sentAt: null });
  expect(await bill()).toMatchObject({ status: "open" });
  expect(await revisionOf(partyId)).toBe(before);
  const rows = await db.select().from(guestTableOrders);
  expect(rows.filter((row) => row.pending && row.acceptedBillId)).toHaveLength(2);
  expect(
    await inTx(async (tx) => recentTableOrders(tx, table.id, new Date(at.getTime() + 600000))),
  ).toEqual({ dishes: 2, cents: 4400 });
  await inTx((tx) => tableGuestOrders(tx, new Date(visit.endsAt)));
  await inTx((tx) => tableCodes(tx, ring, new Set([table.id])));
  expect(await inTx(async (tx) => recentTableOrders(tx, table.id, new Date(visit.endsAt)))).toEqual(
    { dishes: 2, cents: 4400 },
  );
});

it("retires the unused seating bill when a new table code ends an approval before checkout", async () => {
  const { deps, table, id } = await waitingFirstOrder(true);
  expect(await accept(deps, table.id, id)).toHaveProperty("state", "pay");
  await inTx((tx) => tableCodes(tx, ring, new Set([table.id])));
  expect(await db.select().from(guestTableOrders)).toMatchObject([
    { pending: null, reason: "visit.ended" },
  ]);
  expect(
    await db.select().from(workingOrders).where(eq(workingOrders.source, "customer")),
  ).toMatchObject([{ status: "abandoned" }]);
});

it("withdraws an approved order only when the sender changes it from the current Pay page", async () => {
  const fixture = guestApp();
  const { deps, table, id, visit, send } = await waitingFirstOrder(true, fixture);
  const { app, headers } = await fixture;
  const pay = await accept(deps, table.id, id);
  expect(pay).toMatchObject({ state: "pay" });
  const change = (pass: string, approved?: boolean) =>
    app.request("/_order/api/orders/" + id + "/withdraw", {
      body: JSON.stringify({ approved }),
      method: "POST",
      headers: headers(pass),
    });
  const other = await scan(table.id);
  expect((await change(other.pass, true)).status).toBe(401);
  expect(await (await change(visit.pass)).json()).toEqual(pay);
  const withdrawn = { state: "withdrawn", submissionId: id };
  expect(await (await change(visit.pass, true)).json()).toEqual(withdrawn);
  expect(await tableOrderStatus(deps, visit.pass, id)).toEqual(withdrawn);
  expect(
    await db.select().from(workingOrders).where(eq(workingOrders.partyId, other.partyId!)),
  ).toMatchObject([{ status: "abandoned" }]);
  expect(await send(visit.pass, randomUUID())).toHaveProperty("state", "pay");
});

const limitToOneSteak = () => db.update(departments).set({ approvalCents: 4399 });

const seatFor = (partyId: string) =>
  db
    .select()
    .from(workingOrders)
    .where(eq(workingOrders.partyId, partyId))
    .orderBy(workingOrders.billNumber)
    .get();

it("keeps the seating bill for another phone awaiting approval", async () => {
  const { deps, table, id, visit, body } = await waitingFirstOrder(true);
  await accept(deps, table.id, id);
  const other = await scan(table.id);
  body.table.bill.billId = (await seatFor(other.partyId!))!.id;
  body.submissionId = randomUUID();
  await limitToOneSteak();
  const ready = { ...deps, serving: () => true };
  expect(await placeTableOrder(ready, other.pass, body)).toHaveProperty("state", "waiting");
  await withdrawTableOrder(deps, visit.pass, id, true);
  expect(await accept(deps, table.id, body.submissionId)).toHaveProperty("state", "pay");
});

it("refuses a free pay-first basket", async () => {
  const { v, body, deps, visit } = await orderFixture();
  await db.update(floorZones).set({ tablePayFirst: true });
  const steak = eq(menuItems.id, v.offer("steak"));
  await db.update(menuItems).set({ grossPrice: 0 }).where(steak);
  body.menuVersionId = await inTx(async (tx) =>
    publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!),
  );
  body.expectedTotal = "0.00";
  const ready = { ...deps, payFirstAvailable: async () => true };
  const check = await checkTableOrder(ready, visit.pass, body);
  expect(check).toMatchObject({ error: { code: "request.invalid", params: { field: "dishes" } } });
});

it("offers direct Pay once for a seated round and holds its dishes out of the kitchen", async () => {
  const { deps, body, visit, seat } = await orderFixture();
  await db.update(floorZones).set({ tablePayFirst: true });
  const ready = { ...deps, payFirstAvailable: async () => true, serving: () => true };
  const submit = () => placeTableOrder(ready, visit.pass, body);
  const pay = { state: "pay", submissionId: body.submissionId };
  expect(await inTx((tx) => tableSummary(ring)(tx, visit.pass, at))).toMatchObject({
    table: { tips: null },
  });
  expect(await submit()).toEqual(pay);
  expect(await submit()).toEqual(pay);
  expect(await tableOrderStatus(ready, visit.pass, body.submissionId)).toEqual(pay);
  expect(await db.select().from(workingOrderLines)).toEqual([]);
  expect(await inTx((tx) => reserveApprovedOrder(tx, ready, visit.pass, body.submissionId))).toBe(
    seat.tabId,
  );
  expect(await db.select().from(workingOrderLines)).toHaveLength(1);
  expect(await firedTicketLineIds(seat.partyId)).toEqual([]);
});

it("keeps a named staff bill open during phone checkout", async () => {
  const { deps, body, visit, seat } = await orderFixture();
  await db.update(floorZones).set({ tablePayFirst: true });
  await inTx((tx) => VENUE_SERVICE.setBillName(tx, seat.tabId, "Sam"));
  const ready = { ...deps, payFirstAvailable: async () => true, serving: () => true };
  expect(await placeTableOrder(ready, visit.pass, body)).toHaveProperty("state", "pay");
  const reserved = await inTx((tx) =>
    reserveApprovedOrder(tx, ready, visit.pass, body.submissionId),
  );
  expect(reserved).not.toBe(seat.tabId);
  expect(await seatFor(seat.partyId)).toMatchObject({ status: "open", billName: "Sam" });
});

it("requires review when two phones together exceed the limit before either starts checkout", async () => {
  const { deps, body, visit, seat } = await orderFixture();
  await db.update(floorZones).set({ tablePayFirst: true });
  await limitToOneSteak();
  const ready = { ...deps, payFirstAvailable: async () => true, serving: () => true };
  const other = await scan(seat.tableId);
  const check = () => checkTableOrder(ready, other.pass, body);
  expect(await check()).toHaveProperty("needsWaiter", false);
  expect(await placeTableOrder(ready, visit.pass, body)).toHaveProperty("state", "pay");
  expect(await check()).toHaveProperty("needsWaiter", true);
  expect(
    await placeTableOrder(ready, other.pass, { ...body, submissionId: randomUUID() }),
  ).toHaveProperty("state", "waiting");
});

async function approvedCheckout(
  expired = false,
  mixed:
    boolean | "weight" | "free" | "separate" | "chosen" | "automatic" | "third" | "cheap" = false,
  sides = false,
  allergies: string[] = [],
) {
  vi.useFakeTimers({ toFake: ["Date"], now: at });
  onTestFinished(() => void vi.useRealTimers());
  await FakeFiscalBackend.install(db);
  const {
    deps,
    id,
    visit,
    table,
    v,
    body: basket,
  } = await waitingFirstOrder(
    true,
    orderFixture().then(async (fixture) => {
      const { body, v } = fixture;
      await seedVenueSettings(db, { contentLanguages: ["es", "en"], defaultContentLanguage: "es" });
      if (mixed === "weight") {
        body.menuVersionId = await publishFishByWeight(v);
        Object.assign(body.dishes[0]!, { menuItemId: v.offer("fish"), quantity: 0.2 });
        body.expectedTotal = "3.60";
      } else if (mixed === true || mixed === "free") {
        body.menuVersionId = await inTx(async (tx) => {
          if (mixed === "free")
            await tx
              .update(menuItems)
              .set({ grossPrice: 0 })
              .where(eq(menuItems.id, v.offer("cold")));
          await updateProduct(tx, v.productId.steak, {
            customerName: { es: "Grilled sirloin", en: "Sirloin steak" },
          });
          return publishWorkingMenu(
            tx,
            (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!,
          );
        });
        body.dishes.push({ ...body.dishes[0]!, key: "b", menuItemId: v.offer("cold") });
        body.expectedTotal = mixed === "free" ? "22.00" : "30.00";
      } else if (mixed) {
        body.dishes.push({ ...body.dishes[0]!, key: "b", menuItemId: v.offer("cold") });
        body.menuVersionId = await inTx(async (tx) => {
          const full = (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!;
          const { id: menuId } = await createMenu(tx, {
            kind: "set_menu",
            name: "Lunch",
            setPrice: mixed === "separate" ? "40.00" : mixed === "cheap" ? "20.00" : "25.00",
          });
          await addSetMenuDishes(
            tx,
            menuId,
            [
              v.productId.cold,
              v.productId.steak,
              ...(mixed === "third" ? [v.productId.fish] : []),
            ].map((productId) => ({
              productId,
              excludedVariantIds: [],
            })),
          );
          await addMember(tx, await requireMenuRoot(tx, full), { kind: "set_menu", menuId });
          if (mixed === "chosen" || mixed === "separate") {
            const dish = body.dishes[0]!;
            const items = await tx.select().from(menuItems).where(eq(menuItems.menuId, menuId));
            const picks = items.map(({ id }) => ({
              menuItemId: id,
              variantId: null,
              options: [],
              extras: [],
            }));
            Object.assign(body, {
              dishes: [{ key: "lunch", kind: "set_menu", setMenuId: menuId, picks }],
            });
            if (sides) {
              for (const key of ["fish", "flan"] as const)
                body.dishes.push({ ...dish, key, menuItemId: v.offer(key) });
              body.expectedTotal = "48.00";
            }
          }
          return publishWorkingMenu(tx, full);
        });
        if (mixed === "third")
          body.dishes.push({ ...body.dishes[0]!, key: "c", menuItemId: v.offer("fish") });
        if (sides) return fixture;
        body.expectedTotal =
          mixed === "third"
            ? "43.00"
            : mixed === "separate"
              ? "30.00"
              : mixed === "cheap"
                ? "20.00"
                : "25.00";
      }
      return fixture;
    }),
    allergies,
  );
  await accept(deps, table.id, id);
  await db
    .insert(invoiceSeries)
    .values({ nodeId: deps.cfg.nodeId, code: "A", purpose: "standard" });
  await setPhonePaymentForTest(db, true, ring);
  await setTipsForTest(db, true);
  const page = {
    state: "pending" as const,
    checkoutId: randomUUID(),
    declined: false,
    url: "https://example.org/pay",
  };
  const initiate = vi.fn(async () => page);
  const paymentDeps = {
    db,
    cfg: deps.cfg,
    admission: testTradingAdmission(),
    backend: new FakeFiscalBackend(db),
    clock: clockAt(at.getTime()),
    invoiceEmailAvailable: async () => true,
  };
  const provider = {
    provider: "sumup" as const,
    initiate,
    lookup: async () =>
      expired ? { state: "expired" as const, checkoutId: page.checkoutId } : page,
    cancel: async () => "cancelled" as const,
  };
  await inTx((tx) => paymentDeps.backend.registerNode(tx, deps.cfg.nodeId));
  const write = collectionPaymentWriter(paymentDeps, ring, provider);
  const firstRef = randomUUID();
  const recover = (externalRef = firstRef) =>
    settlePendingBillPayments({
      ...paymentDeps,
      onlineProvider: async () => ({
        ...provider,
        lookup: async () => ({ state: "paid" as const, checkoutId: page.checkoutId, externalRef }),
      }),
    });
  const submissionId = randomUUID();
  const pay = (pass: string, tip = "1.00", retry?: string, orderId = id) =>
    write(
      pass,
      {
        submissionId: retry ? randomUUID() : submissionId,
        table: {
          orderId,
          what: { kind: "everything" },
          toBill: retry ?? basket.expectedTotal,
          tip,
          receipt: { kind: "email", email: "guest@example.org", language: "en" },
        },
      },
      "https://example.org",
    );
  return { deps, id, visit, table, v, pay, initiate, recover, paymentDeps, provider, page, basket };
}

it.each([false, true])(
  "shows Paid on a returned Pay first receipt (manual: %s)",
  async (manual) => {
    const { deps, id, visit, pay, recover, paymentDeps, v } = await approvedCheckout();
    await pay(visit.pass);
    const order = (await db.select().from(guestTableOrders).get())!;
    const bill = order.acceptedBillId!;
    const partyId = order.pending!.partyId!;
    await inTx((tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    const source = await seedNode(db);
    const sale = randomUUID();
    const time = at.toISOString();
    const [series] = await db
      .insert(invoiceSeries)
      .values({ nodeId: source, code: "OLD" })
      .returning();
    db.run(sql`insert into handover_activations
    (operation_id,scenario,source_node_id,destination_node_id,evidence,person_id,activated_at)
    values (${randomUUID()},'emergency',${source},${deps.cfg.nodeId},'{}',${ALEX},${time})`);
    db.run(sql`insert into sales (id,source,node_id,series_id,invoice_number,issued_at,issued_offset_minutes,
    total,vat_breakdown,locale,invoice_locales,fiscal_backend,fiscal_state)
    values (${sale},'operator_script',${source},${series!.id},1,${time},60,${manual ? 2700 : 2200},'[]','es','["es"]','verifactu','recorded')`);
    db.run(
      sql`insert into returned_sale_bills (sale_id,working_order_id) values (${sale},${bill})`,
    );
    db.run(sql`insert into tenders (id,sale_id,method,amount,tip_amount,settled_at,bill_payment_id)
    select ${randomUUID()},${sale},'card',2300,100,${time},id from bill_payments where working_order_id=${bill}`);
    if (manual)
      db.run(sql`insert into tenders (id,sale_id,method,amount,tip_amount,settled_at)
      values (${randomUUID()},${sale},'cash',500,0,${time})`);
    await db.insert(saleSettlements).values({ saleId: sale, settledAt: time });
    await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
    expect(await recover()).toMatchObject({ received: 1, errors: [] });
    expect(await recover()).toMatchObject({ received: 0, errors: [] });
    if (manual) {
      const expectedRevision = db.get<{ n: number }>(
        sql`select revision as n from working_orders where id=${bill}`,
      )!.n;
      await inTx(async (tx) => {
        const expectedEdit = await readBillEditState(tx, bill);
        const request = {
          expectedEdit,
          expectedRevision,
          answer: "paid_on_old_box" as const,
          oldInvoiceNumber: null,
        };
        await answerCopiedBill(tx, paymentDeps, v.cfg, bill, request, ALEX);
      });
    }
    expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
      state: "paid",
      billId: bill,
    });
    expect(await db.select().from(workingOrders).where(eq(workingOrders.id, bill))).toMatchObject([
      { status: "abandoned", partyId },
    ]);
    expect(await db.select().from(incidents)).toMatchObject([
      ...(manual ? [{ code: "handover.payment_difference" }] : []),
      {
        code: "route.dish_not_sent",
        params: { paidOnOldBox: true, dishes: "Steak", workingOrderId: bill },
      },
    ]);
    expect(await ticketsOf(partyId)).toEqual([]);
    expect(await db.select().from(invoiceDeliveries)).toEqual([]);
    expect(await db.select().from(sales)).toMatchObject([{ id: sale }]);
    expect(await db.select().from(payments)).toMatchObject([{ saleId: sale }]);
  },
);

for (const marking of ["restore", "emergency_switch"] as const) {
  it.each(["approved", "paying", "paid", ...(marking === "emergency_switch" ? ["expired"] : [])])(
    marking + " resolves a copied phone order (%s)",
    async (stage) => {
      const { deps, id, visit, pay, recover, paymentDeps, provider } = await approvedCheckout(
        stage === "expired",
      );
      if (stage !== "approved") await pay(visit.pass);
      const order = (await db.select().from(guestTableOrders).get())!;
      const partyId = order.pending!.partyId!;
      let paid = stage === "paid";
      if (paid) expect(await recover()).toMatchObject({ received: 1 });
      await inTx((tx) => leaveOpenBillsForStaffTx(tx, marking));
      if (stage === "paying")
        expect(await inTx((tx) => restoredCardIds(tx, order.acceptedBillId!))).toEqual([]);
      if (marking === "emergency_switch" && (stage === "paying" || stage === "expired")) {
        expect(await ticketsOf(partyId)).toEqual([]);
        expect(await db.select().from(sales)).toEqual([]);
        expect(
          await db.select().from(workingOrders).where(eq(workingOrders.id, order.acceptedBillId!)),
        ).toMatchObject([{ status: "open", beforeRestore: true }]);
      }
      if (marking === "emergency_switch" && stage === "paying") {
        expect(await recover()).toMatchObject({ received: 1, errors: [] });
        expect(await recover()).toMatchObject({ received: 0, errors: [] });
        expect(await db.select().from(invoiceDeliveries)).toMatchObject([
          { medium: "email", status: "queued", recipient: "guest@example.org" },
        ]);
        expect(await db.select().from(sales)).toMatchObject([
          { workingOrderId: order.acceptedBillId, total: 2200 },
        ]);
        paid = true;
      }
      if (stage === "expired") {
        expect(
          await settlePendingBillPayments({ ...paymentDeps, onlineProvider: async () => provider }),
        ).toMatchObject({ failed: 1, errors: [] });
      }
      expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
        state: paid ? "sent" : "withdrawn",
      });
      if (!paid) {
        expect(
          await db.select().from(workingOrders).where(eq(workingOrders.partyId, partyId)),
        ).toMatchObject([{ status: "abandoned" }]);
        expect(await pay(visit.pass)).toMatchObject({ error: { code: "order.not_waiting" } });
        if (stage === "paying") {
          expect(await recover()).toMatchObject({
            received: 0,
            errors: [{ error: expect.stringContaining("bill.attestation_contradicted") }],
          });
          expect(
            await db
              .select()
              .from(incidents)
              .where(eq(incidents.code, "payment.bill_settle_failed")),
          ).toMatchObject([{ params: { workingOrderId: order.acceptedBillId } }]);
          expect(await db.select().from(payments)).toMatchObject([{ state: "captured" }]);
        }
      }
      expect(await ticketsOf(partyId)).toHaveLength(paid ? 1 : 0);
      expect(await db.select().from(sales)).toHaveLength(paid ? 1 : 0);
    },
  );
}

it.each([true, false])(
  "keeps the unpaid bill for staff after Cancel payment (guest Back first: %s)",
  async (back) => {
    const { visit, pay, paymentDeps, provider } = await approvedCheckout();
    await pay(visit.pass);
    const { workingOrderId, paymentRef, billPaymentId } = (await db.select().from(payments).get())!;
    if (back)
      expect(
        await refreshOnlinePayment(paymentDeps, undefined, workingOrderId, paymentRef, "back"),
      ).toBe("waiting");
    expect(await stopPhonePayment(paymentDeps, workingOrderId, billPaymentId!)).toBe("requested");
    expect(
      await settlePendingBillPayments({
        ...paymentDeps,
        clock: clockAt(at.getTime() + 1000),
        onlineProvider: async () => provider,
      }),
    ).toMatchObject({ failed: 1, errors: [] });
    const bill = await db
      .select()
      .from(workingOrders)
      .where(eq(workingOrders.id, workingOrderId))
      .get();
    expect(bill?.status).toBe("open");
    expect(await db.select().from(workingOrderLines)).toMatchObject([{ workingOrderId }]);
    expect(await ticketsOf(bill!.partyId!)).toEqual([]);
    expect(await db.select().from(sales)).toEqual([]);
  },
);

it.each(["Back", "visit end", "provider expiry"])(
  "releases the unpaid bill after confirmed cancellation or expiry on %s",
  async (action) => {
    const { visit, pay, paymentDeps, provider } = await approvedCheckout(
      action === "provider expiry",
    );
    await pay(visit.pass);
    const { workingOrderId, paymentRef, createdAt } = (await db.select().from(payments).get())!;
    const bill = () =>
      db.select().from(workingOrders).where(eq(workingOrders.id, workingOrderId)).get();
    const order = () => db.select().from(guestTableOrders).get();
    const partyId = (await bill())!.partyId!;
    const early = action !== "visit end";
    if (action === "Back") {
      expect(
        await refreshOnlinePayment(paymentDeps, undefined, workingOrderId, paymentRef, "back"),
      ).toBe("waiting");
    }
    expect(await bill()).toMatchObject({ status: "open" });
    expect(await order()).toMatchObject({ acceptedBillId: workingOrderId });
    const result = await settlePendingBillPayments({
      ...paymentDeps,
      clock: clockAt(
        early
          ? at.getTime() + 1000
          : Math.max(at.getTime(), Date.parse(createdAt)) + 12 * 60 * 60 * 1000,
      ),
      onlineProvider: async () => provider,
    });
    expect(result).toMatchObject({ failed: 1, errors: [] });
    expect(await bill()).toMatchObject({ status: "abandoned" });
    expect(await order()).toMatchObject({
      acceptedBillId: null,
      sentAt: null,
      pending: { partyId },
    });
    expect(await ticketsOf(partyId)).toEqual([]);
    expect(await db.select().from(sales)).toEqual([]);
  },
);

it.each([true, false])(
  "recovery returns the paid bill on late Change order (station open %s)",
  async (open) => {
    const { deps, id, visit, pay, recover } = await approvedCheckout();
    await pay(visit.pass);
    const order = (await db.select().from(guestTableOrders).get())!;
    const partyId = order.pending!.partyId!;
    expect(await ticketsOf(partyId)).toEqual([]);
    if (!open) await db.update(kitchenStations).set({ active: false });
    expect(await recover()).toMatchObject({ received: 1, errors: [] });
    expect(await recover()).toMatchObject({ received: 0, errors: [] });
    expect(await firedTicketLineIds(partyId)).toEqual(
      open ? [(await db.select().from(workingOrderLines).get())!.id] : [],
    );
    expect(await db.select().from(sales)).toMatchObject([{ workingOrderId: order.acceptedBillId }]);
    expect(await db.select().from(invoiceDeliveries)).toMatchObject([
      { medium: "email", status: "queued", recipient: "guest@example.org" },
    ]);
    expect(await withdrawTableOrder(deps, visit.pass, id, true)).toEqual({
      state: open ? "sent" : "paid",
      submissionId: id,
      billId: order.acceptedBillId,
    });
  },
);

it.each(["paid", "expired", "never started"])(
  "closes a phone order paid first at the day's end once its payment is %s",
  async (end) => {
    const { visit, pay, recover, paymentDeps, provider } = await approvedCheckout(
      end === "expired",
    );
    if (end !== "never started") await pay(visit.pass);
    const partyId = (await db.select().from(guestTableOrders).get())!.pending!.partyId!;
    const look = async (when: string) => {
      vi.setSystemTime(new Date(when));
      expect(await newDayCloseJob(paymentDeps, { at: new Date() }).pass()).toBeNull();
      const party = await db.select().from(parties).where(eq(parties.id, partyId)).get();
      return [party!.state, (await seatFor(partyId))!.status];
    };
    const first = await look("2026-12-24T05:00:00Z");
    if (end !== "never started") {
      expect(first).toEqual(["open", "open"]);
      expect(await db.select().from(guestTableOrders)).toMatchObject([{ pending: { partyId } }]);
      if (end === "paid") expect(await recover()).toMatchObject({ received: 1, errors: [] });
      else
        expect(
          await settlePendingBillPayments({ ...paymentDeps, onlineProvider: async () => provider }),
        ).toMatchObject({ failed: 1, errors: [] });
    }
    const paid = end === "paid";
    expect(await look("2026-12-24T05:01:00Z")).toEqual(["closed", paid ? "settled" : "abandoned"]);
    expect((await db.select().from(sales)).map(({ total }) => total)).toEqual(paid ? [2200] : []);
    expect(await ticketsOf(partyId)).toHaveLength(paid ? 1 : 0);
  },
);

it("releases the order when SumUp refuses checkout creation", async () => {
  const { deps, id, visit, pay, initiate } = await approvedCheckout();
  initiate.mockRejectedValueOnce(new CheckoutCreationRefused(400));
  await pay(visit.pass);
  expect(await withdrawTableOrder(deps, visit.pass, id, true)).toHaveProperty("state", "withdrawn");
});

it("starts one checkout with the tip when the phone repeats Pay", async () => {
  const { visit, pay, initiate } = await approvedCheckout();
  const first = await pay(visit.pass);
  expect(first).toMatchObject({
    payment: { amount: "23.00", toBill: "22.00", tip: "1.00", payUrl: "https://example.org/pay" },
  });
  expect(await pay(visit.pass)).toEqual(first);
  expect(initiate).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ amount: "23.00" }));
});

async function checkGuestHold(
  bill: string,
  amount: string,
  deps: BillRefundDeps,
  v: Venue,
  name: string,
) {
  const confirmed = new Date(at.getTime() + 60000);
  const query = parseTransactionsQuery(new URLSearchParams({ preset: "any", type: "overpaid" }));
  await inTx(async (tx) => {
    const alerts = await overpaidBillAlertSource().read({ tx, now: confirmed });
    expect
      .soft(alerts)
      .toMatchObject([
        { code: "bill.overpaid", since: confirmed.toISOString(), params: { billIds: [bill] } },
      ]);
    const { rows } = await readFindTransactions(tx, query);
    expect.soft(rows).toMatchObject([{ workingOrderId: bill, amount }]);
    expect.soft(rows[0]).not.toHaveProperty("closedAtDayClose");
    expect
      .soft(
        await tx
          .select({ result: serviceCommands.result })
          .from(serviceCommands)
          .where(eq(serviceCommands.scopeId, bill)),
      )
      .toContainEqual({
        result: {
          value: expect.objectContaining({
            unavailable: [
              expect.objectContaining({
                names: expect.objectContaining({ es: name }),
                quantity: 1,
              }),
            ],
          }),
        },
      });
  });
  await refundGuestHold(bill, amount, deps, v);
  expect(await inTx((tx) => overpaidBillAlertSource().read({ tx, now: confirmed }))).toEqual([]);
}

async function refundGuestHold(bill: string, amount: string, deps: BillRefundDeps, v: Venue) {
  const card = new FakePaymentProvider(db);
  Object.defineProperty(card, "provider", { value: "sumup" });
  const payment = (await db
    .select()
    .from(billPayments)
    .where(eq(billPayments.method, "card"))
    .get())!;
  const personId = await seedManager(db, { email: "manager@example.org", role: "admin" });
  const sessionId = await openTillSession(db, { deviceId: v.cfg.origin.deviceId, personId });
  const result = await refundPayment(
    { ...deps, refundProviderFor: async () => card },
    v.cfg,
    bill,
    payment.id,
    {
      submissionId: randomUUID(),
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "sold out",
      overpaid: true,
    },
    { sessionId, personId },
  );
  expect(result.refund.state).toBe("completed");
  expect(card.refundCalls).toMatchObject([{ amount }]);
  return { sessionId, personId };
}

it.each(["0.00", "1.00"])(
  "recovers the charge when only a free dish remains (tip %s)",
  async (tip) => {
    const { deps, id, visit, v, pay, recover } = await approvedCheckout(false, "free");
    expect(await pay(visit.pass, tip)).toHaveProperty("payment");
    await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
    expect(await recover()).toMatchObject({ received: 1, errors: [] });
    expect(await db.select().from(billPayments)).toMatchObject([
      { applied: 0, held: tip === "0.00" ? 2200 : 2300, tip: 0, receiptEmail: null },
    ]);
    expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
      state: "paid",
      changes: { kept: [], unavailable: [{ quantity: 1 }, { quantity: 1 }] },
    });
    expect(await db.select().from(sales)).toEqual([]);
    expect(await inTx((tx) => overpaidBillAlertSource().read({ tx, now: at }))).toMatchObject([
      { code: "bill.overpaid" },
    ]);
  },
);

it.each(["paid", "cancelled"])(
  "pauses staff drafts and Send until the phone payment is %s",
  async (result) => {
    const { visit, v, pay, recover, paymentDeps, provider } = await approvedCheckout(false, true);
    expect(await pay(visit.pass)).toMatchObject({ payment: { amount: "31.00" } });
    const { workingOrderId, billPaymentId } = (await db.select().from(payments).get())!;
    const order = (await db.select().from(guestTableOrders).get())!;
    const partyId = order.pending!.partyId!;
    expect(await stopPhonePayment(paymentDeps, workingOrderId, billPaymentId!)).toBe("requested");
    await db.update(floorZones).set({ tablePayFirst: false });
    const send = () => submit(v, partyId, [{ release: "fire", lines: [line(v, "beer")] }]);
    await expect(send()).rejects.toMatchObject({ code: "order.payment_in_flight" });
    await expect(
      inTx((tx) =>
        saveDraftForTest(tx, partyId, ALEX, {
          billId: workingOrderId,
          draftId: null,
          revision: 0,
          lines: [line(v, "beer")],
        }),
      ),
    ).rejects.toMatchObject({ code: "order.payment_in_flight" });
    paymentDeps.clock = clockAt(at.getTime() + 60000);
    if (result === "paid") {
      await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
      expect(await recover()).toMatchObject({ received: 1, errors: [] });
      expect(await db.select().from(sales)).toMatchObject([{ total: 800 }]);
      expect(await recover()).toMatchObject({ received: 0, errors: [] });
      const [dish] = await db.select().from(workingOrderLines);
      expect(dish?.productId).toBe(v.productId.cold);
      expect(await firedTicketLineIds(partyId)).toEqual([dish!.id]);
      await checkGuestHold(workingOrderId, "22.00", paymentDeps, v, "Grilled sirloin");
    } else {
      expect(
        await settlePendingBillPayments({ ...paymentDeps, onlineProvider: async () => provider }),
      ).toMatchObject({ failed: 1, errors: [] });
    }
    await send();
    expect(
      await db
        .select()
        .from(workingOrderLines)
        .where(eq(workingOrderLines.productId, v.productId.beer)),
    ).toMatchObject([{ unitPriceGross: 300 }]);
  },
);

it("sends a paid phone order once even if the room stopped requiring payment", async () => {
  const { visit, pay, recover } = await approvedCheckout();
  await pay(visit.pass);
  const { pending } = (await db.select().from(guestTableOrders).get())!;
  await db.update(floorZones).set({ tablePayFirst: false });
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(await recover()).toMatchObject({ received: 0, errors: [] });
  const [dish] = await db.select().from(workingOrderLines);
  expect(await firedTicketLineIds(pending!.partyId!)).toEqual([dish!.id]);
});

it("alerts staff and reports the refund due when the spare confirms the phone charge", async () => {
  const { visit, v, pay, recover } = await approvedCheckout(false, true);
  await pay(visit.pass);
  await inTx((tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  await inTx(async (tx) => {
    expect
      .soft(await overpaidBillAlertSource().read({ tx, now: at }))
      .toMatchObject([{ code: "bill.overpaid" }]);
    expect(await overpaidReport(tx, await readVenueClock(tx), "2026-12-23")).toMatchObject({
      total: "22.00",
    });
  });
});

it("keeps the weight of an unavailable weighed dish during payment", async () => {
  const { deps, id, visit, v, pay, recover } = await approvedCheckout(false, "weight");
  expect(await pay(visit.pass)).toMatchObject({ payment: { amount: "4.60" } });
  await inTx((tx) => updateProduct(tx, v.productId.fish, { available: false }));
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
    changes: { held: "4.60", unavailable: [{ quantity: 0.2, hardwareUnit: "kg" }] },
  });
});

it("names the dishes of a chosen set priced separately", async () => {
  const { deps, id, visit, v, pay, recover } = await approvedCheckout(false, "separate");
  expect(await pay(visit.pass)).toMatchObject({ payment: { amount: "31.00" } });
  await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
    changes: {
      held: "31.00",
      unavailable: expect.arrayContaining([
        expect.objectContaining({ names: expect.objectContaining({ es: "Steak" }) }),
        expect.objectContaining({ names: expect.objectContaining({ es: "Croquettes" }) }),
      ]),
    },
  });
});

it("settles when a cheap automatic set loses a course during payment", async () => {
  const { deps, id, visit, v, pay, recover } = await approvedCheckout(false, "cheap");
  expect(await pay(visit.pass)).toMatchObject({ payment: { amount: "21.00" } });
  const order = (await db.select().from(guestTableOrders).get())!;
  await inTx((tx) => updateProduct(tx, v.productId.cold, { available: false }));
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(await db.select().from(billPayments)).toMatchObject([
    { state: "received", applied: 2000, held: 0, tip: 100 },
  ]);
  expect(await db.select().from(sales)).toMatchObject([{ total: 2000 }]);
  expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
    state: "sent",
    changes: {
      held: "0.00",
      kept: [{ names: { es: "Steak" }, quantity: 1 }],
      unavailable: [{ names: { es: "Croquettes" }, quantity: 1 }],
    },
  });
  const steak = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.productId, v.productId.steak))
    .get();
  expect(await firedTicketLineIds(order.pending!.partyId!)).toEqual([steak!.id]);
});

it.each(["chosen", "automatic"] as const)(
  "a %s set loses a course during payment",
  async (kind) => {
    const { deps, id, visit, v, pay, recover } = await approvedCheckout(false, kind);
    expect(await pay(visit.pass)).toMatchObject({ payment: { amount: "26.00" } });
    const order = (await db.select().from(guestTableOrders).get())!;
    await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
    expect(await recover()).toMatchObject({ received: 1, errors: [] });
    const whole = kind === "chosen";
    expect(await db.select().from(billPayments)).toMatchObject([
      whole ? { held: 2600, applied: 0, tip: 0 } : { held: 1700, applied: 800, tip: 100 },
    ]);
    expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject(
      whole
        ? {
            state: "paid",
            changes: {
              held: "26.00",
              kept: [],
              unavailable: [{ names: { es: "Lunch" }, quantity: 1 }],
            },
          }
        : {
            state: "sent",
            changes: {
              held: "17.00",
              kept: [{ names: { es: "Croquettes" }, quantity: 1 }],
              unavailable: [{ names: { es: "Steak" }, quantity: 1 }],
            },
          },
    );
    expect(await db.select().from(sales)).toMatchObject(whole ? [] : [{ total: 800 }]);
    expect(await firedTicketLineIds(order.pending!.partyId!)).toHaveLength(whole ? 0 : 1);
  },
);

it.each(["period ends after", "stored product retired after"])(
  "%s the guest starts paying",
  async (reason) => {
    const { visit, v, pay, recover, paymentDeps } = await approvedCheckout();
    await pay(visit.pass);
    if (reason === "period ends after") {
      await db
        .update(openingHours)
        .set({ startsAt: "12:00", endsAt: "13:05" })
        .where(eq(openingHours.kind, "period"));
      paymentDeps.clock = clockAt(at.getTime() + 360000);
    } else {
      await db.update(products).set({ active: false }).where(eq(products.id, v.productId.steak));
    }
    expect(await recover()).toMatchObject({ received: 1, errors: [] });
    expect(await db.select().from(billPayments)).toMatchObject([
      { held: 2300, applied: 0, tip: 0 },
    ]);
    expect(await db.select().from(sales)).toEqual([]);
  },
);

it("sends the surviving dish at the agreed price after a menu republication", async () => {
  const { deps, id, visit, v, pay, recover, paymentDeps } = await approvedCheckout(false, true);
  await pay(visit.pass);
  paymentDeps.clock = clockAt(at.getTime() + 60000);
  const order = (await db.select().from(guestTableOrders).get())!;
  await inTx(async (tx) => {
    await updateProduct(tx, v.productId.steak, { available: false });
    await tx
      .update(menuItems)
      .set({ grossPrice: 950 })
      .where(eq(menuItems.id, v.offer("cold")));
    await publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
  });
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(await db.select().from(billPayments)).toMatchObject([
    { state: "received", applied: 800, tip: 100, held: 2200 },
  ]);
  expect(await db.select().from(sales)).toMatchObject([{ total: 800 }]);
  expect(await db.select().from(invoiceDeliveries)).toMatchObject([
    { medium: "email", status: "queued" },
  ]);
  const [dish] = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, order.acceptedBillId!));
  expect(dish?.productId).toBe(v.productId.cold);
  expect(await firedTicketLineIds(order.pending!.partyId!)).toEqual([dish!.id]);
  expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
    state: "sent",
    changes: {
      held: "22.00",
      kept: [{ names: { es: "Croquettes" }, quantity: 1 }],
      unavailable: [{ names: { es: "Grilled sirloin", en: "Sirloin steak" }, quantity: 1 }],
    },
  });
  await checkGuestHold(order.acceptedBillId!, "22.00", paymentDeps, v, "Grilled sirloin");
});

it("holds the entire phone charge including the tip when the only dish sells out", async () => {
  const { deps, id, visit, v, pay, recover, paymentDeps } = await approvedCheckout();
  await pay(visit.pass);
  paymentDeps.clock = clockAt(at.getTime() + 60000);
  const order = (await db.select().from(guestTableOrders).get())!;
  await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(await recover()).toMatchObject({ received: 0, errors: [] });
  expect(await db.select().from(billPayments)).toMatchObject([
    { state: "received", applied: 0, tip: 0, held: 2300, receiptEmail: null },
  ]);
  expect(await ticketsOf(order.pending!.partyId!)).toEqual([]);
  expect(await db.select().from(sales)).toEqual([]);
  expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
    state: "paid",
    changes: { held: "23.00", kept: [], unavailable: [{ names: { es: "Steak" }, quantity: 1 }] },
  });
  await checkGuestHold(order.acceptedBillId!, "23.00", paymentDeps, v, "Steak");
});

it.each(["sold_out", "time_closed"])("withdraws before charging (%s)", async (what) => {
  const { deps, id, visit, table, v, pay, initiate, paymentDeps } = await approvedCheckout();
  expect(await pay((await scan(table.id)).pass)).toMatchObject({ status: 401 });
  if (what === "sold_out")
    await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
  else {
    await db
      .update(openingHours)
      .set({ startsAt: "12:00", endsAt: "13:05" })
      .where(eq(openingHours.kind, "period"));
    paymentDeps.clock = clockAt(at.getTime() + 360000);
  }
  const key = what === "sold_out" ? "a" : null;
  expect(await pay(visit.pass)).toMatchObject({
    status: 409,
    error: { code: "order.changed", params: { differences: [{ key, what }] } },
  });
  expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({ state: "withdrawn" });
  expect(await db.select().from(billPayments)).toEqual([]);
  expect(initiate).not.toHaveBeenCalled();
});

async function prepaidCheckout(cents = 1000, by: "cash" | "outside_waitron" = "outside_waitron") {
  const checkout = await approvedCheckout(false, true);
  const { table, deps, paymentDeps, v } = checkout;
  if (by === "cash") {
    await db.update(printers).set({ hasCashDrawer: true }).where(eq(printers.id, v.printerId));
    await db
      .update(devices)
      .set({ cashDrawerPrinterId: v.printerId })
      .where(eq(devices.id, v.cfg.origin.deviceId));
  }
  const partyId = (await db.select().from(guestTableOrders).get())!.pending!.partyId!;
  const billId = (await seatFor(partyId))!.id;
  await db
    .insert(invoiceSeries)
    .values({ nodeId: deps.cfg.nodeId, code: "R", purpose: "corrective" });
  const payment = await addBookingCredit(
    paymentDeps,
    table.id,
    billId,
    cents,
    "Mia",
    by === "cash" ? v.printerId : by,
  );
  return { ...checkout, partyId, billId, payment };
}

async function addBookingCredit(
  paymentDeps: Awaited<ReturnType<typeof approvedCheckout>>["paymentDeps"],
  tableId: string,
  billId: string,
  cents: number,
  contactName: string,
  place?: string,
) {
  const day = "2026-12-23";
  const bookingId = await seedBooking(db, {
    tableId,
    ...(await bookingSlot(db, day, "13:00", bookingRoom)),
    partySize: 2,
    contactName,
    createdBy: ALEX,
  });
  const advanceSaleId = await issueBookingPayment(
    { venue: { ...paymentDeps, adminId: ALEX } },
    { bookingId, tableId, day },
    { invoice: "ticket", amount: centsToDecimal(cents), place },
  );
  await inTx((tx) =>
    bookingAdvanceServices(paymentDeps.cfg, {
      ...paymentDeps,
      admission: testTradingAdmission(),
    }).applySeatedAdvances(tx, billId, [advanceSaleId]),
  );
  await db
    .update(bookings)
    .set({ status: "seated", tabId: billId })
    .where(eq(bookings.id, bookingId));
  return (await db.select().from(billPayments).where(eq(billPayments.bookingId, bookingId)).get())!;
}

it("credits the entire charge including the tip when the whole second round sells out and leaves the first sent", async () => {
  const { visit, deps, id, basket, billId, pay, recover, v } = await prepaidCheckout();
  await withdrawTableOrder(deps, visit.pass, id, true);
  const send = { ...deps, serving: () => true };
  const order = { ...basket, table: { bill: { billId }, party: null }, submissionId: randomUUID() };
  await placeTableOrder(send, visit.pass, {
    ...order,
    dishes: basket.dishes.slice(1),
    expectedTotal: "8.00",
  });
  const second = randomUUID();
  await placeTableOrder(send, visit.pass, {
    ...order,
    submissionId: second,
    dishes: basket.dishes.slice(0, 1),
    expectedTotal: "22.00",
  });
  expect(await pay(visit.pass, "2.00", "20.00", second)).toMatchObject({
    payment: { amount: "22.00" },
  });
  await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect
    .soft(await db.select().from(billPayments).where(eq(billPayments.method, "card")))
    .toMatchObject([{ applied: 2200, tip: 0, held: 0 }]);
  expect
    .soft(await tableOrderStatus(deps, visit.pass, second))
    .toMatchObject({ state: "paid", changes: { held: "22.00" } });
  expect(await inTx((tx) => readBillBalance(tx, billId, { now: at }))).toMatchObject({
    total: "8.00",
    received: "32.00",
    tips: "0.00",
    overpaid: "24.00",
  });
  expect(
    await db
      .select()
      .from(guestTableOrders)
      .where(eq(guestTableOrders.submissionId, order.submissionId)),
  ).toMatchObject([{ reason: null, sentAt: expect.any(String) }]);
});

it("uses the second joined booking after the first is spent and completes only the bill paid", async () => {
  const { visit, deps, id, basket, billId, pay, recover, v, partyId, paymentDeps } =
    await prepaidCheckout(800);
  await withdrawTableOrder(deps, visit.pass, id, true);
  const send = { ...deps, serving: () => true };
  await placeTableOrder(send, visit.pass, {
    ...basket,
    table: { bill: { billId }, party: null },
    submissionId: randomUUID(),
    dishes: basket.dishes.slice(1),
    expectedTotal: "8.00",
  });
  const leo = await seated(v);
  await addBookingCredit(paymentDeps, leo.tableId, leo.tabId, 1000, "Leo");
  const command = await billCommand(partyId);
  const expectedOtherPartyRevision = await revisionOf(leo.partyId);
  await inTx((tx) =>
    joinTables(tx, v.cfg, partyId, leo.tableId, {
      ...command,
      otherPartyId: leo.partyId,
      expectedOtherPartyRevision,
    }),
  );
  const { pass } = await scan(leo.tableId);
  const order = {
    ...basket,
    table: { bill: { billId: leo.tabId }, party: null },
    submissionId: randomUUID(),
  };
  expect(await checkTableOrder(deps, pass, order)).toMatchObject({ paid: "10.00", owed: "20.00" });
  await placeTableOrder(send, pass, order);
  expect(await pay(pass, "0.00", "20.00", order.submissionId)).toMatchObject({
    payment: { amount: "20.00" },
  });
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(
    await db
      .select({ name: bookings.contactName, status: bookings.status })
      .from(bookings)
      .orderBy(bookings.contactName),
  ).toEqual([
    { name: "Leo", status: "completed" },
    { name: "Mia", status: "seated" },
  ]);
});

it("keeps the booking payment for a changed order after the card page is cancelled", async () => {
  const { visit, pay, paymentDeps, provider, deps, id, basket, billId, partyId } =
    await prepaidCheckout();
  await pay(visit.pass, "0.00", "20.00");
  const { paymentRef } = (await db.select().from(payments).get())!;
  expect(await refreshOnlinePayment(paymentDeps, undefined, billId, paymentRef, "back")).toBe(
    "waiting",
  );
  expect(
    await settlePendingBillPayments({
      ...paymentDeps,
      clock: clockAt(at.getTime() + 1000),
      onlineProvider: async () => provider,
    }),
  ).toMatchObject({ failed: 1, errors: [] });
  expect(await withdrawTableOrder(deps, visit.pass, id, true)).toMatchObject({
    state: "withdrawn",
  });
  expect(await inTx((tx) => readBillBalance(tx, billId, { now: at }))).toMatchObject({
    status: "open",
    total: "0.00",
    received: "10.00",
  });
  const changed = {
    ...basket,
    submissionId: randomUUID(),
    table: { bill: { billId }, party: null },
    dishes: basket.dishes.slice(1),
    expectedTotal: "8.00",
  };
  expect(
    await placeTableOrder({ ...deps, serving: () => true }, visit.pass, changed),
  ).toMatchObject({
    table: { bill: { billId } },
  });
  expect(await firedTicketLineIds(partyId)).toHaveLength(1);
});

it("quotes and reserves the prepaid bill after a join renumbers it", async () => {
  const { visit, deps, id, basket, billId, partyId, v, table } = await prepaidCheckout();
  await withdrawTableOrder(deps, visit.pass, id, true);
  await joinSeat(v, table, partyId);
  const { pass } = await scan(table.id);
  const order = { ...basket, submissionId: randomUUID(), table: { bill: { billId }, party: null } };
  expect(await checkTableOrder(deps, pass, order)).toMatchObject({ paid: "10.00", owed: "20.00" });
  expect(await placeTableOrder({ ...deps, serving: () => true }, pass, order)).toMatchObject({
    state: "pay",
  });
  expect(await inTx((tx) => reserveApprovedOrder(tx, deps, pass, order.submissionId))).toBe(billId);
});

it("charges only the balance after using the remaining booking credit on a second round", async () => {
  const { visit, deps, id, basket, billId, pay, recover, partyId } = await prepaidCheckout();
  await withdrawTableOrder(deps, visit.pass, id, true);
  const order = { ...basket, table: { bill: { billId }, party: null }, submissionId: randomUUID() };
  const send = { ...deps, serving: () => true };
  await placeTableOrder(send, visit.pass, {
    ...order,
    submissionId: randomUUID(),
    dishes: basket.dishes.slice(1),
    expectedTotal: "8.00",
  });
  expect(await firedTicketLineIds(partyId)).toHaveLength(1);
  expect(await checkTableOrder(deps, visit.pass, order)).toMatchObject({
    total: "30.00",
    paid: "2.00",
    owed: "28.00",
  });
  expect(await placeTableOrder(send, visit.pass, order)).toMatchObject({
    state: "pay",
    owed: "28.00",
  });
  expect(await pay(visit.pass, "0.00", "30.00", order.submissionId)).toMatchObject({
    status: 409,
    error: { code: "payment.amount_changed" },
  });
  expect(await pay(visit.pass, "0.00", "28.00", order.submissionId)).toMatchObject({
    payment: { amount: "28.00" },
  });
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(await firedTicketLineIds(partyId)).toHaveLength(3);
  expect(await db.select().from(sales)).toMatchObject([{ total: 1000 }, { total: 2800 }]);
});

it.each([false, true])("starts a new bill after credit runs out (draft %s)", async (draft) => {
  const { visit, deps, id, basket, billId, partyId, v } = await prepaidCheckout(800);
  await withdrawTableOrder(deps, visit.pass, id, true);
  const order = { ...basket, table: { bill: { billId }, party: null }, submissionId: randomUUID() };
  const send = { ...deps, serving: () => true };
  expect(
    await placeTableOrder(send, visit.pass, {
      ...order,
      submissionId: randomUUID(),
      dishes: basket.dishes.slice(1),
      expectedTotal: "8.00",
    }),
  ).toMatchObject({ table: { bill: { billId } } });
  if (draft)
    await inTx((tx) =>
      saveDraftForTest(tx, partyId, ALEX, {
        billId,
        draftId: null,
        revision: 0,
        lines: [line(v, "cold")],
      }),
    );
  expect(await placeTableOrder(send, visit.pass, order)).toMatchObject({ state: "pay" });
  expect(
    await inTx((tx) => reserveApprovedOrder(tx, deps, visit.pass, order.submissionId)),
  ).not.toBe(billId);
});

it("raises the kitchen alert when the covered dish cannot be sent after a sell-out", async () => {
  const { visit, v, pay, recover, billId } = await prepaidCheckout();
  await pay(visit.pass, "0.00", "20.00");
  await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
  await db.update(kitchenStations).set({ active: false });
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect(await db.select().from(incidents)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: "route.dish_not_sent",
        params: expect.objectContaining({ workingOrderId: billId }),
      }),
    ]),
  );
});

it.each([false, true])(
  "sends a covered first round once and leaves the bill open (approval: %s)",
  async (approval) => {
    const { table, visit, deps, id, basket, billId, partyId } = await prepaidCheckout();
    await withdrawTableOrder(deps, visit.pass, id, true);
    if (approval) await db.update(departments).set({ approvalCents: 799 });
    const submissionId = randomUUID();
    const order = {
      ...basket,
      submissionId,
      table: { bill: { billId }, party: null },
      dishes: basket.dishes.slice(1),
      expectedTotal: "8.00",
    };
    const submit = () => placeTableOrder({ ...deps, serving: () => true }, visit.pass, order);
    const first = await submit();
    if (approval) {
      expect(first).toMatchObject({ state: "waiting" });
      expect(await firedTicketLineIds(partyId)).toEqual([]);
    }
    const sent = approval ? await accept(deps, table.id, submissionId) : first;
    expect(sent).toMatchObject({ table: { bill: { billId } } });
    expect(await submit()).toEqual(first);
    expect(await firedTicketLineIds(partyId)).toHaveLength(1);
    expect(await inTx((tx) => readBillBalance(tx, billId, { now: at }))).toMatchObject({
      status: "open",
      total: "8.00",
      received: "10.00",
    });
    expect(await db.select().from(sales)).toMatchObject([{ total: 1000 }]);
  },
);

it.each([
  { missing: "none", by: "cash" as const, applied: 2000, held: 0, sent: 2 },
  { missing: "cold", applied: 1200, held: 800, sent: 1 },
  { missing: "steak", applied: 2000, held: 0, sent: 0 },
  { missing: "both", by: "cash" as const, applied: 2000, held: 0, sent: 0 },
])(
  "reserves only the balance of a first round on a prepaid seating bill (sold out: $missing)",
  async ({ missing, by, applied, held, sent }) => {
    const {
      table,
      visit,
      paymentDeps,
      pay,
      initiate,
      recover,
      v,
      deps,
      id,
      basket,
      partyId,
      billId,
      payment,
    } = await prepaidCheckout(1000, by);
    const other = await scan(table.id);
    const second = randomUUID();
    if (missing === "none") {
      const round = { ...basket, submissionId: second, table: { bill: { billId }, party: null } };
      expect.soft(await checkTableOrder(deps, other.pass, round)).toMatchObject({
        total: "30.00",
        owed: "20.00",
      });
      expect(
        await checkTableOrder(deps, other.pass, {
          ...round,
          dishes: basket.dishes.slice(1),
          expectedTotal: "8.00",
        }),
      ).toMatchObject({ total: "8.00", paid: "10.00", owed: "0.00" });
      expect.soft(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
        state: "pay",
        owed: "20.00",
      });
      expect(
        await placeTableOrder({ ...deps, serving: () => true }, other.pass, round),
      ).toMatchObject({ state: "pay", owed: "20.00" });
    }
    expect(await pay(visit.pass, "0.00")).toMatchObject({
      status: 409,
      error: { code: "payment.amount_changed" },
    });
    expect(initiate).not.toHaveBeenCalled();
    await pay(visit.pass, "0.00", "20.00");
    expect(
      await db.select().from(billPayments).where(eq(billPayments.state, "pending")),
    ).toMatchObject([{ workingOrderId: billId, applied: 2000 }]);
    if (missing === "none") {
      expect(await tableOrderStatus(deps, other.pass, second)).toEqual({
        state: "pay",
        submissionId: second,
      });
    }
    expect(initiate).toHaveBeenCalledTimes(1);
    expect(await firedTicketLineIds(partyId)).toEqual([]);
    for (const dish of ["cold", "steak"] as const) {
      if (missing === dish || missing === "both")
        await inTx((tx) => updateProduct(tx, v.productId[dish], { available: false }));
    }
    expect(await recover()).toMatchObject({ received: 1, errors: [] });
    expect(
      await db.select().from(billPayments).where(eq(billPayments.method, "card")),
    ).toMatchObject([{ applied, held, state: "received" }]);
    expect(await seatFor(partyId)).toMatchObject({ status: sent ? "settled" : "open" });
    expect(await firedTicketLineIds(partyId)).toHaveLength(missing === "steak" ? 1 : sent);
    expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
      state: sent || missing === "steak" ? "sent" : "paid",
      ...(missing !== "none" && { changes: { held: held === 800 ? "8.00" : "20.00" } }),
    });
    const balance = () => inTx((tx) => readBillBalance(tx, billId, { now: at }));
    if (!sent) {
      const overpaid = missing === "both" ? "20.00" : "22.00";
      expect(
        await inTx((tx) => readTillPartyBills(tx, paymentDeps, v.cfg, vi.fn(), partyId)),
      ).toMatchObject([{ workingOrderId: billId, overpaid }]);
      expect.soft(await balance()).toMatchObject({
        total: missing === "both" ? "0.00" : "8.00",
        ...(missing === "both" && { keepAsTip: "0.00" }),
        received: "30.00",
        overpaid,
        payments: expect.arrayContaining([
          expect.objectContaining({
            id: payment.id,
            refundableWithoutOwing: missing === "both" ? "0.00" : "10.00",
          }),
        ]),
      });
      expect
        .soft(await inTx((tx) => overpaidBillAlertSource().read({ tx, now: at })))
        .toMatchObject([{ code: "bill.overpaid", params: { billIds: [billId] } }]);
      const query = parseTransactionsQuery(
        new URLSearchParams({ preset: "any", type: "overpaid" }),
      );
      expect
        .soft((await inTx((tx) => readFindTransactions(tx, query))).rows)
        .toMatchObject([{ workingOrderId: billId, amount: overpaid }]);
    }
    const actor =
      held || !sent
        ? await refundGuestHold(billId, held === 800 ? "8.00" : "20.00", paymentDeps, v)
        : undefined;
    expect(await db.select().from(sales)).toMatchObject([
      { total: 1000 },
      ...(sent ? [{ total: applied }] : []),
    ]);
    if (!sent) {
      if (missing === "both") {
        expect(await balance()).toMatchObject({
          status: "open",
          total: "0.00",
          received: "10.00",
          overpaid: "0.00",
        });
        expect(await inTx((tx) => overpaidBillAlertSource().read({ tx, now: at }))).toEqual([]);
        return;
      }
      const left = "2.00";
      expect(await balance()).toMatchObject({ status: "open", received: "10.00", overpaid: left });
      const result = await refundPayment(
        paymentDeps,
        v.cfg,
        billId,
        payment.id,
        {
          submissionId: randomUUID(),
          appliedAmount: left,
          tipAmount: "0.00",
          reason: "sold out",
          overpaid: true,
          outside: true,
        },
        actor!,
      );
      expect(result.refund.state).toBe("completed");
      expect(await balance()).toMatchObject({
        status: "open",
        received: "8.00",
        overpaid: "0.00",
      });
      expect(await inTx((tx) => overpaidBillAlertSource().read({ tx, now: at }))).toEqual([]);
    }
  },
);

it("reserves payment and approved dishes together and replays the same checkout", async () => {
  const { deps, id, visit, paymentDeps } = await approvedCheckout();
  const submissionId = randomUUID();
  const pay = (amount: string) =>
    reserveOnlinePayment(paymentDeps, deps.cfg, {
      approvedOrder: { deps, id },
      visit: { ring, pass: visit.pass, language: "en" },
      submissionId,
      applied: decimal(amount),
      tip: decimal("0.00"),
      receiptEmail: "guest@example.org",
    });
  await expect(pay("21.00")).rejects.toMatchObject({ code: "payment.amount_changed" });
  expect(await db.select().from(workingOrderLines)).toEqual([]);
  expect(await db.select().from(billPayments)).toEqual([]);
  expect(await db.select().from(guestTableOrders)).toMatchObject([{ acceptedBillId: null }]);
  const first = await pay("22.00");
  expect(first.created).toBe(true);
  expect(await pay("22.00")).toEqual({ ...first, created: false });
  const billId = (await db.select().from(guestTableOrders).get())!.acceptedBillId;
  expect(await db.select().from(workingOrderLines)).toMatchObject([{ workingOrderId: billId }]);
  expect(await db.select().from(billPayments)).toMatchObject([
    { workingOrderId: billId, state: "pending", applied: 2200 },
  ]);
});

it("keeps a waiter draft separate and refuses a new one during phone checkout", async () => {
  const { deps, id, visit, table, v } = await waitingFirstOrder(true);
  await accept(deps, table.id, id);
  const { pending, phoneId } = (await db.select().from(guestTableOrders).get())!;
  const partyId = pending!.partyId!;
  const seat = (await db
    .select()
    .from(workingOrders)
    .where(eq(workingOrders.partyId, partyId))
    .get())!;
  const draft = (billId: string) =>
    inTx((tx) =>
      saveDraftForTest(tx, partyId, ALEX, {
        billId,
        draftId: null,
        revision: 0,
        lines: [line(v, "beer")],
      }),
    );
  await draft(seat.id);
  const reserved = await inTx((tx) => reserveApprovedOrder(tx, deps, visit.pass, id));
  expect(reserved).not.toBe(seat.id);
  await db.insert(billPayments).values({
    workingOrderId: reserved,
    submissionId: randomUUID(),
    fingerprint: "phone checkout",
    phoneId,
    kind: "contribution",
    method: "card",
    applied: 2200,
    source: "customer",
    state: "pending",
    receiptEmail: "guest@example.org",
  });
  await expect(draft(reserved)).rejects.toMatchObject({ code: "order.payment_in_flight" });
});

it("keeps the first approved order on its seating bill after a join", async () => {
  const { deps, id, visit, table, v } = await waitingFirstOrder(true);
  expect(await accept(deps, table.id, id)).toHaveProperty("state", "pay");
  const otherPartyId = (await scan(table.id)).partyId!;
  const seat = await seatFor(otherPartyId);
  await joinSeat(v, table, otherPartyId);
  expect(await inTx((tx) => reserveApprovedOrder(tx, deps, visit.pass, id))).toBe(seat!.id);
});

async function joinSeat(v: Venue, table: { id: string }, otherPartyId: string) {
  const { partyId } = await seated(v);
  const command = await billCommand(partyId);
  const expectedOtherPartyRevision = await revisionOf(otherPartyId);
  await inTx((tx) =>
    joinTables(tx, v.cfg, partyId, table.id, {
      ...command,
      otherPartyId,
      expectedOtherPartyRevision,
    }),
  );
}

it("reserves the approved dishes once on the seating bill for the sending phone only", async () => {
  const { deps, id, visit, table, body } = await waitingFirstOrder(true);
  const reserve = (pass: string, now = deps.now) =>
    answer(() => inTx((tx) => reserveApprovedOrder(tx, { ...deps, now }, pass, id)));
  expect(await reserve(visit.pass)).toMatchObject({ error: { code: "order.not_waiting" } });
  expect(await accept(deps, table.id, id)).toHaveProperty("state", "pay");
  const other = await scan(table.id);
  const partyId = other.partyId!;
  const seat = await seatFor(partyId);
  expect(await reserve(other.pass)).toMatchObject({ error: { code: "pass.invalid" } });
  expect(await db.select().from(workingOrderLines)).toEqual([]);
  expect(await reserve(visit.pass, () => new Date(at.getTime() + 660000))).toBe(seat!.id);
  expect(await reserve(visit.pass)).toBe(seat!.id);
  expect(await reserve(visit.pass)).toBe(seat!.id);
  expect(await db.select().from(workingOrderLines)).toMatchObject([{ workingOrderId: seat!.id }]);
  expect(await db.select().from(guestTableOrders)).toMatchObject([
    { acceptedBillId: seat!.id, sentAt: null },
  ]);
  expect(await inTx(async (tx) => recentTableOrders(tx, table.id, at))).toEqual({
    dishes: 1,
    cents: 2200,
  });

  await limitToOneSteak();
  const second = randomUUID();
  expect(
    await placeTableOrder({ ...deps, serving: () => true }, other.pass, {
      ...body,
      submissionId: second,
      table: { bill: { billId: seat!.id }, party: null },
    }),
  ).toEqual({ state: "waiting", submissionId: second });
  expect(await accept(deps, table.id, second)).toHaveProperty("state", "pay");
  const checkout = (available: boolean) =>
    answer(() =>
      inTx((tx) =>
        reserveApprovedOrder(
          tx,
          { ...deps, payFirstAvailable: async () => available },
          other.pass,
          second,
        ),
      ),
    );
  const bills = () => db.select().from(workingOrders).where(eq(workingOrders.partyId, partyId));
  expect(await checkout(false)).toMatchObject({ error: { code: "ordering.not_open" } });
  expect(await bills()).toHaveLength(1);
  const next = await checkout(true);
  expect(next).toEqual(expect.any(String));
  expect(next).not.toBe(seat!.id);
  expect(await bills()).toHaveLength(2);
  expect(await db.select().from(workingOrderLines)).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ workingOrderId: seat!.id }),
      expect.objectContaining({ workingOrderId: next }),
    ]),
  );
  expect(await firedTicketLineIds(partyId)).toEqual([]);
});

it("seats a pay-first party on Accept and returns Pay only to the sender without sending dishes", async () => {
  const { deps, id, visit, table, v, send } = await waitingFirstOrder(true);
  const later = { ...deps, now: () => new Date("2026-12-23T12:02:00Z") };
  const expected = { state: "pay", submissionId: id };
  expect(await accept(later, table.id, id)).toEqual(expected);
  const other = await scan(table.id, later.now());
  expect(other.partyId).not.toBeNull();
  expect(await tableOrderStatus(later, other.pass, id)).toMatchObject({ status: 401 });
  expect(await withdrawTableOrder(later, visit.pass, id)).toEqual(expected);
  expect(await tableOrderStatus(later, visit.pass, id)).toEqual(expected);
  const after = { ...deps, now: () => new Date("2026-12-23T12:20:00Z") };
  expect(await tableOrderStatus(after, visit.pass, id)).toEqual(expected);
  expect(await inTx((tx) => tableGuestOrders(tx, later.now()))).toEqual([]);
  expect(await db.select().from(workingOrderLines)).toEqual([]);
  expect(await printed(v)).toEqual([]);
  expect(await withdrawTableOrder(after, visit.pass, id, true)).toHaveProperty(
    "state",
    "withdrawn",
  );
  expect(await send(visit.pass, randomUUID(), after.now)).toHaveProperty("state", "pay");
});

it.each(["withdrawn", "declined"] as const)(
  "keeps the first decision when %s competes with acceptance",
  async (state) => {
    const { deps, id, visit, send, table, v } = await waitingFirstOrder();
    const [closed, late] = await Promise.all([
      state === "withdrawn"
        ? withdrawTableOrder(deps, visit.pass, id)
        : inTx((tx) => declineTableOrder(tx, table.id, id)),
      accept(deps, table.id, id),
    ]);
    expect(closed).toMatchObject({ state });
    expect(late).toMatchObject({ error: { code: "order.not_waiting" } });
    expect(await tableOrderStatus(deps, visit.pass, id)).toEqual({ state, submissionId: id });
    expect(await send(visit.pass, id)).toEqual({ state: "waiting", submissionId: id });
    expect((await scan(table.id)).partyId).toBeNull();
    expect(await db.select().from(workingOrderLines)).toEqual([]);
    expect(await printed(v)).toEqual([]);
    const other = await scan(table.id);
    if (state === "declined") {
      expect(
        await send(other.pass, randomUUID(), () => new Date(at.getTime() + 3600000)),
      ).toMatchObject({ error: { code: "table.declined" } });
      await inTx((tx) => allowTableOrders(tx, table.id));
      expect(await tableOrderStatus(deps, visit.pass, id)).toEqual({ state, submissionId: id });
    }
    expect(await send(other.pass, randomUUID())).toHaveProperty("state", "waiting");
  },
);

it("keeps a sent order when withdrawal and decline arrive behind Accept", async () => {
  const { deps, id, visit, table } = await waitingFirstOrder();
  const [sent, withdrawn, declined] = await Promise.all([
    accept(deps, table.id, id),
    withdrawTableOrder(deps, visit.pass, id),
    inTx((tx) => declineTableOrder(tx, table.id, id)),
  ]);
  expect(sent).toHaveProperty("lineIds");
  const [placed] = await db.select().from(workingOrderLines);
  expect(withdrawn).toEqual({ state: "sent", submissionId: id, billId: placed!.workingOrderId });
  expect(declined).toMatchObject({ error: { code: "order.not_waiting" } });
  expect(await tableOrderStatus(deps, visit.pass, id)).toEqual(withdrawn);
  expect(await db.select().from(workingOrderLines)).toHaveLength(1);
});

it("allows only the submitting visit to check or take back an order", async () => {
  const { deps, id, visit, table } = await waitingFirstOrder();
  const other = await scan(table.id);
  for (const action of [tableOrderStatus, withdrawTableOrder]) {
    for (const pass of [other.pass, "bad"])
      expect(await action(deps, pass, id)).toMatchObject({
        status: 401,
        error: { code: "pass.invalid" },
      });
    expect(
      await action({ ...deps, now: () => new Date(visit.endsAt) }, visit.pass, id),
    ).toMatchObject({ status: 410, error: { code: "visit.ended" } });
  }
  expect(await tableOrderStatus(deps, visit.pass, id)).toEqual({
    state: "waiting",
    submissionId: id,
  });
  expect(await withdrawTableOrder(deps, visit.pass, id)).toEqual({
    state: "withdrawn",
    submissionId: id,
  });
  expect(await withdrawTableOrder(deps, visit.pass, id)).toEqual({
    state: "withdrawn",
    submissionId: id,
  });
});

it("lets the floor plan remove a free table after the guest takes back the order", async () => {
  const { deps, id, visit, table } = await waitingFirstOrder();
  expect(await withdrawTableOrder(deps, visit.pass, id)).toHaveProperty("state", "withdrawn");
  const kept = await inTx((tx) => removeLiveTables(tx, [], [table.id], at));
  expect(kept.has(table.id)).toBe(false);
});

it("ends status and withdrawal when the party finishes before the pass expires", async () => {
  const { deps, id, visit, table } = await waitingFirstOrder();
  await inTx(async (tx) => {
    const { partyId } = await seatTable(tx, deps.cfg, {
      tableId: table.id,
      guestCount: 2,
      operatorId: ALEX,
    });
    await tx
      .update(parties)
      .set({ state: "closed", closedAt: at.toISOString() })
      .where(eq(parties.id, partyId));
    await closePartyTables(tx, partyId);
  });
  for (const action of [tableOrderStatus, withdrawTableOrder]) {
    expect(await action(deps, visit.pass, id)).toMatchObject({
      status: 410,
      error: { code: "visit.ended" },
    });
  }
  expect(await inTx((tx) => tableGuestOrders(tx, at))).toEqual([]);
  expect(await db.select().from(guestTableOrders)).toMatchObject([
    { pending: null, reason: "visit.ended", sentAt: null },
  ]);
});

it("releases the table for another phone at visit expiry without a waiter or a list refresh", async () => {
  const { visit, send, table, id } = await waitingFirstOrder();
  const end = new Date(visit.endsAt);
  const next = await scan(table.id, new Date(end.getTime() - 1));
  const submit = (time: Date) => send(next.pass, randomUUID(), () => time);
  expect(await submit(new Date(end.getTime() - 1))).toMatchObject({
    error: { code: "table.waiting" },
  });
  expect(await submit(end)).toHaveProperty("state", "waiting");
  expect(
    await db.select().from(guestTableOrders).where(eq(guestTableOrders.submissionId, id)),
  ).toMatchObject([{ pending: null, reason: "visit.ended", sentAt: null }]);
});

it("reopens a declined table when a waiter seats it", async () => {
  const { deps, id, table, body } = await waitingFirstOrder();
  await inTx((tx) => declineTableOrder(tx, table.id, id));
  const { tabId } = await inTx((tx) =>
    seatTable(tx, deps.cfg, { tableId: table.id, guestCount: 2, operatorId: ALEX }),
  );
  const fresh = await scan(table.id);
  expect(
    await placeTableOrder({ ...deps, serving: () => true }, fresh.pass, {
      ...body,
      submissionId: randomUUID(),
      table: { bill: { billId: tabId }, party: { guests: 2, allergies: [] } },
    }),
  ).toMatchObject({ lineIds: [expect.any(String)] });
});

it("returns the accepted second bill only to the sending visit over HTTP", async () => {
  const { app, headers, seat, body, deps } = await guestApp();
  const other = await scan(seat.tableId);
  await db.update(departments).set({ approvalCents: 2199 });
  const { submissionId } = body;
  const bill = { newBill: { name: "Sam", knownSeated: true } };
  const send = () =>
    app.request("/_order/api/orders", {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ ...body, table: { bill, party: null } }),
    });
  const waiting = { state: "waiting", submissionId };
  expect(await (await send()).json()).toEqual(waiting);
  const placed = await accept(deps, seat.tableId, submissionId);
  expect(placed).toMatchObject({ table: { bills: [{ billId: seat.tabId }, { name: "Sam" }] } });
  const [line] = await db.select().from(workingOrderLines);
  const billId = line!.workingOrderId;
  expect(billId).not.toBe(seat.tabId);
  expect(await (await send()).json()).toEqual(waiting);
  for (const method of ["GET", "POST"]) {
    const url = "/_order/api/orders/" + submissionId + (method === "POST" ? "/withdraw" : "");
    expect((await app.request(url, { method, headers: headers(other.pass) })).status).toBe(401);
    const reply = await app.request(url, { method, headers: headers() });
    expect(await reply.json()).toEqual({ state: "sent", submissionId, billId });
  }
});

it("lets only the sending phone read and withdraw a waiting order over HTTP", async () => {
  const { app, headers, seat, body } = await guestApp();
  const other = await scan(seat.tableId);
  await db.update(departments).set({ approvalCents: 2199 });
  const orders = "/_order/api/orders";
  const order = orders + "/" + body.submissionId;
  const withdraw = order + "/withdraw";
  const send = () =>
    app.request(orders, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify(body),
    });
  const waiting = { state: "waiting", submissionId: body.submissionId };
  expect(await (await send()).json()).toEqual(waiting);
  for (const [url, method] of [
    [order, "GET"],
    [withdraw, "POST"],
  ] as const) {
    const reply = await app.request(url, { method, headers: headers(other.pass) });
    expect(reply.status).toBe(401);
    expect(await reply.json()).toEqual({ error: { code: "pass.invalid", params: {} } });
  }
  expect((await app.request(withdraw, { headers: headers() })).status).toBe(405);
  expect((await app.request(withdraw, { method: "POST" })).status).toBe(403);
  const read = () => app.request(order, { headers: { Authorization: headers().Authorization } });
  expect(await (await read()).json()).toEqual(waiting);
  const withdrawn = { ...waiting, state: "withdrawn" };
  const reply = await app.request(withdraw, { method: "POST", headers: headers() });
  expect(await reply.json()).toEqual(withdrawn);
  expect(await (await read()).json()).toEqual(withdrawn);
  expect(await (await send()).json()).toEqual(waiting);
});

it("keeps every reason and the original quote for a waiter reviewing a first order later", async () => {
  const { v, body, deps: base } = await orderFixture();
  const deps = { ...base, payFirstAvailable: async () => true };
  await db.update(floorZones).set({ tablePayFirst: true });
  const table = await inTx((tx) => createTable(tx, { label: "Garden", zoneId: v.zoneId }));
  const visit = await scan(table.id);
  await db.insert(guestTableOrders).values({
    tableId: table.id,
    phoneId: randomUUID(),
    submissionId: randomUUID(),
    dishes: 39,
    cents: 36000,
    sentAt: new Date(at.getTime() - 590000).toISOString(),
  });
  const options = await inTx(async (tx) => {
    const list = await createOptionList(
      tx,
      {
        name: "Cooking",
        customerName: null,
        kitchenName: null,
        active: true,
        defaultLabelId: null,
        labels: ["Rare", "Medium"].map((name) => ({
          name,
          customerName: { en: name + " customer" },
          kitchenName: name + " kitchen",
          available: true,
        })),
      },
      "en",
    );
    await writeProductModifiers(tx, v.productId.steak, [
      { kind: "extras", id: v.extrasListId },
      { kind: "options", id: list.id },
    ]);
    body.menuVersionId = await publishWorkingMenu(
      tx,
      (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!,
    );
    return [{ listId: list.id, labelId: list.labels[1]!.id }];
  });
  const result = await placeTableOrder({ ...deps, serving: () => true }, visit.pass, {
    ...body,
    table: {
      bill: { newBill: { name: null, knownSeated: false } },
      party: { guests: 2, allergies: [] },
    },
    dishes: [
      {
        ...body.dishes[0],
        quantity: 2,
        options,
        extras: [
          { listId: v.extrasListId, picks: [{ productId: v.productId.sauce, quantity: 1 }] },
        ],
      },
    ],
    expectedTotal: "47.00",
  });
  expect(result).toHaveProperty("state", "waiting");
  const later = new Date(at.getTime() + 90000);
  expect(await inTx((tx) => tableGuestOrders(tx, later))).toMatchObject([
    {
      arrivedAt: at.toISOString(),
      reasons: ["first", "dishes", "cents"],
      previous: { dishes: 39, cents: 36000 },
      dishes: 2,
      cents: 4700,
      lines: [
        {
          name: "Steak",
          quantity: 2,
          price: "47.00",
          options: ["Medium"],
          extras: [{ name: "Pepper sc", quantity: 1 }],
        },
      ],
    },
  ]);
  expect(await accept(deps, table.id, body.submissionId)).toHaveProperty("state", "pay");
  await inTx(async (tx) => {
    await updateProduct(tx, v.productId.sauce, { name: "New sauce" });
    await publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
  });
  expect(await payGuestOrder(deps, table.id, body.submissionId, async () => {})).toMatchObject({
    billId: expect.any(String),
  });
});

it("keeps a table with an unanswered order and explains why its room cannot be deleted", async () => {
  const { table, v } = await waitingFirstOrder();
  const impact = await inTx((tx) => floorDeletionFor([]).readImpact(tx, [v.zoneId], at));
  expect(impact.refusals).toContainEqual(
    expect.objectContaining({ code: "zone.order_in_progress" }),
  );
  expect((await inTx((tx) => removeLiveTables(tx, [], [table.id], at))).has(table.id)).toBe(true);
});

async function heldAtSeat(milk = false) {
  const fixture = await orderFixture();
  const { seat, visit, body, deps, v } = fixture;
  await inTx(async (tx) => {
    await tx.update(departments).set({ approvalCents: 2199 }).run();
    if (milk)
      await VENUE_SERVICE.writePartyAllergy(
        tx,
        seat.partyId,
        { answer: "allergies", guests: [{ who: "Seat four", allergens: { milk: {} } }] },
        ALEX,
      );
  });
  const send = (pass: string, submissionId: string) =>
    placeTableOrder({ ...deps, serving: () => true }, pass, { ...body, submissionId });
  expect(await send(visit.pass, body.submissionId)).toHaveProperty("state", "waiting");
  const other = await inTx((tx) => createTable(tx, { label: "Door", zoneId: v.zoneId }));
  return { ...fixture, send, other, id: body.submissionId };
}

it.each([true, false])(
  "shows the saved allergy answer on a later order (milk %s)",
  async (milk) => {
    await heldAtSeat(milk);
    const orders = await inTx((tx) => tableGuestOrders(tx, at));
    expect(orders).toMatchObject([{ allergies: milk ? ["milk"] : [] }]);
  },
);

it("lifts a decline when staff finish the table", async () => {
  const { seat, id } = await heldAtSeat();
  await inTx((tx) => declineTableOrder(tx, seat.tableId, id));
  expect(await inTx((tx) => tableGuestOrders(tx, at))).toHaveLength(1);
  const command = await billCommand(seat.partyId);
  await inTx((tx) => finishTable(tx, { ...command, partyId: seat.partyId }));
  expect(await inTx((tx) => tableGuestOrders(tx, at))).toEqual([]);
});

it("keeps the order waiting while a refund is underway", async () => {
  const { seat, id, v, deps, visit } = await heldAtSeat();
  await staffRefund(seat.tabId, v);
  expect(await accept(deps, seat.tableId, id)).toMatchObject({
    error: { code: "bill.refund_in_progress" },
  });
  expect(await tableOrderStatus(deps, visit.pass, id)).toHaveProperty("state", "waiting");
});

it("keeps the order for another Accept after a card payment is refused", async () => {
  const { seat, id, deps, visit } = await heldAtSeat();
  const payment = await seedPendingCardPayment(db, seat.tabId);
  expect(await accept(deps, seat.tableId, id)).toMatchObject({
    error: { code: "bill.payment_in_progress" },
  });
  expect(await tableOrderStatus(deps, visit.pass, id)).toHaveProperty("state", "waiting");
  await db
    .update(billPayments)
    .set({ state: "failed", failedAt: at.toISOString() })
    .where(eq(billPayments.id, payment));
  expect(await accept(deps, seat.tableId, id)).toHaveProperty("lineIds");
});

it.each([true, false])(
  "ends the old table's approval on moving the party (declined %s)",
  async (declined) => {
    const { seat, id, deps, visit, other } = await heldAtSeat();
    if (declined) await inTx((tx) => declineTableOrder(tx, seat.tableId, id));
    const command = await billCommand(seat.partyId);
    await inTx((tx) =>
      moveGuests(tx, deps.cfg, seat.partyId, other.id, { ...command, otherPartyId: null }),
    );
    expect(await inTx((tx) => tableGuestOrders(tx, at))).toEqual([]);
    expect(await tableOrderStatus(deps, visit.pass, id)).toHaveProperty(
      "state",
      declined ? "declined" : "refused",
    );
    expect(await accept(deps, seat.tableId, id)).toMatchObject({
      error: { code: "order.not_waiting" },
    });
  },
);

it("keeps an accepted order awaiting payment out of Review and lets another phone order", async () => {
  const { seat, id, deps, send } = await heldAtSeat();
  const [order] = await db.select().from(guestTableOrders);
  const pending = { ...order!.pending!, approved: true as const };
  await db.update(guestTableOrders).set({ pending }).where(eq(guestTableOrders.submissionId, id));

  expect(await inTx((tx) => tableGuestOrders(tx, at))).toEqual([]);
  const closed = { error: { code: "order.not_waiting" } };
  expect(await accept(deps, seat.tableId, id)).toMatchObject(closed);
  expect(await inTx((tx) => declineTableOrder(tx, seat.tableId, id))).toMatchObject(closed);
  const other = await scan(seat.tableId);
  expect(await send(other.pass, randomUUID())).toHaveProperty("state", "waiting");
});

it("shares the wait and decline across a seated party's tables", async () => {
  const { seat, id, other, send } = await heldAtSeat();
  await db.insert(partyTables).values({ partyId: seat.partyId, tableId: other.id });
  const phone = await scan(other.id);
  expect
    .soft(await send(phone.pass, randomUUID()))
    .toMatchObject({ error: { code: "table.waiting" } });
  await inTx((tx) => declineTableOrder(tx, seat.tableId, id));
  expect(await send(phone.pass, randomUUID())).toMatchObject({ error: { code: "table.declined" } });
});

it("shares the wait and decline across tables joined before seating", async () => {
  const { table, v, id, send } = await waitingFirstOrder();
  const other = await inTx((tx) => createTable(tx, { label: "Door", zoneId: v.zoneId }));
  await db.insert(tableMerges).values({ id: "pair", zoneId: v.zoneId, name: "Corner", seats: 4 });
  await db
    .update(diningTables)
    .set({ mergeId: "pair", mergeBeforeX: 1, mergeBeforeY: 1, mergeBeforeRotation: 0 })
    .where(inArray(diningTables.id, [table.id, other.id]));
  const phone = await scan(other.id);
  expect
    .soft(await send(phone.pass, randomUUID()))
    .toMatchObject({ error: { code: "table.waiting" } });
  await inTx((tx) => declineTableOrder(tx, table.id, id));
  expect(await send(phone.pass, randomUUID())).toMatchObject({ error: { code: "table.declined" } });
});

it.each([
  ["move", moveGuests],
  ["join", joinTables],
] as const)(
  "reopens a declined table when staff seat a party there with %s",
  async (_name, action) => {
    const { table, v, id } = await waitingFirstOrder();
    await inTx((tx) => declineTableOrder(tx, table.id, id));
    const { partyId } = await seated(v);
    const command = await billCommand(partyId);
    await inTx((tx) => action(tx, v.cfg, partyId, table.id, { ...command, otherPartyId: null }));
    expect(await inTx((tx) => tableGuestOrders(tx, at))).toEqual([]);
  },
);

it.each([1, 2])(
  "uses only a sole bill after staff seat the waiting guests (%i bills)",
  async (count) => {
    const { table, deps, id, visit } = await waitingFirstOrder();
    const { partyId, tabId } = await inTx((tx) =>
      seatTable(tx, deps.cfg, { tableId: table.id, guestCount: 3, operatorId: ALEX }),
    );
    if (count === 2) {
      const expectedPartyRevision = await revisionOf(partyId);
      await inTx((tx) => createPartyBill(tx, deps.cfg, partyId, { expectedPartyRevision }));
    }
    const reply = await accept(deps, table.id, id);
    if (count === 1) {
      expect(reply).toMatchObject({
        table: { guests: 3, bill: { billId: tabId, total: "22.00" }, bills: [{ billId: tabId }] },
      });
      expect(await firedTicketLineIds(partyId)).toHaveLength(1);
    } else {
      expect(reply).toMatchObject({ error: { code: "table.seated" } });
      expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
        state: "refused",
        reason: "table.seated",
      });
      expect(await firedTicketLineIds(partyId)).toEqual([]);
    }
  },
);

it("does not send to a different party when the waiting bill moves alone", async () => {
  const { seat, id, deps, v } = await heldAtSeat();
  const destination = await seated(v);
  await submit(v, seat.partyId, [{ release: "fire", lines: [line(v, "flan")] }]);
  const expectedPartyRevision = await revisionOf(seat.partyId);
  await inTx((tx) => createPartyBill(tx, v.cfg, seat.partyId, { expectedPartyRevision }));
  await inTx(async (tx) =>
    moveBill(
      tx,
      v.cfg,
      seat.tabId,
      { tableId: destination.tableId },
      {
        ...(await billCommand(seat.partyId)),
        partyId: seat.partyId,
        otherPartyId: destination.partyId,
        expectedOtherPartyRevision: await revisionOf(destination.partyId),
      },
    ),
  );
  expect(await accept(deps, seat.tableId, id)).toMatchObject({ error: { code: "visit.ended" } });
});

it("ends a waiting order on code replacement while the phone can still pay", async () => {
  const { seat, visit, body, deps } = await orderFixture();
  await limitToOneSteak();
  const send = (submissionId: string) =>
    placeTableOrder({ ...deps, serving: () => true }, visit.pass, { ...body, submissionId });
  expect(await send(randomUUID())).toHaveProperty("lineIds");
  const submissionId = randomUUID();
  expect(await send(submissionId)).toEqual({ state: "waiting", submissionId });
  await inTx((tx) => tableCodes(tx, ring, new Set([seat.tableId])));
  expect.soft(await tableOrderStatus(deps, visit.pass, submissionId)).toEqual({
    state: "refused",
    submissionId,
    reason: "visit.ended",
  });
  expect(await inTx((tx) => tableGuestOrders(tx, at))).toEqual([]);
  expect(
    await inTx((tx) => payingPhone(tx, { ring, pass: visit.pass, language: "en" }, at, seat.tabId)),
  ).toBe(visit.phoneId);
});

it("ends only the waiting orders of phones that scanned a replaced table", async () => {
  const { seat, id, visit, other, send, deps } = await heldAtSeat();
  await withdrawTableOrder(deps, visit.pass, id);
  const command = await billCommand(seat.partyId);
  await inTx((tx) =>
    moveGuests(tx, deps.cfg, seat.partyId, other.id, { ...command, otherPartyId: null }),
  );
  const submissionId = randomUUID();
  expect(await send(visit.pass, submissionId)).toHaveProperty("state", "waiting");
  await inTx((tx) => tableCodes(tx, ring, new Set([other.id])));
  expect(await tableOrderStatus(deps, visit.pass, submissionId)).toHaveProperty("state", "waiting");
  const orders = () => inTx((tx) => tableGuestOrders(tx, at));
  expect(await orders()).toMatchObject([{ submissionId, tableId: other.id }]);
  await inTx((tx) => tableCodes(tx, ring, new Set([seat.tableId])));
  expect(await orders()).toEqual([]);
});

it("keeps the first sent bill through Off without dispatching another dish", async () => {
  const { v, sendFirst, deps } = await orderFixture();
  const free = await inTx((tx) => createTable(tx, { label: "Free", zoneId: v.zoneId }));
  const { pass } = await scan(free.id);
  const send = (request = sendFirst) =>
    placeTableOrder({ ...deps, serving: () => true }, pass, request);
  const waiting = await send();
  expect(waiting).toEqual({ state: "waiting", submissionId: sendFirst.submissionId });
  const first = await accept(deps, free.id, sendFirst.submissionId);
  if (!("lineIds" in first)) throw new Error("Order refused");
  const billId = first.table.bill!.billId;
  const fresh = await scan(free.id);
  await db.update(floorZones).set({ tableOrdering: "off" });
  expect(await send()).toEqual(waiting);
  expect(await inTx((tx) => tableSummary(ring)(tx, pass, at, billId))).toMatchObject({
    table: {
      bill: { billId, owed: "22.00", courses: first.table.bill!.courses },
      ordering: { state: "menu_only" },
      bills: [{ billId }],
    },
  });
  const newcomer = await scan(free.id);
  expect(await inTx((tx) => tableSummary(ring)(tx, newcomer.pass, at))).toMatchObject({
    table: { bills: [], call: "not_offered" },
  });
  const next = { ...sendFirst, submissionId: randomUUID() };
  const closed = { status: 409, error: { code: "table.not_open" } };
  expect(await checkTableOrder(deps, pass, next)).toMatchObject(closed);
  expect(await send(next)).toMatchObject(closed);
  expect(await firedTicketLineIds(fresh.partyId!)).toEqual(first.lineIds);
});

function publishFishByWeight(v: Venue) {
  return inTx(async (tx) => {
    const [kg] = await tx.select().from(units).where(eq(units.seedKey, "kg"));
    await updateProduct(tx, v.productId.fish, { unitId: kg!.id });
    return publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
  });
}

it("sends two 200 g cuts to the kitchen once and keeps them separate on the table bill", async () => {
  const { v, seat, visit, body, deps } = await orderFixture();
  const menuVersionId = await publishFishByWeight(v);
  const request = {
    ...body,
    menuVersionId,
    expectedTotal: "7.20",
    dishes: ["a", "b"].map((key) => ({
      ...body.dishes[0]!,
      key,
      menuItemId: v.offer("fish"),
      quantity: 0.2,
    })),
  };
  const send = () => placeTableOrder({ ...deps, serving: () => true }, visit.pass, request);
  const first = await send();
  if (!("lineIds" in first)) throw new Error(JSON.stringify(first));
  const cut = { quantity: 0.2, hardwareUnit: "kg", price: "3.60" };
  expect(first.table.bill).toMatchObject({ total: "7.20", courses: [{ dishes: [cut, cut] }] });
  expect(await send()).toEqual(first);
  expect(await ticketsOf(seat.partyId)).toMatchObject([
    { quantity: 200, firedAt: expect.anything() },
    { quantity: 200, firedAt: expect.anything() },
  ]);
});

it("holds a first 200 g cut as one dish and keeps its weight on acceptance", async () => {
  const { v, sendFirst, deps } = await orderFixture();
  const free = await inTx((tx) => createTable(tx, { label: "Free", zoneId: v.zoneId }));
  const { pass } = await scan(free.id);
  const menuVersionId = await publishFishByWeight(v);
  const waiting = await placeTableOrder({ ...deps, serving: () => true }, pass, {
    ...sendFirst,
    menuVersionId,
    expectedTotal: "3.60",
    dishes: [{ ...sendFirst.dishes[0]!, menuItemId: v.offer("fish"), quantity: 0.2 }],
  });
  expect(waiting).toEqual({ state: "waiting", submissionId: sendFirst.submissionId });
  expect(await inTx((tx) => tableGuestOrders(tx, at))).toMatchObject([
    { reasons: ["first"], dishes: 1, lines: [{ quantity: 0.2, price: "3.60" }] },
  ]);
  const accepted = await accept(deps, free.id, sendFirst.submissionId);
  expect(accepted).toMatchObject({
    table: {
      bill: { courses: [{ dishes: [{ quantity: 0.2, hardwareUnit: "kg", price: "3.60" }] }] },
    },
  });
});

it("gives a second phone its own bill while the first pays", async () => {
  const { deps, table, visit, pay } = await approvedCheckout();
  await pay(visit.pass);
  const first = (await db.select().from(guestTableOrders).get())!;
  const other = await scan(table.id);
  const submissionId = randomUUID();
  expect(
    await placeTableOrder({ ...deps, serving: () => true }, other.pass, {
      ...first.pending!.body,
      submissionId,
      table: { bill: { billId: first.acceptedBillId }, party: null },
    }),
  ).toEqual({ state: "pay", submissionId });
  const second = await inTx((tx) => reserveApprovedOrder(tx, deps, other.pass, submissionId));
  expect(second).not.toBe(first.acceptedBillId);
  expect(await db.select().from(workingOrderLines)).toMatchObject([
    { workingOrderId: first.acceptedBillId },
    { workingOrderId: second },
  ]);
});

it.each(["payment", "cancellation"])(
  "keeps portions aligned after staff split a set (%s)",
  async (when) => {
    const checkout = await approvedCheckout(false, "chosen", true);
    const { visit, v, pay, paymentDeps, provider, page, recover } = checkout;
    const cancel = async (soldOut?: "fish" | "flan") => {
      const bill = (await db.select().from(guestTableOrders).get())!.acceptedBillId;
      const total = bill ? await inTx((tx) => storedOrderTotal(tx, bill)) : undefined;
      page.checkoutId = randomUUID();
      expect(await pay(visit.pass, "0.00", total)).toMatchObject({ payment: { state: "waiting" } });
      const { workingOrderId, billPaymentId } = (await db
        .select()
        .from(payments)
        .where(eq(payments.checkoutId, page.checkoutId))
        .get())!;
      if (soldOut)
        await inTx((tx) => updateProduct(tx, v.productId[soldOut], { available: false }));
      expect(await stopPhonePayment(paymentDeps, workingOrderId, billPaymentId!)).toBe("requested");
      expect(
        await settlePendingBillPayments({ ...paymentDeps, onlineProvider: async () => provider }),
      ).toMatchObject({ failed: 1, errors: [] });
      return workingOrderId;
    };
    const bill = await cancel();
    const rows = await db.select().from(workingOrderLines);
    const dish = rows.find((r) => r.productId === v.productId.cold)!;
    await inTx((tx) => cancelLine(tx, v.cfg, bill, dish.lineNo));
    const soldOut = () => inTx((tx) => updateProduct(tx, v.productId.cold, { available: false }));
    if (when === "cancellation") await soldOut();
    await cancel("fish");
    await cancel("flan");
    const left = await db.select().from(workingOrderLines);
    expect(left).toMatchObject([{ productId: v.productId.steak }]);
    page.checkoutId = randomUUID();
    await pay(visit.pass, "0.00", await inTx((tx) => storedOrderTotal(tx, bill)));
    if (when === "payment") await soldOut();
    expect(await recover()).toMatchObject({ received: 1, errors: [] });
    expect(await db.select().from(ticketItems)).toMatchObject([
      { workingOrderLineId: left[0]!.id },
    ]);
  },
);

it("keeps the unit of fish sold out before staff Pay", async () => {
  const { deps, id, table, v } = await approvedCheckout(false, "weight");
  await inTx((tx) => updateProduct(tx, v.productId.fish, { available: false }));
  expect(await payGuestOrder(deps, table.id, id, async () => {})).toMatchObject({
    billId: null,
    unavailable: [{ quantity: 0.2, hardwareUnit: "kg" }],
  });
});

it.each(["sold out", "period ended"])("staff Pay withdraws Lunch by name (%s)", async (why) => {
  const { deps, id, visit, table, v } = await approvedCheckout(false, "chosen");
  if (why === "sold out")
    await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
  else {
    await db
      .update(openingHours)
      .set({ startsAt: "12:00", endsAt: "13:05" })
      .where(eq(openingHours.kind, "period"));
    deps.now = () => new Date(at.getTime() + 360000);
  }
  expect(await payGuestOrder(deps, table.id, id, async () => {})).toEqual({
    billId: null,
    unavailable: [{ name: "Lunch", quantity: 1 }],
  });
  expect(
    await db.select().from(workingOrders).where(eq(workingOrders.source, "customer")),
  ).toMatchObject([{ status: "abandoned" }]);
  expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({ state: "withdrawn" });
});

it.each(["automatic", "third"] as const)(
  "requires fresh acceptance when steak sells out (%s)",
  async (kind) => {
    const { deps, id, table, v } = await approvedCheckout(false, kind, false, ["milk"]);
    await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
    const later = new Date(at.getTime() + 120000);
    const pay = () => payGuestOrder({ ...deps, now: () => later }, table.id, id, async () => {});
    expect(await pay()).toMatchObject({ billId: null, review: true });
    const total = kind === "automatic" ? "8.00" : "25.00";
    expect(await inTx((tx) => tableGuestOrders(tx, at))).toMatchObject([
      {
        submissionId: id,
        arrivedAt: later.toISOString(),
        priceChanged: true,
        cents: kind === "automatic" ? 800 : 2500,
        dishes: kind === "automatic" ? 1 : 2,
      },
    ]);
    expect(await accept(deps, table.id, id)).toEqual({ state: "pay", submissionId: id });
    const result = await pay();
    if (!("billId" in result) || !result.billId) throw new Error(JSON.stringify(result));
    expect(await inTx((tx) => storedOrderTotal(tx, result.billId!))).toBe(total);
    const party = (await scan(table.id)).partyId!;
    expect((await inTx((tx) => VENUE_SERVICE.readPartyAllergy(tx, party))).guests).toHaveLength(1);
  },
);

it("returns to review for a repriced automatic set when an unrelated dish sells out", async () => {
  const { deps, id, table, v } = await approvedCheckout(false, "third");
  await inTx(async (tx) => {
    await updateProduct(tx, v.productId.fish, { available: false });
    await updateMenuDetails(tx, (await listMenus(tx)).find((m) => m.name === "Lunch")!.id, {
      setPrice: "28.00",
    });
    await publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
  });
  expect(await payGuestOrder(deps, table.id, id, async () => {})).toMatchObject({
    billId: null,
    review: true,
  });
});

it.each(["decline", "joined decline", "withdraw", "expire", "refused", "joined", "paid"])(
  "handles fresh review after a change (%s)",
  async (end) => {
    const { deps, id, visit, table, v } = await approvedCheckout(false, true);
    const otherPartyId = (await scan(table.id)).partyId!;
    const seat = (await seatFor(otherPartyId))!;
    if (end.startsWith("joined")) await joinSeat(v, table, otherPartyId);
    else if (end === "paid") {
      await db
        .update(workingOrders)
        .set({ status: "settled", settledAt: at.toISOString() })
        .where(eq(workingOrders.id, seat.id));
    }
    await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
    const pay = () => payGuestOrder(deps, table.id, id, async () => {});
    expect(await pay()).toMatchObject({ review: true });
    if (end === "joined" || end === "paid") {
      expect(await accept(deps, table.id, id)).toHaveProperty("state", "pay");
      return expect(await pay()).toMatchObject({
        billId: end === "joined" ? seat.id : expect.any(String),
      });
    }
    if (end.endsWith("decline")) await inTx((tx) => declineTableOrder(tx, table.id, id));
    else if (end === "withdraw") await withdrawTableOrder(deps, visit.pass, id);
    else if (end === "expire") await inTx((tx) => tableGuestOrders(tx, new Date(visit.endsAt)));
    else {
      await inTx((tx) => updateProduct(tx, v.productId.cold, { available: false }));
      expect(await accept(deps, table.id, id)).toMatchObject({ error: { code: "order.changed" } });
    }
    expect(await db.select().from(guestTableOrders)).toMatchObject([{ pending: null }]);
    expect(
      await db.select().from(workingOrders).where(eq(workingOrders.source, "customer")),
    ).toMatchObject([{ status: "abandoned" }]);
  },
);

it("shows the sending phone each cut, with one price for Lunch", async () => {
  const { deps, table, id, v, visit } = await approvedCheckout(false, "chosen", true);
  const read = () => tableOrderStatus(deps, visit.pass, id);
  const lunch = { key: "lunch", price: "25.00" };
  for (const dish of ["flan", "fish"] as const) {
    await inTx((tx) => updateProduct(tx, v.productId[dish], { available: false }));
    expect(await payGuestOrder(deps, table.id, id, async () => {})).toMatchObject({ review: true });
    const revision =
      dish === "flan"
        ? { total: "43.00", lines: [lunch, { key: "fish", price: "18.00" }] }
        : { total: "25.00", lines: [lunch] };
    expect(await read()).toEqual({ state: "waiting", submissionId: id, revision });
    expect(await accept(deps, table.id, id)).toMatchObject({ state: "pay" });
    expect(await read()).toEqual({ state: "pay", submissionId: id, revision });
  }
});

it("returns a new allergy warning to the phone at repeat Accept", async () => {
  const { deps, table, id, v, visit } = await approvedCheckout(false, true, false, ["milk"]);
  await inTx((tx) => updateProduct(tx, v.productId.cold, { available: false }));
  expect(await payGuestOrder(deps, table.id, id, async () => {})).toMatchObject({ review: true });
  await inTx(async (tx) => {
    await updateProduct(tx, v.productId.steak, { allergens: { milk: {} } });
    await publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
  });
  expect(await accept(deps, table.id, id)).toMatchObject({ error: { code: "order.changed" } });
  expect(await tableOrderStatus(deps, visit.pass, id)).toEqual({
    state: "refused",
    submissionId: id,
    reason: "allergy",
  });
});

it.each(["milk", "eggs"])("rechecks the guest's milk allergy when steak gains %s", async (code) => {
  const { deps, table, id, v, visit } = await waitingFirstOrder(true, orderFixture(), ["milk"]);
  await accept(deps, table.id, id);
  const party = (await scan(table.id)).partyId!;
  await inTx(async (tx) => {
    await updateProduct(tx, v.productId.steak, { allergens: { [code]: {} } });
    await publishWorkingMenu(tx, (await VENUE_SERVICE.resolveZoneMainMenu(tx, v.zoneId, at))!);
  });
  const result = await payGuestOrder(deps, table.id, id, async () => {});
  if (code === "milk") {
    expect(result).toMatchObject({ billId: null, allergy: [{ name: "Steak", codes: ["milk"] }] });
    expect(await tableOrderStatus(deps, visit.pass, id)).toEqual({
      state: "refused",
      submissionId: id,
      reason: "allergy",
    });
    expect(await seatFor(party)).toMatchObject({ status: "abandoned" });
  } else {
    expect(result).toMatchObject({ billId: expect.any(String) });
    expect(await inTx((tx) => VENUE_SERVICE.readPartyAllergy(tx, party))).toMatchObject({
      guests: [{ who: "Online 1", allergens: { milk: {} } }],
    });
  }
});

it("keeps the booking credit after a phone sell-out before and after the card refund", async () => {
  const { visit, deps, basket, billId, pay, recover, v, paymentDeps } = await prepaidCheckout();
  await pay(visit.pass, "0.00", "20.00");
  for (const dish of ["cold", "steak"] as const)
    await inTx((tx) => updateProduct(tx, v.productId[dish], { available: false }));
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  await inTx((tx) => updateProduct(tx, v.productId.cold, { available: true }));
  const order = {
    ...basket,
    table: { bill: { billId }, party: null },
    submissionId: randomUUID(),
    dishes: basket.dishes.slice(1),
    expectedTotal: "8.00",
  };
  const quote = () => checkTableOrder(deps, visit.pass, order);
  expect.soft(await quote()).toMatchObject({ paid: "30.00", owed: "0.00" });
  await refundGuestHold(billId, "20.00", paymentDeps, v);
  expect(await quote()).toMatchObject({ paid: "10.00", owed: "0.00" });
  await placeTableOrder({ ...deps, serving: () => true }, visit.pass, order);
  expect(await tableOrderStatus(deps, visit.pass, order.submissionId)).not.toHaveProperty(
    "changes",
  );
});

async function foodBesidePhoneRefund(refundFirst = false, total = 24) {
  const { visit, v, billId, pay, recover, partyId, paymentDeps } = await prepaidCheckout();
  await pay(visit.pass, "0.00", "20.00");
  await inTx((tx) => updateProduct(tx, v.productId.steak, { available: false }));
  expect(await recover()).toMatchObject({ received: 1, errors: [] });
  expect.soft(await inTx((tx) => readBillBalance(tx, billId, { now: at }))).toMatchObject({
    overpaid: "22.00",
    received: "30.00",
  });
  if (refundFirst) await refundGuestHold(billId, "20.00", paymentDeps, v);
  await inTx(async (tx) => {
    await placeGroups(tx, v.cfg, partyId, {
      billId,
      operatorId: ALEX,
      intent: "pay-and-send",
      groups: [
        {
          release: "fire",
          lines: [
            line(v, "cold", "2"),
            ...(total > 24 ? [line(v, "water", String((total - 24) / 2))] : []),
          ],
        },
      ],
    });
    await releaseWhenNothingOwed(tx, paymentDeps, v.cfg, billId);
  });
  expect.soft(await inTx((tx) => readBillBalance(tx, billId, { now: at }))).toMatchObject({
    total: total.toFixed(2),
    received: refundFirst ? "10.00" : "30.00",
    outstanding: refundFirst ? "14.00" : (total - 30).toFixed(2),
    overpaid: total >= 30 || refundFirst ? "0.00" : "6.00",
  });
  return { billId, partyId, paymentDeps, v };
}

async function printWithBooking(
  { billId, partyId, paymentDeps, v }: Awaited<ReturnType<typeof foodBesidePhoneRefund>>,
  owed = "14.00",
) {
  const expectedPartyRevision = await revisionOf(partyId);
  await db
    .update(devices)
    .set({ receiptPrinterId: v.printerId })
    .where(eq(devices.id, v.cfg.origin.deviceId));
  const issued = await inTx(async (tx) =>
    endMeal(
      tx,
      paymentDeps,
      v.cfg,
      partyId,
      {
        billId,
        expectedPartyRevision,
        expectedEdits: [await readBillEditState(tx, billId)],
        submissionId: randomUUID(),
        printAnyway: true,
      },
      ALEX,
      null,
    ),
  );
  expect(issued.owed).toBe(owed);
}

it.each([24, 30, 34])("counts the phone money once on a €%i meal", async (total) => {
  const order = await foodBesidePhoneRefund(false, total);
  const { billId, paymentDeps, v } = order;
  if (total === 24)
    await expect(printWithBooking(order)).rejects.toMatchObject({ code: "bill.overpaid" });
  const deviceId = v.cfg.origin.deviceId;
  const operator =
    total === 24
      ? await refundGuestHold(billId, "6.00", paymentDeps, v)
      : { personId: ALEX, sessionId: await openTillSession(db, { personId: ALEX, deviceId }) };
  if (total === 34) await paySavedBillInCash(paymentDeps, v.cfg, operator, billId, "4.00");
  else
    await closeZeroBill(
      paymentDeps,
      v.cfg,
      billId,
      {
        ...billShare("cash", "0.00"),
        expectedEdit: await inTx((tx) => readBillEditState(tx, billId)),
      },
      operator,
    );
  expect(await inTx((tx) => readBillBalance(tx, billId, { now: at }))).toMatchObject({
    status: "settled",
    outstanding: "0.00",
    overpaid: "0.00",
  });
  expect(
    db.all(
      sql`select t.method,t.amount,s.total from tenders t join sales s on s.id=t.sale_id where s.working_order_id=${billId} order by t.method`,
    ),
  ).toEqual([
    { method: "card", amount: total === 24 ? 1400 : 2000, total: (total - 10) * 100 },
    ...(total === 34 ? [{ method: "cash", amount: 400, total: 2400 }] : []),
  ]);
});

it("excludes phone money refunded before staff add food", async () => {
  const order = await foodBesidePhoneRefund(true);
  const { billId, partyId, paymentDeps, v } = order;
  expect(await inTx((tx) => readBillBalance(tx, billId, { now: at }))).toMatchObject({
    received: "10.00",
    outstanding: "14.00",
    overpaid: "0.00",
  });
  expect(
    await inTx((tx) => readTillPartyBills(tx, paymentDeps, v.cfg, vi.fn(), partyId)),
  ).toMatchObject([{ workingOrderId: billId, outstanding: "14.00" }]);
  expect(await firedTicketLineIds(partyId)).toHaveLength(1);
  expect.soft(await inTx((tx) => readFindBill(tx, billId))).toMatchObject({
    paid: "10.00",
    stillOwed: "14.00",
  });
  await printWithBooking(order);
});

it.each(["printed", "left unpaid"])("counts the phone payment on a bill %s", async (stage) => {
  const order = await foodBesidePhoneRefund(false, 34);
  const { billId, partyId, paymentDeps, v } = order;
  await printWithBooking(order, "4.00");
  if (stage === "left unpaid") {
    const personId = await seedManager(db, { email: "shift@example.org", role: "admin" });
    const sessionId = await openTillSession(db, { deviceId: v.cfg.origin.deviceId, personId });
    const expectedPartyRevision = await revisionOf(partyId);
    await inTx(async (tx) =>
      recordUnpaidDeparture(
        tx,
        paymentDeps,
        v.cfg,
        partyId,
        {
          billId,
          expectedPartyRevision,
          expectedEdits: [await readBillEditState(tx, billId)],
          reason: "Left before paying",
        },
        { personId, sessionId, attempts: { throttle: createPinThrottle(), slot: "departure" } },
      ),
    );
  }
  await inTx(async (tx) => {
    expect.soft(await readBillBalance(tx, billId, { now: at })).toMatchObject({
      status: "placed",
      received: "30.00",
      outstanding: "4.00",
      overpaid: "0.00",
    });
    expect.soft(await outstandingBills(tx, await readVenueClock(tx), at)).toEqual([]);
  });
});

it.each(["name", "draft", "unsent"])(
  "cannot bypass a booking payment because of a bill %s",
  async (state) => {
    const { visit, deps, basket, billId, partyId, v, pay, initiate } = await prepaidCheckout();
    if (state === "name") await inTx((tx) => VENUE_SERVICE.setBillName(tx, billId, "Mia"));
    if (state === "draft")
      await inTx((tx) =>
        saveDraftForTest(tx, partyId, ALEX, {
          billId,
          draftId: null,
          revision: 0,
          lines: [line(v, "cold")],
        }),
      );
    if (state === "unsent")
      await inTx((tx) =>
        placeGroups(tx, v.cfg, partyId, {
          billId,
          operatorId: ALEX,
          intent: "pay-and-send",
          groups: [{ release: "fire", lines: [line(v, "cold")] }],
        }),
      );
    const order = {
      ...basket,
      submissionId: randomUUID(),
      table: { bill: { billId }, party: null },
    };
    if (state === "name") {
      expect(await checkTableOrder(deps, visit.pass, order)).toMatchObject({
        paid: "10.00",
        owed: "20.00",
      });
      expect(await pay(visit.pass, "0.00", "20.00")).toMatchObject({
        payment: { amount: "20.00" },
      });
      return;
    }
    const busy = { status: 409, error: { code: "bill.payment_in_progress" } };
    expect.soft(await checkTableOrder(deps, visit.pass, order)).toMatchObject(busy);
    expect(await pay(visit.pass, "0.00", "30.00")).toMatchObject(busy);
    expect(initiate).not.toHaveBeenCalled();
  },
);

it.each([
  ["0.00", "0.00"],
  ["5.00", "0.00"],
  ["12.00", "6.00"],
  ["20.00", "14.00"],
])(
  "uses the remaining credit after the whole round sells out (refunded: %s)",
  async (refunded, owed) => {
    const { visit, deps, id, basket, billId, pay, recover, v, paymentDeps, page } =
      await prepaidCheckout();
    await pay(visit.pass, "0.00", "20.00");
    const offer = async (available: boolean) => {
      for (const dish of ["cold", "steak"] as const)
        await inTx((tx) => updateProduct(tx, v.productId[dish], { available }));
    };
    await offer(false);
    expect(await recover()).toMatchObject({ received: 1, errors: [] });
    if (refunded !== "0.00") await refundGuestHold(billId, refunded, paymentDeps, v);
    await offer(true);
    const submissionId = randomUUID();
    const next = { ...basket, submissionId, table: { bill: { billId }, party: null } };
    Object.assign(page, { checkoutId: randomUUID() });
    expect(
      await checkTableOrder(deps, visit.pass, {
        ...next,
        dishes: [{ ...basket.dishes[1]!, quantity: 3 }],
        expectedTotal: "24.00",
      }),
    ).toMatchObject({ owed });
    if (refunded === "0.00") {
      expect(await checkTableOrder(deps, visit.pass, next)).toMatchObject({
        paid: "30.00",
        owed: "0.00",
      });
      expect(
        await placeTableOrder({ ...deps, serving: () => true }, visit.pass, next),
      ).toMatchObject({ table: { bill: { billId } } });
      expect(
        await db.select().from(billPayments).where(eq(billPayments.method, "card")),
      ).toHaveLength(1);
      return;
    }
    if (refunded !== "20.00") return;
    expect(await placeTableOrder({ ...deps, serving: () => true }, visit.pass, next)).toMatchObject(
      { state: "pay", owed: "20.00" },
    );
    expect(await pay(visit.pass, "0.00", "30.00", submissionId)).toMatchObject({
      status: 409,
      error: { code: "payment.amount_changed" },
    });
    expect(await pay(visit.pass, "0.00", "20.00", submissionId)).toMatchObject({
      payment: { amount: "20.00" },
    });
    await inTx((tx) => updateProduct(tx, v.productId.cold, { available: false }));
    expect(await recover(randomUUID())).toMatchObject({ received: 1, errors: [] });
    expect(await tableOrderStatus(deps, visit.pass, id)).toMatchObject({
      changes: { held: "20.00" },
    });
    expect(await tableOrderStatus(deps, visit.pass, submissionId)).toMatchObject({
      changes: { held: "8.00" },
    });
  },
);

it.each(["failed", "refunded", "received"])(
  "checks staff money before using credit (%s)",
  async (state) => {
    const { visit, billId, pay, v } = await prepaidCheckout();
    if (state === "failed") {
      const id = await seedPendingCardPayment(db, billId);
      await db
        .update(billPayments)
        .set({ state: "failed", failedAt: at.toISOString() })
        .where(eq(billPayments.id, id));
    } else if (state === "refunded") await staffRefund(billId, v, "full");
    if (state === "received") {
      await seedCashWithTip(db, billId, ALEX);
      expect(await pay(visit.pass, "0.00", "30.00")).toMatchObject({
        payment: { amount: "30.00" },
      });
      return;
    }
    expect(await pay(visit.pass, "0.00", "30.00")).toMatchObject({
      status: 409,
      error: { code: "payment.amount_changed" },
    });
    expect(await pay(visit.pass, "0.00", "20.00")).toMatchObject({ payment: { amount: "20.00" } });
  },
);

it("keeps the seated bill name when a covered order asks for a new name", async () => {
  const { visit, deps, id, basket, billId } = await prepaidCheckout();
  await withdrawTableOrder(deps, visit.pass, id, true);
  await inTx((tx) => VENUE_SERVICE.setBillName(tx, billId, "Mia"));
  const result = await placeTableOrder({ ...deps, serving: () => true }, visit.pass, {
    ...basket,
    submissionId: randomUUID(),
    table: { bill: { newBill: { knownSeated: true, name: "Leo" } }, party: null },
    dishes: basket.dishes.slice(1),
    expectedTotal: "8.00",
  });
  expect(result).toMatchObject({ table: { bill: { billId, name: "Mia" } } });
});

it.each(["waiting", "tip left"] as const)(
  "leaves the booking on its bill while a staff refund is incomplete (%s)",
  async (state) => {
    const { visit, billId, pay, v } = await prepaidCheckout();
    await staffRefund(billId, v, state);
    expect(await pay(visit.pass, "0.00", "30.00")).toMatchObject({
      payment: { amount: "30.00" },
    });
  },
);

it.each([
  { applied: 100, held: 100, tip: 0 },
  { applied: 0, held: 0, tip: 100 },
])(
  "counts booking credit alongside phone money applied to food or just a tip ($applied, $held)",
  async (amounts) => {
    const { visit, billId, pay } = await prepaidCheckout();
    await db.insert(billPayments).values({
      ...amounts,
      workingOrderId: billId,
      submissionId: randomUUID(),
      fingerprint: "phone contribution",
      kind: "contribution",
      method: "card",
      source: "customer",
      phoneId: visit.phoneId,
      state: "received",
      receivedAt: at.toISOString(),
    });
    const amount = amounts.applied ? "19.00" : "20.00";
    expect(await pay(visit.pass, "0.00", amount)).toMatchObject({
      payment: { amount },
    });
  },
);
