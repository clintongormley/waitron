import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { activityLog, billPayments, parties, personRoles, sales, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readPersonAuthority } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { readOrderRevision } from "./working-order-context.js";
import { updateHeldOrder } from "./working-order-held-write.js";
import type { Logger } from "./logger.js";
import { mountTillApi } from "./till-api.js";
import { billDiscountReads, holdDiscount } from "./testing/bill-discounts.js";
import { cancelItemHttp, cancelItemForTest } from "./testing/cancel-line.js";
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
import { parkOrder } from "./working-order-open.js";
import { offerProducts } from "./testing/zone-offers.js";
import { readInvoiceNumbers } from "./stored-order-lines.js";
import { addTabRound, placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { expectClosedByButton, expectStillOpen } from "./testing/exactly-paid-fixture.js";
import "./errors.js";

// Held discounts through the till’s routes.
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

const { held, shown } = billDiscountReads(() => venue);

function removedEntries(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ personId: activityLog.personId, data: activityLog.data })
      .from(activityLog)
      .where(and(eq(activityLog.kind, "discount.removed"), eq(activityLog.subjectId, billId))),
  );
}

async function payInCash(billId: string, amount: string, ownReceipt = false) {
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
      ownReceipt,
    }),
  );
}

it.each([
  { action: "Send", discount: "4.00", paid: true },
  { action: "Send", discount: "2.00", paid: false },
  { action: "Remove", discount: "2.00", paid: true },
])(
  "Counter $action after $discount off issues nothing, and one press of the closing button files once if exactly paid ($paid)",
  async ({ action, discount, paid }) => {
    const id = randomUUID();
    const { zoneId } = await inTx(venue, (tx) =>
      offerProducts(tx, { zone: "counter", paidWhen: "ticket_then_pay" }),
    );
    const deps = {
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
      admission: testTradingAdmission(),
    };
    await parkOrder(deps, venue.cfg, {
      id,
      zoneId,
      operatorId: venue.staffId,
      lines: [{ menuItemId: venue.item("Burger"), quantity: "1" }],
    });
    expect((await give(id, { action: "discount_amount", amount: "1.00" })).status).toBe(200);
    const [original] = await held(id);
    await placeOrder(deps, venue.cfg, id, venue.staffId);
    expect((await payInCash(id, "10.00")).status).toBe(200);
    const round = (body: Record<string, unknown>) =>
      send(venue.app, venue.cookie.staff, "POST", `/api/working-orders/${id}/rounds`, body);
    const water = { menuItemId: venue.item("Water"), quantity: "1" };
    const version = async () => {
      const { submissionId, expectedRevision, expectedEdit } = await observed(id);
      return { submissionId, revision: expectedRevision, expectedEdit };
    };
    const saved = await round({ ...(await version()), lines: [water], saveOnly: true });
    expect(saved.status).toBe(200);
    const [, addition] = await rowsOf(venue, id);
    const replaced = await give(id, {
      action: "discount_amount",
      amount: discount,
      replacesDiscountId: original!.id,
    });
    expect(replaced.status).toBe(200);
    const receipts = () =>
      inTx(venue, async (tx) => {
        const rows = await tx
          .select({ id: sales.id })
          .from(sales)
          .where(eq(sales.workingOrderId, id));
        const numbers = await readInvoiceNumbers(
          tx,
          rows.map((row) => row.id),
        );
        return [...numbers.values()];
      });
    expect(await receipts()).toEqual([]);
    const body = {
      ...(await version()),
      saveOnly: action === "Remove",
      lines: action === "Remove" ? [] : [{ ...water, workingOrderLineId: addition!.id }],
    };
    const result = await round(body);
    expect(result.status).toBe(200);
    expect(result.json.revision).toBe(await revisionOf(id));
    expect(result.json).toMatchObject({ status: "placed" });
    await expectStillOpen(venue, id, result, "placed");
    expect((await round(body)).json).toEqual(result.json);
    expect(await receipts()).toEqual([]);
    if (!paid) return;
    const till = { db: venue.db, app: venue.app };
    const closed = await expectClosedByButton(till, venue.cookie.staff, id, result, "placed");
    const issued = await receipts();
    expect(issued).toHaveLength(1);
    if (action === "Send") expect(issued).toEqual(["A/1"]);
    expect(closed.json.invoice).toMatchObject({ invoiceNumber: issued[0] });
    expect((await round(body)).json).toEqual(result.json);
    expect(await receipts()).toEqual(issued);
  },
);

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

describe("a part-paid bill with held discounts", () => {
  it.each([false, true])(
    "previews and cancels against the total after the held discount (advance: %s)",
    async (ownReceipt) => {
      const billId = await bill([{ name: "Burger" }, { name: "Water", quantity: "4" }]);
      expect((await give(billId, { action: "discount_amount", amount: "5.00" })).status).toBe(200);
      expect((await payInCash(billId, "5.00", ownReceipt)).status).toBe(200);
      const lines = await rowsOf(venue, billId);
      const discounts = await held(billId);
      const preview = await send(
        venue.app,
        venue.cookie.staff,
        "POST",
        `/api/working-orders/${billId}/adjustments/preview`,
        {
          ...(await observed(billId)),
          lineId: lines[0]!.id,
          reasonId: venue.reasonId.houseVoid,
          action: "cancel",
          note: null,
        },
      );
      expect(await rowsOf(venue, billId)).toEqual(lines);
      expect(await held(billId)).toEqual(discounts);

      const cancel = () => inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, billId, 1));
      if (ownReceipt) {
        const refusal = {
          code: "bill.below_advances",
          params: {
            workingOrderId: billId,
            advances: "5.00",
            excess: "2.00",
          },
        };
        expect(preview).toEqual({ status: 409, json: refusal });
        await expect(cancel()).rejects.toMatchObject(refusal);
        expect(await rowsOf(venue, billId)).toEqual(lines);
        expect(await shown(billId)).toBe("15.00");
      } else {
        expect(preview).toMatchObject({
          status: 200,
          json: { billTotal: { before: "15.00", after: "3.00" }, reduction: "12.00" },
        });
        await cancel();
        expect(
          await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() })),
        ).toMatchObject({
          status: "open",
          total: "3.00",
          received: "5.00",
          overpaid: "2.00",
        });
      }
      expect(await held(billId)).toEqual(discounts);
    },
  );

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
    await inTx(venue, async (tx) => {
      await holdDiscount(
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
    });
    expect(await shown(billId)).toBe("18.00");
    expect((await payInCash(billId, "15.00")).status).toBe(200);
    return { billId, water: water! };
  }

  it("keeps the surviving share of a dish discount when saving a cheaper held order", async () => {
    const { billId, water } = await oneDiscountOnTwoDishes("hold");

    await updateHeldOrder({ db: venue.db, admission: testTradingAdmission() }, venue.cfg, billId, {
      ...(await inTx(venue, async (tx) => ({
        expectedEdit: await readBillEditState(tx, billId),
        revision: await readOrderRevision(tx, billId),
      }))),
      operatorId: venue.staffId,
      lines: [{ workingOrderLineId: water.id, menuItemId: venue.item("Water"), quantity: "4" }],
    });

    expect(
      await inTx(venue, (tx) => readBillBalance(tx, billId, { now: new Date() })),
    ).toMatchObject({
      status: "open",
      total: "7.00",
      overpaid: "8.00",
    });
    expect(await held(billId)).toMatchObject([{ lineId: water.id, amount: 100 }]);
  });
});

it("leaves the bill open when removing the discount exactly covers it, for the button to close once", async () => {
  await letTheTillPrintReceipts(venue);
  const { billId, ten } = await tenOffFifty();
  expect((await payInCash(billId, "25.00")).status).toBe(200);
  expect(
    (
      await cancelItemHttp(venue.db, venue.app, venue.cookie.staff, billId, 2, undefined, {
        closeConfirmed: true,
      })
    ).status,
  ).toBe(200);
  const body = await observed(billId);
  for (let attempt = 0; attempt < 2; attempt++) {
    const answer = await remove(billId, ten.id, body);
    await expectStillOpen(venue, billId, answer);
    if (attempt === 0) continue;
    const closed = await expectClosedByButton(venue, venue.cookie.staff, billId, answer);
    expect(closed.json.invoice).toMatchObject({ total: "25.00" });
    expect(await remove(billId, ten.id, body)).toEqual(answer);
  }
  expect(venue.db.all(sql`select total from sales where working_order_id=${billId}`)).toEqual([
    { total: 2500 },
  ]);
  const printed = () =>
    venue.db.all(
      sql`select s.total from sales s join print_jobs p on p.sale_id=s.id where s.working_order_id=${billId} and p.kind='document'`,
    );
  expect(printed()).toEqual([]);
  expect(
    (
      await send(venue.app, venue.cookie.staff, "POST", "/api/sales/" + billId + "/receipt", {
        ifOwed: true,
      })
    ).status,
  ).toBe(200);
  expect(printed()).toEqual([{ total: 2500 }]);
});
