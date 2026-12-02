import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import {
  createAdjustmentReason,
  insertPendingDiscount,
  policySnapshotOf,
  type AdjustmentReason,
} from "@waitron/adjustments";
import { workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { applyAdjustment, previewAdjustment, type AdjustmentAsk } from "./adjustments-apply.js";
import { takeBillPayment } from "./bill-payments.js";
import { removeHeldDiscount } from "./bill-discounts-api.js";
import { readBillEditState } from "./bill-editing.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { billDiscountReads } from "./testing/bill-discounts.js";
import { inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDishOf,
  specDeps,
  specRows,
  type SpecDish,
  type SpecExtra,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// A dish with a discount of its own stays out of its set menu (spec 6.7), and rejoins it when that
// discount is removed (plan A1621 PR 7c); a discount on its extra or a share of a bill's
// does not keep it out (D34, D8).
let spec: SpecVenue;
let venue: PartyVenue;
let ordinary: Record<SpecDish, string>;
let house: string;
let houseReason: AdjustmentReason;

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    houseReason = await inTx(venue, (tx) => createAdjustmentReason(tx, REASONS.house));
    house = houseReason.id;
  },
});

const { held, shown } = billDiscountReads(() => venue);

type Ordered = SpecDish | { dish: SpecDish; extras: SpecExtra[] };

type Bill = { partyId: string; tabId: string };

async function billOf(dishes: readonly Ordered[]): Promise<string> {
  const bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  await sendTo(bill, dishes);
  bills.set(bill.tabId, bill);
  return bill.tabId;
}

const bills = new Map<string, Bill>();

async function sendTo(bill: Bill, dishes: readonly Ordered[]) {
  const draft = await saveSetMenuDraft(
    venue,
    bill,
    ...dishes.map((ordered) =>
      typeof ordered === "string"
        ? { menuItemId: ordinary[ordered], quantity: "1" }
        : { menuItemId: ordinary[ordered.dish], quantity: "1", extras: ordered.extras },
    ),
  );
  await sendSpecDraft(spec, draft.partyId, draft.id, "hold");
}

/** Each row in line order: what it is, its price, and whether a set menu holds it. */
async function shape(billId: string) {
  return (await specRows(spec, billId)).map((row) => ({
    what: specDishOf(spec, row) ?? row.name,
    price: row.unitPriceGross,
    inSetMenu: row.setMenuLineId !== null,
  }));
}

/** Whether a set menu holds each Soup, in line order. */
async function soupsInSetMenus(billId: string) {
  return (await shape(billId))
    .filter(({ what }) => what === "Soup")
    .map(({ inSetMenu }) => inSetMenu);
}

async function lineOf(billId: string, what: string): Promise<string> {
  return (await specRows(spec, billId)).find((row) => (specDishOf(spec, row) ?? row.name) === what)!
    .id;
}

function give(
  billId: string,
  lineId: string | null,
  ask: Pick<AdjustmentAsk, "action" | "percentBp" | "replacesDiscountId">,
) {
  return inTx(venue, async (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        admission: testTradingAdmission(),
        orderId: billId,
        expectedEdit: await readBillEditState(tx, billId),
        submissionId: randomUUID(),
        expectedRevision: await readOrderRevision(tx, billId),
        lineId,
        reasonId: house,
        note: null,
        operatorId: venue.operator.personId,
        ...ask,
      },
      venue.cfg.locale,
    ),
  );
}

function remove(billId: string, discountId: string) {
  return inTx(venue, async (tx) =>
    removeHeldDiscount(
      tx,
      { attendance: undefined, clock: venue.clock },
      {
        orderId: billId,
        discountId,
        personId: venue.operator.personId,
        expectedRevision: await readOrderRevision(tx, billId),
        expectedEdit: await readBillEditState(tx, billId),
        approver: undefined,
      },
    ),
  );
}

const tenPercent = { action: "discount_percent", percentBp: 1000 } as const;

const daily = [
  { what: "Soup", price: 0, inSetMenu: true },
  { what: "Hake", price: 0, inSetMenu: true },
  { what: "Daily menu", price: 1400, inSetMenu: false },
];

it("keeps a Hake with 10% of its own out of the Daily, and puts it back when the 10% is removed", async () => {
  const billId = await billOf(["Soup", "Hake"]);
  expect(await shown(billId)).toBe("14.00");
  await give(billId, await lineOf(billId, "Hake"), tenPercent);
  expect(await shape(billId)).toEqual([
    { what: "Soup", price: 600, inSetMenu: false },
    { what: "Hake", price: 1600, inSetMenu: false },
  ]);
  expect(await shown(billId)).toBe("20.40");
  const [ten] = await held(billId);

  await remove(billId, ten!.id);

  expect(await held(billId)).toEqual([]);
  expect(await shape(billId)).toEqual(daily);
  expect(await shown(billId)).toBe("14.00");
});

it("puts the Hake back in the Daily when its 10% is removed from a bill placed unpaid, which stays placed", async () => {
  const billId = await billOf(["Soup", "Hake"]);
  await give(billId, await lineOf(billId, "Hake"), tenPercent);
  const [ten] = await held(billId);
  venue.db.run(sql`update working_orders set status = 'placed' where id = ${billId}`);

  await remove(billId, ten!.id);

  expect(await shape(billId)).toEqual(daily);
  expect(await shown(billId)).toBe("14.00");
  const [order] = await venue.db
    .select({ status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  expect(order!.status).toBe("placed");
});

it("keeps a Free Hake out of the Daily, charged a la carte, and puts it back when Free is removed", async () => {
  const billId = await billOf(["Soup", "Hake"]);
  await give(billId, await lineOf(billId, "Hake"), { action: "comp" });
  expect(await held(billId)).toMatchObject([{ action: "comp", origin: "given" }]);
  expect(await shape(billId)).toEqual([
    { what: "Soup", price: 600, inSetMenu: false },
    { what: "Hake", price: 1600, inSetMenu: false },
  ]);
  expect(await shown(billId)).toBe("6.00");
  const [comp] = await held(billId);

  await remove(billId, comp!.id);

  expect(await held(billId)).toEqual([]);
  expect(await shape(billId)).toEqual(daily);
  expect(await shown(billId)).toBe("14.00");
});

it("puts a Free Hake back in the Daily when Free is removed from a bill placed unpaid, which stays placed", async () => {
  const billId = await billOf(["Soup", "Hake"]);
  await give(billId, await lineOf(billId, "Hake"), { action: "comp" });
  const [comp] = await held(billId);
  venue.db.run(sql`update working_orders set status = 'placed' where id = ${billId}`);

  await remove(billId, comp!.id);

  expect(await shape(billId)).toEqual(daily);
  expect(await shown(billId)).toBe("14.00");
  const [order] = await venue.db
    .select({ status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
  expect(order!.status).toBe("placed");
});

it("puts the Hake back in the Daily when 10% off the whole bill replaces its own 10%, on an open bill and on one placed unpaid", async () => {
  for (const placed of [false, true]) {
    const billId = await billOf(["Soup", "Hake"]);
    await give(billId, await lineOf(billId, "Hake"), tenPercent);
    const [ten] = await held(billId);
    if (placed) venue.db.run(sql`update working_orders set status = 'placed' where id = ${billId}`);

    await give(billId, null, { ...tenPercent, replacesDiscountId: ten!.id });

    expect(await shape(billId)).toEqual(daily);
    expect(await held(billId)).toMatchObject([{ workingOrderId: billId, lineId: null }]);
    expect(await shown(billId)).toBe("12.60");
  }
});

it("previews 10% off the whole bill replacing the Hake's own 10% at the figures the apply leaves, the Hake back in the Daily", async () => {
  const billId = await billOf(["Soup", "Hake"]);
  await give(billId, await lineOf(billId, "Hake"), tenPercent);
  const [ten] = await held(billId);
  const ask = { ...tenPercent, replacesDiscountId: ten!.id };

  const preview = await inTx(venue, async (tx) =>
    previewAdjustment(
      tx,
      venue.cfg,
      {
        orderId: billId,
        expectedEdit: await readBillEditState(tx, billId),
        expectedRevision: await readOrderRevision(tx, billId),
        lineId: null,
        reasonId: house,
        note: null,
        operatorId: venue.operator.personId,
        ...ask,
      },
      venue.cfg.locale,
    ),
  );
  expect(await held(billId)).toMatchObject([{ id: ten!.id }]);
  await give(billId, null, ask);

  expect(preview.billTotal).toEqual({ before: "20.40", after: "12.60" });
  expect(preview.reduction).toBe("1.40");
  expect(await shown(billId)).toBe("12.60");
  expect(await shape(billId)).toEqual(daily);
});

it("puts a Soup whose Bread holds 10% off in the Daily a Hake sent later makes", async () => {
  const billId = await billOf(["Soup", "Hake", { dish: "Soup", extras: [spec.bread] }]);
  expect(await soupsInSetMenus(billId)).toEqual([true, false]);
  await give(billId, await lineOf(billId, "Bread"), tenPercent);

  await sendTo(bills.get(billId)!, ["Hake"]);

  expect(await soupsInSetMenus(billId)).toEqual([true, true]);
});

it("puts a Soup holding a share of another bill's discount in the Daily a Hake sent later makes", async () => {
  const billId = await billOf(["Soup"]);
  expect(await soupsInSetMenus(billId)).toEqual([false]);
  const soup = await lineOf(billId, "Soup");
  await inTx(venue, (tx) =>
    insertPendingDiscount(tx, {
      lineId: soup,
      action: "discount_amount",
      amount: 100,
      origin: "bill_share",
      sharedFromBillName: "Table 4",
      givenTogether: randomUUID(),
      position: 1,
      reasonId: house,
      reasonName: "House",
      policySnapshot: policySnapshotOf(houseReason, { maxBillComp: null }),
      requestedBy: venue.operator.personId,
      approvedBy: null,
      note: null,
      givenAt: new Date().toISOString(),
    }),
  );

  await sendTo(bills.get(billId)!, ["Hake"]);

  expect(await soupsInSetMenus(billId)).toEqual([true]);
});

/** Files a cash advance of `amount` on `billId`. */
async function fileAdvance(billId: string, amount: string) {
  await takeBillPayment(
    specDeps(spec),
    venue.cfg,
    billId,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      expectedEdit: await readBillEditState(venue.db, billId),
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
      ownReceipt: true,
    },
    venue.operator,
  );
}

// The Daily that taking the Hake's own 10% off puts it back in costs less than the €15.00 advance.
it("refuses replacing the Hake's own 10% when the regrouped bill would fall below a filed advance", async () => {
  const billId = await billOf(["Soup", "Hake"]);
  await give(billId, await lineOf(billId, "Hake"), tenPercent);
  const [ten] = await held(billId);
  await fileAdvance(billId, "15.00");

  await expect(
    give(billId, null, { ...tenPercent, replacesDiscountId: ten!.id }),
  ).rejects.toMatchObject({ code: "bill.below_advances" });

  expect(await shown(billId)).toBe("20.40");
  expect(await held(billId)).toMatchObject([{ id: ten!.id }]);
});

it("refuses removing the Hake's own 10% when the regrouped bill would fall below a filed advance", async () => {
  const billId = await billOf(["Soup", "Hake"]);
  await give(billId, await lineOf(billId, "Hake"), tenPercent);
  const [ten] = await held(billId);
  await fileAdvance(billId, "15.00");

  await expect(remove(billId, ten!.id)).rejects.toMatchObject({ code: "bill.below_advances" });

  expect(await shown(billId)).toBe("20.40");
  expect(await held(billId)).toMatchObject([{ id: ten!.id }]);
});

it("keeps a Soup in the Daily when its Bread is given Free, where Free on the Soup itself takes it out", async () => {
  const breadFree = await billOf([{ dish: "Soup", extras: [spec.bread] }, "Hake"]);
  const soupFree = await billOf([{ dish: "Soup", extras: [spec.bread] }, "Hake"]);
  expect(await soupsInSetMenus(breadFree)).toEqual([true]);

  await give(breadFree, await lineOf(breadFree, "Bread"), { action: "comp" });
  await give(soupFree, await lineOf(soupFree, "Soup"), { action: "comp" });

  expect(await held(breadFree)).toMatchObject([
    { lineId: await lineOf(breadFree, "Bread"), action: "comp", origin: "given" },
  ]);
  expect(await soupsInSetMenus(breadFree)).toEqual([true]);
  expect(await soupsInSetMenus(soupFree)).toEqual([false]);
});
