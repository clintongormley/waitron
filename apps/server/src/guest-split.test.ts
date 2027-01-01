import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import {
  billPayments,
  deviceProfiles,
  devices,
  floorZones,
  invoiceDeliveries,
  personRoles,
  refunds,
  roles,
  sales,
  serviceCommands,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments, type CheckoutRequest } from "@waitron/payments";
import { bookings } from "@waitron/bookings";
import { menuItems } from "@waitron/menu";
import { VENUE_SERVICE } from "./modules.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { addDish } from "./testing/added-dish.js";
import { issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingAdvanceServices } from "./booking-advance.js";
import { readBillEditState } from "./bill-editing.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { createCustomerMenuApp } from "./customer-menu-public.js";
import { collectionPaymentRoutes } from "./online-payment.js";
import { insertPartyBill } from "./parties.js";
import { mergeBills } from "./testing/bill-action-fixture.js";
import {
  billRefundFields,
  billShare,
  observedPaymentBody,
} from "./testing/bill-payment-fixture.js";
import {
  type BillVenue,
  cashPayment,
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  refundAsManager,
  seatedWith,
  send,
  takeContribution,
} from "./testing/bill-venue.js";
import { guestBuild } from "./testing/guest-build.js";
import { scanTable } from "./testing/guest-scan.js";
import { createTable } from "./testing/live-table.js";
import { setPhonePaymentForTest, setTipsForTest } from "./testing/payment-settings.js";
import {
  printed,
  reopenInPlace,
  split as reopenPrinted,
} from "./testing/split-after-print-fixture.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const FIVE = ["Octopus", "Octopus", "Octopus", "Octopus", "Octopus"];
const origin = "https://guest.example";
const start = (people: unknown, tip: unknown = null) => ({ kind: "start", people, tip });
const change = (people: unknown, tip: unknown = null, paid = 0) =>
  Object.assign(start(people, tip), { kind: "change", paid });
const ONE = { kind: "share", people: 1 };
const TWO = { kind: "share", people: 2 };
const EMAIL = { kind: "email", email: "guest@example.org", language: "en" };

async function table(...dishes: string[]) {
  const db = suite.db;
  const venue = await provisionBillVenue(db, { printReceipts: true });
  return phonesAt(venue, await seatedWith(venue, ...dishes));
}

async function phonesAt(
  venue: BillVenue,
  { tableId, tabId: billId, partyId }: { tableId: string; tabId: string; partyId: string },
) {
  const { db } = venue;
  const phone = await scanTable(db, tableId);
  await setPhonePaymentForTest(db, true, phone.ring);
  await setTipsForTest(db, true);
  const answers = new Map<string, object>();
  const checkout = ({ paymentRef }: CheckoutRequest) => ({
    state: "pending" as const,
    checkoutId: paymentRef,
    declined: false,
    url: "https://pay.example",
    ...answers.get(paymentRef),
  });
  const initiate = vi.fn(async (request: CheckoutRequest) => checkout(request));
  const provider = {
    provider: "sumup" as const,
    initiate,
    lookup: async (request: CheckoutRequest) => checkout(request),
    cancel: async () => "cancelled" as const,
  };
  const payment = {
    db,
    cfg: venue.cfg,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
    invoiceEmailAvailable: async () => true,
    onlineProvider: async () => provider,
  };
  const now = () => venue.clock.now().instant;
  const view = createPublicMenuView(
    db,
    "en",
    { zoneId: venue.zoneId, now, tables: { ring: phone.ring, annotators: [] }, payment },
    venue.cfg,
  );
  onTestFinished(() => view.close());
  const app = createCustomerMenuApp(
    await guestBuild(),
    { ...view, ...collectionPaymentRoutes(payment, phone.ring) },
    async () => true,
    () => {},
    undefined,
    async () => origin,
  );
  const post = async (
    body: unknown,
    pass = phone.pass,
    headers: Record<string, string> = {},
    path = "split",
  ) => {
    const reply = await app.request("/_order/api/" + path, {
      method: "POST",
      headers: {
        Origin: origin,
        Authorization: "Bearer " + pass,
        "Content-Type": "application/json",
        ...headers,
      },
      body: JSON.stringify(body),
    });
    return { status: reply.status, json: await reply.json() };
  };
  const set = (choice: unknown, submissionId: string = randomUUID(), pass = phone.pass) =>
    post({ submissionId, billId, set: choice }, pass);
  const read = async (id = billId, pass = phone.pass) => {
    const result = await view.ordering!.table!(pass, id);
    if ("error" in result) throw new Error(result.error);
    return result.table.bill!;
  };
  const rows = () => db.select().from(serviceCommands).where(eq(serviceCommands.scopeId, billId));
  /** Pays from `pass`, or from a phone that has paid nothing yet. */
  const pay = async (what: object, toBill: string, over: object = {}, id?: string, pass?: string) =>
    post(
      {
        submissionId: id ?? randomUUID(),
        table: { billId, what, toBill, tip: "0.00", receipt: { kind: "none" }, ...over },
      },
      pass ?? (await scanTable(db, tableId)).pass,
      {},
      "payments",
    );
  /** The id of a new payment for `people`, which stays pending until `settle` finds an answer. */
  const share = async (people: number, toBill: string, over: object = {}) => {
    const { json } = await pay({ kind: "share", people }, toBill, over);
    expect(json).toMatchObject({ payment: { state: "waiting", toBill } });
    return json.payment.paymentId as string;
  };
  const settle = async (paymentId: string, answer: object) => {
    answers.set(paymentId, answer);
    expect(await settlePendingBillPayments(payment)).toMatchObject({ errors: [] });
  };
  const back = (paymentId: string) => app.request("/_order/back/" + paymentId);
  /** The bill's payments as a waiter's till reads them. */
  const till = () => send(venue.app, venue.cookie, "GET", `/api/working-orders/${billId}/payments`);
  /** A till that showed `paid` people paid for says `people` are still to pay. */
  const count = (people: unknown, paid: unknown = 0, submissionId: unknown = randomUUID()) =>
    send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/guest-split`, {
      submissionId,
      people,
      paid,
    });
  const table = { db, venue, tableId, billId, partyId, phone };
  return { ...table, post, set, read, rows, pay, share, settle, back, initiate, till, count };
}

const refusal = (code: string, params: object = {}, status = 409) => ({
  status,
  json: { error: { code, params } },
});

const INVALID = refusal("request.invalid", { field: "body" }, 400);

async function seatedPrepaid(grossPrice: number) {
  const db = suite.db;
  const venue = await provisionBillVenue(db, { printReceipts: true });
  const { id: tableId } = await inTx(venue, (tx) =>
    createTable(tx, { label: "Dining 4", zoneId: venue.zoneId }),
  );
  const day = venueToday();
  const bookingId = await seedBooking(db, {
    tableId,
    ...(await bookingSlot(db, day, "14:00")),
    partySize: 2,
    contactName: "Mia",
    createdBy: venue.adminId,
  });
  const saleId = await issueBookingPayment(
    { venue },
    { bookingId, tableId, day },
    { invoice: "ticket", amount: "10.00" },
  );
  const seated = await send(venue.app, venue.cookie, "POST", `/api/tables/${tableId}/seat`, {
    bookingId,
  });
  expect(seated.status).toBe(200);
  const { partyId, tabId } = seated.json as { partyId: string; tabId: string };
  await inTx(venue, (tx) =>
    VENUE_SERVICE.writePartyAllergy(tx, partyId, { answer: "none", guests: [] }, venue.operatorId),
  );
  const dish = venue.offerFor("Octopus");
  await inTx(venue, async (tx) => {
    const { menuId } = await tx
      .update(menuItems)
      .set({ grossPrice })
      .where(eq(menuItems.id, dish))
      .returning({ menuId: menuItems.menuId })
      .get();
    await publishWorkingMenu(tx, menuId);
  });
  await addDish(venue, { partyId, tabId }, dish, "fire");
  return { db, venue, tableId, partyId, tabId, bookingId, saleId };
}

it.each([false, true])(
  "keeps the booking payment until the remaining cash is paid (reopen printed bill: %s)",
  async (reopen) => {
    const { db, venue, partyId, tabId, bookingId, saleId } = await seatedPrepaid(1400);
    const services = bookingAdvanceServices(venue.cfg, {
      ...venue,
      admission: testTradingAdmission(),
    });
    const payment = () => inTx(venue, (tx) => services.describeAdvances(tx, [saleId]));
    await printed(venue, { partyId, tabId });
    expect(await payment()).toMatchObject([{ usedOn: { countsOnOpenBill: true } }]);
    let current = tabId;
    if (reopen) {
      const result = await reopenPrinted(venue, tabId, venue.cookie);
      expect(result.status).toBe(200);
      current = result.json.billId as string;
      expect.soft(await payment()).toMatchObject([{ usedOn: { countsOnOpenBill: true } }]);
      expect(
        await db.select().from(bookings).where(eq(bookings.id, bookingId)).get(),
      ).toMatchObject({
        status: "seated",
      });
    }
    expect((await cashPayment(venue, venue.cookie, current, "4.00")).status).toBe(200);
    expect((await payment())[0]!.usedOn?.countsOnOpenBill).toBeUndefined();
    expect(await db.select().from(bookings).where(eq(bookings.id, bookingId)).get()).toMatchObject({
      status: "completed",
    });
  },
);

it("splits only what remains after staff seat a party with a booking payment", async () => {
  const { db, venue, tableId, partyId, tabId } = await seatedPrepaid(1750);
  const { read, set, share, settle, pay, initiate } = await phonesAt(venue, {
    tableId,
    partyId,
    tabId,
  });
  expect(await read()).toMatchObject({ total: "17.50", paid: "10.00", owed: "7.50" });
  expect(await set(start(2))).toMatchObject({ status: 200 });
  expect((await read()).split).toMatchObject({ shares: ["3.75", "3.75"] });
  expect((await pay(ONE, "8.75")).status).toBe(409);
  expect(initiate).not.toHaveBeenCalled();
  await settle(await share(1, "3.75"), { state: "paid", externalRef: "first" });
  expect(await read()).toMatchObject({ owed: "3.75", split: { left: 1, shares: ["3.75"] } });
  await settle(await share(1, "3.75", { receipt: EMAIL }), { state: "paid", externalRef: "last" });
  expect(await db.select({ total: sales.total }).from(sales).orderBy(sales.total)).toEqual([
    { total: 750 },
    { total: 1000 },
  ]);
});

it("starts a split once, and offers each person's share and tip in turn", async () => {
  const { set, read, rows, tableId, db } = await table(...FIVE);
  expect((await read()).split).toBeNull();
  const id = randomUUID();
  const split = {
    left: 3,
    paid: 0,
    paidSinceStart: 0,
    shares: ["33.34", "33.33", "33.33"],
    tips: ["3.33", "3.33", "3.33"],
    tip: { percent: 10 },
    tipsPaid: "0.00",
  };
  expect(await set(start(3, { percent: 10 }), id)).toMatchObject({
    status: 200,
    json: { table: { bill: { split } } },
  });
  expect(await set(start(3, { percent: 10 }), id)).toMatchObject({
    status: 200,
    json: { table: { bill: { split } } },
  });
  const other = await scanTable(db, tableId);
  expect(await set(start(3, { percent: 10 }), id, other.pass)).toEqual(
    refusal("submission.id_reused"),
  );
  expect(await set(start(4), id)).toEqual(refusal("submission.id_reused"));
  expect(await set(start(4), randomUUID(), other.pass)).toEqual(refusal("split.exists"));
  expect(await rows()).toMatchObject([{ kind: "guest.split", submissionId: id }]);
  expect((await read()).split).toEqual(split);
});

it("divides a typed tip, less the tips paid since on this bill and with chosen dishes", async () => {
  const { db, venue, billId, set, read, pay, share } = await table(...FIVE, "Croquettes");
  await takeContribution(venue, billId, "10.00", { method: "card", tip: "2.00" });
  await set(start(3, { amount: "10.00" }));
  expect((await read()).split).toMatchObject({ tips: ["3.34", "3.33", "3.33"] });
  await share(1, "33.34", { tip: "6.00" });
  expect((await read()).split).toEqual({
    left: 2,
    paid: 1,
    paidSinceStart: 1,
    shares: ["33.33", "33.33"],
    tips: ["2.00", "2.00"],
    tip: { amount: "10.00" },
    tipsPaid: "6.00",
  });
  const [dish] = await db
    .select({ id: workingOrderLines.id })
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  const dishes = { kind: "dishes", lines: [{ lineId: dish!.id, quantity: 1 }] };
  expect(await pay(dishes, "20.00", { tip: "1.00", receipt: EMAIL })).toMatchObject({
    json: { payment: { state: "waiting" } },
  });
  expect((await read()).split).toEqual({
    left: 2,
    paid: 1,
    paidSinceStart: 1,
    shares: ["23.33", "23.33"],
    tips: ["1.50", "1.50"],
    tip: { amount: "10.00" },
    tipsPaid: "7.00",
  });
  await setTipsForTest(db, false);
  expect((await read()).split).toMatchObject({ left: 2, tips: ["0.00", "0.00"], tip: null });
});

it("holds people with their money, and gives both back only when the payment stops", async () => {
  const { db, set, read, rows, post, share, settle, back, phone, pay } = await table(...FIVE);
  await set(start(5, { amount: "10.00" }));
  const { json } = await pay(TWO, "40.00", { tip: "1.00" }, undefined, phone.pass);
  const { paymentId } = json.payment;
  const held = {
    owed: "60.00",
    split: { left: 3, shares: ["20.00", "20.00", "20.00"], tips: ["2.00", "2.00", "2.00"] },
  };
  expect(await read()).toMatchObject(held);
  expect(await rows()).toMatchObject([
    { kind: "guest.split" },
    { kind: "guest.share", result: { value: { people: 2 } } },
  ]);
  await settle(paymentId, { declined: true });
  expect(await read()).toMatchObject({ ...held, payments: [{ paymentId, declined: true }] });
  expect(await post({}, phone.pass, {}, `payments/${paymentId}/stop`)).toMatchObject({
    json: { payment: { state: "stopped" } },
  });
  const given = { owed: "100.00", split: { left: 5, tips: Array(5).fill("2.00") } };
  expect(await read()).toMatchObject(given);
  await settle(paymentId, { state: "paid", externalRef: "late" });
  await back(paymentId);
  expect(await db.select().from(payments)).toMatchObject([
    { state: "failed", externalRef: "late" },
  ]);
  expect(await read()).toMatchObject(given);
  await settle(await share(1, "20.00"), { state: "paid", externalRef: "paid" });
  expect(await read()).toMatchObject({ paid: "20.00", owed: "80.00", split: { left: 4 } });
});

it("counts one person for a till share, and none for a till payment of another amount", async () => {
  const { db, venue, billId, set, read } = await table(...FIVE);
  await set(start(5));
  await takeContribution(venue, billId, "10.00");
  expect((await read()).split).toMatchObject({ left: 5, shares: Array(5).fill("18.00") });
  const path = `/api/working-orders/${billId}/payments`;
  const share = await observedPaymentBody(db, path, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 5,
    method: "cash",
    tendered: "18.00",
    applied: "18.00",
    tip: "0.00",
  });
  expect(await send(venue.app, venue.cookie, "POST", path, share)).toMatchObject({ status: 200 });
  expect((await read()).split).toMatchObject({ left: 4, shares: Array(4).fill("18.00") });
});

it("counts a till share until its money has all been given back", async () => {
  const { db, venue, billId, set, read } = await table(...FIVE);
  await set(start(5, { amount: "10.00" }));
  const path = `/api/working-orders/${billId}/payments`;
  const cash = { method: "cash", tendered: "20.00", applied: "20.00", tip: "0.00" };
  const share = async () => {
    const asked = { submissionId: randomUUID(), kind: "share", shareOf: 5, ...cash };
    const sent = await observedPaymentBody(db, path, asked);
    const { json } = await send(venue.app, venue.cookie, "POST", path, sent);
    return (json.payment as { id: string }).id;
  };
  const id = await share();
  const partial = await refundAsManager(venue, billId, id, "5.00");
  expect(partial.status).toBe(200);
  expect(partial.json).toMatchObject({
    balance: { split: { left: 4, shares: Array(4).fill("21.25") } },
  });
  expect((await read()).split).toMatchObject({ left: 4, shares: Array(4).fill("21.25") });
  const rest = await refundAsManager(venue, billId, id, "15.00");
  expect(rest.status).toBe(200);
  const shares = Array(5).fill("20.00");
  const all = { left: 5, paid: 0, paidSinceStart: 0, shares, tips: Array(5).fill("2.00") };
  expect(rest.json).toMatchObject({ balance: { split: all } });
  expect(await read()).toMatchObject({ owed: "100.00", split: all });
  const billPaymentId = await share();
  const by = { authorizedBy: venue.adminId, requestedBy: venue.operatorId };
  await db.insert(refunds).values({
    ...{ billPaymentId, ...billRefundFields(db, venue.cfg.nodeId, billPaymentId), ...by },
    ...{ submissionId: randomUUID(), fingerprint: "f", reason: "r", deviceId: venue.device2Id },
    ...{ appliedAmount: 2000, state: "pending", source: "device" },
  });
  expect((await read()).split).toMatchObject({ left: 4, paid: 1 });
});

it("gives back the person and tip of a till card payment staff chose to replace", async () => {
  const { db, venue, billId, set, read } = await table(...FIVE);
  await set(start(5, { amount: "10.00" }));
  const card = { workingOrderId: billId, submissionId: randomUUID(), fingerprint: "card" };
  const money = { method: "card", applied: 2000, tip: 400, state: "pending" } as const;
  const by = {
    requestedBy: venue.operatorId,
    source: "device",
    deviceId: venue.device2Id,
  } as const;
  await db.insert(billPayments).values({ ...card, ...money, ...by, kind: "share", shareOf: 5 });
  expect((await read()).split).toMatchObject({ left: 4, tips: Array(4).fill("1.50") });
  const readerChosenAt = new Date().toISOString();
  await db
    .update(billPayments)
    .set({ readerChoice: "replace", readerChosenBy: venue.operatorId, readerChosenAt });
  expect(await read()).toMatchObject({
    owed: "100.00",
    split: { left: 5, tips: Array(5).fill("2.00") },
  });
});

it("changes who is left, with the tip sent again, even after the clock goes back", async () => {
  const { set, read, rows, share } = await table(...FIVE);
  expect(await set(change(2))).toEqual(refusal("split.none"));
  await set(start(4, { amount: "10.00" }));
  await share(1, "25.00", { tip: "1.00" });
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() - 60_000 });
  onTestFinished(() => void vi.useRealTimers());
  const id = randomUUID();
  expect(await set(change(3, { amount: "10.00" }), id)).toMatchObject({
    status: 200,
    json: { table: { bill: { split: { left: 2, shares: ["37.50", "37.50"] } } } },
  });
  expect(await set(change(3, { amount: "10.00" }), id)).toMatchObject({ status: 200 });
  expect((await read()).split).toMatchObject({ left: 2, tips: ["3.33", "3.33"] });
  expect(await set(change(1, { amount: "10.00" }))).toMatchObject({ status: 200 });
  expect((await read()).split).toEqual({
    left: 1,
    paid: 1,
    paidSinceStart: 1,
    shares: ["75.00"],
    tips: ["5.00"],
    tip: { amount: "10.00" },
    tipsPaid: "1.00",
  });
  const totals = (await rows()).flatMap(({ kind, result }) =>
    kind === "guest.split" ? [(result.value as { total: number }).total] : [],
  );
  expect(totals.sort()).toEqual([2, 3, 4]);
});

it("corrects a mistyped number and tip for everybody, even when two phones save them", async () => {
  const { set, read } = await table(...FIVE);
  await set(start(4, { amount: "1000.00" }));
  for (let phone = 0; phone < 2; phone++)
    expect(await set(change(5, { amount: "10.00" }))).toMatchObject({ status: 200 });
  expect(await set(change(5, null, 2000))).toMatchObject({ status: 400 });
  const tips = Array(5).fill("2.00");
  expect((await read()).split).toMatchObject({ tips, tip: { amount: "10.00" } });
});

it("takes tips paid in the split, and none from before it, off a total typed later", async () => {
  const { venue, billId, set, read, share } = await table(...FIVE);
  await takeContribution(venue, billId, "20.00", { method: "card", tip: "2.00" });
  await set(start(4, { percent: 10 }));
  await share(1, "20.00", { tip: "3.00" });
  expect((await read()).split).toMatchObject({ tip: { percent: 10 }, tipsPaid: "3.00" });
  for (const [amount, tip] of [
    ["12.00", "3.00"],
    ["15.00", "3.75"],
  ])
    expect(await set(change(3, { amount }, 1))).toMatchObject({
      status: 200,
      json: { table: { bill: { split: { left: 3, tips: [tip, tip, tip], tip: { amount } } } } },
    });
  await set(change(3, { percent: 10 }, 1));
  const tips = ["2.00", "2.00", "2.00"];
  expect((await read()).split).toMatchObject({ tips, tip: { percent: 10 } });
});

it("divides a typed tip by everybody in the split, and nobody who paid before it", async () => {
  const { db, venue, billId, set, read, share } = await table(...FIVE);
  const path = `/api/working-orders/${billId}/payments`;
  const cash = { method: "cash", tendered: "20.00", applied: "20.00", tip: "0.00" };
  const earlier = { submissionId: randomUUID(), kind: "share", shareOf: 5, ...cash };
  const sent = await observedPaymentBody(db, path, earlier);
  expect(await send(venue.app, venue.cookie, "POST", path, sent)).toMatchObject({ status: 200 });
  await set(start(4, { amount: "10.00" }));
  await share(1, "20.00");
  const tips = Array(3).fill("2.50");
  expect((await read()).split).toMatchObject({ left: 3, paid: 2, paidSinceStart: 1, tips });
  await set(change(4, { amount: "10.00" }, 2));
  expect((await read()).split).toMatchObject({ left: 4, tips: Array(4).fill("2.00") });
});

it("refuses a change that chooses a tip while tips are off, writing nothing", async () => {
  const { db, set } = await table(...FIVE);
  await set(start(3, { percent: 10 }));
  await setTipsForTest(db, false);
  const before = await tableSnapshot(db);
  expect(await set(change(2, { percent: 10 }))).toEqual(refusal("bill.tip_not_allowed"));
  expect(await tableSnapshot(db)).toEqual(before);
  expect(await set(change(2))).toMatchObject({ status: 200 });
});

it("ends when nobody is left or less than a cent each is owed, and can start again", async () => {
  const { venue, billId, set, read, share } = await table(...FIVE);
  await set(start(2));
  await share(2, "50.00");
  expect((await read()).split).toBeNull();
  expect(await set(change(2))).toEqual(refusal("split.none"));
  await set(start(3));
  expect((await read()).split).toMatchObject({ left: 3 });
  await takeContribution(venue, billId, "49.98");
  expect(await read()).toMatchObject({ owed: "0.02", split: null });
  expect(await set(start(3))).toEqual(refusal("request.invalid", { field: "set.people" }, 400));
  expect(await set(start(2))).toMatchObject({ status: 200 });
  expect(await set(change(3, null, 2))).toEqual(
    refusal("request.invalid", { field: "set.people" }, 400),
  );
  expect((await read()).split).toMatchObject({ left: 2, shares: ["0.01", "0.01"] });
});

it.each([
  [{ set: start(1) }, "set.people"],
  [{ set: start(1000) }, "set.people"],
  [{ set: start(2.5) }, "set.people"],
  [{ set: change(0) }, "set.people"],
  [{ set: change("2") }, "set.people"],
  [{ set: { kind: "start", people: 2 } }, "set.tip"],
  [{ set: { kind: "change", people: 2 } }, "set.tip"],
  [{ set: { kind: "change", people: 2, tip: null } }, "set.paid"],
  [{ set: change(2, null, -1) }, "set.paid"],
  [{ set: change(2, null, 0.5) }, "set.paid"],
  [{ set: start(2, { percent: 101 }) }, "set.tip"],
  [{ set: start(2, { percent: "10" }) }, "set.tip"],
  [{ set: start(2, { amount: "1" }) }, "set.tip"],
  [{ set: start(2, { amount: "1.00", percent: 50 }) }, "set.tip"],
  [{ set: { kind: "end" } }, "set"],
  [{ set: null }, "set"],
  [{ submissionId: "one" }, "submissionId"],
  [{ billId: null }, "billId"],
  [{ billId: "unknown" }, "billId"],
])("refuses %j as a malformed %s", async (over, field) => {
  const { db, billId, post } = await table("Octopus");
  const before = await tableSnapshot(db);
  const body = { submissionId: randomUUID(), billId, set: start(2), ...over };
  expect(await post(body)).toEqual(refusal("request.invalid", { field }, 400));
  expect(await tableSnapshot(db)).toEqual(before);
});

it("answers only a signed visit on the menu's own page", async () => {
  const { post, billId } = await table("Octopus");
  const body = { submissionId: randomUUID(), billId, set: start(2) };
  expect(await post(body, undefined, { Origin: "https://other.example" })).toEqual(
    refusal("request.foreign", {}, 403),
  );
  expect(await post(body, "invalid")).toEqual(refusal("pass.invalid", {}, 401));
});

it.each(["printed", "reopened", "copied", "tips off", "not offered"])(
  "refuses a split on a bill %s, writing nothing",
  async (state) => {
    const { db, venue, billId, partyId, set, read } = await table("Octopus");
    if (state === "tips off") {
      await setTipsForTest(db, false);
      expect(await set(start(2, { percent: 0 }))).toMatchObject({ status: 200 });
      await db.delete(serviceCommands).where(eq(serviceCommands.kind, "guest.split"));
    } else if (state === "not offered") await setPhonePaymentForTest(db, false);
    else {
      expect(await set(start(2))).toMatchObject({ status: 200 });
      if (state === "copied") await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
      else await printed(venue, { partyId, tabId: billId });
      if (state === "reopened") expect((await reopenInPlace(venue, billId)).status).toBe(200);
    }
    expect((await read()).split).toBeNull();
    const before = await tableSnapshot(db);
    expect(await set(start(2, { amount: "1.00" }))).toEqual(
      state === "copied"
        ? refusal("copied_bill.unanswered")
        : state === "tips off"
          ? refusal("bill.tip_not_allowed")
          : state === "not offered"
            ? refusal("payment.not_offered")
            : refusal("bill.closed", { billId }),
    );
    expect(await tableSnapshot(db)).toEqual(before);
  },
);

it.each(["restore", "emergency_switch"] as const)(
  "forgets a copied bill's split after a %s, also once staff answer normal",
  async (marking) => {
    const { venue, billId, set, read, rows } = await table("Octopus");
    await set(start(2));
    await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, marking));
    await inTx(venue, async (tx) => {
      const [bill] = await tx.select().from(workingOrders).where(eq(workingOrders.id, billId));
      const request = {
        expectedRevision: bill!.revision,
        expectedEdit: await readBillEditState(tx, billId),
        answer: "normal" as const,
      };
      const deps = { ...venue, admission: testTradingAdmission() };
      await answerCopiedBill(tx, deps, venue.cfg, billId, request, venue.operatorId);
    });
    expect((await read()).split).toBeNull();
    expect(await rows()).toEqual([]);
    expect(await set(start(2))).toMatchObject({ status: 200 });
  },
);

it("keeps the split when the party moves, and the remaining bill's when bills merge", async () => {
  const { venue, billId, partyId, set, post, read } = await table(...FIVE);
  await set(start(3));
  const other = await inTx(venue, (tx) => createTable(tx, { label: "Door", zoneId: venue.zoneId }));
  const moved = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/move`, {
    toTableId: other.id,
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    otherPartyId: null,
  });
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
  const spare = await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, partyId));
  const command = {
    operatorId: venue.operatorId,
    expectedPartyRevision: await partyRevisionOf(venue, billId),
  };
  await inTx(venue, (tx) => mergeBills(tx, venue.cfg, billId, spare, command));
  expect((await read()).split).toMatchObject({ left: 3 });
  expect(await post({ submissionId: randomUUID(), billId: spare, set: start(2) })).toEqual(
    refusal("bill.closed", { billId: spare }),
  );
});

it("keeps one of two splits started at once", async () => {
  const { set, read, rows } = await table(...FIVE);
  const replies = await Promise.all([set(start(3)), set(start(4))]);
  const winner = replies.findIndex(({ status }) => status === 200);
  expect(replies[1 - winner]).toEqual(refusal("split.exists"));
  expect(await rows()).toHaveLength(1);
  expect((await read()).split).toMatchObject({ left: [3, 4][winner] });
});

it.each([
  ["33.33", "0.00"],
  ["30.00", "3.33"],
])("lets one of two phones pay the last share when both send %s at once", async (sum, owed) => {
  const { db, tableId, set, read, rows, pay, share } = await table(...FIVE);
  await set(start(3));
  await share(2, "66.67");
  const phones = [await scanTable(db, tableId), await scanTable(db, tableId)];
  const replies = await Promise.all(
    phones.map(({ pass }) => pay(ONE, sum, { receipt: EMAIL }, undefined, pass)),
  );
  const winner = replies.findIndex(({ status }) => status === 200);
  expect(replies[winner]).toMatchObject({ json: { payment: { state: "waiting", toBill: sum } } });
  expect(replies[1 - winner]).toEqual(refusal("split.none"));
  expect(await read()).toMatchObject({ owed, split: null });
  expect(await db.select().from(billPayments)).toHaveLength(2);
  expect((await rows()).filter(({ kind }) => kind === "guest.share")).toHaveLength(2);
});

it.each(["bill_payments", "service_commands", "payments"])(
  "saves the payment and its people together or not at all when %s refuses the write",
  async (name) => {
    const { db, tableId, set, read, pay, initiate } = await table(...FIVE);
    await set(start(3));
    const { pass } = await scanTable(db, tableId);
    const before = await tableSnapshot(db);
    const id = randomUUID();
    await db.execute(
      sql.raw(`create trigger refuse_share before insert on ${name}
        begin select raise(abort, 'refused share'); end`),
    );
    const refused = await pay(TWO, "66.67", {}, id, pass).finally(() =>
      db.execute(sql`drop trigger refuse_share`),
    );
    expect(refused.status).toBe(503);
    expect(await tableSnapshot(db)).toEqual(before);
    expect(initiate).not.toHaveBeenCalled();
    expect(await pay(TWO, "66.67", {}, id, pass)).toMatchObject({ status: 200 });
    expect((await read()).split).toMatchObject({ left: 1 });
  },
);

it("takes only the share off the bill when a guest pays more, and the rest is their tip", async () => {
  const { set, read, pay, share } = await table(...FIVE, "Octopus");
  await set(start(4));
  await share(1, "30.00");
  expect(await read()).toMatchObject({ owed: "90.00", split: { left: 3 } });
  expect(await pay(ONE, "30.00", { tip: "20.00" })).toMatchObject({
    json: { payment: { amount: "50.00", toBill: "30.00", tip: "20.00" } },
  });
  expect(await read()).toMatchObject({
    owed: "60.00",
    split: { left: 2, shares: ["30.00", "30.00"] },
  });
});

it("counts a guest who pays less than their share, and shares the difference", async () => {
  const { set, read, share } = await table(...FIVE.slice(1), "Croquettes");
  await set(start(3));
  await share(1, "20.00");
  expect(await read()).toMatchObject({
    owed: "70.00",
    split: { left: 2, shares: ["35.00", "35.00"] },
  });
});

it("closes the bill with one emailed receipt when the last person pays what is owed", async () => {
  const { db, billId, set, read, pay, share, settle } = await table(...FIVE);
  await set(start(3));
  await settle(await share(2, "66.67"), { state: "paid", externalRef: "first" });
  expect(await read()).toMatchObject({ owed: "33.33", split: { left: 1, shares: ["33.33"] } });
  expect(await pay(ONE, "33.33")).toEqual(refusal("payment.receipt_needed"));
  expect(await db.select().from(sales)).toEqual([]);
  const last = await share(1, "33.33", { receipt: EMAIL });
  await settle(last, { state: "paid", externalRef: "last" });
  expect(await db.select().from(sales)).toMatchObject([{ workingOrderId: billId, total: 10000 }]);
  expect(await db.select().from(invoiceDeliveries)).toMatchObject([
    { medium: "email", recipient: "guest@example.org" },
  ]);
});

it("shares again after a dish is added, and refuses only an old share it cannot take", async () => {
  const { db, venue, tableId, partyId, billId, set, read, pay, share } = await table(...FIVE);
  await set(start(3));
  await share(1, "33.34");
  const added = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    submissionId: randomUUID(),
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    groups: [
      { release: "fire", lines: [{ menuItemId: venue.offerFor("Octopus"), quantity: "1" }] },
    ],
  });
  expect(added.status, JSON.stringify(added.json)).toBe(200);
  const shared = { owed: "86.66", split: { left: 2, shares: ["43.33", "43.33"] } };
  expect(await read()).toMatchObject(shared);
  const { pass } = await scanTable(db, tableId);
  const before = await tableSnapshot(db);
  for (const [toBill, tip] of [
    ["33.33", "3.33"],
    ["43.34", "0.00"],
    ["0.00", "0.00"],
  ] as const)
    expect(await pay(ONE, toBill, { tip }, undefined, pass)).toEqual(
      refusal("payment.amount_changed", { owed: "86.66", toBill: "43.33" }),
    );
  expect(await tableSnapshot(db)).toEqual(before);
  await share(1, "33.33");
  expect(await read()).toMatchObject({ owed: "53.33", split: { left: 1 } });
});

it("takes a repeated share once, and refuses its id for anything else", async () => {
  const { db, set, read, rows, pay, initiate, phone } = await table(...FIVE);
  const splitId = randomUUID();
  await set(start(3), splitId);
  expect(await pay(ONE, "33.34", {}, splitId, phone.pass)).toEqual(refusal("submission.id_reused"));
  const id = randomUUID();
  const first = await pay(ONE, "33.34", {}, id, phone.pass);
  expect(first).toMatchObject({ status: 200, json: { payment: { state: "waiting" } } });
  expect(await pay(ONE, "33.34", {}, id, phone.pass)).toEqual(first);
  expect(await pay(TWO, "33.34", {}, id, phone.pass)).toEqual(refusal("submission.id_reused"));
  expect(await pay({ kind: "amount" }, "33.34", {}, id, phone.pass)).toEqual(
    refusal("submission.id_reused"),
  );
  expect(await set(change(3), id)).toEqual(refusal("submission.id_reused"));
  expect(await read()).toMatchObject({ owed: "66.66", split: { left: 2 } });
  expect(await db.select().from(billPayments)).toHaveLength(1);
  expect(await rows()).toHaveLength(2);
  expect(initiate).toHaveBeenCalledOnce();
});

it.each([
  ["without a split", ONE, "20.00", "0.00", refusal("split.none")],
  ["for too many", { ...ONE, people: 4 }, "60.00", "0.00", refusal("split.too_many", { left: 3 })],
  ["with tips off", ONE, "20.00", "1.00", refusal("bill.tip_not_allowed")],
  ["once printed", ONE, "20.00", "0.00", null],
  ["for nobody", { ...ONE, people: 0 }, "20.00", "0.00", INVALID],
  ["with more in it", { ...ONE, tip: "1.00" }, "20.00", "0.00", INVALID],
] as const)("refuses a share %s, writing nothing", async (state, what, toBill, tip, expected) => {
  const { db, venue, tableId, partyId, billId, set, pay, initiate } = await table(...FIVE.slice(2));
  if (state !== "without a split") await set(start(3));
  if (state === "with tips off") await setTipsForTest(db, false);
  const { pass } = await scanTable(db, tableId);
  if (state === "once printed") await printed(venue, { partyId, tabId: billId });
  const before = await tableSnapshot(db);
  const reply = await pay(what, toBill, { tip }, undefined, pass);
  expect(reply).toEqual(expected ?? refusal("bill.closed", { billId }));
  expect(await tableSnapshot(db)).toEqual(before);
  expect(initiate).not.toHaveBeenCalled();
});

it("gives a till the phones' split, and nothing on a bill without one", async () => {
  const { set, read, till, venue, partyId, billId } = await table(...FIVE);
  expect((await till()).json).not.toHaveProperty("split");
  await set(start(3, { percent: 10 }));
  const { status, json } = await till();
  expect(status).toBe(200);
  expect(json.split).toMatchObject({ left: 3, paid: 0, tips: ["3.33", "3.33", "3.33"] });
  expect(json.split).toEqual((await read()).split);
  const sources = await send(
    venue.app,
    venue.cookie,
    "GET",
    `/api/parties/${partyId}/split-sources`,
  );
  expect(sources.json.bills).toMatchObject([{ billId, balance: { split: json.split } }]);
});

it("answers a till's share with who is left, sent once or twice", async () => {
  const { venue, billId, set } = await table(...FIVE);
  await set(start(4, { percent: 10 }));
  const share = {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 4,
    method: "cash",
    tendered: "25.00",
    applied: "25.00",
    tip: "0.00",
  };
  const split = {
    left: 3,
    paid: 1,
    shares: ["25.00", "25.00", "25.00"],
    tips: ["2.50", "2.50", "2.50"],
  };
  const path = `/api/working-orders/${billId}/payments`;
  for (let sent = 0; sent < 2; sent++)
    expect(await send(venue.app, venue.cookie, "POST", path, share)).toMatchObject({
      status: 200,
      json: { balance: { outstanding: "75.00", split } },
    });
});

it("starts four shares from the till once before anyone pays", async () => {
  const { venue, count, till, read, rows, db, tableId, billId } = await table(...FIVE);
  const other = await scanTable(db, tableId);
  venue.app = venue.appWith({ invoiceEmailAvailable: async () => true });
  const id = randomUUID();
  const split = { left: 4, paid: 0, shares: Array(4).fill("25.00"), tip: null };
  expect(await count(4, 0, id)).toMatchObject({ status: 200, json: { split } });
  expect((await read()).split).toMatchObject(split);
  expect((await till()).json.split).toEqual((await read()).split);
  expect(await count(4, 0, id)).toMatchObject({ status: 200, json: { split } });
  expect(await rows()).toMatchObject([{ kind: "guest.split", submissionId: id }]);
  expect((await read(billId, other.pass)).split).toMatchObject(split);

  const url = `/api/working-orders/${billId}/payments`;
  const body = await observedPaymentBody(db, url, billShare("cash", "25.00", { shareOf: 4 }));
  expect(await send(venue.app, venue.cookie, "POST", url, body)).toMatchObject({ status: 200 });
  const remaining = { owed: "75.00", split: { left: 3, paid: 1, shares: Array(3).fill("25.00") } };
  expect(await read()).toMatchObject(remaining);
  expect(await read(billId, other.pass)).toMatchObject(remaining);
});

it("starts again from the till without the previous split's tip", async () => {
  const { venue, set, share, count, read } = await table(...FIVE);
  venue.app = venue.appWith({ invoiceEmailAvailable: async () => true });
  await set(start(2, { amount: "10.00" }));
  await share(2, "50.00");
  expect((await read()).split).toBeNull();
  expect(await count(2)).toMatchObject({ status: 200, json: { split: { left: 2 } } });
  expect((await read()).split).toMatchObject({ tip: null, tips: ["0.00", "0.00"] });
});

it("changes who is left from a till once, for the phones too", async () => {
  const { set, read, rows, share, till, count } = await table(...FIVE);
  await set(start(4, { amount: "10.00" }));
  await share(1, "25.00", { tip: "2.50" });
  const id = randomUUID();
  const split = {
    left: 4,
    paid: 1,
    paidSinceStart: 1,
    shares: Array(4).fill("18.75"),
    tips: ["1.88", "1.88", "1.87", "1.87"],
    tip: { amount: "10.00" },
    tipsPaid: "2.50",
  };
  expect(await count(4, 1, id)).toMatchObject({ status: 200, json: { split } });
  expect((await read()).split).toEqual(split);
  await set(change(2, { amount: "10.00" }, 1));
  const repeated = await count(4, 1, id);
  expect(repeated).toMatchObject({ status: 200, json: { split: { left: 2 } } });
  expect(repeated.json).toEqual((await till()).json);
  expect(await count(3, 1, id)).toMatchObject({
    status: 409,
    json: { code: "submission.id_reused" },
  });
  expect(await rows()).toHaveLength(4);
});

it.each(["", "with tips switched off", "with phone payment switched off"])(
  "keeps the tip a guest chose when a till changes who is left %s",
  async (state) => {
    const { db, phone, set, till, count } = await table(...FIVE);
    await set(start(4, { percent: 10 }));
    await set(change(4, { amount: "20.00" }));
    if (state === "with tips switched off") await setTipsForTest(db, false);
    if (state === "with phone payment switched off")
      await setPhonePaymentForTest(db, false, phone.ring);
    const none = { tip: null, tips: Array(5).fill("0.00") };
    const chosen = { tip: { amount: "20.00" }, tips: Array(5).fill("4.00") };
    expect(await count(5)).toMatchObject({
      status: 200,
      json: { split: { left: 5, ...(state === "with tips switched off" ? none : chosen) } },
    });
    await setTipsForTest(db, true);
    expect((await till()).json.split).toMatchObject({ left: 5, ...chosen });
  },
);

it("takes a guest who paid by phone meanwhile off a till's older number", async () => {
  const { set, share, count } = await table(...FIVE);
  await set(start(3));
  await share(1, "33.34");
  expect(await count(3)).toMatchObject({
    status: 200,
    json: { split: { left: 2, paid: 1, shares: ["33.33", "33.33"] } },
  });
  expect(await count(1)).toMatchObject({ status: 200, json: { split: { left: 1 } } });
});

it("lowers a till's number to what the bill can be shared between", async () => {
  const { venue, billId, set, count } = await table(...FIVE);
  await set(start(3));
  expect(await count(5000)).toMatchObject({ status: 200, json: { split: { left: 999 } } });
  await count(3);
  await takeContribution(venue, billId, "99.97");
  expect(await count(5)).toMatchObject({
    status: 200,
    json: { split: { left: 3, shares: ["0.01", "0.01", "0.01"] } },
  });
});

it.each([
  ["people", 0, 0],
  ["people", 2.5, 0],
  ["people", "2", 0],
  ["paid", 2, -1],
  ["paid", 2, null],
  ["submissionId", 2, 0, ""],
])("refuses a till's malformed %s, writing nothing: %j, %j", async (field, people, paid, id?) => {
  const { db, set, count } = await table("Octopus");
  await set(start(2));
  const before = await tableSnapshot(db);
  expect(await count(people, paid, id)).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid", params: { field } },
  });
  expect(await tableSnapshot(db)).toEqual(before);
});

it("refuses a till split and payment alike until staff answer a copied bill", async () => {
  const { venue, billId, count, rows } = await table("Octopus");
  venue.app = venue.appWith({ invoiceEmailAvailable: async () => true });
  await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  const unanswered = { status: 409, json: { code: "copied_bill.unanswered" } };
  expect(await cashPayment(venue, venue.cookie, billId, "20.00")).toMatchObject(unanswered);
  expect(await count(2)).toMatchObject(unanswered);
  expect(await rows()).toEqual([]);
});

it("keeps a till split local when the room does not take phone payments", async () => {
  const { db, venue, count, rows } = await table("Octopus");
  venue.app = venue.appWith({ invoiceEmailAvailable: async () => true });
  await db.update(floorZones).set({ phonePayment: false }).where(eq(floorZones.id, venue.zoneId));
  const reply = await count(2);
  expect(reply.status).toBe(200);
  expect(reply.json).not.toHaveProperty("split");
  expect(await rows()).toEqual([]);
});

it.each([
  "without email",
  "with nobody left and no email",
  "paid",
  "printed",
  "reopened",
  "copied and without email",
])(
  "answers a till's number on a bill %s with the bill as it stands, writing nothing",
  async (state) => {
    const { db, venue, billId, partyId, set, share, till, count } = await table("Octopus");
    if (["paid", "printed", "reopened"].includes(state))
      venue.app = venue.appWith({ invoiceEmailAvailable: async () => true });
    if (state !== "without email") await set(start(2));
    if (state === "with nobody left and no email") await share(2, "10.00");
    else if (state === "paid")
      expect((await cashPayment(venue, venue.cookie, billId, "20.00")).status).toBe(200);
    else if (state === "copied and without email")
      await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    else if (state !== "without email") await printed(venue, { partyId, tabId: billId });
    if (state === "reopened") expect((await reopenInPlace(venue, billId)).status).toBe(200);
    const before = await tableSnapshot(db);
    const { status, json } = await count(2);
    expect(status).toBe(200);
    expect(json).not.toHaveProperty("split");
    expect(json).toEqual((await till()).json);
    expect(await tableSnapshot(db)).toEqual(before);
  },
);

it("changes who is left only for somebody who may take payments", async () => {
  const { db, venue, set, count } = await table(...FIVE);
  await set(start(3));
  const name = "Runner";
  const [role] = await db
    .insert(roles)
    .values({ name, nameFolded: name.toLowerCase(), permissions: [] })
    .returning();
  await db.delete(personRoles).where(eq(personRoles.personId, venue.operatorId));
  await db.insert(personRoles).values({ personId: venue.operatorId, roleId: role!.id });
  const before = await tableSnapshot(db);
  expect(await count(2)).toMatchObject({
    status: 403,
    json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
  });
  expect(await tableSnapshot(db)).toEqual(before);
});

it("changes who is left on a till that takes payments but not orders, not the other way", async () => {
  const { db, venue, set, count } = await table(...FIVE);
  await set(start(3));
  const [till] = await db.select().from(devices).where(eq(devices.id, venue.deviceId));
  const allow = (...capabilities: string[]) =>
    db
      .update(deviceProfiles)
      .set({ capabilities })
      .where(eq(deviceProfiles.id, till!.deviceProfileId!));
  await allow("take-orders");
  const before = await tableSnapshot(db);
  expect(await count(2)).toMatchObject({
    status: 403,
    json: { code: "device.forbidden_action", params: { action: "pay" } },
  });
  expect(await tableSnapshot(db)).toEqual(before);
  await allow("take-cash");
  expect(await count(2)).toMatchObject({ status: 200, json: { split: { left: 2 } } });
});
