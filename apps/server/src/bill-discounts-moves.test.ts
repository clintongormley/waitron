import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { deletePendingDiscounts } from "@waitron/adjustments";
import { billDiscounts, workingOrderLines, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  crystalliseBillDiscounts,
  refuseDiscountsNotHolding,
} from "./bill-discounts-crystallise.js";
import { readBillDiscounts } from "./bill-discounts-read.js";
import { partyOfOrder } from "./parties.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { moveOrderLines } from "./working-order-transfer.js";
import { mergeBills, moveDishes } from "./testing/bill-action-fixture.js";
import {
  holdDiscount,
  discountRowsHeldOn,
  discountsHeldOn,
  shareAsLooseDishes,
} from "./testing/bill-discounts.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { createTable } from "./testing/live-table.js";
import { commandFor } from "./testing/party-venue.js";
import { combineParties, joinTables, splitTable } from "./testing/table-action-fixture.js";

let venue: AdjustmentVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

const giver = () => ({ reasonId: venue.reasonId, staffId: venue.staffId });
const tenEuros = { action: "discount_amount", percentBp: null, amount: 1000 } as const;

/** A bill of Steak 25.00, Salad 10.00, Pizza 9.00 and Soup 6.00 (50.00), with `more` after them;
 * answers it and each line's id by name. */
async function fiftyEuroBill(more: RoundLine[] = []) {
  const bill = await billWith(venue, [
    { name: "Steak" },
    { name: "Salad" },
    { name: "Pizza" },
    { name: "Soup" },
    ...more,
  ]);
  return { ...bill, line: await lineIdsByName(bill.billId) };
}

async function lineIdsByName(billId: string): Promise<Record<string, string>> {
  const lines = await inTx(venue, (tx) =>
    tx
      .select({ id: workingOrderLines.id, name: workingOrderLines.name })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, billId)),
  );
  return Object.fromEntries(lines.map(({ name, id }) => [name, id]));
}

/** What a request of the staff member at `partyId` carries, read before it is sent. */
async function command(partyId: string) {
  const { expectedPartyRevision } = await commandFor(venue, partyId);
  return { expectedPartyRevision, operatorId: venue.staffId };
}

/** Moves `lineIds` off `fromBillId` of `partyId` to `toBillId`, or to a new bill of the party;
 * answers the bill they went to. */
async function move(
  partyId: string,
  fromBillId: string,
  toBillId: string | null,
  lineIds: string[],
) {
  const sent = { ...(await command(partyId)), partyId };
  const { billId } = await inTx(venue, (tx) =>
    moveDishes(tx, venue.cfg, fromBillId, toBillId, lineIds, sent),
  );
  return billId;
}

/** What the bill shows: its total, what its held discounts take off, and each one it holds, on
 * the bill or named by its line's name, ordered by amount (a percentage first), then by line name. */
async function shown(billId: string) {
  return inTx(venue, async (tx) => {
    const total = await storedOrderTotal(tx, billId);
    const takes = (await readBillDiscounts(tx, [billId])).get(billId)!.takes;
    const rows = await discountRowsHeldOn(tx, billId)
      .leftJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
      .orderBy(billDiscounts.amount, workingOrderLines.name);
    const held = rows.map(({ bill_discounts: row, working_order_lines: line }) => ({
      line: line?.name ?? null,
      action: row.action,
      percentBp: row.percentBp,
      amount: row.amount,
      origin: row.origin,
      sharedFromPercentBp: row.sharedFromPercentBp,
    }));
    return { total: String(total), takes, held };
  });
}

const onBill = (value: { action: string; percentBp: number | null; amount: number | null }) => ({
  line: null,
  ...value,
  origin: "given",
  sharedFromPercentBp: null,
});

const shareOn = (line: string, amount: number, sharedFromPercentBp: number | null = null) => ({
  line,
  action: "discount_amount",
  percentBp: null,
  amount,
  origin: "bill_share",
  sharedFromPercentBp,
});

async function sharesNamingTheirBill(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ name: billDiscounts.sharedFromBillName })
      .from(billDiscounts)
      .innerJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
      .where(eq(workingOrderLines.workingOrderId, billId)),
  );
}

async function orderNumberOf(billId: string): Promise<number> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ orderNumber: workingOrders.orderNumber })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row!.orderNumber;
}

/** The 50.00 bill and another bill of its party holding a Burger 12.00. */
async function twoBills() {
  const bill = await fiftyEuroBill([{ name: "Burger" }]);
  const other = await move(bill.partyId, bill.billId, null, [bill.line.Burger!]);
  return { ...bill, other };
}

describe("a whole-bill discount when dishes move to a new bill", () => {
  it("splits 10.00 off a 50.00 bill by what each bill charges: 3.00 goes with a 15.00 pair, 7.00 stays", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    const given = await inTx(venue, (tx) =>
      holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }),
    );

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({
      total: "28.00",
      takes: 700,
      held: [onBill({ ...tenEuros, amount: 700 })],
    });
    expect(await shown(newBill)).toEqual({
      total: "12.00",
      takes: 300,
      held: [onBill({ ...tenEuros, amount: 300 })],
    });
    const [share] = await inTx(venue, (tx) =>
      tx
        .select({ sharedFrom: billDiscounts.sharedFrom })
        .from(billDiscounts)
        .where(eq(billDiscounts.workingOrderId, newBill)),
    );
    expect(share!.sharedFrom).toBe(given);
  });

  it("copies 10% off the bill onto the new bill, and the first bill keeps it", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);

    const tenPercent = onBill({ action: "discount_percent", percentBp: 1000, amount: null });
    expect(await shown(billId)).toEqual({ total: "31.50", takes: 350, held: [tenPercent] });
    expect(await shown(newBill)).toEqual({ total: "13.50", takes: 150, held: [tenPercent] });
  });
});

describe("a whole-bill amount when a weighed dish that can take only part of its share moves", () => {
  /** Croquettes 3 x 3.33, 2.5 kg of Ham at 24.00 and a Salad, with 0.04 off the bill, which the
   * bill takes whole; answers it and each line's id by name. */
  async function fourCentsOff() {
    const bill = await billWith(venue, [
      { name: "Croquettes", quantity: "3" },
      { name: "Ham", quantity: "2.5" },
      { name: "Salad" },
    ]);
    await inTx(venue, (tx) =>
      holdDiscount(tx, giver(), { workingOrderId: bill.billId, ...tenEuros, amount: 4 }),
    );
    expect((await shown(bill.billId)).takes).toBe(4);
    return { ...bill, line: await lineIdsByName(bill.billId) };
  }

  /** Both bills' shown totals and what their discounts take, then refuses either bill whose
   * discounts would not be written as held and writes both, answering their totals as written. */
  async function shownThenWritten(billIds: string[]) {
    const before = [];
    for (const id of billIds) before.push(await shown(id));
    const written = await inTx(venue, async (tx) => {
      for (const id of billIds) await refuseDiscountsNotHolding(tx, id);
      for (const id of billIds) await crystalliseBillDiscounts(tx, venue.cfg, id, { asked: true });
      const totals = [];
      for (const id of billIds) totals.push(String(await storedOrderTotal(tx, id)));
      return totals;
    });
    return { takes: before.map(({ takes }) => takes), shown: before.map((b) => b.total), written };
  }

  it("leaves on its bill what the Ham cannot take when it moves to a new bill, so the two take 0.02 each", async () => {
    const { partyId, billId, line } = await fourCentsOff();

    const newBill = await move(partyId, billId, null, [line.Ham!]);

    const { takes, shown: totals, written } = await shownThenWritten([billId, newBill]);
    expect(takes).toEqual([2, 2]);
    expect(written).toEqual(totals);
  });

  it("keeps all of the 0.04 on its bill when the Ham moves to a bill that already exists", async () => {
    const { partyId, billId, line } = await fourCentsOff();
    const other = await move(partyId, billId, null, [line.Salad!]);

    await move(partyId, billId, other, [line.Ham!]);

    const { takes, shown: totals, written } = await shownThenWritten([billId, other]);
    expect(takes).toEqual([4, 0]);
    expect(written).toEqual(totals);
  });
});

describe("a whole-bill discount when dishes move to a bill that already exists", () => {
  it("gives the moved pair none of 10.00 off on a bill with no discount, the first bill keeping all of it", async () => {
    const { partyId, billId, line, other } = await twoBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }));

    await move(partyId, billId, other, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({ total: "25.00", takes: 1000, held: [onBill(tenEuros)] });
    expect(await shown(other)).toEqual({ total: "27.00", takes: 0, held: [] });
  });

  it("charges the moved dishes in full on a bill with no discount, the first bill keeping its 10%", async () => {
    const { partyId, billId, line, other } = await twoBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    await move(partyId, billId, other, [line.Pizza!, line.Soup!]);

    const tenPercent = onBill({ action: "discount_percent", percentBp: 1000, amount: null });
    expect(await shown(billId)).toEqual({ total: "31.50", takes: 350, held: [tenPercent] });
    expect(await shown(other)).toEqual({ total: "27.00", takes: 0, held: [] });
  });

  it("keeps a dish's own discount on its line, on the bill it moved to", async () => {
    const { partyId, billId, line, other } = await twoBills();
    await inTx(venue, (tx) =>
      holdDiscount(tx, giver(), { lineId: line.Pizza!, ...tenEuros, amount: 200 }),
    );

    await move(partyId, billId, other, [line.Pizza!]);

    expect(await shown(billId)).toEqual({ total: "41.00", takes: 0, held: [] });
    expect(await shown(other)).toEqual({
      total: "19.00",
      takes: 200,
      held: [{ ...onBill({ ...tenEuros, amount: 200 }), line: "Pizza" }],
    });
  });

  it("takes only the 10% of the bill it joins off a 9.00 Pizza, which ends at 8.10 beside a 12.00 Burger", async () => {
    const { partyId, billId, line, other } = await twoBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: other }));

    await move(partyId, billId, other, [line.Pizza!]);

    expect(await shown(other)).toEqual({
      total: "18.90",
      takes: 210,
      held: [onBill({ action: "discount_percent", percentBp: 1000, amount: null })],
    });
  });
});

describe("a whole-bill discount when dishes move on after an earlier move", () => {
  const tenPercent = onBill({ action: "discount_percent", percentBp: 1000, amount: null });

  it("leaves 10% off the bill taking 10% of the dishes once, with no share of it on them", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    await move(partyId, newBill, billId, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({ total: "45.00", takes: 500, held: [tenPercent] });
  });

  it("gives an amount's share back to the amount, the bill as it was before the move", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    await move(partyId, newBill, billId, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({ total: "40.00", takes: 1000, held: [onBill(tenEuros)] });
  });

  it("gives an amount's share back to the amount when the dishes come back through a second new bill", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    const third = await move(partyId, newBill, null, [line.Pizza!, line.Soup!]);
    expect(await shown(third)).toEqual({
      total: "12.00",
      takes: 300,
      held: [onBill({ ...tenEuros, amount: 300 })],
    });
    await move(partyId, third, billId, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({ total: "40.00", takes: 1000, held: [onBill(tenEuros)] });
  });

  it("gives an amount's share back to the bill a dish comes back to when that bill kept part of it", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }));
    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);

    const third = await move(partyId, newBill, null, [line.Pizza!]);
    expect(await shown(newBill)).toEqual({
      total: "4.80",
      takes: 120,
      held: [onBill({ ...tenEuros, amount: 120 })],
    });
    expect((await shown(third)).total).toBe("7.20");
    await move(partyId, third, newBill, [line.Pizza!]);

    expect(await shown(newBill)).toEqual({
      total: "12.00",
      takes: 300,
      held: [onBill({ ...tenEuros, amount: 300 })],
    });
    expect(await shown(billId)).toEqual({
      total: "28.00",
      takes: 700,
      held: [onBill({ ...tenEuros, amount: 700 })],
    });
  });

  it("gives an amount's share back to the amount when a dish comes back through a second new bill, the first keeping part of its share", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }));
    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    const third = await move(partyId, newBill, null, [line.Pizza!]);

    await move(partyId, third, billId, [line.Pizza!]);

    // 10.00 off less the Soup's 1.20 still on the bill made for it: 8.80 off 44.00.
    expect(await shown(billId)).toEqual({
      total: "35.20",
      takes: 880,
      held: [onBill({ ...tenEuros, amount: 880 })],
    });
    expect(await shown(newBill)).toEqual({
      total: "4.80",
      takes: 120,
      held: [onBill({ ...tenEuros, amount: 120 })],
    });
    expect(await shown(third)).toEqual({ total: "0.00", takes: 0, held: [] });
  });

  it("gives a dish's share, taken from part of a new bill's share, back to the amount when the dish comes back", async () => {
    const { partyId, billId, line, other } = await twoBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }));
    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    await move(partyId, newBill, other, [line.Pizza!]);
    await inTx(venue, (tx) => shareAsLooseDishes(tx, newBill, other, [line.Pizza!]));
    expect((await shown(other)).held).toEqual([shareOn("Pizza", 180)]);

    await move(partyId, other, billId, [line.Pizza!]);

    expect(await shown(billId)).toEqual({
      total: "35.20",
      takes: 880,
      held: [onBill({ ...tenEuros, amount: 880 })],
    });
    expect((await shown(newBill)).total).toBe("4.80");
    expect(await shown(other)).toEqual({ total: "12.00", takes: 0, held: [] });
  });

  it("gives a bill made for the dishes back its share when a declined card puts them back", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }));
    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    const paying = await move(partyId, newBill, null, [line.Pizza!, line.Soup!]);

    await inTx(venue, (tx) =>
      moveOrderLines(tx, venue.cfg, paying, newBill, undefined, { discounts: "undo" }),
    );

    expect(await shown(newBill)).toEqual({
      total: "12.00",
      takes: 300,
      held: [onBill({ ...tenEuros, amount: 300 })],
    });
    expect((await shown(billId)).total).toBe("28.00");
  });

  it("charges the dishes in full when they move on to a third bill with no discount", async () => {
    const { partyId, billId, line, other } = await twoBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    await move(partyId, newBill, other, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({ total: "31.50", takes: 350, held: [tenPercent] });
    expect(await shown(other)).toEqual({ total: "27.00", takes: 0, held: [] });
  });

  it("adds nothing for the 10% when the first bill's other dishes move into the bill holding its copy", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    await move(partyId, billId, newBill, [line.Steak!, line.Salad!]);

    expect(await shown(newBill)).toEqual({ total: "45.00", takes: 500, held: [tenPercent] });
  });

  it("takes 10% of the dishes once when they come back through a copy of a copy", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    const third = await move(partyId, newBill, null, [line.Pizza!, line.Soup!]);
    await move(partyId, third, billId, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({ total: "45.00", takes: 500, held: [tenPercent] });
  });

  it("takes 10% of the dishes once when they come back through a bill that already existed", async () => {
    const { partyId, billId, line, other } = await twoBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    await move(partyId, newBill, other, [line.Pizza!, line.Soup!]);
    await move(partyId, other, billId, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({ total: "45.00", takes: 500, held: [tenPercent] });
    expect(await shown(other)).toEqual({ total: "12.00", takes: 0, held: [] });
  });

  it("takes 10% of the dishes once when they come straight back from a bill that already existed", async () => {
    const { partyId, billId, line, other } = await twoBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    await move(partyId, billId, other, [line.Pizza!, line.Soup!]);
    await move(partyId, other, billId, [line.Pizza!, line.Soup!]);

    expect(await shown(billId)).toEqual({ total: "45.00", takes: 500, held: [tenPercent] });
  });

  it("takes 10% once when dishes meet again on two new bills that each copied it", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    const one = await move(partyId, billId, null, [line.Pizza!]);
    const two = await move(partyId, billId, null, [line.Soup!]);
    await move(partyId, one, two, [line.Pizza!]);

    expect(await shown(two)).toEqual({ total: "13.50", takes: 150, held: [tenPercent] });
  });

  it("takes 10% once when a bill made for the dishes merges back", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    const newBill = await move(partyId, billId, null, [line.Pizza!, line.Soup!]);
    const sent = { ...(await command(partyId)), partyId };
    await inTx(venue, (tx) => mergeBills(tx, venue.cfg, billId, newBill, sent));

    expect(await shown(billId)).toEqual({ total: "45.00", takes: 500, held: [tenPercent] });
  });

  it("takes 10% once on the bill holding a copy when the percentage first given was removed", async () => {
    const { partyId, billId, line } = await fiftyEuroBill();
    const given = await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));
    const one = await move(partyId, billId, null, [line.Pizza!]);
    const two = await move(partyId, billId, null, [line.Soup!]);
    await inTx(venue, (tx) => deletePendingDiscounts(tx, [given]));

    await move(partyId, one, two, [line.Pizza!]);

    expect(await shown(two)).toEqual({ total: "13.50", takes: 150, held: [tenPercent] });
  });
});

describe("a table split's loose dishes from several bills (D9)", () => {
  /** A party at two tables with two bills: Steak and Pizza on one, holding 10% off the bill, or
   * `firstHeld`, Salad and Soup on the other, holding `secondBp` off the bill, or nothing when it is
   * null. */
  async function twoDiscountedBills(
    secondBp: number | null = 2000,
    firstHeld: { action?: "discount_amount"; percentBp?: null; amount?: number } = {},
  ) {
    const { partyId, billId: first, line } = await fiftyEuroBill();
    const leaving = await inTx(venue, (tx) =>
      createTable(tx, { label: `M-${randomUUID().slice(0, 8)}`, zoneId: venue.tables.zoneId }),
    );
    const joining = { ...(await command(partyId)), otherPartyId: null };
    await inTx(venue, (tx) => joinTables(tx, venue.cfg, partyId, leaving.id, joining));
    const second = await move(partyId, first, null, [line.Salad!, line.Soup!]);
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: first, ...firstHeld }));
    if (secondBp !== null) {
      await inTx(venue, (tx) =>
        holdDiscount(tx, giver(), { workingOrderId: second, percentBp: secondBp }),
      );
    }
    return { partyId, leaving: leaving.id, first, second, line };
  }

  /** Brings the party the split made for `billId` back into `party`'s, answering `party`'s id. */
  async function rejoin(party: { partyId: string }, billId: string): Promise<string> {
    const from = (await inTx(venue, (tx) => partyOfOrder(tx, billId)))!;
    await inTx(venue, (tx) =>
      combineParties(tx, venue.cfg, {
        from,
        into: party.partyId,
        tables: "join",
        operatorId: venue.staffId,
      }),
    );
    return party.partyId;
  }

  async function splitOff(
    party: Awaited<ReturnType<typeof twoDiscountedBills>>,
    loose: { billId: string; lineIds: string[] }[],
  ): Promise<string> {
    const sent = await command(party.partyId);
    const { billIds } = await inTx(venue, (tx) =>
      splitTable(tx, venue.cfg, party.partyId, party.leaving, { wholeBillIds: [], loose }, sent),
    );
    expect(billIds).toHaveLength(1);
    return billIds[0]!;
  }

  it("gives each loose dish its own bill's share as an amount, so neither percentage reaches the other's dish", async () => {
    const party = await twoDiscountedBills();

    const newBill = await splitOff(party, [
      { billId: party.first, lineIds: [party.line.Pizza!] },
      { billId: party.second, lineIds: [party.line.Soup!] },
    ]);

    expect(await shown(newBill)).toEqual({
      total: "12.90",
      takes: 210,
      held: [shareOn("Pizza", 90, 1000), shareOn("Soup", 120, 2000)],
    });
    const tenPercent = onBill({ action: "discount_percent", percentBp: 1000, amount: null });
    const twentyPercent = onBill({ action: "discount_percent", percentBp: 2000, amount: null });
    expect(await shown(party.first)).toEqual({ total: "22.50", takes: 250, held: [tenPercent] });
    expect(await shown(party.second)).toEqual({
      total: "8.00",
      takes: 200,
      held: [twentyPercent],
    });
  });

  it("gives only the dish from the discounted bill a share when the other bill holds none", async () => {
    const party = await twoDiscountedBills(null);

    const newBill = await splitOff(party, [
      { billId: party.first, lineIds: [party.line.Pizza!] },
      { billId: party.second, lineIds: [party.line.Soup!] },
    ]);

    expect(await shown(newBill)).toEqual({
      total: "14.10",
      takes: 90,
      held: [shareOn("Pizza", 90, 1000)],
    });
    expect(await shown(party.second)).toEqual({ total: "10.00", takes: 0, held: [] });
    const named = `#${await orderNumberOf(party.first)}`;
    const names = await sharesNamingTheirBill(newBill);
    expect(names).toHaveLength(1);
    expect(names[0]!.name!.startsWith(named)).toBe(true);
  });

  it("carries the percentage onto the new bill when every loose dish came from the one bill holding it", async () => {
    const party = await twoDiscountedBills();

    const newBill = await splitOff(party, [{ billId: party.first, lineIds: [party.line.Pizza!] }]);

    const tenPercent = onBill({ action: "discount_percent", percentBp: 1000, amount: null });
    expect(await shown(newBill)).toEqual({ total: "8.10", takes: 90, held: [tenPercent] });
    expect(await shown(party.first)).toEqual({ total: "22.50", takes: 250, held: [tenPercent] });
  });

  it("drops the Soup's share of 20% when it moves on into a bill holding its own 10%, which alone covers it", async () => {
    const party = await twoDiscountedBills();
    const newBill = await splitOff(party, [
      { billId: party.first, lineIds: [party.line.Pizza!] },
      { billId: party.second, lineIds: [party.line.Soup!] },
    ]);

    await move(await rejoin(party, newBill), newBill, party.first, [party.line.Soup!]);

    const tenPercent = onBill({ action: "discount_percent", percentBp: 1000, amount: null });
    // The Steak (25.00) and the Soup (6.00), less 10%.
    expect(await shown(party.first)).toEqual({ total: "27.90", takes: 310, held: [tenPercent] });
    expect(await shown(newBill)).toEqual({
      total: "8.10",
      takes: 90,
      held: [shareOn("Pizza", 90, 1000)],
    });
  });

  it("charges the Pizza in full when it moves on with its share of 10% into a bill with no discount", async () => {
    const party = await twoDiscountedBills(null);
    const newBill = await splitOff(party, [
      { billId: party.first, lineIds: [party.line.Pizza!] },
      { billId: party.second, lineIds: [party.line.Soup!] },
    ]);

    await move(await rejoin(party, newBill), newBill, party.second, [party.line.Pizza!]);

    // The Salad (10.00) and the Pizza (9.00).
    expect(await shown(party.second)).toEqual({ total: "19.00", takes: 0, held: [] });
  });

  it("gives the Pizza's share of 10.00 off back to the amount when it moves on into the bill holding it", async () => {
    const party = await twoDiscountedBills(null, tenEuros);
    const newBill = await splitOff(party, [
      { billId: party.first, lineIds: [party.line.Pizza!] },
      { billId: party.second, lineIds: [party.line.Soup!] },
    ]);
    expect((await shown(party.first)).takes).toBeLessThan(1000);

    await move(await rejoin(party, newBill), newBill, party.first, [party.line.Pizza!]);

    // The Steak (25.00) and the Pizza (9.00), less the whole 10.00.
    expect(await shown(party.first)).toEqual({
      total: "24.00",
      takes: 1000,
      held: [onBill(tenEuros)],
    });
    expect(await shown(newBill)).toEqual({ total: "6.00", takes: 0, held: [] });
  });
});

describe("merging a bill holding a whole-bill discount into one holding its own", () => {
  /** The 50.00 bill and another bill of its party holding a Burger 12.00 and 1.00 off the bill. */
  async function twoDiscountedBills() {
    const bill = await fiftyEuroBill([{ name: "Burger" }]);
    const other = await move(bill.partyId, bill.billId, null, [bill.line.Burger!]);
    await inTx(venue, (tx) =>
      holdDiscount(tx, giver(), { workingOrderId: other, ...tenEuros, amount: 100 }),
    );
    return { ...bill, other };
  }

  async function merge(partyId: string, intoBillId: string, fromBillId: string) {
    const sent = { ...(await command(partyId)), partyId };
    await inTx(venue, (tx) => mergeBills(tx, venue.cfg, intoBillId, fromBillId, sent));
  }

  const oneEuroOff = onBill({ ...tenEuros, amount: 100 });

  it("takes only the bill's own 1.00 off the merged dishes, dropping the merged bill's 10%", async () => {
    const { partyId, billId, other } = await twoDiscountedBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId }));

    await merge(partyId, other, billId);

    expect(await shown(other)).toEqual({ total: "61.00", takes: 100, held: [oneEuroOff] });
    expect(await discountsHeldOn(venue, billId)).toEqual([]);
  });

  it("takes only the bill's own 1.00 off the merged dishes, dropping the merged bill's 10.00", async () => {
    const { partyId, billId, other } = await twoDiscountedBills();
    await inTx(venue, (tx) => holdDiscount(tx, giver(), { workingOrderId: billId, ...tenEuros }));

    await merge(partyId, other, billId);

    expect(await shown(other)).toEqual({ total: "61.00", takes: 100, held: [oneEuroOff] });
    expect(await discountsHeldOn(venue, billId)).toEqual([]);
  });
});
