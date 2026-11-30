import { randomUUID } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createAdjustmentReason } from "@waitron/adjustments";
import {
  createExtraList,
  createProduct,
  readProductModifiers,
  writeProductModifiers,
} from "@waitron/menu";
import {
  activityLog,
  products,
  sales,
  workingOrderLines,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { storedOrderTotal } from "./stored-order-lines.js";
import { discountRowsHeldOn } from "./testing/bill-discounts.js";
import { cashPayment, send } from "./testing/bill-venue.js";
import { republishMenus } from "./testing/publish-menu.js";
import {
  billWith,
  inTx,
  provisionAdjustmentVenue,
  REASONS,
  rowsOf,
  type AdjustmentVenue,
  type RoundLine,
} from "./testing/adjustment-venue.js";
import "./errors.js";

// The comp window's preview and limits on a bill holding whole-bill discounts (plan A1621 PR 7a,
// item 2): the preview's totals are the bill's shown total before and after, and the limits count
// what the held discounts take off.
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

function revisionOf(tx: Transaction, billId: string) {
  return tx
    .select({ revision: workingOrders.revision })
    .from(workingOrders)
    .where(eq(workingOrders.id, billId));
}

async function bodyFor(billId: string, body: Record<string, unknown>) {
  const [order] = await inTx(venue, (tx) => revisionOf(tx, billId));
  return {
    expectedRevision: order!.revision,
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    lineId: null,
    reasonId: venue.reasonId.house,
    note: null,
    ...body,
  };
}

async function give(billId: string, body: Record<string, unknown>) {
  return send(venue.app, venue.cookie.staff, "POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    ...(await bodyFor(billId, body)),
  });
}

async function preview(billId: string, body: Record<string, unknown>) {
  return send(
    venue.app,
    venue.cookie.staff,
    "POST",
    `/api/working-orders/${billId}/adjustments/preview`,
    await bodyFor(billId, body),
  );
}

const percent = (percentBp: number) => ({ action: "discount_percent", percentBp });
const amount = (value: string) => ({ action: "discount_amount", amount: value });

const shown = (billId: string) => inTx(venue, (tx) => storedOrderTotal(tx, billId));

function held(billId: string) {
  return inTx(venue, (tx) => discountRowsHeldOn(tx, billId));
}

/** What a refused give must leave alone: the held rows, the revision and the activity log. */
async function untouched(billId: string) {
  return {
    held: await held(billId),
    revision: await inTx(venue, (tx) => revisionOf(tx, billId)),
    given: await inTx(venue, (tx) =>
      tx
        .select({ id: activityLog.id })
        .from(activityLog)
        .where(and(eq(activityLog.kind, "discount.given"), eq(activityLog.subjectId, billId))),
    ),
  };
}

function saleTotals(billId: string) {
  return inTx(venue, (tx) =>
    tx.select({ total: sales.total }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
}

const asksTheReason = (limit: Record<string, unknown>) => ({
  needsApproval: {
    by: "limit",
    permission: "adjustment.approve",
    limit: { kind: "reason", ...limit },
  },
});

describe("the preview of a whole-bill discount", () => {
  it("reads 50.00 to 45.00 for 10%, then, with the 10% held, 45.00 to 40.00 for a further 5.00 and 45.00 to 40.50 for a further 10%", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);

    expect((await preview(billId, percent(1000))).json).toMatchObject({
      billTotal: { before: "50.00", after: "45.00" },
    });
    expect((await give(billId, percent(1000))).status).toBe(200);

    expect((await preview(billId, amount("5.00"))).json).toMatchObject({
      billTotal: { before: "45.00", after: "40.00" },
    });
    expect((await preview(billId, percent(1000))).json).toMatchObject({
      reduction: "4.50",
      billTotal: { before: "45.00", after: "40.50" },
    });
    expect(await held(billId)).toHaveLength(1);
    expect((await give(billId, percent(1000))).status).toBe(200);
    expect(await shown(billId)).toBe("40.50");
  });

  it("reads the replaced discount as gone", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    await give(billId, percent(1000));
    const [ten] = await held(billId);

    expect(
      (await preview(billId, { ...percent(1500), replacesDiscountId: ten!.id })).json,
    ).toMatchObject({ billTotal: { before: "45.00", after: "42.50" } });
  });
});

describe("the limits count the discounts held on the bill", () => {
  it("asks for a second whole-bill amount past a reason's euro limit the first one used", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.house,
          name: "Eleven a bill, held",
          names: {},
          maxAmount: decimal("11.00"),
        })
      ).id;
    });
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    expect((await give(billId, { ...amount("10.00"), reasonId })).status).toBe(200);

    expect((await preview(billId, { ...amount("1.01"), reasonId })).json).toMatchObject(
      asksTheReason({ amount: "11.00", percentBp: null }),
    );
    expect((await preview(billId, { ...amount("1.00"), reasonId })).json).toMatchObject({
      needsApproval: null,
    });
    const before = await untouched(billId);
    expect((await give(billId, { ...amount("1.01"), reasonId })).json).toMatchObject({
      code: "adjustment.approval_required",
      params: { approval: "limit" },
    });
    expect(await untouched(billId)).toEqual(before);
  });

  it("counts a further 10% on a 50.00 bill holding 10% as the 4.50 it takes: within a 9.50 limit", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.house,
          name: "Nine fifty a bill, held",
          names: {},
          maxAmount: decimal("9.50"),
        })
      ).id;
    });
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    expect((await give(billId, { ...percent(1000), reasonId })).status).toBe(200);

    expect((await preview(billId, { ...percent(1000), reasonId })).json).toMatchObject({
      reduction: "4.50",
      needsApproval: null,
    });
    expect((await preview(billId, { ...percent(1100), reasonId })).json).toMatchObject(
      asksTheReason({ amount: "9.50", percentBp: null }),
    );
    expect((await give(billId, { ...percent(1000), reasonId })).status).toBe(200);
    expect(await shown(billId)).toBe("40.50");
  });

  it("refuses a further 100% under Crew meal, which offers no Free, on a bill holding 10%", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    const crew = { reasonId: venue.reasonId.staffMeal };
    expect((await give(billId, { ...percent(1000), ...crew })).status).toBe(200);

    expect((await preview(billId, { ...percent(10_000), ...crew })).json).toMatchObject({
      code: "adjustment.free_not_allowed",
    });
  });

  it("does not count the discount a replacement takes away", async () => {
    const reasonId = await inTx(venue, async (tx) => {
      return (
        await createAdjustmentReason(tx, {
          ...REASONS.house,
          name: "Eleven a bill, replaced",
          names: {},
          maxAmount: decimal("11.00"),
        })
      ).id;
    });
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    await give(billId, { ...amount("10.00"), reasonId });
    const [ten] = await held(billId);

    expect(
      (await preview(billId, { ...amount("11.00"), reasonId, replacesDiscountId: ten!.id })).json,
    ).toMatchObject({ needsApproval: null });
  });

  it("asks for a further 30% off the bill past Crew meal's 50% on each dish, after 30% is held, and lets 10% through", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    const crew = { reasonId: venue.reasonId.staffMeal };
    expect((await give(billId, { ...percent(3000), ...crew })).status).toBe(200);

    expect((await preview(billId, { ...percent(3000), ...crew })).json).toMatchObject(
      asksTheReason({ amount: null, percentBp: 5000 }),
    );
    expect((await preview(billId, { ...percent(1000), ...crew })).json).toMatchObject({
      needsApproval: null,
    });
  });

  it("asks for a dish's discount past Crew meal's 50% once the held 30% off the bill is counted", async () => {
    const billId = await bill([{ name: "Steak" }, { name: "Steak" }]);
    const crew = { reasonId: venue.reasonId.staffMeal };
    await give(billId, { ...percent(3000), ...crew });
    const [steak] = await rowsOf(venue, billId);
    const onSteak = (percentBp: number) => ({ ...percent(percentBp), ...crew, lineId: steak!.id });

    expect((await preview(billId, onSteak(3000))).json).toMatchObject(
      asksTheReason({ amount: null, percentBp: 5000 }),
    );
    expect((await preview(billId, onSteak(1000))).json).toMatchObject({ needsApproval: null });
  });
});

/** A Sauce sold by weight at 10.08 a kilo, offered with the Pizza by the 0.125 kg portion (1.26),
 * as the dashboard sets one up. Answers the list's and the product's ids. */
async function pizzaSauceByWeight(): Promise<{ listId: string; productId: string }> {
  return inTx(venue, async (tx) => {
    const sauce = await createProduct(tx, {
      categoryId: null,
      name: "Sauce by weight",
      pricingUnit: "weight",
      unitPrice: "10.08",
    });
    const list = await createExtraList(
      tx,
      {
        name: "Sauces",
        customerName: null,
        kitchenName: null,
        minPicks: 0,
        maxPicks: 1,
        active: true,
        items: [
          {
            productId: sauce.id,
            portion: "0.125",
            maxQuantity: 1,
            preselected: false,
            price: null,
          },
        ],
      },
      venue.cfg.locale,
    );
    const pizza = (await rowsOfProduct(tx, "Pizza"))!;
    const carried = (await readProductModifiers(tx, [pizza])).get(pizza) ?? [];
    await writeProductModifiers(tx, pizza, [
      ...carried.map(({ kind, id }) => ({ kind, id })),
      { kind: "extras", id: list.id },
    ]);
    await republishMenus(tx);
    return { listId: list.id, productId: sauce.id };
  });
}

async function rowsOfProduct(tx: Transaction, name: string) {
  const [product] = await tx
    .select({ id: products.id })
    .from(products)
    .where(eq(products.name, name));
  return product?.id;
}

describe("bound portions with a measured extra the till ordered (plan A1621 PR 7a, Tests)", () => {
  it("keeps a bound pair at one price: 0.01 off the bill shows, and files, 0.01 less", async () => {
    const sauce = await pizzaSauceByWeight();
    const billId = await bill([
      {
        name: "Pizza",
        quantity: "2",
        extras: [{ listId: sauce.listId, picks: [{ productId: sauce.productId, quantity: 1 }] }],
      },
      { name: "Water" },
    ]);
    const extras = (await rowsOf(venue, billId)).filter(
      ({ parentLineId }) => parentLineId !== null,
    );
    expect(
      extras.map(({ quantity, unitPriceGross, lineTotal }) => [
        quantity,
        unitPriceGross,
        lineTotal,
      ]),
    ).toEqual([
      ["0.125", "1.26", "1.26"],
      ["0.125", "1.26", "1.26"],
    ]);
    expect(await shown(billId)).toBe("22.52");
    const pizzas = await inTx(venue, (tx) =>
      tx
        .select({ cohortId: workingOrderLines.cohortId })
        .from(workingOrderLines)
        .where(
          and(
            eq(workingOrderLines.workingOrderId, billId),
            isNull(workingOrderLines.parentLineId),
            eq(workingOrderLines.unitPriceGross, 900),
          ),
        ),
    );
    expect(pizzas).toHaveLength(2);
    expect(pizzas[0]!.cohortId).not.toBeNull();
    expect(pizzas[1]!.cohortId).toBe(pizzas[0]!.cohortId);

    expect((await preview(billId, amount("0.01"))).json).toMatchObject({
      reduction: "0.01",
      billTotal: { before: "22.52", after: "22.51" },
    });
    expect((await give(billId, amount("0.01"))).status).toBe(200);
    expect(await shown(billId)).toBe("22.51");

    expect((await cashPayment(venue, venue.cookie.staff, billId, "22.51")).status).toBe(200);
    expect(await saleTotals(billId)).toEqual([{ total: 2251 }]);
  });
});

/** Two 1.00 dishes bound as one cohort, each with 0.125 of a sauce at 10.08 a unit, as
 * `bill-discounts-filing.test.ts`'s "takes what a filed row of measured extras loses" lays them
 * out: the Pizza and its Olives repriced in place. */
async function boundPairWithSauce(): Promise<string> {
  const billId = await bill([{ name: "Pizza", quantity: "2", olives: 1 }]);
  const lines = await rowsOf(venue, billId);
  await inTx(venue, async (tx) => {
    for (const line of lines) {
      const dish = line.parentLineId === null;
      await tx
        .update(workingOrderLines)
        .set(
          dish
            ? { unitPriceGross: 100, lineTotal: 100 }
            : { unitPriceGross: 1008, quantity: 125, unitPrecision: 3, lineTotal: 126 },
        )
        .where(eq(workingOrderLines.id, line.id));
    }
  });
  const cohorts = await inTx(venue, (tx) =>
    tx
      .select({ cohortId: workingOrderLines.cohortId })
      .from(workingOrderLines)
      .where(
        and(eq(workingOrderLines.workingOrderId, billId), isNull(workingOrderLines.parentLineId)),
      ),
  );
  expect(cohorts).toHaveLength(2);
  expect(new Set(cohorts.map(({ cohortId }) => cohortId)).size).toBe(1);
  expect(cohorts[0]!.cohortId).not.toBeNull();
  return billId;
}

describe("bound portions with a measured extra (plan A1621 PR 7a, Tests)", () => {
  it("previews, shows and files 4.47 for 0.05 off; a further 4.47 brings the bill to 0.00, and 4.48 is refused", async () => {
    const billId = await boundPairWithSauce();
    expect(await shown(billId)).toBe("4.52");

    expect((await preview(billId, amount("0.05"))).json).toMatchObject({
      billTotal: { before: "4.52", after: "4.47" },
    });
    expect((await give(billId, amount("0.05"))).status).toBe(200);
    expect(await shown(billId)).toBe("4.47");

    const before = await untouched(billId);
    expect((await give(billId, amount("4.48"))).json).toMatchObject({
      code: "adjustment.exceeds_amount",
    });
    expect(await untouched(billId)).toEqual(before);
    expect((await preview(billId, amount("4.47"))).json).toMatchObject({
      billTotal: { before: "4.47", after: "0.00" },
    });

    expect((await cashPayment(venue, venue.cookie.staff, billId, "4.47")).status).toBe(200);
    expect(await saleTotals(billId)).toEqual([{ total: 447 }]);
  });

  it("takes the further 4.47 whole", async () => {
    const billId = await boundPairWithSauce();
    await give(billId, amount("0.05"));

    expect((await give(billId, amount("4.47"))).status).toBe(200);
    expect(await shown(billId)).toBe("0.00");
  });
});
