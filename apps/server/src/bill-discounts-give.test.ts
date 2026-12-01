import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { adjustments } from "@waitron/adjustments";
import {
  activityLog,
  billPayments,
  parties,
  sales,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import type { TrustedClock } from "@waitron/fiscal";
import { applyAdjustment } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { readOrderRevision } from "./working-order-context.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import { cancelItemForTest } from "./testing/cancel-line.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  rowsOf,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { addTabRound } from "./testing/order-writer-fixture.js";
import { endMeal } from "./meal-end.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

// The comp window's whole-bill discount, held on the bill as a row of its own until the invoice
// (plan A1621 PR 7a, item 1), through the till's routes.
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

async function give(billId: string, body: Record<string, unknown>) {
  const [order] = await inTx(venue, (tx) =>
    tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return send(venue.app, venue.cookie.staff, "POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    expectedRevision: order!.revision,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    lineId: null,
    reasonId: venue.reasonId.house,
    note: null,
    ...body,
  });
}

async function preview(billId: string, body: Record<string, unknown>) {
  const [order] = await inTx(venue, (tx) =>
    tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return send(
    venue.app,
    venue.cookie.staff,
    "POST",
    `/api/working-orders/${billId}/adjustments/preview`,
    {
      expectedRevision: order!.revision,
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      lineId: null,
      reasonId: venue.reasonId.house,
      note: null,
      ...body,
    },
  );
}

const tenPercent = { action: "discount_percent", percentBp: 1000 };

const shown = (billId: string) => inTx(venue, (tx) => storedOrderTotal(tx, billId));

async function lineTotals(billId: string) {
  return (await rowsOf(venue, billId)).map(({ name, unitPriceGross, lineTotal }) => [
    name,
    unitPriceGross,
    lineTotal,
  ]);
}

function held(billId: string) {
  return inTx(venue, (tx: Transaction) => discountRowsHeldOn(tx, billId));
}

function recorded(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ reduction: adjustments.reduction, percentBp: adjustments.percentBp })
      .from(adjustments)
      .where(eq(adjustments.workingOrderId, billId)),
  );
}

async function payInCash(billId: string) {
  const due = await shown(billId);
  return cashPayment(venue, venue.cookie.staff, billId, due);
}

function saleTotals(billId: string) {
  return inTx(venue, (tx) =>
    tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
}

describe("a whole-bill discount held on the bill", () => {
  it("shows 10% off a 50.00 bill as 45.00 with its lines at their prices, covers a dish ordered later, and files 10% of the final bill", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);

    const given = await give(billId, tenPercent);

    expect(given.status).toBe(200);
    expect(await shown(billId)).toBe("45.00");
    expect(await lineTotals(billId)).toEqual([
      ["Steak", "25.00", "25.00"],
      ["Steak", "25.00", "25.00"],
    ]);
    expect(await held(billId)).toMatchObject([
      { workingOrderId: billId, lineId: null, action: "discount_percent", percentBp: 1000 },
    ]);
    expect(await recorded(billId)).toEqual([]);

    await inTx(venue, (tx) =>
      addTabRound(tx, venue.cfg, billId, [{ menuItemId: venue.item("Water"), quantity: "1" }]),
    );
    expect(await shown(billId)).toBe("46.80");

    expect((await payInCash(billId)).status).toBe(200);
    expect(await saleTotals(billId)).toEqual([{ total: 4680 }]);
    expect(await recorded(billId)).toEqual([{ reduction: 520, percentBp: 1000 }]);
    expect(await held(billId)).toEqual([]);
  });

  it("records discount.given naming people by id only", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);

    await give(billId, tenPercent);

    const [discount] = await held(billId);
    const entries = await inTx(venue, (tx) =>
      tx
        .select({ personId: activityLog.personId, data: activityLog.data })
        .from(activityLog)
        .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, billId))),
    );
    expect(entries).toEqual([
      {
        personId: venue.staffId,
        data: {
          discountId: discount!.id,
          on: { kind: "bill", targetName: null },
          action: "discount_percent",
          percentBp: 1000,
          amount: null,
          takes: "5.00",
          reasonId: venue.reasonId.house,
          reasonName: "Casa",
          requestedBy: venue.staffId,
          approvedBy: null,
          replaces: null,
        },
      },
    ]);
  });

  it("stamps the held row and its discount.given entry with the trading clock's time", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    const instant = new Date("2026-10-12T09:00:00.000Z");
    const clock: TrustedClock = {
      now: () => ({
        instant,
        offsetMinutes: 0,
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      }),
      anchor: () => {
        throw new Error("Unused anchor");
      },
      currentAnchor: () => null,
    };

    await inTx(venue, async (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        {
          admission: testTradingAdmission(),
          orderId: billId,
          expectedEdit: await readBillEditState(tx, billId),
          submissionId: randomUUID(),
          expectedRevision: await readOrderRevision(tx, billId),
          lineId: null,
          reasonId: venue.reasonId.house,
          action: "discount_percent",
          percentBp: 1000,
          note: null,
          operatorId: venue.staffId,
        },
        venue.cfg.locale,
        { clock, recorder: async () => {} },
      ),
    );

    expect((await held(billId)).map(({ givenAt }) => givenAt)).toEqual([instant.toISOString()]);
    const entries = await inTx(venue, (tx) =>
      tx
        .select({ at: activityLog.at })
        .from(activityLog)
        .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, billId))),
    );
    expect(entries).toEqual([{ at: instant }]);
  });

  it("asks about 10.00 off a bill cancels later cut to 8.00 before the bill is printed", async () => {
    const { partyId, billId } = await billWith(venue, [
      { name: "Burger" },
      { name: "Soup" },
      { name: "Water" },
    ]);
    expect((await give(billId, { action: "discount_amount", amount: "10.00" })).status).toBe(200);
    expect(await shown(billId)).toBe("10.00");

    await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, billId, 1));

    expect((await lineTotals(billId)).map(([, , total]) => total)).toEqual(["6.00", "2.00"]);
    const [party] = await inTx(venue, (tx) =>
      tx.select({ revision: parties.revision }).from(parties).where(eq(parties.id, partyId)),
    );
    const printed = inTx(venue, async (tx) =>
      endMeal(
        tx,
        {
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
          admission: testTradingAdmission(),
        },
        venue.cfg,
        partyId,
        {
          billId,
          expectedPartyRevision: party!.revision,
          expectedEdits: [await readBillEditState(tx, billId)],
          submissionId: randomUUID(),
          printAnyway: true,
        },
        venue.managerId,
        null,
      ),
    );
    await expect(printed).rejects.toMatchObject({
      code: "adjustment.no_longer_applies",
      params: { discounts: [{ why: "cut_down", action: "discount_amount", amount: "10.00" }] },
    });
    expect(await saleTotals(billId)).toEqual([]);
  });

  it("refuses an amount above the bill's shown total, and one the bill could not take whole, writing nothing", async () => {
    const fish = await bill([{ name: "Fish", quantity: "2.5" }]);
    const before = await inTx(venue, (tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, fish)),
    );

    const cutDown = await give(fish, { action: "discount_amount", amount: "3.24" });
    const over = await give(fish, { action: "discount_amount", amount: "32.49" });

    expect(cutDown.json).toMatchObject({
      code: "adjustment.exceeds_amount",
      params: { requested: "3.24", available: "32.48" },
    });
    expect(over.json).toMatchObject({ code: "adjustment.exceeds_amount" });
    expect(await held(fish)).toEqual([]);
    expect(
      await inTx(venue, (tx) =>
        tx
          .select({ revision: workingOrders.revision })
          .from(workingOrders)
          .where(eq(workingOrders.id, fish)),
      ),
    ).toEqual(before);
    expect(
      await inTx(venue, (tx) =>
        tx
          .select({ id: activityLog.id })
          .from(activityLog)
          .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, fish))),
      ),
    ).toEqual([]);
  });
});

describe("Give a different discount (plan A1621 D22)", () => {
  it("replaces 10% with 15% in one request", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    await give(billId, tenPercent);
    const [ten] = await held(billId);

    const replaced = await give(billId, {
      action: "discount_percent",
      percentBp: 1500,
      replacesDiscountId: ten!.id,
    });

    expect(replaced.status).toBe(200);
    expect((await held(billId)).map(({ percentBp }) => percentBp)).toEqual([1500]);
    expect(await shown(billId)).toBe("42.50");
  });

  it("refuses replacing a held 10% on a 2.5 kg fish with 3.24 off, which the bill could not take whole, the 10% still held", async () => {
    const fish = await bill([{ name: "Fish", quantity: "2.5" }]);
    await give(fish, tenPercent);
    const [ten] = await held(fish);

    const refused = await give(fish, {
      action: "discount_amount",
      amount: "3.24",
      replacesDiscountId: ten!.id,
    });

    expect(refused.json).toMatchObject({ code: "adjustment.exceeds_amount" });
    expect(await held(fish)).toEqual([ten]);
    expect(await shown(fish)).toBe("29.23");
  });

  it("refuses replacing a held 10% with 25% on a bill with a 40.00 advance, the 10% still held", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    await give(billId, tenPercent);
    const [ten] = await held(billId);
    const path = `/api/working-orders/${billId}/payments`;
    const paid = await send(
      venue.app,
      venue.cookie.staff,
      "POST",
      path,
      await observedPaymentBody(venue.db, path, {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "40.00",
        method: "cash",
        tendered: "40.00",
        applied: "40.00",
        tip: "0.00",
        ownReceipt: true,
      }),
    );
    expect(paid.status).toBe(200);

    const refused = await give(billId, {
      action: "discount_percent",
      percentBp: 2500,
      replacesDiscountId: ten!.id,
    });

    expect(refused.json).toMatchObject({
      code: "bill.below_advances",
      params: { workingOrderId: billId, advances: "40.00", excess: "2.50" },
    });
    expect(await held(billId)).toEqual([ten]);
    expect(await shown(billId)).toBe("45.00");
  });

  it("keeps a replacement where the discount it replaces stood: 10% then 5.00 off a 50.00 bill", async () => {
    const same = await bill([{ name: "Steak" }, { name: "Steak" }]);
    const other = await bill([{ name: "Steak" }, { name: "Steak" }]);
    for (const billId of [same, other]) {
      await give(billId, tenPercent);
      await give(billId, { action: "discount_amount", amount: "5.00" });
      expect(await shown(billId)).toBe("40.00");
    }
    const tenOn = async (billId: string) =>
      (await held(billId)).find(({ action }) => action === "discount_percent")!.id;
    const fifteen = { action: "discount_percent", percentBp: 1500 };

    const previewed = await preview(other, { ...fifteen, replacesDiscountId: await tenOn(other) });
    const again = await give(same, { ...tenPercent, replacesDiscountId: await tenOn(same) });
    const replaced = await give(other, { ...fifteen, replacesDiscountId: await tenOn(other) });

    expect(again.status).toBe(200);
    expect(await shown(same)).toBe("40.00");
    expect(previewed.json).toMatchObject({ billTotal: { before: "40.00", after: "37.50" } });
    expect(replaced.status).toBe(200);
    expect(await shown(other)).toBe("37.50");
    expect(
      (await held(other))
        .sort((a, b) => a.position - b.position)
        .map(({ action, percentBp, position }) => [action, percentBp, position]),
    ).toEqual([
      ["discount_percent", 1500, 1],
      ["discount_amount", null, 2],
    ]);
  });

  it("refuses in preview and apply alike, with 45.00 available, replacing the 10% of 10% then 5.00 off a 50.00 bill with 46.00", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    await give(billId, tenPercent);
    await give(billId, { action: "discount_amount", amount: "5.00" });
    const before = await held(billId);
    const ten = before.find(({ action }) => action === "discount_percent")!;
    const ask = { action: "discount_amount", amount: "46.00", replacesDiscountId: ten.id };

    const previewed = await preview(billId, ask);
    const applied = await give(billId, ask);

    const refusal = {
      code: "adjustment.exceeds_amount",
      params: { requested: "46.00", available: "45.00" },
    };
    expect(previewed.json).toMatchObject(refusal);
    expect(applied.json).toMatchObject(refusal);
    expect(await held(billId)).toEqual(before);
  });

  it("refuses in preview and apply alike, with 32.48 available, replacing a held 10% on a 2.5 kg fish with 3.24 off", async () => {
    const fish = await bill([{ name: "Fish", quantity: "2.5" }]);
    await give(fish, tenPercent);
    const [ten] = await held(fish);
    const ask = { action: "discount_amount", amount: "3.24", replacesDiscountId: ten!.id };

    const previewed = await preview(fish, ask);
    const applied = await give(fish, ask);

    const refusal = {
      code: "adjustment.exceeds_amount",
      params: { requested: "3.24", available: "32.48" },
    };
    expect(previewed.json).toMatchObject(refusal);
    expect(applied.json).toMatchObject(refusal);
  });

  it("refuses a replacement naming no discount on the bill", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    const other = await bill([{ name: "Steak" }]);
    await give(other, tenPercent);
    const [elsewhere] = await held(other);

    const refused = await give(billId, { ...tenPercent, replacesDiscountId: elsewhere!.id });

    expect(refused.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "replacesDiscountId" },
    });
    expect(await held(billId)).toEqual([]);
    expect(await held(other)).toEqual([elsewhere]);
  });

  it("refuses replacing a placed bill's discount while money is reserved on its card reader", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    expect((await give(billId, tenPercent)).status).toBe(200);
    const [ten] = await held(billId);
    await inTx(venue, async (tx) => {
      await tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, billId));
      await tx.insert(billPayments).values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: "pending reader",
        kind: "contribution",
        method: "card",
        state: "pending",
        applied: 4000,
        requestedBy: venue.staffId,
        source: "device",
        deviceId: venue.deviceId,
      });
    });

    const refused = await give(billId, {
      action: "discount_percent",
      percentBp: 2500,
      replacesDiscountId: ten!.id,
    });

    expect(refused).toEqual({
      status: 409,
      json: {
        code: "order.payment_in_flight",
        params: { workingOrderId: billId },
      },
    });
    expect(await held(billId)).toEqual([ten]);
    expect(await shown(billId)).toBe("45.00");
  });

  it("accepts a replacement on a placed bill with no sale, and refuses a new discount there", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    await give(billId, tenPercent);
    const [ten] = await held(billId);
    venue.db.run(sql`update working_orders set status = 'placed' where id = ${billId}`);

    const added = await give(billId, { action: "discount_amount", amount: "1.00" });
    const replaced = await give(billId, {
      action: "discount_percent",
      percentBp: 1500,
      replacesDiscountId: ten!.id,
    });

    expect(added.json).toMatchObject({ code: "tab.not_open" });
    expect(replaced.status).toBe(200);
    expect((await held(billId)).map(({ percentBp }) => percentBp)).toEqual([1500]);
    expect(await shown(billId)).toBe("42.50");
  });
});
