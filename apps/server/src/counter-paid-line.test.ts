import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { createProduct } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { closedBillMoney } from "./closed-bill-money.js";
import { moveSettledBillToCounter } from "./move-bill.js";
import { createPartyBill, partyRevision } from "./parties.js";
import { advanceBills } from "./testing/advance-bills.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  statusOf,
  takeContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemForTest, refundableCancel } from "./testing/cancel-line.js";
import { deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { saleOf } from "./testing/full-invoice-give-back.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { observedMoveBillBody } from "./testing/move-bill-fixture.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { reopenInPlace } from "./testing/split-after-print-fixture.js";
import { tableSnapshot } from "./testing/table-snapshot.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import { listCounterWaiting } from "./working-order-counter.js";
import { listHeldOrders } from "./working-order-held-read.js";
import { parkOrder } from "./working-order-open.js";
import "./errors.js";

let venue: BillVenue;
let counterZone: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    const base = await provisionBillVenue(db, { printReceipts: true });
    const dishes = { "Test burger": "12.00", "Test steak": "25.00", "Test paella": "38.00" };
    const ids = new Map<string, string>();
    const { tables, counter } = await inTx(base, async (tx) => {
      const [{ categoryId }] = await tx.all<{ categoryId: string }>(
        sql`select category_id as categoryId from products where name = 'Croquettes'`,
      );
      for (const [name, unitPrice] of Object.entries(dishes)) {
        const product = await createProduct(tx, {
          categoryId: categoryId!,
          name,
          customerName: { es: `${name} (customer)` },
          kitchenName: name.toUpperCase(),
          pricingUnit: "each",
          unitPrice,
        });
        ids.set(name, product.id);
      }
      return {
        tables: await offerProducts(tx, { zone: "tables" }),
        counter: await offerProducts(tx, { zone: "counter", orderStart: "counter" }),
      };
    });
    counterZone = counter.zoneId;
    venue = {
      ...base,
      offerFor: (name) => (ids.has(name) ? tables.offerFor(ids.get(name)!) : base.offerFor(name)),
    };
  },
});

const steps = settledBillSteps(() => venue);
const { giveBack } = advanceBills(() => ({ venue }) as never);

type Party = Awaited<ReturnType<typeof seatedWith>>;

/** The €49.00 table: two Burgers at €12.00 and a Steak at €25.00. */
const table49 = () => seatedWith(venue, "Test burger", "Test burger", "Test steak");
/** The €50.00 table: a Paella at €38.00 and a Burger at €12.00. */
const table50 = () => seatedWith(venue, "Test paella", "Test burger");

/** Moves the settled bill to the Counter. */
async function toCounter({ tabId, partyId }: Party): Promise<void> {
  expect(await statusOf(venue, tabId)).toBe("settled");
  await inTx(venue, async (tx) =>
    moveSettledBillToCounter(
      tx,
      venue.cfg,
      tabId,
      { partyId },
      await readBillEditState(tx, tabId),
      venue.operatorId,
    ),
  );
}

/** A listed order's total, and each dish as its quantity and name. */
const shown = (row: { total: string; items: { quantity: string; name: string }[] }) => ({
  total: row.total,
  dishes: row.items.map((item) => `${item.quantity} ${item.name}`),
});

/** The order's row on the Counter. */
async function rowOf(billId: string) {
  return shown((await listCounterWaiting({ db: venue.db })).find((order) => order.id === billId)!);
}

/** Cancels all of line `lineNo` of the unpaid bill, already being made, keeping its charge. */
async function cancelKeepingCharge(billId: string, lineNo: number) {
  await inTx(venue, (tx) =>
    cancelItemForTest(tx, venue.cfg, billId, lineNo, undefined, venue.adminId, undefined, {
      outcome: "keep_charge",
      preparationStarted: true,
    }),
  );
  expect(
    venue.db.all(sql`select c.quantity from line_service_cancellations c
      join working_order_lines l on l.id = c.line_id
      where l.working_order_id = ${billId} and l.line_no = ${lineNo}`),
  ).toEqual([{ quantity: 1000 }]);
}

/** Reopens the bill and cancels all of its line `lineNo`, taking its charge off. */
async function reopenedWithout(billId: string, lineNo: number) {
  const reopened = await reopenInPlace(venue, billId);
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  await inTx(venue, (tx) =>
    cancelItemForTest(tx, venue.cfg, billId, lineNo, undefined, venue.adminId),
  );
  expect(await statusOf(venue, billId)).toBe("open");
}

/** Refunds `amount` of the bill's sale for the cancelled dish `cancellationId`. */
async function refundCancelled(billId: string, amount: string, cancellationId: string) {
  const saleId = await saleOf(venue, billId);
  const [tender] = venue.db.all<{ id: string }>(
    sql`select id from tenders where sale_id = ${saleId}`,
  );
  const answer = await send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/transactions/${saleId}/refunds`,
    {
      submissionId: randomUUID(),
      tenderId: tender!.id,
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "Dish never served",
      cancellationIds: [cancellationId],
      override: steps.ADMIN_PIN(),
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

/** Reopens the paid bill, takes `amount` off its dish `name`, and closes it again with Print. */
async function reopenedForLess(billId: string, name: string, amount: string) {
  const reopened = await reopenInPlace(venue, billId);
  expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
  const discounted = await steps.discountDish(billId, name, amount);
  expect(discounted.status, JSON.stringify(discounted.json)).toBe(200);
  await steps.closeReopenedByPrint(billId);
}

const all49 = ["1.000 Test burger", "1.000 Test burger", "1.000 Test steak"];

describe("a paid order's row on the Counter", () => {
  it("shows an untouched paid order's whole price and every dish", async () => {
    const party = await table49();
    await takeContribution(venue, party.tabId, "49.00");
    await toCounter(party);

    expect(await rowOf(party.tabId)).toEqual({ total: "49.00", dishes: all49 });
  });

  it("drops a cancelled dish at once, and its price once it is refunded", async () => {
    const party = await table49();
    const billId = party.tabId;
    await takeContribution(venue, billId, "49.00");
    const cancellation = await refundableCancel(venue.db, venue.cfg, billId, 1, venue.adminId);
    await toCounter(party);
    const dishes = ["1.000 Test burger", "1.000 Test steak"];

    expect(await rowOf(billId)).toEqual({ total: "49.00", dishes });

    await refundCancelled(billId, "12.00", cancellation);
    expect(await rowOf(billId)).toEqual({ total: "37.00", dishes });
  });

  it("shows a corrected receipt's price: €9.00 given back on €49.00 leaves €40.00", async () => {
    const party = await table49();
    await takeContribution(venue, party.tabId, "49.00");
    await giveBack(await saleOf(venue, party.tabId), "9.00");
    await toCounter(party);

    expect(await rowOf(party.tabId)).toEqual({ total: "40.00", dishes: all49 });
  });

  it("leaves the tip out, and a refund of the tip changes nothing", async () => {
    const party = await table49();
    const billId = party.tabId;
    const paymentId = await takeContribution(venue, billId, "49.00", {
      method: "card",
      tip: "5.00",
    });
    await toCounter(party);
    expect((await rowOf(billId)).total).toBe("49.00");

    const refunded = await steps.refund(billId, paymentId, "0.00", { tip: "5.00" });
    expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
    expect((await rowOf(billId)).total).toBe("49.00");
  });

  it("shows an overpaid bill's price, not the money held: €49.00 paid on what is now €40.00", async () => {
    const party = await table49();
    const billId = party.tabId;
    await takeContribution(venue, billId, "49.00");
    await reopenedForLess(billId, "Test steak", "9.00");
    const money = await inTx(venue, (tx) => closedBillMoney(tx, [billId]));
    expect(money.get(billId)).toEqual({ kept: 4900, owed: -900 });
    await toCounter(party);

    expect(await rowOf(billId)).toEqual({ total: "40.00", dishes: all49 });
  });

  it("takes a €12.00 refund off what was paid on an overpaid bill: €49.00 on €40.00 leaves €37.00", async () => {
    const party = await table49();
    const billId = party.tabId;
    await takeContribution(venue, billId, "49.00");
    await reopenedForLess(billId, "Test steak", "9.00");
    const cancellation = await refundableCancel(venue.db, venue.cfg, billId, 1, venue.adminId);
    await refundCancelled(billId, "12.00", cancellation);
    await toCounter(party);

    expect(await rowOf(billId)).toEqual({
      total: "37.00",
      dishes: ["1.000 Test burger", "1.000 Test steak"],
    });
  });

  it("counts €20.00 paid ahead: a €50.00 meal shows €50.00", async () => {
    const party = await table50();
    await takeContribution(venue, party.tabId, "20.00", { ownReceipt: true });
    await takeContribution(venue, party.tabId, "30.00");
    await toCounter(party);

    expect(await rowOf(party.tabId)).toEqual({
      total: "50.00",
      dishes: ["1.000 Test paella", "1.000 Test burger"],
    });
  });

  it("counts €20.00 paid ahead with its €12.00 dish cancelled and refunded: €38.00", async () => {
    const party = await table50();
    const billId = party.tabId;
    await takeContribution(venue, billId, "20.00", { ownReceipt: true });
    await takeContribution(venue, billId, "30.00");
    const cancellation = await refundableCancel(venue.db, venue.cfg, billId, 2, venue.adminId);
    await refundCancelled(billId, "12.00", cancellation);
    await toCounter(party);

    expect(await rowOf(billId)).toEqual({ total: "38.00", dishes: ["1.000 Test paella"] });
  });

  it("counts €20.00 paid ahead on a €50.00 meal corrected to €41.00", async () => {
    const party = await table50();
    await takeContribution(venue, party.tabId, "20.00", { ownReceipt: true });
    await takeContribution(venue, party.tabId, "30.00");
    await reopenedForLess(party.tabId, "Test paella", "9.00");
    await toCounter(party);

    expect((await rowOf(party.tabId)).total).toBe("41.00");
  });

  it("shows nothing paid once a €50.00 meal is given back whole, its €20.00 advance with it", async () => {
    const party = await table50();
    const billId = party.tabId;
    await takeContribution(venue, billId, "20.00", { ownReceipt: true });
    await takeContribution(venue, billId, "30.00");
    await giveBack(await saleOf(venue, billId), "50.00");
    await toCounter(party);

    expect((await rowOf(billId)).total).toBe("0.00");
  });

  it("changes nothing it reads", async () => {
    const party = await table50();
    await takeContribution(venue, party.tabId, "20.00", { ownReceipt: true });
    await takeContribution(venue, party.tabId, "30.00");
    await toCounter(party);
    const before = await tableSnapshot(venue.db);

    await listCounterWaiting({ db: venue.db });

    expect(await tableSnapshot(venue.db)).toEqual(before);
  });
});

/** Move this bill, The counter, as the till sends it. */
async function askToMove({ tabId, partyId }: Party) {
  const path = `/api/bills/${tabId}/move`;
  return send(
    venue.app,
    venue.cookie,
    "POST",
    path,
    await observedMoveBillBody(venue.db, path, {
      to: { counter: { zoneId: counterZone } },
      partyId,
      expectedPartyRevision: await partyRevisionOf(venue, tabId),
    }),
  );
}

async function moveThisBill(party: Party) {
  const answer = await askToMove(party);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

/** What a move and the table's finish write: the order's place, its kitchen paper, the table. */
const MOVED = [
  "bill_departures",
  "devices",
  "dining_tables",
  "kitchen_notices",
  "order_events",
  "parties",
  "party_tables",
  "print_jobs",
  "till_sessions",
  "working_order_lines",
  "working_orders",
];

type Paid49 = Party & { paymentId: string };

/** Takes €9.00 off the paid bill, which still holds €49.00. */
const overpay9 = ({ tabId }: Paid49) => reopenedForLess(tabId, "Test steak", "9.00");

/** Refund, for the €9.00 too much. */
async function refund9({ tabId, paymentId }: Paid49) {
  const refunded = await steps.refund(tabId, paymentId, "9.00", { overpaid: true });
  expect(refunded.status, JSON.stringify(refunded.json)).toBe(200);
}

/** Keep as tip, for the €9.00 too much. */
async function keep9({ tabId }: Paid49) {
  const path = `/api/working-orders/${tabId}/overpaid/keep-as-tip`;
  const ask = { submissionId: randomUUID(), overpaid: "9.00", tip: "9.00" };
  const kept = await send(venue.app, venue.cookie, "POST", path, ask);
  expect(kept.status, JSON.stringify(kept.json)).toBe(200);
}

/** What happens to the €49.00 table's bill once paid, by how the case reads. */
const AFTER_PAYING: Record<string, (bill: Paid49) => Promise<void>> = {
  "in full": async () => {},
  "for a dish then cancelled and refunded": async ({ tabId }) =>
    refundCancelled(
      tabId,
      "12.00",
      await refundableCancel(venue.db, venue.cfg, tabId, 1, venue.adminId),
    ),
  "and then refunded €5.00 it now owes": async ({ tabId, paymentId }) => {
    expect((await steps.refund(tabId, paymentId, "5.00")).status).toBe(200);
    const money = await inTx(venue, (tx) => closedBillMoney(tx, [tabId]));
    expect(money.get(tabId)!.owed).toBe(500);
  },
  "€9.00 too much, then refunded it": async (bill) => {
    await overpay9(bill);
    await refund9(bill);
  },
  "€9.00 too much, then kept as a tip": async (bill) => {
    await overpay9(bill);
    await keep9(bill);
  },
};

/** The €49.00 table paid by card with a €5.00 tip, then `after`. */
async function paid49(after: string): Promise<Paid49> {
  const party = await table49();
  const tip = { method: "card", tip: "5.00" } as const;
  const paymentId = await takeContribution(venue, party.tabId, "49.00", tip);
  await AFTER_PAYING[after]!({ ...party, paymentId });
  return { ...party, paymentId };
}

/** The €49.00 table closed with its payment left for later. */
async function deferred49(): Promise<Party> {
  const party = await table49();
  const kit = deferredCloseKit(venue, counterZone);
  const request = await kit.requestFor(party.tabId, "49.00", party.partyId);
  await kit.close({ ...request, partyFinish: null });
  return party;
}

describe("Move this bill on a paid bill", () => {
  it.each(
    [...Object.keys(AFTER_PAYING), "later"].flatMap((how) => [
      { how, table: "finishing" },
      { how, table: "kept by another bill" },
    ]),
  )("changes no money or filed record of a bill paid $how, its table $table", async (row) => {
    const party = await (row.how === "later" ? deferred49() : paid49(row.how));
    const billId = party.tabId;
    expect(await statusOf(venue, billId)).toBe("settled");
    if (row.table !== "finishing")
      await inTx(venue, async (tx) =>
        createPartyBill(tx, venue.cfg, party.partyId, {
          expectedPartyRevision: await partyRevision(tx, party.partyId),
        }),
      );
    const receipt = async () =>
      send(
        venue.app,
        venue.cookie,
        "GET",
        `/api/transactions/${await saleOf(venue, billId)}/receipt`,
      );
    const printed = await receipt();
    expect(printed.status).toBe(200);
    const before = await tableSnapshot(venue.db, MOVED);
    for (const table of ["sales", "sale_lines", "tenders", "bill_payments", "verifactu_records"])
      expect(before[table]!.length, table).toBeGreaterThan(0);

    await moveThisBill(party);

    expect(await tableSnapshot(venue.db, MOVED)).toEqual(before);
    expect(await receipt()).toEqual(printed);
    expect(venue.db.all(sql`select state from parties where id = ${party.partyId}`)).toEqual([
      { state: row.table === "finishing" ? "closed" : "open" },
    ]);
  });

  it.each([
    ["refunded", refund9],
    ["kept as a tip", keep9],
  ])("keeps an overpaid bill at its table until the extra is %s", async (_how, settle) => {
    const party = await paid49("in full");
    await overpay9(party);
    const before = await tableSnapshot(venue.db);

    expect(await askToMove(party)).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid", params: { workingOrderId: party.tabId } },
    });
    expect(await tableSnapshot(venue.db)).toEqual(before);

    await settle(party);
    await moveThisBill(party);
    const waiting = await listCounterWaiting({ db: venue.db });
    expect(waiting.map((order) => order.id)).toContain(party.tabId);
  });
});

/** A Counter order of one Torte (€18.00) and one House salad (€12.00), sent and unpaid. */
async function sentCounterOrder(): Promise<string> {
  const id = randomUUID();
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  await parkOrder(deps, venue.cfg, {
    id,
    zoneId: counterZone,
    lines: [TORTE, "House salad"].map((name) => ({
      menuItemId: venue.offerFor(name),
      quantity: "1",
    })),
    operatorId: venue.operatorId,
  });
  await placeOrder({ ...deps, admission: testTradingAdmission() }, venue.cfg, id, venue.operatorId);
  return id;
}

describe("a Counter order that was never at a table", () => {
  it("keeps an unpaid order's price and dishes", async () => {
    expect(await rowOf(await sentCounterOrder())).toEqual({
      total: "30.00",
      dishes: ["1.000 Torte", "1.000 House salad"],
    });
  });

  it("keeps a cancelled dish still charged on an unpaid order", async () => {
    const billId = await sentCounterOrder();
    await cancelKeepingCharge(billId, 1);

    expect(await statusOf(venue, billId)).toBe("placed");
    expect(await rowOf(billId)).toEqual({
      total: "30.00",
      dishes: ["1.000 Torte", "1.000 House salad"],
    });
  });

  it("leaves out a dish taken off an invoiced, unpaid order after it was reopened", async () => {
    const billId = await sentCounterOrder();
    await issueOrderInvoice(
      {
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
        admission: testTradingAdmission(),
      },
      venue.cfg,
      billId,
      venue.operatorId,
    );
    await reopenedWithout(billId, 2);
    await steps.closeReopenedByPrint(billId);

    expect(await statusOf(venue, billId)).toBe("placed");
    expect(await rowOf(billId)).toEqual({ total: "18.00", dishes: ["1.000 Torte"] });
  });

  it("shows the whole price of an order whose payment was left for later", async () => {
    const billId = await sentCounterOrder();
    const kit = deferredCloseKit(venue, counterZone);
    await kit.close(await kit.requestFor(billId, "30.00", null));

    expect(await statusOf(venue, billId)).toBe("settled");
    expect((await rowOf(billId)).total).toBe("30.00");
  });
});

/** The open order's row in the held list. */
async function heldRowOf(billId: string) {
  return shown((await listHeldOrders({ db: venue.db })).find((order) => order.id === billId)!);
}

describe("an open order in the held list", () => {
  it("keeps a cancelled dish still charged", async () => {
    const { tabId } = await table49();
    await cancelKeepingCharge(tabId, 1);

    expect(await heldRowOf(tabId)).toEqual({ total: "49.00", dishes: all49 });
  });

  it("leaves out a dish taken off a paid bill after it was reopened", async () => {
    const { tabId } = await table49();
    await takeContribution(venue, tabId, "49.00");
    await reopenedWithout(tabId, 1);

    expect(await heldRowOf(tabId)).toEqual({
      total: "37.00",
      dishes: ["1.000 Test burger", "1.000 Test steak"],
    });
  });
});
