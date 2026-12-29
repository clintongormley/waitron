import { tableSummary } from "./guest-visit.js";
import { readBillBalance } from "./bill-balance.js";
import { insertPartyBill } from "./parties.js";
import { oneBill, observedRelocationSender } from "./testing/table-action-fixture.js";
import { recentTableOrders, tableGuestOrders } from "./guest-approval.js";
import { createTable } from "./testing/live-table.js";
import { requestCheckoutCancellation } from "./online-payment-result.js";
import { VENUE_SERVICE } from "./modules.js";
import { acceptTableOrder, placeTableOrder, tableOrderStatus } from "./guest-send.js";
import { settlePendingBillPayments } from "./bill-payments-loop.js";
import { TORTE } from "./testing/venue-dessert.js";
import { requirePartyClosingEdits } from "./party-close.js";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { republishMenus } from "./testing/publish-menu.js";
import { addExtras } from "./testing/split-extras-venue.js";
import { advanceBills } from "./testing/advance-bills.js";
import { openedCorrection } from "./testing/invoice-correction.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { cancelLine, COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { setPhonePaymentForTest, setTipsForTest } from "./testing/payment-settings.js";
import { readBillEditState } from "./bill-editing.js";
import { guestBillBalance } from "./guest-table.js";
import { mergeBills, observedBillActionBody } from "./testing/bill-action-fixture.js";
import {
  dishesOf,
  printed,
  printBill,
  printReopened,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { saveDraftForTest } from "./testing/draft-command-fixture.js";
import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { createPublicMenuView } from "./customer-menu-public-view.js";
import { eq } from "drizzle-orm";
import {
  parties,
  partyTables,
  ticketItems,
  kitchenStations,
  sales,
  printJobs,
  billPayments,
  deviceProfiles,
  departments,
  floorZones,
  menuItems,
  products,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { payments } from "@waitron/payments";
import { AppError, decimal } from "@waitron/shared";
import {
  cashPayment,
  send,
  inTx,
  strandedPending,
  takeContribution,
  refundAsManager,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  takeCashContribution,
} from "./testing/bill-venue.js";
import { scanTable } from "./testing/guest-scan.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import {
  collectionPaymentReader,
  collectionPaymentWriter,
  phonePayments,
  reserveOnlinePayment,
} from "./online-payment.js";
import "./errors.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

async function readyToPay(withCroquettes = false) {
  const db = suite.db;
  const venue = await provisionBillVenue(db, { printReceipts: true });
  await db.update(floorZones).set({ tableOrdering: "on", tablePayFirst: true });
  const { partyId, tableId, tabId: billId } = await seatedWith(venue);
  const { ring, pass } = await scanTable(db, tableId);
  await setPhonePaymentForTest(db, true, ring);
  const { menus } = await inTx(venue, (tx) => VENUE_SERVICE.listZoneOffers(tx, venue.zoneId));
  const orderId = randomUUID();
  const deps = {
    db,
    cfg: venue.cfg,
    ring,
    now: () => new Date(),
    serving: () => true,
    payFirstAvailable: async () => true,
    clock: venue.clock,
    backend: venue.backend,
    admission: testTradingAdmission(),
    invoiceEmailAvailable: async () => true,
  };
  expect(
    await placeTableOrder(deps, pass, {
      submissionId: orderId,
      table: { bill: { billId }, party: null },
      menuVersionId: menus[0]!.versionId,
      expectedTotal: withCroquettes ? "30.00" : "20.00",
      dishes: (withCroquettes ? ["Octopus", "Croquettes"] : ["Octopus"]).map((name, i) => ({
        key: i ? "b" : "a",
        kind: "dish",
        menuItemId: venue.offerFor(name),
        quantity: 1,
        variantId: null,
        options: [],
        extras: [],
      })),
    }),
  ).toEqual({ state: "pay", submissionId: orderId });
  const { write, provider, origin, press } = phoneCheckout(
    venue,
    ring,
    { orderId },
    withCroquettes ? "30.00" : "20.00",
    "1.00",
  );
  const pay = () =>
    send(
      venue.appWith({ guestRing: ring }),
      venue.cookie,
      "POST",
      `/api/tables/${tableId}/guest-job/pay`,
      { submissionId: orderId },
    );
  return {
    pay,
    db,
    venue,
    deps,
    orderId,
    billId,
    pass,
    partyId,
    tableId,
    write,
    provider,
    origin,
    press,
  };
}

it("keeps the approved checkout and its link after eleven minutes", async () => {
  const { db, venue, deps, billId, pass, write, provider, origin, press } = await readyToPay();
  const first = await write(pass, press, origin);
  const reading = venue.clock.now();
  const instant = new Date(reading.instant.getTime() + 660000);
  vi.spyOn(venue.clock, "now").mockReturnValue({ ...reading, instant });
  await settlePendingBillPayments({ ...deps, onlineProvider: async () => provider });
  const [hold] = await db.select().from(billPayments);
  expect(hold?.state).toBe("pending");
  const link = { stopsAt: null, payUrl: expect.any(String) };
  expect(first).toMatchObject({ payment: link });
  expect(await write(pass, press, origin)).toEqual(first);
  expect(
    await inTx(venue, (tx) => phonePayments(tx, db, billId, hold!.phoneId!, instant)),
  ).toMatchObject([link]);
  expect(await db.select().from(ticketItems)).toEqual([]);
});

it.each([
  ["business day", "03:56", 6],
  ["visit", "12:00", 720],
] as const)("stops an approved checkout at the end of the %s", async (_, cutover, minutes) => {
  vi.setSystemTime(new Date(`2026-12-22T${cutover}:00Z`));
  const { db, venue, deps, pass, write, provider, origin, press } = await readyToPay();
  await write(pass, press, origin);
  const reading = venue.clock.now();
  const instant = new Date(reading.instant.getTime() + minutes * 60000);
  vi.spyOn(venue.clock, "now").mockReturnValue({ ...reading, instant });
  await settlePendingBillPayments({ ...deps, onlineProvider: async () => provider });
  expect(await db.select().from(billPayments)).toMatchObject([{ state: "failed" }]);
  expect(await db.select().from(ticketItems)).toEqual([]);
});

it("clears the floor label when the scanned table splits off", async () => {
  const { db, venue, partyId, tableId, billId } = await readyToPay();
  const other = await inTx(venue, (tx) => createTable(tx, { label: "Door", zoneId: venue.zoneId }));
  const post = observedRelocationSender(() => db, send);
  expect(
    await post(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/join`, {
      tableId: other.id,
      otherPartyId: null,
      expectedPartyRevision: await partyRevisionOf(venue, billId),
    }),
  ).toMatchObject({ status: 200 });
  expect(
    await post(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/split-table`, {
      tableId,
      selection: oneBill(null),
      expectedPartyRevision: await partyRevisionOf(venue, billId),
    }),
  ).toMatchObject({ status: 200 });
  const floor = await send(venue.app, venue.cookie, "GET", "/api/tables/state");
  if (!Array.isArray(floor.json)) throw new Error("Expected tables");
  for (const id of [tableId, other.id]) {
    const row = floor.json.find((r) => r.id === id);
    expect(row).toBeDefined();
    expect(row).not.toHaveProperty("guestPayment");
  }
});

it.each([true, false])(
  "requires review for a price rise at staff Pay (another dish gone %s)",
  async (gone) => {
    const { venue, deps, pay } = await readyToPay(true);
    await inTx(venue, async (tx) => {
      if (gone)
        await tx.update(products).set({ available: false }).where(eq(products.name, "Octopus"));
      await tx
        .update(menuItems)
        .set({ grossPrice: 1200 })
        .where(eq(menuItems.id, venue.offerFor("Croquettes")));
      await republishMenus(tx);
    });
    const result = await pay();
    expect(result).toMatchObject({ status: 200, json: { billId: null, review: true } });
    expect(await inTx(venue, (tx) => tableGuestOrders(tx, deps.now()))).toMatchObject([
      {
        cents: gone ? 1200 : 3200,
        lines: expect.arrayContaining([
          expect.objectContaining({ name: "Croquettes", price: "12.00" }),
        ]),
      },
    ]);
  },
);

async function cancellableCheckout(other: boolean) {
  const first = await readyToPay(other);
  const { db, venue, deps, billId, pass, origin } = first;
  const cancel = async (
    { write, press, provider }: Pick<typeof first, "write" | "press" | "provider">,
    soldOut = false,
  ) => {
    expect(await write(pass, press, origin)).toMatchObject({
      payment: { payUrl: expect.any(String) },
    });
    if (soldOut)
      await db.update(products).set({ available: false }).where(eq(products.name, "Octopus"));
    const stop = await venue.app.request(
      `/api/working-orders/${billId}/payments/${press.submissionId}/cancel`,
      { method: "POST", headers: { cookie: venue.cookie } },
    );
    expect(await stop.json()).toEqual({ outcome: "requested" });
    expect(
      await settlePendingBillPayments({ ...deps, onlineProvider: async () => provider }),
    ).toMatchObject({ failed: 1, errors: [] });
  };
  return { ...first, cancel };
}

it("records the phone payment when only the dish added by staff remains", async () => {
  const first = await cancellableCheckout(false);
  const { db, venue, deps, orderId, billId, partyId, pass, cancel } = first;
  await cancel(first);
  const drafts = `/api/parties/${partyId}/drafts`;
  const expectedEdit = await inTx(venue, (tx) => readBillEditState(tx, billId));
  const saved = await send(venue.app, venue.cookie, "PUT", drafts, {
    expectedEdit,
    billId,
    draftId: null,
    revision: 0,
    lines: [{ menuItemId: venue.offerFor("Croquettes"), quantity: "1" }],
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  const { draft } = saved.json as {
    draft: { id: string; revision: number; lines: { id: string }[] };
  };
  const added = await send(venue.app, venue.cookie, "POST", `${drafts}/${draft.id}/submit`, {
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    intent: "pay-and-send",
    dining: "eat_in",
    submissionId: randomUUID(),
    draftRevision: draft.revision,
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    groups: [{ lineIds: draft.lines.map(({ id }) => id), release: "fire" }],
  });
  expect(added.status, JSON.stringify(added.json)).toBe(200);
  await cancel(phoneCheckout(venue, deps.ring, { orderId }, "30.00", "0.00"), true);
  const { write, press, origin, provider, page } = phoneCheckout(
    venue,
    deps.ring,
    { orderId },
    "10.00",
    "0.00",
  );
  expect(await write(pass, press, origin)).toMatchObject({ payment: { state: "waiting" } });
  const paid = { state: "paid" as const, checkoutId: page.checkoutId, externalRef: randomUUID() };
  expect(
    await settlePendingBillPayments({
      ...deps,
      onlineProvider: async () => ({ ...provider, lookup: async () => paid }),
    }),
  ).toMatchObject({ received: 1, errors: [] });
  expect(await db.select().from(sales)).toMatchObject([{ total: 1000 }]);
  expect(await db.select().from(ticketItems)).toHaveLength(1);
});

it("can cancel a retry by order ID after staff remove croquettes and octopus sells out", async () => {
  const first = await cancellableCheckout(true);
  const { db, venue, deps, orderId, billId, cancel } = first;
  await cancel(first);
  await inTx(venue, (tx) => cancelLine(tx, venue.cfg, billId, 2));
  expect(await dishesOf(venue, billId)).toHaveLength(1);
  await db.update(products).set({ available: false }).where(eq(products.name, "Octopus"));
  await cancel(phoneCheckout(venue, deps.ring, { orderId }, "20.00", "0.00"));
  expect(await dishesOf(venue, billId)).toEqual([]);
});

it.each([true, false])(
  "keeps the unpaid balance after cash and a second cancellation (other dish %s)",
  async (other) => {
    const first = await cancellableCheckout(other);
    const { db, venue, deps, orderId, billId, cancel } = first;
    await cancel(first);
    await takeCashContribution(venue, billId, "10.00");
    const outstanding = other ? "20.00" : "10.00";
    const before = await dishesOf(venue, billId);
    await db.update(products).set({ available: false }).where(eq(products.name, "Octopus"));
    await cancel(phoneCheckout(venue, deps.ring, { orderId }, outstanding, "0.00"));
    expect(
      await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() })),
    ).toMatchObject({ received: "10.00", outstanding, reserved: "0.00" });
    expect(await dishesOf(venue, billId)).toEqual(before);
  },
);

it.each([true, false])(
  "rechecks the bill after staff cancel an open phone payment (food left %s)",
  async (other) => {
    const first = await cancellableCheckout(other);
    const { db, venue, deps, orderId, billId, pass } = first;
    await first.cancel(first, true);
    if (!other) {
      expect(
        await db.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      ).toMatchObject([{ status: "abandoned" }]);
      expect(await tableOrderStatus(deps, pass, orderId)).toMatchObject({ state: "withdrawn" });
      expect(await db.select().from(ticketItems)).toEqual([]);
      return;
    }
    await first.cancel(phoneCheckout(venue, deps.ring, { orderId }, "10.00", "0.00"));
    expect(await cashPayment(venue, venue.cookie, billId, "10.00")).toMatchObject({ status: 200 });
    expect(await db.select().from(sales)).toMatchObject([{ total: 1000 }]);
    expect(await db.select().from(ticketItems)).toHaveLength(1);
  },
);

it("opens the same staff bill twice after another dish changes price", async () => {
  const { venue, billId, pay } = await readyToPay();
  await inTx(venue, async (tx) => {
    await tx
      .update(menuItems)
      .set({ grossPrice: 950 })
      .where(eq(menuItems.id, venue.offerFor("Croquettes")));
    await republishMenus(tx);
  });
  expect(await pay()).toEqual({ status: 200, json: { billId } });
  expect(await pay()).toEqual({ status: 200, json: { billId } });
  expect(await cashPayment(venue, venue.cookie, billId, "20.00")).toMatchObject({ status: 200 });
});

it("withdraws the whole waiting order when only free food remains at staff Pay", async () => {
  const { db, venue, deps, orderId, pass, pay } = await readyToPay(true);
  await inTx(venue, async (tx) => {
    await tx.update(products).set({ available: false }).where(eq(products.name, "Octopus"));
    await tx
      .update(menuItems)
      .set({ grossPrice: 0 })
      .where(eq(menuItems.id, venue.offerFor("Croquettes")));
    await republishMenus(tx);
  });
  const result = await pay();
  expect(result).toEqual({
    status: 200,
    json: {
      billId: null,
      unavailable: [
        { name: "Octopus", quantity: 1 },
        { name: "Croquettes", quantity: 1 },
      ],
    },
  });
  expect(await tableOrderStatus(deps, pass, orderId)).toMatchObject({ state: "withdrawn" });
  expect(await db.select().from(workingOrderLines)).toEqual([]);
});

it.each([true, false])(
  "staff Pay returns changed food for review or closes (other dish %s)",
  async (other) => {
    const { db, venue, deps, orderId, billId, pass, tableId, pay } = await readyToPay(other);
    await db.update(products).set({ available: false }).where(eq(products.name, "Octopus"));
    const result = await pay();
    expect(result).toEqual({
      status: 200,
      json: {
        billId: null,
        ...(other && { review: true }),
        unavailable: [{ name: "Octopus", quantity: 1 }],
      },
    });
    expect(await tableOrderStatus(deps, pass, orderId)).toMatchObject({
      state: other ? "waiting" : "withdrawn",
    });
    expect(await db.select().from(billPayments)).toEqual([]);
    expect(await db.select().from(ticketItems)).toEqual([]);
    if (other) {
      expect(await inTx(venue, (tx) => tableGuestOrders(tx, deps.now()))).toMatchObject([
        { unavailable: [{ name: "Octopus", quantity: 1 }] },
      ]);
      expect(await pay()).toMatchObject({ status: 409, json: { code: "order.not_waiting" } });
      expect(await acceptTableOrder(deps, tableId, orderId, async () => {})).toMatchObject({
        state: "pay",
      });
      expect(await pay()).toEqual({ status: 200, json: { billId } });
      expect(await cashPayment(venue, venue.cookie, billId, "10.00")).toMatchObject({
        status: 200,
      });
      expect(await tableOrderStatus(deps, pass, orderId)).toMatchObject({ state: "sent" });
    } else expect(await db.select().from(workingOrderLines)).toEqual([]);
  },
);

it.each(["till", "phone"])(
  "allows %s Pay when another party joins the waiting table",
  async (payer) => {
    const { db, venue, deps, orderId, billId, partyId, tableId, write, pass, press, origin } =
      await readyToPay();
    const other = await seatedWith(venue);
    const app = venue.appWith({ guestRing: deps.ring });
    const post = observedRelocationSender(() => db, send);
    expect(
      await post(app, venue.cookie, "POST", `/api/parties/${other.partyId}/join`, {
        tableId,
        otherPartyId: partyId,
        expectedOtherPartyRevision: await partyRevisionOf(venue, billId),
        expectedPartyRevision: await partyRevisionOf(venue, other.tabId),
      }),
    ).toMatchObject({ status: 200 });
    const floor = await send(app, venue.cookie, "GET", "/api/tables/state");
    expect(floor.json).toContainEqual(
      expect.objectContaining({ id: tableId, guestPayment: "waiting" }),
    );
    expect(
      await send(app, venue.cookie, "GET", `/api/parties/${other.partyId}/current-orders`),
    ).toMatchObject({
      json: { waitingForPayment: [{ submissionId: orderId, tableId }] },
    });
    if (payer === "till")
      expect(
        await send(app, venue.cookie, "POST", `/api/tables/${tableId}/guest-job/pay`, {
          submissionId: orderId,
        }),
      ).toMatchObject({ status: 200 });
    else
      expect(await write(pass, press, origin)).toMatchObject({
        payment: { payUrl: expect.any(String) },
      });
    expect(await db.select().from(workingOrderLines)).toMatchObject([{ workingOrderId: billId }]);
  },
);

it("shows the approved dishes in Current orders only until the bill has them", async () => {
  const { venue, partyId, orderId, tableId, write, pass, press, origin } = await readyToPay();
  const current = async (id: string) => {
    const reply = await send(venue.app, venue.cookie, "GET", `/api/parties/${id}/current-orders`);
    expect(reply.status).toBe(200);
    return reply.json;
  };
  expect(await current(partyId)).toMatchObject({
    waitingForPayment: [
      { submissionId: orderId, tableId, cents: 2000, lines: [{ name: "Octopus", quantity: 1 }] },
    ],
    groups: [],
    ungrouped: [],
  });
  expect(await current((await seatedWith(venue)).partyId)).not.toHaveProperty("waitingForPayment");
  await write(pass, press, origin);
  const billed = await current(partyId);
  expect(billed).not.toHaveProperty("waitingForPayment");
  expect(billed).toMatchObject({ groups: [], ungrouped: [{ name: "Octopus", released: false }] });
});

it("shows payment instead of asking for the order at either joined table", async () => {
  const { db, venue, partyId, tableId, write, pass, press, origin } = await readyToPay();
  const other = await inTx(venue, (tx) => createTable(tx, { label: "Door", zoneId: venue.zoneId }));
  await db.insert(partyTables).values({ partyId, tableId: other.id });
  const control = await seatedWith(venue);
  await db.update(parties).set({ openedAt: new Date(Date.now() - 600_000).toISOString() });
  const warning = expect.objectContaining({ kind: "no_order_yet" });
  for (const guestPayment of ["waiting", "online"]) {
    if (guestPayment === "online") await write(pass, press, origin);
    const reply = await send(venue.app, venue.cookie, "GET", "/api/tables/state");
    if (!Array.isArray(reply.json)) throw new Error("Expected tables");
    const rows = new Map(reply.json.map((row) => [row.id, row]));
    expect(rows.get(control.tableId).signals).toContainEqual(warning);
    for (const id of [tableId, other.id]) {
      expect(rows.get(id).signals).not.toContainEqual(warning);
      expect(rows.get(id).guestPayment).toBe(guestPayment);
    }
  }
});

it.each(["till", "phone"])(
  "keeps one dish on the same bill when %s starts Pay first",
  async (first) => {
    const { db, venue, deps, orderId, billId, pass, tableId, write, origin, press, provider } =
      await readyToPay();
    const app = venue.appWith({ guestRing: deps.ring });
    const till = () =>
      send(app, venue.cookie, "POST", `/api/tables/${tableId}/guest-job/pay`, {
        submissionId: orderId,
      });
    const floor = async () => {
      const reply = await send(app, venue.cookie, "GET", "/api/tables/state");
      expect(reply.status).toBe(200);
      if (!Array.isArray(reply.json)) throw new Error("Expected tables");
      return reply.json.find((row: { id: string }) => row.id === tableId);
    };
    expect(await floor()).toMatchObject({ guestPayment: "waiting" });
    const expected = { status: 200, json: { billId } };
    if (first === "till") expect(await till()).toEqual(expected);
    await write(pass, press, origin);
    expect(await till()).toEqual(expected);
    expect(await till()).toEqual(expected);
    expect(await floor()).toMatchObject({ guestPayment: "online" });
    expect(await tableOrderStatus(deps, pass, orderId)).toEqual({
      state: "bill",
      submissionId: orderId,
      billId,
    });
    expect(await db.select().from(workingOrderLines)).toMatchObject([{ workingOrderId: billId }]);
    expect(await db.select().from(billPayments)).toMatchObject([{ state: "pending" }]);
    const [payment] = await db.select().from(payments);
    if (first === "phone") {
      const reading = venue.clock.now();
      vi.spyOn(venue.clock, "now").mockReturnValue({
        ...reading,
        instant: new Date(reading.instant.getTime() + 660000),
      });
      await settlePendingBillPayments({ ...deps, onlineProvider: async () => provider });
      expect(await db.select().from(billPayments)).toMatchObject([{ state: "pending" }]);
    }
    await requestCheckoutCancellation(db, payment!.id, venue.clock.now().instant);
    expect(
      await settlePendingBillPayments({ ...deps, onlineProvider: async () => provider }),
    ).toMatchObject({ failed: 1, errors: [] });
    expect(await db.select().from(workingOrderLines)).toMatchObject([{ workingOrderId: billId }]);
    expect(await floor()).not.toHaveProperty("guestPayment");
    expect(await db.select().from(ticketItems)).toEqual([]);
    expect(await cashPayment(venue, venue.cookie, billId, "20.00")).toMatchObject({ status: 200 });
    expect(await db.select().from(ticketItems)).toHaveLength(1);
  },
);

it.each([true, false])("moves the party with online checkout active: %s", async (online) => {
  const { venue, deps, orderId, billId, partyId, tableId, write, pass, press, origin } =
    await readyToPay();
  const first = online ? await write(pass, press, origin) : null;
  const other = await inTx(venue, (tx) => createTable(tx, { label: "Door", zoneId: venue.zoneId }));
  const app = venue.appWith({ guestRing: deps.ring });
  const moved = await send(app, venue.cookie, "POST", `/api/parties/${partyId}/move`, {
    toTableId: other.id,
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    expectedPartyRevision: await partyRevisionOf(venue, billId),
    otherPartyId: null,
  });
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
  if (online) {
    expect(first).toMatchObject({
      payment: { paymentId: expect.any(String), payUrl: expect.any(String) },
    });
    expect(await write(pass, press, origin)).toEqual(first);
  }
  const floor = await send(app, venue.cookie, "GET", "/api/tables/state");
  if (!Array.isArray(floor.json)) throw new Error("Expected tables");
  const rows = new Map(floor.json.map((row) => [row.id, row]));
  if (online) expect(rows.get(other.id)).toMatchObject({ guestPayment: "online" });
  else expect(rows.get(other.id)).not.toHaveProperty("guestPayment");
  expect(rows.get(tableId)).not.toHaveProperty("guestPayment");
  const stale = await send(app, venue.cookie, "POST", `/api/tables/${tableId}/guest-job/pay`, {
    submissionId: orderId,
  });
  if (online) expect(stale).toMatchObject({ status: 410 });
  else expect(stale).toMatchObject({ status: 409, json: { code: "order.not_waiting" } });
});

it("counts a staff takeover for ten minutes and lets staff add a dish during a timed partial payment", async () => {
  const { venue, deps, tableId, partyId, orderId, billId, pass } = await readyToPay();
  const app = venue.appWith({ guestRing: deps.ring });
  expect(
    await send(app, venue.cookie, "POST", `/api/tables/${tableId}/guest-job/pay`, {
      submissionId: orderId,
    }),
  ).toMatchObject({ status: 200 });
  const count = (minutes: number) =>
    inTx(venue, async (tx) =>
      recentTableOrders(tx, tableId, new Date(Date.now() + minutes * 60000)),
    );
  expect(await count(1)).toEqual({ dishes: 1, cents: 2000 });
  expect.soft(await count(10)).toEqual({ dishes: 0, cents: 0 });
  const { write, press, origin, provider } = phoneCheckout(
    venue,
    deps.ring,
    { billId },
    "5.00",
    "0.00",
  );
  const table = { ...press.table, what: { kind: "amount" } } as const;
  expect(await write(pass, { ...press, table }, origin)).toMatchObject({
    payment: { state: "waiting", stopsAt: expect.any(String) },
  });
  const saved = await send(app, venue.cookie, "PUT", `/api/parties/${partyId}/drafts`, {
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    billId,
    draftId: null,
    revision: 0,
    lines: [{ menuItemId: venue.offerFor("Octopus"), quantity: "1" }],
  });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  const reading = venue.clock.now();
  vi.spyOn(venue.clock, "now").mockReturnValue({
    ...reading,
    instant: new Date(reading.instant.getTime() + 660000),
  });
  expect(
    await settlePendingBillPayments({ ...deps, onlineProvider: async () => provider }),
  ).toMatchObject({ failed: 1, errors: [] });
});

it.each(["printing", "printing with station closed", "merging"])(
  "finishes the order on staff payment after %s",
  async (action) => {
    const { venue, deps, orderId, billId, pass, partyId, tableId } = await readyToPay();
    const app = venue.appWith({ guestRing: deps.ring });
    expect(
      await send(app, venue.cookie, "POST", `/api/tables/${tableId}/guest-job/pay`, {
        submissionId: orderId,
      }),
    ).toMatchObject({ status: 200 });
    let target = billId;
    if (action !== "merging")
      expect(await printBill(venue, { partyId }, billId, true)).toMatchObject({ status: 200 });
    else {
      target = await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, partyId));
      const command = {
        operatorId: venue.operatorId,
        expectedPartyRevision: await partyRevisionOf(venue, billId),
      };
      await inTx(venue, (tx) => mergeBills(tx, venue.cfg, target, billId, command));
    }
    const closed = action === "printing with station closed";
    if (closed) await venue.db.update(kitchenStations).set({ active: false });
    expect(await cashPayment(venue, venue.cookie, target, "20.00")).toMatchObject({ status: 200 });
    expect(await tableOrderStatus(deps, pass, orderId)).toMatchObject({
      state: closed ? "paid" : "sent",
      billId: target,
    });
  },
);

it("staff cash after stopping checkout finishes the phone order only on full payment", async () => {
  const { db, venue, deps, orderId, billId, pass, write, provider, origin, press } =
    await readyToPay();
  const { submissionId } = press;
  await write(pass, press, origin);
  const stop = await venue.app.request(
    `/api/working-orders/${billId}/payments/${submissionId}/cancel`,
    { method: "POST", headers: { cookie: venue.cookie } },
  );
  expect(await stop.json()).toEqual({ outcome: "requested" });
  expect(
    await settlePendingBillPayments({ ...deps, onlineProvider: async () => provider }),
  ).toMatchObject({ failed: 1, errors: [] });
  await takeCashContribution(venue, billId, "5.00");
  expect(await tableOrderStatus(deps, pass, orderId)).toEqual({
    state: "bill",
    submissionId: orderId,
    billId,
  });
  expect(await db.select().from(ticketItems)).toEqual([]);
  expect(await db.select().from(sales)).toEqual([]);
  expect(await cashPayment(venue, venue.cookie, billId, "15.00")).toMatchObject({ status: 200 });
  const issued = await db.select().from(sales);
  expect(issued).toMatchObject([{ workingOrderId: billId, total: 2000 }]);
  expect(
    await send(venue.app, venue.cookie, "POST", `/api/sales/${billId}/receipt`, {}),
  ).toMatchObject({ status: 200 });
  expect(await db.select().from(printJobs).where(eq(printJobs.saleId, issued[0]!.id))).toHaveLength(
    1,
  );
  expect(await db.select().from(ticketItems)).toMatchObject([
    {
      workingOrderLineId: (await db.select().from(workingOrderLines).get())!.id,
      firedAt: expect.any(String),
    },
  ]);
  expect(await tableOrderStatus(deps, pass, orderId)).toEqual({
    state: "sent",
    submissionId: orderId,
    billId,
  });
});

it("two phones press Everything after a waiter takes cash", async () => {
  const db = suite.db;
  const venue = await provisionBillVenue(db);
  const { tableId, tabId: workingOrderId } = await seatedWith(venue, "Octopus");
  await takeCashContribution(venue, workingOrderId, "3.50");
  const left = await scanTable(db, tableId);
  const right = await scanTable(db, tableId);
  const deps = {
    db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
    invoiceEmailAvailable: async () => true,
  };
  const ids = [randomUUID(), randomUUID()] as const;
  const pay = (phone: typeof left, submissionId: string, language = "en", amount = "16.50") =>
    reserveOnlinePayment(deps, venue.cfg, {
      workingOrderId,
      submissionId,
      applied: decimal(amount),
      tip: decimal("0.00"),
      receiptEmail: "first@example.org",
      visit: { ring: phone.ring, pass: phone.pass, language },
    });
  await setPhonePaymentForTest(db, true);
  await expect(pay(left, randomUUID())).rejects.toMatchObject({ code: "payment.not_offered" });
  await setPhonePaymentForTest(db, true, left.ring);
  await expect(pay(left, randomUUID(), "en", "20.00")).rejects.toMatchObject({
    code: "payment.amount_changed",
    params: { owed: "16.50" },
  });
  const attempts = await Promise.allSettled([pay(left, ids[0]), pay(right, ids[1])]);
  const winner = attempts[0].status === "fulfilled" ? 0 : 1;
  const result = attempts[winner];
  if (result.status === "rejected") throw result.reason;
  const saved = result.value;
  const id = ids[winner];
  const [first, other] = winner === 0 ? ([left, right] as const) : ([right, left] as const);
  expect(attempts[1 - winner]).toMatchObject({
    status: "rejected",
    reason: { code: "payment.amount_changed", params: { owed: "0.00" } },
  });
  expect(saved.created).toBe(true);
  await expect(pay(first, id)).resolves.toEqual({ ...saved, created: false });
  await expect(pay(first, id, "es")).rejects.toMatchObject({ code: "submission.id_reused" });
  await expect(pay(other, id)).rejects.toMatchObject({ code: "submission.id_reused" });
  await expect(pay(first, randomUUID())).rejects.toMatchObject({
    code: "payment.in_progress",
    params: { paymentId: saved.paymentRef },
  });
  const visit = await first(workingOrderId);
  if ("error" in visit) throw new Error(visit.error);
  expect(
    (await db.select().from(billPayments)).filter((row) => row.source === "customer"),
  ).toMatchObject([{ phoneId: visit.phoneId, applied: 1650, tip: 0, state: "pending" }]);
  const url = `/api/working-orders/${workingOrderId}/payments`;
  const headers = { cookie: venue.cookie };
  const cancel = (cookie: string) =>
    venue.app.request(`${url}/${id}/cancel`, { method: "POST", headers: { cookie } });
  expect(await (await cancel(venue.cookieNoCard)).json()).toEqual({ outcome: "requested" });
  expect(await (await cancel(venue.cookie)).json()).toEqual({ outcome: "requested" });
  await inTx(venue, (tx) =>
    tx
      .update(deviceProfiles)
      .set({ capabilities: ["take-orders"] })
      .where(eq(deviceProfiles.name, "Cash till")),
  );
  expect((await cancel(venue.cookieNoCard)).status).toBe(403);
  expect(await db.select().from(payments)).toMatchObject([
    { paymentRef: saved.paymentRef, cancelRequestedAt: expect.any(String) },
  ]);
  expect(await (await venue.app.request(url, { headers })).json()).toMatchObject({
    payments: expect.arrayContaining([
      expect.objectContaining({
        submissionId: id,
        entry: "online",
        state: "pending",
        stopRequested: true,
      }),
    ]),
  });
});

async function checkout(toBill = "20.00", tip = "0.00", ...extra: string[]) {
  const db = suite.db;
  const venue = await provisionBillVenue(db, { printReceipts: true });
  const { tableId, tabId: billId, partyId } = await seatedWith(venue, "Octopus", ...extra);
  const payer = await scanTable(db, tableId);
  await setPhonePaymentForTest(db, true, payer.ring);

  return {
    db,
    venue,
    tableId,
    billId,
    partyId,
    payer,
    ...phoneCheckout(venue, payer.ring, { billId }, toBill, tip),
  };
}

function phoneCheckout<T extends { billId: string } | { orderId: string }>(
  venue: Awaited<ReturnType<typeof provisionBillVenue>>,
  ring: Awaited<ReturnType<typeof scanTable>>["ring"],
  target: T,
  toBill: string,
  tip: string,
) {
  const page = {
    state: "pending" as const,
    checkoutId: randomUUID(),
    declined: false,
    url: "https://example.org/pay",
  };
  const initiate = vi.fn(async () => page);
  const emailReady = vi.fn(async () => true);
  const provider = {
    provider: "sumup" as const,
    initiate,
    lookup: async () => page,
    cancel: async () => "cancelled" as const,
  };
  const write = collectionPaymentWriter(
    {
      db: venue.db,
      cfg: venue.cfg,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
      invoiceEmailAvailable: emailReady,
    },
    ring,
    provider,
  );
  const origin = "https://example.org";
  const press = {
    submissionId: randomUUID(),
    table: {
      ...target,
      what: { kind: "everything" },
      toBill,
      tip,
      receipt: { kind: "email", email: "first@example.org", language: "en" },
    },
  } as const;
  return { write, origin, press, page, initiate, emailReady, provider };
}

it.each([
  new AppError("clock.unconfirmed", {}),
  new AppError("clock.unusable", { clockAt: "2001-01-01T00:00:00.000Z", offsetMinutes: 0 }),
  new AppError("storage.disk_full", {}),
  new AppError("bill.reopened", { workingOrderId: randomUUID() }),
  new AppError("adjustment.no_longer_applies", { workingOrderId: randomUUID(), discounts: [] }),
  new AppError("advance.correction_open", {
    workingOrderId: randomUUID(),
    saleId: randomUUID(),
    invoiceNumber: "1",
  }),
  new AppError("sale.total_exceeds_simplified_limit", { total: "20.00", limit: "10.00" }),
])("returns a definite refusal before reserving a phone payment ($code)", async (error) => {
  const { venue, payer, press, write, origin, initiate, db } = await checkout();
  const gate = vi.spyOn(venue.backend, "refuseUntilRecordable").mockRejectedValueOnce(error);
  const reply = await write(payer.pass, press, origin).finally(() => gate.mockRestore());
  expect(reply).toEqual({ status: 409, error: { code: error.code, params: {} } });
  expect(initiate).not.toHaveBeenCalled();
  expect(await db.select().from(billPayments)).toEqual([]);
});

it("refuses a new part payment without a receipt when email stops working", async () => {
  const { db, payer, press, write, origin, initiate, emailReady } = await checkout();
  emailReady.mockResolvedValue(false);
  const table = {
    ...press.table,
    what: { kind: "amount" },
    toBill: "5.00",
    receipt: { kind: "none" },
  } as const;
  expect(await write(payer.pass, { ...press, table }, origin)).toMatchObject({
    status: 409,
    error: { code: "payment.not_offered" },
  });
  expect(await db.select().from(billPayments)).toEqual([]);
  expect(initiate).not.toHaveBeenCalled();
});

it.each(["everything", "amount"] as const)(
  "switching off blocks a new %s payment but keeps a reserved one",
  async (kind) => {
    const { db, payer, press, write, origin, initiate, emailReady } = await checkout();
    const request = {
      ...press,
      table: { ...press.table, what: { kind }, toBill: kind === "amount" ? "5.00" : "20.00" },
    };
    await setPhonePaymentForTest(db, false);
    expect(await write(payer.pass, request, origin)).toMatchObject({
      status: 409,
      error: { code: "payment.not_offered" },
    });
    expect(await db.select().from(billPayments)).toEqual([]);
    expect(initiate).not.toHaveBeenCalled();
    await setPhonePaymentForTest(db, true);
    const started = await write(payer.pass, request, origin);
    expect(started).toMatchObject({ payment: { toBill: request.table.toBill } });
    emailReady.mockResolvedValue(false);
    expect(await write(payer.pass, request, origin)).toEqual(started);
    emailReady.mockResolvedValue(true);
    await setPhonePaymentForTest(db, false);
    expect(await write(payer.pass, request, origin)).toEqual(started);
    expect(initiate).toHaveBeenCalledTimes(1);
  },
);

it("two phones reserve only the food still owed after cash and a pending tip", async () => {
  const { db, venue, tableId, billId, payer, write, origin, press, initiate, page } =
    await checkout();
  await takeCashContribution(venue, billId, "3.50");
  const other = await scanTable(db, tableId);
  const part = (toBill: string) =>
    ({
      submissionId: randomUUID(),
      table: { billId, what: { kind: "amount" }, toBill, tip: "1.25", receipt: { kind: "none" } },
    }) as const;
  const phones = [payer, other] as const;
  const attempts = [part("10.00"), part("10.00")] as const;
  const results = await Promise.all(
    phones.map((phone, i) => write(phone.pass, attempts[i]!, origin)),
  );
  const winner = results[0] && "payment" in results[0] ? 0 : 1;
  expect(results[winner]).toMatchObject({
    payment: { amount: "11.25", toBill: "10.00", tip: "1.25" },
  });
  expect(results[1 - winner]).toMatchObject({
    status: 409,
    error: { code: "payment.amount_changed", params: { owed: "6.50" } },
  });
  const first = attempts[winner];
  for (const change of [{ what: press.table.what }, { receipt: press.table.receipt }]) {
    expect(
      await write(phones[winner].pass, { ...first, table: { ...first.table, ...change } }, origin),
    ).toMatchObject({ error: { code: "submission.id_reused" } });
  }
  const last = phones[1 - winner]!.pass;
  expect(await write(last, part("6.50"), origin)).toMatchObject({
    status: 409,
    error: { code: "payment.receipt_needed" },
  });
  initiate.mockResolvedValueOnce({ ...page, checkoutId: randomUUID() });
  expect(await write(last, part("6.49"), origin)).toMatchObject({
    payment: { toBill: "6.49", amount: "7.74" },
  });
  expect(initiate).toHaveBeenCalledTimes(2);
});

it("refuses a tip before checkout when the venue disables tips", async () => {
  const { db, payer, write, origin, press, initiate } = await checkout("20.00", "2.50");
  await setTipsForTest(db, false);
  expect(await write(payer.pass, press, origin)).toEqual({
    status: 409,
    error: { code: "bill.tip_not_allowed", params: {} },
  });
  expect(initiate).not.toHaveBeenCalled();
});

it.each([
  ["0.00", "20.00"],
  ["2.50", "22.50"],
])("only the payer sees the checkout link and can stop the payment with tip %s", checkPayer);

async function checkPayer(tip: string, amount: string) {
  const { db, venue, tableId, billId, payer, write, origin, press, page } = await checkout(
    "20.00",
    tip,
  );
  const other = await scanTable(db, tableId);
  const result = await write(payer.pass, press, origin);
  expect(result).toMatchObject({
    payment: {
      state: "waiting",
      payUrl: page.url,
      amount,
      tip,
      toBill: "20.00",
      stopsAt: expect.any(String),
    },
  });
  if (!result || !("payment" in result)) throw new Error("Missing payment");
  await db.update(floorZones).set({ tableOrdering: "on" });
  const view = createPublicMenuView(db, "en", {
    zoneId: venue.zoneId,
    now: () => venue.clock.now().instant,
    tables: { ring: payer.ring, annotators: [] },
  });
  const balance = { paid: "0.00", waiting: "20.00", owed: "0.00" };
  try {
    const read = view.ordering!.table!;
    expect(await read(other.pass, billId)).toMatchObject({
      table: { bill: { ...balance, payments: [] } },
    });
    const own = await read(payer.pass, billId);
    expect(own).not.toHaveProperty("table.bill.readerPending");
    expect(own).toMatchObject({
      table: { bill: { ...balance, payments: [result.payment] } },
    });
  } finally {
    view.close();
  }
  const stop = { paymentId: result.payment.paymentId };
  expect(await write(other.pass, press, origin)).toMatchObject({
    status: 409,
    error: { code: "submission.id_reused" },
  });
  expect(await write(other.pass, stop, origin)).toEqual({
    status: 401,
    error: { code: "pass.invalid", params: {} },
  });
  expect((await db.select().from(billPayments))[0]?.state).toBe("pending");
  expect(await write(payer.pass, stop, origin)).toMatchObject({
    payment: { ...stop, state: "stopped", payUrl: null },
  });
}

async function blockPayment(
  venue: Awaited<ReturnType<typeof provisionBillVenue>>,
  billId: string,
  kind: string,
  printBeforeCorrection?: string,
) {
  if (kind === "correction") {
    const bills = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
    const saleId = await bills.advance(billId, "10.00");
    if (printBeforeCorrection)
      await printed(venue, { partyId: printBeforeCorrection, tabId: billId });
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    await openedCorrection(
      venue,
      saleId,
      {
        submissionId: randomUUID(),
        gross: "10.00",
        reasonId: reason!.id,
        note: "Sent back",
        expectedSplit: [{ rate: "10.00", base: "9.09", tax: "0.91" }],
        override: { personId: venue.adminId, pin: "1234" },
      },
      venue.cookie,
    );
  }
  if (kind === "reader") await strandedPending(venue, billId, 350);
  if (kind === "refund") {
    const id = await takeContribution(venue, billId, "10.00", { method: "card" });
    venue.card.scriptNextRefund({
      made: "completed",
      answer: { kind: "uncertain", reason: "timeout" },
    });
    await refundAsManager(venue, billId, id, "5.00");
  }
}

it.each([
  ["reader", "16.50", "order.payment_in_flight"],
  ["correction", "10.00", "advance.correction_open"],
  ["refund", "10.00", "bill.refund_in_progress"],
  ["printed", "20.00", "bill.closed"],
  ["reopened", "20.00", "bill.closed"],
] as const)(
  "refuses Everything before calling the provider for a bill with %s",
  async (kind, toBill, code) => {
    const { venue, billId, partyId, payer, write, origin, press, initiate } =
      await checkout(toBill);
    const line = { menuItemId: venue.offerFor("Octopus"), quantity: "1" };
    await blockPayment(venue, billId, kind);
    if (kind === "printed") await printed(venue, { partyId, tabId: billId });
    if (kind === "reopened") {
      expect((await cashPayment(venue, venue.cookie, billId, "20.00")).status).toBe(200);
      expect((await reopenInPlace(venue, billId)).status).toBe(200);
      expect(
        (
          await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
            expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
            submissionId: randomUUID(),
            expectedPartyRevision: revisionOf(venue, partyId),
            groups: [{ lines: [line], release: "fire" }],
          })
        ).status,
      ).toBe(200);
    }
    const result = await write(payer.pass, press, origin);
    expect(result).toMatchObject({ status: 409, error: { code } });
    if (kind === "correction") expect(result).toEqual({ status: 409, error: { code, params: {} } });
    const what = { kind: "dishes" as const, lines: [{ lineId: randomUUID(), quantity: 1 }] };
    const question = { ...press, asking: true as const, table: { ...press.table, what } };
    if (code === "bill.closed") expect(await write(payer.pass, question, origin)).toEqual(result);
    expect(initiate).not.toHaveBeenCalled();
    const bill = await inTx(venue, (tx) =>
      guestBillBalance(
        tx,
        { billId, name: null, number: 1 },
        venue.clock.now().instant,
        venue.zoneId,
      ),
    );
    expect(bill.printed).toBe(kind === "printed");
    if (kind === "reopened") expect(bill.tillOnly).toBe(true);
  },
);

it.each([
  ["reader", "bill.payment_in_progress"],
  ["correction", "advance.correction_open"],
  ["refund", "bill.refund_in_progress"],
  ["stale quantity", "payment.dishes_taken"],
] as const)("refuses a dish before checkout for %s", async (kind, code) => {
  const { db, venue, billId, payer, write, origin, press, initiate } = await checkout(
    "20.00",
    "0.00",
    "Croquettes",
  );
  const [dish, free] = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  await blockPayment(venue, billId, kind);
  const lineId = dish!.id;
  const stale = kind === "stale quantity";
  const what = { kind: "dishes" as const, lines: [{ lineId, quantity: stale ? 2 : 1 }] };
  if (stale) what.lines.push({ lineId: free!.id, quantity: 1 });
  const table = { ...press.table, what, toBill: stale ? "50.00" : "20.00" };
  const result = await write(payer.pass, { ...press, table }, origin);
  if (kind === "correction") expect(result).toEqual({ status: 409, error: { code, params: {} } });
  expect(result).toMatchObject({
    status: 409,
    error: { code, params: stale ? { lineIds: [lineId] } : {} },
  });
  expect(initiate).not.toHaveBeenCalled();
  expect(
    await db.select().from(workingOrderLines).where(eq(workingOrderLines.workingOrderId, billId)),
  ).toHaveLength(2);
});

it("offers checkout for sent dishes while a waiter has a draft", async () => {
  const { venue, billId, partyId, payer, write, origin, press, page } = await checkout();
  const line = { menuItemId: venue.offerFor("Octopus"), quantity: "1" };
  await inTx(venue, (tx) =>
    saveDraftForTest(tx, partyId, venue.operatorId, {
      billId,
      draftId: null,
      revision: 0,
      lines: [{ ...line, options: [], extras: [], note: null, courseId: null, makeAt: null }],
    }),
  );
  expect(await write(payer.pass, press, origin)).toMatchObject({
    payment: { state: "waiting", payUrl: page.url, amount: "20.00" },
  });
});

it("returns the moved dish checkout on retry and leaves a waiter's draft on the source", async () => {
  const { db, venue, billId, partyId, tableId, payer, write, origin, press, page, initiate } =
    await checkout("20.00", "0.00", "Croquettes");
  const [dish] = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  const draft = await inTx(venue, (tx) =>
    saveDraftForTest(tx, partyId, venue.operatorId, {
      billId,
      draftId: null,
      revision: 0,
      lines: [
        {
          menuItemId: venue.offerFor("Octopus"),
          quantity: "1",
          options: [],
          extras: [],
          note: null,
          courseId: null,
          makeAt: null,
        },
      ],
    }),
  );
  const edit = await inTx(venue, (tx) => readBillEditState(tx, billId));
  await expect(
    inTx(venue, (tx) => requirePartyClosingEdits(tx, partyId, null, [edit])),
  ).rejects.toMatchObject({ code: "draft.taken_over" });
  const what = { kind: "dishes" as const, lines: [{ lineId: dish!.id, quantity: 1 }] };
  const pay = () => write(payer.pass, { ...press, table: { ...press.table, what } }, origin);
  const first = await pay();
  expect(first).toMatchObject({ payment: { state: "waiting", payUrl: page.url, amount: "20.00" } });
  if (!first || !("payment" in first)) throw new Error("Missing dish checkout");
  const { paymentId } = first.payment;
  expect(await pay()).toMatchObject({ payment: { paymentId, state: "waiting" } });
  const other = await scanTable(db, tableId);
  await db.update(floorZones).set({ tableOrdering: "on" });
  const view = createPublicMenuView(db, "en", {
    zoneId: venue.zoneId,
    now: () => venue.clock.now().instant,
    tables: { ring: payer.ring, annotators: [] },
  });
  try {
    const read = view.ordering!.table!;
    const courses = [
      {
        dishes: expect.arrayContaining([
          expect.objectContaining({
            lineId: dish!.id,
            money: "being_paid",
            price: "20.00",
            canChange: false,
          }),
          expect.objectContaining({ money: "owed", price: "10.00" }),
        ]),
      },
    ];
    expect(await read(other.pass, billId)).toMatchObject({
      table: {
        bills: [{ billId }],
        bill: { courses, total: "10.00", owed: "10.00", payments: [] },
      },
    });
    expect(await read(payer.pass, billId)).toMatchObject({
      table: { bill: { courses, owed: "10.00", payments: [first.payment] } },
    });
  } finally {
    view.close();
  }
  expect(initiate).toHaveBeenCalledTimes(1);
  expect(await inTx(venue, (tx) => readBillEditState(tx, billId))).toMatchObject({
    draftId: draft.id,
    editorId: venue.operatorId,
  });
  expect(await db.select().from(billPayments)).toMatchObject([
    { workingOrderId: expect.not.stringMatching(billId) },
  ]);
});

it.each(["printed", "reopened", "moved"])(
  "refuses a %s dish still on a receipt before checkout",
  async (state) => {
    const { venue, billId, partyId, payer, write, origin, press, initiate } = await checkout(
      "20.00",
      "0.00",
      "Croquettes",
      TORTE,
    );
    await printed(venue, { partyId, tabId: billId });
    const [dish, other] = await dishesOf(venue, billId);
    if (state !== "printed") expect((await reopenInPlace(venue, billId)).status).toBe(200);
    let target = billId;
    if (state === "moved") {
      const url = `/api/bills/${billId}/move-dishes`;
      const moved = await send(
        venue.app,
        venue.cookie,
        "POST",
        url,
        await observedBillActionBody(venue.db, url, {
          partyId,
          expectedPartyRevision: revisionOf(venue, partyId),
          lineIds: [dish!.id, other!.id],
          toBillId: null,
        }),
      );
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      target = moved.json.billId as string;
    }
    const what = { kind: "dishes" as const, lines: [{ lineId: dish!.id, quantity: 1 }] };
    expect(
      await write(
        payer.pass,
        { ...press, table: { ...press.table, billId: target, what } },
        origin,
      ),
    ).toMatchObject({ status: 409, error: { code: "bill.closed", params: { billId: target } } });
    expect(initiate).not.toHaveBeenCalled();
    expect(await dishesOf(venue, target)).toContainEqual(expect.objectContaining({ id: dish!.id }));
  },
);

it("reprices a €15 selection after a €7.01 bill discount and leaves the spare cent on the source", async () => {
  const { venue, billId, payer, write, origin, press, initiate } = await checkout(
    "15.00",
    "0.00",
    "House salad",
    "Small beer",
  );
  const lines = (await dishesOf(venue, billId))
    .slice(1)
    .map(({ id }) => ({ lineId: id, quantity: 1 }));
  const pay = (toBill: string) =>
    write(
      payer.pass,
      { ...press, table: { ...press.table, toBill, what: { kind: "dishes", lines } } },
      origin,
    );
  await inTx(venue, async (tx) =>
    holdDiscount(
      tx,
      {
        staffId: venue.operatorId,
        reasonId: { complaint: await reasonIdOf(tx, COMP_BILL_REASON) },
      },
      { workingOrderId: billId, action: "discount_amount", percentBp: null, amount: 701 },
    ),
  );
  expect(await pay("15.00")).toMatchObject({
    status: 409,
    error: { code: "payment.amount_changed", params: { owed: "27.99", toBill: "12.00" } },
  });
  expect(initiate).not.toHaveBeenCalled();
  expect(await pay("12.00")).toMatchObject({ payment: { amount: "12.00" } });
  expect(
    await inTx(venue, (tx) =>
      guestBillBalance(
        tx,
        { billId, name: null, number: 1 },
        venue.clock.now().instant,
        venue.zoneId,
      ),
    ),
  ).toMatchObject({ owed: "15.99" });
});

it("choosing every dish pays the original bill", async () => {
  const { db, billId, payer, write, origin, press, page } = await checkout(
    "30.00",
    "0.00",
    "Croquettes",
  );
  const rows = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId));
  const what = {
    kind: "dishes" as const,
    lines: rows.map((row) => ({ lineId: row.id, quantity: 1 })),
  };
  expect(
    await write(payer.pass, { ...press, table: { ...press.table, what } }, origin),
  ).toMatchObject({ payment: { amount: "30.00", payUrl: page.url } });
  expect(await db.select().from(billPayments)).toMatchObject([
    { workingOrderId: billId, applied: 3000 },
  ]);
});

it.each([599999, 600000])("dish checkout link returned after %i ms", async (elapsed) => {
  const { db, billId, payer, write, origin, press, page, initiate, venue } = await checkout(
    "20.00",
    "0.00",
    "Croquettes",
  );
  const [dish] = await db
    .select()
    .from(workingOrderLines)
    .where(eq(workingOrderLines.workingOrderId, billId))
    .orderBy(workingOrderLines.lineNo);
  const what = { kind: "dishes" as const, lines: [{ lineId: dish!.id, quantity: 1 }] };
  const reading = venue.clock.now();
  const clock = vi.spyOn(venue.clock, "now").mockReturnValue(reading);
  initiate.mockImplementationOnce(async () => {
    const [saved] = await db.select().from(payments);
    clock.mockReturnValue({
      ...reading,
      instant: new Date(Date.parse(saved!.createdAt) + elapsed),
    });
    return page;
  });
  expect(
    await write(payer.pass, { ...press, table: { ...press.table, what } }, origin),
  ).toMatchObject({ payment: { state: "waiting", payUrl: elapsed < 600000 ? page.url : null } });
  expect(initiate).toHaveBeenCalledOnce();
});

it("shares the food payment but only the paying phone sees its tip and card digits", async () => {
  const { db, venue, tableId, billId, payer, write, origin, press, initiate } = await checkout(
    "10.00",
    "2.50",
  );
  const other = await scanTable(db, tableId);
  initiate.mockResolvedValue({
    state: "paid",
    checkoutId: randomUUID(),
    externalRef: randomUUID(),
  } as never);
  const table = { ...press.table, what: { kind: "amount" }, receipt: { kind: "none" } } as const;
  expect(await write(payer.pass, { ...press, table }, origin)).toMatchObject({
    payment: { state: "paid" },
  });
  await db.update(payments).set({ cardLast4: "0421" });
  const view = createPublicMenuView(db, "en", {
    zoneId: venue.zoneId,
    now: () => venue.clock.now().instant,
    tables: { ring: payer.ring, annotators: [] },
  });
  try {
    const read = view.ordering!.table!;
    const shared = {
      state: "received",
      method: "card",
      applied: "10.00",
      refunds: [],
      createdAt: expect.any(String),
      receivedAt: expect.any(String),
    };
    const own = await read(payer.pass, billId);
    expect(own).toHaveProperty("table.bill.history", {
      timeZone: expect.any(String),
      tips: "2.50",
      payments: [{ ...shared, tip: "2.50", cardLast4: "0421" }],
    });
    const guest = await read(other.pass, billId);
    expect(guest).toHaveProperty("table.bill.payments", []);
    expect(guest).toHaveProperty("table.bill.history", {
      timeZone: expect.any(String),
      tips: "0.00",
      payments: [{ ...shared, tip: "0.00" }],
    });
    expect(JSON.stringify(guest)).not.toMatch(/"cardLast4"|"2\.50"|"12\.50"/);
    const [payment] = await db.select().from(billPayments);
    const refund = await refundAsManager(venue, billId, payment!.id, "10.00", {
      tip: "2.50",
      cashInstead: true,
    });
    expect(refund, JSON.stringify(refund)).toMatchObject({ status: 200 });
    for (const [phone, tipAmount] of [
      [payer, "2.50"],
      [other, "0.00"],
    ] as const) {
      const returned = await read(phone.pass, billId);
      expect(returned).toHaveProperty("table.bill.history.tips", "0.00");
      expect(returned).toHaveProperty("table.bill.history.payments.0.refunds", [
        {
          method: "cash",
          appliedAmount: "10.00",
          tipAmount,
          state: "completed",
          createdAt: expect.any(String),
          completedAt: expect.any(String),
        },
      ]);
    }
  } finally {
    view.close();
  }
});

it("says the receipt email is queued in every answer after a lost reply", async () => {
  const { db, venue, billId, payer, write, origin, press, initiate } = await checkout();
  const paid = { state: "paid", checkoutId: randomUUID(), externalRef: randomUUID() };
  initiate.mockResolvedValue(paid as never);
  const pay = () => write(payer.pass, press, origin);
  const answer = { state: "paid", declined: false, emailQueued: true };
  expect(await pay()).toMatchObject({ payment: answer });
  const again = await pay();
  expect(again).toMatchObject({ payment: answer });
  expect(JSON.stringify(again)).not.toContain("example.org");
  const [row] = await db.select().from(payments);
  expect(await collectionPaymentReader(db)(row!.paymentRef)).toEqual(answer);
  const [{ phoneId } = { phoneId: null }] = await db.select().from(billPayments);
  expect(
    await inTx(venue, (tx) => phonePayments(tx, db, billId, phoneId!, new Date())),
  ).toMatchObject([answer]);
});

it.each(["an extra on its own", "half of a single piece"])(
  "refuses %s as an invalid choice, not as taken",
  async (choice) => {
    const { db, venue, billId, partyId, payer, write, origin, press, initiate } = await checkout();
    const [octopus] = await db.select().from(products).where(eq(products.name, "Octopus"));
    const { listId, productIds } = await inTx(venue, async (tx) => {
      const list = await addExtras(tx, venue.cfg, octopus!.id, [
        { name: "Aioli", customerName: "Garlic sauce", kitchenName: "AIOLI" },
      ]);
      await republishMenus(tx);
      return list;
    });
    const added = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, partyId),
      groups: [
        {
          release: "fire",
          lines: [
            {
              menuItemId: venue.offerFor("Octopus"),
              quantity: "1",
              extras: [{ listId, picks: [{ productId: productIds[0]!, quantity: 1 }] }],
            },
          ],
        },
      ],
    });
    expect(added.status, JSON.stringify(added.json)).toBe(200);
    const rows = await db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId));
    const extra = rows.find((row) => row.parentLineId !== null)!;
    const half = choice.startsWith("half");
    const line = half
      ? { lineId: rows.find((row) => row.parentLineId === null)!.id, quantity: 0.5 }
      : { lineId: extra.id, quantity: 1 };
    const table = {
      ...press.table,
      what: { kind: "dishes" as const, lines: [line] },
      toBill: half ? "10.00" : "0.50",
    };
    expect(await write(payer.pass, { ...press, table }, origin)).toEqual({
      status: 400,
      error: { code: "request.invalid", params: { field: "table.what" } },
    });
    expect(initiate).not.toHaveBeenCalled();
  },
);

it.each([true, false])(
  "asks about allergies only if payment sends dishes (saved before payment: %s)",
  async (saved) => {
    const setup = saved ? await readyToPay() : await checkout();
    const { db, venue, billId, partyId } = setup;
    if ("pay" in setup) expect(await setup.pay()).toEqual({ status: 200, json: { billId } });
    const payer = "payer" in setup ? setup.payer : { ring: setup.deps.ring, pass: setup.pass };
    const { write, origin, press, emailReady } = phoneCheckout(
      venue,
      payer.ring,
      { billId },
      "20.00",
      "0.00",
    );
    expect(await db.select().from(ticketItems)).toHaveLength(saved ? 0 : 1);
    const summary = tableSummary(payer.ring, { payment: { invoiceEmailAvailable: emailReady } });
    const read = () =>
      inTx(venue, (tx) => summary(tx, payer.pass, venue.clock.now().instant, billId));
    await db
      .update(parties)
      .set({
        allergyAnswer: null,
        allergyAnsweredBy: null,
        allergyAnsweredAt: null,
        allergyAnsweredByCustomer: false,
      })
      .where(eq(parties.id, partyId));
    if (!saved) await expect(read()).resolves.toMatchObject({ table: { phonePayment: true } });
    await db.update(floorZones).set({ tablePayFirst: true }).where(eq(floorZones.id, venue.zoneId));
    if (saved) {
      await expect.soft(read()).resolves.toMatchObject({ table: { phonePayment: false } });
      expect(await write(payer.pass, press, origin)).toMatchObject({
        status: 409,
        error: { code: "payment.not_offered" },
      });
      expect(await db.select().from(billPayments)).toEqual([]);
      await inTx(venue, (tx) =>
        VENUE_SERVICE.writePartyAllergy(
          tx,
          partyId,
          { answer: "none", guests: [] },
          venue.operatorId,
        ),
      );
    }
    await expect.soft(read()).resolves.toMatchObject({ table: { phonePayment: true } });
    expect(await write(payer.pass, press, origin)).toMatchObject({
      payment: { state: "waiting", amount: "20.00" },
    });
  },
);

it("checks the room’s phone payment choice on the bill and again at checkout", async () => {
  const { db, venue, payer, billId, write, origin, press, emailReady } = await checkout();
  const summary = tableSummary(payer.ring, { payment: { invoiceEmailAvailable: emailReady } });
  const read = () =>
    inTx(venue, (tx) => summary(tx, payer.pass, venue.clock.now().instant, billId));
  const override = (phonePayment: boolean | null) =>
    db.update(floorZones).set({ phonePayment }).where(eq(floorZones.id, venue.zoneId));
  await db.update(departments).set({ phonePayment: true });
  await override(false);
  await expect.soft(read()).resolves.toMatchObject({ table: { phonePayment: false } });
  expect(await write(payer.pass, press, origin)).toMatchObject({
    status: 409,
    error: { code: "payment.not_offered" },
  });
  expect(await db.select().from(billPayments)).toEqual([]);
  await override(null);
  await expect(read()).resolves.toMatchObject({ table: { phonePayment: true } });
  await db.update(departments).set({ phonePayment: false });
  await expect(read()).resolves.toMatchObject({ table: { phonePayment: false } });
  await override(true);
  expect(await write(payer.pass, press, origin)).toMatchObject({ payment: { state: "waiting" } });
});

it("starts Pay for the seated party after phone ordering switches Off", async () => {
  const { db, payer, write, origin, press, page } = await checkout();
  await db.update(floorZones).set({ tableOrdering: "off" });
  expect(await write(payer.pass, press, origin)).toMatchObject({
    payment: { state: "waiting", payUrl: page.url, amount: "20.00" },
  });
});

it("offers the printed balance after an advance and cash only in a pay-later room", async () => {
  const { venue, billId, partyId } = await checkout("15.00", "1.00", "Croquettes");
  const balance = () =>
    inTx(venue, (tx) =>
      guestBillBalance(
        tx,
        { billId, name: null, number: 1 },
        venue.clock.now().instant,
        venue.zoneId,
      ),
    );
  const bills = advanceBills(() => ({ venue, offerFor: venue.offerFor }));
  await bills.advance(billId, "5.00");
  await printed(venue, { partyId, tabId: billId });
  await takeCashContribution(venue, billId, "10.00");
  expect(await balance()).toMatchObject({ printed: true, owed: "15.00", payPrinted: true });
  await inTx(venue, (tx) =>
    tx.update(floorZones).set({ tablePayFirst: true }).where(eq(floorZones.id, venue.zoneId)),
  );
  expect(await balance()).not.toHaveProperty("payPrinted");
});

it("reserves the printed remainder once across two phones and a till", async () => {
  const { db, venue, tableId, partyId, billId, payer, press, write, origin, initiate } =
    await checkout("15.00", "1.00", "Croquettes");
  const other = await scanTable(db, tableId);
  await advanceBills(() => ({ venue, offerFor: venue.offerFor })).advance(billId, "5.00");
  await printed(venue, { partyId, tabId: billId });
  await takeCashContribution(venue, billId, "10.00");
  const table = { ...press.table, receipt: { kind: "none" as const } };
  expect(
    await write(
      payer.pass,
      {
        submissionId: randomUUID(),
        table: { ...table, what: { kind: "amount" }, toBill: "2.00" },
      },
      origin,
    ),
  ).toMatchObject({ error: { code: "bill.closed" } });
  expect(initiate).not.toHaveBeenCalled();
  const result = await write(payer.pass, { ...press, table }, origin);
  expect(result).toMatchObject({
    payment: { amount: "16.00", toBill: "15.00", tip: "1.00" },
  });
  expect(await write(other.pass, { submissionId: randomUUID(), table }, origin)).toMatchObject({
    error: { code: "payment.amount_changed", params: { owed: "0.00" } },
  });
  expect(initiate).toHaveBeenCalledTimes(1);
  expect((await cashPayment(venue, venue.cookie, billId, "15.00")).status).toBe(409);
  if (!result || !("payment" in result)) throw new Error("Missing checkout");
  expect(await write(payer.pass, { paymentId: result.payment.paymentId }, origin)).toMatchObject({
    payment: { state: "stopped" },
  });
  expect((await cashPayment(venue, venue.cookie, billId, "15.00")).status).toBe(200);
});

it("refuses the printed balance while the reader holds part of it", async () => {
  const { venue, partyId, billId, payer, press, write, origin, initiate } = await checkout("16.50");
  await printed(venue, { partyId, tabId: billId });
  await strandedPending(venue, billId, 350);
  const table = { ...press.table, receipt: { kind: "none" as const } };
  expect(await write(payer.pass, { ...press, table }, origin)).toMatchObject({
    error: { code: "order.payment_in_flight" },
  });
  expect(initiate).not.toHaveBeenCalled();
});

it("refuses a printed advance under correction before taking the card", async () => {
  const { venue, partyId, billId, payer, press, write, origin, initiate } = await checkout("10.00");
  await blockPayment(venue, billId, "correction", partyId);
  const table = { ...press.table, receipt: { kind: "none" as const } };
  expect(await write(payer.pass, { ...press, table }, origin)).toMatchObject({
    error: { code: "advance.correction_open" },
  });
  expect(initiate).not.toHaveBeenCalled();
});

it("refuses phone payment after a reopened bill is printed again", async () => {
  const { venue, partyId, billId, payer, press, write, origin, initiate } = await checkout();
  await printed(venue, { partyId, tabId: billId });
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  expect((await printReopened(venue, billId)).status).toBe(200);
  const table = { ...press.table, receipt: { kind: "none" as const } };
  expect(await write(payer.pass, { ...press, table }, origin)).toMatchObject({
    error: { code: "bill.closed" },
  });
  expect(initiate).not.toHaveBeenCalled();
});

it("offers Pay on a second bill, except while a reopened bill its dish came from waits for the button", async () => {
  const { venue, partyId, billId, payer, press, write, origin, initiate, page } = await checkout(
    "30.00",
    "0.00",
    "Croquettes",
  );
  const move = async (name: string, toBillId: string | null) => {
    const dish = (await dishesOf(venue, billId)).find((line) => line.name === name)!;
    const path = `/api/bills/${billId}/move-dishes`;
    const body = await observedBillActionBody(venue.db, path, {
      lineIds: [dish.id],
      toBillId,
      partyId,
      expectedPartyRevision: revisionOf(venue, partyId),
    });
    const moved = await send(venue.app, venue.cookie, "POST", path, body);
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    return moved.json.billId as string;
  };
  const second = await move("Croquettes", null);
  const bill = { billId: second, name: null, number: 2 };
  const now = venue.clock.now().instant;
  const shown = () => inTx(venue, (tx) => guestBillBalance(tx, bill, now, venue.zoneId));
  const pay = () =>
    write(payer.pass, { ...press, table: { ...press.table, billId: second } }, origin);
  expect(await shown()).not.toHaveProperty("tillOnly");
  await printed(venue, { partyId, tabId: billId });
  expect((await reopenInPlace(venue, billId)).status).toBe(200);
  expect(await shown()).not.toHaveProperty("tillOnly");

  await move("Octopus", second);
  expect(await pay()).toMatchObject({ status: 409, error: { code: "bill.reopened" } });
  expect(initiate).not.toHaveBeenCalled();
  expect(await shown()).toMatchObject({ owed: "30.00", tillOnly: true });

  expect((await pressClose(venue, venue.cookie, billId)).status).toBe(200);
  expect(await shown()).not.toHaveProperty("tillOnly");
  expect(await pay()).toMatchObject({ payment: { payUrl: page.url, amount: "30.00" } });
});

it("never labels an unreleased dish Sent even if staff took cash while the station was closed", async () => {
  const { db, venue, deps, orderId, billId, pass, tableId } = await readyToPay();
  const app = venue.appWith({ guestRing: deps.ring });
  expect(
    await send(app, venue.cookie, "POST", `/api/tables/${tableId}/guest-job/pay`, {
      submissionId: orderId,
    }),
  ).toMatchObject({ status: 200 });
  const bill = () =>
    inTx(venue, (tx) =>
      guestBillBalance(
        tx,
        { billId, number: 1, name: null },
        venue.clock.now().instant,
        venue.zoneId,
      ),
    );
  const courses = [{ dishes: [{ state: "not_started", canChange: false }] }];
  expect(await bill()).toMatchObject({ courses, owed: "20.00" });
  await db.update(kitchenStations).set({ active: false });
  expect(await cashPayment(venue, venue.cookie, billId, "20.00")).toMatchObject({ status: 200 });
  expect(await tableOrderStatus(deps, pass, orderId)).toEqual({
    state: "paid",
    submissionId: orderId,
    billId,
  });
  expect(await bill()).toMatchObject({ courses, paid: "20.00" });
  expect(await db.select().from(ticketItems)).toEqual([]);
});

it("pauses pay-first scans, quotes, sends and staff acceptance while receipt email is down", async () => {
  const { db, venue, payer, billId, emailReady } = await checkout();
  const existingTickets = await db.select().from(ticketItems);
  await db.update(floorZones).set({ tableOrdering: "on", tablePayFirst: true });
  const table = await inTx(venue, (tx) => createTable(tx, { label: "Door", zoneId: venue.zoneId }));
  const { pass, ring } = await scanTable(db, table.id);
  const { menus } = await inTx(venue, (tx) => VENUE_SERVICE.listZoneOffers(tx, venue.zoneId));
  const payment = { invoiceEmailAvailable: emailReady };
  const view = createPublicMenuView(
    db,
    "en",
    {
      zoneId: venue.zoneId,
      now: () => venue.clock.now().instant,
      tables: { ring, annotators: [] },
      payment,
    },
    venue.cfg,
  );
  try {
    const { table: read, tableOrder } = view.ordering!;
    const quote = {
      expectedTotal: "20.00",
      table: {
        bill: { newBill: { name: null, knownSeated: false } },
        party: { guests: 2, allergies: [] },
      },
      menuVersionId: menus[0]!.versionId,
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
    };
    const order = (submissionId: string) =>
      tableOrder!(pass, { ...quote, submissionId }, () => true);
    const accept = (submissionId: string) =>
      send(
        venue.appWith({ guestRing: ring, ...payment }),
        venue.cookie,
        "POST",
        `/api/tables/${table.id}/guest-job/answer`,
        { kind: "accept", submissionId },
      );
    emailReady.mockResolvedValue(false);
    expect.soft(await read!(payer.pass)).toMatchObject({
      table: {
        ordering: { state: "menu_only" },
        bills: [],
        call: "not_offered",
        phonePayment: false,
      },
    });
    const refused = { status: 409, error: { code: "ordering.not_open" } };
    expect(await tableOrder!(pass, quote)).toMatchObject(refused);
    expect(await order(randomUUID())).toMatchObject(refused);
    emailReady.mockResolvedValue(true);
    expect(await read!(payer.pass)).toMatchObject({
      table: { ordering: { state: "open" }, bills: [{ billId, paid: false }] },
    });
    expect(await tableOrder!(pass, quote)).toMatchObject({ total: "20.00", needsWaiter: true });
    const first = randomUUID();
    expect(await order(first)).toEqual({ state: "waiting", submissionId: first });
    emailReady.mockResolvedValue(false);
    expect(await accept(first)).toMatchObject({ status: 409, json: refused.error });
    emailReady.mockResolvedValue(true);
    const second = randomUUID();
    expect(await order(second)).toEqual({ state: "waiting", submissionId: second });
    expect((await accept(second)).status).toBe(204);
    expect(await db.select().from(ticketItems)).toEqual(existingTickets);
  } finally {
    view.close();
  }
});
