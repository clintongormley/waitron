import { randomUUID } from "node:crypto";
import type { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { listAccountantExport } from "./accountant-export.js";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import { inTx, send, statusOf, type Answer } from "./testing/bill-venue.js";
import { reasonIdOf } from "./testing/cancel-line.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { makeFullInvoice } from "./testing/full-invoice-give-back.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { dishesOf, reopenInPlace, revisionOf, serve } from "./testing/split-after-print-fixture.js";
import "./errors.js";

// Which refunds the accountant's workbook lists under "Refunds with no corrective" once a reopened
// bill's close has filed a correction.

let advanceVenue: AdvanceVenue;
useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const venue = () => advanceVenue.venue;
const steps = settledBillSteps(venue);
const bills = advanceBills(() => advanceVenue);

const CROQUETTES = "Ham croquettes";
const PAELLA = "House paella";
const DISHES = [CROQUETTES, PAELLA, "Bread basket"];
const WINE = "Bottle of wine";
const DAY = 86_400_000;

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);
const dayOf = (at: number) => new Date(at).toISOString().slice(0, 10);

async function partyOf(billId: string) {
  const [bill] = await venue().db.select().from(workingOrders).where(eq(workingOrders.id, billId));
  return bill!.partyId!;
}

/** `billId` paid by `pays`, everything on it served but `unserved`. */
async function paid(
  billId: string,
  pays: readonly [method: "cash" | "keyed", amount: string][],
  unserved: readonly string[] = [],
) {
  for (const [method, amount] of pays)
    ok(
      await bills.cash(
        billId,
        amount,
        method === "cash" ? {} : { method: "card", entry: "manual", tendered: undefined },
      ),
    );
  expect(await statusOf(venue(), billId)).toBe("settled");
  const partyId = await partyOf(billId);
  const served = (await dishesOf(venue(), billId)).filter(({ name }) => !unserved.includes(name));
  if (served.length)
    ok(await serve(venue(), { partyId }, billId, ...served.map(({ name }) => name)));
  return { billId, partyId };
}

const paidTable = async (
  pays: Parameters<typeof paid>[1] = [["cash", "28.90"]],
  unserved = [CROQUETTES],
) => paid(await bills.seated(...DISHES), pays, unserved);

/** Finish table, taking off each dish `unserved` names, with its Refund ticked. */
async function finish(
  { billId, partyId }: { billId: string; partyId: string },
  unserved: readonly string[],
  app: Hono = venue().app,
) {
  const cancellations = [];
  for (const dish of await dishesOf(venue(), billId)) {
    if (!unserved.includes(dish.name)) continue;
    const path = `/api/parties/${partyId}/lines/${dish.id}/cancellation?finish=true`;
    const { json } = await send(app, venue().cookie, "GET", path);
    cancellations.push({
      lineId: dish.id,
      quantity: "1.000",
      expectedBillRevision: json.billRevision,
      expectedContext: json.context,
      preparationStarted: false,
      refundHandoff: true,
      reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, REASONS.houseVoid)),
    });
  }
  return send(app, venue().cookie, "POST", `/api/parties/${partyId}/finish`, {
    submissionId: randomUUID(),
    expectedPartyRevision: revisionOf(venue(), partyId),
    expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, billId))],
    cancellations,
    approver: { personId: venue().adminId, pin: "1234" },
  });
}

const balanceOf = (billId: string) =>
  inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));
const paymentsOf = async (billId: string) => (await balanceOf(billId)).payments.map(({ id }) => id);

/** Gives back `amount` of the bill's payment `index`, as the till's Refund for overpaid money. */
async function refundOverpaid(
  billId: string,
  amount: string,
  { index = 0, ...more }: { index?: number } & Parameters<typeof steps.refund>[3] = {},
) {
  const paymentId = (await paymentsOf(billId))[index]!;
  ok(await steps.refund(billId, paymentId, amount, { overpaid: true, ...more }));
}

/** Gives `amount` back by Give money back's "An amount", while the box's records need checking, so
 * that it files nothing. */
async function amountUncorrected(billId: string, amount: string, saleId?: string) {
  const unsound = vi.spyOn(venue().backend, "checkIntegrity").mockResolvedValue({
    ok: false,
    issues: [{ code: "chain.hash_mismatch", params: {} }],
  } as unknown as Awaited<ReturnType<ReturnType<typeof venue>["backend"]["checkIntegrity"]>>);
  try {
    await bills.giveBack(saleId ?? (await bills.restId(billId)), amount);
  } finally {
    unsound.mockRestore();
  }
}

/** The corrections filed for the bill's own receipt or the full invoice it became. */
const correctionsOf = async (billId: string) =>
  venue()
    .db.all<{ total: number }>(
      sql`select s.total from bill_reopenings r join sales s on s.id = r.corrective_sale_id
        where r.working_order_id = ${billId} order by r.rowid`,
    )
    .map(({ total }) => total);

/** The bill's rows of the workbook made from `from` to `to`, a wide range unless given. */
async function listed(
  billId: string,
  from = dayOf(Date.now() - 2 * DAY),
  to = dayOf(Date.now() + 2 * DAY),
) {
  const saleIds = [await bills.restId(billId), ...(await bills.advancesOf(billId))];
  const { refundsWithoutCorrective } = await inTx(venue(), (tx) =>
    listAccountantExport(tx, { from, to }),
  );
  return refundsWithoutCorrective
    .filter((row) => saleIds.includes(row.saleId))
    .map(({ amount, vat }) => ({ amount, vat }));
}

const at10 = (amount: string, base: string, tax: string) => ({
  amount,
  vat: [{ rate: "10.00", base, tax }],
});

describe("a refund a reopened bill's correction covers", () => {
  it.each([
    ["cash", {}],
    ["keyed", { manualConfirmed: true }],
  ] as const)("is not listed when paid by %s", async (method, more) => {
    const table = await paidTable([[method, "28.90"]]);
    ok(await finish(table, [CROQUETTES]));
    await refundOverpaid(table.billId, "7.80", more);

    expect(await correctionsOf(table.billId)).toEqual([-780]);
    expect(await listed(table.billId)).toEqual([]);
  });

  it("is not listed when given back in two parts, from two payments", async () => {
    const table = await paidTable([
      ["cash", "14.45"],
      ["cash", "14.45"],
    ]);
    ok(await finish(table, [CROQUETTES]));
    await refundOverpaid(table.billId, "5.00");
    await refundOverpaid(table.billId, "2.80", { index: 1 });

    expect(await correctionsOf(table.billId)).toEqual([-780]);
    expect(await listed(table.billId)).toEqual([]);
  });

  it("is not listed when the correction names the full invoice the receipt became", async () => {
    const table = await paidTable();
    const { invoiceSaleId } = await makeFullInvoice(
      venue().app,
      venue().cookie,
      await bills.restId(table.billId),
    );
    ok(await finish(table, [CROQUETTES]));
    await refundOverpaid(table.billId, "7.80");

    expect(await correctionsOf(table.billId)).toEqual([-780]);
    expect(await bills.correctivesAgainst(invoiceSaleId)).toHaveLength(1);
    expect(await listed(table.billId)).toEqual([]);
  });

  it("is not listed on a bill of two VAT rates, the rest kept as a tip", async () => {
    const table = await paid(
      await bills.seatedTakeaway(WINE, "Salad"),
      [["cash", "33.00"]],
      ["Salad"],
    );
    ok(await finish(table, ["Salad"]));
    await refundOverpaid(table.billId, "5.00");
    ok(
      await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${table.billId}/overpaid/keep-as-tip`,
        { submissionId: randomUUID(), overpaid: "6.00" },
      ),
    );

    expect(await correctionsOf(table.billId)).toEqual([-1100]);
    expect(await listed(table.billId)).toEqual([]);
  });

  it("is in neither month's list when the correction is filed the month after the refund", async () => {
    // Reopened and refunded today; the rest goes back, and the correction is filed, 40 days on.
    const table = await paidTable();
    ok(await reopenInPlace(venue(), table.billId));
    ok(await steps.discountDish(table.billId, PAELLA, "3.00"));
    await refundOverpaid(table.billId, "1.00");
    const thisMonth = [dayOf(Date.now() - 2 * DAY), dayOf(Date.now() + DAY)] as const;
    const later = Date.now() + 40 * DAY;
    const nextMonth = [dayOf(later - DAY), dayOf(later + DAY)] as const;
    expect(await listed(table.billId, ...thisMonth)).toEqual([at10("1.00", "0.91", "0.09")]);

    await refundOverpaid(table.billId, "2.00", { app: venue().appWith({ clock: clockAt(later) }) });

    expect(await correctionsOf(table.billId)).toEqual([-300]);
    expect(await listed(table.billId, ...thisMonth)).toEqual([]);
    expect(await listed(table.billId, ...nextMonth)).toEqual([]);
    const saleId = await bills.restId(table.billId);
    const invoicesOf = async (range: readonly [string, string]) =>
      (
        await inTx(venue(), (tx) => listAccountantExport(tx, { from: range[0], to: range[1] }))
      ).invoices.filter((row) => [row.id, row.correctsSaleId].includes(saleId));
    expect((await invoicesOf(thisMonth)).map(({ total }) => total)).toEqual(["28.90"]);
    expect((await invoicesOf(nextMonth)).map(({ total }) => total)).toEqual(["-3.00"]);
  });
});

describe("a refund no correction covers", () => {
  it("is listed on a bill never reopened", async () => {
    const { billId } = await paidTable();
    await amountUncorrected(billId, "7.80");

    expect(await listed(billId)).toEqual([at10("7.80", "7.09", "0.71")]);
  });

  it("is listed while the reopened bill's correction is not filed yet", async () => {
    const { billId } = await paidTable();
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, PAELLA, "3.00"));
    await refundOverpaid(billId, "1.00");

    expect(await correctionsOf(billId)).toEqual([]);
    expect(await listed(billId)).toEqual([at10("1.00", "0.91", "0.09")]);
  });

  it("is listed alone on a bill whose earlier refund a correction covers", async () => {
    const table = await paidTable();
    ok(await finish(table, [CROQUETTES]));
    await refundOverpaid(table.billId, "7.80");
    await amountUncorrected(table.billId, "5.00");

    expect(await correctionsOf(table.billId)).toEqual([-780]);
    expect(await listed(table.billId)).toEqual([at10("5.00", "4.55", "0.45")]);
  });

  it("is listed at the VAT rate left after a correction took the other off", async () => {
    const table = await paid(
      await bills.seatedTakeaway(WINE, "Salad"),
      [["cash", "33.00"]],
      ["Salad"],
    );
    ok(await finish(table, ["Salad"]));
    await refundOverpaid(table.billId, "11.00");
    await amountUncorrected(table.billId, "5.00");

    expect(await listed(table.billId)).toEqual([
      { amount: "5.00", vat: [{ rate: "21.00", base: "4.13", tax: "0.87" }] },
    ]);
  });
});

describe("refunds that reach a payment on account", () => {
  it("are not listed when the reopened bill's corrections cover them, and a plain one after them is", async () => {
    const billId = await bills.seated("Salad bowl", ["Small plate", "3"]);
    const advanceId = await bills.advance(billId, "20.00");
    ok(await bills.cash(billId, "15.00"));
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, "Salad bowl", "9.00"));
    const { payments } = await balanceOf(billId);
    const onAccount = payments.findIndex((payment) => payment.saleId === advanceId);
    await refundOverpaid(billId, "5.00", { index: 1 - onAccount });
    await refundOverpaid(billId, "4.00", { index: onAccount });
    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(await listed(billId)).toEqual([]);

    await amountUncorrected(billId, "10.00");
    expect(await listed(billId)).toEqual([at10("10.00", "9.09", "0.91")]);
  });

  it("stay unlisted once a later correction credits the payment on account", async () => {
    const billId = await bills.seated("Salad bowl", ["Small plate", "3"]);
    await bills.advance(billId, "20.00");
    ok(await bills.cash(billId, "15.00"));
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, "Salad bowl", "9.00"));
    await refundOverpaid(billId, "9.00", { index: 1 });
    expect(await listed(billId)).toEqual([]);
    await bills.giveBack(await bills.restId(billId), "12.00");

    expect(await listed(billId)).toEqual([]);
  });

  it("is listed until its reopening is corrected when the payment on account was credited first", async () => {
    const billId = await bills.seated("Salad bowl", ["Small plate", "3"]);
    const advanceId = await bills.advance(billId, "20.00");
    ok(await bills.cash(billId, "15.00"));
    await bills.giveBack(await bills.restId(billId), "17.00");
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, "Small plate", "3.00"));
    const { payments } = await balanceOf(billId);
    const index = payments.findIndex((payment) => payment.saleId === advanceId);
    await refundOverpaid(billId, "1.00", { index });
    expect(await correctionsOf(billId)).toEqual([]);
    expect(await listed(billId)).toEqual([at10("1.00", "0.91", "0.09")]);
    await refundOverpaid(billId, "2.00", { index });

    expect(await correctionsOf(billId)).toEqual([-300]);
    expect(await listed(billId)).toEqual([]);
  });
});

describe("on a bill the day close settled with money over", () => {
  // 28.90, 26.70 paid, 18.90 taken off the paella: 16.70 over a 10.00 receipt.
  const closedOver = async () => {
    const billId = await bills.seated(...DISHES);
    ok(await bills.cash(billId, "26.70"));
    ok(await steps.discountDish(billId, PAELLA, "18.90"));
    await closeBillOnNextDay(venue(), billId);
    expect(await statusOf(venue(), billId)).toBe("settled");
    return billId;
  };

  it("lists a refund of the receipt's own money that filed nothing", async () => {
    const billId = await closedOver();
    await amountUncorrected(billId, "5.00");

    expect(await listed(billId)).toEqual([at10("5.00", "4.55", "0.45")]);
  });

  it("does not list that refund once a reopening puts the money over in its place", async () => {
    const billId = await closedOver();
    await amountUncorrected(billId, "5.00");
    ok(await reopenInPlace(venue(), billId));
    const { overpaid } = await balanceOf(billId);
    expect(overpaid).toBe("11.70");
    await refundOverpaid(billId, "11.70");

    expect(await statusOf(venue(), billId)).toBe("settled");
    expect(await listed(billId)).toEqual([]);
  });

  it("does not list what goes back once it is reopened and corrected", async () => {
    const billId = await closedOver();
    ok(await reopenInPlace(venue(), billId));
    ok(await steps.discountDish(billId, CROQUETTES, "7.80"));
    await refundOverpaid(billId, "24.50");

    expect(await correctionsOf(billId)).toEqual([-780]);
    expect(await listed(billId)).toEqual([]);
  });
});

it("does not list a refund the guest has paid again", async () => {
  const { billId } = await paidTable([["cash", "28.90"]], []);
  await amountUncorrected(billId, "5.00");
  ok(await reopenInPlace(venue(), billId));
  ok(await bills.cash(billId, "5.00"));

  expect(await correctionsOf(billId)).toEqual([]);
  expect(await listed(billId)).toEqual([]);
});

it("lists a refund that filed nothing on a receipt since made a full invoice", async () => {
  const { billId } = await paidTable();
  await amountUncorrected(billId, "5.00");
  await makeFullInvoice(venue().app, venue().cookie, await bills.restId(billId));

  expect(await listed(billId)).toEqual([at10("5.00", "4.55", "0.45")]);
});

it("lists only the part of a refund the correction of a later reopening does not cover", async () => {
  const { billId } = await paidTable([["cash", "28.90"]], []);
  await amountUncorrected(billId, "5.00");
  ok(await reopenInPlace(venue(), billId));
  ok(await steps.discountDish(billId, PAELLA, "3.00"));
  expect(await listed(billId)).toEqual([at10("5.00", "4.55", "0.45")]);
  await steps.closeReopenedByPrint(billId);

  expect(await correctionsOf(billId)).toEqual([-300]);
  expect(await listed(billId)).toEqual([at10("2.00", "1.82", "0.18")]);
});

it("lists each of two refunds of one receipt that filed nothing, whole", async () => {
  const { billId } = await paidTable();
  await amountUncorrected(billId, "5.00");
  await amountUncorrected(billId, "2.00");

  expect((await listed(billId)).map(({ amount }) => amount)).toEqual(["5.00", "2.00"]);
});

it("leaves a Correct invoice refund out, and lists the one after it that filed nothing", async () => {
  const { billId } = await paidTable();
  await bills.giveBack(await bills.restId(billId), "5.00");
  expect(await listed(billId)).toEqual([]);
  await amountUncorrected(billId, "2.00");
  expect(await listed(billId)).toEqual([at10("2.00", "1.82", "0.18")]);
});
