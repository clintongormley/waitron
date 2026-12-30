import { bookingSlot } from "@waitron/bookings/testing/booking-slot.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { SQLiteSyncDialect } from "drizzle-orm/sqlite-core";
import { BOOKINGS_CUSTOMERS, BOOKINGS_FLOOR_ANNOTATIONS, bookings } from "@waitron/bookings";
import { billPayments, diningTables, refunds, sales, tenders } from "@waitron/db";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { payments } from "@waitron/payments";
import { readBillEditState, readPartyBillIds } from "./bill-editing.js";
import { searchSources } from "./customer-search-sources.js";
import { salesOfVisits } from "./customer-search-visits.js";
import { idSet } from "./find-bill-transactions.js";
import { ALL_MODULES, enabledSearchSources } from "./modules.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import {
  inTx,
  refundCashAsManager,
  seatedWith,
  send,
  statusOf,
  takeCashContribution,
  type Answer,
} from "./testing/bill-venue.js";
import {
  changeGuest,
  CUSTOMER_SEARCH_VENUE,
  expectSameWhenBuiltAgain,
  guestOf,
  readyList,
  saveGuest,
} from "./testing/customer-search.js";
import { markDelivered } from "./testing/full-invoice-give-back.js";
import { issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { createTable } from "./testing/live-table.js";
import {
  collect,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { REISSUE_CUSTOMER, seedReissuedReceipt } from "./testing/reissued-receipt.js";
import { seedReturnedSale } from "./testing/returned-sale.js";
import {
  creditsOf,
  dishesOf,
  finishTable,
  invoiceOf,
  payByCard,
  payInCash,
  printBill,
  printed,
  revisionOf,
  split,
} from "./testing/split-after-print-fixture.js";
import { createOpenOrder } from "./working-order-open.js";

const suite = useVenueDb({ ...CUSTOMER_SEARCH_VENUE, timeoutMs: 60_000 });
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(suite.db, { printReceipts: true });
});

type Party = { partyId: string; tabId: string; tableId: string };
type Held = Awaited<ReturnType<typeof readyList>>;

async function ok(answer: Promise<Answer>) {
  const { status, json } = await answer;
  expect([200, 204], JSON.stringify(json)).toContain(status);
  return json;
}

const post = (path: string, body: unknown) => ok(send(venue.app, venue.cookie, "POST", path, body));

const nameTable = (tableId: string, label: string) =>
  inTx(venue, async (tx) => {
    await tx.update(diningTables).set({ label }).where(eq(diningTables.id, tableId));
  });

const freeTable = async (label: string, zoneId = venue.zoneId) =>
  (await inTx(venue, (tx) => createTable(tx, { label, zoneId }))).id;

async function deliveryTo(deliveryTableId: string) {
  const id = randomUUID();
  const lines = [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }];
  await inTx(venue, (tx) =>
    createOpenOrder(tx, venue.cfg, id, lines, null, { deliveryTableId, zoneId: venue.counterZone }),
  );
  return id;
}

const nameGuest = ({ partyId }: Party, name: string) =>
  ok(
    send(venue.app, venue.cookie, "PUT", `/api/parties/${partyId}/name`, {
      name,
      expectedPartyRevision: revisionOf(venue, partyId),
    }),
  );

async function move(party: Party, toTableId: string, joining?: Party) {
  const parties = [party, ...(joining === undefined ? [] : [joining])].map((p) => p.partyId);
  return post(`/api/parties/${party.partyId}/move`, {
    toTableId,
    expectedPartyRevision: revisionOf(venue, party.partyId),
    expectedEdits: await inTx(venue, async (tx) => {
      const edits = [];
      for (const id of await readPartyBillIds(tx, parties))
        edits.push(await readBillEditState(tx, id));
      return edits;
    }),
    ...(joining === undefined
      ? {}
      : {
          otherPartyId: joining.partyId,
          expectedOtherPartyRevision: revisionOf(venue, joining.partyId),
        }),
  });
}

async function onBill({ partyId }: Party, billId: string, act: string, body: object) {
  const path = `/api/bills/${billId}/${act}`;
  return post(
    path,
    await observedBillActionBody(venue.db, path, {
      ...body,
      expectedPartyRevision: revisionOf(venue, partyId),
      submissionId: randomUUID(),
    }),
  );
}

/** A party of `name` at a table called `table`, with the dishes sent. */
async function seated(name: string, table: string, ...dishes: string[]) {
  const party = await seatedWith(venue, ...dishes);
  await nameTable(party.tableId, table);
  await nameGuest(party, name);
  return party;
}

/** The last of the bill's dishes on a new bill of the same party. */
async function splitOff(party: Party, billId: string) {
  const dishes = await dishesOf(venue, billId);
  const { billId: other } = await onBill(party, billId, "move-dishes", {
    lineIds: [dishes.at(-1)!.id],
    toBillId: null,
  });
  return other as string;
}

const salesOf = async (held: Held, text: string) =>
  suite.db
    .all<{ id: string }>(salesOfVisits(idSet((await held.list.find(text))!)))
    .map(({ id }) => id)
    .sort();

describe("orders, their guests and their tables", () => {
  it("a table's guest and table are found together", async () => {
    const held = await readyList(suite.db);
    const marta = await seated("Marta Ruiz", "Terrace 3", TORTE);
    await seated("Marta Vega", "Terrace 4", TORTE);
    await seated("Bruno", "Garden 3", TORTE);
    for (const text of ["marta terrace 3", "3 ruiz", "Ruiz Terrace"])
      expect(await held.list.find(text)).toEqual([marta.tabId]);
    expect(await held.list.find("terrace")).toHaveLength(2);
    expect(await held.list.find("bruno terrace")).toEqual([]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a guest and a table saved on two records of one visit are found together", async () => {
    const held = await readyList(suite.db);
    const party = await seated("Marta", "Terrace 3", TORTE);
    await inTx(venue, (tx) => guestOf(tx, party.tabId, "Rosa Gil"));
    expect(await held.list.find("rosa terrace marta")).toEqual([party.tabId]);
    await changeGuest(suite.db, party.tabId, { name: "Ana" });
    expect(await held.list.find("rosa terrace")).toEqual([]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a renamed guest and a renamed table are found by the new words and not the old", async () => {
    const party = await seated("Marta", "Terrace 3", TORTE);
    const table = await freeTable("Pool 1", venue.counterZone);
    const delivery = await deliveryTo(table);
    const held = await readyList(suite.db);

    await nameGuest(party, "Lucia");
    expect(await held.list.find("lucia")).toEqual([party.tabId]);
    expect(await held.list.find("marta")).toEqual([]);

    await nameTable(party.tableId, "Garden 7");
    await nameTable(table, "Beach 9");
    expect(await held.list.find("garden 7")).toEqual([party.tabId]);
    expect(await held.list.find("terrace")).toEqual([]);
    expect(await held.list.find("beach")).toEqual([delivery]);
    expect(await held.list.find("pool")).toEqual([]);

    await nameTable(table, "Pool 1");
    expect(await held.list.find("beach")).toEqual([]);
    expect(await held.list.find("pool")).toEqual([delivery]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a finished delivery is found by its table's new name, and still by the one on its receipt", async () => {
    const table = await freeTable("Pool 1", venue.counterZone);
    const delivery = await deliveryTo(table);
    await takeCashContribution(venue, delivery, "18.00");
    expect(await statusOf(venue, delivery)).toBe("settled");
    const held = await readyList(suite.db);
    await nameTable(table, "Beach 9");
    expect(await held.list.find("beach")).toEqual([delivery]);
    expect(await held.list.find("pool")).toEqual([delivery]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a table called or marked for clearing writes nothing again, and one renamed does", async () => {
    const party = await seated("Marta", "Terrace 3", TORTE);
    const table = await freeTable("Pool 1", venue.counterZone);
    const delivery = await deliveryTo(table);
    const held = await readyList(suite.db);
    const before = held.written();
    const now = new Date().toISOString();
    for (const tableId of [table, party.tableId])
      for (const change of [{ callingAt: now }, { needsClearingSince: now }, { shortName: "9" }]) {
        await inTx(venue, (tx) =>
          tx.update(diningTables).set(change).where(eq(diningTables.id, tableId)),
        );
        await held.list.refresh(new AbortController().signal);
      }
    expect(held.written()).toBe(before);
    await nameTable(table, "Beach 9");
    expect(await held.list.find("beach")).toEqual([delivery]);
    expect(held.written()).toBeGreaterThan(before);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a table renamed and named back during the build is found by its name alone", async () => {
    const table = await freeTable("Pool 1", venue.counterZone);
    const delivery = await deliveryTo(table);
    const names = ["Beach 9", "Pool 1"];
    const held = await readyList(suite.db, {
      pause: async () => {
        const name = names.shift();
        if (name !== undefined) await nameTable(table, name);
      },
    });
    expect(names).toEqual([]);
    expect(await held.list.find("beach")).toEqual([]);
    expect(await held.list.find("pool")).toEqual([delivery]);
  });

  it("a moved party's paid and unpaid bills are found by the new table, and still by the old, which its row names too", async () => {
    const party = await seated("Marta", "Terrace 3", TORTE, "Small beer");
    const paid = await splitOff(party, party.tabId);
    await takeCashContribution(venue, paid, "3.00");
    expect(await statusOf(venue, paid)).toBe("settled");
    const held = await readyList(suite.db);
    const both = [party.tabId, paid].sort();
    await move(party, await freeTable("Garden 7"));
    expect((await held.list.find("garden"))?.sort()).toEqual(both);
    expect((await held.list.find("terrace"))?.sort()).toEqual(both);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a finished party keeps the table name it had", async () => {
    const party = await seated("Marta", "Terrace 3", TORTE);
    await printed(venue, party);
    await payInCash(venue, party.tabId, "18.00");
    const held = await readyList(suite.db);
    await finishTable(venue, party);
    await nameTable(party.tableId, "Garden 7");
    expect(await held.list.find("terrace 3")).toEqual([party.tabId]);
    expect(await held.list.find("garden")).toEqual([]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("merged bills give the bill that lives on", async () => {
    const party = await seated("Marta", "Terrace 3", TORTE, "Small beer", "Octopus");
    const second = await splitOff(party, party.tabId);
    const third = await splitOff(party, party.tabId);
    await inTx(venue, (tx) => guestOf(tx, third, "Rosa Gil"));
    const held = await readyList(suite.db);
    expect(await held.list.find("rosa")).toEqual([third]);
    await onBill(party, second, "merge", { fromBillId: third });
    expect(await held.list.find("rosa")).toEqual([second]);
    await onBill(party, party.tabId, "merge", { fromBillId: second });
    expect(await held.list.find("rosa")).toEqual([party.tabId]);
    expect(await held.list.find("marta")).toEqual([party.tabId]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a bill reopened and split gives the old receipt, its credit and the new receipts", async () => {
    const held = await readyList(suite.db);
    const party = await printed(venue, await seated("Marta", "Terrace 3", TORTE, "Small beer"));
    await inTx(venue, (tx) => guestOf(tx, party.tabId, "Rosa Gil"));
    const receipt = await invoiceOf(venue, party.tabId);
    const { billId } = await ok(split(venue, party.tabId, venue.cookie));
    const reopened = billId as string;
    const other = await splitOff(party, reopened);
    for (const bill of [reopened, other]) await ok(printBill(venue, party, bill));
    const [credit] = await creditsOf(venue, receipt.id);
    const receipts = [
      receipt.id,
      credit!.id,
      (await invoiceOf(venue, reopened)).id,
      (await invoiceOf(venue, other)).id,
    ];
    expect(await salesOf(held, "marta terrace 3")).toEqual(receipts.sort());
    expect((await held.list.find("rosa"))?.sort()).toEqual([party.tabId, reopened].sort());
    expect(
      suite.db.all(sql`select 1 from working_orders where reopened_from = ${party.tabId}`),
    ).toHaveLength(1);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("gives the same list when built again", async () => {
    const held = await readyList(suite.db);
    const anna = await seated("Anna", "Terrace 3", TORTE, "Small beer");
    const beth = await seated("Beth", "Terrace 4", "Octopus");
    await held.list.refresh(new AbortController().signal);
    await move(anna, beth.tableId, beth);
    await nameTable(anna.tableId, "Garden 1");
    await nameTable(beth.tableId, "Garden 2");
    await nameGuest(beth, "Beth Gil");
    expect(await held.list.find("beth gil")).toHaveLength(2);
    await expectSameWhenBuiltAgain(suite.db, held);
  });
});

describe("receipts, invoices, payments and numbers", () => {
  const paidTorte = async () => {
    const id = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, id, "18.00")).status).toBe(200);
    return id;
  };
  const orderNumbered = (orderNumber: number) =>
    inTx(venue, async (tx) => (await seedWorkingOrder(tx, { orderNumber })).id);
  let lastOrder = 900_000;
  /** A copy of the bill's receipt under another number and order. */
  const receiptNumbered = (templateSaleId: string, invoiceNumber: number, total = 1800) =>
    inTx(venue, async (tx) => {
      const { id: workingOrderId } = await seedWorkingOrder(tx, { orderNumber: ++lastOrder });
      const [template] = await tx.select().from(sales).where(eq(sales.id, templateSaleId));
      const id = randomUUID();
      await tx.insert(sales).values({ ...template!, id, workingOrderId, invoiceNumber, total });
      return { id, workingOrderId };
    });
  /** What a card company answers; the test's own names no digits. */
  const showCard = (paymentId: string, cardLast4: string) =>
    inTx(venue, (tx) =>
      tx.update(payments).set({ cardLast4 }).where(eq(payments.billPaymentId, paymentId)),
    );
  const seriesCode = (seriesId: string) =>
    suite.db.get<{ code: string }>(sql`select code from invoice_series where id = ${seriesId}`)!
      .code;

  it("a correction, a credit and a full invoice made from a receipt belong to its order", async () => {
    const held = await readyList(suite.db);
    const order = await parked(venue, TORTE);
    await inTx(venue, (tx) => guestOf(tx, order, "Rosa Gil"));
    const { receipt, credit, fullInvoice, beerRefund } = await seedReissuedReceipt(venue, order, {
      refundBeer: true,
    });
    const correction = (await creditsOf(venue, receipt.saleId))[0]!.id;
    expect(beerRefund).toBeDefined();
    const all = [receipt.saleId, credit.saleId, fullInvoice.saleId, correction].sort();
    expect(await salesOf(held, "rosa")).toEqual(all);
    for (const text of ["acme", REISSUE_CUSTOMER.taxId, "acme rosa"]) {
      expect(await held.list.find(text)).toEqual([order]);
      expect(await salesOf(held, text)).toEqual(all);
    }
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("an address a receipt was sent to finds its bill", async () => {
    const held = await readyList(suite.db);
    const order = await paidTorte();
    const { id } = await invoiceOf(venue, order);
    await markDelivered(venue, id, { medium: "email", recipient: "pepper@example.org" });
    await held.list.refresh(new AbortController().signal);
    expect(await held.list.find("pepper@example.org")).toEqual([order]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("payments carried to a new bill find that bill", async () => {
    const held = await readyList(suite.db);
    const party = await seatedWith(venue, TORTE);
    const paymentId = await payByCard(venue, party.tabId, "5.00");
    await printed(venue, party);
    await showCard(paymentId, "0091");
    // As the guest's own page saves one.
    await inTx(venue, async (tx) => {
      const [paid] = await tx.select().from(billPayments).where(eq(billPayments.id, paymentId));
      const id = randomUUID();
      await tx.insert(billPayments).values({
        ...paid!,
        id,
        submissionId: id,
        source: "customer",
        deviceId: null,
        requestedBy: null,
        receiptEmail: "payer@example.org",
      });
    });
    for (const text of ["payer@example.org", "0091"])
      expect(await held.list.find(text)).toEqual([party.tabId]);
    const { billId } = await ok(split(venue, party.tabId, venue.cookie));
    for (const text of ["payer@example.org", "0091"])
      expect(await held.list.find(text)).toEqual([billId]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a sale returned by the other box is found by its bill's guest", async () => {
    const templateSaleId = (await invoiceOf(venue, await paidTorte())).id;
    const held = await readyList(suite.db);
    const order = await parked(venue, TORTE);
    const [linked, unlinked] = await inTx(venue, async (tx) => {
      await guestOf(tx, order, "Rosa Gil");
      const other = await seedWorkingOrder(tx);
      const from = { nodeId: venue.cfg.nodeId, templateSaleId };
      return [
        await seedReturnedSale(tx, { ...from, billId: order, total: 777 }),
        await seedReturnedSale(tx, { ...from, billId: other.id, total: 888, linked: false }),
      ];
    });
    expect(await salesOf(held, "rosa")).toEqual([linked]);
    expect(await held.list.find("rosa 7.77")).toEqual([order]);
    expect(await held.list.find("8.88")).toEqual([unlinked]);
    expect(await salesOf(held, "8.88")).toEqual([unlinked]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a deposit is found by the bill it was used on", async () => {
    const held = await readyList(suite.db);
    const party = await seated("Marta", "Terrace 3", TORTE);
    await payInCash(venue, party.tabId, "5.55", true);
    const deposit = suite.db.get<{ id: string }>(
      sql`select advance_sale_id as id from bill_advances where working_order_id = ${party.tabId}`,
    )!.id;
    expect(await salesOf(held, "marta")).toEqual([deposit]);
    expect(await held.list.find("5.55 marta")).toEqual([party.tabId]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("an amount, a payment's part and a card's digits are found", async () => {
    const held = await readyList(suite.db);
    const party = await seatedWith(venue, TORTE);
    const payment = await payByCard(venue, party.tabId, "12.34");
    await payInCash(venue, party.tabId, "5.66");
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    await showCard(payment, "0091");
    for (const text of ["18.00", "18", "18 €", "€18,00", "12.34", "5,66", "-5.66", "0091"])
      expect(await held.list.find(text), text).toEqual([party.tabId]);
    for (const text of ["12.35", "091", "91.00"])
      expect(await held.list.find(text), text).toEqual([]);
    expect(await held.hits("12.34")).toMatchObject({ amount: [party.tabId], withoutAmount: [] });
    expect(await held.hits("0091")).toMatchObject({ amount: [], withoutAmount: [party.tabId] });
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a refund's amount is found once the money is back", async () => {
    const held = await readyList(suite.db);
    const order = await paidTorte();
    const { id: saleId } = await invoiceOf(venue, order);
    const refund = await inTx(venue, async (tx) => {
      const [tender] = await tx.select().from(tenders).where(eq(tenders.saleId, saleId));
      const id = randomUUID();
      await tx.insert(refunds).values({
        id,
        saleId,
        tenderId: tender!.id,
        submissionId: randomUUID(),
        fingerprint: "one refund",
        appliedAmount: 200,
        tipAmount: 30,
        reason: "Customer returned",
        authorizedBy: venue.supervisorId,
        requestedBy: venue.supervisorId,
        source: "device",
        deviceId: venue.deviceId,
        nodeId: venue.cfg.nodeId,
        method: "cash",
        state: "pending",
      });
      return id;
    });
    expect(await held.list.find("2.30")).toEqual([]);
    await inTx(venue, (tx) =>
      tx
        .update(refunds)
        .set({ state: "completed", completedAt: new Date().toISOString() })
        .where(eq(refunds.id, refund)),
    );
    expect(await held.list.find("2.30")).toEqual([order]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a refund of a payment on an open bill finds the bill", async () => {
    const held = await readyList(suite.db);
    const party = await seatedWith(venue, TORTE);
    const payment = await payInCash(venue, party.tabId, "4.44");
    expect(await held.list.find("4.44")).toEqual([]);
    await refundCashAsManager(venue, party.tabId, payment, "4.44");
    expect(await held.list.find("4.44")).toEqual([party.tabId]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("an amount written with a space for its thousands is read whole", async () => {
    const { id } = await invoiceOf(venue, await paidTorte());
    const { workingOrderId } = await receiptNumbered(id, 70_001, 123_450);
    const held = await readyList(suite.db);
    expect(await held.hits("1 234,50 €")).toMatchObject({ amount: [workingOrderId] });
  });

  it("tells an order number, an invoice number and an amount typed in full apart from the rest", async () => {
    const { id, seriesId } = await invoiceOf(venue, await paidTorte());
    const [order, longer] = [await orderNumbered(1187), await orderNumbered(11_875)];
    const invoice = (await receiptNumbered(id, 1187)).workingOrderId;
    const amount = (await receiptNumbered(id, 70_001, 118_700)).workingOrderId;
    const held = await readyList(suite.db);
    const guest = await saveGuest(suite.db, "Bruno", "bruno1187@example.org");
    const hits = (await held.hits("1187"))!;
    expect(hits).toMatchObject({
      orderNumber: [order],
      invoiceNumber: [invoice],
      amount: [amount],
    });
    expect([...hits.withoutAmount].sort()).toEqual([order, invoice, longer, guest].sort());
    const code = seriesCode(seriesId);
    expect(await held.hits(`${code.toLowerCase()}/1187`)).toEqual({
      orderNumber: [],
      invoiceNumber: [invoice],
      amount: [],
      withoutAmount: [invoice],
    });
    expect(await held.list.find(`${code}/118`)).toEqual([]);
    expect(await held.list.find("ZZ/1187")).toEqual([]);
    expect(await held.hits("bruno 1187")).toEqual({
      orderNumber: [],
      invoiceNumber: [],
      amount: [],
      withoutAmount: [guest],
    });
  });

  it("the start of a number finds it", async () => {
    const { id } = await invoiceOf(venue, await paidTorte());
    const orders = [
      await orderNumbered(1187),
      await orderNumbered(11_800),
      await orderNumbered(11_899),
    ];
    for (const outside of [117, 119, 1179, 1190, 11_799, 11_900]) await orderNumbered(outside);
    const invoice = (await receiptNumbered(id, 1_180_000)).workingOrderId;
    await receiptNumbered(id, 1_190_000);
    const held = await readyList(suite.db);
    const hits = (await held.hits("118"))!;
    expect([...hits.withoutAmount].sort()).toEqual([...orders, invoice].sort());
    expect(hits).toMatchObject({ orderNumber: [], invoiceNumber: [], amount: [] });
    expect((await held.list.find("11800"))?.sort()).toEqual([orders[1], invoice].sort());
  });

  it("a number in the middle does not, nor does a single digit or one with a zero before it", async () => {
    const { id } = await invoiceOf(venue, await paidTorte());
    const order = await orderNumbered(51_187);
    await receiptNumbered(id, 61_187);
    const held = await readyList(suite.db);
    for (const text of ["1187", "187", "87", "5", "051"])
      expect(await held.list.find(text), text).toEqual([]);
    expect(await held.list.find("511")).toEqual([order]);
  });

  it("finds a number of six digits though a phone holds it too", async () => {
    const order = await orderNumbered(612_345);
    const guest = await saveGuest(suite.db, "Ana 612345678");
    const held = await readyList(suite.db);
    expect(await held.hits("612345")).toMatchObject({ orderNumber: [order] });
    expect((await held.list.find("612345"))?.sort()).toEqual([order, guest].sort());
    expect(await held.list.find("612 345")).toEqual([guest]);
  });
});

describe("bookings", () => {
  const withoutBookings = ALL_MODULES.filter(({ name }) => name !== "bookings");
  const book = (values: Partial<typeof bookings.$inferInsert> = {}) =>
    inTx(venue, async (tx) => {
      const [booking] = await tx
        .insert(bookings)
        .values({
          ...(await bookingSlot(
            tx,
            values.bookingDate ?? venueToday(),
            values.bookingTime ?? "21:00",
          )),
          partySize: 4,
          contactName: "Marta Ruiz",
          contactPhone: "+34 612 345 678",
          notes: "Window, allergic to nuts",
          createdBy: venue.adminId,
          ...values,
        })
        .returning({ id: bookings.id });
      return booking!.id;
    });
  /** Seats a party as the till does for a booking, by the module's own seat. */
  async function seatedOnBooking(...dishes: string[]) {
    const party = await seated("", "Terrace 3", ...dishes);
    const bookingId = await book({ tableId: party.tableId });
    await inTx(venue, (tx) =>
      BOOKINGS_FLOOR_ANNOTATIONS.seating!.open(
        tx,
        new Date(),
        party.tableId,
        bookingId,
        async () => party,
      ),
    );
    return { ...party, bookingId };
  }

  it("a booking's name or phone finds the bill it was seated on, also after a merge", async () => {
    const held = await readyList(suite.db);
    const party = await seatedOnBooking(TORTE, "Small beer");
    for (const text of ["612345678", "612 34 56 78", "0034 612345678", "345678", "ruiz terrace"])
      expect(await held.list.find(text), text).toEqual([party.tabId]);
    for (const text of ["window", "nuts"]) expect(await held.list.find(text), text).toEqual([]);
    const other = await splitOff(party, party.tabId);
    await onBill(party, other, "merge", { fromBillId: party.tabId });
    expect(await held.list.find("612345678")).toEqual([other]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a booking's phone finds the old receipt, its credit and the new receipts of a bill split after print", async () => {
    const held = await readyList(suite.db);
    const party = await printed(venue, await seatedOnBooking(TORTE, "Small beer"));
    const receipt = await invoiceOf(venue, party.tabId);
    const reopened = (await ok(split(venue, party.tabId, venue.cookie))).billId as string;
    await ok(printBill(venue, party, reopened));
    const [credit] = await creditsOf(venue, receipt.id);
    expect(await salesOf(held, "612345678")).toEqual(
      [receipt.id, credit!.id, (await invoiceOf(venue, reopened)).id].sort(),
    );
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("a deposit is found by its booking, and once used by the booking's bill alone", async () => {
    const held = await readyList(suite.db);
    const party = await seatedOnBooking(TORTE);
    const deposit = await issueBookingPayment(
      { venue },
      { bookingId: party.bookingId, tableId: party.tableId, day: venueToday() },
      { invoice: "ticket", amount: "5.00" },
    );
    expect((await held.list.find("612345678"))?.sort()).toEqual([party.tabId, deposit].sort());
    await post(`/api/working-orders/${party.tabId}/booking-payments`, {
      submissionId: randomUUID(),
      advanceSaleId: deposit,
    });
    expect(await held.list.find("612345678")).toEqual([party.tabId]);
    expect(await salesOf(held, "612345678")).toEqual([deposit]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  /** What Order details says of the order's guest, to somebody with the bookings permission. */
  async function guestIn(orderId: string) {
    const path = `/management-api/orders/${orderId}`;
    return (await ok(send(venue.orders, venue.adminDashboard, "GET", path))).guest;
  }
  const MARTA = { booking: expect.objectContaining({ contactName: "Marta Ruiz" }) };

  it("Order details gives the booking of the bill that lives on, in one read", async () => {
    const read = vi.spyOn(BOOKINGS_CUSTOMERS, "read");
    onTestFinished(() => read.mockRestore());
    const party = await seatedOnBooking(TORTE, "Small beer", "Octopus");
    const second = await splitOff(party, party.tabId);
    const third = await splitOff(party, party.tabId);
    await inTx(venue, (tx) => guestOf(tx, second, "Rosa Gil", "rosa@example.org"));
    expect(await guestIn(third)).toEqual({});
    await onBill(party, second, "merge", { fromBillId: party.tabId });
    await onBill(party, third, "merge", { fromBillId: second });
    read.mockClear();
    expect(await guestIn(third)).toEqual({
      ...MARTA,
      collection: expect.objectContaining({ name: "Rosa Gil", email: "rosa@example.org" }),
    });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("Order details gives an order's own guests before those of a bill merged into it", async () => {
    const party = await seatedOnBooking(TORTE, "Small beer");
    const other = await splitOff(party, party.tabId);
    await book({ contactName: "Bo Li", bookingTime: "22:00", tabId: other, status: "seated" });
    await inTx(venue, async (tx) => {
      await guestOf(tx, party.tabId, "Rosa Gil");
      await guestOf(tx, other, "Anna Vega");
    });
    await onBill(party, other, "merge", { fromBillId: party.tabId });
    expect(await guestIn(other)).toEqual({
      booking: expect.objectContaining({ contactName: "Bo Li" }),
      moreBookings: [expect.objectContaining({ contactName: "Marta Ruiz" })],
      collection: expect.objectContaining({ name: "Anna Vega" }),
    });
  });

  it("Order details gives the booking for a bill reopened and split", async () => {
    const party = await printed(venue, await seatedOnBooking(TORTE, "Small beer", "Octopus"));
    const reopened = (await ok(split(venue, party.tabId, venue.cookie))).billId as string;
    await splitOff(party, reopened);
    expect(await guestIn(reopened)).toEqual(MARTA);
    expect(await guestIn(party.tabId)).toEqual(MARTA);
  });

  it("a booking that became no order is copied and gives no visit, and a changed or deleted one is forgotten", async () => {
    const held = await readyList(suite.db);
    const id = await book();
    expect(await held.list.find("612345678")).toEqual([]);
    expect(held.lines()).toMatchObject([{ line: "  marta  ruiz  612345678" }]);
    const change = (values: Partial<typeof bookings.$inferInsert>) =>
      inTx(venue, (tx) => tx.update(bookings).set(values).where(eq(bookings.id, id)));
    await change({ contactName: "Anna", contactPhone: null });
    await held.list.refresh(new AbortController().signal);
    expect(held.lines()).toMatchObject([{ line: "  anna" }]);
    await inTx(venue, (tx) => tx.delete(bookings).where(eq(bookings.id, id)));
    await held.list.refresh(new AbortController().signal);
    expect(held.lines()).toEqual([]);
    await expectSameWhenBuiltAgain(suite.db, held);
  });

  it("with Bookings off, no booking is copied and a sale still saves", async () => {
    const held = await readyList(suite.db, { modules: withoutBookings });
    expect(held.list.tables).not.toContain("bookings");
    const { tabId } = await seatedOnBooking(TORTE);
    expect(await held.list.find("612345678")).toEqual([]);
    expect(await held.list.find("terrace")).toEqual([tabId]);
    await payInCash(venue, tabId, "18.00");
    expect(await statusOf(venue, tabId)).toBe("settled");
    expect(held.failures).toEqual([]);
  });
});

/** Those of `columns` whose usual name says they hold a person's name, phone, email or tax number,
 * and that are neither searched nor left out on purpose. Weaker than that: a column under any
 * other name is missed. */
function forgotten(columns: readonly string[]) {
  const searched: Record<string, string[]> = {
    working_orders: [
      "working_orders.label",
      "working_orders.bill_name",
      "parties.name",
      "collection_schedule.name",
      "collection_schedule.email",
    ],
    sales: ["sales.counterparty_legal_name", "sales.counterparty_tax_id"],
    invoice_deliveries: ["invoice_deliveries.recipient"],
    bill_payments: ["bill_payments.receipt_email"],
    bookings: ["bookings.contact_name", "bookings.contact_phone"],
  };
  for (const [source, copied] of Object.entries(searched)) {
    const { words, phones = [] } = searchSources(enabledSearchSources(ALL_MODULES)).find(
      ({ table }) => table === source,
    )!;
    const { sql: read } = new SQLiteSyncDialect().sqlToQuery(
      sql.join([...words, ...phones], sql`, `),
    );
    for (const column of copied)
      expect(read, column).toMatch(new RegExp(`\\b${column.split(".")[1]}\\b`));
  }
  const leftOut = [
    // Typed for an invoice not issued yet, or for a correction.
    "working_orders.recipient_tax_id",
    "working_orders.recipient_legal_name",
    "working_orders.invoice_delivery",
    "bill_payments.recipient_tax_id",
    "bill_payments.recipient_legal_name",
    "bill_payments.invoice_delivery",
    "invoice_corrections.delivery",
    // Staff, the restaurant itself, its suppliers and its own mail.
    "persons.email",
    "persons.pending_email",
    "persons.telephone",
    "outgoing_mail.recipient",
    "taxpayer.tax_id",
    "taxpayer.legal_name",
    "verifactu_certificates.tax_id",
    "purchase_invoices.supplier_tax_id",
  ];
  const known = new Set([...Object.values(searched).flat(), ...leftOut]);
  const personal =
    /[._](email|phone|telephone|legal_name|tax_id|contact_name|recipient|delivery)$|^(collection_schedule|parties)\.name$|^working_orders\.(label|bill_name)$/;
  expect(columns).toEqual(expect.arrayContaining([...known]));
  return columns.filter((column) => personal.test(column) && !known.has(column));
}

it("names every column with a name, phone or email that is not searched", () => {
  const columns = suite.db
    .all<{ field: string }>(
      sql`select t.name || '.' || c.name as field from sqlite_schema t, pragma_table_info(t.name) c
        where t.type = 'table'`,
    )
    .map(({ field }) => field);
  expect(forgotten(columns)).toEqual([]);
  expect(forgotten([...columns, "working_orders.guest_phone"])).toEqual([
    "working_orders.guest_phone",
  ]);
});
