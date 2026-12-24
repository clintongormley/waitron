import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it, vi } from "vitest";
import { persons } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { loginWithPin } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { SimulatorPaymentProvider } from "@waitron/payments";
import { readBillEditState } from "./bill-editing.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { mountTillApi } from "./till-api.js";
import { send, type Answer } from "./testing/bill-venue.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { placeGroups } from "./testing/group-submit-fixture.js";
import { inTx, revisionOf, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import { sessionCookieForTest } from "./testing/session-device.js";
import {
  addSpecDishesToFullMenu,
  printSpecBill,
  serveSpecBill,
  setupSetMenuSpecVenue,
  specDeps,
  specLineId,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import "./errors.js";

// A payment that would close a reopened bill its dishes came from is refused, before any money
// moves, for what that close would refuse; a printed bill keeps the copy route instead (plan
// PR 2b-i-b, the watcher's clearance, point 1).
let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;
let app: Hono;
let cookie: string;
let card: SimulatorPaymentProvider;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    const token = await inTx(venue, async (tx) => {
      const [owner] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      return (
        await loginWithPin(tx, {
          deviceId: venue.cfg.origin.deviceId,
          personId: owner!.id,
          pin: "1234",
        })
      ).token;
    });
    app = new Hono();
    mountTillApi(
      app,
      {
        ...specDeps(spec),
        cfg: venue.cfg,
        venueLocale: "es-ES",
        secureCookies: false,
        cardProvider: (card = new SimulatorPaymentProvider(db)),
      },
      () => {},
    );
    cookie = await sessionCookieForTest(db, token);
  },
});

type Bill = { partyId: string; tabId: string };

const post = (path: string, body: unknown): Promise<Answer> =>
  send(app, cookie, "POST", path, body);

/** A Soup and a Sirloin in a Daily holding 10% off, and a Water, served and printed. */
async function printedDaily(): Promise<Bill> {
  const bill = await servedDaily();
  await printSpecBill(spec, bill.partyId, bill.tabId);
  return bill;
}

/** {@link printedDaily}'s bill, served but not printed. */
async function servedDaily(): Promise<Bill> {
  const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await inTx(venue, (tx) =>
    placeGroups(tx, venue.cfg, bill.partyId, {
      operatorId: venue.operator.personId,
      billId: bill.tabId,
      groups: [
        {
          lines: [ordinary.Soup, ordinary.Sirloin, venue.item("Water")].map((menuItemId) => ({
            menuItemId,
            quantity: "1",
          })),
          release: "fire",
        },
      ],
    }),
  );
  const complaint = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
  const daily = await specLineId(spec, bill.tabId, "Daily menu");
  await inTx(venue, (tx) =>
    holdDiscount(
      tx,
      { reasonId: { complaint }, staffId: venue.operator.personId },
      {
        workingOrderId: bill.tabId,
        setMenuId: spec.daily.menuId,
        setMenuName: spec.daily.name,
        setMenuLineId: daily,
      },
    ),
  );
  await serveSpecBill(spec, bill.partyId, bill.tabId);
  return bill;
}

async function billRevision(billId: string): Promise<number> {
  return venue.db.all<{ revision: number }>(
    sql`select revision from working_orders where id = ${billId}`,
  )[0]!.revision;
}

async function reopen(bill: Bill) {
  const reopened = await post(`/api/working-orders/${bill.tabId}/reopen`, {
    expectedRevision: await billRevision(bill.tabId),
  });
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
}

async function edits(...billIds: string[]) {
  return inTx(venue, async (tx) =>
    Promise.all(billIds.map((billId) => readBillEditState(tx, billId))),
  );
}

/** Moves the bill's `name` to `toBillId`, or a new bill, by Move dishes; answers the bill it is on. */
async function moveOff(bill: Bill, name: string, toBillId: string | null = null): Promise<string> {
  const lineId = await specLineId(spec, bill.tabId, name);
  const moved = await post(`/api/bills/${bill.tabId}/move-dishes`, {
    lineIds: [lineId],
    toBillId,
    partyId: bill.partyId,
    expectedPartyRevision: await revisionOf(venue, bill.partyId),
    expectedEdits: await edits(bill.tabId, ...(toBillId === null ? [] : [toBillId])),
  });
  expect(moved.status, JSON.stringify(moved.json)).toBe(200);
  return venue.db.all<{ id: string }>(
    sql`select working_order_id as id from working_order_lines where id = ${lineId}`,
  )[0]!.id;
}

const cash = (amount: string) => ({ method: "cash", applied: amount, tendered: amount });
const reader = (amount: string) => ({ method: "card", entry: "reader", applied: amount });

/** What a refused payment must have left alone. */
function written() {
  return venue.db.all(sql`select
    (select count(*) from sales) as sales,
    (select count(*) from bill_payments) as payments,
    (select count(*) from payments) as cards,
    (select count(*) from working_orders) as bills,
    (select group_concat(working_order_id || ':' || coalesce(closed_at, 'open'))
      from bill_reopenings) as reopenings,
    (select group_concat(id || '@' || working_order_id) from working_order_lines) as lines`);
}

function heldOn(billId: string) {
  return venue.db.all<{ id: string; percentBp: number }>(
    sql`select id, percent_bp as percentBp from bill_discounts where working_order_id = ${billId}`,
  );
}

function total(billId: string): Promise<string> {
  return inTx(venue, (tx) => storedOrderTotal(tx, billId));
}

/** Pays the whole of `billId` by `how`. */
async function payBill(billId: string, how: Record<string, unknown>) {
  const [edit] = await edits(billId);
  return post(`/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    tip: "0.00",
    expectedEdit: edit,
    ...how,
  });
}

/** Pays for the bill's `name` by Pay for items, by `how`. */
async function payForItem(bill: Bill, name: string, how: Record<string, unknown>) {
  return post(`/api/working-orders/${bill.tabId}/item-payments`, {
    submissionId: randomUUID(),
    picks: [{ lineId: await specLineId(spec, bill.tabId, name) }],
    partyId: bill.partyId,
    expectedPartyRevision: await revisionOf(venue, bill.partyId),
    expectedEdits: await edits(bill.tabId),
    tip: "0.00",
    ...how,
  });
}

async function removeDiscount(billId: string, discountId: string) {
  const [edit] = await edits(billId);
  const removed = await send(
    app,
    cookie,
    "DELETE",
    `/api/working-orders/${billId}/discounts/${discountId}`,
    {
      submissionId: randomUUID(),
      expectedRevision: await billRevision(billId),
      expectedEdit: edit,
    },
  );
  expect(removed.status, JSON.stringify(removed.json)).toBe(200);
}

const refusedFor = (billId: string, discountId: string) => ({
  status: 409,
  json: {
    code: "adjustment.no_longer_applies",
    params: {
      workingOrderId: billId,
      discounts: [expect.objectContaining({ discountId })],
    },
  },
});

const methods = [
  ["cash", cash],
  ["a reader card", reader],
] as const;

describe("a payment that would close a reopened bill whose discount no longer holds", () => {
  it.each(methods)(
    "after a plain move, is refused by %s naming that bill's 10%, writing nothing, and paid after Remove",
    async (_, by) => {
      const bill = await printedDaily();
      await reopen(bill);
      const other = await moveOff(bill, "Sirloin");
      const [held] = heldOn(bill.tabId);
      expect(held).toMatchObject({ percentBp: 1000 });
      const before = written();
      const owed = await total(other);

      const refused = await payBill(other, by(owed));

      expect({ status: refused.status, json: refused.json }).toEqual(
        refusedFor(bill.tabId, held!.id),
      );
      expect(written()).toEqual(before);
      await removeDiscount(bill.tabId, held!.id);
      const paid = await payBill(other, by(await total(other)));
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(paid.json.outcome ?? (paid.json.payment as { outcome?: string })?.outcome).toBe(
        "received",
      );
    },
  );

  it.each(methods)(
    "is refused by %s naming the 10% of a reopened bill two steps back, writing nothing",
    async (_, by) => {
      // The first bill's Water goes to a second bill before both are printed and reopened.
      const first = await servedDaily();
      const second: Bill = { partyId: first.partyId, tabId: await moveOff(first, "Water") };
      await printSpecBill(spec, first.partyId, first.tabId);
      await printSpecBill(spec, second.partyId, second.tabId);
      await reopen(first);
      await reopen(second);
      // The Sirloin leaves the first bill's Daily for the second; the second's Water, for a third.
      await moveOff(first, "Sirloin", second.tabId);
      const third = await moveOff(second, "Water");
      const [held] = heldOn(first.tabId);
      expect(held).toMatchObject({ percentBp: 1000 });
      const before = written();

      // Closing the second bill, the third's source, closes the first before it.
      const refused = await payBill(third, by(await total(third)));

      expect({ status: refused.status, json: refused.json }).toEqual(
        refusedFor(first.tabId, held!.id),
      );
      expect(written()).toEqual(before);
    },
  );

  it.each(methods)(
    "by Pay for items on a bill already reopened, is refused by %s naming that bill's 10%, writing nothing, and paid after Remove",
    async (_, by) => {
      const bill = await printedDaily();
      await reopen(bill);
      // An earlier move holds the receipt's 10% again, where Remove can take it.
      await moveOff(bill, "Water");
      const [held] = heldOn(bill.tabId);
      const before = written();
      // The Sirloin alone, out of its Daily; the preview is refused as the payment is.
      const refused = await payForItem(bill, "Sirloin", by("19.00"));

      expect({ status: refused.status, json: refused.json }).toEqual(
        refusedFor(bill.tabId, held!.id),
      );
      expect(written()).toEqual(before);
      await removeDiscount(bill.tabId, held!.id);
      const preview = await post(`/api/working-orders/${bill.tabId}/item-payments/preview`, {
        picks: [{ lineId: await specLineId(spec, bill.tabId, "Sirloin") }],
        method: "cash",
        tendered: "100.00",
      });
      expect(preview.status, JSON.stringify(preview.json)).toBe(200);
      const paid = await payForItem(bill, "Sirloin", by(preview.json.total as string));
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(paid.json.payment).toMatchObject({ outcome: "received" });
    },
  );

  it.each(methods)(
    "by Pay for items on a bill just reopened, is refused by %s naming a 10% that Remove can take, and paid after Remove",
    async (_, by) => {
      const bill = await printedDaily();
      await reopen(bill);
      expect(heldOn(bill.tabId)).toEqual([]);
      const before = written();
      const revision = await billRevision(bill.tabId);

      const refused = await payForItem(bill, "Sirloin", by("19.00"));

      const [held] = heldOn(bill.tabId);
      expect(held).toMatchObject({ percentBp: 1000 });
      expect({ status: refused.status, json: refused.json }).toEqual(
        refusedFor(bill.tabId, held!.id),
      );
      expect(written()).toEqual(before);
      // Holding the receipt's discounts again changed the bill: other tills see it.
      expect(await billRevision(bill.tabId)).toBe(revision + 1);
      await removeDiscount(bill.tabId, held!.id);
      const preview = await post(`/api/working-orders/${bill.tabId}/item-payments/preview`, {
        picks: [{ lineId: await specLineId(spec, bill.tabId, "Sirloin") }],
        method: "cash",
        tendered: "100.00",
      });
      expect(preview.status, JSON.stringify(preview.json)).toBe(200);
      const paid = await payForItem(bill, "Sirloin", by(preview.json.total as string));
      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(paid.json.payment).toMatchObject({ outcome: "received" });
    },
  );

  it("previews Pay for items on a bill just reopened writing nothing, leaving the 10% to the payment to name", async () => {
    const bill = await printedDaily();
    await reopen(bill);
    const revision = await billRevision(bill.tabId);
    const prices = () =>
      venue.db.all(sql`select id, unit_price_gross, list_unit_price_gross from working_order_lines
        where working_order_id = ${bill.tabId} order by id`);
    const pricesBefore = prices();

    const preview = await post(`/api/working-orders/${bill.tabId}/item-payments/preview`, {
      picks: [{ lineId: await specLineId(spec, bill.tabId, "Sirloin") }],
      method: "cash",
      tendered: "100.00",
    });

    expect(preview.status, JSON.stringify(preview.json)).toBe(200);
    expect(heldOn(bill.tabId)).toEqual([]);
    expect(prices()).toEqual(pricesBefore);
    expect(await billRevision(bill.tabId)).toBe(revision);
    const refused = await payForItem(bill, "Sirloin", cash(preview.json.total as string));
    const [held] = heldOn(bill.tabId);
    expect({ status: refused.status, json: refused.json }).toEqual(
      refusedFor(bill.tabId, held!.id),
    );
    await removeDiscount(bill.tabId, held!.id);
  });

  it.each(methods)(
    "by Pay for items on a printed bill, by %s, takes the copy route and leaves the bill printed",
    async (_, by) => {
      const bill = await printedDaily();
      const preview = await post(`/api/working-orders/${bill.tabId}/item-payments/preview`, {
        picks: [{ lineId: await specLineId(spec, bill.tabId, "Sirloin") }],
        method: "cash",
        tendered: "100.00",
      });
      expect(preview.status, JSON.stringify(preview.json)).toBe(200);

      const paid = await payForItem(bill, "Sirloin", by(preview.json.total as string));

      expect(paid.status, JSON.stringify(paid.json)).toBe(200);
      expect(paid.json.payment).toMatchObject({ outcome: "received" });
      expect(
        venue.db.all(sql`select count(*) as n from bill_reopenings
          where working_order_id = ${bill.tabId}`),
      ).toEqual([{ n: 0 }]);
      expect(
        venue.db.all(sql`select count(*) as n from working_orders
          where reopened_from = ${bill.tabId}`),
      ).toEqual([{ n: 1 }]);
    },
  );

  it("writes the discount as it stood, with its activity entry, once a reader card is captured", async () => {
    const bill = await printedDaily();
    await reopen(bill);
    const other = await moveOff(bill, "Water");
    const [held] = heldOn(bill.tabId);
    const collect = card.collect.bind(card);
    // The Daily's 10% stops holding while the card is at the reader, after the check before it.
    vi.spyOn(card, "collect").mockImplementationOnce(async (params) => {
      await moveOff(bill, "Sirloin");
      return collect(params);
    });

    const paid = await payBill(other, reader(await total(other)));

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(paid.json).toMatchObject({ outcome: "received" });
    expect(
      venue.db.all(sql`select closed_how as how from bill_reopenings
        where working_order_id = ${bill.tabId}`),
    ).toEqual([{ how: "split" }]);
    expect(
      venue.db.all(sql`select count(*) as n from activity_log
        where kind = 'discount.written_as_it_stood' and subject_id = ${bill.tabId}`),
    ).toEqual([{ n: 1 }]);
    expect(heldOn(bill.tabId).map(({ id }) => id)).not.toContain(held!.id);
  });
});
