import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { beforeAll, expect, it, onTestFinished, vi } from "vitest";
import {
  activityLog,
  adjustments,
  billDiscounts,
  billPayments,
  personRoles,
  persons,
  sales,
  workingOrderLines,
} from "@waitron/db";
import type { TrustedClock } from "@waitron/fiscal";
import { hashPinAsync, readPersonAuthority } from "@waitron/identity";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  createExtraList,
  createProduct,
  setProductVariants,
  writeProductModifiers,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createAdjustmentReason, listAdjustmentReasons } from "@waitron/adjustments";
import { decimal, type ExtraSelection } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { closeReopenedBill } from "./bill-reopen-close.js";
import { crystalliseBillDiscounts } from "./bill-discounts-crystallise.js";
import { parseChangedDishDiscounts } from "./bill-discounts-rewrite.js";
import { readBillDiscounts } from "./bill-discounts-read.js";
import {
  billWith,
  inTx,
  PINS,
  provisionAdjustmentVenue,
  rowsOf,
  type AdjustmentVenue,
} from "./testing/adjustment-venue.js";
import { discountRowsHeldOn, holdDiscount } from "./testing/bill-discounts.js";
import { send } from "./testing/bill-venue.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { confineTo } from "./testing/session-holding.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { withoutRefundNeeds } from "./testing/refund-advice.js";
import { readOrderRevision } from "./working-order-context.js";
import { parkOrder } from "./working-order-open.js";
import { saveHeldOrderIn, updateHeldOrder } from "./working-order-held-write.js";
import type { UpdateHeldOrderRequest } from "./working-order-edit-state.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import "./errors.js";

let venue: AdjustmentVenue;
/** A Burger sold as a Large burger at 12.00, a Wide burger at 12.00 or a Half burger at 8.00, with
 * the Pizza's Olives, and with Sides holding Olives at 2.00, a stand-in for Chips. */
let burger: {
  offer: string;
  whole: string;
  wide: string;
  half: string;
  sides: string;
  counterZone: string;
  counterOffer: string;
};

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionAdjustmentVenue(db);
    burger = await inTx(venue, async (tx) => {
      const parent = await createProduct(tx, {
        categoryId: null,
        name: "Smash burger",
        pricingUnit: "each",
        unitPrice: "12.00",
      });
      const [whole, half, wide] = await setProductVariants(
        tx,
        parent.id,
        [
          ["Large burger", "12.00"],
          ["Half burger", "8.00"],
          ["Wide burger", "12.00"],
        ].map(([name, unitPrice]) => ({
          name: name!,
          customerName: null,
          kitchenName: null,
          image: null,
          unitPrice: unitPrice!,
          available: true,
        })),
        venue.cfg.locale,
      );
      const sides = await createExtraList(
        tx,
        {
          name: "Sides",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [{ productId: venue.olivesId, maxQuantity: 1, preselected: false, price: "2.00" }],
        },
        venue.cfg.locale,
      );
      await writeProductModifiers(tx, parent.id, [
        { kind: "extras", id: venue.pizzaExtras },
        { kind: "extras", id: sides.id },
      ]);
      const offers = await offerProducts(tx, { zone: "tables" });
      const counter = await offerProducts(tx, { zone: "counter" });
      return {
        offer: offers.offerFor(parent.id),
        whole: whole!.id,
        wide: wide!.id,
        half: half!.id,
        sides: sides.id,
        counterZone: counter.zoneId,
        counterOffer: counter.offerFor(parent.id),
      };
    });
  },
});

let giver: Parameters<typeof holdDiscount>[1];
beforeAll(() => {
  giver = { reasonId: venue.reasonId, staffId: venue.staffId };
});

const olives = (): ExtraSelection[] => [
  { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 1 }] },
];

/** A held bill of one Burger, with Olives when `withOlives`; answers the bill, the Burger's line
 * and its Olives' line. */
async function burgerBill(withOlives = false) {
  const { billId } = await billWith(
    { ...venue, item: (name) => (name === "Burger" ? burger.offer : venue.item(name)) },
    [{ name: "Burger", variantId: burger.whole, ...(withOlives ? { olives: 1 } : {}) }],
    { release: "hold" },
  );
  const rows = await rowsOf(venue, billId);
  return {
    billId,
    dishId: rows.find(({ parentLineId }) => parentLineId === null)!.id,
    olivesId: rows.find(({ parentLineId }) => parentLineId !== null)?.id,
  };
}

/** Saves `billId`'s basket as one Burger, at `variantId`, naming the stored `lineId`. */
async function saveAs(
  billId: string,
  lineId: string,
  variantId: string,
  more: Partial<UpdateHeldOrderRequest> & { extras?: ExtraSelection[]; quantity?: string } = {},
) {
  const { extras, quantity = "1", ...request } = more;
  return saveBasket(
    billId,
    [
      {
        workingOrderLineId: lineId,
        variantId,
        quantity,
        ...(extras === undefined ? {} : { extras }),
      },
    ],
    request,
  );
}

/** Saves `billId`'s basket as one Burger for each of `lines`, each naming a stored line. */
async function saveBasket(
  billId: string,
  lines: {
    workingOrderLineId: string;
    variantId: string;
    quantity?: string;
    extras?: ExtraSelection[];
  }[],
  request: Partial<UpdateHeldOrderRequest> = {},
) {
  return updateHeldOrder({ db: venue.db, admission: testTradingAdmission() }, venue.cfg, billId, {
    ...(await inTx(venue, async (tx) => ({
      expectedEdit: await readBillEditState(tx, billId),
      revision: await readOrderRevision(tx, billId),
    }))),
    operatorId: venue.staffId,
    lines: lines.map(({ quantity = "1", ...line }) => ({
      menuItemId: burger.offer,
      quantity,
      ...line,
    })),
    ...request,
  });
}

/** What `billId`'s held discounts take off it now. */
const takesOn = async (billId: string) =>
  (await inTx(venue, (tx) => readBillDiscounts(tx, [billId]))).get(billId)!.takes;

/** Each discount held on `billId`: its id, what it is and the name of the line it is on. */
async function heldOn(billId: string) {
  const rows = await inTx(venue, (tx) =>
    discountRowsHeldOn(tx, billId)
      .leftJoin(workingOrderLines, eq(workingOrderLines.id, billDiscounts.lineId))
      .orderBy(billDiscounts.givenAt),
  );
  return rows.map(({ bill_discounts: row, working_order_lines: line }) => ({
    id: row.id,
    action: row.action,
    percentBp: row.percentBp,
    amount: row.amount,
    lineId: row.lineId,
    on: line === null ? null : (line.variantName ?? line.name),
  }));
}

const dishLineOf = async (billId: string) =>
  (await rowsOf(venue, billId)).find(({ parentLineId }) => parentLineId === null)!;

it("moves a Burger's held 10% to the Half burger it is changed to, taking 10% of the new price", async () => {
  const { billId, dishId } = await burgerBill();
  const tenPercent = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: dishId }));

  await saveAs(billId, dishId, burger.half);

  const half = await dishLineOf(billId);
  expect(half.id).not.toBe(dishId);
  expect(await heldOn(billId)).toEqual([
    {
      id: tenPercent,
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      lineId: half.id,
      on: "Half burger",
    },
  ]);
  const worked = await inTx(venue, (tx) => readBillDiscounts(tx, [billId]));
  expect(worked.get(billId)).toMatchObject({
    takes: 80,
    discounts: [{ id: tenPercent, takes: 80, holds: "yes" }],
  });
});

const sides = (): ExtraSelection[] => [
  { listId: burger.sides, picks: [{ productId: venue.olivesId, quantity: 1 }] },
];

it("moves a Burger's held 10% to the Half burger it is changed to with its 2.00 side still on, taking 1.00 at the invoice", async () => {
  const { billId, dishId } = await burgerBill();
  await saveAs(billId, dishId, burger.whole, { extras: sides() });
  const tenPercent = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: dishId }));

  await saveAs(billId, dishId, burger.half, { extras: sides() });

  const rows = await rowsOf(venue, billId);
  const half = rows.find(({ parentLineId }) => parentLineId === null)!;
  expect(
    rows.map(({ name, parentLineId, lineTotal }) => ({
      name,
      onHalf: parentLineId === half.id,
      lineTotal,
    })),
  ).toEqual([
    { name: "Smash burger", onHalf: false, lineTotal: "8.00" },
    { name: "Olives", onHalf: true, lineTotal: "2.00" },
  ]);
  expect((await heldOn(billId)).map(({ id, lineId, on }) => ({ id, lineId, on }))).toEqual([
    { id: tenPercent, lineId: half.id, on: "Half burger" },
  ]);
  await inTx(venue, (tx) => crystalliseBillDiscounts(tx, venue.cfg, billId, { asked: true }));
  expect(
    await inTx(venue, (tx) =>
      tx
        .select({
          lineId: adjustments.lineId,
          action: adjustments.action,
          reduction: adjustments.reduction,
        })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, billId)),
    ),
  ).toEqual([{ lineId: half.id, action: "discount_percent", reduction: 100 }]);
  expect(await heldOn(billId)).toEqual([]);
});

it("moves a Burger's held Free to the Half burger it is changed to", async () => {
  const { billId, dishId } = await burgerBill();
  const free = await inTx(venue, (tx) =>
    holdDiscount(tx, giver, { lineId: dishId, action: "comp", percentBp: null }),
  );

  await saveAs(billId, dishId, burger.half);

  const half = await dishLineOf(billId);
  expect(await heldOn(billId)).toEqual([
    { id: free, action: "comp", percentBp: null, amount: null, lineId: half.id, on: "Half burger" },
  ]);
  expect((await inTx(venue, (tx) => readBillDiscounts(tx, [billId]))).get(billId)?.takes).toBe(800);
});

async function twoOffBurger() {
  const bill = await burgerBill();
  const twoOff = await inTx(venue, (tx) =>
    holdDiscount(tx, giver, {
      lineId: bill.dishId,
      action: "discount_amount",
      percentBp: null,
      amount: 200,
    }),
  );
  return { ...bill, twoOff };
}

it("refuses a save changing a Burger with 2.00 off to a Half burger until it says keep, edit or remove, changing nothing", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();
  const rowsBefore = await rowsOf(venue, billId);
  const heldBefore = await heldOn(billId);
  const revisionBefore = await inTx(venue, (tx) => readOrderRevision(tx, billId));

  await expect(saveAs(billId, dishId, burger.half)).rejects.toMatchObject({
    code: "adjustment.amount_on_changed_dish",
    params: {
      workingOrderId: billId,
      discounts: [
        {
          discountId: twoOff,
          amount: "2.00",
          from: { name: "Smash burger", variantName: "Large burger" },
          to: { name: "Smash burger", variantName: "Half burger" },
        },
      ],
    },
  });

  expect(await rowsOf(venue, billId)).toEqual(rowsBefore);
  expect(await heldOn(billId)).toEqual(heldBefore);
  expect(await inTx(venue, (tx) => readOrderRevision(tx, billId))).toBe(revisionBefore);
});

it("keeps a Burger's 2.00 off on the Half burger when the save says keep", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();

  await saveAs(billId, dishId, burger.half, {
    changedDishDiscounts: [{ discountId: twoOff, choice: "keep" }],
  });

  const half = await dishLineOf(billId);
  expect(await heldOn(billId)).toEqual([
    {
      id: twoOff,
      action: "discount_amount",
      percentBp: null,
      amount: 200,
      lineId: half.id,
      on: "Half burger",
    },
  ]);
  expect(await takesOn(billId)).toBe(200);
});

it("removes a Burger's 2.00 off when the save changing it to a Half burger says remove", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();

  await saveAs(billId, dishId, burger.half, {
    changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
  });

  expect((await dishLineOf(billId)).name).toBe("Smash burger");
  expect((await dishLineOf(billId)).id).not.toBe(dishId);
  expect(await heldOn(billId)).toEqual([]);
  expect(await takesOn(billId)).toBe(0);
});

/** Each `discount.removed` entry on `billId`. */
const removedEntries = (billId: string) =>
  inTx(venue, (tx) =>
    tx
      .select({ personId: activityLog.personId, data: activityLog.data })
      .from(activityLog)
      .where(and(eq(activityLog.kind, "discount.removed"), eq(activityLog.subjectId, billId))),
  );

it("records discount.removed when the save changing a Burger with 2.00 off says remove, and when it lowers it to 1.50, but not for keep", async () => {
  const removed = await twoOffBurger();
  const lowered = await twoOffBurger();
  const kept = await twoOffBurger();

  await saveAs(removed.billId, removed.dishId, burger.half, {
    changedDishDiscounts: [{ discountId: removed.twoOff, choice: "remove" }],
  });
  await saveAs(lowered.billId, lowered.dishId, burger.half, {
    changedDishDiscounts: [{ discountId: lowered.twoOff, choice: "edit", cents: 150 }],
  });
  await saveAs(kept.billId, kept.dishId, burger.half, {
    changedDishDiscounts: [{ discountId: kept.twoOff, choice: "keep" }],
  });

  const entry = (discountId: string, left: string | null) => ({
    personId: venue.staffId,
    data: {
      discountId,
      on: { kind: "dish", targetName: "Smash burger (Large burger)" },
      action: "discount_amount",
      percentBp: null,
      amount: "2.00",
      left,
      approvedBy: null,
    },
  });
  expect(await removedEntries(removed.billId)).toEqual([entry(removed.twoOff, null)]);
  expect(await removedEntries(lowered.billId)).toEqual([entry(lowered.twoOff, "1.50")]);
  expect(await removedEntries(kept.billId)).toEqual([]);
});

it("stamps the discount.removed entry of a save that removes a changed Burger's 2.00 off with the trading clock's time", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();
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

  await updateHeldOrder(
    { db: venue.db, admission: testTradingAdmission() },
    venue.cfg,
    billId,
    {
      ...(await inTx(venue, async (tx) => ({
        expectedEdit: await readBillEditState(tx, billId),
        revision: await readOrderRevision(tx, billId),
      }))),
      operatorId: venue.staffId,
      lines: [
        {
          workingOrderLineId: dishId,
          menuItemId: burger.offer,
          variantId: burger.half,
          quantity: "1",
        },
      ],
      changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
    },
    undefined,
    { clock, recorder: async () => {} },
  );

  const entries = await inTx(venue, (tx) =>
    tx
      .select({ at: activityLog.at })
      .from(activityLog)
      .where(and(eq(activityLog.kind, "discount.removed"), eq(activityLog.subjectId, billId))),
  );
  expect(entries).toEqual([{ at: instant }]);
});

it("records no discount.removed for an edit that keeps a changed Burger's 2.00 off at 2.00", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();

  await saveAs(billId, dishId, burger.half, {
    changedDishDiscounts: [{ discountId: twoOff, choice: "edit", cents: 200 }],
  });

  expect(await removedEntries(billId)).toEqual([]);
});

it("takes 1.50 off the Half burger a Burger with 2.00 off is changed to when the save edits it to 1.50", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();

  await saveAs(billId, dishId, burger.half, {
    changedDishDiscounts: [{ discountId: twoOff, choice: "edit", cents: 150 }],
  });

  const half = await dishLineOf(billId);
  expect(await heldOn(billId)).toEqual([
    {
      id: twoOff,
      action: "discount_amount",
      percentBp: null,
      amount: 150,
      lineId: half.id,
      on: "Half burger",
    },
  ]);
  await inTx(venue, (tx) => crystalliseBillDiscounts(tx, venue.cfg, billId, { asked: true }));
  expect(
    await inTx(venue, (tx) =>
      tx
        .select({ lineId: adjustments.lineId, reduction: adjustments.reduction })
        .from(adjustments)
        .where(eq(adjustments.workingOrderId, billId)),
    ),
  ).toEqual([{ lineId: half.id, reduction: 150 }]);
});

it("refuses an edit raising a changed Burger's 2.00 off to 2.01 as more than the discount, answering 409 and changing nothing", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();
  const rowsBefore = await rowsOf(venue, billId);
  const heldBefore = await heldOn(billId);
  const refusal = {
    code: "adjustment.exceeds_amount",
    params: { requested: "2.01", available: "2.00" },
  };

  await expect(
    saveAs(billId, dishId, burger.half, {
      changedDishDiscounts: [{ discountId: twoOff, choice: "edit", cents: 201 }],
    }),
  ).rejects.toMatchObject(refusal);
  expect(
    await putOlivesOnLine(billId, {
      changedDishDiscounts: [{ discountId: twoOff, choice: "edit", amount: "2.01" }],
    }),
  ).toMatchObject({ status: 409, json: refusal });

  expect(await rowsOf(venue, billId)).toEqual(rowsBefore);
  expect(await heldOn(billId)).toEqual(heldBefore);
});

it("asks about every unanswered 2.00 off before refusing another's edit to 2.01 as more than the discount, changing nothing", async () => {
  const { billId } = await billWith(
    { ...venue, item: (name) => (name === "Burger" ? burger.offer : venue.item(name)) },
    [{ name: "Burger", variantId: burger.whole, quantity: "2" }],
    { release: "hold" },
  );
  const [first, second] = (await rowsOf(venue, billId)).filter(
    ({ parentLineId }) => parentLineId === null,
  );
  const twoOffOn = (lineId: string) =>
    inTx(venue, (tx) =>
      holdDiscount(tx, giver, { lineId, action: "discount_amount", percentBp: null, amount: 200 }),
    );
  const onFirst = await twoOffOn(first!.id);
  const onSecond = await twoOffOn(second!.id);
  const rowsBefore = await rowsOf(venue, billId);
  const heldBefore = await heldOn(billId);
  const revisionBefore = await inTx(venue, (tx) => readOrderRevision(tx, billId));

  await expect(
    saveBasket(
      billId,
      [
        { workingOrderLineId: first!.id, variantId: burger.half },
        { workingOrderLineId: second!.id, variantId: burger.half },
      ],
      { changedDishDiscounts: [{ discountId: onFirst, choice: "edit", cents: 201 }] },
    ),
  ).rejects.toMatchObject({
    code: "adjustment.amount_on_changed_dish",
    params: { workingOrderId: billId, discounts: [{ discountId: onSecond, amount: "2.00" }] },
  });

  expect(await rowsOf(venue, billId)).toEqual(rowsBefore);
  expect(await heldOn(billId)).toEqual(heldBefore);
  expect(await inTx(venue, (tx) => readOrderRevision(tx, billId))).toBe(revisionBefore);
});

it("moves a Burger's 2.00 off to the Wide burger at the same price it is changed to, asking nothing", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();

  await saveAs(billId, dishId, burger.wide);

  const wide = await dishLineOf(billId);
  expect(wide.id).not.toBe(dishId);
  expect(
    (await heldOn(billId)).map(({ id, amount, lineId, on }) => ({ id, amount, lineId, on })),
  ).toEqual([{ id: twoOff, amount: 200, lineId: wide.id, on: "Wide burger" }]);
  expect(await takesOn(billId)).toBe(200);
});

it("refuses a save adding Olives to a Burger with 2.00 off until it says keep or remove, then keeps or removes the 2.00", async () => {
  const large = { name: "Smash burger", variantName: "Large burger" };
  for (const choice of ["keep", "remove"] as const) {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);

    await expect(saveAs(billId, dishId, burger.whole, { extras: olives() })).rejects.toMatchObject({
      code: "adjustment.amount_on_changed_dish",
      params: {
        workingOrderId: billId,
        discounts: [{ discountId: twoOff, amount: "2.00", from: large, to: large }],
      },
    });
    expect(await heldOn(billId)).toEqual(heldBefore);

    await saveAs(billId, dishId, burger.whole, {
      extras: olives(),
      changedDishDiscounts: [{ discountId: twoOff, choice }],
    });

    expect((await rowsOf(venue, billId)).map(({ name }) => name)).toEqual([
      "Smash burger",
      "Olives",
    ]);
    expect((await heldOn(billId)).map(({ id, lineId }) => ({ id, lineId }))).toEqual(
      choice === "keep" ? [{ id: twoOff, lineId: dishId }] : [],
    );
    expect(await takesOn(billId), choice).toBe(choice === "keep" ? 200 : 0);
  }
});

it("keeps a Burger's 10% without asking when a save adds Olives to it", async () => {
  const { billId, dishId } = await burgerBill();
  const tenPercent = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: dishId }));

  await saveAs(billId, dishId, burger.whole, { extras: olives() });

  expect((await heldOn(billId)).map(({ id, lineId }) => ({ id, lineId }))).toEqual([
    { id: tenPercent, lineId: dishId },
  ]);
});

/** A held bill of two Burger portions holding one 2.00 off given together, 1.50 on the first and
 * 0.50 on the second; answers the bill, the two dish lines, the rows and the id the till names the
 * discount by, its first row's. */
async function twoPortionsTwoOff() {
  const { billId } = await billWith(
    { ...venue, item: (name) => (name === "Burger" ? burger.offer : venue.item(name)) },
    [{ name: "Burger", variantId: burger.whole, quantity: "2" }],
    { release: "hold" },
  );
  const [first, second] = (await rowsOf(venue, billId)).filter(
    ({ parentLineId }) => parentLineId === null,
  );
  const givenTogether = randomUUID();
  const amountOn = (lineId: string, amount: number) =>
    inTx(venue, (tx) =>
      holdDiscount(tx, giver, {
        lineId,
        action: "discount_amount",
        percentBp: null,
        amount,
        givenTogether,
      }),
    );
  const onFirst = await amountOn(first!.id, 150);
  const onSecond = await amountOn(second!.id, 50);
  return {
    billId,
    first: first!.id,
    second: second!.id,
    onFirst,
    onSecond,
    discountId: [onFirst, onSecond].sort()[0]!,
  };
}

/** Saves `billId`'s two portions, the first still a Large burger and the second at `variantId`. */
function saveTwo(
  billId: string,
  first: string,
  second: string,
  variantId: string,
  more: Partial<UpdateHeldOrderRequest> = {},
) {
  return saveBasket(
    billId,
    [
      { workingOrderLineId: first, variantId: burger.whole },
      { workingOrderLineId: second, variantId },
    ],
    more,
  );
}

it("asks once about a 2.00 off given together over two Burger portions when one is changed, and removes both its rows", async () => {
  const { billId, first, second, discountId } = await twoPortionsTwoOff();

  await expect(saveTwo(billId, first, second, burger.half)).rejects.toMatchObject({
    code: "adjustment.amount_on_changed_dish",
    params: {
      workingOrderId: billId,
      discounts: [
        {
          discountId,
          amount: "2.00",
          from: { name: "Smash burger", variantName: "Large burger" },
          to: { name: "Smash burger", variantName: "Half burger" },
        },
      ],
    },
  });

  await saveTwo(billId, first, second, burger.half, {
    changedDishDiscounts: [{ discountId, choice: "remove" }],
  });

  expect(await heldOn(billId)).toEqual([]);
  expect(await takesOn(billId)).toBe(0);
});

it("keeps a 2.00 off given together off a reopened bill once removed with one Burger's change", async () => {
  const { billId, first, second } = await twoPortionsTwoOff();
  await inTx(venue, (tx) => holdDiscount(tx, giver, { workingOrderId: billId, position: 9 }));
  const deps = { ...venue, admission: testTradingAdmission() };
  await printOrderForTest(deps, venue.cfg, billId, venue.staffId);
  const reopen = async () => {
    const answer = await send(
      venue.app,
      venue.cookie.manager,
      "POST",
      `/api/working-orders/${billId}/reopen`,
      { expectedRevision: await inTx(venue, (tx) => readOrderRevision(tx, billId)) },
    );
    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  };
  const total = () => inTx(venue, (tx) => storedOrderTotal(tx, billId));
  await reopen();
  expect(await total()).toBe("19.80");
  const held = (await heldOn(billId)).filter(({ amount }) => amount !== null);
  await saveTwo(billId, first, second, burger.half, {
    changedDishDiscounts: [{ discountId: held.map(({ id }) => id).sort()[0]!, choice: "remove" }],
  });
  expect(await total()).toBe("18.00");
  await inTx(venue, (tx) =>
    closeReopenedBill(tx, deps, venue.cfg, billId, "printed", { personId: venue.staffId }),
  );
  await reopen();
  expect(await heldOn(billId)).toMatchObject([{ percentBp: 1000 }]);
  expect(await total()).toBe("18.00");
});

it("shares an edited 1.00 over the two Burger portions of a 2.00 off given together by what each held, following the changed one", async () => {
  const { billId, first, second, onFirst, onSecond, discountId } = await twoPortionsTwoOff();

  await saveTwo(billId, first, second, burger.half, {
    changedDishDiscounts: [{ discountId, choice: "edit", cents: 100 }],
  });

  const half = (await rowsOf(venue, billId)).find(
    ({ parentLineId, id }) => parentLineId === null && id !== first,
  )!;
  expect(half.id).not.toBe(second);
  expect(
    (await heldOn(billId))
      .map(({ id, amount, lineId }) => ({ id, amount, lineId }))
      .sort((a, b) => b.amount! - a.amount!),
  ).toEqual([
    { id: onFirst, amount: 75, lineId: first },
    { id: onSecond, amount: 25, lineId: half.id },
  ]);
  expect(await takesOn(billId)).toBe(100);
});

it("moves a changed Burger's share of a whole-bill amount to the Half burger without asking, whatever the save answers", async () => {
  for (const changedDishDiscounts of [
    undefined,
    (id: string) => [{ discountId: id, choice: "remove" as const }],
  ]) {
    const { billId, dishId } = await burgerBill();
    const share = await inTx(venue, (tx) =>
      holdDiscount(tx, giver, {
        lineId: dishId,
        action: "discount_amount",
        percentBp: null,
        amount: 200,
        origin: "bill_share",
        sharedFromBillName: "Table 4",
      }),
    );

    await saveAs(billId, dishId, burger.half, {
      ...(changedDishDiscounts === undefined
        ? {}
        : { changedDishDiscounts: changedDishDiscounts(share) }),
    });

    const half = await dishLineOf(billId);
    expect(half.id).not.toBe(dishId);
    expect(await heldOn(billId)).toEqual([
      {
        id: share,
        action: "discount_amount",
        percentBp: null,
        amount: 200,
        lineId: half.id,
        on: "Half burger",
      },
    ]);
  }
});

it("moves a Free on a changed Burger's Olives to the Half burger's Olives", async () => {
  const { billId, dishId, olivesId } = await burgerBill(true);
  const free = await inTx(venue, (tx) =>
    holdDiscount(tx, giver, { lineId: olivesId!, action: "comp", percentBp: null }),
  );

  await saveAs(billId, dishId, burger.half, { extras: olives() });

  const rows = await rowsOf(venue, billId);
  const newOlives = rows.find(({ parentLineId }) => parentLineId !== null)!;
  expect(newOlives.id).not.toBe(olivesId);
  expect(newOlives.parentLineId).toBe(rows.find(({ parentLineId }) => parentLineId === null)!.id);
  expect(await heldOn(billId)).toEqual([
    { id: free, action: "comp", percentBp: null, amount: null, lineId: newOlives.id, on: "Olives" },
  ]);
});

it("lets a Free on a changed Burger's Olives go when the Half burger has no Olives", async () => {
  const { billId, dishId, olivesId } = await burgerBill(true);
  await inTx(venue, (tx) =>
    holdDiscount(tx, giver, { lineId: olivesId!, action: "comp", percentBp: null }),
  );

  await saveAs(billId, dishId, burger.half, { extras: [] });

  expect((await rowsOf(venue, billId)).map(({ name }) => name)).toEqual(["Smash burger"]);
  expect(await heldOn(billId)).toEqual([]);
});

it("leaves a Burger's 2.00 off and its Olives' Free as they were when the save changes nothing", async () => {
  const { billId, dishId, olivesId } = await burgerBill(true);
  await inTx(venue, (tx) =>
    holdDiscount(tx, giver, {
      lineId: dishId,
      action: "discount_amount",
      percentBp: null,
      amount: 200,
    }),
  );
  await inTx(venue, (tx) =>
    holdDiscount(tx, giver, { lineId: olivesId!, action: "comp", percentBp: null }),
  );
  const heldBefore = await heldOn(billId);

  await saveAs(billId, dishId, burger.whole, { extras: olives(), label: "Window" });

  expect((await dishLineOf(billId)).id).toBe(dishId);
  expect(await heldOn(billId)).toEqual(heldBefore);
});

it("ignores an answer naming a discount no changed dish holds", async () => {
  const { billId, dishId } = await burgerBill();
  const tenPercent = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: dishId }));

  await saveAs(billId, dishId, burger.half, {
    changedDishDiscounts: [{ discountId: tenPercent, choice: "remove" }],
  });

  expect((await heldOn(billId)).map(({ id }) => id)).toEqual([tenPercent]);
});

it("reads the answers from a request body: absent is none, and anything but a list of discount ids and keep, remove or edit to an amount is refused", () => {
  const id = "0a1b2c3d-0000-4000-8000-000000000001";
  const other = "0a1b2c3d-0000-4000-8000-000000000002";
  expect(parseChangedDishDiscounts(undefined)).toBeUndefined();
  expect(parseChangedDishDiscounts([])).toEqual([]);
  expect(
    parseChangedDishDiscounts([
      { discountId: other, choice: "edit", amount: "1.5" },
      { discountId: id, choice: "remove" },
      { discountId: id, choice: "remove" },
    ]),
  ).toEqual([
    { discountId: id, choice: "remove" },
    { discountId: other, choice: "edit", cents: 150 },
  ]);
  expect(
    parseChangedDishDiscounts([
      { discountId: id, choice: "edit", amount: "1.50" },
      { discountId: id, choice: "edit", amount: "1.5" },
    ]),
  ).toEqual([{ discountId: id, choice: "edit", cents: 150 }]);
  for (const value of [
    null,
    "keep",
    {},
    [null],
    [{ discountId: id }],
    [{ discountId: id, keep: true }],
    [{ discountId: id, choice: "yes" }],
    [{ discountId: "not-an-id", choice: "keep" }],
    [{ discountId: 7, choice: "keep" }],
    [{ discountId: id, choice: "keep", amount: "1.00" }],
    [{ discountId: id, choice: "remove", amount: "1.00" }],
    [{ discountId: id, choice: "edit" }],
    [{ discountId: id, choice: "edit", amount: 1.5 }],
    [{ discountId: id, choice: "edit", amount: "0" }],
    [{ discountId: id, choice: "edit", amount: "0.00" }],
    [{ discountId: id, choice: "edit", amount: "-1.00" }],
    [{ discountId: id, choice: "edit", amount: "1.505" }],
    [{ discountId: id, choice: "edit", amount: "1.500" }],
    [{ discountId: id, choice: "edit", amount: "01.50" }],
    [{ discountId: id, choice: "edit", amount: "one" }],
    [{ discountId: id, choice: "edit", amount: "" }],
    [
      { discountId: id, choice: "keep" },
      { discountId: id, choice: "remove" },
    ],
    [
      { discountId: id, choice: "edit", amount: "1.00" },
      { discountId: id, choice: "edit", amount: "1.50" },
    ],
  ]) {
    expect(() => parseChangedDishDiscounts(value), JSON.stringify(value)).toThrow(
      expect.objectContaining({
        code: "management.request_invalid",
        params: { field: "changedDishDiscounts" },
      }),
    );
  }
});

const twoOlives = (): ExtraSelection[] => [
  { listId: venue.pizzaExtras, picks: [{ productId: venue.olivesId, quantity: 2 }] },
];

it("moves a Free on a Burger's Olives to the Olives row its count changed from 1 to 2 writes, taking that row's whole price", async () => {
  const { billId, dishId, olivesId } = await burgerBill(true);
  const free = await inTx(venue, (tx) =>
    holdDiscount(tx, giver, { lineId: olivesId!, action: "comp", percentBp: null }),
  );

  await saveAs(billId, dishId, burger.whole, { extras: twoOlives() });

  const rows = await rowsOf(venue, billId);
  const newOlives = rows.find(({ parentLineId }) => parentLineId === dishId)!;
  expect(newOlives.id).not.toBe(olivesId);
  expect(newOlives.lineTotal).toBe("3.00");
  expect(await heldOn(billId)).toEqual([
    { id: free, action: "comp", percentBp: null, amount: null, lineId: newOlives.id, on: "Olives" },
  ]);
  expect((await inTx(venue, (tx) => readBillDiscounts(tx, [billId]))).get(billId)).toMatchObject({
    takes: 300,
    discounts: [{ id: free, takes: 300, holds: "yes" }],
  });
});

it("lets a Free on a Burger's Olives go with the Olives a save removes, keeping the Burger's own 10%", async () => {
  const { billId, dishId, olivesId } = await burgerBill(true);
  const tenPercent = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: dishId }));
  await inTx(venue, (tx) =>
    holdDiscount(tx, giver, { lineId: olivesId!, action: "comp", percentBp: null }),
  );

  await saveAs(billId, dishId, burger.whole, { extras: [] });

  expect((await rowsOf(venue, billId)).map(({ name }) => name)).toEqual(["Smash burger"]);
  expect(await heldOn(billId)).toEqual([
    {
      id: tenPercent,
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      lineId: dishId,
      on: "Large burger",
    },
  ]);
});

it("puts a Burger added to one holding 10% of its own on a line of its own, at the list price and holding nothing", async () => {
  const { billId, dishId } = await burgerBill();
  const tenPercent = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: dishId }));

  await saveAs(billId, dishId, burger.whole, { quantity: "2" });

  const dishes = (await rowsOf(venue, billId)).filter(({ parentLineId }) => parentLineId === null);
  expect(
    dishes.map(({ id, quantity, unitPriceGross, listUnitPriceGross }) => ({
      id,
      quantity,
      unitPriceGross,
      listUnitPriceGross,
    })),
  ).toEqual([
    { id: dishId, quantity: "1.000", unitPriceGross: "12.00", listUnitPriceGross: null },
    {
      id: expect.not.stringMatching(dishId),
      quantity: "1.000",
      unitPriceGross: "12.00",
      listUnitPriceGross: null,
    },
  ]);
  expect(await heldOn(billId)).toEqual([
    {
      id: tenPercent,
      action: "discount_percent",
      percentBp: 1000,
      amount: null,
      lineId: dishId,
      on: "Large burger",
    },
  ]);
});

it("puts Ham weighed onto a line holding 10% of its own on a line of its own, at the list price and holding nothing", async () => {
  const { billId } = await billWith(venue, [{ name: "Ham", quantity: "0.200" }], {
    release: "hold",
  });
  const [ham] = await rowsOf(venue, billId);
  const tenPercent = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: ham!.id }));

  await updateHeldOrder({ db: venue.db, admission: testTradingAdmission() }, venue.cfg, billId, {
    ...(await inTx(venue, async (tx) => ({
      expectedEdit: await readBillEditState(tx, billId),
      revision: await readOrderRevision(tx, billId),
    }))),
    operatorId: venue.staffId,
    lines: [{ workingOrderLineId: ham!.id, menuItemId: venue.item("Ham"), quantity: "0.300" }],
  });

  const rows = await rowsOf(venue, billId);
  expect(
    rows.map(({ id, quantity, unitPriceGross, listUnitPriceGross }) => ({
      id,
      quantity,
      unitPriceGross,
      listUnitPriceGross,
    })),
  ).toEqual([
    { id: ham!.id, quantity: "0.200", unitPriceGross: "24.00", listUnitPriceGross: null },
    {
      id: expect.not.stringMatching(ham!.id),
      quantity: "0.100",
      unitPriceGross: "24.00",
      listUnitPriceGross: null,
    },
  ]);
  expect((await heldOn(billId)).map(({ id, lineId }) => ({ id, lineId }))).toEqual([
    { id: tenPercent, lineId: ham!.id },
  ]);
});

it("rewrites the Olives of a Burger holding nothing as before when their count changes, with no discount appearing", async () => {
  const { billId, dishId, olivesId } = await burgerBill(true);

  await saveAs(billId, dishId, burger.whole, { extras: twoOlives() });

  const rows = await rowsOf(venue, billId);
  expect(
    rows.map(({ id, name, parentLineId, quantity, lineTotal }) => ({
      id,
      name,
      parentLineId,
      quantity,
      lineTotal,
    })),
  ).toEqual([
    { id: dishId, name: "Smash burger", parentLineId: null, quantity: "1.000", lineTotal: "12.00" },
    {
      id: expect.not.stringMatching(olivesId!),
      name: "Olives",
      parentLineId: dishId,
      quantity: "2.000",
      lineTotal: "3.00",
    },
  ]);
  expect(await heldOn(billId)).toEqual([]);
});

/** PUTs `billId`'s basket as one Half burger, naming the stored `lineId`, through the till's route. */
async function putHalf(billId: string, lineId: string, more: Record<string, unknown>) {
  return send(venue.app, venue.cookie.staff, "PUT", `/api/working-orders/${billId}`, {
    ...(await inTx(venue, async (tx) => ({
      expectedEdit: await readBillEditState(tx, billId),
      revision: await readOrderRevision(tx, billId),
    }))),
    lines: [
      {
        workingOrderLineId: lineId,
        menuItemId: burger.offer,
        variantId: burger.half,
        quantity: "1",
      },
    ],
    dining: "eat_in",
    ...more,
  });
}

it("takes the till's answer to keep a changed Burger's 2.00 off through the held-order save route", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();

  expect(
    await putHalf(billId, dishId, {
      changedDishDiscounts: [{ discountId: twoOff, choice: "keep" }],
    }),
  ).toMatchObject({ status: 200 });

  expect(await heldOn(billId)).toMatchObject([{ id: twoOff, amount: 200, on: "Half burger" }]);
});

it("refuses a held-order save route request whose answers are not a list, changing nothing", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();
  const heldBefore = await heldOn(billId);

  expect(await putHalf(billId, dishId, { changedDishDiscounts: { [twoOff]: true } })).toEqual({
    status: 400,
    json: expect.objectContaining({
      code: "management.request_invalid",
      params: { field: "changedDishDiscounts" },
    }),
  });

  expect((await dishLineOf(billId)).id).toBe(dishId);
  expect(await heldOn(billId)).toEqual(heldBefore);
});

/** A counter order of one Large burger holding 2.00 off, and 1.00 off as well when `oneOff`, and
 * the body of the till's payment route paying it in cash as one Half burger. */
async function payCounterAsHalf(oneOff = false) {
  const billId = randomUUID();
  await parkOrder({ db: venue.db }, venue.cfg, {
    id: billId,
    lines: [{ menuItemId: burger.counterOffer, variantId: burger.whole, quantity: "1" }],
    zoneId: burger.counterZone,
    operatorId: venue.staffId,
  });
  const dishId = (await dishLineOf(billId)).id;
  const twoOff = await inTx(venue, (tx) =>
    holdDiscount(tx, giver, {
      lineId: dishId,
      action: "discount_amount",
      percentBp: null,
      amount: 200,
    }),
  );
  const also = !oneOff
    ? undefined
    : await inTx(venue, (tx) =>
        holdDiscount(tx, giver, {
          lineId: dishId,
          action: "discount_amount",
          percentBp: null,
          amount: 100,
          position: 2,
        }),
      );
  const body = {
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "10.00",
    applied: "0.00",
    dining: "eat_in",
    basket: {
      revision: await inTx(venue, (tx) => readOrderRevision(tx, billId)),
      zoneId: burger.counterZone,
      lines: [
        {
          workingOrderLineId: dishId,
          menuItemId: burger.counterOffer,
          variantId: burger.half,
          quantity: "1",
        },
      ],
    },
  };
  return { billId, twoOff, oneOff: also, body };
}

const postPayment = (billId: string, body: unknown) =>
  send(venue.app, venue.cookie.staff, "POST", `/api/working-orders/${billId}/payments`, body);

it("pays a counter basket changing a Burger with 2.00 off to a Half burger when it says keep, the 2.00 off the Half burger", async () => {
  const { billId, twoOff, body } = await payCounterAsHalf();
  body.basket = {
    ...body.basket,
    changedDishDiscounts: [{ discountId: twoOff, choice: "keep" }],
  } as typeof body.basket;

  const paid = await postPayment(billId, body);

  expect(paid, JSON.stringify(paid.json)).toMatchObject({
    status: 200,
    json: { outcome: "received" },
  });
  expect((await rowsOf(venue, billId)).map(({ name, lineTotal }) => ({ name, lineTotal }))).toEqual(
    [{ name: "Smash burger", lineTotal: "6.00" }],
  );
  expect(
    await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
    ),
  ).toEqual([{ total: 600 }]);
});

it("refuses a counter basket changing a Burger with 2.00 off to a Half burger with no answer, before any payment is written", async () => {
  const { billId, twoOff, body } = await payCounterAsHalf();

  const refused = await postPayment(billId, body);

  expect(refused).toMatchObject({
    status: 409,
    json: {
      code: "adjustment.amount_on_changed_dish",
      params: { workingOrderId: billId, discounts: [{ discountId: twoOff, amount: "2.00" }] },
    },
  });
  expect(
    await inTx(venue, (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
    ),
  ).toEqual([]);
  expect((await heldOn(billId)).map(({ id, on }) => ({ id, on }))).toEqual([
    { id: twoOff, on: "Large burger" },
  ]);
});

it("pays a counter basket changing a Burger with 2.00 off to a Half burger when it edits the amount to 1.50, and answers its retry as the same payment whichever order it lists its answers in and however it spells the amount", async () => {
  const { billId, twoOff, oneOff, body } = await payCounterAsHalf(true);
  const answers = [
    { discountId: twoOff, choice: "edit", amount: "1.50" },
    { discountId: oneOff!, choice: "remove" },
  ];
  const paying = (changedDishDiscounts: typeof answers) => ({
    ...body,
    basket: { ...body.basket, changedDishDiscounts },
  });

  const paid = await postPayment(billId, paying(answers));
  const again = await postPayment(billId, paying(answers));
  const reordered = await postPayment(billId, paying([...answers].reverse()));
  const respelled = await postPayment(
    billId,
    paying([{ ...answers[0]!, amount: "1.5" }, answers[1]!]),
  );

  expect(paid, JSON.stringify(paid.json)).toMatchObject({
    status: 200,
    json: { outcome: "received" },
  });
  expect(again).toEqual(withoutRefundNeeds(paid));
  expect(reordered).toEqual(withoutRefundNeeds(paid));
  expect(respelled).toEqual(withoutRefundNeeds(paid));
  expect(
    await inTx(venue, (tx) =>
      tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
    ),
  ).toHaveLength(1);
  expect(
    await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
    ),
  ).toEqual([{ total: 650 }]);
});

/** PUTs Olives onto `billId`'s one dish through the till's single-dish edit route. */
async function putOlivesOnLine(billId: string, more: Record<string, unknown> = {}) {
  const line = await dishLineOf(billId);
  return send(
    venue.app,
    venue.cookie.staff,
    "PUT",
    `/api/working-orders/${billId}/lines/${line.lineNo}`,
    {
      ...(await inTx(venue, async (tx) => ({
        expectedEdit: await readBillEditState(tx, billId),
        revision: await readOrderRevision(tx, billId),
      }))),
      extras: olives(),
      portionLineNos: [],
      ...more,
    },
  );
}

it("asks through the single-dish edit route about a Burger's 2.00 off when it gains Olives, and takes keep, edit or remove as the answer", async () => {
  for (const [answer, held] of [
    [{ choice: "keep" }, [{ amount: 200 }]],
    [{ choice: "edit", amount: "1.50" }, [{ amount: 150 }]],
    [{ choice: "remove" }, []],
  ] as const) {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);

    expect(await putOlivesOnLine(billId)).toMatchObject({
      status: 409,
      json: {
        code: "adjustment.amount_on_changed_dish",
        params: { discounts: [{ discountId: twoOff, amount: "2.00" }] },
      },
    });
    expect(await heldOn(billId)).toEqual(heldBefore);
    expect((await rowsOf(venue, billId)).map(({ name }) => name)).toEqual(["Smash burger"]);

    const answered = await putOlivesOnLine(billId, {
      changedDishDiscounts: [{ discountId: twoOff, ...answer }],
    });

    expect(answered, JSON.stringify(answered.json)).toMatchObject({ status: 200 });
    expect((await rowsOf(venue, billId)).map(({ name }) => name)).toEqual([
      "Smash burger",
      "Olives",
    ]);
    expect(await heldOn(billId)).toMatchObject(
      held.map((row) => ({ id: twoOff, lineId: dishId, ...row })),
    );
  }
});

it("asks about only the rows of a 2.00 off given together that a save keeps, when it changes one Burger portion and removes the other, and keeps or edits exactly what it quoted", async () => {
  for (const firstRowGoes of [false, true]) {
    for (const answer of [{ choice: "keep" }, { choice: "edit", cents: 25 }] as const) {
      const { billId, first, second, onFirst, onSecond, discountId } = await twoPortionsTwoOff();
      const rowOn = new Map([
        [first, { id: onFirst, amount: 150 }],
        [second, { id: onSecond, amount: 50 }],
      ]);
      const firstRowLine = discountId === onFirst ? first : second;
      const kept = firstRowGoes ? (firstRowLine === first ? second : first) : firstRowLine;
      const quoted = rowOn.get(kept)!;

      await expect(saveAs(billId, kept, burger.half)).rejects.toMatchObject({
        code: "adjustment.amount_on_changed_dish",
        params: {
          discounts: [{ discountId: quoted.id, amount: (quoted.amount / 100).toFixed(2) }],
        },
      });
      if (firstRowGoes) {
        await expect(
          saveAs(billId, kept, burger.half, {
            changedDishDiscounts: [{ discountId, ...answer }],
          }),
        ).rejects.toMatchObject({ code: "adjustment.amount_on_changed_dish" });
      }

      await saveAs(billId, kept, burger.half, {
        changedDishDiscounts: [{ discountId: quoted.id, ...answer }],
      });

      const half = await dishLineOf(billId);
      expect(await heldOn(billId)).toMatchObject([
        { id: quoted.id, lineId: half.id, amount: answer.choice === "keep" ? quoted.amount : 25 },
      ]);
      expect(await takesOn(billId)).toBe(answer.choice === "keep" ? quoted.amount : 25);
    }
  }
});

/** A held bill of `quantity` kg of a weighed Cheese sold as First cheese at 24.00/kg, with a
 * Second cheese at `secondPrice`, holding `discount` on its line; answers the bill, the cheese's
 * line, the held row and a save of it as `quantity` kg of the Second cheese. */
async function weighedCheese(
  quantity: string,
  secondPrice: string,
  discount: Partial<Parameters<typeof holdDiscount>[2]>,
) {
  const suffix = randomUUID().slice(0, 8);
  const cheese = await inTx(venue, async (tx) => {
    const parent = await createProduct(tx, {
      categoryId: null,
      name: `Cheese ${suffix}`,
      pricingUnit: "weight",
      unitPrice: "24.00",
    });
    const [first, second] = await setProductVariants(
      tx,
      parent.id,
      [
        ["First cheese", "24.00"],
        ["Second cheese", secondPrice],
      ].map(([name, unitPrice]) => ({
        name: `${name} ${suffix}`,
        customerName: null,
        kitchenName: null,
        image: null,
        unitPrice: unitPrice!,
        available: true,
      })),
      venue.cfg.locale,
    );
    const offers = await offerProducts(tx, { zone: "tables" });
    return { offer: offers.offerFor(parent.id), first: first!.id, second: second!.id };
  });
  const { billId } = await billWith(
    { ...venue, item: () => cheese.offer },
    [{ name: "Cheese", variantId: cheese.first, quantity }],
    { release: "hold" },
  );
  const dishId = (await dishLineOf(billId)).id;
  const held = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: dishId, ...discount }));
  const saveAsSecond = async (
    weight: string,
    request: Partial<UpdateHeldOrderRequest> = {},
  ): Promise<unknown> =>
    updateHeldOrder({ db: venue.db, admission: testTradingAdmission() }, venue.cfg, billId, {
      ...(await inTx(venue, async (tx) => ({
        expectedEdit: await readBillEditState(tx, billId),
        revision: await readOrderRevision(tx, billId),
      }))),
      operatorId: venue.staffId,
      lines: [
        {
          workingOrderLineId: dishId,
          menuItemId: cheese.offer,
          variantId: cheese.second,
          quantity: weight,
        },
      ],
      ...request,
    });
  return { billId, dishId, held, saveAsSecond };
}

const oneOff = { action: "discount_amount", percentBp: null, amount: 100 } as const;

it("moves 1.00 off 200 g of a weighed cheese to 199 g of another cheese at the same price per kg without asking, though their totals round apart", async () => {
  const { billId, held, saveAsSecond } = await weighedCheese("0.200", "24.00", oneOff);

  await saveAsSecond("0.199");

  const second = await dishLineOf(billId);
  expect(second.quantity).toBe("0.199");
  expect(await heldOn(billId)).toMatchObject([{ id: held, amount: 100, lineId: second.id }]);
});

it("asks about 0.01 off 1 g of a weighed cheese changed to a cheese at 23.00 rather than 24.00 a kg, though both totals round to 0.02", async () => {
  const { billId, held, saveAsSecond } = await weighedCheese("0.001", "23.00", {
    ...oneOff,
    amount: 1,
  });

  await expect(saveAsSecond("0.001")).rejects.toMatchObject({
    code: "adjustment.amount_on_changed_dish",
    params: { discounts: [{ discountId: held, amount: "0.01" }] },
  });
  expect(await heldOn(billId)).toMatchObject([{ id: held, on: expect.stringMatching(/^First/) }]);
});

it("asks about a Burger's 2.00 off when a save changes the count of one of its two extras and leaves the other", async () => {
  const { billId, dishId, twoOff } = await twoOffBurger();
  await saveAs(billId, dishId, burger.whole, {
    extras: [...olives(), ...sides()],
    changedDishDiscounts: [{ discountId: twoOff, choice: "keep" }],
  });

  await expect(
    saveAs(billId, dishId, burger.whole, { extras: [...twoOlives(), ...sides()] }),
  ).rejects.toMatchObject({
    code: "adjustment.amount_on_changed_dish",
    params: { discounts: [{ discountId: twoOff, amount: "2.00" }] },
  });
  await saveAs(billId, dishId, burger.whole, { extras: [...olives(), ...sides()] });
  expect(await heldOn(billId)).toMatchObject([{ id: twoOff, amount: 200, lineId: dishId }]);
});

it("moves a 2.00 off given together over two Burger portions without asking when one portion is changed to the Wide burger at the same price", async () => {
  const { billId, first, second, onFirst, onSecond } = await twoPortionsTwoOff();

  await saveTwo(billId, first, second, burger.wide);

  const wide = (await rowsOf(venue, billId)).find(
    ({ parentLineId, id }) => parentLineId === null && id !== first,
  )!;
  expect(
    (await heldOn(billId))
      .map(({ id, amount, lineId }) => ({ id, amount, lineId }))
      .sort((a, b) => b.amount! - a.amount!),
  ).toEqual([
    { id: onFirst, amount: 150, lineId: first },
    { id: onSecond, amount: 50, lineId: wide.id },
  ]);
});

const tenPercentOff = { action: "discount_percent", percentBp: 1000, amount: null } as const;

it("moves 10% off 200 g of a weighed cheese changed to 300 g of another at the same price onto 200 g of it, the added 100 g on a line of its own holding nothing", async () => {
  const { billId, held, saveAsSecond } = await weighedCheese("0.200", "24.00", tenPercentOff);

  await saveAsSecond("0.300");

  const rows = await rowsOf(venue, billId);
  expect(rows.map(({ quantity, lineTotal }) => ({ quantity, lineTotal }))).toEqual([
    { quantity: "0.200", lineTotal: "4.80" },
    { quantity: "0.100", lineTotal: "2.40" },
  ]);
  expect(await heldOn(billId)).toMatchObject([{ id: held, lineId: rows[0]!.id }]);
  expect(await takesOn(billId)).toBe(48);
});

it("moves 10% off a Burger changed to two Half burgers onto one of them, the other holding nothing", async () => {
  const { billId, dishId } = await burgerBill();
  const tenPercent = await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: dishId }));

  await saveAs(billId, dishId, burger.half, { quantity: "2" });

  const halves = await rowsOf(venue, billId);
  expect(halves.map(({ quantity, lineTotal }) => ({ quantity, lineTotal }))).toEqual([
    { quantity: "1.000", lineTotal: "8.00" },
    { quantity: "1.000", lineTotal: "8.00" },
  ]);
  expect((await heldOn(billId)).map(({ id, lineId }) => ({ id, lineId }))).toEqual([
    { id: tenPercent, lineId: halves[0]!.id },
  ]);
  expect(await takesOn(billId)).toBe(80);
});

it("leaves a weighed cheese's 10% and 1.00 off on it when a save changes it to less of another cheese at the same price, the 10% taking off the smaller line", async () => {
  const percent = await weighedCheese("0.200", "24.00", tenPercentOff);
  await percent.saveAsSecond("0.150");
  const percentLine = await dishLineOf(percent.billId);
  expect(percentLine.quantity).toBe("0.150");
  expect(await heldOn(percent.billId)).toMatchObject([
    { id: percent.held, lineId: percentLine.id },
  ]);
  expect(await takesOn(percent.billId)).toBe(36);

  const amount = await weighedCheese("0.200", "24.00", oneOff);
  await amount.saveAsSecond("0.150");
  const amountLine = await dishLineOf(amount.billId);
  expect(await heldOn(amount.billId)).toMatchObject([
    { id: amount.held, lineId: amountLine.id, amount: 100 },
  ]);
  expect(await takesOn(amount.billId)).toBe(100);
});

it("moves 10% off each of two Burger portions changed to three Half burgers onto two of them, the third holding nothing", async () => {
  const { billId } = await billWith(
    { ...venue, item: (name) => (name === "Burger" ? burger.offer : venue.item(name)) },
    [{ name: "Burger", variantId: burger.whole, quantity: "2" }],
    { release: "hold" },
  );
  const [first, second] = await rowsOf(venue, billId);
  const givenTogether = randomUUID();
  const held = [];
  for (const { id } of [first!, second!])
    held.push(await inTx(venue, (tx) => holdDiscount(tx, giver, { lineId: id, givenTogether })));

  await saveBasket(billId, [
    { workingOrderLineId: first!.id, variantId: burger.half },
    { workingOrderLineId: second!.id, variantId: burger.half, quantity: "2" },
  ]);

  const halves = await rowsOf(venue, billId);
  expect(halves.map(({ lineTotal }) => lineTotal)).toEqual(["8.00", "8.00", "8.00"]);
  const on = (await heldOn(billId)).map(({ lineId }) => lineId);
  expect(new Set(on).size).toBe(2);
  expect(on.every((lineId) => halves.some(({ id }) => id === lineId))).toBe(true);
  expect(await takesOn(billId)).toBe(160);
});

/** Runs `run` while the venue's staff member holds every permission they hold now but
 * `adjustment.apply`, giving them their roles back after. */
async function withoutApply<T>(run: () => Promise<T>): Promise<T> {
  const held = await venue.db
    .select()
    .from(personRoles)
    .where(eq(personRoles.personId, venue.staffId));
  const { permissions } = await readPersonAuthority(venue.db, venue.staffId);
  await confineTo(
    venue.db,
    venue.staffId,
    [...permissions].filter((permission) => permission !== "adjustment.apply"),
  );
  try {
    return await run();
  } finally {
    await inTx(venue, async (tx) => {
      await tx.delete(personRoles).where(eq(personRoles.personId, venue.staffId));
      await tx.insert(personRoles).values(held);
    });
  }
}

const notPermitted = {
  code: "authorization.not_permitted",
  params: { permission: "adjustment.apply" },
};

it("refuses a save's Remove or Edit of a changed Burger's 2.00 off from someone who may not give discounts, changing nothing, and takes their Keep", async () => {
  await withoutApply(async () => {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);
    for (const answer of [{ choice: "remove" }, { choice: "edit", cents: 150 }] as const) {
      await expect(
        saveAs(billId, dishId, burger.half, {
          changedDishDiscounts: [{ discountId: twoOff, ...answer }],
        }),
      ).rejects.toMatchObject(notPermitted);
      expect((await dishLineOf(billId)).id).toBe(dishId);
      expect(await heldOn(billId)).toEqual(heldBefore);
    }

    await saveAs(billId, dishId, burger.half, {
      changedDishDiscounts: [{ discountId: twoOff, choice: "keep" }],
    });
    expect(await heldOn(billId)).toMatchObject([{ id: twoOff, amount: 200, on: "Half burger" }]);
  });
});

it("refuses a save's Edit raising a changed Burger's 2.00 off to 2.01 from someone who may not give discounts as not permitted, not as too much, changing nothing", async () => {
  await withoutApply(async () => {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const rowsBefore = await rowsOf(venue, billId);
    const heldBefore = await heldOn(billId);
    const revisionBefore = await inTx(venue, (tx) => readOrderRevision(tx, billId));

    await expect(
      saveAs(billId, dishId, burger.half, {
        changedDishDiscounts: [{ discountId: twoOff, choice: "edit", cents: 201 }],
      }),
    ).rejects.toMatchObject(notPermitted);

    expect(await rowsOf(venue, billId)).toEqual(rowsBefore);
    expect(await heldOn(billId)).toEqual(heldBefore);
    expect(await inTx(venue, (tx) => readOrderRevision(tx, billId))).toBe(revisionBefore);
  });
});

it("refuses the single-dish edit route's Remove of a Burger's 2.00 off from someone who may not give discounts, and takes their Keep", async () => {
  await withoutApply(async () => {
    const { billId, twoOff } = await twoOffBurger();

    expect(
      await putOlivesOnLine(billId, {
        changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
      }),
    ).toMatchObject({ status: 403, json: notPermitted });
    expect((await rowsOf(venue, billId)).map(({ name }) => name)).toEqual(["Smash burger"]);

    expect(
      await putOlivesOnLine(billId, {
        changedDishDiscounts: [{ discountId: twoOff, choice: "keep" }],
      }),
    ).toMatchObject({ status: 200 });
    expect(await heldOn(billId)).toMatchObject([{ id: twoOff, amount: 200 }]);
  });
});

it("refuses a counter payment's Edit of a changed Burger's 2.00 off from someone who may not give discounts, before any payment is written, and takes their Keep", async () => {
  await withoutApply(async () => {
    const { billId, twoOff, body } = await payCounterAsHalf();
    const paying = (answer: Record<string, string>) => ({
      ...body,
      submissionId: randomUUID(),
      basket: { ...body.basket, changedDishDiscounts: [{ discountId: twoOff, ...answer }] },
    });

    expect(await postPayment(billId, paying({ choice: "edit", amount: "1.50" }))).toMatchObject({
      status: 403,
      json: notPermitted,
    });
    expect(
      await inTx(venue, (tx) =>
        tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
      ),
    ).toEqual([]);
    expect(await heldOn(billId)).toMatchObject([{ id: twoOff, amount: 200, on: "Large burger" }]);

    const paid = await postPayment(billId, paying({ choice: "keep" }));
    expect(paid, JSON.stringify(paid.json)).toMatchObject({
      status: 200,
      json: { outcome: "received" },
    });
  });
});

/** The SQL of every statement a save of `billId` sends: its first dish keeps its variant and has its
 * Olives raised from 1 to 2, and its second is changed to a Half burger. */
async function statementsOfSave(billId: string): Promise<string[]> {
  const dishes = (await rowsOf(venue, billId)).filter(({ parentLineId }) => parentLineId === null);
  return inTx(venue, async (tx) => {
    const request: UpdateHeldOrderRequest = {
      expectedEdit: await readBillEditState(tx, billId),
      revision: await readOrderRevision(tx, billId),
      operatorId: venue.staffId,
      lines: [
        {
          menuItemId: burger.offer,
          workingOrderLineId: dishes[0]!.id,
          variantId: burger.whole,
          quantity: "1",
          extras: twoOlives(),
        },
        {
          menuItemId: burger.offer,
          workingOrderLineId: dishes[1]!.id,
          variantId: burger.half,
          quantity: "1",
        },
      ],
    };
    const session = (
      tx as unknown as { session: { prepareQuery: (query: { sql: string }) => unknown } }
    ).session;
    const prepared = vi.spyOn(session, "prepareQuery");
    try {
      await saveHeldOrderIn(tx, venue.cfg, billId, request);
      return prepared.mock.calls.map(([query]) => query.sql);
    } finally {
      prepared.mockRestore();
    }
  });
}

/** The statement that reads dishes' prices, `readDishPrices`'s among them. */
const PRICES_READ =
  'select "id", "parent_line_id", "product_id", "extra_list_id", "name", "variant_name", "quantity", "price_quantity", "unit_price_gross" from "working_order_lines"';

it("sends no held-discount read but the basket's own when a save changes extras and a variant on a bill holding no discount", async () => {
  const burgers = [
    { name: "Burger", variantId: burger.whole, olives: 1 },
    { name: "Burger", variantId: burger.whole },
  ];
  const item = (name: string) => (name === "Burger" ? burger.offer : venue.item(name));
  const bare = await billWith({ ...venue, item }, burgers, { release: "hold" });
  const held = await billWith({ ...venue, item }, burgers, { release: "hold" });
  const [first, olives, second] = await rowsOf(venue, held.billId);
  await inTx(venue, async (tx) => {
    await holdDiscount(tx, giver, { lineId: first!.id });
    await holdDiscount(tx, giver, { lineId: olives!.id, action: "comp", percentBp: null });
    await holdDiscount(tx, giver, { lineId: second!.id });
  });

  const none = await statementsOfSave(bare.billId);
  const some = await statementsOfSave(held.billId);

  const discountReads = (sent: string[]) => sent.filter((sql) => sql.includes('"bill_discounts"'));
  expect(discountReads(none)).toEqual([expect.stringContaining('"line_service_cancellations"')]);
  expect(none.filter((sql) => sql.startsWith(PRICES_READ))).toEqual([]);
  expect(discountReads(some).length).toBeGreaterThan(3);
  expect(some.filter((sql) => sql.startsWith(PRICES_READ)).length).toBeGreaterThan(0);
});

/** 50% off the whole of `billId` under a reason allowing 6.00; answers the discount and reason. */
async function halfTheBill(billId: string) {
  const small = await inTx(venue, async (tx) => {
    const [existing] = (await listAdjustmentReasons(tx)).filter(
      ({ name }) => name === "Small complaint",
    );
    if (existing !== undefined) return existing.id;
    return (
      await createAdjustmentReason(tx, {
        name: "Small complaint",
        names: { en: "Small complaint" },
        kind: "comp",
        actions: ["discount_percent", "discount_amount"],
        maxPercentBp: null,
        maxAmount: decimal("6.00"),
        noteRequired: false,
      })
    ).id;
  });
  const half = await inTx(venue, (tx) =>
    holdDiscount(
      tx,
      { reasonId: { complaint: small }, staffId: venue.staffId },
      { workingOrderId: billId, percentBp: 5000, position: 2 },
    ),
  );
  return { half, small };
}

/** A Burger at 12.00 with 2.00 off it, and 50% off the whole bill under a reason allowing 6.00,
 * which takes 5.00 of the 10.00 left. */
async function twoOffBurgerAndHalfTheBill() {
  const bill = await twoOffBurger();
  return { ...bill, ...(await halfTheBill(bill.billId)) };
}

it("refuses staff's save adding a 2.00 side to a Burger whose 2.00 off it removes or lowers to 1.00, which would take the bill's 50% to 7.00 or 6.50, past its 6.00 limit, changing nothing, and takes their Keep", async () => {
  const { billId, dishId, twoOff, half, small } = await twoOffBurgerAndHalfTheBill();
  const heldBefore = await heldOn(billId);
  const pastLimit = (takes: string, over: string) => ({
    code: "adjustment.approval_required",
    params: { approval: "limit", discounts: [{ discountId: half, reasonId: small, takes, over }] },
  });

  await expect(
    saveAs(billId, dishId, burger.whole, {
      extras: sides(),
      changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
    }),
  ).rejects.toMatchObject(pastLimit("7.00", "1.00"));
  await expect(
    saveAs(billId, dishId, burger.whole, {
      extras: sides(),
      changedDishDiscounts: [{ discountId: twoOff, choice: "edit", cents: 100 }],
    }),
  ).rejects.toMatchObject(pastLimit("6.50", "0.50"));
  expect(await heldOn(billId)).toEqual(heldBefore);
  expect(await removedEntries(billId)).toEqual([]);

  await saveAs(billId, dishId, burger.whole, {
    extras: sides(),
    changedDishDiscounts: [{ discountId: twoOff, choice: "keep" }],
  });

  expect(await takesOn(billId)).toBe(800);
});

it("takes a manager's save removing a changed Burger's 2.00 off though the bill's 50% then takes 7.00, past its 6.00 limit", async () => {
  const { billId, dishId, twoOff, half } = await twoOffBurgerAndHalfTheBill();

  await saveAs(billId, dishId, burger.whole, {
    extras: sides(),
    changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
    operatorId: venue.managerId,
  });

  expect((await heldOn(billId)).map(({ id }) => id)).toEqual([half]);
  expect(await takesOn(billId)).toBe(700);
});

/** A discount approver's refusal: a wrong PIN, or someone who may not approve discounts. */
const notApproved = {
  code: "authorization.not_permitted",
  params: { permission: "adjustment.approve" },
};

const managerSignsIn = (pin: string = PINS.manager) => ({
  discountApprover: { personId: venue.managerId, pin },
});

/** PUTs `billId`'s basket as one Burger, `line`, through the till's held-order save route. */
async function putBurger(
  billId: string,
  line: { workingOrderLineId: string; variantId: string; extras?: ExtraSelection[] },
  more: Record<string, unknown>,
) {
  return send(venue.app, venue.cookie.staff, "PUT", `/api/working-orders/${billId}`, {
    ...(await inTx(venue, async (tx) => ({
      expectedEdit: await readBillEditState(tx, billId),
      revision: await readOrderRevision(tx, billId),
    }))),
    lines: [{ menuItemId: burger.offer, quantity: "1", ...line }],
    dining: "eat_in",
    ...more,
  });
}

it("takes the held-order save route's Remove of a changed Burger's 2.00 off from someone who may not give discounts once a manager signs in, and refuses the manager's wrong PIN changing nothing", async () => {
  await withoutApply(async () => {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);
    const removing = { changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }] };

    expect(await putHalf(billId, dishId, removing)).toMatchObject({
      status: 403,
      json: notPermitted,
    });
    expect(await putHalf(billId, dishId, { ...removing, ...managerSignsIn("0000") })).toMatchObject(
      { status: 403, json: notApproved },
    );
    expect((await dishLineOf(billId)).id).toBe(dishId);
    expect(await heldOn(billId)).toEqual(heldBefore);

    const saved = await putHalf(billId, dishId, { ...removing, ...managerSignsIn() });

    expect(saved, JSON.stringify(saved.json)).toMatchObject({ status: 200 });
    expect(await heldOn(billId)).toEqual([]);
    expect(await removedEntries(billId)).toMatchObject([
      { personId: venue.staffId, data: { discountId: twoOff, approvedBy: venue.managerId } },
    ]);
  });
});

it("takes the held-order save route's Remove of a changed Burger's 2.00 off that takes the bill's 50% past its 6.00 limit once a manager signs in", async () => {
  const { billId, dishId, twoOff, half } = await twoOffBurgerAndHalfTheBill();
  const line = { workingOrderLineId: dishId, variantId: burger.whole, extras: sides() };
  const removing = { changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }] };

  expect(await putBurger(billId, line, removing)).toMatchObject({
    status: 403,
    json: { code: "adjustment.approval_required" },
  });

  const saved = await putBurger(billId, line, { ...removing, ...managerSignsIn() });

  expect(saved, JSON.stringify(saved.json)).toMatchObject({ status: 200 });
  expect((await heldOn(billId)).map(({ id }) => id)).toEqual([half]);
  expect(await takesOn(billId)).toBe(700);
  expect(await removedEntries(billId)).toMatchObject([
    { data: { discountId: twoOff, approvedBy: venue.managerId } },
  ]);
});

it("takes the single-dish edit route's Remove of a Burger's 2.00 off from someone who may not give discounts once a manager signs in, and refuses the manager's wrong PIN changing nothing", async () => {
  await withoutApply(async () => {
    const { billId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);
    const removing = { changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }] };

    expect(await putOlivesOnLine(billId, removing)).toMatchObject({
      status: 403,
      json: notPermitted,
    });
    expect(await putOlivesOnLine(billId, { ...removing, ...managerSignsIn("0000") })).toMatchObject(
      { status: 403, json: notApproved },
    );
    expect((await rowsOf(venue, billId)).map(({ name }) => name)).toEqual(["Smash burger"]);
    expect(await heldOn(billId)).toEqual(heldBefore);

    const saved = await putOlivesOnLine(billId, { ...removing, ...managerSignsIn() });

    expect(saved, JSON.stringify(saved.json)).toMatchObject({ status: 200 });
    expect(await heldOn(billId)).toEqual([]);
  });
});

it("takes the single-dish edit route's Remove of a Burger's 2.00 off that takes the bill's 50% past its 6.00 limit once a manager signs in", async () => {
  const { billId, twoOff, half } = await twoOffBurgerAndHalfTheBill();
  const removing = {
    extras: sides(),
    changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
  };

  expect(await putOlivesOnLine(billId, removing)).toMatchObject({
    status: 403,
    json: { code: "adjustment.approval_required" },
  });

  const saved = await putOlivesOnLine(billId, { ...removing, ...managerSignsIn() });

  expect(saved, JSON.stringify(saved.json)).toMatchObject({ status: 200 });
  expect((await heldOn(billId)).map(({ id }) => id)).toEqual([half]);
  expect(await takesOn(billId)).toBe(700);
});

it("pays a counter basket whose Edit of a changed Burger's 2.00 off comes from someone who may not give discounts once a manager signs in, and refuses the manager's wrong PIN before any payment is written", async () => {
  await withoutApply(async () => {
    const { billId, twoOff, body } = await payCounterAsHalf();
    const paying = (more: Record<string, unknown> = {}) => ({
      ...body,
      submissionId: randomUUID(),
      basket: {
        ...body.basket,
        changedDishDiscounts: [{ discountId: twoOff, choice: "edit", amount: "1.50" }],
        ...more,
      },
    });

    expect(await postPayment(billId, paying())).toMatchObject({ status: 403, json: notPermitted });
    expect(await postPayment(billId, paying(managerSignsIn("0000")))).toMatchObject({
      status: 403,
      json: notApproved,
    });
    expect(
      await inTx(venue, (tx) =>
        tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
      ),
    ).toEqual([]);
    expect(await heldOn(billId)).toMatchObject([{ id: twoOff, amount: 200, on: "Large burger" }]);

    const paid = await postPayment(billId, paying(managerSignsIn()));

    expect(paid, JSON.stringify(paid.json)).toMatchObject({
      status: 200,
      json: { outcome: "received" },
    });
    expect(
      await inTx(venue, (tx) =>
        tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
      ),
    ).toEqual([{ total: 650 }]);
  });
});

it("pays a counter basket whose Remove of a changed Burger's 2.00 off takes the bill's 50% past its 6.00 limit once a manager signs in", async () => {
  const { billId, twoOff, body } = await payCounterAsHalf();
  await halfTheBill(billId);
  const paying = (more: Record<string, unknown> = {}) => ({
    ...body,
    submissionId: randomUUID(),
    basket: {
      ...body.basket,
      lines: [{ ...body.basket.lines[0]!, variantId: burger.whole, extras: sides() }],
      changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
      ...more,
    },
  });

  expect(await postPayment(billId, paying())).toMatchObject({
    status: 403,
    json: { code: "adjustment.approval_required" },
  });

  const paid = await postPayment(billId, paying(managerSignsIn()));

  expect(paid, JSON.stringify(paid.json)).toMatchObject({
    status: 200,
    json: { outcome: "received" },
  });
  expect(
    await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
    ),
  ).toEqual([{ total: 700 }]);
});

const paymentsOf = (billId: string) =>
  inTx(venue, (tx) =>
    tx.select().from(billPayments).where(eq(billPayments.workingOrderId, billId)),
  );

/** `payCounterAsHalf`'s body, its Edit lowering the 2.00 off to 1.50, with `more` in its basket. */
function lowering(
  counter: Awaited<ReturnType<typeof payCounterAsHalf>>,
  more: Record<string, unknown> = {},
) {
  return {
    ...counter.body,
    basket: {
      ...counter.body.basket,
      changedDishDiscounts: [{ discountId: counter.twoOff, choice: "edit", amount: "1.50" }],
      ...more,
    },
  };
}

it("refuses a discount approver that is null, text or a list as a bad request, and one with no usable id or PIN as not approved, on the held-order save route and the counter payment, changing nothing", async () => {
  await withoutApply(async () => {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);
    const removing = { changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }] };
    const badRequest = {
      status: 400,
      json: expect.objectContaining({
        code: "management.request_invalid",
        params: { field: "discountApprover" },
      }),
    };
    for (const discountApprover of [null, PINS.manager, []]) {
      expect(
        await putHalf(billId, dishId, { ...removing, discountApprover }),
        JSON.stringify(discountApprover),
      ).toEqual(badRequest);
    }
    for (const discountApprover of [
      {},
      { personId: "x", pin: PINS.manager },
      { personId: venue.managerId },
    ]) {
      expect(
        await putHalf(billId, dishId, { ...removing, discountApprover }),
        JSON.stringify(discountApprover),
      ).toMatchObject({ status: 403, json: notApproved });
    }
    expect((await dishLineOf(billId)).id).toBe(dishId);
    expect(await heldOn(billId)).toEqual(heldBefore);

    const counter = await payCounterAsHalf();
    const fresh = (discountApprover: unknown) => ({
      ...lowering(counter, { discountApprover }),
      submissionId: randomUUID(),
    });
    expect(await postPayment(counter.billId, fresh(null))).toEqual(badRequest);
    expect(
      await postPayment(counter.billId, fresh({ personId: "x", pin: PINS.manager })),
    ).toMatchObject({ status: 403, json: notApproved });
    expect(await paymentsOf(counter.billId)).toEqual([]);
  });
});

it("refuses a discount approver who may not approve discounts on the held-order save route and the counter payment, changing nothing", async () => {
  await withoutApply(async () => {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);
    const staffApproves = { discountApprover: { personId: venue.staffId, pin: PINS.staff } };

    expect(
      await putHalf(billId, dishId, {
        changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
        ...staffApproves,
      }),
    ).toMatchObject({ status: 403, json: notApproved });
    expect((await dishLineOf(billId)).id).toBe(dishId);
    expect(await heldOn(billId)).toEqual(heldBefore);

    const counter = await payCounterAsHalf();
    expect(
      await postPayment(counter.billId, {
        ...lowering(counter, staffApproves),
        submissionId: randomUUID(),
      }),
    ).toMatchObject({ status: 403, json: notApproved });
    expect(await paymentsOf(counter.billId)).toEqual([]);
  });
});

it("refuses a save whose approver may not approve discounts as it would without one, though the PIN check passed them", async () => {
  await withoutApply(async () => {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);

    await expect(
      saveAs(billId, dishId, burger.half, {
        changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
        discountApproverId: venue.staffId,
      }),
    ).rejects.toMatchObject(notPermitted);
    expect(await heldOn(billId)).toEqual(heldBefore);
  });
});

it("refuses a wrong discount approver's PIN as not approved, not as a wrong PIN, when the same save carries a late dish's manager PIN", async () => {
  await withoutApply(async () => {
    const { billId, dishId, twoOff } = await twoOffBurger();
    const heldBefore = await heldOn(billId);

    expect(
      await putHalf(billId, dishId, {
        changedDishDiscounts: [{ discountId: twoOff, choice: "remove" }],
        lateSend: {
          menuIds: [randomUUID()],
          override: { personId: venue.managerId, pin: PINS.manager },
        },
        ...managerSignsIn("0000"),
      }),
    ).toMatchObject({ status: 403, json: notApproved });
    expect(await heldOn(billId)).toEqual(heldBefore);
  });
});

it("answers a recorded counter payment's retry as the same payment after its approver's PIN changes or without its approver, and asks a new payment for the new PIN", async () => {
  const setManagerPin = async (pin: string) => {
    const pinHash = await hashPinAsync(pin);
    await inTx(venue, (tx) =>
      tx.update(persons).set({ pinHash }).where(eq(persons.id, venue.managerId)),
    );
  };
  await withoutApply(async () => {
    const counter = await payCounterAsHalf();
    const paying = lowering(counter, managerSignsIn());
    const paid = await postPayment(counter.billId, paying);
    expect(paid, JSON.stringify(paid.json)).toMatchObject({
      status: 200,
      json: { outcome: "received" },
    });
    await setManagerPin("8294");
    try {
      expect(await postPayment(counter.billId, paying)).toEqual(withoutRefundNeeds(paid));
      expect(await postPayment(counter.billId, lowering(counter))).toEqual(
        withoutRefundNeeds(paid),
      );
      expect(await paymentsOf(counter.billId)).toHaveLength(1);

      const other = await payCounterAsHalf();
      expect(await postPayment(other.billId, lowering(other, managerSignsIn()))).toMatchObject({
        status: 403,
        json: notApproved,
      });
      expect(await paymentsOf(other.billId)).toEqual([]);
      expect(
        await postPayment(other.billId, lowering(other, managerSignsIn("8294"))),
      ).toMatchObject({ status: 200, json: { outcome: "received" } });
    } finally {
      await setManagerPin(PINS.manager);
    }
  });
});

it("answers a recorded counter payment's retry with a wrong discount-approver PIN as the same payment, and counts the PIN", async () => {
  // The wrong-PIN limit counts within a window read from `performance.now`; this holds it still.
  const clock = vi.spyOn(performance, "now").mockReturnValue(0);
  onTestFinished(() => clock.mockRestore());
  await withoutApply(async () => {
    const counter = await payCounterAsHalf();
    const paid = await postPayment(counter.billId, lowering(counter, managerSignsIn()));
    expect(paid, JSON.stringify(paid.json)).toMatchObject({
      status: 200,
      json: { outcome: "received" },
    });
    for (let i = 0; i < 4; i++) {
      const again = await postPayment(counter.billId, lowering(counter, managerSignsIn("9999")));
      expect(again).toEqual(withoutRefundNeeds(paid));
    }
    expect(await paymentsOf(counter.billId)).toHaveLength(1);

    const other = await payCounterAsHalf();
    expect(await postPayment(other.billId, lowering(other, managerSignsIn()))).toMatchObject({
      status: 403,
      json: notApproved,
    });
    expect(await paymentsOf(other.billId)).toEqual([]);
  });
});
