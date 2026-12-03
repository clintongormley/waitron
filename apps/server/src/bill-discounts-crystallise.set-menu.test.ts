import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { adjustments } from "@waitron/adjustments";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimalToCents } from "@waitron/shared";
import { applyAdjustment } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { crystalliseBillDiscounts } from "./bill-discounts-crystallise.js";
import { readBillDiscounts } from "./bill-discounts-read.js";
import { priceStoredOrder, storedOrderTotal } from "./stored-order-lines.js";
import { crystallised, holdDiscount, writtenAdjustments } from "./testing/bill-discounts.js";
import { COMP_BILL_REASON, reasonIdOf } from "./testing/cancel-line.js";
import type { AdjustmentVenue } from "./testing/adjustment-venue.js";
import { inTx } from "./testing/party-venue.js";
import {
  setupSetMenuSpecVenue,
  specBill,
  specDeps,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { readOrderRevision } from "./working-order-context.js";

let spec: SpecVenue;
useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
  },
});

it("writes a set menu's discount on its row and the dishes it covers, recorded on the row", async () => {
  const { venue } = spec;
  const bill = await specBill(spec, "fire");
  const row = bill.daily[0]!;
  await inTx(venue, async (tx) => {
    const reason = await reasonIdOf(tx, COMP_BILL_REASON);
    await holdDiscount(
      tx,
      {
        reasonId: { complaint: reason } as AdjustmentVenue["reasonId"],
        staffId: venue.operator.personId,
      },
      {
        workingOrderId: bill.tabId,
        setMenuId: spec.daily.menuId,
        setMenuName: "Daily menu",
        setMenuLineId: row,
      },
    );
  });
  const seen = await inTx(venue, async (tx) => {
    const shown = (await readBillDiscounts(tx, [bill.tabId])).get(bill.tabId)!;
    const before = decimalToCents((await priceStoredOrder(tx, bill.tabId)).total);
    const owedBefore = decimalToCents(await storedOrderTotal(tx, bill.tabId));
    await crystalliseBillDiscounts(tx, venue.cfg, bill.tabId, { asked: true });
    return {
      shown,
      owedBefore: before - owedBefore,
      owedAfter: before - decimalToCents(await storedOrderTotal(tx, bill.tabId)),
      fell: before - decimalToCents((await priceStoredOrder(tx, bill.tabId)).total),
      written: await tx
        .select({ lineId: adjustments.lineId, reduction: adjustments.reduction })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, bill.tabId)),
    };
  });
  expect(seen.shown.discounts[0]!.holds).toBe("yes");
  expect(seen.shown.takes).toBeGreaterThan(0);
  expect(seen.fell).toBe(seen.shown.takes);
  expect(seen.owedBefore).toBe(seen.shown.takes);
  expect(seen.owedAfter).toBe(seen.shown.takes);
  expect(seen.written).toEqual([{ lineId: row, reduction: seen.shown.takes }]);
});

it("records a set menu's discount the same whether given in the comp window or held through the store", async () => {
  const { venue } = spec;
  const applied = await specBill(spec, "fire");
  const held = await specBill(spec, "fire");
  const reason = await inTx(venue, (tx) => reasonIdOf(tx, COMP_BILL_REASON));
  const person = venue.operator.personId;
  await inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        orderId: applied.tabId,
        expectedEdit: await readBillEditState(tx, applied.tabId),
        expectedRevision: await readOrderRevision(tx, applied.tabId),
        lineId: applied.daily[0]!,
        reasonId: reason,
        note: null,
        operatorId: person,
        action: "discount_percent",
        percentBp: 1000,
        submissionId: randomUUID(),
        admission: specDeps(spec).admission,
      },
      venue.cfg.locale,
    ),
  );
  await crystallised(venue, applied.tabId);
  await inTx(venue, async (tx) => {
    await holdDiscount(
      tx,
      { reasonId: { complaint: reason } as AdjustmentVenue["reasonId"], staffId: person },
      {
        workingOrderId: held.tabId,
        setMenuId: spec.daily.menuId,
        setMenuName: "Daily menu",
        setMenuLineId: held.daily[0]!,
        reasonName: "Bill comped in a test",
      },
    );
    await crystalliseBillDiscounts(tx, venue.cfg, held.tabId, { asked: true });
  });
  // As a78bd505f3's applyAdjustment wrote it on this bill, read from a run of this case there.
  const asGiven = {
    lineName: "Daily menu",
    lineQuantity: 1000,
    lineListUnitPrice: 1400,
    creditedTo: person,
    reasonId: reason,
    reasonName: "Bill comped in a test",
    policySnapshot: {
      kind: "comp",
      actions: ["comp", "discount_percent"],
      maxPercentBp: null,
      maxAmount: null,
      maxBillComp: null,
      noteRequired: false,
    },
    action: "discount_percent",
    quantity: 1000,
    percentBp: 1000,
    beforeAmount: 1400,
    afterAmount: 1260,
    reduction: 140,
    nominalValue: 1400,
    requestedBy: person,
    approvedBy: null,
    note: null,
    stage: "served",
    byGuest: false,
    chargeKept: false,
    preparationStarted: null,
    refundHandoff: false,
    refundValue: null,
    reappliesAdjustmentId: null,
    sharedFromBillName: null,
    sharedFromPercentBp: null,
    line: 9,
    splits: [],
    lines: [{ lineId: 9, reduction: 140, quantity: 1000 }],
  };
  expect(await inTx(venue, (tx) => writtenAdjustments(tx, applied.tabId))).toEqual([asGiven]);
  expect(await inTx(venue, (tx) => writtenAdjustments(tx, held.tabId))).toEqual([asGiven]);
});
