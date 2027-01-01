import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { readVisibleOrder } from "./orders-detail.js";
import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { formatInvoiceNumber, recordCorrection } from "@waitron/core";
import { receiptLabelsFor } from "@waitron/country-packs";
import {
  billReopenings,
  invoiceDeliveries,
  invoiceSeries,
  printJobs,
  saleLines,
  sales,
  workingOrders,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { loginWithPin } from "@waitron/identity";
import {
  AppError,
  basisPointsToDecimal,
  centsToDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { closeReopenedBill } from "./bill-reopen-close.js";
import { stillOwedOnIssuedBill } from "./bill-payment-rows.js";
import { readBillUnsent } from "./bill-unsent.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { readIssuedSales } from "./sale-due.js";
import { TradingAdmission } from "./trading-admission.js";
import {
  capturedPendingPayment,
  fiscalRecordCount,
  inTx,
  paymentRows,
  refundAsManager,
  seatedWith,
  send,
  statusOf,
  tendersOfBill,
  type Answer,
} from "./testing/bill-venue.js";
import {
  CANCEL_REASON,
  cancelItemHttp,
  GIVE_AWAY_REASON,
  reasonIdOf,
} from "./testing/cancel-line.js";
import { printedLines, withoutRules } from "./testing/decode-ticket.js";
import { changeThenPress } from "./testing/exactly-paid-fixture.js";
import { serveLine, serveSent, splitPartyBill } from "./testing/serve-line.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import { saveDraftForTest as saveDraft } from "./testing/draft-command-fixture.js";
import {
  collect,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import {
  billRevisionOf,
  dishesOf,
  finishTable,
  payInCash,
  printBill,
  printed,
  reopenInPlace,
  revisionOf,
  split,
} from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { undeliveredSaleIds } from "./testing/undelivered-alerts.js";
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
    // Print the bill prints on the till's receipt printer, which the venue's till profile allows.
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
    // A receipt can be emailed only from a department with an address to send it from.
    db.run(sql`update departments
      set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`);
  },
});

type Party = { partyId: string; tabId: string };

const settled = settledBillSteps(() => venue);

const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);
const refusal = ({ status, json }: Answer) => ({ status, code: json.code, params: json.params });

/** Closes the bill's reopening as the till asks. */
async function close(
  billId: string,
  how: string,
  {
    revision,
    app = venue.app,
    ...more
  }: {
    revision?: number;
    app?: Hono;
    recipient?: string;
    requestKey?: string;
    printerId?: string | null;
  } = {},
): Promise<Answer> {
  return send(app, venue.cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
    how,
    expectedRevision: revision ?? (await billRevisionOf(venue, billId)),
    ...more,
  });
}

/** The till's routes on a box that can send email now. */
const emailing = () => venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

/** Closes the bill's reopening with Email, to a guest's address. */
function closeByEmail(billId: string, requestKey = randomUUID(), app = emailing()) {
  return close(billId, "email", { app, recipient: "guest@example.test", requestKey });
}

/** Marks every print job done, so that an email of a printed receipt may follow. */
function printedAll() {
  venue.db.run(sql`update print_jobs set status = 'done'`);
}

/** What a close may add to: sales and records. */
function filed() {
  const [row] = venue.db.all<{ sales: number }>(sql`select count(*) as sales from sales`);
  return { sales: row!.sales, records: fiscalRecordCount(venue) };
}

function jobs() {
  return inTx(venue, (tx) =>
    tx.select({ id: printJobs.id, receiptCopy: printJobs.receiptCopy }).from(printJobs),
  );
}

/** The receipts printed since `was`: whose sale each prints, and its lines, spaces collapsed. */
async function ticketsSince(was: { id: string }[]) {
  const rows = await inTx(venue, (tx) =>
    tx
      .select({ id: printJobs.id, saleId: printJobs.saleId, payload: printJobs.payload })
      .from(printJobs),
  );
  return rows
    .filter((job) => !was.some(({ id }) => id === job.id))
    .map((job) => ({
      saleId: job.saleId,
      lines: withoutRules(printedLines(job.payload)).map((line) =>
        line.trim().replace(/\s+/g, " "),
      ),
    }));
}

async function bill(billId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ status: workingOrders.status, settledAt: workingOrders.settledAt })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row!;
}

function reopeningsOf(billId: string) {
  return inTx(venue, (tx) =>
    tx.select().from(billReopenings).where(eq(billReopenings.workingOrderId, billId)),
  );
}

async function ownSale(billId: string): Promise<string> {
  const [sale] = await inTx(venue, (tx) =>
    tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
  );
  return sale!.id;
}

async function correctivesOf(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ id: sales.id, restatesSaleId: sales.restatesSaleId })
      .from(sales)
      .where(eq(sales.correctsSaleId, saleId)),
  );
}

async function invoiceNumberOf(saleId: string): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ code: invoiceSeries.code, number: sales.invoiceNumber })
      .from(sales)
      .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
      .where(eq(sales.id, saleId)),
  );
  return formatInvoiceNumber(row!.code, row!.number);
}

/** The bill's corrected total and what it still owes on it. */
async function owing(billId: string) {
  return inTx(venue, async (tx) => {
    const { amountDue } = (await readIssuedSales(tx, [billId])).get(billId)!;
    return { amountDue, owed: await stillOwedOnIssuedBill(tx, billId, amountDue) };
  });
}

/** A table's bill of `names`, served and printed. */
async function printedBill(...names: string[]): Promise<Party> {
  return printed(venue, await seatedWith(venue, ...names));
}

async function reopen(billId: string) {
  ok(await reopenInPlace(venue, billId));
}

/** Gives the bill's dish `name` away, all of it. */
async function giveAway(billId: string, name: string) {
  const line = (await dishesOf(venue, billId)).find((row) => row.name === name)!;
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/adjustments`, {
      submissionId: randomUUID(),
      expectedRevision: await billRevisionOf(venue, billId),
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
      lineId: line.id,
      reasonId: await inTx(venue, (tx) => reasonIdOf(tx, GIVE_AWAY_REASON)),
      action: "comp",
      note: null,
    }),
  );
}

/** An administrator's correction charging the first row of the receipt `receiptId` twice over: a
 * correction by differences. */
async function chargeTwiceAsAdmin(receiptId: string): Promise<string> {
  return inTx(venue, async (tx) => {
    const [row] = await tx
      .select()
      .from(saleLines)
      .where(eq(saleLines.saleId, receiptId))
      .orderBy(saleLines.lineNo);
    const [series] = await tx
      .select({ id: invoiceSeries.id })
      .from(invoiceSeries)
      .where(
        and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, "corrective")),
      );
    const session = await loginWithPin(tx, {
      deviceId: venue.deviceId,
      personId: venue.adminId,
      pin: "1234",
    });
    const { saleId } = await recordCorrection(tx, venue.backend, {
      operationDescription: "Restaurant",
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      seriesId: brandSeriesId(series!.id),
      correctsSaleId: brandSaleId(receiptId),
      total: centsToDecimal(row!.lineGross!),
      lines: [
        {
          lineNo: 1,
          name: row!.name,
          descriptions: { [venue.cfg.locale]: row!.name },
          quantity: "1",
          unitPrice: centsToDecimal(row!.unitPrice),
          vatRate: basisPointsToDecimal(row!.vatRate),
          lineTotal: centsToDecimal(row!.lineTotal),
          lineGross: centsToDecimal(row!.lineGross!),
          correctsLineId: row!.id,
        },
      ],
      clock: venue.clock,
      authz: { sessionId: session.id },
    });
    return saleId;
  });
}

/** Orders one `name` onto the party's bill, sent to the kitchen. */
async function order(party: Party, name: string) {
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/parties/${party.partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, party.partyId),
      groups: [{ lines: [{ menuItemId: venue.offerFor(name), quantity: "1" }], release: "fire" }],
    }),
  );
}

/** Sends the Counter bill's basket, with one of each of `adding` added, with Pay in cash. */
async function payBasket(billId: string, ...adding: string[]): Promise<Answer> {
  const path = `/api/working-orders/${billId}`;
  const { json: held } = await send(venue.app, venue.cookie, "GET", path);
  const lines = held.lines as { workingOrderLineId: string; menuItemId: string }[];
  return send(venue.app, venue.cookie, "POST", `${path}/payments`, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered: "20.00",
    dining: "eat_in",
    expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, billId)),
    basket: {
      revision: held.revision,
      lines: [
        ...lines.map(({ workingOrderLineId, menuItemId }) => ({ workingOrderLineId, menuItemId })),
        ...adding.map((name) => ({ menuItemId: venue.offerFor(name) })),
      ].map((line) => ({ ...line, quantity: "1" })),
    },
  });
}

describe("POST /api/working-orders/:id/close-reopened", () => {
  it("closes a paid bill with nothing changed, filing nothing, settled again at its settled time, and moves its party's revision on", async () => {
    const party = await printedBill(TORTE);
    await payInCash(venue, party.tabId, "18.00");
    const before = await bill(party.tabId);
    expect(before.status).toBe("settled");
    await reopen(party.tabId);
    const was = filed();
    const partyRevision = revisionOf(venue, party.partyId);

    const answer = await close(party.tabId, "unchanged");

    ok(answer);
    expect(revisionOf(venue, party.partyId)).toBe(partyRevision + 1);
    expect(answer.json).toMatchObject({ workingOrderId: party.tabId, status: "settled" });
    expect(filed()).toEqual(was);
    expect(await bill(party.tabId)).toEqual(before);
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({
        closedAt: expect.any(String),
        closedBy: venue.operatorId,
        closedHow: "unchanged",
        correctiveSaleId: null,
      }),
    ]);
  });

  it("refuses an unchanged close of a bill that changed, leaving it reopened and filing nothing", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await reopen(party.tabId);
    await giveAway(party.tabId, "Croquettes");
    const was = filed();

    expect(refusal(await close(party.tabId, "unchanged"))).toEqual({
      status: 409,
      code: "bill.changed_since_last_close",
      params: { workingOrderId: party.tabId },
    });

    expect(filed()).toEqual(was);
    expect(await statusOf(venue, party.tabId)).toBe("open");
    expect(await reopeningsOf(party.tabId)).toEqual([expect.objectContaining({ closedAt: null })]);
  });

  it("closes a printed €28.00 bill nobody paid or changed as printed and unpaid again, filing and printing nothing", async () => {
    const { tabId } = await printedBill(TORTE, "Croquettes");
    const was = { filed: filed(), jobs: await jobs() };
    await reopen(tabId);

    ok(await close(tabId, "unchanged"));

    expect({ filed: filed(), jobs: await jobs() }).toEqual(was);
    expect(await statusOf(venue, tabId)).toBe("placed");
    expect(await owing(tabId)).toEqual({ amountDue: "28.00", owed: "28.00" });
  });

  it("prints an unchanged bill, filing nothing and queueing a copy of its receipt", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    const was = { filed: filed(), jobs: await jobs() };

    ok(await close(party.tabId, "print"));

    expect(filed()).toEqual(was.filed);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    const added = (await jobs()).filter((job) => !was.jobs.some(({ id }) => id === job.id));
    expect(added).toEqual([expect.objectContaining({ receiptCopy: true })]);
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({ closedHow: "printed", correctiveSaleId: null }),
    ]);
  });

  it("prints a bill closed unchanged after an earlier close filed a change as its latest version", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await reopen(party.tabId);
    await order(party, "Octopus");
    ok(await close(party.tabId, "print"));
    const [correction] = await correctivesOf(await ownSale(party.tabId));
    await reopen(party.tabId);
    const was = { filed: filed(), jobs: await jobs() };

    ok(await close(party.tabId, "print"));

    expect(filed()).toEqual(was.filed);
    const [ticket, ...more] = await ticketsSince(was.jobs);
    expect(more).toEqual([]);
    expect(ticket!.saleId).toBe(correction!.id);
    expect(ticket!.lines).toEqual(
      expect.arrayContaining(["DUPLICADO", "Galician octopus 20,00", "TOTAL 48,00 €"]),
    );
  });

  it("files a dish added to a paid bill as one substitution of the receipt for staff who only take payments, settled again at its settled time, and prints it", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "28.00");
    const before = await bill(party.tabId);
    expect(before.status).toBe("settled");
    const receiptId = await ownSale(party.tabId);
    await reopen(party.tabId);
    await order(party, "Octopus");
    const shown = () => inTx(venue, (tx) => readVisibleOrder(tx, party.tabId, "all"));
    expect(await shown()).toMatchObject({ total: "48.00", stillOwed: "20.00" });
    const was = { filed: filed(), jobs: await jobs() };

    ok(await close(party.tabId, "print"));

    const correctives = await correctivesOf(receiptId);
    expect(correctives).toEqual([{ id: expect.any(String), restatesSaleId: receiptId }]);
    expect(filed()).toEqual({ sales: was.filed.sales + 1, records: was.filed.records + 1 });
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({ closedHow: "printed", correctiveSaleId: correctives[0]!.id }),
    ]);
    expect(await bill(party.tabId)).toEqual(before);
    expect((await owing(party.tabId)).amountDue).toBe("48.00");
    expect(await shown()).toMatchObject({ total: "48.00", credited: null });
    const added = (await jobs()).filter((job) => !was.jobs.some(({ id }) => id === job.id));
    expect(added).toEqual([expect.objectContaining({ receiptCopy: false })]);
  });

  it("refuses Print while another till's card has no answer, filing nothing: the card still counts once", async () => {
    const { tabId } = await printedBill(TORTE, "Croquettes");
    await reopen(tabId);
    await giveAway(tabId, "Croquettes");
    const cardId = await capturedPendingPayment(venue, tabId, 1800);
    const was = filed();

    expect(refusal(await close(tabId, "print"))).toEqual({
      status: 409,
      code: "order.payment_in_flight",
      params: { workingOrderId: tabId },
    });

    expect(filed()).toEqual(was);
    const deps = {
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
    };
    await inTx(venue, (tx) => completeBillPayment(tx, deps, venue.cfg, cardId, new Date()));

    expect(filed()).toEqual({ sales: was.sales + 1, records: was.records + 1 });
    expect(await owing(tabId)).toEqual({ amountDue: "18.00", owed: "0.00" });
    expect(await statusOf(venue, tabId)).toBe("settled");
    expect(await tendersOfBill(venue, tabId)).toEqual([
      expect.objectContaining({ method: "card", amount: 1800 }),
    ]);
  });

  it("leaves a placed bill with a dish added placed, owing the dish", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "18.00");
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    await reopen(party.tabId);
    await order(party, "Octopus");

    ok(await close(party.tabId, "print"));

    expect(await bill(party.tabId)).toEqual({ status: "placed", settledAt: null });
    expect(await owing(party.tabId)).toEqual({ amountDue: "48.00", owed: "30.00" });
  });

  it("prints the payments a placed bill took on the correction it files, and what it still owes", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "18.00");
    await reopen(party.tabId);
    await order(party, "Octopus");
    const was = await jobs();

    ok(await close(party.tabId, "print"));

    const [ticket] = await ticketsSince(was);
    expect(ticket!.lines.slice(ticket!.lines.indexOf("TOTAL 48,00 €"))).toEqual(
      expect.arrayContaining(["Efectivo 18,00 €", "Pendiente 30,00 €"]),
    );
  });

  it("prints the payments of a paid bill on the correction it files", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "28.00");
    await reopen(party.tabId);
    await order(party, "Octopus");
    const was = await jobs();

    ok(await close(party.tabId, "print"));

    const [ticket] = await ticketsSince(was);
    expect(ticket!.lines.slice(ticket!.lines.indexOf("TOTAL 48,00 €"))).toContain(
      "Efectivo 28,00 €",
    );
  });

  it("prints and emails what a paid bill owes for a dish its close added", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "28.00");
    await reopen(party.tabId);
    await order(party, "Octopus");
    const was = await jobs();

    ok(await close(party.tabId, "print"));

    const [ticket] = await ticketsSince(was);
    expect(ticket!.lines.slice(ticket!.lines.indexOf("TOTAL 48,00 €"))).toEqual(
      expect.arrayContaining(["Efectivo 28,00 €", "Pendiente 20,00 €"]),
    );
    const { result } = await inTx(venue, (tx) =>
      readReceiptEmailDocument(venue.backend, tx, venue.cfg, ticket!.saleId!),
    );
    expect(result.owed).toBe("20.00");
  });

  it("prints a bill's payments and nothing owed on the correction its close filed below what was paid", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "28.00");
    await reopen(party.tabId);
    await order(party, "Octopus");
    ok(await close(party.tabId, "print"));
    await reopen(party.tabId);
    for (const name of ["Croquettes", "Octopus"]) {
      const dish = (await dishesOf(venue, party.tabId)).find((row) => row.name === name)!;
      seedUnserved(venue, party.tabId, dish.lineNo);
      ok(
        await cancelItemHttp(
          venue.db,
          venue.app,
          venue.supervisorTill,
          party.tabId,
          dish.lineNo,
          "1",
          { reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)) },
        ),
      );
    }
    const was = await jobs();

    ok(await close(party.tabId, "print"));

    expect(await owing(party.tabId)).toEqual({ amountDue: "18.00", owed: "-10.00" });
    const [ticket] = await ticketsSince(was);
    const payment = ticket!.lines.slice(ticket!.lines.indexOf("TOTAL 18,00 €"));
    expect(payment).toContain("Efectivo 28,00 €");
    expect(payment.filter((line) => line.startsWith("Pendiente"))).toEqual([]);
  });

  it("settles a placed bill the close leaves paid in full", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "18.00");
    await reopen(party.tabId);

    await changeThenPress(venue, party.tabId, () => giveAway(party.tabId, "Croquettes"));

    expect(await bill(party.tabId)).toEqual({ status: "settled", settledAt: expect.any(String) });
    expect(await owing(party.tabId)).toEqual({ amountDue: "18.00", owed: "0.00" });
  });

  it("files every dish cancelled off a placed bill as one correction by differences to zero, settling it so the table can finish", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    const receiptId = await ownSale(party.tabId);
    await reopen(party.tabId);
    const was = filed();

    await cancelEveryDishThenPress(party.tabId);

    const correctives = await correctivesOf(receiptId);
    expect(correctives).toEqual([{ id: expect.any(String), restatesSaleId: null }]);
    const [corrective] = await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.id, correctives[0]!.id)),
    );
    expect(corrective).toEqual({ total: -2800 });
    expect(filed()).toEqual({ sales: was.sales + 1, records: was.records + 1 });
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({ closedHow: "printed", correctiveSaleId: correctives[0]!.id }),
    ]);
    expect(await bill(party.tabId)).toEqual({ status: "settled", settledAt: expect.any(String) });
    expect(await owing(party.tabId)).toEqual({ amountDue: "0.00", owed: "0.00" });
    expect(filed()).toEqual({ sales: was.sales + 1, records: was.records + 1 });
    await finishTable(venue, party);
  });

  it("files every dish cancelled off a placed bill whose earlier close filed a new version as one correction by differences to zero, and prints it", async () => {
    const party = await closedWithOctopusAdded();
    const receiptId = await ownSale(party.tabId);
    await reopen(party.tabId);
    const was = { filed: filed(), jobs: await jobs() };

    await cancelEveryDishThenPress(party.tabId);

    const filedNow = (await correctivesOf(receiptId)).filter(({ id }) => id !== party.correctionId);
    expect(filedNow).toEqual([{ id: expect.any(String), restatesSaleId: null }]);
    const [corrective] = await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.id, filedNow[0]!.id)),
    );
    expect(corrective).toEqual({ total: -4800 });
    expect(filed()).toEqual({ sales: was.filed.sales + 1, records: was.filed.records + 1 });
    expect((await reopeningsOf(party.tabId)).at(-1)).toEqual(
      expect.objectContaining({ closedHow: "printed", correctiveSaleId: filedNow[0]!.id }),
    );
    expect(await bill(party.tabId)).toEqual({ status: "settled", settledAt: expect.any(String) });
    expect(await owing(party.tabId)).toEqual({ amountDue: "0.00", owed: "0.00" });
    const [ticket, ...more] = await ticketsSince(was.jobs);
    expect(more).toEqual([]);
    expect(ticket!.saleId).toBe(filedNow[0]!.id);
    const labels = receiptLabelsFor(venue.cfg.locale);
    expect(ticket!.lines).toEqual(
      expect.arrayContaining([`${labels.restaurantService} -48,00`, "TOTAL -48,00 €"]),
    );
    const named = ticket!.lines[ticket!.lines.indexOf(labels.correctsInvoiceInFull) + 1];
    expect(named?.startsWith(`${await invoiceNumberOf(party.correctionId)} `)).toBe(true);
    await finishTable(venue, party);
  });

  it("settles a placed bill closed with a dish added once the rest is paid", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "18.00");
    await reopen(party.tabId);
    await order(party, "Octopus");
    ok(await close(party.tabId, "print"));

    await payInCash(venue, party.tabId, "30.00");

    expect(await bill(party.tabId)).toEqual({ status: "settled", settledAt: expect.any(String) });
    expect(await owing(party.tabId)).toEqual({ amountDue: "48.00", owed: "0.00" });
  });

  it("files every dish cancelled off a paid bill whose earlier close filed a new version as one correction by differences to zero, and emails it", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await payInCash(venue, party.tabId, "28.00");
    const before = await bill(party.tabId);
    const receiptId = await ownSale(party.tabId);
    await reopen(party.tabId);
    await order(party, "Octopus");
    ok(await close(party.tabId, "print"));
    const [version] = await correctivesOf(receiptId);
    printedAll();
    await reopen(party.tabId);
    await cancelEveryDish(party.tabId);
    const was = { filed: filed(), jobs: (await jobs()).length };

    ok(await closeByEmail(party.tabId));

    const filedNow = (await correctivesOf(receiptId)).filter(({ id }) => id !== version!.id);
    expect(filedNow).toEqual([{ id: expect.any(String), restatesSaleId: null }]);
    const [corrective] = await inTx(venue, (tx) =>
      tx.select({ total: sales.total }).from(sales).where(eq(sales.id, filedNow[0]!.id)),
    );
    expect(corrective).toEqual({ total: -4800 });
    expect(filed()).toEqual({ sales: was.filed.sales + 1, records: was.filed.records + 1 });
    expect((await jobs()).length).toBe(was.jobs);
    expect(await emailsOf(filedNow[0]!.id)).toEqual([
      { medium: "email", recipient: "guest@example.test" },
    ]);
    expect((await reopeningsOf(party.tabId)).at(-1)).toEqual(
      expect.objectContaining({ closedHow: "emailed", correctiveSaleId: filedNow[0]!.id }),
    );
    expect(await bill(party.tabId)).toEqual(before);
    expect((await owing(party.tabId)).amountDue).toBe("0.00");
  });

  it("files nothing more when a close that filed is sent again", async () => {
    const party = await printedBill(TORTE);
    const receiptId = await ownSale(party.tabId);
    await reopen(party.tabId);
    await order(party, "Croquettes");
    const revision = await billRevisionOf(venue, party.tabId);
    ok(await close(party.tabId, "print", { revision }));
    expect(await correctivesOf(receiptId)).toHaveLength(1);
    const was = filed();

    expect(refusal(await close(party.tabId, "print", { revision }))).toEqual({
      status: 409,
      code: "working_order.out_of_date",
      params: { workingOrderId: party.tabId, revision: await billRevisionOf(venue, party.tabId) },
    });
    expect(refusal(await close(party.tabId, "print"))).toEqual({
      status: 409,
      code: "bill.not_reopened",
      params: { workingOrderId: party.tabId },
    });
    expect(filed()).toEqual(was);
  });

  it("closes with nothing filed a bill whose earlier reopening added a dish, reopened again", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    await order(party, "Croquettes");
    ok(await close(party.tabId, "print"));
    await reopen(party.tabId);
    const was = filed();

    ok(await close(party.tabId, "unchanged"));

    expect(filed()).toEqual(was);
  });

  it("closes a bill reopened in a party Finish table closed, the party left closed", async () => {
    const party = await printedBill(TORTE);
    await payInCash(venue, party.tabId, "18.00");
    await finishTable(venue, party);
    await reopen(party.tabId);

    ok(await close(party.tabId, "unchanged"));

    expect(await statusOf(venue, party.tabId)).toBe("settled");
    const [row] = venue.db.all<{ state: string }>(
      sql`select state from parties where id = ${party.partyId}`,
    );
    expect(row!.state).toBe("closed");
  });

  for (const how of ["unchanged", "print"])
    for (const [paid, status] of [
      [null, "placed"],
      ["18.00", "settled"],
    ] as const)
      it(`closes a reopened ${status} Counter bill with ${how}, filing nothing and answering the bill`, async () => {
        const id = await placedIssuedBill(venue, TORTE);
        if (paid !== null) ok(await collect(venue, id, paid));
        const before = await bill(id);
        expect(before.status).toBe(status);
        await reopen(id);
        const was = filed();

        const answer = await close(id, how);

        ok(answer);
        expect(answer.json).toMatchObject({ id, revision: await billRevisionOf(venue, id) });
        expect(filed()).toEqual(was);
        expect(await bill(id)).toEqual(before);
        expect(await reopeningsOf(id)).toEqual([
          expect.objectContaining({ closedAt: expect.any(String), correctiveSaleId: null }),
        ]);
      });

  it("closes a reopened Counter bill already paid in full when its basket is sent to be paid, taking no more money", async () => {
    const id = await placedIssuedBill(venue, TORTE);
    ok(await collect(venue, id, "18.00"));
    await reopen(id);
    const was = filed();

    const answer = await payBasket(id);

    expect(answer).toMatchObject({ status: 200, json: { outcome: "settled" } });
    expect(await statusOf(venue, id)).toBe("settled");
    expect((await reopeningsOf(id)).map((row) => row.closedHow)).toEqual(["unchanged"]);
    expect(await tendersOfBill(venue, id)).toEqual([
      expect.objectContaining({ method: "cash", amount: 1800 }),
    ]);
    expect(filed()).toEqual(was);
  });

  it("closes a reopened Counter bill whose basket, sent to be paid, comes to what its payment kept after a refund", async () => {
    const id = await placedIssuedBill(venue, TORTE, "Croquettes");
    ok(await collect(venue, id, "28.00"));
    const receiptId = await ownSale(id);
    const [payment] = await paymentRows(venue, id);
    await reopen(id);
    await giveAway(id, "Croquettes");
    ok(await refundAsManager(venue, id, payment!.id, "7.00", { overpaid: true }));

    const answer = await payBasket(id, "Small beer");

    expect(answer).toMatchObject({
      status: 200,
      json: { outcome: "settled", invoice: { total: "21.00", invoiceType: "R5" } },
    });
    expect(await statusOf(venue, id)).toBe("settled");
    const [corrective, ...more] = await correctivesOf(receiptId);
    expect(more).toEqual([]);
    expect(await reopeningsOf(id)).toEqual([
      expect.objectContaining({ closedHow: "printed", correctiveSaleId: corrective!.id }),
    ]);
    expect(await paymentRows(venue, id)).toHaveLength(1);

    const was = filed();
    const again = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${id}/payments`,
      {
        submissionId: randomUUID(),
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "21.00",
        dining: "eat_in",
        expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, id)),
        basket: {
          lines: [TORTE, "Small beer"].map((name) => ({
            menuItemId: venue.offerFor(name),
            quantity: "1",
          })),
        },
      },
    );
    expect(again).toMatchObject({
      status: 200,
      json: { outcome: "settled", invoice: { total: "21.00", invoiceType: "R5" } },
    });
    expect(await paymentRows(venue, id)).toHaveLength(1);
    expect(filed()).toEqual(was);
  });

  it("files a dish given away on a reopened Counter bill as one correction and prints it", async () => {
    const id = await placedIssuedBill(venue, TORTE, "Croquettes");
    const receiptId = await ownSale(id);
    await reopen(id);
    await giveAway(id, "Croquettes");
    const was = { filed: filed(), jobs: await jobs() };

    const answer = await close(id, "print");

    ok(answer);
    expect(answer.json).toMatchObject({ id, total: "18.00" });
    expect(filed()).toEqual({ sales: was.filed.sales + 1, records: was.filed.records + 1 });
    const [correction] = await correctivesOf(receiptId);
    const [ticket, ...more] = await ticketsSince(was.jobs);
    expect(more.map(({ saleId }) => saleId)).toEqual([receiptId]);
    expect(ticket!.saleId).toBe(correction!.id);
    expect(await statusOf(venue, id)).toBe("placed");
  });

  it("refuses while the box waits for its time to be confirmed, filing nothing", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await reopen(party.tabId);
    await giveAway(party.tabId, "Croquettes");
    const was = filed();
    const refuse = vi
      .spyOn(venue.backend, "refuseUntilRecordable")
      .mockRejectedValue(new AppError("clock.unconfirmed", {}));
    try {
      expect((await close(party.tabId, "print")).json.code).toBe("clock.unconfirmed");
    } finally {
      refuse.mockRestore();
    }
    expect(filed()).toEqual(was);
    expect(await statusOf(venue, party.tabId)).toBe("open");
  });

  it("refuses while the venue's time zone is not ready, filing nothing", async () => {
    const party = await printedBill(TORTE);
    // Paid, so the close settles nothing, and only its own check can refuse.
    await payInCash(venue, party.tabId, "18.00");
    await reopen(party.tabId);
    await order(party, "Croquettes");
    const was = filed();

    await expect(
      inTx(venue, (tx) =>
        closeReopenedBill(
          tx,
          {
            db: venue.db,
            backend: venue.backend,
            clock: venue.clock,
            admission: new TradingAdmission(),
          },
          venue.cfg,
          party.tabId,
          "printed",
          { personId: venue.operatorId },
        ),
      ),
    ).rejects.toMatchObject({ code: "venue.time_zone_not_ready" });

    expect(filed()).toEqual(was);
    expect(await statusOf(venue, party.tabId)).toBe("open");
  });

  it("emails an unchanged bill's receipt, filing nothing", async () => {
    const party = await printedBill(TORTE);
    const receiptId = await ownSale(party.tabId);
    printedAll();
    await reopen(party.tabId);
    const was = { filed: filed(), jobs: (await jobs()).length };

    ok(await closeByEmail(party.tabId));

    expect({ filed: filed(), jobs: (await jobs()).length }).toEqual(was);
    expect(await emailsOf(receiptId)).toEqual([
      { medium: "email", recipient: "guest@example.test" },
    ]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({ closedHow: "emailed", correctiveSaleId: null }),
    ]);
  });

  it("files a changed bill and emails the correction, printing nothing", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    const receiptId = await ownSale(party.tabId);
    printedAll();
    await reopen(party.tabId);
    await order(party, "Octopus");
    const was = { filed: filed(), jobs: (await jobs()).length };

    ok(await closeByEmail(party.tabId));

    const correctives = await correctivesOf(receiptId);
    expect(correctives).toEqual([{ id: expect.any(String), restatesSaleId: receiptId }]);
    expect(filed()).toEqual({ sales: was.filed.sales + 1, records: was.filed.records + 1 });
    expect((await jobs()).length).toBe(was.jobs);
    expect(await emailsOf(correctives[0]!.id)).toEqual([
      { medium: "email", recipient: "guest@example.test" },
    ]);
    expect(await emailsOf(receiptId)).toEqual([]);
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({ closedHow: "emailed", correctiveSaleId: correctives[0]!.id }),
    ]);
  });

  it("emails the correction by differences it files, not the receipt", async () => {
    const party = await printedBill(TORTE);
    const receiptId = await ownSale(party.tabId);
    printedAll();
    const earlierId = await chargeTwiceAsAdmin(receiptId);
    await reopen(party.tabId);
    await order(party, "Octopus");

    ok(await closeByEmail(party.tabId));

    const correction = (await correctivesOf(receiptId)).find(({ id }) => id !== earlierId);
    expect(correction).toEqual({ id: expect.any(String), restatesSaleId: null });
    expect(await emailsOf(correction!.id)).toEqual([
      { medium: "email", recipient: "guest@example.test" },
    ]);
    expect(await emailsOf(receiptId)).toEqual([]);
  });

  it("refuses the same Email close sent again, so only one email is queued", async () => {
    const party = await printedBill(TORTE);
    const receiptId = await ownSale(party.tabId);
    printedAll();
    await reopen(party.tabId);
    const requestKey = randomUUID();
    const revision = await billRevisionOf(venue, party.tabId);
    const app = emailing();
    ok(
      await close(party.tabId, "email", {
        app,
        revision,
        recipient: "guest@example.test",
        requestKey,
      }),
    );

    expect(
      refusal(
        await close(party.tabId, "email", {
          app,
          revision,
          recipient: "guest@example.test",
          requestKey,
        }),
      ),
    ).toEqual({
      status: 409,
      code: "working_order.out_of_date",
      params: { workingOrderId: party.tabId, revision: await billRevisionOf(venue, party.tabId) },
    });
    expect(await emailsOf(receiptId)).toHaveLength(1);
  });

  it("refuses an Email close of a later reopening sent with an earlier email's request key, filing nothing", async () => {
    const party = await printedBill(TORTE);
    const receiptId = await ownSale(party.tabId);
    printedAll();
    await reopen(party.tabId);
    const requestKey = randomUUID();
    ok(await closeByEmail(party.tabId, requestKey));
    await reopen(party.tabId);
    const was = filed();

    expect(refusal(await closeByEmail(party.tabId, requestKey, venue.app))).toEqual({
      status: 409,
      code: "submission.id_reused",
      params: { submissionId: requestKey },
    });

    expect(filed()).toEqual(was);
    expect(await emailsOf(receiptId)).toHaveLength(1);
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({ closedHow: "emailed" }),
      expect.objectContaining({ closedAt: null }),
    ]);
  });

  it("refuses Email without an address or a request key, leaving the bill reopened", async () => {
    const party = await printedBill(TORTE);
    printedAll();
    await reopen(party.tabId);
    const app = emailing();
    const was = filed();

    expect(refusal(await close(party.tabId, "email", { app, requestKey: randomUUID() }))).toEqual({
      status: 400,
      code: "management.request_invalid",
      params: { field: "recipient" },
    });
    expect(
      refusal(await close(party.tabId, "email", { app, recipient: "guest@example.test" })),
    ).toEqual({ status: 400, code: "management.request_invalid", params: { field: "requestKey" } });
    expect(filed()).toEqual(was);
    expect(await statusOf(venue, party.tabId)).toBe("open");
  });

  it("refuses Email while this box cannot send email, filing nothing and leaving the bill reopened", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    printedAll();
    await reopen(party.tabId);
    await order(party, "Octopus");
    const was = filed();

    expect(refusal(await closeByEmail(party.tabId, randomUUID(), venue.app))).toEqual({
      status: 409,
      code: "invoice_delivery.email_unavailable",
      params: {},
    });
    expect(filed()).toEqual(was);
    expect(await reopeningsOf(party.tabId)).toEqual([expect.objectContaining({ closedAt: null })]);
  });

  for (const how of ["unchanged", "print", "email"])
    it(`refuses ${how} while the operator's own dishes are not yet sent, filing nothing and leaving them to send`, async () => {
      const party = await printedBill(TORTE);
      printedAll();
      await reopen(party.tabId);
      await unsentDish(party, venue.operatorId);
      const was = filed();

      expect(refusal(await close(party.tabId, how, { app: emailing(), ...emailBody() }))).toEqual({
        status: 409,
        code: "bill.unsent_dishes",
        params: { billId: party.tabId },
      });

      expect(filed()).toEqual(was);
      expect(await unsentOn(party.tabId)).toEqual([
        { personId: venue.operatorId, name: expect.any(String), quantity: "1.000" },
      ]);
      expect(await reopeningsOf(party.tabId)).toEqual([
        expect.objectContaining({ closedAt: null }),
      ]);
    });

  it("refuses a bill someone else is editing, filing nothing and leaving their dishes", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await reopen(party.tabId);
    await order(party, "Octopus");
    await unsentDish(party, venue.adminId);
    const was = filed();

    expect(refusal(await close(party.tabId, "print"))).toEqual({
      status: 409,
      code: "draft.taken_over",
      params: expect.objectContaining({ billId: party.tabId, ownerId: venue.adminId }),
    });

    expect(filed()).toEqual(was);
    expect(await unsentOn(party.tabId)).toEqual([
      { personId: venue.adminId, name: expect.any(String), quantity: "1.000" },
    ]);
    expect(await statusOf(venue, party.tabId)).toBe("open");
  });

  it("refuses a bill that is not reopened", async () => {
    const party = await printedBill(TORTE);
    expect(refusal(await close(party.tabId, "unchanged"))).toEqual({
      status: 409,
      code: "bill.not_reopened",
      params: { workingOrderId: party.tabId },
    });
  });

  it("refuses a printer named in the request, filing nothing: a close prints on the till's own receipt printer", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    await reopen(party.tabId);
    await giveAway(party.tabId, "Croquettes");
    const was = { filed: filed(), jobs: await jobs() };

    for (const printerId of [randomUUID(), null])
      expect(refusal(await close(party.tabId, "print", { printerId }))).toEqual({
        status: 400,
        code: "management.request_invalid",
        params: { field: "printerId" },
      });

    expect(filed()).toEqual(was.filed);
    expect(await jobs()).toEqual(was.jobs);
    expect(await statusOf(venue, party.tabId)).toBe("open");
  });

  it("refuses a way of closing it does not take", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    for (const how of ["emailed", "printed", undefined])
      expect(refusal(await close(party.tabId, how as string))).toEqual({
        status: 400,
        code: "management.request_invalid",
        params: { field: "how" },
      });
    expect(await statusOf(venue, party.tabId)).toBe("open");
  });
});

/** The email attempts made for the sale `saleId`. */
function emailsOf(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ medium: invoiceDeliveries.medium, recipient: invoiceDeliveries.recipient })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );
}

const emailBody = () => ({ recipient: "guest@example.test", requestKey: randomUUID() });

/** Saves one Torte, not sent, in `ownerId`'s draft on the party's bill. */
async function unsentDish(party: Party, ownerId: string) {
  await inTx(venue, (tx) =>
    saveDraft(tx, party.partyId, ownerId, {
      billId: party.tabId,
      draftId: null,
      revision: 0,
      lines: [
        {
          menuItemId: venue.offerFor(TORTE),
          quantity: "1",
          options: [],
          extras: [],
          note: null,
          courseId: null,
          makeAt: null,
        },
      ],
    }),
  );
}

/** Who has dishes not yet sent on the bill, and how many. */
function unsentOn(billId: string) {
  return inTx(venue, (tx) => readBillUnsent(tx, billId));
}

/** Cancels every dish on the reopened bill, as a supervisor. */
async function cancelEveryDish(billId: string) {
  seedUnserved(venue, billId);
  for (const dish of await dishesOf(venue, billId))
    ok(
      await cancelItemHttp(venue.db, venue.app, venue.supervisorTill, billId, dish.lineNo, "1", {
        reasonId: await inTx(venue, (tx) => reasonIdOf(tx, CANCEL_REASON)),
      }),
    );
}

const cancelEveryDishThenPress = (billId: string) =>
  changeThenPress(venue, billId, () => cancelEveryDish(billId));

/** A table's bill of Torte, charged twice over by an administrator's correction by differences,
 * then reopened, an Octopus added and closed with Print, which files by differences too. */
async function chargedTwiceThenOctopusAdded() {
  const party = await printedBill(TORTE);
  const receiptId = await ownSale(party.tabId);
  const chargedId = await chargeTwiceAsAdmin(receiptId);
  await reopen(party.tabId);
  await order(party, "Octopus");
  ok(await close(party.tabId, "print"));
  const added = (await correctivesOf(receiptId)).find(({ id }) => id !== chargedId);
  expect(added).toEqual({ id: expect.any(String), restatesSaleId: null });
  return { ...party, receiptId, chargedId, addedId: added!.id };
}

/** A table's bill of Torte and Croquettes, reopened, an Octopus added and closed with Print: the
 * correction that closing filed. */
async function closedWithOctopusAdded(): Promise<Party & { correctionId: string }> {
  const party = await printedBill(TORTE, "Croquettes");
  await reopen(party.tabId);
  await order(party, "Octopus");
  ok(await close(party.tabId, "print"));
  const [correction] = await correctivesOf(await ownSale(party.tabId));
  return { ...party, correctionId: correction!.id };
}

describe("A reopened bill, closed", () => {
  it("reprints as its latest version", async () => {
    const party = await closedWithOctopusAdded();
    const was = await jobs();

    ok(await send(venue.app, venue.cookie, "POST", `/api/sales/${party.tabId}/reprint`, {}));

    const [ticket, ...more] = await ticketsSince(was);
    expect(more).toEqual([]);
    expect(ticket!.saleId).toBe(party.correctionId);
    expect(ticket!.lines).toEqual(
      expect.arrayContaining(["DUPLICADO", "Galician octopus 20,00", "TOTAL 48,00 €"]),
    );
  });

  it("reprints its receipt as filed, then the correction by differences that took every dish off", async () => {
    const party = await printedBill(TORTE);
    const receiptId = await ownSale(party.tabId);
    await reopen(party.tabId);
    await cancelEveryDishThenPress(party.tabId);
    const [correction, ...others] = await correctivesOf(receiptId);
    expect([correction, ...others]).toEqual([{ id: expect.any(String), restatesSaleId: null }]);
    const was = await jobs();

    ok(await send(venue.app, venue.cookie, "POST", `/api/sales/${party.tabId}/reprint`, {}));

    const [receipt, voided, ...more] = await ticketsSince(was);
    expect(more).toEqual([]);
    expect(receipt!.saleId).toBe(receiptId);
    expect(receipt!.lines).toEqual(
      expect.arrayContaining(["DUPLICADO", "Cheesecake 18,00", "TOTAL 18,00 €"]),
    );
    expect(voided!.saleId).toBe(correction!.id);
    expect(voided!.lines).toEqual(expect.arrayContaining(["DUPLICADO", "TOTAL -18,00 €"]));
  });

  it("reprints its latest version, then the correction by differences filed after it, never the receipt", async () => {
    const party = await closedWithOctopusAdded();
    const receiptId = await ownSale(party.tabId);
    const chargedId = await chargeTwiceAsAdmin(receiptId);
    expect(await correctivesOf(receiptId)).toEqual([
      { id: party.correctionId, restatesSaleId: receiptId },
      { id: chargedId, restatesSaleId: null },
    ]);
    const was = await jobs();

    ok(await send(venue.app, venue.cookie, "POST", `/api/sales/${party.tabId}/reprint`, {}));

    const [version, charged, ...more] = await ticketsSince(was);
    expect(more).toEqual([]);
    expect(version!.saleId).toBe(party.correctionId);
    expect(version!.lines).toEqual(
      expect.arrayContaining(["DUPLICADO", "Galician octopus 20,00", "TOTAL 48,00 €"]),
    );
    expect(charged!.saleId).toBe(chargedId);
    expect(charged!.lines).toEqual(expect.arrayContaining(["DUPLICADO", "TOTAL 18,00 €"]));
  });

  it("reprints only its latest version once a second close filed another version", async () => {
    const party = await closedWithOctopusAdded();
    const receiptId = await ownSale(party.tabId);
    await reopen(party.tabId);
    await order(party, "Croquettes");
    ok(await close(party.tabId, "print"));
    const latest = (await correctivesOf(receiptId)).find(({ id }) => id !== party.correctionId);
    expect(latest).toEqual({ id: expect.any(String), restatesSaleId: party.correctionId });
    const was = await jobs();

    ok(await send(venue.app, venue.cookie, "POST", `/api/sales/${party.tabId}/reprint`, {}));

    const [version, ...more] = await ticketsSince(was);
    expect(more).toEqual([]);
    expect(version!.saleId).toBe(latest!.id);
    expect(version!.lines).toEqual(expect.arrayContaining(["DUPLICADO", "Galician octopus 20,00"]));
  });

  it("reprints its receipt, then each correction by differences in the order they were filed", async () => {
    const bill = await chargedTwiceThenOctopusAdded();
    const was = await jobs();

    ok(await send(venue.app, venue.cookie, "POST", `/api/sales/${bill.tabId}/reprint`, {}));

    const [receipt, charged, added, ...more] = await ticketsSince(was);
    expect(more).toEqual([]);
    expect(receipt!.saleId).toBe(bill.receiptId);
    expect(receipt!.lines).toEqual(
      expect.arrayContaining(["DUPLICADO", "Cheesecake 18,00", "TOTAL 18,00 €"]),
    );
    expect(charged!.saleId).toBe(bill.chargedId);
    expect(charged!.lines).toEqual(expect.arrayContaining(["DUPLICADO", "TOTAL 18,00 €"]));
    expect(added!.saleId).toBe(bill.addedId);
    expect(added!.lines).toEqual(
      expect.arrayContaining([
        "DUPLICADO",
        "Cheesecake × -1 -18,00",
        "Galician octopus 20,00",
        "TOTAL 2,00 €",
      ]),
    );
  });

  it("prints its receipt, then each correction by differences, when closed again unchanged", async () => {
    const bill = await chargedTwiceThenOctopusAdded();
    await reopen(bill.tabId);
    const was = { filed: filed(), jobs: await jobs() };

    ok(await close(bill.tabId, "print"));

    expect(filed()).toEqual(was.filed);
    const tickets = await ticketsSince(was.jobs);
    expect(tickets.map(({ saleId }) => saleId)).toEqual([
      bill.receiptId,
      bill.chargedId,
      bill.addedId,
    ]);
    expect(tickets.every(({ lines }) => lines.includes("DUPLICADO"))).toBe(true);
  });

  it("emails its receipt and each correction by differences", async () => {
    const bill = await chargedTwiceThenOctopusAdded();
    printedAll();

    ok(
      await send(emailing(), venue.cookie, "POST", `/api/sales/${bill.tabId}/deliveries`, {
        medium: "email",
        recipient: "guest@example.test",
        requestKey: randomUUID(),
      }),
    );

    const guest = [{ medium: "email", recipient: "guest@example.test" }];
    expect(await emailsOf(bill.receiptId)).toEqual(guest);
    expect(await emailsOf(bill.chargedId)).toEqual(guest);
    expect(await emailsOf(bill.addedId)).toEqual(guest);
  });

  it("emails its receipt and each correction by differences when closed again unchanged by Email", async () => {
    const bill = await chargedTwiceThenOctopusAdded();
    printedAll();
    await reopen(bill.tabId);
    const was = filed();

    ok(await closeByEmail(bill.tabId));

    expect(filed()).toEqual(was);
    const guest = [{ medium: "email", recipient: "guest@example.test" }];
    expect(await emailsOf(bill.receiptId)).toEqual(guest);
    expect(await emailsOf(bill.chargedId)).toEqual(guest);
    expect(await emailsOf(bill.addedId)).toEqual(guest);
  });

  it("answers an email request sent again after a close filed a new version with its first attempt, queueing nothing", async () => {
    const party = await printedBill(TORTE, "Croquettes");
    printedAll();
    const app = emailing();
    const body = { medium: "email", recipient: "guest@example.test", requestKey: randomUUID() };
    const first = await send(
      app,
      venue.cookie,
      "POST",
      `/api/sales/${party.tabId}/deliveries`,
      body,
    );
    ok(first);
    await reopen(party.tabId);
    await order(party, "Octopus");
    ok(await close(party.tabId, "print"));
    const [version] = await correctivesOf(await ownSale(party.tabId));
    printedAll();
    const was = venue.db.all(sql`select id from invoice_deliveries`);

    const again = await send(
      app,
      venue.cookie,
      "POST",
      `/api/sales/${party.tabId}/deliveries`,
      body,
    );

    expect(again).toEqual(first);
    expect(venue.db.all(sql`select id from invoice_deliveries`)).toEqual(was);
    expect(await emailsOf(version!.id)).toEqual([]);
  });

  it("emails its latest version", async () => {
    const party = await closedWithOctopusAdded();
    const receiptId = await ownSale(party.tabId);
    // Both printed, so an email of either may follow.
    venue.db.run(sql`update print_jobs set status = 'done'
      where sale_id in (${receiptId}, ${party.correctionId})`);
    const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

    ok(
      await send(app, venue.cookie, "POST", `/api/sales/${party.tabId}/deliveries`, {
        medium: "email",
        recipient: "guest@example.test",
        requestKey: randomUUID(),
      }),
    );

    expect(await emailsOf(party.correctionId)).toEqual([
      { medium: "email", recipient: "guest@example.test" },
    ]);
    expect(await emailsOf(receiptId)).toEqual([]);
  });
});

describe("Print the bill on a reopened bill", () => {
  it("is refused as reopened, printing and filing nothing", async () => {
    const party = await printedBill(TORTE);
    await reopen(party.tabId);
    const was = { filed: filed(), jobs: (await jobs()).length };

    expect(refusal(await printBill(venue, party, party.tabId))).toEqual({
      status: 409,
      code: "bill.reopened",
      params: { workingOrderId: party.tabId },
    });

    expect({ filed: filed(), jobs: (await jobs()).length }).toEqual(was);
  });
});

describe("Print on a reopened bill, answering what it did", () => {
  function noReceiptPrinter() {
    const [device, set] = [venue.deviceId, sql`update devices set receipt_printer_id =`];
    const { id } = venue.db.get<{ id: string }>(
      sql`select receipt_printer_id as id from devices where id = ${device}`,
    )!;
    const restore = () => void venue.db.run(sql`${set} ${id} where id = ${device}`);
    venue.db.run(sql`${set} null where id = ${device}`);
    onTestFinished(restore);
    return restore;
  }

  /** A printed, unpaid €28.00 bill, reopened with a €20.00 dish added. */
  async function changedBill() {
    const party = await printedBill(TORTE, "Croquettes");
    printedAll();
    await reopen(party.tabId);
    await order(party, "Octopus");
    return party;
  }

  async function closedWithNoPrinter() {
    const party = await changedBill();
    const receiptId = await ownSale(party.tabId);
    const was = { filed: filed(), jobs: await jobs() };
    const restorePrinter = noReceiptPrinter();
    const answer = await close(party.tabId, "print");
    return { party, receiptId, was, answer, restorePrinter };
  }

  it("files one correction, prints it once and answers it printed", async () => {
    const { tabId } = await changedBill();
    const receiptId = await ownSale(tabId);
    const was = { filed: filed(), jobs: await jobs() };

    const answer = await close(tabId, "print");

    ok(answer);
    const [correction, ...more] = await correctivesOf(receiptId);
    expect(more).toEqual([]);
    expect(filed()).toEqual({ sales: was.filed.sales + 1, records: was.filed.records + 1 });
    expect((await ticketsSince(was.jobs)).map(({ saleId }) => saleId)).toEqual([correction!.id]);
    expect(answer.json).toMatchObject({
      workingOrderId: tabId,
      invoice: { invoiceNumber: await invoiceNumberOf(correction!.id), total: "48.00" },
    });
    expect(answer.json.correction).toEqual({
      saleId: correction!.id,
      fullInvoice: false,
      way: "printed",
    });
    expect(await undeliveredSaleIds(venue)).not.toContain(correction!.id);
  });

  it("files the same one correction on a till with no printer, prints nothing and lists it", async () => {
    const { party, receiptId, was, answer } = await closedWithNoPrinter();

    ok(answer);
    const correctives = await correctivesOf(receiptId);
    expect(correctives).toEqual([{ id: expect.any(String), restatesSaleId: receiptId }]);
    const correction = correctives[0]!.id;
    expect(filed()).toEqual({ sales: was.filed.sales + 1, records: was.filed.records + 1 });
    expect(await jobs()).toEqual(was.jobs);
    expect(await reopeningsOf(party.tabId)).toEqual([
      expect.objectContaining({ closedHow: "printed", correctiveSaleId: correction }),
    ]);
    expect(answer.json).toMatchObject({
      workingOrderId: party.tabId,
      invoice: { invoiceNumber: await invoiceNumberOf(correction), total: "48.00" },
    });
    expect(answer.json.correction).toEqual({
      saleId: correction,
      fullInvoice: false,
      way: "listed",
    });
    expect(await undeliveredSaleIds(venue)).toContain(correction);
  });

  it("closes the bill and lists its one correction when its print cannot be queued", async () => {
    const { tabId } = await changedBill();
    const receiptId = await ownSale(tabId);
    const was = { filed: filed(), jobs: await jobs() };
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    onTestFinished(() => warned.mockRestore());
    venue.db.run(sql`create temp trigger refuse_queueing before insert on print_jobs
      begin select raise(abort, 'queueing refused'); end`);
    onTestFinished(() => void venue.db.run(sql`drop trigger if exists temp.refuse_queueing`));

    const answer = await close(tabId, "print");

    ok(answer);
    const [correction, ...more] = await correctivesOf(receiptId);
    expect(more).toEqual([]);
    expect(filed()).toEqual({ sales: was.filed.sales + 1, records: was.filed.records + 1 });
    expect(await jobs()).toEqual(was.jobs);
    expect(await statusOf(venue, tabId)).toBe("placed");
    expect(answer.json.correction).toEqual({
      saleId: correction!.id,
      fullInvoice: false,
      way: "listed",
    });
    expect(await undeliveredSaleIds(venue)).toContain(correction!.id);
  });

  it("closes an unchanged bill on a till with no printer, filing, printing and listing nothing", async () => {
    const { tabId } = await printedBill(TORTE);
    printedAll();
    await reopen(tabId);
    const was = [filed(), await jobs(), await undeliveredSaleIds(venue)];
    noReceiptPrinter();

    const answer = await close(tabId, "print");

    ok(answer);
    expect(answer.json).toMatchObject({
      workingOrderId: tabId,
      invoice: { invoiceNumber: await invoiceNumberOf(await ownSale(tabId)) },
    });
    expect(answer.json).not.toHaveProperty("correction");
    expect([filed(), await jobs(), await undeliveredSaleIds(venue)]).toEqual(was);
    expect(await statusOf(venue, tabId)).toBe("placed");
  });

  it("answers no invoice or correction to Email or an unchanged close", async () => {
    const [changed, unchanged] = [await changedBill(), await printedBill(TORTE)];
    await reopen(unchanged.tabId);

    for (const answer of [
      await closeByEmail(changed.tabId),
      await close(unchanged.tabId, "unchanged"),
    ]) {
      ok(answer);
      expect(answer.json).not.toHaveProperty("invoice");
      expect(answer.json).not.toHaveProperty("correction");
    }
  });

  it.each(["Email", "Print"])(
    "lets the closed document's %s deliver a listed correction while the bill still owes",
    async (way) => {
      const { party, receiptId, was, restorePrinter } = await closedWithNoPrinter();
      const correction = (await correctivesOf(receiptId))[0]!.id;
      const after = filed();
      expect(await owing(party.tabId)).toMatchObject({ owed: "48.00" });
      const path = `/api/sales/${party.tabId}`;

      if (way === "Email") {
        const request = { medium: "email", recipient: "guest@example.test" };
        const body = { ...request, requestKey: randomUUID() };
        ok(await send(emailing(), venue.cookie, "POST", `${path}/deliveries`, body));
        expect(await emailsOf(correction)).toContainEqual(request);
        venue.db.run(sql`update invoice_deliveries set status = 'sent' where medium = 'email'`);
      } else {
        restorePrinter();
        const { status } = await venue.app.request(`${path}/reprint`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: venue.cookie },
          body: "{}",
        });
        expect(status).toBe(200);
        expect((await ticketsSince(was.jobs)).map(({ saleId }) => saleId)).toEqual([correction]);
        printedAll();
      }

      expect(await undeliveredSaleIds(venue)).not.toContain(correction);
      expect(filed()).toEqual(after);
      expect(await statusOf(venue, party.tabId)).toBe("placed");
    },
  );
});

describe("A reopened bill closed with more paid than its new total", () => {
  it("is listed €9.50 overpaid, and Finish table refuses until the €9.50 goes back", async () => {
    const { partyId, tabId } = await settled.settledCardBill();
    for (const lineNo of [1, 2]) await inTx(venue, (tx) => serveLine(tx, venue.cfg, tabId, lineNo));
    await settled.reopenedWithDiscount(tabId);

    ok(await close(tabId, "print"));

    await settled.expectHeldOverpaid(tabId, "9.50");
    const [payment] = await paymentRows(venue, tabId);

    ok(await refundAsManager(venue, tabId, payment!.id, "9.50", { overpaid: true }));

    const listed = await send(venue.app, venue.cookie, "GET", `/api/parties/${partyId}/bills`);
    const row = (listed.json as unknown as Record<string, unknown>[]).find(
      (bill) => bill.workingOrderId === tabId,
    );
    expect(row).toMatchObject({ status: "settled", outstanding: "0.00" });
    expect(row).not.toHaveProperty("overpaid");
    await finishTable(venue, { partyId });
  });

  it("keeps the table open when its other bill is left unpaid", async () => {
    const { partyId, tabId } = await seatedWith(venue, "Octopus", "Croquettes");
    const { billId: other } = await inTx(venue, (tx) =>
      splitPartyBill(tx, venue.cfg, tabId, [{ lineNo: 2 }]),
    );
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, tabId, 1));
    await settled.pay(tabId, "card", "20.00");
    await reopen(tabId);
    ok(await settled.discountDish(tabId, "Octopus", "5.00"));
    ok(await close(tabId, "print"));

    serveSent(venue, other);
    const left = await settled.leaveUnpaid(partyId, other);

    ok(left);
    expect(left.json).toMatchObject({ state: "open" });
    await settled.expectHeldOverpaid(tabId, "5.00");
  });
});

describe("Reopen bill asked from Pay, naming the bill's revision", () => {
  const splitAt = (billId: string, expectedRevision: number) =>
    split(venue, billId, venue.cookie, venue.app, { expectedRevision });

  it("refuses a bill reopened, changed and printed since, and takes one that has not moved", async () => {
    const { tabId } = await printedBill(TORTE, "Croquettes");
    const asked = await billRevisionOf(venue, tabId);
    await reopen(tabId);
    await giveAway(tabId, "Croquettes");
    ok(await close(tabId, "print"));
    const now = await billRevisionOf(venue, tabId);
    const was = filed();

    expect(refusal(await splitAt(tabId, asked))).toEqual({
      status: 409,
      code: "working_order.out_of_date",
      params: { workingOrderId: tabId, revision: now },
    });
    expect(filed()).toEqual(was);
    expect(await statusOf(venue, tabId)).toBe("placed");

    ok(await splitAt(tabId, now));
  });
});
