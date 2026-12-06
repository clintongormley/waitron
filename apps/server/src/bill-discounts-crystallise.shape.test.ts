import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { centsToDecimal, decimalToCents } from "@waitron/shared";
import { applyAdjustment, type AdjustmentAsk } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { crystalliseBillDiscounts } from "./bill-discounts-crystallise.js";
import { holdDiscount, writtenAdjustments } from "./testing/bill-discounts.js";
import {
  billWith,
  inTx,
  lineIdOf,
  provisionAdjustmentVenue,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readOrderRevision } from "./working-order-context.js";

let venue: AdjustmentVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
  },
});

type Terms = Pick<AdjustmentAsk, "action" | "percentBp" | "amount">;

/** Gives `terms` on `lineId` (the whole bill when null) of `billId` through `applyAdjustment`. */
async function applyOn(billId: string, lineId: string | null, terms: Terms) {
  await inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        orderId: billId,
        expectedEdit: await readBillEditState(tx, billId),
        expectedRevision: await readOrderRevision(tx, billId),
        lineId,
        reasonId: venue.reasonId.complaint,
        note: "Cold",
        operatorId: venue.staffId,
        submissionId: randomUUID(),
        admission: testTradingAdmission(),
        ...terms,
      },
      venue.venueLocale,
    ),
  );
}

/**
 * Gives `terms` on line `lineNo` (the whole bill when null) of one bill through
 * `applyAdjustment`, then crystallises it, and holds the same discount, under the record's reason,
 * people and note, on a second bill of `lines` that is then crystallised; `earlier`, when given,
 * is applied to both bills first. Answers both bills' records and the second bill's revision
 * before and after.
 */
async function bothWays(
  lines: RoundLine[],
  lineNo: number | null,
  terms: Terms,
  earlier?: { lineNo: number; terms: Terms },
) {
  const applied = await billWith(venue, lines, { shape: "grouped" });
  const held = await billWith(venue, lines, { shape: "grouped" });
  const lineOf = (billId: string) => (lineNo === null ? null : lineIdOf(venue, billId, lineNo));
  for (const { billId } of earlier === undefined ? [] : [applied, held]) {
    await applyOn(billId, await lineIdOf(venue, billId, earlier!.lineNo), earlier!.terms);
  }
  await applyOn(applied.billId, await lineOf(applied.billId), terms);
  await inTx(venue, (tx) =>
    crystalliseBillDiscounts(tx, venue.cfg, applied.billId, { asked: true }),
  );
  const record = (await inTx(venue, (tx) => writtenAdjustments(tx, applied.billId))).at(-1)!;
  const target = await lineOf(held.billId);
  const revisions = await inTx(venue, async (tx) => {
    await holdDiscount(tx, venue, {
      ...(target === null ? { workingOrderId: held.billId } : { lineId: target }),
      action: terms.action as "comp" | "discount_percent" | "discount_amount",
      percentBp: terms.percentBp ?? null,
      amount: terms.amount === undefined ? null : decimalToCents(terms.amount),
      reasonName: record.reasonName!,
      policySnapshot: record.policySnapshot!,
      requestedBy: record.requestedBy,
      approvedBy: record.approvedBy,
      note: record.note,
    });
    const before = await readOrderRevision(tx, held.billId);
    await crystalliseBillDiscounts(tx, venue.cfg, held.billId, { asked: true });
    return { before, after: await readOrderRevision(tx, held.billId) };
  });
  return {
    applied: await inTx(venue, (tx) => writtenAdjustments(tx, applied.billId)),
    crystallised: await inTx(venue, (tx) => writtenAdjustments(tx, held.billId)),
    revisions,
  };
}

/**
 * Holds `terms` on the whole of a bill of `lines`, under the complaint reason named as the venue's
 * language names it, asked for by the staff member with the note "Cold", and crystallises it;
 * `earlier`, when given, is applied first through `applyAdjustment`. The bill's lines are grouped
 * rows unless `portions`. Answers the bill's records and its revision before and after.
 */
async function crystallisedOnBill(
  lines: RoundLine[],
  terms: Terms,
  earlier?: { lineNo: number; terms: Terms },
  portions = false,
) {
  const { billId } = await billWith(venue, lines, portions ? {} : { shape: "grouped" });
  if (earlier !== undefined) {
    await applyOn(billId, await lineIdOf(venue, billId, earlier.lineNo), earlier.terms);
  }
  const revisions = await inTx(venue, async (tx) => {
    await holdDiscount(tx, venue, {
      workingOrderId: billId,
      action: terms.action as "discount_percent" | "discount_amount",
      percentBp: terms.percentBp ?? null,
      amount: terms.amount === undefined ? null : decimalToCents(terms.amount),
      reasonName: "Queja",
      note: "Cold",
    });
    const before = await readOrderRevision(tx, billId);
    await crystalliseBillDiscounts(tx, venue.cfg, billId, { asked: true });
    return { before, after: await readOrderRevision(tx, billId) };
  });
  return { crystallised: await inTx(venue, (tx) => writtenAdjustments(tx, billId)), revisions };
}

/** What `applyAdjustment` recorded, on main at 2cd8712d49 (a dish's at 6f27eb61f8), for a
 * discount under the complaint reason asked for by the staff member with the note "Cold": every
 * column `fields` does not name. */
function recordAsApplied(fields: Record<string, unknown>) {
  return {
    lineName: null,
    lineQuantity: null,
    lineListUnitPrice: null,
    creditedTo: null,
    reasonId: venue.reasonId.complaint,
    reasonName: "Queja",
    policySnapshot: {
      kind: "comp",
      actions: ["comp", "discount_percent", "discount_amount"],
      maxPercentBp: null,
      maxAmount: "30.00",
      maxBillComp: null,
      noteRequired: false,
    },
    quantity: null,
    percentBp: null,
    requestedBy: venue.staffId,
    approvedBy: null,
    note: "Cold",
    stage: null,
    byGuest: false,
    chargeKept: false,
    preparationStarted: null,
    refundHandoff: false,
    refundValue: null,
    reappliesAdjustmentId: null,
    sharedFromBillName: null,
    sharedFromPercentBp: null,
    line: null,
    splits: [],
    ...fields,
  };
}

describe("a crystallised discount's records", () => {
  it("equal what applyAdjustment writes for a dish's discount that splits its line", async () => {
    const seen = await bothWays([{ name: "Croquettes", quantity: "3" }, { name: "Bread" }], 1, {
      action: "discount_percent",
      percentBp: 1000,
    });
    expect(seen.applied).toEqual([
      recordAsApplied({
        lineName: "Croquettes",
        lineQuantity: 3000,
        lineListUnitPrice: 333,
        creditedTo: venue.staffId,
        action: "discount_percent",
        quantity: 3000,
        percentBp: 1000,
        beforeAmount: 999,
        afterAmount: 899,
        reduction: 100,
        nominalValue: 999,
        stage: "fired",
        line: 1,
        splits: [[1, 3]],
        lines: [
          { lineId: 1, reduction: 66, quantity: 2000 },
          { lineId: 3, reduction: 34, quantity: 1000 },
        ],
      }),
    ]);
    expect(seen.crystallised).toEqual(seen.applied);
    expect(seen.revisions.after).toBeGreaterThan(seen.revisions.before);
  });

  it("equal what applyAdjustment writes for an amount off a dish with an extra", async () => {
    const seen = await bothWays([{ name: "Pizza", olives: 1 }], 1, {
      action: "discount_amount",
      amount: centsToDecimal(250),
    });
    expect(seen.applied).toEqual([
      recordAsApplied({
        lineName: "Pizza",
        lineQuantity: 1000,
        lineListUnitPrice: 900,
        creditedTo: venue.staffId,
        action: "discount_amount",
        quantity: 1000,
        beforeAmount: 1050,
        afterAmount: 800,
        reduction: 250,
        nominalValue: 1050,
        stage: "fired",
        line: 1,
        lines: [
          { lineId: 1, reduction: 214, quantity: 1000 },
          { lineId: 2, reduction: 36, quantity: 1000 },
        ],
      }),
    ]);
    expect(seen.crystallised).toEqual(seen.applied);
  });

  it("equal what applyAdjustment writes for a whole-bill discount", async () => {
    const seen = await crystallisedOnBill(
      [{ name: "Croquettes", quantity: "3" }, { name: "Bread" }, { name: "Salad" }],
      { action: "discount_amount", amount: centsToDecimal(500) },
    );
    expect(seen.crystallised).toEqual([
      recordAsApplied({
        action: "discount_amount",
        beforeAmount: 2249,
        afterAmount: 1749,
        reduction: 500,
        nominalValue: 2249,
        lines: [
          { lineId: 1, reduction: 222, quantity: 3000 },
          { lineId: 2, reduction: 56, quantity: 1000 },
          { lineId: 3, reduction: 222, quantity: 1000 },
        ],
      }),
    ]);
    expect(seen.revisions.after).toBeGreaterThan(seen.revisions.before);
  });

  it("equal what applyAdjustment writes for a whole-bill discount after a dish's", async () => {
    const seen = await crystallisedOnBill(
      [{ name: "Croquettes", quantity: "3" }, { name: "Bread" }],
      { action: "discount_percent", percentBp: 1000 },
      { lineNo: 2, terms: { action: "discount_amount", amount: centsToDecimal(100) } },
    );
    // The bread's list price is above its price now, so the record's nominal value is the higher.
    const last = seen.crystallised.at(-1)!;
    expect(last.nominalValue).toBeGreaterThan(last.beforeAmount);
    expect(seen.crystallised).toEqual([
      recordAsApplied({
        lineName: "Bread",
        lineQuantity: 1000,
        lineListUnitPrice: 250,
        creditedTo: venue.staffId,
        action: "discount_amount",
        quantity: 1000,
        beforeAmount: 250,
        afterAmount: 150,
        reduction: 100,
        nominalValue: 250,
        stage: "fired",
        line: 2,
        lines: [{ lineId: 2, reduction: 100, quantity: 1000 }],
      }),
      recordAsApplied({
        action: "discount_percent",
        percentBp: 1000,
        beforeAmount: 1149,
        afterAmount: 1034,
        reduction: 115,
        nominalValue: 1249,
        splits: [[1, 3]],
        lines: [
          { lineId: 1, reduction: 66, quantity: 2000 },
          { lineId: 2, reduction: 15, quantity: 1000 },
          { lineId: 3, reduction: 34, quantity: 1000 },
        ],
      }),
    ]);
  });

  it("equal what applyAdjustment writes for a whole-bill discount over bound portions left at two prices", async () => {
    const seen = await crystallisedOnBill(
      [{ name: "Croquettes", quantity: "3" }, { name: "Bread" }],
      { action: "discount_percent", percentBp: 1000 },
      undefined,
      true,
    );
    expect(seen.crystallised).toEqual([
      recordAsApplied({
        action: "discount_percent",
        percentBp: 1000,
        beforeAmount: 1249,
        afterAmount: 1124,
        reduction: 125,
        nominalValue: 1249,
        splits: [[1, 3]],
        lines: [
          { lineId: 1, reduction: 33, quantity: 1000 },
          { lineId: 2, reduction: 33, quantity: 1000 },
          { lineId: 3, reduction: 34, quantity: 1000 },
          { lineId: 4, reduction: 25, quantity: 1000 },
        ],
      }),
    ]);
  });
});
