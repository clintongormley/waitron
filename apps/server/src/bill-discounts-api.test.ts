import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  activityLog,
  billPayments,
  parties,
  personRoles,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readPersonAuthority } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { readOrderRevision } from "./working-order-context.js";
import { updateHeldOrder } from "./working-order-held-write.js";
import type { Logger } from "./logger.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { mountTillApi } from "./till-api.js";
import { discountRowsHeldOn, holdDiscount } from "./testing/bill-discounts.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import { send } from "./testing/bill-venue.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  rowsOf,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { confineTo } from "./testing/session-holding.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

// Remove on a held discount (plan A1621 D22), and the part-paid cancel's list of the discounts to
// remove (D12), through the till's routes.
let venue: AdjustmentVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    db.run(sql`update devices set receipt_printer_id = ${venue.printerId}`);
  },
});

const bill = async (lines: RoundLine[]) => (await billWith(venue, lines)).billId;

const revisionOf = async (billId: string) =>
  (
    await inTx(venue, (tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    )
  )[0]!.revision;

const partyRevisionOf = async (billId: string) =>
  (
    await inTx(venue, (tx) =>
      tx
        .select({ revision: parties.revision })
        .from(workingOrders)
        .innerJoin(parties, eq(parties.id, workingOrders.partyId))
        .where(eq(workingOrders.id, billId)),
    )
  )[0]!.revision;

async function give(billId: string, body: Record<string, unknown>) {
  return send(venue.app, venue.cookie.staff, "POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    expectedRevision: await revisionOf(billId),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    lineId: null,
    reasonId: venue.reasonId.house,
    note: null,
    ...body,
  });
}

/** The body the till sends for a Remove, as it read the bill now, under a submission id of its own. */
async function observed(billId: string) {
  return {
    submissionId: randomUUID(),
    expectedRevision: await revisionOf(billId),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
  };
}

function remove(
  billId: string,
  discountId: string,
  body: Record<string, unknown>,
  app: Hono = venue.app,
) {
  return send(
    app,
    venue.cookie.staff,
    "DELETE",
    `/api/working-orders/${billId}/discounts/${discountId}`,
    body,
  );
}

const shown = (billId: string) => inTx(venue, (tx) => storedOrderTotal(tx, billId));

function held(billId: string) {
  return inTx(venue, (tx: Transaction) => discountRowsHeldOn(tx, billId));
}

function removedEntries(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ personId: activityLog.personId, data: activityLog.data })
      .from(activityLog)
      .where(and(eq(activityLog.kind, "discount.removed"), eq(activityLog.subjectId, billId))),
  );
}

async function payInCash(billId: string, amount: string) {
  const path = `/api/working-orders/${billId}/payments`;
  return send(
    venue.app,
    venue.cookie.staff,
    "POST",
    path,
    await observedPaymentBody(venue.db, path, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
    }),
  );
}

const tenPercent = { action: "discount_percent", percentBp: 1000 };

/** A 50.00 bill of two Steaks holding 10% off the whole bill; answers the bill and the 10%. */
async function tenOffFifty() {
  const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
  expect((await give(billId, tenPercent)).status).toBe(200);
  const [ten] = await held(billId);
  return { billId, ten: ten! };
}

describe("Remove a held discount (plan A1621 D22)", () => {
  it("takes 10% off a 50.00 bill away with every row given with it, bringing 45.00 back to 50.00, moving the revisions on once and recording discount.removed", async () => {
    const { billId, ten } = await tenOffFifty();
    const [steak] = await rowsOf(venue, billId);
    const sibling = await inTx(venue, (tx) =>
      holdDiscount(
        tx,
        { reasonId: venue.reasonId, staffId: venue.staffId },
        { lineId: steak!.id, givenTogether: ten.givenTogether },
      ),
    );
    const other = await inTx(venue, (tx) =>
      holdDiscount(
        tx,
        { reasonId: venue.reasonId, staffId: venue.staffId },
        { lineId: steak!.id, action: "discount_amount", percentBp: null, amount: 100 },
      ),
    );
    const revision = await revisionOf(billId);
    const partyRevision = await partyRevisionOf(billId);

    const removed = await remove(billId, ten.id, await observed(billId));

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(removed.json).toEqual({
      revision: revision + 1,
      party: { id: expect.any(String), revision: partyRevision + 1 },
    });
    expect((await held(billId)).map(({ id }) => id)).toEqual([other]);
    expect(await shown(billId)).toBe("49.00");
    expect(await revisionOf(billId)).toBe(revision + 1);
    expect(await partyRevisionOf(billId)).toBe(partyRevision + 1);
    // The entry names the till row by its first row as worked out: the share on the Steak.
    expect(await removedEntries(billId)).toEqual([
      {
        personId: venue.staffId,
        data: {
          discountId: sibling,
          on: { kind: "dish", targetName: "Steak" },
          action: "discount_percent",
          percentBp: 1000,
          amount: null,
          left: null,
          approvedBy: null,
        },
      },
    ]);
  });

  it("brings a 50.00 bill shown at 45.00 back to 50.00", async () => {
    const { billId, ten } = await tenOffFifty();
    expect(await shown(billId)).toBe("45.00");

    expect((await remove(billId, ten.id, await observed(billId))).status).toBe(200);

    expect(await shown(billId)).toBe("50.00");
    expect(await held(billId)).toEqual([]);
  });

  it("answers a resent Remove as done, moving the revision on once and recording one entry", async () => {
    const { billId, ten } = await tenOffFifty();
    const body = await observed(billId);

    const first = await remove(billId, ten.id, body);
    const again = await remove(billId, ten.id, body);

    expect(first.status).toBe(200);
    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(await revisionOf(billId)).toBe(body.expectedRevision + 1);
    expect(await removedEntries(billId)).toHaveLength(1);
  });

  it("refuses till 1's Remove of a 10% that till 2 has since replaced with 15%, sent with till 1's older revision, leaving the 15% and 42.50", async () => {
    const { billId, ten } = await tenOffFifty();
    const tillOne = await observed(billId);
    const replaced = await give(billId, {
      action: "discount_percent",
      percentBp: 1500,
      replacesDiscountId: ten.id,
    });
    expect(replaced.status, JSON.stringify(replaced.json)).toBe(200);
    const fifteen = await held(billId);
    const revision = await revisionOf(billId);
    const partyRevision = await partyRevisionOf(billId);

    const refused = await remove(billId, ten.id, tillOne);

    expect(refused.json).toMatchObject({
      code: "working_order.out_of_date",
      params: { workingOrderId: billId, revision },
    });
    expect(fifteen.map(({ percentBp }) => percentBp)).toEqual([1500]);
    expect(await held(billId)).toEqual(fifteen);
    expect(await shown(billId)).toBe("42.50");
    expect(await revisionOf(billId)).toBe(revision);
    expect(await partyRevisionOf(billId)).toBe(partyRevision);
    expect(await removedEntries(billId)).toEqual([]);
  });

  it("refuses a Remove of an id never held on any bill, sent with an older revision, as out of date", async () => {
    const { billId, ten } = await tenOffFifty();
    const stale = await observed(billId);
    await give(billId, { action: "discount_amount", amount: "1.00" });
    const revision = await revisionOf(billId);

    const refused = await remove(billId, randomUUID(), stale);

    expect(refused.json).toMatchObject({
      code: "working_order.out_of_date",
      params: { workingOrderId: billId, revision },
    });
    expect((await held(billId)).map(({ action }) => action)).toEqual([
      ten.action,
      "discount_amount",
    ]);
    expect(await revisionOf(billId)).toBe(revision);
    expect(await removedEntries(billId)).toEqual([]);
  });

  it("answers a Remove resent after a card payment has started with its first answer, moving nothing again", async () => {
    const { billId, ten } = await tenOffFifty();
    const body = await observed(billId);
    const first = await remove(billId, ten.id, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: "started",
        kind: "contribution",
        method: "card",
        applied: 5000,
        tip: 0,
        state: "pending",
        requestedBy: venue.staffId,
        source: "device",
        deviceId: venue.deviceId,
      }),
    );
    const partyRevision = await partyRevisionOf(billId);

    const again = await remove(billId, ten.id, body);

    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(await revisionOf(billId)).toBe(body.expectedRevision + 1);
    expect(await partyRevisionOf(billId)).toBe(partyRevision);
    expect(await removedEntries(billId)).toHaveLength(1);
  });

  it("answers a Remove resent after the bill's invoice with its first answer, moving nothing again", async () => {
    const { billId, ten } = await tenOffFifty();
    const body = await observed(billId);
    const first = await remove(billId, ten.id, body);
    expect(first.status, JSON.stringify(first.json)).toBe(200);
    const paid = await payInCash(billId, "50.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const revision = await revisionOf(billId);

    const again = await remove(billId, ten.id, body);

    expect(again.status, JSON.stringify(again.json)).toBe(200);
    expect(again.json).toEqual(first.json);
    expect(await revisionOf(billId)).toBe(revision);
    expect(await removedEntries(billId)).toHaveLength(1);
  });

  it("refuses a Remove naming no discount on the bill as the bill stands, and a discount held on another bill, changing neither", async () => {
    const { billId, ten } = await tenOffFifty();
    const { billId: otherBill, ten: elsewhere } = await tenOffFifty();
    const revision = await revisionOf(billId);

    const unknown = await remove(billId, randomUUID(), await observed(billId));
    const onOther = await remove(billId, elsewhere.id, await observed(billId));
    await give(billId, { action: "discount_amount", amount: "1.00" });
    const stale = await remove(billId, elsewhere.id, {
      ...(await observed(billId)),
      expectedRevision: revision,
    });

    for (const refused of [unknown, onOther, stale]) {
      expect(refused.json).toMatchObject({
        code: "management.request_invalid",
        params: { field: "discountId" },
      });
    }
    expect((await held(billId)).map(({ action }) => action)).toEqual([
      ten.action,
      "discount_amount",
    ]);
    expect(await held(otherBill)).toEqual([elsewhere]);
    expect(await removedEntries(billId)).toEqual([]);
  });

  it("refuses a Remove sent against an older revision while the discount is still held", async () => {
    const { billId, ten } = await tenOffFifty();
    const body = await observed(billId);
    await give(billId, { action: "discount_amount", amount: "1.00" });

    const refused = await remove(billId, ten.id, body);

    expect(refused.json).toMatchObject({ code: "working_order.out_of_date" });
    expect(await held(billId)).toHaveLength(2);
  });

  it("refuses a Remove while another person holds the bill's edit, changing nothing", async () => {
    const { billId, ten } = await tenOffFifty();
    venue.db.run(
      sql`update working_orders set editor_id = ${venue.managerId} where id = ${billId}`,
    );
    const revision = await revisionOf(billId);

    const refused = await remove(billId, ten.id, await observed(billId));

    expect(refused.json).toMatchObject({
      code: "draft.taken_over",
      params: { billId, ownerId: venue.managerId },
    });
    expect(await held(billId)).toEqual([ten]);
    expect(await revisionOf(billId)).toBe(revision);
    expect(await removedEntries(billId)).toEqual([]);
  });

  it("refuses a Remove from someone who may not give discounts, changing nothing", async () => {
    const { billId, ten } = await tenOffFifty();
    const roles = await venue.db
      .select()
      .from(personRoles)
      .where(eq(personRoles.personId, venue.staffId));
    const { permissions } = await readPersonAuthority(venue.db, venue.staffId);
    await confineTo(
      venue.db,
      venue.staffId,
      [...permissions].filter((permission) => permission !== "adjustment.apply"),
    );
    let refused;
    try {
      refused = await remove(billId, ten.id, await observed(billId));
    } finally {
      await inTx(venue, async (tx) => {
        await tx.delete(personRoles).where(eq(personRoles.personId, venue.staffId));
        await tx.insert(personRoles).values(roles);
      });
    }

    expect(refused.json).toMatchObject({
      code: "authorization.not_permitted",
      params: { permission: "adjustment.apply" },
    });
    expect(await held(billId)).toEqual([ten]);
    expect(await removedEntries(billId)).toEqual([]);
  });

  it("refuses a Remove while a card payment is pending, changing nothing", async () => {
    const { billId, ten } = await tenOffFifty();
    await inTx(venue, (tx) =>
      tx.insert(billPayments).values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: "stranded",
        kind: "contribution",
        method: "card",
        applied: 1000,
        tip: 0,
        state: "pending",
        requestedBy: venue.staffId,
        source: "device",
        deviceId: venue.deviceId,
      }),
    );

    const refused = await remove(billId, ten.id, await observed(billId));

    expect(refused.json).toMatchObject({ code: "order.payment_in_flight" });
    expect(await held(billId)).toEqual([ten]);
  });

  it("takes a bill over the simplified-invoice limit, which the same till refuses for a dish added", async () => {
    const { billId, ten } = await tenOffFifty();
    const limited = new Hono();
    mountTillApi(
      limited,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        cfg: { ...venue.cfg, simplifiedInvoiceLimit: decimal("46.00") },
        secureCookies: false,
        venueLocale: venue.venueLocale,
      },
      (() => {}) as Logger,
    );
    const added = inTx(venue, (tx) =>
      addTabRound(tx, { ...venue.cfg, simplifiedInvoiceLimit: decimal("46.00") }, billId, [
        { menuItemId: venue.item("Water"), quantity: "1" },
      ]),
    );
    await expect(added).rejects.toMatchObject({ code: "sale.total_exceeds_simplified_limit" });

    const removed = await remove(billId, ten.id, await observed(billId), limited);

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(await shown(billId)).toBe("50.00");
  });

  it("removes a discount on a placed bill with no sale, and refuses one on a bill with a sale", async () => {
    const placed = await tenOffFifty();
    venue.db.run(sql`update working_orders set status = 'placed' where id = ${placed.billId}`);
    const paid = await tenOffFifty();
    const [steak] = await rowsOf(venue, paid.billId);
    const kept = await inTx(venue, (tx) =>
      holdDiscount(
        tx,
        { reasonId: venue.reasonId, staffId: venue.staffId },
        { lineId: steak!.id, action: "discount_amount", percentBp: null, amount: 100 },
      ),
    );
    const settled = await payInCash(paid.billId, await shown(paid.billId));
    expect(settled.status, JSON.stringify(settled.json)).toBe(200);
    const revision = await revisionOf(paid.billId);

    const onPlaced = await remove(placed.billId, placed.ten.id, await observed(placed.billId));
    const onSold = await remove(paid.billId, kept, await observed(paid.billId));

    expect(onPlaced.status, JSON.stringify(onPlaced.json)).toBe(200);
    expect(await shown(placed.billId)).toBe("50.00");
    expect(onSold.json).toMatchObject({ code: "tab.not_open" });
    expect(await revisionOf(paid.billId)).toBe(revision);
    expect(await removedEntries(paid.billId)).toEqual([]);
  });
});

describe("the part-paid cancel lists the discounts to remove (plan A1621 D12)", () => {
  /** A 12.00 Burger and 8.00 of Water, 5.00 off the bill, 5.00 paid in cash. */
  async function partPaid() {
    const billId = await bill([{ name: "Burger" }, { name: "Water", quantity: "4" }]);
    expect((await give(billId, { action: "discount_amount", amount: "5.00" })).status).toBe(200);
    const [five] = await held(billId);
    expect((await payInCash(billId, "5.00")).status).toBe(200);
    return { billId, five: five! };
  }

  const linesAndPayments = async (billId: string) => ({
    lines: await rowsOf(venue, billId),
    payments: await inTx(venue, (tx) =>
      tx
        .select({ id: billPayments.id, state: billPayments.state, applied: billPayments.applied })
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, billId)),
    ),
  });

  it("refuses cancelling the Burger as leaving 3.00 against 5.00 paid, naming the 5.00 off the bill, and lets it through once that is removed", async () => {
    const { billId, five } = await partPaid();
    const before = await linesAndPayments(billId);

    const refused = await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, billId, 1)).then(
      () => undefined,
      (error: unknown) => error as { code: string; params: unknown },
    );

    expect(refused?.code).toBe("bill.received_exceeds_total");
    expect(refused?.params).toEqual({
      workingOrderId: billId,
      excess: "2.00",
      discounts: [
        {
          discountId: five.id,
          on: { kind: "bill", targetName: null },
          action: "discount_amount",
          percentBp: null,
          amount: "5.00",
        },
      ],
    });
    expect(await linesAndPayments(billId)).toEqual(before);

    expect((await remove(billId, five.id, await observed(billId))).status).toBe(200);
    await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, billId, 1));

    expect(await shown(billId)).toBe("8.00");
    expect((await linesAndPayments(billId)).payments).toEqual(before.payments);
  });

  /** A 12.00 Burger and 8.00 of Water, `release`d, holding one discount given as 1.00 on each,
   * 15.00 paid in cash; answers the bill, its two rows and the Burger's discount row. */
  async function oneDiscountOnTwoDishes(release: "fire" | "hold") {
    const { billId } = await billWith(
      venue,
      [{ name: "Burger" }, { name: "Water", quantity: "4" }],
      { release },
    );
    const [burger, water] = await rowsOf(venue, billId);
    const givenTogether = randomUUID();
    const onBurger = await inTx(venue, async (tx) => {
      const first = await holdDiscount(
        tx,
        { reasonId: venue.reasonId, staffId: venue.staffId },
        {
          lineId: burger!.id,
          action: "discount_amount",
          percentBp: null,
          amount: 100,
          givenTogether,
        },
      );
      await holdDiscount(
        tx,
        { reasonId: venue.reasonId, staffId: venue.staffId },
        {
          lineId: water!.id,
          action: "discount_amount",
          percentBp: null,
          amount: 100,
          givenTogether,
          position: 2,
        },
      );
      return first;
    });
    expect(await shown(billId)).toBe("18.00");
    expect((await payInCash(billId, "15.00")).status).toBe(200);
    return { billId, burger: burger!, water: water!, onBurger };
  }

  /** The refusal's list naming `onBurger` as the till's row shows it: the whole 2.00. */
  const namedAsTheTillShows = (billId: string, onBurger: string) => ({
    workingOrderId: billId,
    discounts: [
      {
        discountId: onBurger,
        on: { kind: "dish", targetName: "Burger" },
        action: "discount_amount",
        percentBp: null,
        amount: "2.00",
      },
    ],
  });

  it("names a discount given as 1.00 on the Burger and 1.00 on the Water as the till shows it, by the Burger row and 2.00, when cancelling the Burger is refused", async () => {
    const { billId, onBurger } = await oneDiscountOnTwoDishes("fire");

    const refused = await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, billId, 1)).then(
      () => undefined,
      (error: unknown) => error as { code: string; params: unknown },
    );

    expect(refused?.code).toBe("bill.received_exceeds_total");
    expect(refused?.params).toMatchObject(namedAsTheTillShows(billId, onBurger));
  });

  it("names that discount the same way when a basket save dropping the held Burger is refused", async () => {
    const { billId, water, onBurger } = await oneDiscountOnTwoDishes("hold");

    const refused = await updateHeldOrder(
      { db: venue.db, admission: testTradingAdmission() },
      venue.cfg,
      billId,
      {
        ...(await inTx(venue, async (tx) => ({
          expectedEdit: await readBillEditState(tx, billId),
          revision: await readOrderRevision(tx, billId),
        }))),
        operatorId: venue.staffId,
        lines: [{ workingOrderLineId: water.id, menuItemId: venue.item("Water"), quantity: "4" }],
      },
    ).then(
      () => undefined,
      (error: unknown) => error as { code: string; params: unknown },
    );

    expect(refused?.code).toBe("bill.received_exceeds_total");
    expect(refused?.params).toMatchObject(namedAsTheTillShows(billId, onBurger));
  });

  it("refuses a discount given past what was paid without naming the discount it would have given", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Water", quantity: "4" }]);
    expect((await payInCash(billId, "15.00")).status).toBe(200);

    const refused = await give(billId, { action: "discount_amount", amount: "10.00" });

    expect(refused.json).toMatchObject({ code: "bill.received_exceeds_total" });
    expect((refused.json as { params: unknown }).params).toEqual({
      workingOrderId: billId,
      excess: "5.00",
    });
    expect(await held(billId)).toEqual([]);
  });

  it("carries today's details on a bill holding no discount", async () => {
    const billId = await bill([{ name: "Burger" }, { name: "Water", quantity: "4" }]);
    expect((await payInCash(billId, "15.00")).status).toBe(200);

    const refused = await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, billId, 1)).then(
      () => undefined,
      (error: unknown) => error as { code: string; params: unknown },
    );

    expect(refused?.code).toBe("bill.received_exceeds_total");
    expect(refused?.params).toEqual({ workingOrderId: billId, excess: "7.00" });
  });
});
