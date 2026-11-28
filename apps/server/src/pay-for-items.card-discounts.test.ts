import { randomUUID } from "node:crypto";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { billDiscounts, workingOrderLines, workingOrders, withTransaction } from "@waitron/db";
import { createProduct } from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";
import { holdDiscount, type DiscountGiver } from "./testing/bill-discounts.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  send,
  statusOf,
  type BillVenue,
} from "./testing/bill-venue.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import { createTable } from "./testing/live-table.js";
import { openPartyTab } from "./testing/serve-line.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

// A declined card puts the items Pay for items moved back on their bill, with what the move took
// of the bill's held discounts (plan A1621 PR 4a, undo).
let venue: BillVenue;
let coffee: string;
let water: string;
let giver: DiscountGiver;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
    [coffee, water] = await inTx(venue, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Tarta'`,
      );
      const product = (name: string, unitPrice: string) =>
        createProduct(tx, {
          categoryId: categoryId!,
          name,
          customerName: { es: `${name} (customer)` },
          kitchenName: name.toUpperCase(),
          pricingUnit: "each",
          unitPrice,
        });
      const coffeeProduct = await product("Coffee", "3.00");
      const waterProduct = await product("Tap water", "0.00");
      const offers = await offerProducts(tx, { zone: "tables" });
      return [offers.offerFor(coffeeProduct.id), offers.offerFor(waterProduct.id)];
    });
    const complaint = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
    giver = { reasonId: { complaint }, staffId: venue.operatorId };
  },
});

const tenEuros = { action: "discount_amount", percentBp: null, amount: 1000 } as const;

/** A table's bill holding `first` (a coffee, 3.00, unless named) and a Tarta (18.00), and the
 * discount `row` held off the whole bill. */
async function discountedBill(row: Parameters<typeof holdDiscount>[2], first = coffee) {
  return withTransaction(venue.db, async (tx) => {
    const table = await createTable(tx, {
      label: `M-${randomUUID().slice(0, 8)}`,
      zoneId: venue.zoneId,
    });
    const { tabId } = await openPartyTab(tx, venue.cfg, {
      tableId: table.id,
      lines: [
        { menuItemId: first, quantity: "1" },
        { menuItemId: venue.offerFor("Tarta"), quantity: "1" },
      ],
    });
    await holdDiscount(tx, giver, { workingOrderId: tabId, ...row });
    return tabId;
  });
}

async function tartaOf(billId: string): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ id: workingOrderLines.id })
      .from(workingOrderLines)
      .where(and(eq(workingOrderLines.workingOrderId, billId), eq(workingOrderLines.lineNo, 2))),
  );
  return row!.id;
}

/** Starts paying `applied` for the Tarta by reader with the collect held; answers the request,
 * its release and the new bill. */
async function heldTartaPayment(sourceId: string, applied: string) {
  const [party] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, sourceId)),
  );
  const body = {
    submissionId: randomUUID(),
    picks: [{ lineId: await tartaOf(sourceId) }],
    partyId: party!.partyId,
    expectedPartyRevision: await partyRevisionOf(venue, sourceId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, sourceId))],
    method: "card",
    entry: "reader",
    applied,
    tip: "0.00",
  };
  const release = venue.card.holdNextCollect();
  const calls = venue.card.collectCalls.length;
  const answer = send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${sourceId}/item-payments`,
    body,
  );
  await vi.waitFor(() => expect(venue.card.collectCalls.length).toBe(calls + 1));
  const [bill] = await inTx(venue, (tx) =>
    tx
      .select({ id: workingOrders.id })
      .from(workingOrders)
      .where(eq(workingOrders.itemsPaidFrom, sourceId)),
  );
  return { answer, release, newBill: bill!.id };
}

/** Declines the held card and answers the request's answer. */
async function decline(held: Awaited<ReturnType<typeof heldTartaPayment>>) {
  venue.card.failNextCollect();
  held.release();
  const paid = await held.answer;
  expect(paid.json.payment).toMatchObject({ outcome: "declined" });
  return paid;
}

async function total(billId: string): Promise<string> {
  const answer = await send(
    venue.app,
    venue.cookie,
    "GET",
    `/api/working-orders/${billId}/payments`,
  );
  return answer.json.total as string;
}

/** Every discount held on the bill or its lines, as a row of the table. */
async function heldOn(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        id: billDiscounts.id,
        lineId: billDiscounts.lineId,
        action: billDiscounts.action,
        percentBp: billDiscounts.percentBp,
        amount: billDiscounts.amount,
        origin: billDiscounts.origin,
        sharedFrom: billDiscounts.sharedFrom,
      })
      .from(billDiscounts)
      .where(
        or(
          eq(billDiscounts.workingOrderId, billId),
          inArray(
            billDiscounts.lineId,
            tx
              .select({ id: workingOrderLines.id })
              .from(workingOrderLines)
              .where(eq(workingOrderLines.workingOrderId, billId)),
          ),
        ),
      )
      .orderBy(billDiscounts.id),
  );
}

/** Every discount row naming the bill itself, whatever its lines. */
async function rowsNaming(billId: string) {
  return inTx(venue, (tx) =>
    tx.select().from(billDiscounts).where(eq(billDiscounts.workingOrderId, billId)),
  );
}

describe("a declined card gives the bill back what Pay for items took of its discounts", () => {
  it.each([
    ["10%", {}, "18.90", "16.20"],
    ["10.00 off", tenEuros, "11.00", "9.43"],
  ] as const)(
    "from a bill holding %s, the bill shows the total and holds the rows it had",
    async (_, row, before, applied) => {
      const sourceId = await discountedBill(row);
      const held = await heldOn(sourceId);
      expect(await total(sourceId)).toBe(before);

      const payment = await heldTartaPayment(sourceId, applied);
      expect(await total(payment.newBill)).toBe(applied);
      await decline(payment);

      expect(await statusOf(venue, payment.newBill)).toBe("abandoned");
      expect(await total(sourceId)).toBe(before);
      expect(await heldOn(sourceId)).toEqual(held);
      expect(await rowsNaming(payment.newBill)).toEqual([]);
    },
  );

  it("gives back the whole of 5.00 off when the bill kept only a free water", async () => {
    const sourceId = await discountedBill({ ...tenEuros, amount: 500 }, water);
    const withoutId = ({ id, ...row }: Awaited<ReturnType<typeof heldOn>>[number]) => {
      void id;
      return row;
    };
    const held = (await heldOn(sourceId)).map(withoutId);

    const payment = await heldTartaPayment(sourceId, "13.00");
    expect(await heldOn(sourceId)).toEqual([]);
    await decline(payment);

    expect(await total(sourceId)).toBe("13.00");
    expect((await heldOn(sourceId)).map(withoutId)).toEqual(held);
    expect(await rowsNaming(payment.newBill)).toEqual([]);
  });

  it.each([
    ["its share of 10.00 off", tenEuros, "9.43", "1.57", { amount: 857, percentBp: null }],
    ["its copy of 10% off", {}, "16.20", "2.70", { amount: null, percentBp: 1000 }],
  ] as const)(
    "leaves the Tarta %s on its own bill when the bill was invoiced while the card was in the reader",
    async (_, row, applied, rest, kept) => {
      const sourceId = await discountedBill(row);
      const payment = await heldTartaPayment(sourceId, applied);
      const path = `/api/working-orders/${sourceId}/payments`;
      const paidRest = await send(
        venue.app,
        venue.cookie,
        "POST",
        path,
        await observedPaymentBody(venue.db, path, {
          submissionId: randomUUID(),
          kind: "contribution",
          amount: rest,
          method: "cash",
          tendered: rest,
          applied: rest,
          tip: "0.00",
        }),
      );
      expect(paidRest.status, JSON.stringify(paidRest.json)).toBe(200);
      expect(await statusOf(venue, sourceId)).toBe("settled");

      await decline(payment);

      expect(await statusOf(venue, payment.newBill)).toBe("open");
      expect(await total(payment.newBill)).toBe(applied);
      expect(await heldOn(payment.newBill)).toEqual([
        expect.objectContaining({ lineId: null, ...kept, sharedFrom: null }),
      ]);
    },
  );
});
