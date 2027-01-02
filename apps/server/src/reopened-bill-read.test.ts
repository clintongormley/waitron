import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { devices, floorZones, taxpayer } from "@waitron/db";
import { menuItems } from "@waitron/menu";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import { handOverOrder } from "./working-order-counter.js";
import { guestOf } from "./testing/customer-search.js";
import { setProfileServiceAccess } from "@waitron/venue-service";
import { readBillEditState } from "./bill-editing.js";
import {
  fiscalRecordCount,
  inTx,
  seatedWith,
  send,
  statusOf,
  strandedPending,
  takeContribution,
  type Answer,
} from "./testing/bill-venue.js";
import {
  credit,
  departed,
  onlyCounter,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { insertDeparture } from "./unpaid-departure.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { cookieOfPersonHolding } from "./testing/cancel-invoice-venue.js";
import { CANCEL_REASON, cancelItemHttp, reasonIdOf } from "./testing/cancel-line.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { changeThenPress, pressClose } from "./testing/exactly-paid-fixture.js";
import { CUSTOMER_TAX_ID, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { markServedAtTable, serveSent } from "./testing/serve-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  closeUnchanged,
  finishTable,
  payInCash,
  printed,
  reopenInPlace,
  serve,
  split,
} from "./testing/split-after-print-fixture.js";
import { TORTE } from "./testing/venue-dessert.js";
import { attestTenderRefund } from "./tender-refund-sends.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { systemClock } from "./till-backend.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { reopeningsOf } from "./testing/bill-reopenings.js";
import { SESSION_COOKIE } from "./till-session.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

let venue: OrderVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
    await inTx(venue, (tx) => setReceiptContact(tx, "venue@example.test"));
    await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: "8 Fiscal Street" }));
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

const steps = settledBillSteps(() => venue);
const emailing = () => venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
const { discountDish, billDiscount, pay, refund } = steps;
const ok = (answer: Answer) => {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json;
};
const get = (path: string) => send(venue.app, venue.cookie, "GET", path);
const reopening = (billId: string) => get(`/api/working-orders/${billId}/reopening`);
const reopen = async (billId: string) => ok(await reopenInPlace(venue, billId));

/** A table's €48.00 bill (Octopus, Croquettes, Torte), served and paid by card. */
async function paidTable() {
  const party = await seatedWith(venue, "Octopus", "Croquettes", TORTE);
  ok(await serve(venue, party, party.tabId));
  const cardId = await pay(party.tabId, "card", "48.00");
  expect(await statusOf(venue, party.tabId)).toBe("settled");
  return { ...party, cardId };
}

async function finished() {
  const bill = await paidTable();
  await finishTable(venue, bill);
  return bill;
}

const settledAt = (billId: string) =>
  venue.db.get<{ at: string }>(sql`select settled_at as at from working_orders
    where id = ${billId}`)!.at;

const saleOf = (billId: string) =>
  venue.db.get<{ id: string }>(sql`select id from sales where working_order_id = ${billId}`)!.id;

const nameOf = (tableId: string) =>
  venue.db.get<{ label: string }>(sql`select label from dining_tables where id = ${tableId}`)!
    .label;

/** What a till showing the bill now sends with its ×, whenever staff press it. */
const seenNow = async (billId: string) => ({
  expectedRevision: await billRevisionOf(venue, billId),
  expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
});

async function removeDiscount(
  billId: string,
  discountId: string,
  seen?: Awaited<ReturnType<typeof seenNow>>,
) {
  return send(
    venue.app,
    venue.cookie,
    "DELETE",
    `/api/working-orders/${billId}/discounts/${discountId}`,
    { submissionId: randomUUID(), ...(seen ?? (await seenNow(billId))) },
  );
}

const heldDiscounts = (billId: string) =>
  venue.db
    .all<{ id: string }>(
      sql`select d.id from bill_discounts d left join working_order_lines l on l.id = d.line_id
        where coalesce(d.working_order_id, l.working_order_id) = ${billId}`,
    )
    .map(({ id }) => id);

const refundOverpaid = (billId: string, cardId: string, amount: string) =>
  refund(billId, cardId, amount, { overpaid: true });

/** Refunds the whole extra, which leaves the bill open with nothing filed, then closes it. */
const refundThenClose = (bill: { tabId: string; cardId: string }, amount: string) =>
  changeThenPress(venue, bill.tabId, async () =>
    ok(await refundOverpaid(bill.tabId, bill.cardId, amount)),
  );

/** A card refund the provider has not answered; its submission id. */
async function waitingRefund(
  bill: { tabId: string; cardId: string },
  amount: string,
  how: { overpaid?: true },
) {
  const submissionId = randomUUID();
  venue.card.scriptNextRefund({ made: false, answer: { kind: "uncertain", reason: "timeout" } });
  ok(await refund(bill.tabId, bill.cardId, amount, { ...how, submissionId }));
  return submissionId;
}

const failRefund = (submissionId: string) =>
  venue.db.run(sql`update refunds set state = 'failed', failed_at = ${new Date().toISOString()}
    where submission_id = ${submissionId}`);

const corrections = (billId: string) =>
  venue.db.all<{ id: string; total: number; vat: string }>(sql`
    select c.id, c.total, c.vat_breakdown as vat from sales c
    join sales s on s.id = c.corrects_sale_id where s.working_order_id = ${billId}`);

/** The bill's row in Bills' open list. */
async function openRowOf(billId: string) {
  const { rows } = ok(await get("/api/transactions?type=open")) as unknown as {
    rows: { transactionId: string; issuedAt: string; bill?: Record<string, unknown> }[];
  };
  return rows.find((row) => row.bill?.workingOrderId === billId);
}

describe("GET /api/working-orders/:id/reopening on a closed bill", () => {
  it("offers a paid bill, at its table and once the table has finished", async () => {
    const bill = await paidTable();
    const revision = await billRevisionOf(venue, bill.tabId);
    expect(ok(await reopening(bill.tabId))).toEqual({
      reopened: false,
      revision,
      mayReopen: true,
      receipt: { saleId: saleOf(bill.tabId), workingOrderId: bill.tabId },
    });

    await finishTable(venue, bill);

    expect(ok(await reopening(bill.tabId))).toMatchObject({ mayReopen: true });
  });

  it("offers a kitchen order once it is paid, before and after it is handed over", async () => {
    const counter = await placedIssuedBill(venue, TORTE);
    expect(ok(await reopening(counter))).toMatchObject({ mayReopen: false });
    await payInCash(venue, counter, "18.00");
    expect(ok(await reopening(counter))).toMatchObject({ mayReopen: true });
    await inTx(venue, (tx) => handOverOrder(tx, venue.cfg, counter));
    expect(ok(await reopening(counter))).toMatchObject({ mayReopen: true });
  });

  it("offers a paid order unless a collection is scheduled", async () => {
    const counter = await placedIssuedBill(venue, "Small beer");
    await payInCash(venue, counter, "3.00");
    expect(ok(await reopening(counter))).toMatchObject({ mayReopen: true });
    await inTx(venue, (tx) => guestOf(tx, counter, "Alex"));
    expect(ok(await reopening(counter))).toMatchObject({ mayReopen: false });
  });

  it("does not offer a bill still open or corrected to 0.00", async () => {
    const open = await seatedWith(venue, TORTE);
    expect(ok(await reopening(open.tabId))).toMatchObject({ mayReopen: false });

    const zero = await finished();
    await credit(venue, zero.tabId, "43.64", "-48.00");
    expect(ok(await reopening(zero.tabId))).toMatchObject({ mayReopen: false });
  });

  it("offers a bill left unpaid", async () => {
    const party = await seatedWith(venue, TORTE);
    serveSent(venue, party.tabId);
    ok(await steps.leaveUnpaid(party.tabId));
    expect(ok(await reopening(party.tabId))).toMatchObject({ mayReopen: true });
  });

  it.each(["paid", "refused"])(
    "does not offer a bill while its card refund waits, and does once it is %s",
    async (outcome) => {
      const bill = await finished();
      const submissionId = await waitingRefund(bill, "8.00", {});
      expect(ok(await reopening(bill.tabId))).toMatchObject({ mayReopen: false });

      if (outcome === "paid") {
        venue.card.scriptNextRefund({ made: "completed", answer: "made" });
        ok(await refund(bill.tabId, bill.cardId, "8.00", { submissionId }));
      } else failRefund(submissionId);

      expect(ok(await reopening(bill.tabId))).toMatchObject({ mayReopen: true });
    },
  );

  it("does not offer a bill whose card refuses a second try, until a manager says nothing went back", async () => {
    const bill = await finished();
    const submissionId = await waitingRefund(bill, "8.00", {});
    venue.card.scriptNextRefund({
      made: false,
      answer: { kind: "refused", httpStatus: 400, documented: true },
    });
    // The refusal answers the second try alone: the first may still have moved the money.
    expect(await refund(bill.tabId, bill.cardId, "8.00", { submissionId })).toMatchObject({
      json: { refund: { state: "pending" } },
    });
    const deps = {
      ...venue,
      admission: testTradingAdmission(),
      clock: systemClock(),
      refundProviderFor: async () => venue.card,
    };
    await recoverTenderRefunds(deps);
    expect(ok(await reopening(bill.tabId))).toMatchObject({ mayReopen: false });

    const { id } = venue.db.get<{ id: string }>(sql`select id from refunds
      where submission_id = ${submissionId}`)!;
    await attestTenderRefund(deps, id, "failed", { attestedBy: venue.operatorId, note: "None" });
    expect(ok(await reopening(bill.tabId))).toMatchObject({ mayReopen: true });
  });

  it("refuses an unknown bill", async () => {
    expect(await reopening(randomUUID())).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
  });
});

describe("GET /api/working-orders/:id/reopening on a reopened bill", () => {
  it("answers the bill, the place and time it was paid, and that its table has finished", async () => {
    const bill = await finished();
    const paidAt = settledAt(bill.tabId);
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));

    const answer = ok(await reopening(bill.tabId));

    expect(answer).toEqual({
      reopened: true,
      bill: expect.objectContaining({
        workingOrderId: bill.tabId,
        reopened: true,
        total: "38.50",
        overpaid: "9.50",
      }),
      place: [nameOf(bill.tableId)],
      paidAt,
      atTable: false,
      receipt: { saleId: saleOf(bill.tabId), workingOrderId: bill.tabId },
      dishes: [
        expect.objectContaining({ name: "Octopus" }),
        expect.objectContaining({ name: "Croquettes" }),
        expect.objectContaining({ name: TORTE }),
      ],
      edit: await inTx(venue, (tx) => readBillEditState(tx, bill.tabId)),
      removable: [expect.any(String)],
    });
  });

  it("says a bill reopened at its own table is at it", async () => {
    const bill = await paidTable();
    await reopen(bill.tabId);
    expect(ok(await reopening(bill.tabId))).toMatchObject({ reopened: true, atTable: true });
  });

  it("does not invent a payment for an issued Counter order reopened before collection", async () => {
    const order = await placedIssuedBill(venue, TORTE);
    await reopen(order);
    expect(ok(await reopening(order))).toMatchObject({
      paidAt: null,
      bill: { hasPayments: false, outstanding: "18.00" },
    });
  });

  it("reads a reopened Counter order with its own dishes, receipt and live balance", async () => {
    const counter = await placedIssuedBill(venue, TORTE);
    await payInCash(venue, counter, "18.00");
    await inTx(venue, (tx) => handOverOrder(tx, venue.cfg, counter));
    const paidAt = settledAt(counter);
    const { orderNumber } = await reopen(counter);
    ok(await billDiscount(counter, "3.00"));

    expect(ok(await reopening(counter))).toMatchObject({
      reopened: true,
      atTable: false,
      place: [],
      paidAt,
      receipt: { saleId: saleOf(counter), workingOrderId: counter },
      bill: {
        workingOrderId: counter,
        partyId: null,
        orderNumber,
        status: "open",
        reopened: true,
        revision: await billRevisionOf(venue, counter),
        invoiceType: "F2",
        total: "15.00",
        outstanding: "0.00",
        overpaid: "3.00",
        stillOwed: "-3.00",
        discounts: [expect.any(Object)],
      },
      dishes: [{ name: TORTE, netAmount: "18.00" }],
      edit: await inTx(venue, (tx) => readBillEditState(tx, counter)),
    });
  });

  it.each(["finished table", "Counter order"])(
    "says a reopened %s copied from the old box waits for its answer, until staff give it",
    async (where) => {
      const counter = where === "Counter order";
      const billId = counter ? await placedIssuedBill(venue, TORTE) : (await finished()).tabId;
      if (counter) {
        await payInCash(venue, billId, "18.00");
        await inTx(venue, (tx) => handOverOrder(tx, venue.cfg, billId));
      }
      await reopen(billId);
      expect(ok(await reopening(billId)).bill).not.toHaveProperty("fromCopy");
      venue.db.run(sql`update working_orders set before_restore = 1 where id = ${billId}`);

      const { bill, edit } = ok(await reopening(billId)) as unknown as {
        bill: { revision: number };
        edit: Awaited<ReturnType<typeof readBillEditState>>;
      };
      expect(bill).toMatchObject({ reopened: true, fromCopy: true });

      const path = `/api/working-orders/${billId}/copied-bill-answer`;
      const { editorVersion, draftId, draftRevision } = edit;
      ok(
        await send(venue.app, venue.cookie, "POST", path, {
          answer: "normal",
          expectedRevision: bill.revision,
          expectedEdit: { billId, editorVersion, draftId, draftRevision },
        }),
      );
      expect(ok(await reopening(billId)).bill).not.toHaveProperty("fromCopy");
    },
  );

  it("lists every discount as one that may go, the receipt's own and one given since", async () => {
    const party = await seatedWith(venue, "Octopus", "Croquettes", TORTE);
    ok(await discountDish(party.tabId, "Octopus", "5.00"));
    ok(await serve(venue, party, party.tabId));
    await pay(party.tabId, "card", "43.00");
    await finishTable(venue, party);
    await reopen(party.tabId);
    const [own] = heldDiscounts(party.tabId);
    expect(ok(await reopening(party.tabId))).toMatchObject({ removable: [own] });

    ok(await billDiscount(party.tabId, "3.00"));

    const [given] = venue.db.all<{ id: string }>(sql`select id from bill_discounts
      where working_order_id = ${party.tabId} and reapplies_adjustment_id is null`);
    expect(ok(await reopening(party.tabId))).toMatchObject({ removable: [own, given!.id] });
  });

  it("keeps the discount removable after a refund before or during reopening", async () => {
    const bill = await finished();
    ok(await refund(bill.tabId, bill.cardId, "4.00"));
    await reopen(bill.tabId);
    ok(await billDiscount(bill.tabId, "10.00"));
    const removable = async () => ok(await reopening(bill.tabId)).removable;
    expect(await removable()).toHaveLength(1);
    failRefund(await waitingRefund(bill, "2.00", { overpaid: true }));
    expect(await removable()).toHaveLength(1);

    ok(await refundOverpaid(bill.tabId, bill.cardId, "2.00"));

    expect(await removable()).toEqual(heldDiscounts(bill.tabId));
  });

  it("lets a discount go on a bill reopened again after a refund in its first reopening", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await billDiscount(bill.tabId, "4.00"));
    await refundThenClose(bill, "4.00");
    await reopen(bill.tabId);
    ok(await billDiscount(bill.tabId, "3.00"));

    expect(ok(await reopening(bill.tabId)).removable).toHaveLength(2);
  });
});

describe("× pressed on a till that has not read the bill since", () => {
  /** €10.00 off the bill, which one till shows with ×; then another till refunds €4.00 of it. */
  async function refundedSince(bill: { tabId: string; cardId: string }) {
    await reopen(bill.tabId);
    ok(await billDiscount(bill.tabId, "10.00"));
    const seen = await seenNow(bill.tabId);
    const [discount] = heldDiscounts(bill.tabId);
    ok(await refundOverpaid(bill.tabId, bill.cardId, "4.00"));
    return removeDiscount(bill.tabId, discount!, seen);
  }

  it.each(["finished table", "Counter"])(
    "refuses every direct close while a card payment waits at the %s",
    async (place) => {
      const bill = place === "finished table" ? await finished() : await counter();
      ok(await refundedSince(bill));
      const { tabId } = bill;
      await strandedPending(venue, tabId, 400);
      const before = fiscalRecordCount(venue);
      const expectedRevision = await billRevisionOf(venue, tabId);
      for (const how of ["print", "email", "unchanged"]) {
        const answer = await send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/working-orders/${tabId}/close-reopened`,
          {
            how,
            expectedRevision,
            ...(how === "email" && { recipient: "guest@example.test", requestKey: randomUUID() }),
          },
        );
        expect(answer).toMatchObject({ status: 409, json: { code: "order.payment_in_flight" } });
      }
      expect(await statusOf(venue, tabId)).toBe("open");
      expect(fiscalRecordCount(venue)).toBe(before);
    },
  );

  async function counter() {
    const tabId = await placedIssuedBill(venue, TORTE);
    return { tabId, cardId: await pay(tabId, "card", "18.00") };
  }

  it("takes the discount off a finished table after a refund and collects the difference", async () => {
    const bill = await finished();
    ok(await refundedSince(bill));
    expect(heldDiscounts(bill.tabId)).toEqual([]);
    const after = ok(await reopening(bill.tabId));
    expect(after).toMatchObject({ bill: { total: "48.00", stillOwed: "4.00" } });
    expect(after.bill).not.toHaveProperty("overpaid");
    await pay(bill.tabId, "cash", "4.00");
    expect(ok(await reopening(bill.tabId))).toMatchObject({ reopened: false });
  });

  it("takes a discount of the receipt's own off a finished table's bill, and pays the balance", async () => {
    const party = await seatedWith(venue, "Octopus", "Croquettes", TORTE);
    ok(await discountDish(party.tabId, "Octopus", "9.00"));
    ok(await serve(venue, party, party.tabId));
    await pay(party.tabId, "card", "39.00");
    await finishTable(venue, party);
    await reopen(party.tabId);

    const [own] = heldDiscounts(party.tabId);
    ok(await removeDiscount(party.tabId, own!));
    expect(heldDiscounts(party.tabId)).toEqual([]);
    expect(ok(await reopening(party.tabId))).toMatchObject({ bill: { stillOwed: "9.00" } });
    await pay(party.tabId, "cash", "9.00");
    expect(ok(await reopening(party.tabId))).toMatchObject({ reopened: false });
  });

  it("takes the discount off a bill at its table, where Pay takes what is then owed", async () => {
    const bill = await paidTable();
    ok(await refundedSince(bill));
    expect(ok(await reopening(bill.tabId))).toMatchObject({ bill: { stillOwed: "4.00" } });
  });

  it("takes the discount off a Counter order, where Pay takes what is then owed", async () => {
    const { tabId, cardId } = await counter();
    ok(await refundedSince({ tabId, cardId }));
    expect(heldDiscounts(tabId)).toEqual([]);
  });
});

describe("Refund pressed on a till that has not read the bill since", () => {
  it.each([
    ["to the card", {}],
    ["in cash", { cashInstead: true, split: true, drawer: "none" }],
  ] as const)("%s is refused once the discount was taken off", async (_, way) => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "20.00"));
    ok(await removeDiscount(bill.tabId, heldDiscounts(bill.tabId)[0]!));

    expect(
      await refund(bill.tabId, bill.cardId, "20.00", { overpaid: true, ...way }),
    ).toMatchObject({ status: 409, json: { code: "bill.overpaid_changed" } });
    expect(ok(await reopening(bill.tabId)).bill).toMatchObject({ stillOwed: "0.00" });
  });
});

describe("the dishes of a finished table's reopened bill", () => {
  const dishes = async (billId: string) =>
    ok(await reopening(billId)).dishes as Record<string, unknown>[];
  const linesOf = async (billId: string) =>
    ok(await get(`/api/working-orders/${billId}/lines`)).lines as Record<string, unknown>[];

  it("are the bill's own, by the names, prices and options its lines keep", async () => {
    const party = await seatedWith(venue, "Octopus", "Croquettes", TORTE);
    const answers = [{ kind: "text", name: { en: "Rare" } }];
    venue.db.run(sql`update working_order_lines set option_snapshots = ${JSON.stringify(answers)}
      where working_order_id = ${party.tabId} and line_no = 1`);
    ok(await serve(venue, party, party.tabId));
    await pay(party.tabId, "card", "48.00");
    await finishTable(venue, party);
    await reopen(party.tabId);
    ok(await discountDish(party.tabId, "Croquettes", "2.00"));
    const reasonId = await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON));
    const by = [venue.db, venue.app, venue.supervisorTill] as const;
    seedUnserved(venue, party.tabId, 3);
    ok(await cancelItemHttp(...by, party.tabId, 3, "1", { reasonId }));

    const listed = await dishes(party.tabId);
    const lines = await linesOf(party.tabId);

    expect(
      listed.map(({ name, quantity, netAmount, cancelledQuantity }) => [
        name,
        quantity,
        netAmount,
        cancelledQuantity,
      ]),
    ).toEqual([
      ["Octopus", "1.000", "20.00", undefined],
      ["Croquettes", "1.000", "10.00", undefined],
      [TORTE, "1.000", "0.00", "1.000"],
    ]);
    expect(listed.map(({ lineId, name }) => [lineId, name])).toEqual(
      lines.map(({ id, name }) => [id, name]),
    );
    expect(lines[0]!.optionSnapshots).toEqual(answers);
    expect(ok(await reopening(party.tabId)).bill).toMatchObject({
      discounts: [{ target: { kind: "line", lineId: listed[1]!.lineId }, takes: "2.00" }],
    });
  });

  it("include a set menu's own row, which carries its price", async () => {
    await inTx(venue, async (tx) => {
      const [wine] = await tx
        .select()
        .from(menuItems)
        .where(eq(menuItems.id, venue.offerFor("Red wine bottle")));
      const copy = await setMenuOnFullMenu(tx, wine!.menuId, wine!.productId!);
      await priceSetMenuDish(tx, { ...copy, fullMenuId: wine!.menuId }, { aLaCarte: 3000 });
    });
    const party = await seatedWith(venue, "Red wine bottle");
    await serve(venue, party, party.tabId, "Red wine bottle");
    await pay(party.tabId, "card", "14.00");
    await finishTable(venue, party);
    await reopen(party.tabId);

    expect(
      (await dishes(party.tabId)).map(({ name, netAmount }) => [name, netAmount]).sort(),
    ).toEqual([
      ["Daily menu", "14.00"],
      ["Red wine bottle", "0.00"],
    ]);
  });
});

describe("the receipt GET /api/working-orders/:id/reopening names", () => {
  it("is the bill's own until it is corrected, then its newest correction, open and closed", async () => {
    const bill = await finished();
    const own = { saleId: saleOf(bill.tabId), workingOrderId: bill.tabId };
    const receipt = async () => ok(await reopening(bill.tabId)).receipt;
    expect(await receipt()).toEqual(own);
    await reopen(bill.tabId);
    expect(await receipt()).toEqual(own);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    ok(await refundOverpaid(bill.tabId, bill.cardId, "9.50"));
    expect(await receipt()).toEqual(own);
    ok(await pressClose(venue, venue.cookie, bill.tabId));

    const corrected = { saleId: corrections(bill.tabId)[0]!.id, workingOrderId: null };
    expect(await receipt()).toEqual(corrected);
    expect(ok(await reopening(bill.tabId))).toMatchObject({
      correction: { saleId: corrected.saleId, way: "printed" },
    });
    await reopen(bill.tabId);
    expect(await receipt()).toEqual(corrected);
    ok(await closeUnchanged(venue, bill.tabId));
    expect(await receipt()).toEqual(corrected);
    const latest = venue.db.get<{ closedAt: string }>(sql`
      select closed_at as closedAt from bill_reopenings
      where working_order_id = ${bill.tabId} and corrective_sale_id is null`)!;
    expect(ok(await reopening(bill.tabId))).toMatchObject({ closedAt: latest.closedAt });
  });

  it("is absent while the bill has none", async () => {
    const open = await seatedWith(venue, TORTE);
    expect(ok(await reopening(open.tabId))).not.toHaveProperty("receipt");
  });
});

describe("a finished table's reopened bill", () => {
  it("files nothing for 10% off given and taken off again", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await billDiscount(bill.tabId, "4.80"));
    const before = fiscalRecordCount(venue);
    const [discount] = ok(await reopening(bill.tabId)).removable as string[];

    ok(await removeDiscount(bill.tabId, discount!));
    ok(await closeUnchanged(venue, bill.tabId));

    expect(await statusOf(venue, bill.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue)).toBe(before);
    expect(corrections(bill.tabId)).toEqual([]);
  });

  it("files one correction of a dish given free and refunded, at the dish's VAT", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, TORTE, "18.00"));
    const before = fiscalRecordCount(venue);

    ok(await refundOverpaid(bill.tabId, bill.cardId, "18.00"));
    expect(ok(await reopening(bill.tabId))).toMatchObject({ reopened: true, atTable: false });
    expect(ok(await get(`/api/working-orders/${bill.tabId}/payments`))).toMatchObject({
      status: "open",
      total: "30.00",
      received: "30.00",
      overpaid: "0.00",
    });
    expect((await openRowOf(bill.tabId))!.bill).toMatchObject({
      offTable: { correctionDue: true },
    });
    expect(fiscalRecordCount(venue)).toBe(before);

    ok(await pressClose(venue, venue.cookie, bill.tabId));

    expect(await statusOf(venue, bill.tabId)).toBe("settled");
    expect(fiscalRecordCount(venue)).toBe(before + 1);
    const filed = corrections(bill.tabId);
    expect(filed).toEqual([expect.objectContaining({ total: -1800 })]);
    expect(JSON.parse(filed[0]!.vat)).toEqual([
      expect.objectContaining({ rate: "10.00", base: "-16.36" }),
    ]);
  });

  it("stays open once made free and refunded whole, until staff close it with one correction", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await billDiscount(bill.tabId, "48.00"));

    await refundThenClose(bill, "48.00");

    expect(corrections(bill.tabId)).toEqual([expect.objectContaining({ total: -4800 })]);
  });

  it("stays open while its card refund waits, and after the card pays it back, until staff close it with one correction", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, TORTE, "18.00"));
    const submissionId = await waitingRefund(bill, "18.00", { overpaid: true });
    expect(ok(await reopening(bill.tabId))).toMatchObject({ reopened: true });
    expect(corrections(bill.tabId)).toEqual([]);

    venue.card.scriptNextRefund({ made: "completed", answer: "made" });
    ok(await refund(bill.tabId, bill.cardId, "18.00", { overpaid: true, submissionId }));
    expect(ok(await reopening(bill.tabId))).toMatchObject({ reopened: true });
    expect(corrections(bill.tabId)).toEqual([]);

    ok(await pressClose(venue, venue.cookie, bill.tabId));
    const filed = corrections(bill.tabId);
    expect(filed).toEqual([expect.objectContaining({ total: -1800 })]);
    expect(ok(await reopening(bill.tabId))).toMatchObject({
      reopened: false,
      receipt: { saleId: filed[0]!.id },
    });
  });

  it("closes unchanged a bill part refunded before it was reopened, filing nothing", async () => {
    const bill = await finished();
    ok(await refund(bill.tabId, bill.cardId, "10.00"));
    await reopen(bill.tabId);
    expect(ok(await reopening(bill.tabId)).bill).toMatchObject({ stillOwed: "10.00" });
    const before = fiscalRecordCount(venue);

    ok(await closeUnchanged(venue, bill.tabId));

    expect(fiscalRecordCount(venue)).toBe(before);
    expect(corrections(bill.tabId)).toEqual([]);
  });

  it("is named by its corrected receipt, from which it can be reopened again", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    await refundThenClose(bill, "9.50");
    const receipt = ok(await get(`/api/transactions/${corrections(bill.tabId)[0]!.id}/receipt`));
    expect(receipt).toMatchObject({ billId: bill.tabId });
    expect(receipt).not.toHaveProperty("closedByBox");
    expect(receipt).not.toHaveProperty("workingOrderId");

    expect(ok(await reopening(receipt.billId as string))).toMatchObject({ mayReopen: true });
    await reopen(receipt.billId as string);
    expect(await statusOf(venue, bill.tabId)).toBe("open");
  });

  it("names who issued its receipt, and who closed it on its corrected one", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    const cookie = await cookieOfPersonHolding({ venue }, "payment.take");
    const closer = { ...venue, cookie };
    await changeThenPress(closer, bill.tabId, async () =>
      ok(await refundOverpaid(bill.tabId, bill.cardId, "9.50")),
    );
    const issuedBy = async (saleId: string) =>
      ok(await get(`/api/transactions/${saleId}/receipt`)).issuedBy;
    expect(await issuedBy(saleOf(bill.tabId))).toBe("Anna");
    const { id } = corrections(bill.tabId)[0]!;
    const name = await issuedBy(id);
    expect(name).toMatch(/^Only payment.take /);

    type Listed = { saleId: string; type: string; staff: { id: string; name: string } | null };
    const listed = async (query: string) => {
      const page = ok(await get(`/api/transactions?${query}`)) as unknown as { rows: Listed[] };
      return page.rows.filter(({ saleId, type }) => saleId === id && type !== "refund");
    };
    const staff = { id: expect.any(String) as string, name };
    expect(await listed("type=corrective&preset=any")).toMatchObject([{ staff }]);
    const [{ staff: closedBy }] = (await listed("type=corrective&preset=any")) as [Listed];
    for (const type of ["corrective", "bills"])
      expect(await listed(`type=${type}&preset=any&staffId=${closedBy!.id}`)).toMatchObject([
        { staff: closedBy },
      ]);
  });
});

it("keeps a reopened Counter order in Bills and out of both parked lists", async () => {
  const ordinary = await parked(venue, TORTE);
  const counter = await parked(venue, TORTE);
  await payInCash(venue, counter, "18.00");
  const paidAt = settledAt(counter);
  await reopen(counter);
  const parkedOrders = ok(await get("/api/working-orders")) as unknown as { id: string }[];
  const parkedBills = ok(await get("/api/transactions?type=open&status=parked")).rows as {
    bill: { workingOrderId: string };
  }[];
  for (const ids of [
    parkedOrders.map((o) => o.id),
    parkedBills.map((r) => r.bill.workingOrderId),
  ]) {
    expect(ids).toContain(ordinary);
    expect.soft(ids).not.toContain(counter);
  }
  expect.soft((await openRowOf(counter))?.bill).toMatchObject({ offTable: { paidAt } });
  expect(ok(await get(`/api/bills/${counter}`))).toMatchObject({ offTable: { paidAt } });
});

it("says a Counter order was once left unpaid, and keeps its name, also once reopened and closed still owing", async () => {
  const id = await parked(venue, TORTE);
  // An order moved here from a table keeps that table's name.
  venue.db.run(sql`update working_orders set label = 'Terrace 3' where id = ${id}`);
  const trading = {
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
    admission: testTradingAdmission(),
  };
  await placeOrder(trading, venue.cfg, id, venue.operatorId);
  await issueOrderInvoice(trading, venue.cfg, id, venue.operatorId);
  await inTx(venue, (tx) =>
    insertDeparture(tx, id, brandSaleId(saleOf(id)), decimal("18.00"), {
      partyId: null,
      reason: "",
      recordedBy: null,
      authorizedBy: null,
      source: "business_day_close",
      deviceId: null,
    }),
  );
  const row = async () => ok(await get(`/api/bills/${id}`));
  const left = { label: "Terrace 3", partyId: null, onceLeftUnpaid: true };
  expect(await row()).toMatchObject({ collectionStatus: "left_without_paying", ...left });
  await reopen(id);
  ok(await closeUnchanged(venue, id));
  expect(await row()).toMatchObject({ collectionStatus: "left_without_paying", ...left });
  expect((await openRowOf(id))?.bill).toMatchObject({ collectionStatus: "left_without_paying" });

  await payInCash(venue, id, "18.00");
  expect((await openRowOf(id))?.bill?.collectionStatus ?? null).toBeNull();
});

it.each([
  [
    "a table's printed bill",
    async () => (await printed(venue, await seatedWith(venue, TORTE))).tabId,
  ],
  ["a Counter order with its receipt", () => placedIssuedBill(venue, TORTE)],
])("does not say that %s was ever left unpaid", async (_, unpaid) => {
  const row = ok(await get(`/api/bills/${await unpaid()}`));
  expect(row).toMatchObject({ collectionStatus: "waiting_for_payment" });
  expect(row).not.toHaveProperty("onceLeftUnpaid");
});

describe("a finished table's reopened bill in the lists", () => {
  it("keeps its table's name in Bills once left unpaid, reopened and closed still owing", async () => {
    const bill = await departed(venue, TORTE);
    const row = async () => ok(await get(`/api/bills/${bill.tabId}`));
    const name = nameOf(bill.tableId);
    const left = { label: name, tables: [name], onceLeftUnpaid: true };
    expect(await row()).toMatchObject({ collectionStatus: "left_without_paying", ...left });
    ok(await reopenInPlace(venue, bill.tabId));
    expect(await row()).toMatchObject({ offTable: { paidAt: null }, ...left });
    ok(await closeUnchanged(venue, bill.tabId));
    expect(await row()).toMatchObject({ collectionStatus: "left_without_paying", ...left });
  });

  const listedBills = async (path: string) =>
    (
      ok(await get(path)) as unknown as {
        rows: { workingOrderId?: string; bill?: Record<string, unknown> }[];
      }
    ).rows.map((row): Record<string, unknown> => row.bill ?? row);
  const statusIn = async (path: string, billId: string) =>
    (await listedBills(path)).find((row) => row.workingOrderId === billId)?.collectionStatus;

  it("lists a bill left unpaid, once reopened, changed and left open, also with its last dish taken off, but no bill that never had one", async () => {
    const empty = await seatedWith(venue);
    const bill = await departed(venue, TORTE);
    ok(await reopenInPlace(venue, bill.tabId));
    ok(await discountDish(bill.tabId, TORTE, "4.00"));
    const listed = {
      workingOrderId: bill.tabId,
      offTable: { paidAt: null },
      stillOwed: "14.00",
    };
    expect((await openRowOf(bill.tabId))?.bill).toMatchObject(listed);
    expect(await listedBills("/api/transactions?type=open&status=reopened")).toContainEqual(
      expect.objectContaining(listed),
    );
    const { orderNumber } = ok(await get(`/api/bills/${bill.tabId}`)) as { orderNumber: number };
    for (const q of [String(orderNumber), nameOf(bill.tableId), "14.00"])
      expect(
        await listedBills(`/api/transactions?type=all&preset=any&q=${encodeURIComponent(q)}`),
        q,
      ).toContainEqual(expect.objectContaining(listed));
    expect(await statusOf(venue, empty.tabId)).toBe("open");
    expect(await openRowOf(empty.tabId)).toBeUndefined();

    seedUnserved(venue, bill.tabId);
    const reasonId = await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON));
    ok(
      await cancelItemHttp(venue.db, venue.app, venue.supervisorTill, bill.tabId, 1, "1", {
        reasonId,
      }),
    );
    expect((await openRowOf(bill.tabId))?.bill).toMatchObject({
      ...listed,
      itemCount: 0,
      stillOwed: "0.00",
    });
  });

  it("says each bill of a finished table was left without paying again, and keeps the table's own state while it is open", async () => {
    const bill = await seatedWith(venue, TORTE);
    const beside = await seatedWith(venue, TORTE);
    venue.db.run(sql`update working_orders set party_id = ${bill.partyId}, bill_number = 2
      where id = ${beside.tabId}`);
    for (const { tabId } of [bill, beside]) markServedAtTable(venue, tabId);
    const leave = async (billId: string) => ok(await steps.leaveUnpaid(billId));
    const reopenAndClose = async (billId: string) => {
      await reopen(billId);
      ok(await closeUnchanged(venue, billId));
    };
    await leave(bill.tabId);
    await reopenAndClose(bill.tabId);
    const listed = (billId: string) => statusIn("/api/transactions?type=open", billId);
    expect(ok(await get(`/api/bills/${bill.tabId}`)).collectionStatus).toBe("waiting_for_payment");

    await leave(bill.tabId);
    await leave(beside.tabId);
    for (const { tabId } of [bill, beside]) await reopenAndClose(tabId);
    for (const { tabId } of [bill, beside]) expect(await listed(tabId)).toBe("left_without_paying");
  });

  it("says a part-paid bill was left without paying again, in Open and To pay, until it is paid", async () => {
    const bill = await seatedWith(venue, TORTE);
    markServedAtTable(venue, bill.tabId);
    await takeContribution(venue, bill.tabId, "5.00");
    ok(await steps.leaveUnpaid(bill.tabId));
    const lists = ["/api/transactions?type=open", "/api/transactions?type=open&status=to-pay"];
    const seen = () => Promise.all(lists.map((path) => statusIn(path, bill.tabId)));
    const before = await seen();
    expect(before).toEqual(["left_without_paying", "left_without_paying"]);
    await reopen(bill.tabId);
    ok(await closeUnchanged(venue, bill.tabId));
    expect(await seen()).toEqual(before);

    await payInCash(venue, bill.tabId, "13.00");
    expect(await statusOf(venue, bill.tabId)).toBe("settled");
    expect(await seen()).toEqual([undefined, undefined]);
  });

  it("keeps its table and the time it was paid in Bills, alone in its row", async () => {
    const bill = await finished();
    const paidAt = settledAt(bill.tabId);
    await reopen(bill.tabId);
    const table = nameOf(bill.tableId);

    expect(await openRowOf(bill.tabId)).toMatchObject({
      issuedAt: paidAt,
      bill: { tables: [table], total: "48.00", paid: "48.00" },
    });
    expect((await openRowOf(bill.tabId))!.bill!.offTable).toEqual({ paidAt });

    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    expect((await openRowOf(bill.tabId))!.bill).toMatchObject({
      total: "38.50",
      paid: "48.00",
      offTable: { paidAt },
    });

    ok(await refundOverpaid(bill.tabId, bill.cardId, "3.00"));
    const one = ok(await get(`/api/bills/${bill.tabId}`));
    expect(one).toMatchObject({ tables: [table], paid: "45.00", offTable: { paidAt } });
  });

  it.each(["at its table", "of a finished table", "of the Counter"])(
    "is found by what it was paid as and by what it is now, in its receipt's place, %s",
    async (where) => {
      let billId: string;
      if (where === "of the Counter") {
        billId = await placedIssuedBill(venue, TORTE);
        await payInCash(venue, billId, "18.00");
        await inTx(venue, (tx) => handOverOrder(tx, venue.cfg, billId));
        await reopen(billId);
        ok(await billDiscount(billId, "3.00"));
      } else {
        billId = (await (where === "at its table" ? paidTable() : finished())).tabId;
        await reopen(billId);
        ok(await discountDish(billId, "Octopus", "9.50"));
      }
      const saleId = saleOf(billId);
      const totals = where === "of the Counter" ? ["18.00", "15.00"] : ["48.00", "38.50"];
      const found = async (type: string, q: string) => {
        const { rows } = ok(
          await get(`/api/transactions?type=${type}&preset=any&q=${q}`),
        ) as unknown as { rows: { saleId?: string; bill?: { workingOrderId: string } }[] };
        return rows
          .filter((row) => row.saleId === saleId || row.bill?.workingOrderId === billId)
          .map((row) => (row.bill ? "the open bill" : "its receipt"));
      };
      for (const type of ["bills", "all", "open"]) {
        for (const total of totals)
          expect.soft(await found(type, total), `${type} ${total}`).toEqual(["the open bill"]);
        expect.soft(await found(type, "47.99"), `${type} 47.99`).toEqual([]);
      }
    },
  );

  it("is found by its corrected receipt's total once reopened again", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    await changeThenPress(venue, bill.tabId, async () =>
      ok(await refundOverpaid(bill.tabId, bill.cardId, "9.50")),
    );
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Croquettes", "1.00"));
    for (const total of ["48.00", "38.50", "37.50"]) {
      const { rows } = ok(
        await get(`/api/transactions?type=bills&preset=any&q=${total}`),
      ) as unknown as { rows: { bill?: { workingOrderId: string } }[] };
      expect
        .soft(
          rows.some((row) => row.bill?.workingOrderId === bill.tabId),
          total,
        )
        .toBe(true);
    }
  });

  it("says a corrected receipt is due once it is changed and exactly paid", async () => {
    const bill = await finished();
    ok(await refund(bill.tabId, bill.cardId, "9.50"));
    await reopen(bill.tabId);
    expect((await openRowOf(bill.tabId))!.bill!.offTable).not.toHaveProperty("correctionDue");

    ok(await discountDish(bill.tabId, "Octopus", "9.50"));

    expect((await openRowOf(bill.tabId))!.bill).toMatchObject({
      offTable: { correctionDue: true },
    });
  });

  it("lists two bills of one finished table apart", async () => {
    const first = await finished();
    const second = await finished();
    venue.db.run(sql`update working_orders set party_id = ${first.partyId}, bill_number = 2
      where id = ${second.tabId}`);
    await reopen(first.tabId);
    await reopen(second.tabId);
    expect(await openRowOf(first.tabId)).toBeDefined();
    expect(await openRowOf(second.tabId)).toBeDefined();
  });

  it("leaves a bill reopened at its table, or made from an older reopened one, as it was", async () => {
    const bill = await paidTable();
    await reopen(bill.tabId);
    expect((await openRowOf(bill.tabId))!.bill).not.toHaveProperty("offTable");
    expect(ok(await get(`/api/bills/${bill.tabId}`))).not.toHaveProperty("offTable");

    const source = await printed(venue, await seatedWith(venue, TORTE));
    ok(await split(venue, source.tabId, venue.cookie));
    const made = venue.db.get<{ id: string }>(sql`select id from working_orders
      where reopened_from = ${source.tabId}`)!;
    expect((await openRowOf(made.id))!.bill).not.toHaveProperty("offTable");
  });
});

describe("who may read GET /api/working-orders/:id/reopening", () => {
  it("is answered while another request holds the venue's write turn", async () => {
    const bill = await finished();
    let release!: () => void;
    let writing!: Promise<void>;
    await new Promise<void>((held) => {
      writing = inTx(venue, () => {
        held();
        return new Promise<void>((resolve) => (release = resolve));
      });
    });
    const answer = reopening(bill.tabId);
    const first = await Promise.race([answer.then(({ status }) => status), delay(2_000, "waits")]);
    release();
    await writing;
    expect(first).toBe(200);
    expect(ok(await answer)).toMatchObject({ mayReopen: true });
  });

  it("is refused, as Reopen is, on a till that neither takes orders nor takes payment", async () => {
    const bill = await finished();
    const profile = sql`select device_profile_id from devices where id = ${venue.deviceId}`;
    const { held } = venue.db.get<{ held: string }>(
      sql`select capabilities as held from device_profiles where id = (${profile})`,
    )!;
    const allow = (capabilities: string) =>
      venue.db.run(sql`update device_profiles set capabilities = ${capabilities}
        where id = (${profile})`);
    allow(JSON.stringify(["print-receipt"]));
    expect(await reopening(bill.tabId)).toMatchObject({
      status: 403,
      json: { code: "device.forbidden_action" },
    });
    allow(held);
    ok(await reopening(bill.tabId));
  });

  it("says how the bill closed on a till that takes orders only, leaving out just the address", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    ok(await refundOverpaid(bill.tabId, bill.cardId, "9.50"));
    ok(
      await send(
        emailing(),
        venue.cookie,
        "POST",
        `/api/working-orders/${bill.tabId}/close-reopened`,
        {
          how: "email",
          recipient: "guest@example.test",
          requestKey: venue.db.get<{ id: string }>(
            sql`select id from bill_reopenings where working_order_id = ${bill.tabId}`,
          )!.id,
          expectedRevision: await billRevisionOf(venue, bill.tabId),
        },
      ),
    );
    const correction = { saleId: corrections(bill.tabId)[0]!.id, way: "emailed" };
    expect(ok(await reopening(bill.tabId)).correction).toMatchObject({
      ...correction,
      recipient: "guest@example.test",
    });
    const { id, held } = venue.db.get<{ id: string; held: string }>(
      sql`select id, capabilities as held from device_profiles
        where id = (select device_profile_id from devices where id = ${venue.deviceId})`,
    )!;
    const allow = (capabilities: string) =>
      venue.db.run(sql`update device_profiles set capabilities = ${capabilities} where id = ${id}`);
    allow(JSON.stringify(["take-orders"]));
    const seen = await reopening(bill.tabId);
    allow(held);
    expect(ok(seen).correction).toMatchObject(correction);
    expect(seen.json.correction).not.toHaveProperty("recipient");
  });

  it("says the close by Email emailed its correction, under the key the till sent", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    ok(await refundOverpaid(bill.tabId, bill.cardId, "9.50"));
    ok(
      await send(
        emailing(),
        venue.cookie,
        "POST",
        `/api/working-orders/${bill.tabId}/close-reopened`,
        {
          how: "email",
          recipient: "guest@example.test",
          requestKey: randomUUID(),
          expectedRevision: await billRevisionOf(venue, bill.tabId),
        },
      ),
    );
    expect(ok(await reopening(bill.tabId)).correction).toMatchObject({
      saleId: corrections(bill.tabId)[0]!.id,
      way: "emailed",
      recipient: "guest@example.test",
    });
  });

  /** A corrected bill closed by Email to guest@example.test, and that email ended as `status`. */
  async function closedByEmail(status: "failed" | "unknown") {
    const { tabId, cardId } = await finished();
    await reopen(tabId);
    ok(await discountDish(tabId, "Octopus", "9.50"));
    ok(await refundOverpaid(tabId, cardId, "9.50"));
    const close = {
      how: "email",
      recipient: "guest@example.test",
      requestKey: randomUUID(),
      expectedRevision: await billRevisionOf(venue, tabId),
    };
    const path = `/api/working-orders/${tabId}/close-reopened`;
    ok(await send(emailing(), venue.cookie, "POST", path, close));
    const saleId = corrections(tabId)[0]!.id;
    venue.db.run(sql`update invoice_deliveries set status = ${status}, reported_at = created_at
      where sale_id = ${saleId}`);
    const emailTo = (recipient: string) =>
      inTx(venue, (tx) =>
        requestEmailDelivery(tx, saleId, {
          requestKey: randomUUID(),
          personId: venue.operatorId,
          recipient,
          transport: () => Promise.resolve(true),
        }),
      );
    return { tabId, saleId, emailTo };
  }

  it("says the close by Email was not delivered once its email failed, until it is sent again", async () => {
    const { tabId, saleId, emailTo } = await closedByEmail("failed");
    const { correction } = ok(await reopening(tabId));
    expect(correction).toMatchObject({ saleId, way: "listed" });
    expect(correction).not.toHaveProperty("recipient");

    await emailTo("right@example.test");
    expect(ok(await reopening(tabId)).correction).toMatchObject({
      way: "emailed",
      recipient: "right@example.test",
    });
  });

  it("names the address Close was given, not a later one the original also went to", async () => {
    const { tabId, saleId, emailTo } = await closedByEmail("unknown");
    await emailTo("second@example.test");
    expect(
      venue.db.all(sql`select designation, recipient from invoice_deliveries
        where sale_id = ${saleId} order by generation`),
    ).toEqual([
      { designation: "original", recipient: "guest@example.test" },
      { designation: "original", recipient: "second@example.test" },
    ]);
    expect(ok(await reopening(tabId)).correction).toMatchObject({
      way: "emailed",
      recipient: "guest@example.test",
    });
  });

  it("says a correction was printed when its email could not be queued, also once a copy is emailed", async () => {
    const bill = await finished();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    ok(await refundOverpaid(bill.tabId, bill.cardId, "9.50"));
    const recipient = "guest@example.test";
    venue.db.run(sql`create trigger refuse_email before insert on outgoing_mail
      begin select raise(abort, 'refused'); end`);
    try {
      const till = { db: venue.db, app: emailing() };
      const receipt = { medium: "email", recipient };
      ok(await pressClose(till, venue.cookie, bill.tabId, { receipt }));
    } finally {
      venue.db.run(sql`drop trigger refuse_email`);
    }
    const { id } = corrections(bill.tabId)[0]!;
    const printed = { saleId: id, way: "printed" };
    expect(ok(await reopening(bill.tabId)).correction).toMatchObject(printed);
    expect(reopeningsOf(venue.db, bill.tabId).at(-1)).toMatchObject({ closedHow: "emailed" });
    venue.db.run(sql`update print_jobs set status = 'done' where sale_id = ${id}`);
    await inTx(venue, (tx) =>
      requestEmailDelivery(tx, id, {
        requestKey: randomUUID(),
        personId: venue.operatorId,
        recipient,
        transport: () => Promise.resolve(true),
      }),
    );
    const copies = sql`select designation, medium from invoice_deliveries where sale_id = ${id}`;
    expect(venue.db.all(copies)).toEqual([{ designation: "duplicate", medium: "email" }]);
    expect(ok(await reopening(bill.tabId)).correction).toMatchObject(printed);
  });

  it("is refused to a request that does not prove the till's device", async () => {
    const bill = await finished();
    const session = venue.cookie.split("; ").find((part) => part.startsWith(SESSION_COOKIE))!;
    expect(session).not.toBe(venue.cookie);
    expect(
      await send(venue.app, session, "GET", `/api/working-orders/${bill.tabId}/reopening`),
    ).toMatchObject({ status: 401, json: { code: "device.unauthorized" } });
  });

  it("is refused to a person who may not take payments", async () => {
    const bill = await finished();
    const kept = venue.db.all<{ id: string; permissions: string }>(
      sql`select id, permissions from roles`,
    );
    venue.db.run(sql`update roles set permissions = (select json_group_array(value)
      from json_each(permissions) where value <> 'payment.take')`);
    expect(await reopening(bill.tabId)).toMatchObject({
      status: 403,
      json: { code: "authorization.not_permitted", params: { permission: "payment.take" } },
    });
    for (const { id, permissions } of kept)
      venue.db.run(sql`update roles set permissions = ${permissions} where id = ${id}`);
    ok(await reopening(bill.tabId));
  });
});

describe("Close pressed on a till that has not read the bill since", () => {
  const closeAs = async (billId: string, how: string, expectedRevision?: number) =>
    send(emailing(), venue.cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
      how,
      expectedRevision: expectedRevision ?? (await billRevisionOf(venue, billId)),
      ...(how === "email" && { recipient: "guest@example.test", requestKey: randomUUID() }),
    });
  const AMOUNT = {
    status: 400,
    json: { code: "management.request_invalid", params: { field: "amount" } },
  };
  async function paidCounter() {
    const tabId = await placedIssuedBill(venue, "Octopus", "Croquettes", TORTE);
    const cardId = await pay(tabId, "card", "48.00");
    await inTx(venue, (tx) => handOverOrder(tx, venue.cfg, tabId));
    return { tabId, cardId };
  }

  it.each([
    ["finished table's", "print"],
    ["finished table's", "email"],
    ["Counter", "print"],
    ["Counter", "email"],
  ])(
    "refuses a changed %s bill by %s while it owes, and closes it once paid",
    async (place, how) => {
      const bill = place === "Counter" ? await paidCounter() : await finished();
      await reopen(bill.tabId);
      ok(await discountDish(bill.tabId, "Octopus", "9.50"));
      const before = fiscalRecordCount(venue);
      ok(await refundOverpaid(bill.tabId, bill.cardId, "9.50"));
      const shown = await billRevisionOf(venue, bill.tabId);
      ok(await refund(bill.tabId, bill.cardId, "4.00"));
      expect(await closeAs(bill.tabId, how, shown)).toMatchObject(AMOUNT);
      expect((await closeAs(bill.tabId, "unchanged")).json.code).toBe(
        "bill.changed_since_last_close",
      );
      expect(await statusOf(venue, bill.tabId)).toBe("open");
      expect(fiscalRecordCount(venue)).toBe(before);
      expect(await openRowOf(bill.tabId)).toBeDefined();

      await pay(bill.tabId, "cash", "4.00");
      expect(await statusOf(venue, bill.tabId)).toBe("settled");
      expect(fiscalRecordCount(venue)).toBe(before + 1);
    },
  );

  it.each(["finished table's", "Counter"])(
    "closes a changed %s bill that is overpaid, filing its correction",
    async (place) => {
      const bill = place === "Counter" ? await paidCounter() : await finished();
      await reopen(bill.tabId);
      ok(await discountDish(bill.tabId, "Octopus", "9.50"));
      ok(await closeAs(bill.tabId, "print"));
      expect(await statusOf(venue, bill.tabId)).toBe("settled");
      expect(corrections(bill.tabId)).toMatchObject([{ total: -950 }]);
    },
  );

  it("closes a changed bill that owes at its table", async () => {
    const bill = await paidTable();
    await reopen(bill.tabId);
    ok(await discountDish(bill.tabId, "Octopus", "9.50"));
    ok(await refund(bill.tabId, bill.cardId, "13.50"));
    ok(await closeAs(bill.tabId, "print"));
    expect(corrections(bill.tabId)).toMatchObject([{ total: -950 }]);
  });

  it.each(["unchanged", "print"])(
    "closes by %s an unchanged bill that owed when it was reopened",
    async (how) => {
      const bill = await finished();
      ok(await refund(bill.tabId, bill.cardId, "4.00"));
      await reopen(bill.tabId);
      const before = fiscalRecordCount(venue);
      ok(await closeAs(bill.tabId, how));
      expect(await statusOf(venue, bill.tabId)).toBe("settled");
      expect(fiscalRecordCount(venue)).toBe(before);
    },
  );

  it("closes a changed Counter order never paid, which stays in Bills owing", async () => {
    const id = await placedIssuedBill(venue, "Octopus", TORTE);
    await reopen(id);
    ok(await discountDish(id, "Octopus", "9.50"));
    ok(await closeAs(id, "print"));
    expect(await statusOf(venue, id)).toBe("placed");
    expect(await openRowOf(id)).toBeDefined();
  });

  it.each(["finished table's", "Counter"])(
    "refuses a %s bill whose customer another till changed since, naming nobody",
    async (place) => {
      const bill = place === "Counter" ? await paidCounter() : await finished();
      await reopen(bill.tabId);
      const shown = await billRevisionOf(venue, bill.tabId);
      const change = (legalName: string, taxId: string) =>
        send(
          venue.app,
          venue.cookie,
          "POST",
          `/api/transactions/${saleOf(bill.tabId)}/full-invoice`,
          {
            recipient: {
              taxId,
              legalName,
              address: "2 Main Street, 28013 Madrid, Madrid",
              countryCode: "ES",
            },
            reopened: true,
          },
        );
      const before = fiscalRecordCount(venue);
      const outOfDate = { status: 409, json: { code: "working_order.out_of_date" } };
      expect(ok(await change("Harbour Foods", CUSTOMER_TAX_ID))).toEqual({ kind: "waiting" });
      for (const how of ["unchanged", "print", "email"])
        expect(await closeAs(bill.tabId, how, shown)).toMatchObject(outOfDate);

      // The same tax number under another name moves the bill on too.
      const second = await billRevisionOf(venue, bill.tabId);
      expect(ok(await change("Harbour Foods SL", CUSTOMER_TAX_ID))).toEqual({ kind: "waiting" });
      expect(await closeAs(bill.tabId, "print", second)).toMatchObject(outOfDate);
      expect(fiscalRecordCount(venue)).toBe(before);
      expect(await statusOf(venue, bill.tabId)).toBe("open");
    },
  );
});

// Last: it narrows the till's profile for good.
describe("a till limited to one zone", () => {
  it("cannot read or reopen another zone's bill, and still can its own", async () => {
    const bill = await finished();
    await onlyCounter(venue);
    const refused = { status: 403, json: { code: "service_zone.not_allowed" } };
    expect(await reopening(bill.tabId)).toMatchObject(refused);
    expect(await reopenInPlace(venue, bill.tabId)).toMatchObject(refused);
    expect(await statusOf(venue, bill.tabId)).toBe("settled");

    await inTx(venue, async (tx) => {
      const [device] = await tx
        .select({ profile: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, venue.deviceId));
      const [zone] = await tx.select().from(floorZones).where(eq(floorZones.id, venue.zoneId));
      await setProfileServiceAccess(tx, device!.profile, {
        departmentId: zone!.departmentId,
        allowedZoneIds: [venue.zoneId],
        startingZoneId: venue.zoneId,
      });
    });
    expect(ok(await reopening(bill.tabId))).toMatchObject({ mayReopen: true });
  });
});
