import { readVisibleOrder } from "./orders-detail.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { billReopenings, sales, workingOrders } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal } from "@waitron/shared";
import type { GiveBackView } from "./give-back-read.js";
import { applyAdjustment } from "./adjustments-apply.js";
import { moveDishes } from "./bill-actions.js";
import { readBillBalance } from "./bill-balance.js";
import { readBillEditState } from "./bill-editing.js";
import { settleFromProviderRow } from "./bill-payments-loop.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { readFindBill } from "./find-bill-bills.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { advanceBills, provisionAdvanceVenue, type AdvanceVenue } from "./testing/advance-bills.js";
import {
  capturedPendingPayment,
  fiscalRecordCount,
  inTx,
  partyRevisionOf,
  seatedWith,
  send,
  statusOf,
  takeContribution,
  type Answer,
} from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  GIVE_AWAY_REASON,
  cancelItemHttp,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { clockAtIso } from "./testing/later-sale-date-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  dishesOf,
  printed,
  reopenInPlace,
  revisionOf,
} from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { readOrderRevision } from "./working-order-context.js";
import "./errors.js";

// A goodwill refund files its own correction; a later reopening's close counts it as part of the
// bill as last closed, so the guest keeps the money (watcher, 14 Dec, option 1).
let advanceVenue: AdvanceVenue;
let flan: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    advanceVenue = await provisionAdvanceVenue(db);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    flan = await inTx(advanceVenue.venue, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Croquettes'`,
      );
      const product = await createProduct(tx, {
        categoryId: categoryId!,
        name: "Flan",
        customerName: { es: "Flan (customer)" },
        kitchenName: "FLAN",
        pricingUnit: "each",
        unitPrice: "6.50",
      });
      return (await offerProducts(tx, { zone: "tables" })).offerFor(product.id);
    });
  },
});

const venue = () => advanceVenue.venue;
const { settledCardBill, tenderOf, discountDish, billDiscount, refund } = settledBillSteps(venue);
const {
  advance,
  giveBack,
  keptAndDeclared,
  payRest,
  press,
  pressBody,
  previewGiveBack,
  seated,
  seatedTakeaway,
} = advanceBills(() => advanceVenue);

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);
const refusal = ({ status, json }: Answer) => ({ status, code: json.code, params: json.params });
const holdsGoodwill = (workingOrderId: string) => ({
  status: 409,
  code: "bill.dish_holds_goodwill",
  params: { workingOrderId },
});

/** A €30.00 card bill, settled, €10.00 of it given back to the card as goodwill, then reopened. */
async function reopenedAfterGoodwill() {
  const bill = await settledCardBill();
  const saleId = await ownSale(bill.tabId);
  await giveBack(saleId, "10.00", (await tenderOf(bill.cardId)).id);
  expect(await correctionTotals(saleId)).toEqual(["-10.00"]);
  ok(await reopenInPlace(venue(), bill.tabId));
  return { ...bill, saleId };
}

async function ownSale(billId: string): Promise<string> {
  const [own] = await inTx(venue(), (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return own!.id;
}

/** The totals of the corrections of `saleId`, oldest first. */
async function correctionTotals(saleId: string): Promise<string[]> {
  const rows = venue().db.all<{ total: number }>(
    sql`select total from sales where corrects_sale_id = ${saleId} order by rowid`,
  );
  return rows.map(({ total }) => (total / 100).toFixed(2));
}

const close = async (billId: string, how: "unchanged" | "print") =>
  send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
    how,
    expectedRevision: await billRevisionOf(venue(), billId),
  });

const closedHowOf = (billId: string) =>
  inTx(venue(), (tx) =>
    tx
      .select({ how: billReopenings.closedHow, corrective: billReopenings.correctiveSaleId })
      .from(billReopenings)
      .where(eq(billReopenings.workingOrderId, billId)),
  );

/** The corrections of `saleId` as filed, oldest first: each one's total, its base and VAT by rate,
 * and its lines' gross, each with the row it names, by name and by the receipt or the correction,
 * counted from 1, that holds it. */
function corrections(saleId: string) {
  const { db } = venue();
  const money = (cents: number) => (cents / 100).toFixed(2);
  const filed = db.all<{ id: string; total: number; vat: string }>(
    sql`select id, total, vat_breakdown as vat from sales
      where corrects_sale_id = ${saleId} order by rowid`,
  );
  const holders = [saleId, ...filed.map(({ id }) => id)];
  return filed.map(({ id, total, vat }) => ({
    total: money(total),
    vat: (JSON.parse(vat) as { rate: string; base: string; tax: string }[]).map(
      ({ rate, base, tax }) => [rate, base, tax],
    ),
    lines: db
      .all<{ name: string; gross: number; named: string | null; holder: string | null }>(
        sql`select line.name, line.line_gross as gross, named.name as named,
            named.sale_id as holder
          from sale_lines line left join sale_lines named on named.id = line.corrects_line_id
          where line.sale_id = ${id} order by line.line_no`,
      )
      .map(({ name, gross, named, holder }) => [
        name,
        money(gross),
        named === null ? "adds" : `${named}, ${holders.indexOf(holder!) || "receipt"}`,
      ]),
  }));
}

const closedMoneyOf = async (billId: string) =>
  (await inTx(venue(), (tx) => closedBillMoney(tx, [billId]))).get(billId);

/** Cancels the last dish named `name` on the reopened bill, its charge with it; the answer. */
async function cancelDishAnswer(billId: string, name: string) {
  const dish = (await dishesOf(venue(), billId)).filter((row) => row.name === name).at(-1)!;
  return cancelItemHttp(venue().db, venue().app, venue().cookie, billId, dish.lineNo, "1", {
    reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, CANCEL_REASON)),
  });
}

/** {@link cancelDishAnswer}, checked to have succeeded. */
const cancelDish = async (billId: string, name: string) => ok(await cancelDishAnswer(billId, name));

/** Adds one €6.50 Flan to the bill and sends it, through the till's routes. */
const sendFlan = (partyId: string, billId: string) => sendDish(partyId, billId, flan);

async function sendDish(
  partyId: string,
  billId: string,
  menuItemId: string,
  release: "fire" | "hold" = "fire",
) {
  const saved = await send(venue().app, venue().cookie, "PUT", `/api/parties/${partyId}/drafts`, {
    billId,
    draftId: null,
    revision: 0,
    expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
    lines: [{ menuItemId, quantity: "1" }],
  });
  ok(saved);
  const draft = saved.json.draft as { id: string; revision: number; lines: { id: string }[] };
  ok(
    await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/parties/${partyId}/drafts/${draft.id}/submit`,
      {
        dining: "eat_in",
        submissionId: randomUUID(),
        expectedPartyRevision: await partyRevisionOf(venue(), billId),
        draftRevision: draft.revision,
        groups: [{ lineIds: [draft.lines[0]!.id], release }],
        expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
      },
    ),
  );
}

describe("closing a bill reopened after a goodwill refund", () => {
  it("says in Bills, as in Pay, that nothing is owed", async () => {
    const { tabId } = await reopenedAfterGoodwill();
    const bill = await inTx(venue(), (tx) => readFindBill(tx, tabId));
    expect(bill).toMatchObject({ total: "30.00", paid: "20.00", stillOwed: "0.00" });
    const pay = await inTx(venue(), (tx) => readBillBalance(tx, tabId, { now: null }));
    expect(pay.outstanding).toBe("0.00");
  });

  it("closes with Close, no changes, filing nothing", async () => {
    const { tabId, saleId } = await reopenedAfterGoodwill();
    const filed = fiscalRecordCount(venue());

    ok(await close(tabId, "unchanged"));

    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await correctionTotals(saleId)).toEqual(["-10.00"]);
    expect(await closedHowOf(tabId)).toEqual([{ how: "unchanged", corrective: null }]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("prints with nothing changed, filing nothing, so the guest keeps the goodwill", async () => {
    const { tabId, saleId } = await reopenedAfterGoodwill();
    const filed = fiscalRecordCount(venue());

    ok(await close(tabId, "print"));

    expect(await correctionTotals(saleId)).toEqual(["-10.00"]);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await closedHowOf(tabId)).toEqual([{ how: "printed", corrective: null }]);
  });

  it("prints a €6.50 dish added as one correction of €6.50, the goodwill still given", async () => {
    const { tabId, partyId, saleId } = await reopenedAfterGoodwill();
    await sendFlan(partyId, tabId);
    const filed = fiscalRecordCount(venue());

    ok(await close(tabId, "print"));

    expect(fiscalRecordCount(venue())).toBe(filed + 1);
    expect(await correctionTotals(saleId)).toEqual(["-10.00", "6.50"]);
    const [restated] = venue().db.all<{ total: number | null }>(
      sql`select restated_total as total from sales where corrects_sale_id = ${saleId}
        order by rowid desc limit 1`,
    );
    expect(restated).toEqual({ total: 2650 });
  });
});

/** Gives `amount` of `saleId`'s closed bill's overpayment back as paid on top on `way`, as Give
 * money back's preview answers it, a card's refund confirmed as hand-keyed. */
async function giveBackOnTop(saleId: string, amount: string, way = "cash") {
  const body = await pressBody(saleId, amount, way, { purpose: "extra" });
  ok(await press(saleId, { ...body, ...(way === "cash" ? {} : { manualConfirmed: true }) }));
}

/** A €30.00 card bill, settled, then reopened for a €6.50 Flan paid in cash, which closed it. */
async function closedWithFlanAdded() {
  const bill = await settledCardBill();
  const saleId = await ownSale(bill.tabId);
  ok(await reopenInPlace(venue(), bill.tabId));
  await sendFlan(bill.partyId, bill.tabId);
  const flanCashId = await takeContribution(venue(), bill.tabId, "6.50", { method: "cash" });
  expect(await statusOf(venue(), bill.tabId)).toBe("settled");
  expect(await correctionTotals(saleId)).toEqual(["6.50"]);
  return { ...bill, saleId, flanCashId };
}

const FLAN_ADDED = {
  total: "6.50",
  vat: [["10.00", "5.91", "0.59"]],
  lines: [["Flan", "6.50", "adds"]],
};

describe("goodwill on a bill closed again after a reopening added a dish", () => {
  it("files the €10.00 given back, so the bill owes nothing", async () => {
    const { tabId, cardId, saleId } = await closedWithFlanAdded();

    await giveBack(saleId, "10.00", (await tenderOf(cardId)).id);

    expect(corrections(saleId)).toEqual([
      FLAN_ADDED,
      {
        total: "-10.00",
        vat: [["10.00", "-9.09", "-0.91"]],
        lines: [
          ["Octopus", "-5.48", "Octopus, receipt"],
          ["Croquettes", "-2.74", "Croquettes, receipt"],
          ["Flan", "-1.78", "Flan, 1"],
        ],
      },
    ]);
    expect(await closedMoneyOf(tabId)).toEqual({ kept: 2650, owed: 0 });
  });

  it("files the added dish cancelled on a second reopening against the row that added it, €6.50 due to the guest", async () => {
    const { tabId, saleId } = await closedWithFlanAdded();
    ok(await reopenInPlace(venue(), tabId));
    await cancelDish(tabId, "Flan");

    ok(await close(tabId, "print"));

    expect(corrections(saleId)).toEqual([
      FLAN_ADDED,
      {
        total: "-6.50",
        vat: [["10.00", "-5.91", "-0.59"]],
        lines: [["Flan", "-6.50", "Flan, 1"]],
      },
    ]);
    expect(await closedMoneyOf(tabId)).toEqual({ kept: 3650, owed: -650 });
  });

  it("files €2.00 off the added dish on a later reopening, refuses goodwill until that €2.00 is back, then files goodwill over what is left", async () => {
    const { tabId, cardId, saleId, flanCashId } = await closedWithFlanAdded();
    const card = (await tenderOf(cardId)).id;
    await giveBack(saleId, "10.00", card);
    ok(await reopenInPlace(venue(), tabId));
    ok(await discountDish(tabId, "Flan", "2.00"));
    ok(await close(tabId, "print"));
    expect(await closedMoneyOf(tabId)).toEqual({ kept: 2650, owed: -200 });
    const goodwill = { purpose: "goodwill", amount: "3.00", extra: "0.00", way: card };

    expect(refusal(await previewGiveBack(saleId, goodwill))).toEqual({
      status: 409,
      code: "give_back.overpaid_first",
      params: { money: "2.00" },
    });
    ok(await refund(tabId, flanCashId, "2.00", { overpaid: true }));
    await giveBack(saleId, "3.00", card);

    expect(corrections(saleId).slice(2)).toEqual([
      {
        total: "-2.00",
        vat: [["10.00", "-1.82", "-0.18"]],
        lines: [["Flan", "-2.00", "Flan, 1"]],
      },
      {
        total: "-3.00",
        vat: [["10.00", "-2.73", "-0.27"]],
        lines: [
          ["Octopus", "-1.64", "Octopus, receipt"],
          ["Croquettes", "-0.82", "Croquettes, receipt"],
          ["Flan", "-0.54", "Flan, 1"],
        ],
      },
    ]);
    expect(await closedMoneyOf(tabId)).toEqual({ kept: 2150, owed: 0 });
  });
});

describe("goodwill on a bill reopened after its receipt took an advance off", () => {
  /** Three €20.00 Salad bowls and a €1.05 Bread roll, €19.00 of it paid in advance on a receipt of
   * its own and the rest in cash. */
  async function paidWithAdvance() {
    const tabId = await seated("Salad bowl", "Salad bowl", "Salad bowl", "Bread roll");
    await advance(tabId, "19.00");
    await payRest(tabId, "42.05");
    return { tabId, saleId: await ownSale(tabId) };
  }

  /** {@link paidWithAdvance}, then reopened for a €5.00 Small plate paid in cash, which closed it. */
  async function closedWithPlateAdded() {
    const bill = await paidWithAdvance();
    ok(await reopenInPlace(venue(), bill.tabId));
    const [party] = await inTx(venue(), (tx) =>
      tx
        .select({ id: workingOrders.partyId })
        .from(workingOrders)
        .where(eq(workingOrders.id, bill.tabId)),
    );
    await sendDish(party!.id!, bill.tabId, advanceVenue.offerFor("Small plate"));
    const plateCashId = await takeContribution(venue(), bill.tabId, "5.00", { method: "cash" });
    expect(await statusOf(venue(), bill.tabId)).toBe("settled");
    return { ...bill, plateCashId };
  }

  const PLATE_ADDED = {
    total: "5.00",
    vat: [["10.00", "4.55", "0.45"]],
    lines: [["Small plate", "5.00", "adds"]],
  };

  it("refuses goodwill until the cancelled roll's €1.05 is back, then files goodwill over the salads", async () => {
    const { tabId, saleId } = await paidWithAdvance();
    ok(await reopenInPlace(venue(), tabId));
    await cancelDish(tabId, "Bread roll");
    ok(await close(tabId, "print"));

    expect(
      refusal(await previewGiveBack(saleId, { purpose: "goodwill", amount: "10.00" })),
    ).toEqual({ status: 409, code: "give_back.overpaid_first", params: { money: "1.05" } });
    await giveBackOnTop(saleId, "1.05");
    await giveBack(saleId, "10.00");

    expect(corrections(saleId)).toEqual([
      {
        total: "-1.05",
        vat: [["10.00", "-0.95", "-0.10"]],
        lines: [["Bread roll", "-1.05", "Bread roll, receipt"]],
      },
      {
        total: "-10.00",
        vat: [["10.00", "-9.10", "-0.90"]],
        lines: [
          ["Salad bowl", "-4.50", "Salad bowl, receipt"],
          ["Salad bowl", "-4.50", "Salad bowl, receipt"],
          ["Salad bowl", "-1.00", "Salad bowl, receipt"],
        ],
      },
    ]);
    expect(await closedMoneyOf(tabId)).toEqual({ kept: 3100, owed: 0 });
  });

  it("files goodwill after a dish was added", async () => {
    const { tabId, saleId } = await closedWithPlateAdded();

    await giveBack(saleId, "10.00");

    expect(corrections(saleId)).toEqual([
      PLATE_ADDED,
      {
        total: "-10.00",
        vat: [["10.00", "-9.09", "-0.91"]],
        lines: [
          ["Salad bowl", "-3.34", "Salad bowl, receipt"],
          ["Salad bowl", "-3.33", "Salad bowl, receipt"],
          ["Salad bowl", "-3.33", "Salad bowl, receipt"],
        ],
      },
    ]);
    expect(await closedMoneyOf(tabId)).toEqual({ kept: 3705, owed: 0 });
  });

  it("refuses goodwill and Dishes after a dish was added and then cancelled until its €5.00 is back, then files goodwill over the salads", async () => {
    const { tabId, saleId, plateCashId } = await closedWithPlateAdded();
    ok(await reopenInPlace(venue(), tabId));
    await cancelDish(tabId, "Small plate");
    ok(await close(tabId, "print"));

    const refused = await previewGiveBack(saleId, {
      purpose: "goodwill",
      amount: "10.00",
      extra: "0.00",
      way: "cash",
    });

    expect(refusal(refused)).toEqual({
      status: 409,
      code: "give_back.overpaid_first",
      params: { money: "5.00" },
    });
    const read = await send(
      venue().app,
      venue().cookie,
      "GET",
      `/api/transactions/${saleId}/give-back`,
    );
    const lines = (read.json as unknown as GiveBackView).lines;
    const salad = lines.find((line) => line.available)!;
    expect(
      refusal(
        await previewGiveBack(saleId, {
          purpose: "dishes",
          lineIds: [salad.id],
          amount: "5.00",
          extra: "0.00",
          way: "cash",
        }),
      ),
    ).toEqual({ status: 409, code: "give_back.overpaid_first", params: { money: "5.00" } });
    ok(await refund(tabId, plateCashId, "5.00", { overpaid: true }));
    await giveBack(saleId, "10.00");

    expect(corrections(saleId)).toEqual([
      PLATE_ADDED,
      {
        total: "-5.00",
        vat: [["10.00", "-4.55", "-0.45"]],
        lines: [["Small plate", "-5.00", "Small plate, 1"]],
      },
      {
        total: "-10.00",
        vat: [["10.00", "-9.09", "-0.91"]],
        lines: [
          ["Salad bowl", "-3.98", "Salad bowl, receipt"],
          ["Salad bowl", "-3.97", "Salad bowl, receipt"],
          ["Salad bowl", "-2.05", "Salad bowl, receipt"],
        ],
      },
    ]);
    expect(await closedMoneyOf(tabId)).toEqual({ kept: 3205, owed: 0 });
  });
});

/** Gives the bill's dish `name` away, all of it, through the till's adjustment route. */
async function giveAway(billId: string, name: string) {
  const line = (await dishesOf(venue(), billId)).find((row) => row.name === name)!;
  return send(venue().app, venue().cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
    submissionId: randomUUID(),
    expectedRevision: await billRevisionOf(venue(), billId),
    expectedEdit: await inTx(venue(), (tx) => readBillEditState(tx, billId)),
    lineId: line.id,
    reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
    action: "comp",
    note: null,
  });
}

/** What can change on the bill `billId` when a give-away is refused: its revision, and each dish's
 * adjustments. */
async function billState(billId: string) {
  return {
    revision: await billRevisionOf(venue(), billId),
    adjustments: venue().db.all(sql`select id from adjustments where working_order_id = ${billId}`),
  };
}

describe("giving a dish away on a bill reopened after a goodwill refund", () => {
  it.each([
    ["Octopus", "€6.67 of the goodwill, €20.00 to give away"],
    ["Croquettes", "€3.33 of the goodwill, €10.00 to give away"],
  ])("refuses giving the %s away, as it holds %s", async (name) => {
    const { tabId, saleId } = await reopenedAfterGoodwill();
    const before = await billState(tabId);
    const filed = fiscalRecordCount(venue());

    expect(refusal(await giveAway(tabId, name))).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });

    expect(await billState(tabId)).toEqual(before);
    expect(fiscalRecordCount(venue())).toBe(filed);
    expect(await statusOf(venue(), tabId)).toBe("open");
    ok(await close(tabId, "unchanged"));
    expect(await correctionTotals(saleId)).toEqual(["-10.00"]);
    expect(await statusOf(venue(), tabId)).toBe("settled");
  });

  it("refuses taking the Octopus off the bill, its charge with it", async () => {
    const { tabId } = await reopenedAfterGoodwill();
    const octopus = (await dishesOf(venue(), tabId)).find((row) => row.name === "Octopus")!;
    const filed = fiscalRecordCount(venue());

    const cancelled = await cancelItemHttp(
      venue().db,
      venue().app,
      venue().cookie,
      tabId,
      octopus.lineNo,
      "1",
      { reasonId: await inTx(venue(), (tx) => reasonIdOf(tx, CANCEL_REASON)) },
    );

    expect(refusal(cancelled)).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });
    expect(fiscalRecordCount(venue())).toBe(filed);
    ok(await close(tabId, "unchanged"));
  });

  it("takes €13.33 off the Octopus, which keeps the €6.67 of goodwill it holds, and not €13.34", async () => {
    const { tabId, saleId } = await reopenedAfterGoodwill();

    expect(refusal(await discountDish(tabId, "Octopus", "13.34"))).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });
    ok(await discountDish(tabId, "Octopus", "13.33"));
    ok(await close(tabId, "print"));

    expect(await correctionTotals(saleId)).toEqual(["-10.00", "-13.33"]);
  });

  it("gives a dish away on a reopened bill that holds no goodwill", async () => {
    const bill = await settledCardBill();
    ok(await reopenInPlace(venue(), bill.tabId));

    ok(await giveAway(bill.tabId, "Octopus"));
  });
});

describe("cutting a dish below its goodwill on a reopened bill with an advance", () => {
  /** The bill `names`, €`paid` of it an advance and the rest in cash, `given` of it given back as
   * goodwill, then reopened. */
  async function reopenedWithAdvance(names: string[], paid: string, rest: string, given: string) {
    const tabId = await seated(...names);
    const advanceId = await advance(tabId, paid);
    await payRest(tabId, rest);
    const saleId = await ownSale(tabId);
    await giveBack(saleId, given);
    ok(await reopenInPlace(venue(), tabId));
    return { tabId, saleId, advanceId };
  }

  const refundAdvance = async (tabId: string, advanceId: string, amount: string) => {
    const { payments } = await inTx(venue(), (tx) =>
      readBillBalance(tx, tabId, { now: new Date() }),
    );
    return refund(tabId, payments.find((payment) => payment.saleId === advanceId)!.id, amount, {
      overpaid: true,
    });
  };

  /** A €45.50 bill holding €10.00 of goodwill, €3.00 off its Burger and €1.00 of its €10.00
   * advance back, so the advance's correction waits for the close. */
  async function waitingCorrection() {
    const bill = await reopenedWithAdvance(
      ["Salad bowl", "Burger", "Soup bowl"],
      "10.00",
      "35.50",
      "10.00",
    );
    ok(await discountDish(bill.tabId, "Burger", "3.00"));
    ok(await refundAdvance(bill.tabId, bill.advanceId, "1.00"));
    return bill;
  }

  async function expectCutRefused(tabId: string, dish: string, amount: string) {
    const before = await billState(tabId);
    expect(refusal(await discountDish(tabId, dish, amount))).toEqual(holdsGoodwill(tabId));
    expect(await billState(tabId)).toEqual(before);
  }

  it("refuses it while the advance's correction waits", async () => {
    const { tabId } = await waitingCorrection();

    await expectCutRefused(tabId, "Salad bowl", "18.00");
  });

  it("refuses it when the cut takes the bill below its advance", async () => {
    const { tabId } = await reopenedWithAdvance(
      ["Salad bowl", "Small plate"],
      "15.00",
      "10.00",
      "5.00",
    );

    await expectCutRefused(tabId, "Salad bowl", "17.00");
  });

  it("allows a cut that leaves the goodwill, while the advance's correction waits, and closes by hand after the refund", async () => {
    const { tabId, saleId, advanceId } = await waitingCorrection();

    ok(await discountDish(tabId, "Soup bowl", "2.00"));

    ok(await refundAdvance(tabId, advanceId, "4.00"));
    ok(await close(tabId, "print"));
    expect(await statusOf(venue(), tabId)).toBe("settled");
    expect(await correctionTotals(advanceId)).toEqual(["-5.00"]);
    expect(await correctionTotals(saleId)).toEqual(["-10.00", "0.00"]);
  });

  it("allows a cut at the wine's rate, though the soups' three rows now come to a cent less before VAT than their receipt's one", async () => {
    const tabId = await seatedTakeaway(["Soup bowl", "3"], "Burger", "Wine");
    await advance(tabId, "10.00");
    await payRest(tabId, "43.50");
    const saleId = await ownSale(tabId);
    ok(await reopenInPlace(venue(), tabId));
    ok(await discountDish(tabId, "Soup bowl", "0.01"));
    ok(await discountDish(tabId, "Burger", "1.00"));
    ok(await close(tabId, "print"));
    await giveBackOnTop(saleId, "1.01");
    await giveBack(saleId, "5.00");
    ok(await reopenInPlace(venue(), tabId));

    ok(await discountDish(tabId, "Wine", "1.00"));
  });
});

// The move Pay for items makes is refused over the goodwill (`bill.dish_holds_goodwill`), so the same
// refusal from the payment's check of the bill it closes (`refuseSourcesNotClosing`) is not reached.
describe("Pay for items on a bill reopened after a goodwill refund", () => {
  it.each([
    ["cash", { method: "cash", tendered: "10.00" }],
    ["a reader card", { method: "card", entry: "reader" }],
  ] as const)(
    "refuses the Croquettes, which hold goodwill, by %s before any money moves",
    async (_, how) => {
      const { tabId, partyId } = await reopenedAfterGoodwill();
      // A Flan keeps the reopened bill owing more than it holds once the Croquettes leave.
      await sendFlan(partyId, tabId);
      const croquettes = (await dishesOf(venue(), tabId)).find((row) => row.name === "Croquettes")!;
      const written = () =>
        venue().db.all(sql`select
          (select count(*) from sales) as sales,
          (select count(*) from bill_payments) as payments,
          (select count(*) from payments) as cards,
          (select count(*) from working_orders) as bills,
          (select group_concat(id || '@' || working_order_id) from working_order_lines) as lines`);
      const before = written();

      const paid = await send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${tabId}/item-payments`,
        {
          submissionId: randomUUID(),
          picks: [{ lineId: croquettes.id }],
          partyId,
          expectedPartyRevision: await partyRevisionOf(venue(), tabId),
          expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, tabId))],
          tip: "0.00",
          applied: "10.00",
          ...how,
        },
      );

      expect(refusal(paid)).toEqual({
        status: 409,
        code: "bill.dish_holds_goodwill",
        params: { workingOrderId: tabId },
      });
      expect(written()).toEqual(before);
      expect(await statusOf(venue(), tabId)).toBe("open");
    },
  );
});

describe("previewing Pay for items on a bill reopened after a goodwill refund, its receipt's discount held again", () => {
  it("refuses the Croquettes, which hold goodwill", async () => {
    const { tabId, partyId } = await reopenedAfterGoodwill();
    ok(await discountDish(tabId, "Octopus", "13.33"));
    ok(await close(tabId, "print"));
    ok(await reopenInPlace(venue(), tabId));
    await sendFlan(partyId, tabId);
    const croquettes = (await dishesOf(venue(), tabId)).find((row) => row.name === "Croquettes")!;

    const preview = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${tabId}/item-payments/preview`,
      { picks: [{ lineId: croquettes.id }], method: "cash", tendered: "100.00" },
    );

    expect(refusal(preview)).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });
  });
});

describe("previewing Pay for items on a reopened bill holding a dish from another reopened bill", () => {
  it("refuses for the other bill, which charges that dish less than its goodwill, also for a dish that never left this one, and the reader payment of it before any money moves", async () => {
    const { partyId, tabId } = await seatedWith(venue(), "Octopus", "Croquettes");
    await sendFlan(partyId, tabId);
    await sendFlan(partyId, tabId);
    const dishes = await dishesOf(venue(), tabId);
    const croquettes = dishes.find((row) => row.name === "Croquettes")!;
    const [, leaving] = dishes.filter((row) => row.name === "Flan");
    const moved = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/bills/${tabId}/move-dishes`,
      {
        partyId,
        expectedPartyRevision: revisionOf(venue(), partyId),
        lineIds: [croquettes.id],
        toBillId: null,
        expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, tabId))],
      },
    );
    ok(moved);
    const paidFrom = moved.json.billId as string;
    ok(await discountDish(paidFrom, "Croquettes", "1.00"));
    await printed(venue(), { partyId, tabId: paidFrom });
    const cardId = await takeContribution(venue(), tabId, "33.00", { method: "card" });
    expect(await statusOf(venue(), tabId)).toBe("settled");
    await giveBack(await ownSale(tabId), "10.00", (await tenderOf(cardId)).id);
    for (const billId of [tabId, paidFrom]) ok(await reopenInPlace(venue(), billId));
    // Straight onto the other bill, past the route's goodwill check: no till route is known to
    // leave this. The first bill still charges, as last closed, the Flan that left it, which holds
    // part of the goodwill.
    await inTx(venue(), async (tx) =>
      moveDishes(tx, venue().cfg, tabId, paidFrom, [leaving!.id], {
        operatorId: venue().operatorId,
        partyId,
        expectedPartyRevision: revisionOf(venue(), partyId),
        expectedEdits: [await readBillEditState(tx, tabId), await readBillEditState(tx, paidFrom)],
        admission: testTradingAdmission(),
      }),
    );
    expect(refusal(await close(tabId, "unchanged"))).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });

    const preview = (lineId: string) =>
      send(
        venue().app,
        venue().cookie,
        "POST",
        `/api/working-orders/${paidFrom}/item-payments/preview`,
        { picks: [{ lineId }], method: "cash", tendered: "100.00" },
      );

    expect(refusal(await preview(leaving!.id))).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });
    // Paying for the Croquettes closes this bill, which closes the first bill before it.
    expect(refusal(await preview(croquettes.id))).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });
    const written = () =>
      venue().db.all(sql`select
        (select count(*) from sales) as sales,
        (select count(*) from bill_payments) as payments,
        (select count(*) from payments) as cards,
        (select group_concat(working_order_id || ':' || coalesce(closed_at, 'open'))
          from bill_reopenings) as reopenings`);
    const before = written();
    const paid = await send(
      venue().app,
      venue().cookie,
      "POST",
      `/api/working-orders/${paidFrom}/item-payments`,
      {
        submissionId: randomUUID(),
        picks: [{ lineId: croquettes.id }],
        partyId,
        expectedPartyRevision: await partyRevisionOf(venue(), paidFrom),
        expectedEdits: [await inTx(venue(), (tx) => readBillEditState(tx, paidFrom))],
        tip: "0.00",
        applied: "9.00",
        method: "card",
        entry: "reader",
      },
    );
    expect(refusal(paid)).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });
    expect(written()).toEqual(before);
  });
});

/** A €30.00 card bill, settled, €5.00 of it given back to the card for the Octopus, which stays on
 * the bill, then reopened. */
async function reopenedAfterDishRefund() {
  const bill = await settledCardBill();
  const saleId = await ownSale(bill.tabId);
  const [octopus] = venue().db.all<{ id: string }>(
    sql`select id from sale_lines where sale_id = ${saleId} and name = 'Octopus'`,
  );
  const ask = { purpose: "dishes", lineIds: [octopus!.id] };
  const body = await pressBody(saleId, "5.00", (await tenderOf(bill.cardId)).id, ask);
  ok(await press(saleId, { ...body, manualConfirmed: true }));
  expect(await correctionTotals(saleId)).toEqual(["-5.00"]);
  ok(await reopenInPlace(venue(), bill.tabId));
  return { ...bill, saleId };
}

describe("a bill reopened after a refund that named a dish and left it on the bill", () => {
  it.each(["unchanged", "print"] as const)(
    "closes by %s with nothing changed, filing nothing, so the guest keeps the refund",
    async (how) => {
      const { tabId, saleId } = await reopenedAfterDishRefund();

      ok(await close(tabId, how));

      expect(await correctionTotals(saleId)).toEqual(["-5.00"]);
      expect(await statusOf(venue(), tabId)).toBe("settled");
    },
  );

  it("refuses giving that dish away, and the bill still closes", async () => {
    const { tabId, saleId } = await reopenedAfterDishRefund();

    expect(refusal(await giveAway(tabId, "Octopus"))).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });

    ok(await close(tabId, "unchanged"));
    expect(await correctionTotals(saleId)).toEqual(["-5.00"]);
  });

  it("refuses cancelling that dish while a discount is more than the rest of the bill", async () => {
    const { tabId } = await reopenedAfterDishRefund();
    ok(await billDiscount(tabId, "14.00"));
    await cancelDish(tabId, "Croquettes");

    expect(refusal(await cancelDishAnswer(tabId, "Octopus"))).toEqual(holdsGoodwill(tabId));
  });

  it("refuses cutting that dish below the refund while a held dish has gone off sale", async () => {
    const { tabId, partyId } = await reopenedAfterDishRefund();
    await sendDish(partyId, tabId, flan, "hold");
    const sell = (active: 0 | 1) =>
      venue().db.run(sql`update products set active = ${active} where name = 'Flan'`);
    sell(0);
    try {
      expect(refusal(await discountDish(tabId, "Octopus", "18.00"))).toEqual(holdsGoodwill(tabId));
    } finally {
      sell(1);
    }
  });

  it("refuses cutting that dish below the refund, and allows a cut of another, while the clock reads before 28-10-2024", async () => {
    const { tabId } = await reopenedAfterDishRefund();
    const app = venue().appWith({ clock: clockAtIso("2024-10-27T12:00:00Z") });

    expect(refusal(await discountDish(tabId, "Octopus", "18.00", app))).toEqual(
      holdsGoodwill(tabId),
    );
    ok(await discountDish(tabId, "Croquettes", "1.00", app));
    expect(await statusOf(venue(), tabId)).toBe("open");
  });

  it("gives away a dish the refund did not name", async () => {
    const { tabId, saleId } = await reopenedAfterDishRefund();

    ok(await giveAway(tabId, "Croquettes"));
    ok(await close(tabId, "print"));

    expect(await correctionTotals(saleId)).toEqual(["-5.00", "-10.00"]);
  });
});

describe("what a bill reopened after a refund owes", () => {
  const moneyOf = async (billId: string) =>
    (await inTx(venue(), (tx) => reopenedBillMoney(tx, [billId]))).get(billId);
  const balanceOf = (billId: string) =>
    inTx(venue(), (tx) => readBillBalance(tx, billId, { now: new Date() }));
  async function partyBillOf(partyId: string, billId: string) {
    const read = await send(venue().app, venue().cookie, "GET", `/api/parties/${partyId}/bills`);
    ok(read);
    return (read.json as unknown as Record<string, unknown>[]).find(
      (bill) => bill.workingOrderId === billId,
    )!;
  }

  describe.each([
    ["€10.00 of goodwill", reopenedAfterGoodwill, 1000],
    ["€5.00 for a dish left on the bill", reopenedAfterDishRefund, 500],
  ])("%s", (_name, reopened, given) => {
    const money = (cents: number) => (cents / 100).toFixed(2);

    it("owes nothing for it, on the bill's balance and the table's bill list", async () => {
      const { tabId, partyId } = await reopened();

      const kept = 3000 - given;
      const order = await inTx(venue(), (tx) => readVisibleOrder(tx, tabId, "all"));
      expect(order.total).toBe(money(kept));
      expect(await moneyOf(tabId)).toEqual({ due: kept, kept, owed: 0 });
      expect(await balanceOf(tabId)).toMatchObject({
        alreadyRefunded: money(given),
        total: "30.00",
        outstanding: "0.00",
        overpaid: "0.00",
      });
      const listed = await partyBillOf(partyId, tabId);
      expect(listed).toMatchObject({ total: "30.00", outstanding: "0.00" });
      expect(listed).not.toHaveProperty("overpaid");
    });

    it("takes no payment for it", async () => {
      const { tabId } = await reopened();

      await expect(
        takeContribution(venue(), tabId, money(given), { method: "cash" }),
      ).rejects.toThrow('"code":"bill.nothing_outstanding"');

      expect(await statusOf(venue(), tabId)).toBe("open");
    });

    it("is overpaid by a €10.00 discount, and closes by hand after the €10.00 goes back", async () => {
      const { tabId, cardId, saleId } = await reopened();

      ok(await discountDish(tabId, "Octopus", "10.00"));

      expect(await statusOf(venue(), tabId)).toBe("open");
      expect(await moneyOf(tabId)).toMatchObject({ owed: -1000 });
      expect(await balanceOf(tabId)).toMatchObject({ outstanding: "-10.00", overpaid: "10.00" });
      ok(await refund(tabId, cardId, "10.00", { overpaid: true }));
      ok(await close(tabId, "print"));
      expect(await statusOf(venue(), tabId)).toBe("settled");
      expect(await correctionTotals(saleId)).toEqual([`-${money(given)}`, "-10.00"]);
      expect(await closedMoneyOf(tabId)).toEqual({ kept: 2000 - given, owed: 0 });
    });
  });

  /** A €28.90 bill, `advances` paid on account and the rest in cash, `given` of it given back as
   * goodwill, then reopened. */
  async function reopenedPaidOnAccount(advances: string[], rest: string, given: string) {
    const billId = await seated("Ham croquettes", "House paella", "Bread basket");
    for (const amount of advances) await advance(billId, amount);
    await payRest(billId, rest);
    await giveBack(await ownSale(billId), given);
    ok(await reopenInPlace(venue(), billId));
    return billId;
  }

  /** Checks the bill shows `given` as already refunded and `outstanding` to pay, and that its total
   * less both is the money it still holds. */
  async function expectAddsUp(billId: string, given: string, outstanding: string) {
    const shown = await balanceOf(billId);
    expect(shown).toMatchObject({ alreadyRefunded: given, outstanding });
    expect((Number(shown.total) - Number(given) - Number(outstanding)).toFixed(2)).toBe(
      (keptAndDeclared(billId).kept / 100).toFixed(2),
    );
  }

  it.each([
    ["the payment on account untouched", ["10.00"], "18.90", "18.90"],
    ["part of the payment on account", ["10.00"], "18.90", "20.00"],
    ["part of two payments on account", ["10.00", "9.00"], "9.90", "24.00"],
  ])("shows the money that went back: %s", async (_name, advances, rest, given) => {
    await expectAddsUp(await reopenedPaidOnAccount(advances, rest, given), given, "0.00");
  });

  it("shows the same money back once a dish is added, or more of the payment on account is refunded", async () => {
    const billId = await reopenedPaidOnAccount(["10.00"], "18.90", "20.00");
    ok(await discountDish(billId, "Bread basket", "0.40"));
    const [onAccount] = (await balanceOf(billId)).payments;
    ok(await refund(billId, onAccount!.id, "0.40", { overpaid: true }));
    ok(await close(billId, "print"));
    ok(await reopenInPlace(venue(), billId));
    await expectAddsUp(billId, "20.00", "0.00");

    const [{ partyId }] = venue().db.all<{ partyId: string }>(
      sql`select party_id as partyId from working_orders where id = ${billId}`,
    ) as [{ partyId: string }];
    await sendFlan(partyId, billId);
    await expectAddsUp(billId, "20.00", "6.50");
    const order = await inTx(venue(), (tx) => readVisibleOrder(tx, billId, "all"));
    expect(order.stillOwed).toBe("6.50");
  });
});

/** Takes 15.00 off the Octopus, which holds 6.67 of the goodwill, straight into the bill, past the
 * route's check. */
async function chargeUnderGoodwill(tabId: string) {
  const octopus = (await dishesOf(venue(), tabId)).find((row) => row.name === "Octopus")!;
  await inTx(venue(), async (tx) =>
    applyAdjustment(
      tx,
      venue().cfg,
      {
        admission: testTradingAdmission(),
        orderId: tabId,
        expectedEdit: await readBillEditState(tx, tabId),
        submissionId: randomUUID(),
        expectedRevision: await readOrderRevision(tx, tabId),
        lineId: octopus.id,
        reasonId: await reasonIdOf(tx, REASONS.house),
        action: "discount_amount",
        amount: decimal("15.00"),
        note: null,
        operatorId: venue().operatorId,
      },
      venue().cfg.locale,
    ),
  );
}

describe("a card captured on a reopened bill already charging a dish less than its goodwill", () => {
  it("keeps the payment, the bill left reopened", async () => {
    const { tabId, partyId, saleId } = await reopenedAfterGoodwill();
    for (let dish = 0; dish < 3; dish += 1) await sendFlan(partyId, tabId);
    await chargeUnderGoodwill(tabId);

    // Such a payment is refused before the card is asked, so this one is written as captured.
    const paymentId = await capturedPendingPayment(venue(), tabId, 450);
    const { db, backend, clock, cfg } = venue();
    const deps = { admission: testTradingAdmission(), db, backend, clock, cfg };
    expect(
      await inTx(venue(), (tx) => settleFromProviderRow(tx, deps, paymentId, new Date())),
    ).toMatchObject({ settled: "received" });

    expect(venue().db.all(sql`select state from bill_payments where id = ${paymentId}`)).toEqual([
      { state: "received" },
    ]);
    expect(await statusOf(venue(), tabId)).toBe("open");
    expect(await correctionTotals(saleId)).toEqual(["-10.00"]);
  });
});

// The close could not file the money: the dish has less left on it than would come off.
describe("money going back on a reopened bill already charging a dish less than its goodwill", () => {
  it.each([
    [
      "a refund",
      (billId: string, cardId: string) => refund(billId, cardId, "15.00", { overpaid: true }),
    ],
    [
      "Keep as tip",
      (billId: string) =>
        send(
          venue().app,
          venue().cookie,
          "POST",
          `/api/working-orders/${billId}/overpaid/keep-as-tip`,
          { submissionId: randomUUID(), overpaid: "15.00" },
        ),
    ],
  ])("refuses %s before anything moves", async (_, ask) => {
    const { tabId, cardId, saleId } = await reopenedAfterGoodwill();
    await chargeUnderGoodwill(tabId);
    const written = () =>
      venue().db.all(sql`select (select count(*) from refunds) as refunds,
        (select count(*) from bill_kept_tips) as tips, (select count(*) from sales) as sales`);
    const before = written();

    expect(refusal(await ask(tabId, cardId))).toEqual({
      status: 409,
      code: "bill.dish_holds_goodwill",
      params: { workingOrderId: tabId },
    });

    expect(written()).toEqual(before);
    expect(await correctionTotals(saleId)).toEqual(["-10.00"]);
  });
});
