import { TORTE } from "./testing/venue-dessert.js";
import { commandFor } from "./testing/party-venue.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { reopenBillAsTill } from "./testing/reopen-bill.js";
import { AppError } from "@waitron/shared";
import { billRefundFields, seedPendingCardPayment } from "./testing/bill-payment-fixture.js";
import { guestBillBalance } from "./guest-table.js";

import { closeRequest } from "./testing/exactly-paid-fixture.js";
import { addExtraList } from "./testing/working-order.test-support.js";
import { republishMenus } from "./testing/publish-menu.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { createCustomerMenuApp } from "./customer-menu-public.js";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { setPhonePaymentForTest } from "./testing/payment-settings.js";
import { guestBuild } from "./testing/guest-build.js";
import { closePartyTables } from "./party-close.js";

import { randomUUID } from "node:crypto";
import { openVisit, tableCodes, tableSummary, verifyVisit } from "./guest-visit.js";
import { changeGuestDish } from "./guest-dish.js";

import { eq } from "drizzle-orm";
import { expect, it, onTestFinished, vi } from "vitest";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { RECIPIENT } from "./testing/deferred-close-fixture.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { readOrderRevision } from "./working-order-context.js";
import {
  refunds,
  workingOrders,
  workingOrderLines,
  taxpayer,
  departments,
  invoiceDeliveries,
  parties,
  floorZones,
  orderEvents,
  orderGroups,
  products,
  withTransaction,
} from "@waitron/db";
import { createExtraList, createProduct, writeProductModifiers } from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readRows } from "./adjustment-rows.js";
import { readBillEditState } from "./bill-editing.js";
import { printed, reopenInPlace } from "./testing/split-after-print-fixture.js";
import {
  send as tillRequest,
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  send,
  takeCashContribution,
  seatedWith,
  provisionBillVenue,
  seatedHeldWith,
} from "./testing/bill-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

async function cancellation(held = true, ...more: string[]) {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const {
    partyId,
    tableId,
    tabId: billId,
  } = await (held ? seatedHeldWith : seatedWith)(venue, "Octopus", ...more);
  await db.update(floorZones).set({ tableOrdering: "once_seated" });
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const now = () => new Date();
  const code = (await withTransaction(db, (tx) => tableCodes(tx, ring, false))).get(tableId)!;
  const visit = await openVisit(db, ring, code, now().getTime());
  if ("error" in visit) throw new Error(visit.error);
  const [dish] = await withTransaction(db, (tx) => readRows(tx, billId));
  const body = {
    submissionId: randomUUID(),
    billId,
    change: { kind: "cancel", saved: { quantity: 1, options: [], extras: [] } },
  };
  const send = (id = dish!.id, value: unknown = body) =>
    changeGuestDish(
      {
        payment: { invoiceEmailAvailable: async () => true },
        db,
        ring,
        now,
        cfg: venue.cfg,
        serving: () => true,
      },
      visit.pass,
      id,
      value,
    );
  return {
    partyId,
    venue,
    billId,
    send,
    body,
    lineId: dish!.id,
    ring,
    now,
    pass: visit.pass,
    code,
  };
}

it("withdraws Change after code replacement while the dish stays on the phone's bill", async () => {
  const db = suite.db;
  const { billId, pass, ring, lineId, now, send } = await cancellation();
  const visit = await verifyVisit(db, ring, pass, now().getTime());
  if ("error" in visit) throw new Error(visit.error);
  await db
    .update(workingOrderLines)
    .set({ phoneId: visit.phoneId })
    .where(eq(workingOrderLines.id, lineId));
  const read = () => withTransaction(db, (tx) => tableSummary(ring)(tx, pass, now(), billId));
  const expected = (canChange: boolean) => ({
    table: { bill: { courses: [{ dishes: [{ lineId, canChange }] }] } },
  });
  expect(await read()).toMatchObject(expected(true));
  await withTransaction(db, (tx) => tableCodes(tx, ring, new Set([visit.tableId])));
  expect(await read()).toMatchObject(expected(false));
  expect(await send()).toMatchObject({ status: 410, error: { code: "visit.ended" } });
});

it("returns the saved bill after cancellation only for the same dish path", async () => {
  const db = suite.db;
  const { send, body, partyId, venue, billId } = await cancellation();
  const first = await send();
  expect(first).toMatchObject({
    table: {
      bill: {
        courses: [],
        total: "0.00",
        cancelledDishes: [{ name: "Galician octopus", quantity: 1, choices: [], price: "0.00" }],
      },
    },
  });
  expect(await send()).toEqual(first);
  expect(await withTransaction(db, (tx) => readRows(tx, billId))).toEqual([]);
  const [group] = await db.select().from(orderGroups).where(eq(orderGroups.partyId, partyId));
  expect(group).toMatchObject({ state: "removed", submittedBy: venue.operatorId });
  expect(
    await db.select().from(orderEvents).where(eq(orderEvents.kind, "group.removed")),
  ).toMatchObject([
    { groupId: group!.id, actorId: null, actorDeviceId: null, detail: { source: "customer" } },
  ]);
  expect(await send(randomUUID())).toMatchObject({
    status: 409,
    error: { code: "submission.id_reused" },
  });
  expect(await send(undefined, { ...body, submissionId: randomUUID() })).toMatchObject({
    status: 409,
    error: { code: "dish.gone" },
  });
});

it("refuses a dish change in the wrong shape by its field, keeping the dish", async () => {
  const { billId, body, send } = await cancellation();
  const { saved } = body.change;
  const rows = () => withTransaction(suite.db, (tx) => readRows(tx, billId));
  const before = await rows();
  const edit = { kind: "edit", saved, options: [], extras: [], courseId: null };
  for (const [change, field] of [
    [{ kind: "remove", saved }, "change.kind"],
    [{ ...edit, quantity: 2, expectedPrice: "20.00" }, "quantity"],
    [{ ...edit, quantity: 1, expectedPrice: "20" }, "expectedPrice"],
  ] as const) {
    const refused = await send(undefined, { ...body, submissionId: randomUUID(), change });
    const error = { code: "request.invalid", params: { field } };
    expect.soft(refused, field).toMatchObject({ status: 400, error });
  }
  expect(await rows()).toEqual(before);
});

const CUT_BY_WEIGHT = { unitName: { en: "kg" }, soldInEach: false, countAsPortions: false };

/** An Octopus on hold on a bill printed and reopened yesterday, ordered with or without the bread the
 * dish offers, or 0.2 kg of it sold by weight, and a guest's change of it. */
async function heldOnReopenedBill(withBread: boolean, weighed = false) {
  const { db } = suite;
  const venue = await provisionBillVenue(db, { printReceipts: true });
  const { app, cookie } = venue;
  const bread = await inTx(venue, async (tx) => {
    const [octopus] = await tx.select().from(products).where(eq(products.name, "Octopus"));
    const { id: productId } = await createProduct(tx, {
      categoryId: octopus!.categoryId,
      name: "Bread",
      customerName: { es: "Bread (customer)" },
      kitchenName: "BREAD",
      pricingUnit: "each",
      unitPrice: "0.50",
    });
    const { id: listId } = await createExtraList(
      tx,
      {
        name: "Sides",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        active: true,
        items: [{ productId, maxQuantity: 1, preselected: false, price: "0.50" }],
      },
      venue.cfg.locale,
    );
    await writeProductModifiers(tx, octopus!.id, [{ kind: "extras", id: listId }]);
    await republishMenus(tx);
    return [{ listId, picks: [{ productId, quantity: 1 }] }];
  });
  const extras = withBread ? bread : [];
  onTestFinished(() => void vi.useRealTimers());
  vi.setSystemTime(new Date(Date.now() - 86_400_000));
  const { partyId, tableId, tabId } = await printed(venue, await seatedWith(venue, "Octopus"));
  expect(await reopenInPlace(venue, tabId)).toMatchObject({ status: 200 });
  const ordered = await send(app, cookie, "POST", `/api/parties/${partyId}/groups`, {
    billId: tabId,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, tabId)),
    submissionId: randomUUID(),
    expectedPartyRevision: await partyRevisionOf(venue, tabId),
    groups: [
      {
        lines: [{ menuItemId: venue.offerFor("Octopus"), quantity: "1", extras }],
        release: "hold",
      },
    ],
  });
  expect(ordered).toMatchObject({ status: 200 });
  vi.useRealTimers();
  await db.update(floorZones).set({ tableOrdering: "once_seated" });
  const ring = { current: { version: 1, key: Buffer.alloc(32, 7) } };
  const now = () => new Date();
  const code = (await inTx(venue, (tx) => tableCodes(tx, ring, false))).get(tableId)!;
  const visit = await openVisit(db, ring, code, now().getTime());
  if ("error" in visit) throw new Error(visit.error);
  const stored = () => inTx(venue, (tx) => readRows(tx, tabId));
  const held = (await stored()).filter(({ parentLineId }) => parentLineId === null).at(-1)!;
  if (weighed)
    await db
      .update(workingOrderLines)
      .set({ ...CUT_BY_WEIGHT, quantity: 200, unitPrecision: 2, lineTotal: 400 })
      .where(eq(workingOrderLines.id, held.id));
  const ask = (change: object) =>
    changeGuestDish({ db, ring, now, cfg: venue.cfg, serving: () => true }, visit.pass, held.id, {
      submissionId: randomUUID(),
      billId: tabId,
      change: { saved: { quantity: weighed ? 0.2 : 1, options: [], extras }, ...change },
    });
  const edit = (extras: object[], expectedPrice: string) =>
    ask({ kind: "edit", quantity: 1, options: [], extras, expectedPrice, courseId: null });
  return { tabId, bread, stored, ask, edit };
}

it("cancels a dish on hold on a reopened bill whose receipt is from an earlier day", async () => {
  const { tabId, stored, ask } = await heldOnReopenedBill(false);

  expect(await ask({ kind: "cancel" })).toMatchObject({ table: { bill: { billId: tabId } } });
  expect(await stored()).toHaveLength(1);
});

it("adds no extra to a dish on hold on a reopened bill whose receipt is from an earlier day", async () => {
  const { tabId, bread, stored, edit } = await heldOnReopenedBill(false);
  const before = await stored();

  expect(await edit(bread, "20.50")).toEqual({
    status: 409,
    error: { code: "bill.closed", params: { billId: tabId, reason: "bill.reopened_away" } },
  });
  expect(await stored()).toEqual(before);
});

it("takes an extra off a dish on hold on a reopened bill whose receipt is from an earlier day", async () => {
  const { tabId, stored, edit } = await heldOnReopenedBill(true);
  expect(await stored()).toHaveLength(3);

  expect(await edit([], "20.00")).toMatchObject({ table: { bill: { billId: tabId } } });
  expect(await stored()).toHaveLength(2);
});

it.each([0.0001, 1e-7])(
  "refuses %s kg of a held cut on a reopened bill whose receipt is from an earlier day by its quantity",
  async (quantity) => {
    const { stored, ask } = await heldOnReopenedBill(false, true);
    const before = await stored();
    const change = { options: [], extras: [], expectedPrice: "0.00", courseId: null };

    expect(await ask({ kind: "edit", quantity, ...change })).toEqual({
      status: 400,
      error: { code: "request.invalid", params: { field: "quantity" } },
    });
    expect(await stored()).toEqual(before);
  },
);

it("rechecks dispatch without a kitchen screen", async () => {
  const { send } = await cancellation(false);
  expect(await send()).toMatchObject({
    status: 409,
    error: { code: "dish.started", params: { state: "sent" } },
  });
});

it("rolls back cancellation below the cash already received", async () => {
  const { venue, billId, send } = await cancellation();
  await takeCashContribution(venue, billId, "3.50");
  expect(await send()).toMatchObject({ status: 409, error: { code: "bill.covered" } });
  expect(await withTransaction(suite.db, (tx) => readRows(tx, billId))).toHaveLength(1);
  expect(
    await suite.db.select().from(orderEvents).where(eq(orderEvents.kind, "group.removed")),
  ).toEqual([]);
});

it("emails the saved full invoice once at close after a guest cancels the last unpaid dish", async () => {
  const { venue, billId, send } = await cancellation(true, "Octopus");
  const { db, backend, cfg, operatorId } = venue;
  const revision = await withTransaction(db, async (tx) => {
    await tx.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street, Madrid" });
    for (const { id } of await tx.select().from(departments)) {
      await seedDepartmentReceipt(tx, id, {
        operationDescription: "Restaurant",
        email: "dining@example.test",
      });
    }
    return readOrderRevision(tx, billId);
  });
  const delivery = { medium: "email" as const, recipient: "firm@example.org" };
  await setOrderInvoiceChoice(
    db,
    backend,
    cfg,
    billId,
    { revision, invoiceType: "F1", recipient: RECIPIENT, delivery },
    { personId: operatorId, emailAvailable: true },
  );
  await takeCashContribution(venue, billId, "20.00");
  const answer = await send();
  expect(answer).toMatchObject({ table: { bill: { owed: "0.00" } } });
  expect(await send()).toEqual(answer);
  expect(await db.select().from(invoiceDeliveries)).toEqual([]);
  expect(fiscalRecordCount(venue, billId)).toBe(0);
  const close = await tillRequest(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments`,
    closeRequest(),
  );
  expect(close.status).toBe(200);
  expect(fiscalRecordCount(venue, billId)).toBe(1);
  expect(await db.select().from(invoiceDeliveries)).toMatchObject([
    { ...delivery, status: "queued" },
  ]);
});

it("does not attempt a sale on cancellation or replay", async () => {
  const { venue, billId, send } = await cancellation(true, "Octopus");
  await takeCashContribution(venue, billId, "20.00");
  const writer = vi.spyOn(venue.backend, "recordSale");
  onTestFinished(() => writer.mockRestore());
  const answer = await send();
  expect(answer).toMatchObject({ table: { bill: { total: "20.00", owed: "0.00" } } });
  expect(await send()).toEqual(answer);
  expect(writer).not.toHaveBeenCalled();
});

it("allows cancellation down to the amount already paid", async () => {
  const { venue, billId, send, ring } = await cancellation(true, "Octopus");
  await setPhonePaymentForTest(suite.db, true, ring);
  await takeCashContribution(venue, billId, "20.00");
  expect(await send()).toMatchObject({
    table: {
      phonePayment: true,
      bills: [{ billId, paid: false }],
      bill: { total: "20.00", paid: "20.00", owed: "0.00" },
    },
  });
});

async function cancellationRoute() {
  const db = suite.db;
  const { venue, partyId, lineId, body, ring, now, pass, code } = await cancellation();
  const view = createPublicMenuView(
    db,
    "en",
    {
      zoneId: venue.zoneId,
      now,
      tables: { ring, annotators: [] },
      payment: { invoiceEmailAvailable: async () => true },
    },
    venue.cfg,
  );
  onTestFinished(() => view.close());
  const origin = "https://guest.example";
  const app = createCustomerMenuApp(
    await guestBuild(),
    view,
    async () => true,
    () => {},
    undefined,
    async () => origin,
  );
  const post = (from = origin, token = pass, value = body) =>
    app.request("/_order/api/dishes/" + lineId, {
      method: "POST",
      headers: {
        ...(from && { Origin: from }),
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(value),
    });
  return { view, post, body, partyId, code, origin, pass, now, ring };
}

it("reports a missing kitchen destination on a dish change as ordering closed", async () => {
  const { view, post } = await cancellationRoute();
  view.ordering!.tableOrder = async () => {
    throw new AppError("station.no_default", { dishes: "Octopus" });
  };
  const reply = await post();
  expect(reply.status).toBe(409);
  expect(await reply.json()).toEqual({
    error: { code: "ordering.not_open", params: { state: "off", opensAt: null } },
  });
});

it("requires the guest origin and visit, then replays a lost cancellation reply after Finish", async () => {
  const db = suite.db;
  const { view, post, body, partyId, code, origin, pass, now, ring } = await cancellationRoute();
  expect((await post("")).status).toBe(403);
  expect((await post("https://other.example")).status).toBe(403);
  expect((await post(origin, "invalid")).status).toBe(401);
  expect(await withTransaction(db, (tx) => readRows(tx, body.billId))).toHaveLength(1);
  const other = (await view.ordering!.visit!(code))!.pass;
  await setPhonePaymentForTest(db, true, ring);
  const first = await post();
  expect(first.status).toBe(200);
  const saved = await first.json();
  expect(saved).toMatchObject({
    table: { phonePayment: true, bill: { courses: [], total: "0.00" } },
  });
  await withTransaction(db, async (tx) => {
    await tx
      .update(parties)
      .set({ state: "closed", closedAt: now().toISOString() })
      .where(eq(parties.id, partyId));
    await closePartyTables(tx, partyId);
  });
  expect(await (await post()).json()).toEqual(saved);
  for (const response of [
    await post(origin, other),
    await post(origin, pass, { ...body, billId: randomUUID() }),
  ])
    expect(await response.json()).toMatchObject({ error: { code: "submission.id_reused" } });
  expect(
    await db.select().from(orderEvents).where(eq(orderEvents.kind, "group.removed")),
  ).toHaveLength(1);
});

it.each([
  ["printed", "bill.closed"],
  ["card", "bill.payment_in_progress"],
  ["refund", "bill.refund_in_progress"],
  ["paid", "bill.closed"],
] as const)(
  "withdraws Change and refuses an older cancellation on a %s bill",
  async (state, code) => {
    const { venue, billId, send } = await cancellation();
    const db = suite.db;
    const dish = async () => {
      const bill = await db.withReadTransaction((tx) =>
        guestBillBalance(tx, { billId, number: 1, name: null }, new Date(), venue.zoneId),
      );
      return bill.courses[0]!.dishes[0]!;
    };
    expect((await dish()).canChange).toBe(true);
    if (state === "printed")
      await db.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, billId));
    else if (state === "card") await seedPendingCardPayment(db, billId);
    else if (state === "paid") await takeCashContribution(venue, billId, "20.00");
    else {
      const billPaymentId = await takeCashContribution(venue, billId, "1.00");
      await db.insert(refunds).values({
        billPaymentId,
        ...billRefundFields(db, venue.cfg.nodeId, billPaymentId),
        submissionId: randomUUID(),
        fingerprint: "pending refund",
        appliedAmount: 100,
        reason: "error",
        authorizedBy: venue.operatorId,
        requestedBy: venue.operatorId,
        source: venue.cfg.origin.source,
        deviceId: venue.cfg.origin.deviceId,
        state: "pending",
      });
    }
    expect((await dish()).canChange).toBe(false);
    expect(await send()).toMatchObject({ status: 409, error: { code } });
    expect(await withTransaction(db, (tx) => readRows(tx, billId))).toHaveLength(1);
  },
);

it("refuses a reduction below a payment with its own receipt and keeps both portions", async () => {
  const { venue, billId, pass, ring, lineId, now } = await cancellation();
  const db = suite.db;
  await db
    .update(workingOrderLines)
    .set({ quantity: 2000, lineTotal: 4000 })
    .where(eq(workingOrderLines.id, lineId));
  await takeCashContribution(venue, billId, "25.00", true);
  const result = await changeGuestDish(
    { db, cfg: venue.cfg, ring, now, serving: () => true },
    pass,
    lineId,
    {
      submissionId: randomUUID(),
      billId,
      change: {
        kind: "edit",
        saved: { quantity: 2, options: [], extras: [] },
        quantity: 1,
        options: [],
        extras: [],
        expectedPrice: "20.00",
        courseId: null,
      },
    },
  );
  expect(result).toMatchObject({ status: 409, error: { code: "bill.covered" } });
  expect(
    await db
      .select({ quantity: workingOrderLines.quantity })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.id, lineId)),
  ).toEqual([{ quantity: 2000 }]);
});

it("leaves the paid bill open when a guest removes a priced extra", async () => {
  const { venue, billId, send } = await cancellation();
  const { listId, productId } = await withTransaction(venue.db, async (tx) => {
    const [dish] = await readRows(tx, billId);
    const extra = await addExtraList(tx, dish!.productId!, "Sauce");
    await republishMenus(tx);
    return extra;
  });
  const edit = (withSauce: boolean) => ({
    billId,
    submissionId: randomUUID(),
    change: {
      kind: "edit",
      saved: {
        quantity: 1,
        options: [],
        extras: withSauce ? [] : [{ listId, picks: [{ productId, quantity: 1 }] }],
      },
      quantity: 1,
      courseId: null,
      options: [],
      extras: withSauce ? [{ listId, picks: [{ productId, quantity: 1 }] }] : [],
      expectedPrice: withSauce ? "20.50" : "20.00",
    },
  });
  expect(await send(undefined, edit(true))).toMatchObject({ table: { bill: { total: "20.50" } } });
  await takeCashContribution(venue, billId, "20.00");
  expect(fiscalRecordCount(venue, billId)).toBe(0);
  const remove = edit(false);
  const answer = await send(undefined, remove);
  expect(answer).toMatchObject({ table: { bill: { total: "20.00", owed: "0.00" } } });
  expect(await send(undefined, remove)).toEqual(answer);
  expect(fiscalRecordCount(venue, billId)).toBe(0);
});

it("allows cancellation beside a dish still invoiced on a reopened bill", async () => {
  const { venue, partyId, billId, body, send } = await cancellation(true, "Octopus", TORTE);
  const { db, cfg, backend, clock, operatorId } = venue;
  const rows = () => withTransaction(db, (tx) => readRows(tx, billId));
  const [, main, dessert] = await rows();
  const move = async (from: string, to: string | null, ids: string[]) => {
    const command = await commandFor(venue, partyId);
    return withTransaction(db, (tx) =>
      moveDishes(tx, cfg, from, to, ids, { ...command, operatorId }),
    );
  };
  const { billId: source } = await move(billId, null, [main!.id, dessert!.id]);
  await takeCashContribution(venue, source, "38.00");
  await withTransaction(db, async (tx) =>
    reopenBillAsTill(
      tx,
      { backend, clock, admission: testTradingAdmission() },
      cfg,
      source,
      await readOrderRevision(tx, source),
      { personId: operatorId, sessionId: randomUUID() },
    ),
  );
  await move(source, billId, [dessert!.id]);
  await takeCashContribution(venue, billId, "18.00");
  const before = fiscalRecordCount(venue);
  expect(await send()).toMatchObject({
    table: {
      bills: expect.arrayContaining([expect.objectContaining({ billId, paid: false })]),
      bill: { total: "18.00", owed: "0.00" },
    },
  });
  // The dessert is on the invoice of the bill it was moved from.
  expect(await send(dessert!.id, { ...body, submissionId: randomUUID() })).toMatchObject({
    status: 409,
    error: { code: "dish.paid" },
  });
  expect(fiscalRecordCount(venue)).toBe(before);
  expect(await rows()).toMatchObject([{ id: dessert!.id }]);
});

it("reduces a held cut only at its saved precision", async () => {
  const { send, lineId, body } = await cancellation();
  await suite.db
    .update(workingOrderLines)
    .set({ ...CUT_BY_WEIGHT, quantity: 200, unitPrecision: 2, lineTotal: 400 })
    .where(eq(workingOrderLines.id, lineId));
  const reduce = (quantity: number) =>
    send(lineId, {
      ...body,
      submissionId: randomUUID(),
      change: {
        kind: "edit",
        saved: { quantity: 0.2, options: [], extras: [] },
        quantity,
        options: [],
        extras: [],
        expectedPrice: "3.00",
        courseId: null,
      },
    });
  for (const amount of [0.21, 0.151]) {
    expect(await reduce(amount)).toMatchObject({
      status: 400,
      error: { code: "request.invalid", params: { field: "quantity" } },
    });
  }
  const dishes = [{ quantity: 0.15, unitPriceGross: "20.00" }];
  expect(await reduce(0.15)).toMatchObject({
    table: { bill: { total: "3.00", courses: [{ dishes }] } },
  });
});
