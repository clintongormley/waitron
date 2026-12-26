import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { adjustments, createAdjustmentReason } from "@waitron/adjustments";
import { readVenueClock, taxpayer, withTransaction, workingOrders } from "@waitron/db";
import { seedZone } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { businessDayAt, businessDayBounds } from "@waitron/shared";
import { crystalliseBillDiscounts } from "./bill-discounts-crystallise.js";
import { readBillEditState } from "./bill-editing.js";
import { closeOfDayConfig, issueBillAtClose, type CloseOfDayRule } from "./close-of-day.js";
import { endMeal } from "./meal-end.js";
import { lineIdOf, REASONS, type AdjustmentVenue } from "./testing/adjustment-venue.js";
import { cutDownOn, discountsHeldOn, holdDiscount, salesOf } from "./testing/bill-discounts.js";
import {
  cashPayment,
  inTx,
  placedCounterBillMovedTo,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { clockAt } from "./testing/deferred-close-fixture.js";

import { placeOrder } from "./testing/order-writer-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { parkOrder } from "./working-order-open.js";
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

// A placed order with no sale keeps its discounts held until its invoice, which opens it briefly
// to write them (plan A1621 D23; PR 7a item 4).
let venue: BillVenue;
let giver: Pick<AdjustmentVenue, "reasonId" | "staffId">;
let payAfterSendingZone: string;
let prepayZone: string;
let rule: CloseOfDayRule;
let closeClock: ReturnType<typeof clockAt>;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
    const complaint = await withTransaction(
      db,
      async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
    );
    giver = {
      reasonId: { complaint } as AdjustmentVenue["reasonId"],
      staffId: venue.operatorId,
    };
    payAfterSendingZone = await inTx(venue, async (tx) => {
      const [zone] = [await seedZone(tx, { name: "Pay-after bar" })];
      return (
        await offerProducts(tx, {
          zone: { zoneId: zone!.id },
          orderStart: "counter",
          paidWhen: "ticket_then_pay",
        })
      ).zoneId;
    });
    prepayZone = await inTx(venue, async (tx) => {
      const [zone] = [await seedZone(tx, { name: "Prepay bar" })];
      return (await offerProducts(tx, { zone: { zoneId: zone!.id }, orderStart: "counter" }))
        .zoneId;
    });
    const dayClock = await inTx(venue, (tx) => readVenueClock(tx));
    const nextDayStart = businessDayBounds(dayClock, businessDayAt(dayClock, new Date())).endAt;
    rule = { dayStartedAt: new Date(nextDayStart), venueClock: dayClock };
    closeClock = clockAt(Date.parse(nextDayStart) + 60_000);
  },
});

const deps = () => ({ db: venue.db, backend: venue.backend, clock: venue.clock });

/** A Counter order of one of each named dish (one Torte, 18.00, unless named) in `zoneId`,
 * parked and still open. */
async function parked(zoneId: string, ...names: string[]): Promise<string> {
  const id = randomUUID();
  await parkOrder(deps(), venue.cfg, {
    id,
    lines: (names.length > 0 ? names : [TORTE]).map((name) => ({
      menuItemId: venue.offerFor(name),
      quantity: "1",
    })),
    zoneId,
    operatorId: venue.operatorId,
  });
  return id;
}

function place(id: string) {
  return placeOrder(
    { ...deps(), admission: testTradingAdmission() },
    venue.cfg,
    id,
    venue.operatorId,
  );
}

async function revisionOf(billId: string): Promise<number> {
  const [order] = await inTx(venue, (tx) =>
    tx
      .select({ revision: workingOrders.revision })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return order!.revision;
}

/** The comp window's whole-bill discount, as the till sends it. */
async function give(billId: string, body: Record<string, unknown>) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    expectedRevision: await revisionOf(billId),
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    lineId: null,
    reasonId: giver.reasonId.complaint,
    note: null,
    ...body,
  });
}

async function remove(billId: string, discountId: string) {
  return send(
    venue.app,
    venue.cookie,
    "DELETE",
    `/api/working-orders/${billId}/discounts/${discountId}`,
    {
      submissionId: randomUUID(),
      expectedRevision: await revisionOf(billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    },
  );
}

const tenPercent = { action: "discount_percent", percentBp: 1000 };

function serviceModeOf(billId: string): string | null {
  const [row] = venue.db.all<{ mode: string | null }>(
    sql`select service_mode as mode from working_orders where id = ${billId}`,
  );
  return row!.mode;
}

function heldIds(billId: string): string[] {
  return discountsHeldOn(venue, billId).map((row) => (row as { id: string }).id);
}

function reductionsOf(billId: string) {
  return inTx(venue, async (tx) =>
    (
      await tx
        .select({ reduction: adjustments.reduction })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, billId))
    ).map(({ reduction }) => reduction),
  );
}

const tenPercentHeldOn = (workingOrderId: string) =>
  inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId }));

function payInCash(billId: string) {
  return cashPayment(venue, venue.cookie, billId, "50.00");
}

function revisionOfParty(partyId: string): number {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

function departUnpaid(partyId: string, billId: string) {
  return send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
    billId,
    expectedPartyRevision: revisionOfParty(partyId),
    reason: "Left without paying",
    override: { personId: venue.adminId, pin: "1234" },
  });
}

function closeDay(billId: string) {
  serveSent(venue, billId);
  return withTransaction(venue.db, (tx) =>
    issueBillAtClose(
      tx,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: closeClock,
      },
      closeOfDayConfig(venue.cfg),
      billId,
      rule,
    ),
  );
}

/** Pay for items in cash for line `lineNo` of `billId`, paying exactly what the till asks. */
async function payForItemInCash(billId: string, lineNo: number, applied: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/item-payments`, {
    submissionId: randomUUID(),
    picks: [{ lineId: await lineIdOf(venue, billId, lineNo) }],
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, billId))],
    method: "cash",
    tendered: applied,
    applied,
    tip: "0.00",
  });
}

/** Print the bill through its own function, as a till does. */
async function printTheBill(partyId: string, billId: string) {
  const { editorVersion, draftId, draftRevision } = await inTx(venue, (tx) =>
    readBillEditState(tx, billId),
  );
  return inTx(venue, (tx) =>
    endMeal(
      tx,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      partyId,
      {
        billId,
        expectedPartyRevision: revisionOfParty(partyId),
        expectedEdits: [{ billId, editorVersion, draftId, draftRevision }],
        submissionId: randomUUID(),
        printAnyway: true,
      },
      venue.operatorId,
      null,
    ),
  );
}

describe("a Counter order placed in a pay-after-sending zone keeps its discount removable until it is paid", () => {
  it("files 10% given before Place when the guest pays in cash, and ends settled with no held row", async () => {
    const id = await parked(payAfterSendingZone);
    expect((await give(id, tenPercent)).status).toBe(200);
    await place(id);
    expect(await statusOf(venue, id)).toBe("placed");
    expect(serviceModeOf(id)).toBe("ticket_then_pay");

    const paid = await payInCash(id);

    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await salesOf(venue, id)).toEqual([{ total: 1620 }]);
    expect(await reductionsOf(id)).toEqual([180]);
    expect(heldIds(id)).toEqual([]);
    expect(await statusOf(venue, id)).toBe("settled");
  });

  it("files the full price once the 10% is removed after Place", async () => {
    const id = await parked(payAfterSendingZone);
    await give(id, tenPercent);
    await place(id);
    const [ten] = heldIds(id);

    const removed = await remove(id, ten!);
    const paid = await payInCash(id);

    expect(removed.status, JSON.stringify(removed.json)).toBe(200);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await salesOf(venue, id)).toEqual([{ total: 1800 }]);
    expect(await reductionsOf(id)).toEqual([]);
  });

  it("files 15% when the 10% is replaced by 15% after Place", async () => {
    const id = await parked(payAfterSendingZone);
    await give(id, tenPercent);
    await place(id);
    const [ten] = heldIds(id);

    const replaced = await give(id, {
      action: "discount_percent",
      percentBp: 1500,
      replacesDiscountId: ten,
    });
    const paid = await payInCash(id);

    expect(replaced.status, JSON.stringify(replaced.json)).toBe(200);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    expect(await salesOf(venue, id)).toEqual([{ total: 1530 }]);
    expect(await reductionsOf(id)).toEqual([270]);
    expect(heldIds(id)).toEqual([]);
  });

  it("files each bill's share of the 10% when the guest pays for one dish alone, then the rest", async () => {
    const id = await parked(payAfterSendingZone, "Steak", TORTE);
    expect((await give(id, tenPercent)).status).toBe(200);
    await place(id);

    const alone = await payForItemInCash(id, 1, "22.50");
    expect(alone.status, JSON.stringify(alone.json)).toBe(200);
    const newBill = (alone.json as { billId: string }).billId;
    const rest = await payInCash(id);

    expect(rest.status, JSON.stringify(rest.json)).toBe(200);
    expect(await salesOf(venue, newBill)).toEqual([{ total: 2250 }]);
    expect(await reductionsOf(newBill)).toEqual([250]);
    expect(await salesOf(venue, id)).toEqual([{ total: 1620 }]);
    expect(await reductionsOf(id)).toEqual([180]);
    expect([...heldIds(newBill), ...heldIds(id)]).toEqual([]);
    expect(await statusOf(venue, newBill)).toBe("settled");
    expect(await statusOf(venue, id)).toBe("settled");
  });

  it("refuses a new discount after Place", async () => {
    const id = await parked(payAfterSendingZone);
    await place(id);

    const given = await give(id, tenPercent);

    expect(given.json).toMatchObject({ code: "tab.not_open" });
    expect(heldIds(id)).toEqual([]);
  });
});

describe("a sent order from a pay-first counter files the 10% it holds", () => {
  async function placedPrepayOrder(): Promise<string> {
    const id = await parked(prepayZone);
    await place(id);
    await tenPercentHeldOn(id);
    expect(await statusOf(venue, id)).toBe("placed");
    expect(serviceModeOf(id)).toBe("ticket_then_pay");
    return id;
  }

  async function movedToATable() {
    const party = await seatedWith(venue);
    const id = await placedCounterBillMovedTo(venue, prepayZone, party);
    await tenPercentHeldOn(id);
    expect(await statusOf(venue, id)).toBe("placed");
    return { party, id };
  }

  async function expectFiledTenPercent(id: string) {
    expect(await salesOf(venue, id)).toEqual([{ total: 1620 }]);
    expect(await reductionsOf(id)).toEqual([180]);
    expect(heldIds(id)).toEqual([]);
    expect(await statusOf(venue, id)).not.toBe("open");
  }

  it("a prepay-zone Counter order placed unpaid, paid in cash", async () => {
    const id = await placedPrepayOrder();
    const paid = await payInCash(id);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await expectFiledTenPercent(id);
    expect(await statusOf(venue, id)).toBe("settled");
  });

  it("a placed Counter order moved to a table, paid in cash", async () => {
    const { id } = await movedToATable();
    const paid = await payInCash(id);
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    await expectFiledTenPercent(id);
    expect(await statusOf(venue, id)).toBe("settled");
  });

  it("a placed Counter order moved to a table, invoiced by unpaid departure", async () => {
    const { party, id } = await movedToATable();
    const departed = await departUnpaid(party.partyId, id);
    expect(departed.status, JSON.stringify(departed.json)).toBe(200);
    await expectFiledTenPercent(id);
  });

  it("a placed Counter order moved to a table, invoiced by Print the bill", async () => {
    const { party, id } = await movedToATable();
    await printTheBill(party.partyId, id);
    await expectFiledTenPercent(id);
    expect(await statusOf(venue, id)).toBe("placed");
  });

  it("a placed Counter order moved to a table, invoiced by the close of day", async () => {
    const { id } = await movedToATable();
    expect(await closeDay(id)).toMatchObject({ kind: "issued" });
    await expectFiledTenPercent(id);
  });
});

describe("the reopen stays shut where it should", () => {
  it("a refused question on a placed order leaves it placed and its discount held", async () => {
    const id = await parked(prepayZone, TORTE, "Steak");
    await place(id);
    const cut = await cutDownOn(venue, giver, id);

    const paid = await payInCash(id);

    expect(paid.json).toMatchObject({ code: "adjustment.no_longer_applies" });
    expect(await statusOf(venue, id)).toBe("placed");
    expect(heldIds(id)).toEqual([cut]);
    expect(await salesOf(venue, id)).toEqual([]);
  });

  it("the question is refused before the order is opened, for a caller that catches it in its transaction", async () => {
    const id = await parked(prepayZone, TORTE, "Steak");
    await place(id);
    await cutDownOn(venue, giver, id);

    const inside = await inTx(venue, async (tx) => {
      const refusal = await crystalliseBillDiscounts(tx, venue.cfg, id, { asked: true }).then(
        () => undefined,
        (error: unknown) => (error as { code?: string }).code,
      );
      const [order] = await tx
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, id));
      return { refusal, status: order!.status };
    });

    expect(inside).toEqual({ refusal: "adjustment.no_longer_applies", status: "placed" });
  });
});
