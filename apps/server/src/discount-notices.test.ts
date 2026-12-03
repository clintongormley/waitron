import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { computeAdjustmentReport } from "@waitron/adjustments";
import { adjustments, kitchenCourses, products, type Transaction } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  addProducts,
  assignProductUnit,
  createProduct,
  createUnit,
  menuItems,
  requireMenuRoot,
  setProductVariants,
} from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { decimal, subtractDecimal, type ExtraSelection } from "@waitron/shared";
import { applyAdjustment, previewAdjustment, type AdjustmentAsk } from "./adjustments-apply.js";
import { readBillEditState } from "./bill-editing.js";
import { insertPartyBill, readPartyBills } from "./parties.js";
import { readOrderRevision } from "./working-order-context.js";
import { getHeldOrder } from "./working-order-held-read.js";
import { updateHeldOrder, updateOrderLine } from "./working-order-held-write.js";
import { moveDishes } from "./testing/bill-action-fixture.js";
import { crystallised, discountRowsHeldOn } from "./testing/bill-discounts.js";
import { takeBillPayment } from "./testing/bill-payment-fixture.js";
import {
  cancelReasonId,
  COMP_BILL_REASON,
  ensureOperator,
  GIVE_AWAY_REASON,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { commandFor, inTx, seatWithNoAllergies, type PartyVenue } from "./testing/party-venue.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { saveSetMenuDraft } from "./testing/set-menu-bill-fixture.js";
import {
  addSpecDishesToFullMenu,
  sendSpecDraft,
  setupSetMenuSpecVenue,
  specDeps,
  specDishOf,
  specRows,
  type SpecDish,
  type SpecVenue,
} from "./testing/set-menu-spec-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";

const WAITER = "cccccccc-0000-4000-8000-00000000d151";

let spec: SpecVenue;
let venue: PartyVenue;
/** The ordinary menu's offer of each dish. */
let ordinary: Record<SpecDish, string>;
/** A Wine by the glass in two sizes, on no set menu. */
let wine: { offer: string; small: string; large: string };
/** A House wine sold by the millilitre at 0.03, on no set menu. */
let wineByMl: string;

async function wineByTheGlass(tx: Transaction) {
  const [main] = await tx
    .select({ id: kitchenCourses.id })
    .from(kitchenCourses)
    .where(eq(kitchenCourses.name, "Main"));
  const parent = await createProduct(tx, {
    categoryId: null,
    name: "Wine",
    pricingUnit: "each",
    unitPrice: "4.50",
  });
  await tx.update(products).set({ courseId: main!.id }).where(eq(products.id, parent.id));
  const [small, large] = await setProductVariants(
    tx,
    parent.id,
    [
      ["Small", "4.50"],
      ["Large", "5.50"],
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
  await addProducts(tx, await requireMenuRoot(tx, venue.tables.menuId), [parent.id]);
  spec.daily.versionId = spec.special.versionId = await publishWorkingMenu(tx, venue.tables.menuId);
  const [offer] = await tx
    .select({ id: menuItems.id })
    .from(menuItems)
    .where(and(eq(menuItems.menuId, venue.tables.menuId), eq(menuItems.productId, parent.id)));
  return { offer: offer!.id, small: small!.id, large: large!.id };
}

async function wineByTheMillilitre(tx: Transaction) {
  const [main] = await tx
    .select({ id: kitchenCourses.id })
    .from(kitchenCourses)
    .where(eq(kitchenCourses.name, "Main"));
  const product = await createProduct(tx, {
    categoryId: null,
    name: "House wine",
    pricingUnit: "each",
    unitPrice: "0.03",
  });
  await tx.update(products).set({ courseId: main!.id }).where(eq(products.id, product.id));
  const ml = await createUnit(
    tx,
    {
      staffName: "Millilitre",
      staffAbbreviation: "ml",
      name: { [venue.cfg.locale]: "Millilitre" },
      abbreviation: { [venue.cfg.locale]: "ml" },
      precision: 0,
      measure: true,
    },
    venue.cfg.locale,
  );
  await assignProductUnit(tx, product.id, ml.id);
  await addProducts(tx, await requireMenuRoot(tx, venue.tables.menuId), [product.id]);
  spec.daily.versionId = spec.special.versionId = await publishWorkingMenu(tx, venue.tables.menuId);
  const [offer] = await tx
    .select({ id: menuItems.id })
    .from(menuItems)
    .where(and(eq(menuItems.menuId, venue.tables.menuId), eq(menuItems.productId, product.id)));
  return offer!.id;
}

useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 60_000,
  setup: async (db) => {
    spec = await setupSetMenuSpecVenue(db);
    venue = spec.venue;
    ordinary = await addSpecDishesToFullMenu(spec);
    wine = await inTx(venue, async (tx) => {
      await ensureOperator(tx, venue.operator.personId);
      await seedPersons(tx, { id: WAITER, displayName: "Waiter", role: "staff" });
      return wineByTheGlass(tx);
    });
    wineByMl = await inTx(venue, wineByTheMillilitre);
  },
});

type Bill = { partyId: string; tabId: string };
type Line = {
  menuItemId: string;
  quantity: string;
  variantId?: string;
  extras?: ExtraSelection[];
};
/** Free, or a percentage in basis points. */
type Given = "free" | number;

const dish = (name: SpecDish): Line => ({ menuItemId: ordinary[name], quantity: "1" });
const glassOf = (variantId: string): Line => ({ menuItemId: wine.offer, variantId, quantity: "1" });

/** A seated bill eaten here, its dishes sent held and grouped by the bill. */
async function billOf(lines: readonly Line[]): Promise<Bill> {
  const bill: Bill = await seatWithNoAllergies(venue, await venue.table(randomUUID()));
  const draft = await saveSetMenuDraft(venue, bill, ...lines);
  await sendSpecDraft(spec, draft.partyId, draft.id, "hold");
  return bill;
}

async function rowOf(billId: string, what: string) {
  return (await specRows(spec, billId)).find(
    (row) => row.parentLineId === null && (specDishOf(spec, row) ?? row.name) === what,
  )!;
}

async function askOf(
  billId: string,
  lineId: string,
  given: Given | "cancel",
  reapplies?: string,
): Promise<AdjustmentAsk> {
  return inTx(venue, async (tx) => ({
    orderId: billId,
    expectedEdit: await readBillEditState(tx, billId),
    expectedRevision: await readOrderRevision(tx, billId),
    lineId,
    ...(given === "cancel"
      ? { reasonId: await cancelReasonId(tx), action: "cancel" as const }
      : given === "free"
        ? { reasonId: await reasonIdOf(tx, GIVE_AWAY_REASON), action: "comp" as const }
        : {
            reasonId: await reasonIdOf(tx, COMP_BILL_REASON),
            action: "discount_percent" as const,
            percentBp: given,
          }),
    ...(reapplies === undefined ? {} : { reapplies }),
    note: null,
    operatorId: venue.operator.personId,
  }));
}

/** Gives, or cancels, `lineId` through the comp window; answers the adjustment's id, or undefined for a set menu's, which is held. */
async function give(billId: string, lineId: string, given: Given | "cancel", reapplies?: string) {
  const ask = await askOf(billId, lineId, given, reapplies);
  const { adjustmentIds } = await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: testTradingAdmission(), submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );
  return adjustmentIds[0]!;
}

/** Gives `lineId`, a set menu or a dish, its comp or discount through the comp window and writes it
 * into the bill's lines and records, as its invoice does, leaving a written record on an open bill
 * as a bill reopened to split holds; answers the record's id. */
async function giveWritten(billId: string, lineId: string, given: Given) {
  await give(billId, lineId, given);
  await crystallised(venue, billId);
  const [written] = await venue.db
    .select({ id: adjustments.id })
    .from(adjustments)
    .where(and(eq(adjustments.workingOrderId, billId), eq(adjustments.lineId, lineId)))
    .orderBy(desc(sql`${adjustments}.rowid`))
    .limit(1);
  return written!.id;
}

/** Writes the discounts held on `billId` into its lines and records, as its invoice does; answers
 * the id of the record written last. */
async function writtenNow(billId: string) {
  await crystallised(venue, billId);
  const [written] = await venue.db
    .select({ id: adjustments.id })
    .from(adjustments)
    .where(eq(adjustments.workingOrderId, billId))
    .orderBy(desc(sql`${adjustments}.rowid`))
    .limit(1);
  return written!.id;
}

async function preview(billId: string, lineId: string, given: Given, reapplies?: string) {
  const ask = await askOf(billId, lineId, given, reapplies);
  return inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale));
}

/** The bill's notices as the party read answers them, checked to be what the counter order read
 * answers. */
async function noticesOn(bill: Bill) {
  const party = (await inTx(venue, (tx) => readPartyBills(tx, bill.partyId))).find(
    ({ workingOrderId }) => workingOrderId === bill.tabId,
  )!;
  const counter = await getHeldOrder({ db: venue.db }, bill.tabId);
  expect("discountNotices" in counter).toBe("discountNotices" in party);
  expect(counter.discountNotices).toEqual(party.discountNotices);
  return party.discountNotices;
}

const REFUSED = { code: "management.request_invalid", params: { field: "reapplies" } };

async function reasonOf(reason: typeof COMP_BILL_REASON) {
  return inTx(venue, (tx) => reasonIdOf(tx, reason));
}

async function otherBill(bill: Bill): Promise<Bill> {
  return {
    partyId: bill.partyId,
    tabId: await inTx(venue, (tx) => insertPartyBill(tx, venue.cfg, bill.partyId)),
  };
}

async function move(from: Bill, to: Bill, lineIds: string[]) {
  const command = await commandFor(venue, from.partyId);
  await inTx(venue, (tx) => moveDishes(tx, venue.cfg, from.tabId, to.tabId, lineIds, command));
}

async function editExtras(billId: string, lineNo: number, extras: ExtraSelection[]) {
  await inTx(venue, async (tx) =>
    updateOrderLine(
      tx,
      venue.cfg,
      billId,
      lineNo,
      { portionLineNos: [], extras },
      await readOrderRevision(tx, billId),
      {
        admission: testTradingAdmission(),
        operatorId: venue.operator.personId,
        expectedEdit: await readBillEditState(tx, billId),
      },
    ),
  );
}

it("answers the 50% a Daily lost when its Hake was cancelled, offering it again nowhere, until 50% on the Soup gives it again", async () => {
  const bill = await billOf([dish("Soup"), dish("Hake")]);
  const given = await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 5000);
  await give(bill.tabId, (await rowOf(bill.tabId, "Hake")).id, "cancel");

  expect(await noticesOn(bill)).toEqual([
    {
      adjustmentId: given,
      why: "dish_cancelled",
      dishName: "Hake",
      on: "Daily menu",
      action: "discount_percent",
      percentBp: 5000,
      amount: "7.00",
      reasonId: await reasonOf(COMP_BILL_REASON),
      reapplyOn: null,
    },
  ]);
  const soup = (await rowOf(bill.tabId, "Soup")).id;
  expect((await preview(bill.tabId, soup, 5000, given)).reduction).toBe("3.00");

  const again = await give(bill.tabId, soup, 5000, given);

  expect(await noticesOn(bill)).toBeUndefined();
  const [recorded] = await venue.db
    .select({ reapplies: adjustments.reappliesAdjustmentId })
    .from(adjustments)
    .where(eq(adjustments.id, again));
  expect(recorded!.reapplies).toBe(given);
  await expect(give(bill.tabId, soup, 5000, given)).rejects.toMatchObject(REFUSED);
});

it("refuses giving a Daily's lost 50% again on the whole bill, the notice left open and nothing held", async () => {
  const bill = await billOf([dish("Soup"), dish("Hake")]);
  const given = await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 5000);
  await give(bill.tabId, (await rowOf(bill.tabId, "Hake")).id, "cancel");
  const notices = await noticesOn(bill);
  const ask = {
    ...(await askOf(bill.tabId, (await rowOf(bill.tabId, "Soup")).id, 5000, given)),
    lineId: null,
  };

  const previewed = inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale));
  const applied = inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: testTradingAdmission(), submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );

  await expect(previewed).rejects.toMatchObject(REFUSED);
  await expect(applied).rejects.toMatchObject(REFUSED);
  expect(await noticesOn(bill)).toEqual(notices);
  expect(notices).toHaveLength(1);
  expect(await inTx(venue, (tx) => discountRowsHeldOn(tx, bill.tabId))).toEqual([]);
});

it("makes no notice when a Soup holding its 50% is given Bread: the 50% stays held under it", async () => {
  const bill = await billOf([dish("Soup")]);
  const soup = await rowOf(bill.tabId, "Soup");
  await give(bill.tabId, soup.id, 5000);

  await editExtras(bill.tabId, soup.lineNo, [spec.bread]);

  expect(await noticesOn(bill)).toBeUndefined();
  expect(await inTx(venue, (tx) => discountRowsHeldOn(tx, bill.tabId))).toMatchObject([
    { action: "discount_percent", percentBp: 5000, lineId: soup.id },
  ]);
});

it("offers a Soup's 50% again on the Soup once its Bread took it off, at 3.75 off its 7.50", async () => {
  const bill = await billOf([dish("Soup")]);
  const soup = await rowOf(bill.tabId, "Soup");
  const given = await giveWritten(bill.tabId, soup.id, 5000);

  await editExtras(bill.tabId, soup.lineNo, [spec.bread]);

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      why: "extras_changed",
      dishName: "Soup",
      on: "Soup",
      amount: "3.00",
      reapplyOn: { lineId: soup.id },
    }),
  ]);
  expect((await preview(bill.tabId, soup.id, 5000, given)).reduction).toBe("3.75");
});

it("answers the 3.75 a Soup's 50% took off it and its Bread once the Bread is removed", async () => {
  const bill = await billOf([{ ...dish("Soup"), extras: [spec.bread] }]);
  const soup = await rowOf(bill.tabId, "Soup");
  const given = await giveWritten(bill.tabId, soup.id, 5000);

  await editExtras(bill.tabId, soup.lineNo, []);

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      why: "extras_changed",
      amount: "3.75",
      reapplyOn: { lineId: soup.id },
    }),
  ]);
  expect((await preview(bill.tabId, soup.id, 5000, given)).reduction).toBe("3.00");
});

it("answers no notice once the Soup whose Bread took its 50% off is cancelled", async () => {
  const bill = await billOf([dish("Soup")]);
  const soup = await rowOf(bill.tabId, "Soup");
  await giveWritten(bill.tabId, soup.id, 5000);
  await editExtras(bill.tabId, soup.lineNo, [spec.bread]);

  await give(bill.tabId, soup.id, "cancel");

  expect(await noticesOn(bill)).toBeUndefined();
});

it("offers a glass's 10% again on the new line once a basket save changed its size", async () => {
  const bill = await billOf([glassOf(wine.small)]);
  const small = await rowOf(bill.tabId, "Wine");
  const given = await giveWritten(bill.tabId, small.id, 1000);

  await updateHeldOrder(
    { db: venue.db, admission: testTradingAdmission() },
    venue.cfg,
    bill.tabId,
    {
      ...(await inTx(venue, async (tx) => ({
        expectedEdit: await readBillEditState(tx, bill.tabId),
        revision: await readOrderRevision(tx, bill.tabId),
      }))),
      operatorId: venue.operator.personId,
      lines: [{ workingOrderLineId: small.id, ...glassOf(wine.large) }],
    },
  );

  const large = await rowOf(bill.tabId, "Wine");
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      why: "variant_changed",
      reapplyOn: { lineId: large.id },
    }),
  ]);
});

it("keeps a free Daily's notice once the Soup its Hake left is cancelled too", async () => {
  const bill = await billOf([dish("Soup"), dish("Hake")]);
  const given = await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, "free");
  await give(bill.tabId, (await rowOf(bill.tabId, "Hake")).id, "cancel");
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({ adjustmentId: given, action: "comp", reapplyOn: null }),
  ]);

  await give(bill.tabId, (await rowOf(bill.tabId, "Soup")).id, "cancel");

  // Nothing records a set menu's dishes once it breaks up, so its notice stays (ruling of 26 Nov).
  expect(await noticesOn(bill)).toEqual([expect.objectContaining({ adjustmentId: given })]);
});

it("answers the 10% a Daily lost when its Sirloin moved alone on the bill it left, not the one it went to", async () => {
  const bill = await billOf([dish("Soup"), dish("Sirloin")]);
  const given = await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 1000);
  const target = await otherBill(bill);

  await move(bill, target, [(await rowOf(bill.tabId, "Sirloin")).id]);

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      why: "dish_moved",
      dishName: "Sirloin",
      reapplyOn: null,
    }),
  ]);
  expect(await noticesOn(target)).toBeUndefined();
  const sirloin = (await rowOf(target.tabId, "Daily menu")).id;
  await expect(give(target.tabId, sirloin, 1000, given)).rejects.toMatchObject(REFUSED);
});

it("answers a 10% Daily's notice on the bill it moved to whole once its Sirloin is cancelled there", async () => {
  const bill = await billOf([dish("Soup"), dish("Sirloin")]);
  const given = await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 1000);
  const target = await otherBill(bill);
  await move(bill, target, [
    (await rowOf(bill.tabId, "Soup")).id,
    (await rowOf(bill.tabId, "Sirloin")).id,
  ]);

  await give(target.tabId, (await rowOf(target.tabId, "Sirloin")).id, "cancel");

  expect(await noticesOn(target)).toEqual([
    expect.objectContaining({ adjustmentId: given, why: "dish_cancelled", dishName: "Sirloin" }),
  ]);
  expect(await noticesOn(bill)).toBeUndefined();
  const soup = (await rowOf(target.tabId, "Soup")).id;
  const draft = await saveSetMenuDraft(venue, bill, dish("Soup"));
  await sendSpecDraft(spec, draft.partyId, draft.id, "hold");
  await expect(
    give(bill.tabId, (await rowOf(bill.tabId, "Soup")).id, 1000, given),
  ).rejects.toMatchObject(REFUSED);
  await give(target.tabId, soup, 1000, given);
  expect(await noticesOn(target)).toBeUndefined();
});

it.each<{ name: string; build: () => Promise<Bill> }>([
  {
    name: "a Daily's 10% replaced by 20%",
    build: async () => {
      const bill = await billOf([dish("Soup"), dish("Hake")]);
      await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 1000);
      await give(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 2000);
      return bill;
    },
  },
  {
    name: "a lone Hake Daily at 10% cancelled whole",
    build: async () => {
      const bill = await billOf([dish("Hake")]);
      await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 1000);
      await give(bill.tabId, (await rowOf(bill.tabId, "Hake")).id, "cancel");
      return bill;
    },
  },
  {
    name: "a Soup's own 50% cancelled with it",
    build: async () => {
      const bill = await billOf([dish("Soup")]);
      await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Soup")).id, 5000);
      await give(bill.tabId, (await rowOf(bill.tabId, "Soup")).id, "cancel");
      return bill;
    },
  },
  { name: "a bill nothing came off", build: () => billOf([dish("Soup")]) },
])("answers no notice key for $name", async ({ build }) => {
  expect(await noticesOn(await build())).toBeUndefined();
});

it("refuses to give again a comp or discount that still stands", async () => {
  const bill = await billOf([dish("Soup")]);
  const soup = (await rowOf(bill.tabId, "Soup")).id;
  const given = await giveWritten(bill.tabId, soup, 5000);

  await expect(preview(bill.tabId, soup, 1000, given)).rejects.toMatchObject(REFUSED);
  await expect(give(bill.tabId, soup, 1000, given)).rejects.toMatchObject(REFUSED);
});

it("answers no notice on a paid bill while its party stays open", async () => {
  const bill = await billOf([dish("Soup"), dish("Sirloin")]);
  await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 1000);
  const target = await otherBill(bill);
  await move(bill, target, [(await rowOf(bill.tabId, "Sirloin")).id]);
  expect(await noticesOn(bill)).toHaveLength(1);

  await takeBillPayment(
    specDeps(spec),
    venue.cfg,
    bill.tabId,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "6.00",
      method: "cash",
      tendered: "6.00",
      applied: "6.00",
      tip: "0.00",
      ownReceipt: true,
    },
    venue.operator,
  );

  const bills = await inTx(venue, (tx) => readPartyBills(tx, bill.partyId));
  const paid = bills.find(({ workingOrderId }) => workingOrderId === bill.tabId)!;
  expect(paid.status).toBe("settled");
  expect("discountNotices" in paid).toBe(false);
  expect(bills.find(({ workingOrderId }) => workingOrderId === target.tabId)!.status).toBe("open");
});

/** Two Soups as two portion rows, 50% off given over both and written: 3.00 off each. */
async function halfOffTwoSoups() {
  const bill = await billOf([{ menuItemId: ordinary.Soup, quantity: "2" }]);
  const [first, second] = (await specRows(spec, bill.tabId)).filter(
    (row) => specDishOf(spec, row) === "Soup",
  );
  const ask = await askOf(bill.tabId, first!.id, 5000);
  await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        ...ask,
        lineIds: [first!.id, second!.id],
        admission: testTradingAdmission(),
        submissionId: randomUUID(),
      },
      venue.cfg.locale,
    ),
  );
  return { bill, given: await writtenNow(bill.tabId), first: first!, second: second! };
}

it("answers what came off the one Soup given Bread, 3.00 of a 6.00 off two Soups, then 6.00 once the other is given Bread too", async () => {
  const { bill, given, first, second } = await halfOffTwoSoups();

  await editExtras(bill.tabId, first.lineNo, [spec.bread]);

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "3.00",
      reapplyOn: { lineId: first.id },
    }),
  ]);

  await editExtras(bill.tabId, second.lineNo, [spec.bread]);

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "6.00",
      reapplyOn: { lineId: first.id },
    }),
  ]);
});

it("refuses to give a Soup's 50% again on the Wine, keeping the Soup's notice", async () => {
  const bill = await billOf([dish("Soup"), glassOf(wine.small)]);
  const soup = await rowOf(bill.tabId, "Soup");
  const given = await giveWritten(bill.tabId, soup.id, 5000);
  await editExtras(bill.tabId, soup.lineNo, [spec.bread]);
  const glass = (await rowOf(bill.tabId, "Wine")).id;

  await expect(preview(bill.tabId, glass, 5000, given)).rejects.toMatchObject(REFUSED);
  await expect(give(bill.tabId, glass, 5000, given)).rejects.toMatchObject(REFUSED);

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({ adjustmentId: given, reapplyOn: { lineId: soup.id } }),
  ]);
});

/** {@link halfOffTwoSoups}, then one edit gives both Bread, so each Soup's share comes off in an
 * ending of its own and the notice offers it on the first. */
async function breadOnBothSoups() {
  const soups = await halfOffTwoSoups();
  const { bill, first, second } = soups;
  await inTx(venue, async (tx) =>
    updateOrderLine(
      tx,
      venue.cfg,
      bill.tabId,
      first.lineNo,
      { portionLineNos: [second.lineNo], extras: [spec.bread] },
      await readOrderRevision(tx, bill.tabId),
      {
        admission: testTradingAdmission(),
        operatorId: venue.operator.personId,
        expectedEdit: await readBillEditState(tx, bill.tabId),
      },
    ),
  );
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({ adjustmentId: soups.given, reapplyOn: { lineId: first.id } }),
  ]);
  return soups;
}

it("gives a 50% again over both Soups of a row when the line its notice names is among them", async () => {
  const { bill, given, first, second } = await breadOnBothSoups();
  const ask = {
    ...(await askOf(bill.tabId, second.id, 5000, given)),
    lineIds: [second.id, first.id],
  };

  expect(
    (await inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale))).reduction,
  ).toBe("7.50");
  await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: testTradingAdmission(), submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );

  expect(await noticesOn(bill)).toBeUndefined();
});

/** Each Soup's row and its Bread's, by the Soup's id: what each charges now. */
async function soupTotals(billId: string, soups: readonly { id: string }[]) {
  const rows = await specRows(spec, billId);
  return soups.map(({ id }) => ({
    soup: rows.find((row) => row.id === id)!.lineTotal,
    bread: rows.filter(({ parentLineId }) => parentLineId === id).map(({ lineTotal }) => lineTotal),
  }));
}

/** The adjustments report's count and reduction for today, over every bill this file has made. */
async function reported() {
  const { overall } = await inTx(venue, async (tx) => {
    const clock = await resolveVenueClock(tx, venue.cfg.nodeId);
    const day = currentBusinessDay(clock);
    return computeAdjustmentReport(tx, { ...clock, fromBusinessDay: day, toBusinessDay: day });
  });
  return { count: overall.count, reduction: overall.reduction };
}

/** What the report gained since `before`. */
async function reportedSince(before: { count: number; reduction: string }) {
  const now = await reported();
  return {
    count: now.count - before.count,
    reduction: subtractDecimal(decimal(now.reduction), decimal(before.reduction)),
  };
}

it("gives a 50% again on the second Soup alone once one edit gave both Bread, keeping the first Soup's 3.00 in its notice", async () => {
  const before = await reported();
  const { bill, given, first, second } = await breadOnBothSoups();
  expect(await reportedSince(before)).toEqual({ count: 0, reduction: "0.00" });
  const ask = {
    ...(await askOf(bill.tabId, second.id, 5000, given)),
    lineIds: [second.id, first.id],
    quantity: "1",
  };

  expect(
    (await inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale))).reduction,
  ).toBe("3.75");
  await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: testTradingAdmission(), submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );

  expect(await soupTotals(bill.tabId, [first, second])).toEqual([
    { soup: 600, bread: [150] },
    { soup: 300, bread: [75] },
  ]);
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "3.00",
      reapplyOn: { lineId: first.id },
    }),
  ]);
  expect(await reportedSince(before)).toEqual({ count: 1, reduction: "3.75" });
});

it("keeps the second Soup's 3.00 in a 50%'s notice, offered on the second, once it is given again on the first Soup alone after one edit gave both Bread", async () => {
  const before = await reported();
  const { bill, given, first, second } = await breadOnBothSoups();

  expect((await preview(bill.tabId, first.id, 5000, given)).reduction).toBe("3.75");
  await give(bill.tabId, first.id, 5000, given);

  expect(await soupTotals(bill.tabId, [first, second])).toEqual([
    { soup: 300, bread: [75] },
    { soup: 600, bread: [150] },
  ]);
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "3.00",
      reapplyOn: { lineId: second.id },
    }),
  ]);
  expect(await reportedSince(before)).toEqual({ count: 1, reduction: "3.75" });

  await give(bill.tabId, second.id, 5000, given);

  expect(await noticesOn(bill)).toBeUndefined();
  expect(await reportedSince(before)).toEqual({ count: 2, reduction: "7.50" });
});

it("refuses to give a 50% again on one Soup of a row when it would go on the Soup it never took anything off, keeping the notice", async () => {
  const bill = await billOf([{ menuItemId: ordinary.Soup, quantity: "3" }]);
  const [first, second, third] = (await specRows(spec, bill.tabId)).filter(
    (row) => specDishOf(spec, row) === "Soup",
  );
  const halfOff = await askOf(bill.tabId, first!.id, 5000);
  await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        ...halfOff,
        lineIds: [first!.id, second!.id],
        admission: testTradingAdmission(),
        submissionId: randomUUID(),
      },
      venue.cfg.locale,
    ),
  );
  const given = await writtenNow(bill.tabId);
  await inTx(venue, async (tx) =>
    updateOrderLine(
      tx,
      venue.cfg,
      bill.tabId,
      first!.lineNo,
      { portionLineNos: [second!.lineNo, third!.lineNo], extras: [spec.bread] },
      await readOrderRevision(tx, bill.tabId),
      {
        admission: testTradingAdmission(),
        operatorId: venue.operator.personId,
        expectedEdit: await readBillEditState(tx, bill.tabId),
      },
    ),
  );
  const ask = {
    ...(await askOf(bill.tabId, first!.id, 5000, given)),
    lineIds: [first!.id, second!.id, third!.id],
    quantity: "1",
  };

  await expect(
    inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale)),
  ).rejects.toMatchObject(REFUSED);
  await expect(
    inTx(venue, (tx) =>
      applyAdjustment(
        tx,
        venue.cfg,
        { ...ask, admission: testTradingAdmission(), submissionId: randomUUID() },
        venue.cfg.locale,
      ),
    ),
  ).rejects.toMatchObject(REFUSED);

  expect(await soupTotals(bill.tabId, [first!, second!, third!])).toEqual([
    { soup: 600, bread: [150] },
    { soup: 600, bread: [150] },
    { soup: 600, bread: [150] },
  ]);
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "6.00",
      reapplyOn: { lineId: first!.id },
    }),
  ]);
});

it("keeps the second Soup's 3.75 in a 50%'s notice once one edit removed both Soups' Bread and it is given again on the first Soup alone", async () => {
  const bill = await billOf([{ menuItemId: ordinary.Soup, quantity: "2", extras: [spec.bread] }]);
  const [first, second] = (await specRows(spec, bill.tabId)).filter(
    (row) => specDishOf(spec, row) === "Soup",
  );
  const before = await reported();
  const ask = await askOf(bill.tabId, first!.id, 5000);
  await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      {
        ...ask,
        lineIds: [first!.id, second!.id],
        admission: testTradingAdmission(),
        submissionId: randomUUID(),
      },
      venue.cfg.locale,
    ),
  );
  const given = await writtenNow(bill.tabId);
  expect(await reportedSince(before)).toEqual({ count: 1, reduction: "7.50" });
  await inTx(venue, async (tx) =>
    updateOrderLine(
      tx,
      venue.cfg,
      bill.tabId,
      first!.lineNo,
      { portionLineNos: [second!.lineNo], extras: [] },
      await readOrderRevision(tx, bill.tabId),
      {
        admission: testTradingAdmission(),
        operatorId: venue.operator.personId,
        expectedEdit: await readBillEditState(tx, bill.tabId),
      },
    ),
  );
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({ adjustmentId: given, amount: "7.50" }),
  ]);
  expect(await reportedSince(before)).toEqual({ count: 0, reduction: "0.00" });

  await give(bill.tabId, first!.id, 5000, given);

  expect(await soupTotals(bill.tabId, [first!, second!])).toEqual([
    { soup: 300, bread: [] },
    { soup: 600, bread: [] },
  ]);
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "3.75",
      reapplyOn: { lineId: second!.id },
    }),
  ]);
  expect(await reportedSince(before)).toEqual({ count: 1, reduction: "3.00" });
});

it("gives a 50% over two Soups again on the second Soup once two edits each took a Soup's share off, still offering it on the first", async () => {
  const { bill, given, first, second } = await halfOffTwoSoups();
  await editExtras(bill.tabId, first.lineNo, [spec.bread]);
  await editExtras(bill.tabId, second.lineNo, [spec.bread]);
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "6.00",
      reapplyOn: { lineId: first.id },
    }),
  ]);

  expect((await preview(bill.tabId, second.id, 5000, given)).reduction).toBe("3.75");
  await give(bill.tabId, second.id, 5000, given);

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "3.00",
      reapplyOn: { lineId: first.id },
    }),
  ]);
  await give(bill.tabId, first.id, 5000, given);
  expect(await noticesOn(bill)).toBeUndefined();
});

it("offers a 50% over two Soups again on the second Soup when its Bread takes its share off after the first Soup's was given again", async () => {
  const { bill, given, first, second } = await halfOffTwoSoups();
  await editExtras(bill.tabId, first.lineNo, [spec.bread]);
  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({ adjustmentId: given, reapplyOn: { lineId: first.id } }),
  ]);
  await give(bill.tabId, first.id, 5000, given);
  expect(await noticesOn(bill)).toBeUndefined();

  await editExtras(bill.tabId, second.lineNo, [spec.bread]);

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "3.00",
      reapplyOn: { lineId: second.id },
    }),
  ]);
  expect((await preview(bill.tabId, second.id, 5000, given)).reduction).toBe("3.75");
  await give(bill.tabId, second.id, 5000, given);
  expect(await noticesOn(bill)).toBeUndefined();
});

it("offers a 50% over two Soups again on the second Soup once the first Soup's Bread is removed and added again, putting it below the second", async () => {
  const { bill, given, first, second } = await halfOffTwoSoups();
  await editExtras(bill.tabId, first.lineNo, [spec.bread]);
  await editExtras(bill.tabId, second.lineNo, [spec.bread]);
  const lineNoOf = async (id: string) =>
    (await specRows(spec, bill.tabId)).find((row) => row.id === id)!.lineNo;
  await editExtras(bill.tabId, await lineNoOf(first.id), []);
  await editExtras(bill.tabId, await lineNoOf(first.id), [spec.bread]);
  expect(await lineNoOf(second.id)).toBeLessThan(await lineNoOf(first.id));

  expect(await noticesOn(bill)).toEqual([
    expect.objectContaining({
      adjustmentId: given,
      amount: "6.00",
      reapplyOn: { lineId: second.id },
    }),
  ]);
});

/** A bill whose Daily menu lost its written 50% when its Hake was cancelled; answers the bill and
 * the lost 50%'s id. */
async function billWithLostDaily(lines: readonly Line[] = []) {
  const bill = await billOf([dish("Soup"), dish("Hake"), ...lines]);
  const given = await giveWritten(bill.tabId, (await rowOf(bill.tabId, "Daily menu")).id, 5000);
  await give(bill.tabId, (await rowOf(bill.tabId, "Hake")).id, "cancel");
  return { bill, given };
}

const millilitresOfWine = (quantity: string): Line => ({ menuItemId: wineByMl, quantity });

const priced = async (billId: string, name: string) =>
  (await specRows(spec, billId))
    .filter((row) => row.name === name)
    .map(({ quantity, unitPriceGross, lineTotal }) => [quantity, unitPriceGross, lineTotal]);

it("previews a Daily's lost 50% given again on a Soup still in the other Daily at half its a la carte price", async () => {
  const { bill, given } = await billWithLostDaily([dish("Soup"), dish("Hake")]);
  const inDaily = (await specRows(spec, bill.tabId)).find(
    (row) => row.name === "Soup" && row.setMenuLineId !== null,
  )!;

  expect(await preview(bill.tabId, inDaily.id, 5000, given)).toMatchObject({
    reduction: "3.00",
    billTotal: { before: "20.00", after: "17.00" },
  });
});

it("previews and gives a Daily's lost 50% again at 25% over 150 ml of wine, leaving the row at two prices", async () => {
  const { bill, given } = await billWithLostDaily([millilitresOfWine("150")]);
  const wineRow = await rowOf(bill.tabId, "House wine");

  expect(await preview(bill.tabId, wineRow.id, 2500, given)).toMatchObject({
    reduction: "1.13",
    billTotal: { before: "10.50", after: "9.37" },
    lines: [
      {
        rows: [
          { quantity: "37.000", unitGross: "0.03" },
          { quantity: "113.000", unitGross: "0.02" },
        ],
      },
    ],
  });
  await give(bill.tabId, wineRow.id, 2500, given);
  expect(await priced(bill.tabId, "House wine")).toEqual([
    [37000, 3, 111],
    [113000, 2, 226],
  ]);
});

it("previews and gives a Daily's lost 50% again on 50 ml of 150 ml of wine", async () => {
  const { bill, given } = await billWithLostDaily([millilitresOfWine("150")]);
  const wineRow = await rowOf(bill.tabId, "House wine");
  const ask = { ...(await askOf(bill.tabId, wineRow.id, 5000, given)), quantity: "50" };

  expect(
    await inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale)),
  ).toMatchObject({ reduction: "0.75", billTotal: { before: "10.50", after: "9.75" } });
  const { adjustmentIds } = await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...ask, admission: testTradingAdmission(), submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );
  expect(await priced(bill.tabId, "House wine")).toEqual([
    [100000, 3, 300],
    [25000, 2, 50],
    [25000, 1, 25],
  ]);
  const [kept, atTwoCents, atOneCent] = (await specRows(spec, bill.tabId))
    .filter((row) => row.name === "House wine")
    .map(({ id }) => id);
  const [record] = await venue.db
    .select({ splits: adjustments.splits })
    .from(adjustments)
    .where(eq(adjustments.id, adjustmentIds[0]!));
  expect([kept, record!.splits]).toEqual([
    wineRow.id,
    [
      { from: kept, to: atTwoCents },
      { from: atTwoCents, to: atOneCent },
    ],
  ]);
});

it("asks approval for a Daily's lost discount given again on one of two glasses under a 50% reason once the bill's held 10% takes the glass past half, at 45% and not at 40%", async () => {
  const halfAtMost = {
    ...COMP_BILL_REASON,
    name: "Half off at most in a test",
    actions: ["discount_percent" as const],
    maxPercentBp: 5000,
  };
  const { bill, given } = await billWithLostDaily([glassOf(wine.small), glassOf(wine.small)]);
  const glasses = (await specRows(spec, bill.tabId)).filter((row) => row.name === "Wine");
  expect(glasses.map(({ quantity }) => quantity)).toEqual([1000, 1000]);
  const wholeBill = {
    ...(await askOf(bill.tabId, glasses[0]!.id, 1000)),
    lineId: null,
    reasonId: await reasonOf(halfAtMost),
  };
  await inTx(venue, (tx) =>
    applyAdjustment(
      tx,
      venue.cfg,
      { ...wholeBill, admission: testTradingAdmission(), submissionId: randomUUID() },
      venue.cfg.locale,
    ),
  );
  const oneGlass = async (percentBp: number) => {
    const ask = {
      ...(await askOf(bill.tabId, glasses[0]!.id, percentBp, given)),
      reasonId: await reasonOf(halfAtMost),
      operatorId: WAITER,
    };
    return inTx(venue, (tx) => previewAdjustment(tx, venue.cfg, ask, venue.cfg.locale));
  };

  expect((await oneGlass(4500)).needsApproval).toEqual({
    by: "limit",
    permission: "adjustment.approve",
    limit: { kind: "reason", amount: null, percentBp: 5000 },
  });
  expect((await oneGlass(4000)).needsApproval).toBeNull();
});

it("previews a Daily's lost 50% given again on 150 ml of wine from the total the other Daily's held 10% leaves", async () => {
  const { bill, given } = await billWithLostDaily([
    dish("Soup"),
    dish("Hake"),
    millilitresOfWine("150"),
  ]);
  const wineRow = await rowOf(bill.tabId, "House wine");
  const daily = (await specRows(spec, bill.tabId)).find((row) => row.name === "Daily menu")!;
  await give(bill.tabId, daily.id, 1000);

  expect(await preview(bill.tabId, wineRow.id, 5000, given)).toMatchObject({
    reduction: "2.25",
    billTotal: { before: "23.10", after: "20.85" },
  });
});
