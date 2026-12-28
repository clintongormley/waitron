import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { ordersFor } from "./testing/order-venue.js";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { seedPerson } from "@waitron/db/testing/seed.js";
import {
  correctionTargetsFor,
  latestVersionOf,
  listOpenIncidents,
  markIncidentHandled,
} from "@waitron/core";
import {
  invoiceSeries,
  kitchenCourses,
  openVenueDatabase,
  stampDeployment,
  taxpayer,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { addSetMenuDishes } from "@waitron/menu";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { recordFailedRefund } from "@waitron/payments";
import { computeVatReturn } from "@waitron/reporting";
import { decimal, saleId as brandSaleId } from "@waitron/shared";
import { partPaymentsAmong, readAccountantInvoices } from "./accountant-export.js";
import { advancesTakenOff } from "./advance-taken-off.js";
import { readBillAdvances } from "./bill-advances.js";
import { currentDocuments } from "./booking-advance-left.js";
import { copiedRowSources } from "./copied-row-dishes.js";
import { listDeferredPaymentInvoices } from "./deferred-payment-export.js";
import { newDayCloseJob } from "./testing/day-close-job.js";
import { dayCloseReopenedSteps } from "./testing/day-close-reopened-steps.js";
import { deferredCloseVenue } from "./testing/deferred-close-fixture.js";
import { readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery, parseTransactionsQuery } from "./find-bill-query.js";
import { returnMoney, warnMissingMoney } from "./return-money-alert.js";
import { reopenedBillMoney } from "./reopened-bill-money.js";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { readUndeliveredInvoices } from "./alert-sources.js";
import { newestCustomerJoin } from "./newest-customer.js";
import { readOrderDetail } from "./orders-detail.js";
import { latestVersionIdSql } from "./latest-version-sql.js";
import { owedReceiptJob } from "./owed-receipts.js";
import { listTaxOfficeInvoices } from "./tax-office-list.js";
import { readPartyBillReopen } from "./party-bill-reopen.js";
import { billDocumentsOf } from "./receipt-version.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { attestBillCardRefundIn, attestTenderRefundIn } from "./tender-refund-sends.js";
import { advanceBills, provisionAdvanceVenue } from "./testing/advance-bills.js";
import {
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  type BillVenue,
} from "./testing/bill-venue.js";
import { refundAsManager } from "./testing/bill-venue.js";
import { clearOldActivityLog } from "./housekeeping.js";
import { closingEditsForTest } from "./testing/party-close-fixture.js";
import { holdTenPercent } from "./testing/bill-discounts.js";
import * as cancel from "./testing/cancel-line.js";
import { correctCustomer, repeatRefused, replaceRefused } from "./testing/customer-fix.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { pressClose } from "./testing/exactly-paid-fixture.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import { priceSetMenuDish, setMenuOnFullMenu } from "./testing/set-menu-bill-fixture.js";
import { settledBillSteps } from "./testing/settled-bill-fixture.js";
import {
  billRevisionOf,
  dishesOf,
  finishTable,
  payByCard,
  printed,
  closeReopening,
  printReopened,
  reopenInPlace,
  reopeningsOf,
} from "./testing/split-after-print-fixture.js";
import { takeOver as recordSuccessor } from "./testing/taken-over.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

const migrations = migrationOptionsFor(manifestSets(), null);
const first = useVenueDb({ migrations, timeoutMs: 120_000 });
const manager = (on: BillVenue) => ({ personId: on.adminId, pin: "1234" });
const comp = (on: BillVenue) => inTx(on, (tx) => cancel.reasonIdOf(tx, cancel.GIVE_AWAY_REASON));

async function preparedVenue() {
  const venue = await provisionBillVenue(first.db, { printReceipts: true });
  await stampDeployment(first.db, "preproduction");
  await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: "2 Main Street, Madrid" }));
  return venue;
}

async function sold(kind: "receipt" | "invoice", part?: sale.Part, salad = "") {
  const venue = await preparedVenue();
  const bill = await sell(venue, kind, part, salad);
  if (kind === "invoice") await rename(venue, bill.saleId, "Quayside SL");
  return { venue, ...bill };
}

async function sell(on: BillVenue, kind: string, part?: sale.Part, salad = "") {
  const billId = await tabWith(on, "Steak", ...(salad ? [salad] : []));
  if (kind === "invoice") await sale.chooseFullInvoice(on, billId);
  const paid = (await sale.payPart(on, billId, part ?? { cash: "25.00" }))!;
  return { saleId: await sale.saleOf(on, billId), billId, paid };
}

function rename(on: BillVenue, saleId: string, legalName: string) {
  const customer = { taxId: sale.CUSTOMER_TAX_ID, legalName, countryCode: "ES" };
  return correctCustomer(on, saleId, customer, "4 Quay Street, Madrid");
}

const ok = (answer: Awaited<ReturnType<typeof send>>) =>
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);

async function answerNotPaid(box: BillVenue, billId: string) {
  const url = `/api/working-orders/${billId}/copied-bill-answer`;
  const expectedEdit = await inTx(box, (tx) => readBillEditState(tx, billId));
  const expectedRevision = await billRevisionOf(box, billId);
  const body = { answer: "normal", expectedRevision, expectedEdit };
  ok(await send(box.app, box.cookie, "POST", url, body));
}

async function order(box: BillVenue, billId: string, dish: string) {
  const [{ partyId }] = box.db.all<{ partyId: string }>(
    sql`select party_id as partyId from working_orders where id = ${billId}`,
  ) as [{ partyId: string }];
  const edit = () => inTx(box, (tx) => readBillEditState(tx, billId));
  const url = `/api/parties/${partyId}/drafts`;
  const saved = await send(box.app, box.cookie, "PUT", url, {
    billId,
    draftId: null,
    revision: 0,
    expectedEdit: await edit(),
    lines: [{ menuItemId: box.offerFor(dish), quantity: "1" }],
  });
  ok(saved);
  const draft = saved.json.draft as { id: string; revision: number; lines: { id: string }[] };
  ok(
    await send(box.app, box.cookie, "POST", `${url}/${draft.id}/submit`, {
      dining: "eat_in",
      submissionId: randomUUID(),
      expectedPartyRevision: await partyRevisionOf(box, billId),
      draftRevision: draft.revision,
      groups: [{ lineIds: [draft.lines[0]!.id], release: "fire" }],
      expectedEdit: await edit(),
    }),
  );
}

/** The box that takes over from `from`, on a copy made before `from` does `last`; `from` can go on
 * alone. */
async function takeOver(
  from: BillVenue,
  code: string,
  last = async () => {},
  standard = false,
): Promise<BillVenue> {
  const folder = await mkdtemp(join(tmpdir(), "both-corrected-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  from.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: db, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const cfg = { ...from.cfg };
  await last();
  await recordSuccessor(
    { ...from, db, cfg },
    { series: code, standard, activatedAt: new Date().toISOString() },
  );
  const environment = "preproduction";
  const seat = { clock: from.clock, db, environment, deploymentEnvironment: environment } as const;
  const backend = new VerifactuBackend(seat);
  return { ...from, db, cfg, backend, app: from.appWith({ backend, box: { db, cfg } }) };
}

async function refund(on: BillVenue, saleId: string, amount: string, way = "cash") {
  const request = sale.ask("goodwill", amount, { way });
  const body = await sale.giveBackBody(on, on.cookie, saleId, request, await comp(on));
  const url = `/api/transactions/${saleId}/give-back`;
  const answer = await send(on.app, on.cookie, "POST", url, { ...body, override: manager(on) });
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
}

async function comesBack(old: BillVenue, to: BillVenue, withoutPaper = false, now = new Date()) {
  const source = old.cfg.nodeId;
  const originals = await inTx(old, (tx) => returns.readReturnedOriginals(tx, source));
  if (withoutPaper) for (const row of originals.sales) delete row.paper;
  for (const batch of returns.makeReturnedBatches(originals))
    expect(
      await inTx(to, (tx) =>
        returns.receiveReturnedOriginals(tx, source, batch, now, {
          own: { recordDifference: () => Promise.resolve() },
        }),
      ),
    ).toMatchObject({ complete: true });
}

/** Each correction of `saleId` on `box`, and the invoice its record, list row and reprint name. */
async function named(box: BillVenue, saleId: string) {
  const all = sql`select id from sales where corrects_sale_id = ${saleId} order by rowid`;
  const rows = box.db
    .all<{ id: string }>(all)
    .map(({ id }) => ({ id, ...records.filedInvoiceOf(box.db, id) }));
  return inTx(box, async (tx) => {
    const [lists] = tx.all(sql`select ${latestVersionIdSql(sql`${saleId}`)} as version`);
    expect(lists).toEqual({ version: await latestVersionOf(tx, brandSaleId(saleId)) });
    const issued = { from: "2026-01-01", to: "2099-12-31", timeZone: "Europe/Madrid" };
    const list = await listTaxOfficeInvoices(tx, { issued, limit: 50 });
    for (const { id, number, corrects: named } of rows) {
      const { corrects } = await readTransactionReceipt(box.backend, tx, box.cfg, id);
      const listed = list.rows.find((row) => row.id === id)!.corrects;
      expect([...listed, corrects!.invoiceNumber], number).toEqual(Array(2).fill(named[0]!.number));
    }
    return rows.map((row) => `${row.number} corrects ${row.corrects[0]!.number}`);
  });
}

it("names the serving invoice once on the deferred payment sheet", async () => {
  const kit = await deferredCloseVenue(first.db);
  const { venue } = kit;
  await stampDeployment(first.db, "preproduction");
  const bill = await kit.counterOrder("placed", true);
  await kit.close(await kit.requestFor(bill, "18.00", null));
  const id = await sale.saleOf(venue, bill);
  const spare = await takeOver(venue, "N", undefined, true);
  await inTx(spare, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  await replaceRefused(spare, id, "corrective");
  await replaceRefused(venue, id, "corrective");
  const oldPair = await sale.makeFullInvoice(venue.app, venue.cookie, id);
  await sale.makeFullInvoice(spare.app, spare.cookie, id);
  await comesBack(venue, spare);
  for (const order of [
    sql`pragma reverse_unordered_selects = off`,
    sql`pragma reverse_unordered_selects = on`,
  ]) {
    spare.db.run(order);
    for (const doc of [oldPair.invoiceSaleId, oldPair.creditSaleId]) {
      const read = async (box: BillVenue) => {
        const { replaces, credits } = await inTx(box, (tx) =>
          readTransactionReceipt(box.backend, tx, box.cfg, doc),
        );
        return replaces ?? credits;
      };
      const original = await read(venue);
      expect(original).toMatchObject({ invoiceNumber: "R/1" });
      expect(await read(spare)).toEqual(original);
    }
    expect(
      await inTx(spare, (tx) =>
        listDeferredPaymentInvoices(tx, { from: "2000-01-01", to: "2099-12-31" }),
      ),
    ).toMatchObject([
      { invoiceNumber: "A/1", owed: "18.00", replacedBy: "NR/1", reissuedAs: "NX/1" },
    ]);
  }
});

it("names the last box’s full invoice for a deposit when the older invoice returns first", async () => {
  const { venue, offerFor } = await provisionAdvanceVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  const { saleId, advanceId } = await advanceBills(() => ({ venue, offerFor })).exampleTable(
    "cash",
  );
  const spare = await takeOver(venue, "N", undefined, true);
  await inTx(spare, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  const third = await takeOver(spare, "M");
  await sale.makeFullInvoice(venue.app, venue.cookie, saleId);
  const { invoiceSaleId } = await sale.makeFullInvoice(spare.app, spare.cookie, saleId);
  await comesBack(venue, third);
  await comesBack(spare, third);
  const taken = await inTx(third, (tx) => advancesTakenOff(tx, [advanceId]));
  expect(taken.get(advanceId)).toEqual({
    saleId,
    invoiceNumber: "NX/1",
    reissuedAs: invoiceSaleId,
  });
});

it.each(["before", "after"])(
  "deducts one deposit when paid %s the other full invoice returns",
  async (when) => {
    const { venue, offerFor } = await provisionAdvanceVenue(first.db);
    await stampDeployment(first.db, "preproduction");
    const table = advanceBills(() => ({ venue, offerFor }));
    const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const deposit = await table.advance(billId, "22.00");
    const spare = await takeOver(venue, "N", undefined, true);
    await inTx(spare, (tx) =>
      tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
    );
    await sale.makeFullInvoice(venue.app, venue.cookie, deposit);
    const { invoiceSaleId } = await sale.makeFullInvoice(spare.app, spare.cookie, deposit);
    const serving = advanceBills(() => ({ venue: spare, offerFor }));
    if (when === "before") await serving.payRest(billId, "49.50");
    await comesBack(venue, spare);
    await inTx(spare, async (tx) => {
      const { credits } = await readBillAdvances(tx, [billId]);
      expect(credits.get(billId)).toMatchObject([{ invoiceNumber: "NX/1", gross: "22.00" }]);
      expect((await currentDocuments(tx, [deposit])).get(deposit)?.documentSaleId).toBe(
        invoiceSaleId,
      );
    });
    if (when === "after") await serving.payRest(billId, "49.50");
    const final = await serving.restId(billId);
    const copy = await serving.readTicket(final);
    expect(copy.total).toBe("49.50");
    expect(copy.lines.filter((line) => line.advance)).toMatchObject([
      { gross: "-22.00", advance: { invoiceNumber: "NX/1" } },
    ]);
    expect(serving.recordBreakdown(invoiceSaleId)).toEqual([["10.00", "20.00", "2.00"]]);
    const parts = await inTx(spare, (tx) => partPaymentsAmong(tx, [final]));
    expect(parts).toMatchObject([{ saleId: deposit, fullInvoice: { saleId: invoiceSaleId } }]);
    expect(serving.recordBreakdown(final)).toEqual([["10.00", "45.00", "4.50"]]);
    await serving.giveBack(final, "55.00");
    const [change] = await serving.correctivesAgainst(final);
    expect((await serving.readTicket(change!.id)).corrects?.backsOut).toEqual({
      reduction: "-55.00",
      advances: [{ invoiceNumber: "NX/1", amount: "22.00" }],
    });
  },
);

it("traces the full invoice’s steak to the receipt after both boxes replaced it", async () => {
  const { venue, saleId } = await sold("receipt");
  const spare = await takeOver(venue, "N", undefined, true);
  await replaceRefused(venue, saleId, "corrective");
  await replaceRefused(spare, saleId, "corrective");
  await inTx(spare, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  const { invoiceSaleId } = await sale.makeFullInvoice(spare.app, spare.cookie, saleId);
  await comesBack(venue, spare);
  const steak = (id: string) =>
    spare.db.get<{ id: string }>(sql`select id from sale_lines where sale_id = ${id}`)!.id;
  const row = steak(invoiceSaleId);
  for (const order of [
    sql`pragma reverse_unordered_selects = off`,
    sql`pragma reverse_unordered_selects = on`,
  ]) {
    spare.db.run(order);
    const sources = await inTx(spare, (tx) => copiedRowSources(tx, brandSaleId(saleId), [row]));
    expect(sources.get(row)).toBe(steak(saleId));
  }
});

it("keeps both reissues of a refused correction and refunds against the serving box’s version", async () => {
  const { venue, saleId, billId } = await sold("receipt");
  await refund(venue, saleId, "5.00");
  const [refused] = venue.db.all<{ id: string }>(
    sql`select id from sales where corrects_sale_id = ${saleId}`,
  );
  const spare = await takeOver(venue, "N");
  const old = await repeatRefused(venue, refused!.id);
  const current = await repeatRefused(spare, refused!.id);
  const filings = (box: BillVenue, source: BillVenue) =>
    inTx(box, async (tx) => {
      const { records, deliveries } = await returns.readReturnedOriginals(tx, source.cfg.nodeId);
      return { records, deliveries };
    });
  const before = [await filings(venue, venue), await filings(spare, spare)];
  await comesBack(venue, spare);
  await comesBack(venue, spare);
  expect(await alerts(spare)).toMatchObject([
    {
      params: {
        repeatCorrection: true,
        orderId: billId,
        original: "R/1",
        returned: "R/2",
        standing: "NR/1",
      },
    },
  ]);
  expect([await filings(spare, venue), await filings(spare, spare)]).toEqual(before);
  await inTx(spare, async (tx) => {
    const range = { from: "2026-01-01", to: "2099-12-31" };
    const list = await listTaxOfficeInvoices(tx, {
      issued: { ...range, timeZone: "Europe/Madrid" },
      limit: 50,
    });
    const workbook = await readAccountantInvoices(tx, { range });
    const transactions = await readFindTransactions(
      tx,
      parseTransactionsQuery(new URLSearchParams({ preset: "any" })),
    );
    for (const id of [old, current]) {
      expect(transactions.rows.filter((row) => row.saleId === id)).toMatchObject([
        { amount: "0.00" },
      ]);
      expect(list.rows.filter((row) => row.id === id)).toMatchObject([
        { total: "20.00", corrects: ["R/1"] },
      ]);
      expect(workbook.filter((row) => row.id === id)).toMatchObject([{ total: "0.00" }]);
    }
  });
  await refund(spare, saleId, "3.00");
  const [last] = spare.db.all<{ id: string }>(
    sql`select id from sales order by rowid desc limit 1`,
  );
  expect(records.filedInvoiceOf(spare.db, last!.id)).toMatchObject({
    total: "17.00",
    corrects: [{ number: "NR/1" }],
  });
});

function rejectReopening(box: BillVenue, billId: string, wrong: string) {
  expect(() =>
    box.db.run(sql`insert into bill_reopenings
        (id, working_order_id, reopened_at, reopened_by, status_before, settled_at_before, reopened_version_id)
        select ${randomUUID()}, id, settled_at, ${box.operatorId}, status, settled_at, ${wrong}
        from working_orders where id = ${billId}`),
  ).toThrow(
    expect.objectContaining({
      cause: expect.objectContaining({
        message: "a bill reopening records the closed bill and the invoice that stands for it",
      }),
    }),
  );
}

it("lists a replaced receipt once and follows the refund on the second box’s replacement after a third takes over", async () => {
  const { venue, saleId, billId } = await sold("receipt");
  const spare = await takeOver(venue, "N");
  const old = await replaceRefused(venue, saleId, "corrective");
  const current = await replaceRefused(spare, saleId, "corrective");
  await refund(spare, saleId, "5.00");
  const third = await takeOver(spare, "M");
  await comesBack(venue, third);
  rejectReopening(third, billId, old);
  expect(await alerts(third)).toMatchObject([
    {
      params: {
        replaceReceipt: true,
        orderId: billId,
        original: "A/1",
        returned: "R/1",
        standing: "NR/1",
      },
    },
  ]);
  await inTx(third, async (tx) => {
    const rows = await readAccountantInvoices(tx, {
      range: { from: "2026-01-01", to: "2099-12-31" },
    });
    const latest = await latestVersionOf(tx, brandSaleId(current));
    expect(rows.map((row) => row.id).sort()).toEqual([saleId, old, current, latest].sort());
    expect(tx.all(sql`select ${latestVersionIdSql(sql`${saleId}`)} as id`)).toEqual([
      { id: latest },
    ]);
  });
});

it("leaves nothing to refund after F/1 gave back 5 and NX/1 gave back 20", async () => {
  const { venue, saleId } = await sold("receipt");
  const spare = await takeOver(venue, "N", undefined, true);
  await inTx(spare, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  for (const [box, amount] of [
    [venue, "5.00"],
    [spare, "20.00"],
  ] as const) {
    await sale.makeFullInvoice(box.app, box.cookie, saleId);
    await refund(box, saleId, amount);
  }
  const url = `/api/transactions/${saleId}/give-back`;
  const preview = () =>
    send(spare.app, spare.cookie, "POST", `${url}/preview`, sale.ask("goodwill", "5.00"));
  expect((await preview()).status).toBe(200);
  await comesBack(venue, spare);
  await comesBack(venue, spare);
  const view = await send(spare.app, spare.cookie, "GET", url);
  expect(view).toMatchObject({
    status: 200,
    json: {
      lines: [{ left: "5.00", credited: "20.00", available: false }],
      ways: [],
      choices: { dishes: { available: false }, goodwill: { available: false } },
    },
  });
  expect(await preview()).toMatchObject({
    status: 400,
    json: { code: "management.request_invalid", params: { field: "amount" } },
  });
  expect(await vatForYear(spare, saleId)).toMatchObject({ baseTotal: "0.00", taxTotal: "0.00" });
});

function vatForYear(spare: BillVenue, saleId: string) {
  const year = spare.db.get<{ year: number }>(
    sql`select cast(strftime('%Y', issued_at, issued_offset_minutes || ' minutes') as integer) as year from sales where id = ${saleId}`,
  )!.year;
  return inTx(spare, (tx) => computeVatReturn(tx, { year, period: { kind: "year" } }));
}

it("names the order when both boxes replace a full invoice", async () => {
  const { venue, saleId, billId } = await sold("invoice");
  const spare = await takeOver(venue, "N");
  await replaceRefused(venue, saleId);
  await replaceRefused(spare, saleId);
  await comesBack(venue, spare);
  const numbers = { original: "F/1", returned: "FR/2", standing: "NF/1" };
  expect(await alerts(spare)).toMatchObject([
    { params: { replaceInvoice: true, orderId: billId, ...numbers } },
  ]);
});

it.each(["Lighthouse SA", "Harbour SL"])(
  "keeps both names and counts one meal when both boxes change the customer, the old one to %s",
  async (oldName) => {
    const venue = await preparedVenue();
    const billId = await tabWith(venue, "Steak");
    await sale.chooseFullInvoice(venue, billId);
    await sale.payPart(venue, billId, { cash: "25.00" });
    const saleId = await sale.saleOf(venue, billId);
    const spare = await takeOver(venue, "N", undefined, true);
    await inTx(spare, (tx) =>
      tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
    );
    const change = async (box: BillVenue, legalName: string) => {
      const cookie = await inTx(box, (tx) => sale.adminTillCookie(tx, box));
      const answer = await send(
        box.app,
        cookie,
        "POST",
        `/api/transactions/${saleId}/customer-change`,
        {
          submissionId: randomUUID(),
          recipient: {
            taxId: legalName === "Lighthouse SA" ? "A58818501" : "B65410011",
            legalName,
            address: "9 Quay Street, 08001 Barcelona, Barcelona",
            countryCode: "ES",
          },
        },
      );
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      return (answer.json.invoice as { saleId: string }).saleId;
    };
    const old = await change(venue, oldName);
    const current = await change(spare, "Lighthouse SA");
    const source = venue.cfg.nodeId;
    const snapshot = await inTx(venue, (tx) => returns.readReturnedOriginals(tx, source));
    // Force the invoice over the byte limit with the original, but not with its credit.
    const padding = "x".repeat(130 * 1024);
    snapshot.records[0]!.padding = padding;
    snapshot.records.at(-1)!.padding = padding;
    const batches = returns.makeReturnedBatches(snapshot);
    expect(batches).toHaveLength(2);
    for (const batch of batches) {
      for (const record of batch.records) delete record.padding;
      expect(
        await inTx(spare, (tx) => returns.receiveReturnedOriginals(tx, source, batch, new Date())),
      ).toMatchObject({ complete: true });
      expect(await vatForYear(spare, saleId)).toMatchObject({
        baseTotal: "22.73",
        taxTotal: "2.27",
      });
    }
    snapshot.records.at(-2)!.padding = padding;
    snapshot.records.at(-1)!.padding = padding;
    expect(() => returns.makeReturnedBatches(snapshot)).toThrowError(
      expect.objectContaining({
        code: "fiscal.return_invalid",
        params: { reason: "credit and invoice exceed batch bounds" },
      }),
    );
    await comesBack(venue, spare);
    await comesBack(venue, spare);
    const numbers = { original: "F/1", returned: "F/2", standing: "NX/1" };
    expect(await alerts(spare)).toMatchObject([
      { params: { invoiceInvoice: true, orderId: billId, ...numbers } },
    ]);
    expect(records.filedRecipientsOf(spare.db, old)).toMatchObject([{ name: oldName }]);
    expect(records.filedRecipientsOf(spare.db, current)).toMatchObject([{ name: "Lighthouse SA" }]);
    const ids = [saleId, old, current].map(brandSaleId);
    const targets = await inTx(spare, (tx) => correctionTargetsFor(tx, ids));
    expect(ids.map((id) => targets.get(id))).toEqual([current, current, current]);
    expect(await vatForYear(spare, saleId)).toMatchObject({ baseTotal: "22.73", taxTotal: "2.27" });
  },
);

it("refunds on the third box after changing the customer on the second box’s invoice", async () => {
  const { venue, saleId } = await sold("receipt");
  const second = await takeOver(venue, "N", undefined, true);
  await inTx(second, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: second.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  const third = await takeOver(second, "M");
  const old = await sale.makeFullInvoice(venue.app, venue.cookie, saleId);
  await sale.makeFullInvoice(second.app, second.cookie, saleId);
  await comesBack(second, third);
  await comesBack(venue, third);
  const changed = await rename(third, old.invoiceSaleId, "Dock SL");
  expect(records.filedInvoiceOf(third.db, changed).corrects).toMatchObject([{ number: "NX/1" }]);
  const url = `/api/transactions/${saleId}/give-back/preview`;
  const preview = await send(third.app, third.cookie, "POST", url, sale.ask("goodwill", "5.00"));
  expect(preview).toMatchObject({
    status: 200,
    json: { parts: [{ kind: "correction", amount: "5.00", way: "cash" }] },
  });
  await refund(third, saleId, "5.00");
  const [last] = third.db.all<{ id: string }>(sql`select id from sales order by rowid desc`);
  expect(records.filedInvoiceOf(third.db, last!.id)).toMatchObject({
    total: "20.00",
    corrects: [{ number: records.filedInvoiceOf(third.db, changed).number }],
  });
  expect(records.filedRecipientsOf(third.db, last!.id)).toMatchObject([{ name: "Dock SL" }]);
});

it.each(["old box only", "both boxes", "both boxes before payment"])(
  "takes back the later sale and picks one full invoice when issued by %s",
  async (issuers) => {
    const unpaid = issuers === "both boxes before payment";
    const venue = await preparedVenue();
    const billId = await tabWith(venue, "Steak");
    if (unpaid)
      await printOrderForTest(
        { ...venue, admission: testTradingAdmission() },
        venue.cfg,
        billId,
        venue.operatorId,
      );
    else await sale.payPart(venue, billId, { cash: "25.00" });
    const saleId = await sale.saleOf(venue, billId);
    const spare = await takeOver(venue, "N", undefined, true);
    const old = await sale.makeFullInvoice(venue.app, venue.cookie, saleId);
    const later = await tabWith(venue, "Steak");
    await sale.payPart(venue, later, { cash: "25.00" });
    const laterId = await sale.saleOf(venue, later);
    const ids = [saleId, old.invoiceSaleId];
    let selected = old;
    if (issuers !== "old box only") {
      await inTx(spare, (tx) =>
        tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
      );
      const current = await sale.makeFullInvoice(spare.app, spare.cookie, saleId);
      ids.push(current.invoiceSaleId);
      selected = current;
    }
    const figures = () => vatForYear(spare, saleId);
    if (issuers === "both boxes") {
      const source = venue.cfg.nodeId;
      const snapshot = await inTx(venue, (tx) => returns.readReturnedOriginals(tx, source));
      const cut = snapshot.records.findIndex((row) => row.sale_id === old.invoiceSaleId);
      expect(snapshot.records[cut - 1]?.sale_id).toBe(old.creditSaleId);
      for (const batch of returns.makeReturnedBatches({
        ...snapshot,
        records: snapshot.records.slice(0, cut),
      })) {
        expect(
          await inTx(spare, (tx) =>
            returns.receiveReturnedOriginals(tx, source, batch, new Date()),
          ),
        ).toMatchObject({ complete: true });
      }
      expect(await figures()).toMatchObject({ baseTotal: "22.73", taxTotal: "2.27" });
    }
    await comesBack(venue, spare);
    await comesBack(venue, spare);
    if (issuers === "both boxes")
      expect(await figures()).toMatchObject({ baseTotal: "45.46", taxTotal: "4.54" });
    expect(spare.db.all(sql`select total from sales where id = ${laterId}`)).toEqual([
      { total: 2500 },
    ]);
    if (!unpaid) {
      const open = await alerts(spare);
      if (issuers === "old box only") expect(open).toEqual([]);
      else {
        expect(open).toMatchObject([
          {
            code: "bill.corrected_twice",
            params: {
              invoiceReceipt: true,
              orderId: billId,
              original: "A/1",
              returned: "F/1",
              standing: "NX/1",
            },
          },
        ]);
        await inTx(spare, (tx) =>
          markIncidentHandled(tx, {
            id: open[0]!.id,
            personId: spare.adminId,
            handledAt: new Date(),
          }),
        );
        await comesBack(venue, spare);
        expect(await alerts(spare)).toEqual([]);
      }
    }
    if (unpaid)
      for (const q of ["F/1", "NX/1"]) {
        const page = await inTx(spare, (tx) =>
          readFindBills(tx, parseBillsQuery(new URLSearchParams({ q }))),
        );
        expect
          .soft(
            page.rows.map((row) => row.workingOrderId),
            q,
          )
          .toEqual([billId]);
      }
    const targets = await inTx(spare, (tx) => correctionTargetsFor(tx, ids.map(brandSaleId)));
    expect(ids.map((id) => targets.get(brandSaleId(id)))).toEqual(
      ids.map(() => selected.invoiceSaleId),
    );
    expect
      .soft(
        spare.db.all(sql`select newest_customer.id from sales own
      ${newestCustomerJoin(sql`own`)} where own.id = ${saleId}`),
      )
      .toEqual([{ id: selected.invoiceSaleId }]);
    spare.db.run(sql`pragma reverse_unordered_selects = on`);
    try {
      const detail = await inTx(spare, (tx) => readOrderDetail(tx, billId, "all", false));
      expect(detail.invoices.filter((row) => row.invoiceType === "F1")).toEqual([]);
      expect(detail.otherReissues ?? []).toMatchObject(
        issuers === "old box only"
          ? []
          : [
              {
                invoice: { saleId: old.invoiceSaleId, customer: "Acme SL" },
                credit: { saleId: old.creditSaleId },
              },
            ],
      );
      expect([
        ...(detail.otherReissues ?? []).map((pair) => pair.invoice.number),
        detail.reissue?.invoice.number,
      ]).toEqual(issuers === "old box only" ? ["F/1"] : ["F/1", "NX/1"]);
      expect(detail.reissue).toMatchObject({
        invoice: { saleId: selected.invoiceSaleId, customer: "Acme SL" },
        credit: { saleId: selected.creditSaleId },
      });
    } finally {
      spare.db.run(sql`pragma reverse_unordered_selects = off`);
    }
    if (issuers === "both boxes") {
      const session = await inTx(spare, (tx) =>
        startManagementSession(tx, { method: "password", personId: spare.adminId }),
      );
      const order = await send(
        ordersFor(spare),
        `${MANAGEMENT_COOKIE}=${session.token}`,
        "GET",
        `/management-api/orders/${billId}`,
      );
      expect(order.status).toBe(200);
      const issueDay = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/);
      expect(order.json).toMatchObject({
        otherReissues: [
          {
            invoice: { saleId: old.invoiceSaleId, issueDay },
            credit: { saleId: old.creditSaleId, issueDay },
          },
        ],
        reissue: {
          invoice: { saleId: selected.invoiceSaleId, issueDay },
          credit: { saleId: selected.creditSaleId, issueDay },
        },
      });
      const filed = () => spare.db.all(sql`select id from verifactu_records order by rowid`);
      const before = filed();
      rejectReopening(spare, billId, old.invoiceSaleId);
      const reopened = await reopenInPlace(spare, billId);
      expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
      expect(
        spare.db.all(
          sql`select reopened_version_id from bill_reopenings where working_order_id = ${billId}`,
        ),
      ).toEqual([{ reopened_version_id: selected.invoiceSaleId }]);
      const closed = await send(
        spare.app,
        spare.cookie,
        "POST",
        `/api/working-orders/${billId}/close-reopened`,
        {
          how: "unchanged",
          expectedRevision: await billRevisionOf(spare, billId),
        },
      );
      expect(closed.status, JSON.stringify(closed.json)).toBe(200);
      expect(filed()).toEqual(before);
      const changed = await rename(spare, old.invoiceSaleId, "Dock SL");
      expect(records.filedInvoiceOf(spare.db, changed).corrects).toMatchObject([
        { number: "NX/1" },
      ]);
      await refund(spare, saleId, "5.00");
      const [last] = spare.db.all<{ id: string }>(sql`select id from sales order by rowid desc`);
      expect(records.filedInvoiceOf(spare.db, last!.id)).toMatchObject({
        correctionKind: "S",
        total: "20.00",
        corrects: [{ number: "NF/1" }],
      });
      expect(
        spare.db.all(sql`select applied_amount from refunds where state = 'completed'`),
      ).toEqual([{ applied_amount: 500 }]);
      expect(records.filedRecipientsOf(spare.db, last!.id)).toMatchObject([{ name: "Dock SL" }]);
    }
  },
);

describe.each(["receipt", "invoice"] as const)("one %s both boxes corrected", (kind) => {
  it.each([
    ["5.00", "25.00"],
    ["5.00", "8.00"],
    ["5.00 20.00", "8.00"],
    ["25.00", "8.00"],
  ])("takes back every correction, naming what it was filed against: %s / %s", async (old, now) => {
    const { venue, saleId } = await sold(kind);
    const spare = await takeOver(venue, "N");
    if (kind === "invoice") await rename(venue, saleId, "Pier SL");
    for (const part of old.split(" ")) await refund(venue, saleId, part);
    await refund(spare, saleId, now);
    const before = [...(await named(spare, saleId)), ...(await named(venue, saleId))];
    await comesBack(venue, spare);
    expect(await named(spare, saleId)).toEqual([...new Set(before)]);
  });
});

it.each([
  ["Dock SL", "5.00", "20.00", "N", "NF/3 corrects NF/2"],
  ["Dock SL", "", "25.00", "N", "NF/2 corrects NF/1"],
  ["Quayside SL", "5.00", "20.00", "N", "NF/2 corrects NF/1"],
  ["Dock SL", "", "25.00", "M", "MF/1 corrects NF/1"],
  ["Pier SL", "", "25.00", "N", "NF/1 corrects FR/2"],
])("goes on from its own %s %s, then %s on %s", async (name, part, rest, code, filed) => {
  const { venue, saleId } = await sold("invoice");
  const spare = await takeOver(venue, "N");
  await rename(venue, saleId, "Pier SL");
  if (name === "Dock SL") await rename(spare, saleId, name);
  if (part) await refund(spare, saleId, part);
  const box = code === "M" ? await takeOver(spare, code) : spare;
  await comesBack(venue, box);
  await refund(box, saleId, rest);
  const [last] = box.db.all<{ id: string }>(sql`select id from sales order by rowid desc`);
  const customers = records.filedRecipientsOf(box.db, last!.id).map((customer) => customer.name);
  expect([customers, records.filedInvoiceOf(box.db, last!.id).total]).toEqual([[name], `-${rest}`]);
  const all = parseTransactionsQuery(new URLSearchParams({ preset: "any" }));
  const { rows } = await inTx(box, (tx) => readFindTransactions(tx, all));
  expect(rows.find((row) => row.saleId === saleId)!.customerName).toBe(name);
  expect((await named(box, saleId)).at(-1)).toBe(filed);
});

it.each(["24.00", "5.00"])("takes back %s after a third box took over", async (amount) => {
  const { venue, saleId } = await sold("receipt");
  await refund(venue, saleId, "1.00");
  const second = await takeOver(venue, "N");
  await refund(venue, saleId, amount);
  const third = await takeOver(second, "M");
  await refund(second, saleId, "24.00");
  await refund(third, saleId, "3.00");
  const before = (await Promise.all([third, venue, second].map((b) => named(b, saleId)))).flat();
  for (const box of [venue, second]) await comesBack(box, third);
  expect(await named(third, saleId)).toEqual([...new Set(before)]);
});

it.each([
  ["5.00", "8.00", "A/1 NR/1", "A/1 NR/1"],
  ["25.00", "8.00", "A/1 NR/1", "A/1 NR/1"],
  ["5.00", "25.00", "A/1 NR/1", "A/1 R/1 NR/1"],
  ["5.00", "", "A/1", "A/1 R/1"],
])("keeps showing a bill's own newest receipt: %s / %s", async (old, now, before, after) => {
  const { venue, saleId, billId } = await sold("receipt");
  const spare = await takeOver(venue, "N");
  await refund(venue, saleId, old);
  expect((await reopenInPlace(spare, billId)).status).toBe(200);
  closeReopening(spare, billId);
  if (now) await refund(spare, saleId, now);
  const shown = () =>
    inTx(spare, async (tx) => {
      const bill = (await readPartyBillReopen(tx, spare.clock, [billId])).get(billId);
      const { documents, owedEarlier } = await billDocumentsOf(tx, billId, saleId);
      const all = [...owedEarlier, ...documents];
      const numbers = all.map((id) => records.filedInvoiceOf(spare.db, id).number);
      expect(bill!.closedReceipt!.number).toBe(numbers.at(-1));
      return numbers.join(" ");
    });
  expect(await shown()).toBe(before);
  await comesBack(venue, spare);
  expect(await shown()).toBe(after);
});

const admission = testTradingAdmission();
const check = (box: BillVenue) =>
  recoverTenderRefunds({ ...box, admission, refundProviderFor: async () => box.card });

async function alerts(box: BillVenue) {
  // Twice, so that a check that raises again is seen.
  for (let pass = 0; pass < 2; pass++) await check(box);
  return (await inTx(box, listOpenIncidents)).filter((a) => a.code !== "bill.excess_refund");
}

/** `box` sends a card refund the provider makes, and never hears so until its next check. */
async function sendUnheard(box: BillVenue, saleId: string, amount: string) {
  box.card.scriptNextRefund({ made: "completed", answer: "throw" });
  const [card] = box.db.all<{ id: string }>(sql`select id from tenders where method = 'card'`);
  await refund(box, saleId, amount, card!.id);
}

/** What Alerts shows on `now` once both boxes have asked the provider and `old` is back. */
async function raised(old: BillVenue, now: BillVenue) {
  for (const box of [old, now]) await check(box);
  await comesBack(old, now);
  return (await alerts(now)).map(({ params }) => params.invoice);
}

it.each([true, false])(
  "names the document both boxes corrected (shared replacement %s)",
  async (shared) => {
    const { venue, saleId } = await sold("receipt", { reader: "25.00" });
    if (shared) await replaceRefused(venue, saleId, "corrective");
    await sendUnheard(venue, saleId, "12.00");
    const spare = await takeOver(venue, "N");
    if (!shared) for (const box of [venue, spare]) await replaceRefused(box, saleId, "corrective");
    expect(await raised(venue, spare)).toContain(shared ? "R/1" : "A/1");
  },
);

it.each([
  ["A/1", "25.00", "once"],
  ["F/1", "5.00", "once"],
  ["F/1", "5.00", "by each"],
])("%s, %s sent %s: two of three boxes corrected it", async (invoice, amount, how) => {
  const { venue, saleId } = await sold("receipt", { reader: "25.00" });
  const full = invoice === "F/1" && (await sale.makeFullInvoice(venue.app, venue.cookie, saleId));
  const target = full ? full.invoiceSaleId : saleId;
  if (how === "once") await sendUnheard(venue, target, amount);
  const second = await takeOver(venue, "N");
  const third = await takeOver(second, "M");
  const card = sale.tenderOf(venue, saleId, "card");
  for (const box of how === "once" ? [] : [second, third]) await refund(box, target, amount, card);
  expect(await raised(second, third)).toEqual([invoice]);
});

it("names the receipt the old box made a full invoice, had replaced and then corrected", async () => {
  const { venue, saleId } = await sold("receipt");
  const spare = await takeOver(venue, "N");
  const { invoiceSaleId } = await sale.makeFullInvoice(venue.app, venue.cookie, saleId);
  await replaceRefused(venue, invoiceSaleId);
  for (const box of [venue, spare]) await refund(box, saleId, "5.00");
  expect(await raised(venue, spare)).toEqual(["A/1"]);
});

it("says nothing when only the old box corrected a receipt, twice", async () => {
  const { venue, saleId } = await sold("receipt");
  const spare = await takeOver(venue, "N");
  for (const amount of ["5.00", "3.00"]) await refund(venue, saleId, amount);
  expect(await raised(venue, spare)).toEqual([]);
});

it("says nothing when the customer changes here once the old box's refund is back", async () => {
  const { venue, saleId } = await sold("invoice");
  const spare = await takeOver(venue, "N");
  await refund(venue, saleId, "5.00");
  await comesBack(venue, spare);
  await rename(spare, saleId, "Dock SL");
  expect(await alerts(spare)).toEqual([]);
});

it("also speaks when this box only changed the customer, which filed no amount", async () => {
  const { venue, saleId } = await sold("invoice");
  const spare = await takeOver(venue, "N");
  await refund(venue, saleId, "5.00");
  await rename(spare, saleId, "Dock SL");
  expect(await raised(venue, spare)).toEqual(["F/1"]);
});

it.each([
  ["bill.corrected_twice", "bill.excess_refund"],
  ["bill.excess_refund", "bill.corrected_twice"],
])("a refused %s alert still lets %s be raised", async (refused, other) => {
  const { venue, saleId } = await sold("receipt", { reader: "25.00" });
  await sendUnheard(venue, saleId, "5.00");
  const spare = await takeOver(venue, "N");
  for (const box of [venue, spare]) await check(box);
  // Each also gives back 15.00 the other knows nothing of: 35.00 of the 25.00 paid.
  const card = sale.tenderOf(venue, saleId, "card");
  for (const box of [venue, spare]) await refund(box, saleId, "15.00", card);
  await comesBack(venue, spare);
  spare.db.run(sql`create trigger refuse before insert on incidents
    when new.code = ${sql.raw(`'${refused}'`)} begin select raise(abort, 'refused'); end`);
  await expect(check(spare)).rejects.toThrow("Card refund recovery failed");
  expect(await inTx(spare, listOpenIncidents)).toMatchObject([{ code: other }]);
});

it("names the bill's receipt and its deposit's when boxes corrected both, and each only once", async () => {
  const { venue, offerFor } = await provisionAdvanceVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  const table = advanceBills(() => ({ venue, offerFor }));
  const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const deposit = await table.cardDeposit(billId, "22.00", "reader");
  await table.payRest(billId, "49.50");
  const saleId = await table.restId(billId);
  await refund(venue, saleId, "49.50");
  const second = await takeOver(venue, "N");
  await refund(venue, saleId, "2.00", sale.tenderOf(venue, deposit, "card"));
  await sendUnheard(second, saleId, "2.00");
  const third = await takeOver(second, "M");
  expect((await raised(venue, third)).sort()).toEqual(["A/1", "A/2"]);
  expect((await raised(second, third)).sort()).toEqual(["A/1", "A/2"]);
});

it("still says its own correction of a deposit printed, once the old box's is back", async () => {
  const { venue, offerFor } = await provisionAdvanceVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  await letTheTillPrintReceipts(venue);
  const table = advanceBills(() => ({ venue, offerFor }));
  const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const deposit = await table.cardDeposit(billId, "22.00", "reader");
  await table.payRest(billId, "49.50");
  const saleId = await table.restId(billId);
  await refund(venue, saleId, "49.50");
  const spare = await takeOver(venue, "N");
  const card = sale.tenderOf(venue, deposit, "card");
  for (const box of [venue, spare]) {
    await refund(box, saleId, "2.00", card);
    box.db.run(sql`update print_jobs set status = 'done'`);
  }
  const [filed] = spare.db.all<{ id: string }>(
    sql`select id from invoice_corrections order by rowid desc`,
  );
  const url = `/api/invoice-corrections/${filed!.id}`;
  const printed = async () =>
    (await send(spare.app, spare.cookie, "GET", url)).json.receiptPrint as unknown;
  expect(await printed()).toEqual({ status: "done", thisDevice: true });
  await comesBack(venue, spare);
  expect(await printed()).toEqual({ status: "done", thisDevice: true });
});

it("alerts on a refund both corrected after the old box gave a dish's money back", async () => {
  const { venue, saleId, billId, paid } = await sold("receipt", { reader: "37.00" }, "House salad");
  await reopenInPlace(venue, billId);
  const allowed = { reasonId: await inTx(venue, cancel.cancelReasonId), approver: manager(venue) };
  await cancel.cancelItemHttp(venue.db, venue.app, venue.cookie, billId, 2, undefined, allowed);
  const back = await refundAsManager(venue, billId, paid, "12.00", { overpaid: true });
  expect(back.status, JSON.stringify(back.json)).toBe(200);
  await sendUnheard(venue, saleId, "5.00");
  expect(await raised(venue, await takeOver(venue, "N"))).toEqual(["A/1"]);
});

it("names the receipt when less was given back than was asked for", async () => {
  const { venue, saleId } = await sold("receipt", { reader: "25.00" });
  const press = { submissionId: crypto.randomUUID(), override: manager(venue) };
  const vat = (gross: string) => previewedSplit(venue, saleId, { gross });
  const file = { ...press, expectedSplit: await vat("3.00") };
  const ask = { gross: "5.00", expectedSplit: await vat("5.00"), reasonId: await comp(venue) };
  const id = await openedCorrection(venue, saleId, { ...press, ...ask }, venue.cookie);
  const tenderId = sale.tenderOf(venue, saleId, "card");
  const money = { tenderId, appliedAmount: "3.00", tipAmount: "0.00", reason: "Cold" };
  const sent = { ...press, ...money, invoiceCorrectionId: id };
  await send(venue.app, venue.cookie, "POST", `/api/transactions/${saleId}/refunds`, sent);
  const spare = await takeOver(venue, "N");
  for (const { app, cookie } of [venue, spare])
    await send(app, cookie, "POST", `/api/invoice-corrections/${id}/file`, file);
  expect(await raised(venue, spare)).toEqual(["A/1"]);
});

it("says once that boxes corrected one invoice, and not again after a person marks it handled", async () => {
  const { venue: oldest, saleId } = await sold("invoice", { reader: "25.00" });
  const way = sale.tenderOf(oldest, saleId, "card");
  const bothFinish = async (box: BillVenue, amount: string, code: string) => {
    await sendUnheard(box, saleId, amount);
    const next = await takeOver(box, code);
    await rename(box, saleId, `Pier ${code} SL`);
    await comesBack(box, next);
    expect(await alerts(next)).toEqual([]);
    await check(box);
    return next;
  };
  const venue = await takeOver(oldest, "N");
  await refund(oldest, saleId, "5.00", way);
  await refund(venue, saleId, "5.00", way);
  const spare = await bothFinish(venue, "5.00", "M");
  // Each also gives back 5.00 of its own, which the other knows nothing of; so does the oldest.
  for (const box of [venue, spare]) await refund(box, saleId, "5.00", way);
  const last = await bothFinish(spare, "4.00", "O");
  const handle = async () => {
    const open = await alerts(last);
    const params = { invoice: "F/1", receipt: false, orderId: expect.any(String) };
    expect(open).toMatchObject([{ code: "bill.corrected_twice", severity: "error", params }]);
    const mark = { id: open[0]!.id, personId: last.adminId, handledAt: new Date() };
    await inTx(last, (tx) => markIncidentHandled(tx, mark));
  };
  await comesBack(oldest, last);
  await handle();
  for (const old of [venue, venue, spare]) {
    await comesBack(old, last);
    expect(await alerts(last)).toEqual([]);
  }
  const later = await takeOver(last, "P");
  for (const old of [oldest, venue, spare, last]) await comesBack(old, later);
  expect(await alerts(later)).toEqual([]);
});

describe("a reopened bill's refund (A2428)", () => {
  /** 37.00 paid, by card unless `part` says, reopened, and the 12.00 salad taken off: 12.00 to give back. */
  async function saladOff(
    kind: "receipt" | "invoice" = "receipt",
    part: sale.Part = { reader: "37.00" },
  ) {
    const bill = await sold(kind, part, "House salad");
    await takeOff(bill.venue, bill.billId);
    return bill;
  }
  type Bill = Awaited<ReturnType<typeof saladOff>>;

  async function takeOff(box: BillVenue, billId: string, line = 2) {
    expect((await reopenInPlace(box, billId)).status).toBe(200);
    const reasonId = await inTx(box, cancel.cancelReasonId);
    const allowed = { reasonId, approver: manager(box) };
    ok(await cancel.cancelItemHttp(box.db, box.app, box.cookie, billId, line, undefined, allowed));
  }

  const giveBack = async (box: BillVenue, bill: Bill, amount = "12.00") =>
    ok(await refundAsManager(box, bill.billId, bill.paid, amount, { overpaid: true }));

  /** The provider makes the refund and `box` does not hear so until its next check. */
  function giveBackUnheard(box: BillVenue, bill: Bill, amount?: string) {
    box.card.scriptNextRefund({ made: "completed", answer: "throw" });
    return giveBack(box, bill, amount);
  }

  async function keepAsTip(box: BillVenue, billId: string, overpaid = "12.00") {
    const url = `/api/working-orders/${billId}/overpaid/keep-as-tip`;
    const body = { submissionId: randomUUID(), overpaid };
    ok(await send(box.app, box.cookie, "POST", url, body));
  }

  /** The spare after an emergency switch, whose open bills ask "Has this table paid?". */
  async function switched(from: BillVenue, code = "N") {
    const spare = await takeOver(from, code);
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    return spare;
  }

  /** `box` hears of the refund, then staff answer that question and print the bill. */
  async function finish(box: BillVenue, billId: string) {
    await check(box);
    await answerNotPaid(box, billId);
    ok(await printReopened(box, billId));
  }

  /** What each correction of money took off, in cents, in the order stored. */
  const corrected = (box: BillVenue) =>
    box.db
      .all<{ total: number }>(
        sql`select total from sales where corrects_sale_id is not null and total <> 0 order by rowid`,
      )
      .map(({ total }) => total);
  const told = async (box: BillVenue) => (await alerts(box)).map(({ params }) => params.invoice);

  it.each([
    ["receipt", "A/1"],
    ["invoice", "F/1"],
  ] as const)("corrected on a %s by both boxes is said once", async (kind, invoice) => {
    const bill = await saladOff(kind);
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await finish(spare, bill.billId);
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
    expect(await alerts(spare)).toEqual([]);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200, -1200]);
    const params = { invoice, receipt: kind === "receipt", orderId: bill.billId };
    const open = await alerts(spare);
    expect(open).toMatchObject([{ code: "bill.corrected_twice", severity: "error", params }]);
    const mark = { id: open[0]!.id, personId: spare.adminId, handledAt: new Date() };
    await inTx(spare, (tx) => markIncidentHandled(tx, mark));
    await comesBack(bill.venue, spare);
    expect(await alerts(spare)).toEqual([]);
  });

  it("is said by a third box, whether it or the second corrected it", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const second = await switched(bill.venue);
    const early = await switched(second, "M");
    await check(bill.venue);
    for (const box of [second, early]) await finish(box, bill.billId);
    const late = await switched(second, "O");
    await comesBack(second, early);
    expect(await told(early)).toEqual(["A/1"]);
    await comesBack(bill.venue, late);
    expect(await told(late)).toEqual(["A/1"]);
  });

  it("is said once when both boxes finished a part and each gave back the rest itself", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill, "5.00");
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await giveBack(bill.venue, bill, "7.00");
    await check(spare);
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill, "7.00");
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said once when the dish is then paid for again and given back again", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await finish(spare, bill.billId);
    ok(await reopenInPlace(spare, bill.billId));
    await order(spare, bill.billId, "House salad");
    const again = await sale.payPart(spare, bill.billId, { cash: "12.00" });
    await takeOff(spare, bill.billId, 3);
    await giveBack(spare, { ...bill, paid: again! });
    expect(corrected(spare)).toEqual([-1200, 1200, -1200]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it.each([
    ["gave it back", "gave it back", "before"],
    ["gave it back", "gave it back", "after"],
    ["gave it back", "kept it as a tip", "before"],
    ["kept it as a tip", "kept it as a tip", "before"],
  ])("is said when the old box %s and the new box %s itself", async (old, now, reopened) => {
    const bill = await sold("receipt", { reader: "37.00" }, "House salad");
    const settle = (box: BillVenue, how: string) =>
      how === "gave it back" ? giveBack(box, bill) : keepAsTip(box, bill.billId);
    if (reopened === "before") await takeOff(bill.venue, bill.billId);
    // The copy misses what the old box does last, before anybody switches.
    const switching = await takeOver(bill.venue, "N", async () => {
      if (reopened === "after") await takeOff(bill.venue, bill.billId);
      await settle(bill.venue, old);
    });
    await inTx(switching, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    if (reopened === "after") await takeOff(switching, bill.billId);
    else await answerNotPaid(switching, bill.billId);
    await settle(switching, now);
    for (const box of [bill.venue, switching]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(bill.venue, switching);
    expect(corrected(switching)).toEqual([-1200, -1200]);
    expect(await told(switching)).toEqual(["A/1"]);
  });

  /** Two boxes whose clocks differ: from the last copy the new box's runs `offset` minutes off the
   * old one's. `old(minute)` and `now(minute)` put a box's clock at that minute after the start. */
  function clocks(offset: number) {
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    onTestFinished(() => void vi.useRealTimers());
    const old = (minute: number) => void vi.setSystemTime(start + minute * 60_000);
    return { old, now: (minute: number) => old(minute + offset) };
  }

  it.each([-10, 0, 10])(
    "is said of one refund with the new clock %i minutes off",
    async (offset) => {
      const { old, now } = clocks(offset);
      const bill = await saladOff();
      await giveBackUnheard(bill.venue, bill);
      now(2);
      const spare = await switched(bill.venue);
      old(2.5);
      await check(bill.venue);
      now(3);
      await finish(spare, bill.billId);
      now(20);
      await comesBack(bill.venue, spare);
      expect(await told(spare)).toEqual(["A/1"]);
    },
  );

  it.each([
    [0, 2, "gave it back"],
    [0, 2, "kept it as a tip"],
    [-10, 11, "gave it back"],
    [10, 2, "gave it back"],
  ])(
    "is said of a refund the copy never held: %i minutes off, switched at %i, and the new box %s",
    async (offset, minute, how) => {
      const { old, now } = clocks(offset);
      const bill = await saladOff();
      const spare = await takeOver(bill.venue, "N", async () => {
        await giveBackUnheard(bill.venue, bill);
        old(3);
        await check(bill.venue);
        now(minute);
      });
      await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
      now(minute + 5);
      await answerNotPaid(spare, bill.billId);
      if (how === "gave it back") await giveBack(spare, bill);
      else await keepAsTip(spare, bill.billId);
      for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
      await comesBack(bill.venue, spare);
      expect(await told(spare)).toEqual(["A/1"]);
    },
  );

  /** The salad ordered, paid for and taken off again, which leaves 12.00 to give back. */
  async function saladOffAgain(box: BillVenue, bill: Bill, way = "reader"): Promise<Bill> {
    ok(await reopenInPlace(box, bill.billId));
    await order(box, bill.billId, "House salad");
    const paid = await sale.payPart(box, bill.billId, { [way]: "12.00" } as sale.Part);
    await takeOff(box, bill.billId, 3);
    return { ...bill, paid: paid! };
  }

  it("is said when the old box finished a part before the copy and each gave back the rest itself", async () => {
    const { old, now } = clocks(-10);
    const bill = await saladOff();
    await giveBack(bill.venue, bill, "5.00");
    now(2);
    const spare = await switched(bill.venue);
    old(2.5);
    await giveBack(bill.venue, bill, "7.00");
    now(3);
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill, "7.00");
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
    now(20);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said once when the old box had also corrected an earlier refund", async () => {
    const bill = await saladOff();
    await giveBack(bill.venue, bill);
    const again = await saladOffAgain(bill.venue, bill);
    await giveBackUnheard(bill.venue, again);
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await finish(spare, bill.billId);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  /** A person says how the refund `box` is waiting for ended; it then has no provider reference. */
  async function confirmByHand(box: BillVenue, outcome: "completed" | "failed" = "completed") {
    const waiting = sql`select id, tender_id as tenderId from refunds where state = 'pending'`;
    const [refund] = box.db.all<{ id: string; tenderId: string | null }>(waiting);
    const attest = refund!.tenderId ? attestTenderRefundIn : attestBillCardRefundIn;
    const said = { attestedBy: box.adminId, note: "The provider confirmed it, case 42" };
    const deps = { ...box, admission, refundProviderFor: async () => box.card };
    await inTx(box, async (tx) => void (await attest(tx, deps, refund!.id, outcome, said)));
  }

  it("is said when a person confirmed on each box a refund only that box sent", async () => {
    const bill = await saladOff();
    const sendAndConfirm = async (box: BillVenue) => {
      await giveBackUnheard(box, bill);
      await confirmByHand(box);
    };
    const spare = await takeOver(bill.venue, "N", () => sendAndConfirm(bill.venue));
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await sendAndConfirm(spare);
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said when the new box sends and confirms its own only once the old box's is back", async () => {
    const bill = await saladOff();
    const spare = await takeOver(bill.venue, "N", async () => {
      await giveBackUnheard(bill.venue, bill);
      await confirmByHand(bill.venue);
    });
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await order(spare, bill.billId, "Steak");
    await sale.payPart(spare, bill.billId, { cash: "13.00" });
    await comesBack(bill.venue, spare);
    await takeOff(spare, bill.billId, 3);
    await giveBackUnheard(spare, bill, "13.00");
    await confirmByHand(spare);
    expect(corrected(spare)).toEqual([1300, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said for a refund the new box's provider refused", async () => {
    const bill = await saladOff();
    const spare = await takeOver(bill.venue, "N", async () => {
      await giveBackUnheard(bill.venue, bill);
      await confirmByHand(bill.venue);
    });
    const [card] = spare.db.all<{ provider: string; paymentRef: string }>(
      sql`select provider, payment_ref as paymentRef from payments`,
    );
    const refused = { ...card!, amount: decimal("12.00") };
    await inTx(spare, (tx) => recordFailedRefund(tx, refused));
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await keepAsTip(spare, bill.billId);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is not said when the old box only changed the customer after the refund", async () => {
    const bill = await saladOff("invoice");
    await giveBackUnheard(bill.venue, bill, "5.00");
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await rename(bill.venue, bill.saleId, "Pier SL");
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill, "7.00");
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200]);
    expect(await alerts(spare)).toEqual([]);
  });

  it("is said when the old box then sold the same dish again", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    await check(bill.venue);
    await finish(spare, bill.billId);
    ok(await reopenInPlace(bill.venue, bill.billId));
    await order(bill.venue, bill.billId, "House salad");
    await sale.payPart(bill.venue, bill.billId, { cash: "12.00" });
    expect(corrected(bill.venue)).toEqual([-1200, 1200]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said when the old box's correction came to more to pay", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill, "5.00");
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await order(bill.venue, bill.billId, "Steak");
    await sale.payPart(bill.venue, bill.billId, { cash: "18.00" });
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill, "7.00");
    expect([bill.venue, spare].map(corrected)).toEqual([[1300], [-1200]]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it.each(["gave it back", "sold more"])(
    "is said of a refund that came back unfinished, once the new box, which %s, finishes it",
    async (how) => {
      const bill = await saladOff();
      const spare = await takeOver(bill.venue, "N", async () => {
        await giveBack(bill.venue, bill);
        await sendUnheard(bill.venue, bill.saleId, "5.00");
      });
      await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
      await answerNotPaid(spare, bill.billId);
      if (how === "gave it back") await giveBack(spare, bill);
      else {
        await order(spare, bill.billId, "Steak");
        await sale.payPart(spare, bill.billId, { cash: "13.00" });
      }
      const own = how === "gave it back" ? [{ amount: 1200 }] : [];
      const finished = () =>
        spare.db.all(
          sql`select amount from payment_refunds where state = 'succeeded' order by rowid`,
        );
      await comesBack(bill.venue, spare);
      expect(finished()).toEqual(own);
      expect(await told(spare)).toEqual(["A/1"]);
      expect(finished()).toEqual([...own, { amount: 500 }]);
      expect(await told(spare)).toEqual(["A/1"]);
    },
  );

  it("is said once when the last box finished two refunds and the box that is back held one", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill, "5.00");
    const second = await switched(bill.venue);
    await check(bill.venue);
    await giveBack(bill.venue, bill, "7.00");
    await check(second);
    await answerNotPaid(second, bill.billId);
    await giveBackUnheard(second, bill, "7.00");
    const third = await switched(second, "M");
    await finish(third, bill.billId);
    for (const box of [bill.venue, third]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(bill.venue, third);
    expect(await told(third)).toEqual(["A/1"]);
  });

  it("is said of a refund a person confirmed on each box, whatever else each gave back", async () => {
    const other = await saladOff();
    const next = await sell(other.venue, "receipt", { reader: "37.00" }, "House salad");
    const bill = { ...next, venue: other.venue };
    await takeOff(bill.venue, bill.billId);
    bill.venue.card.scriptNextRefund({ made: false, answer: "throw" });
    await giveBack(bill.venue, bill);
    await confirmByHand(bill.venue, "failed");
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await confirmByHand(box);
    // Each also sends a refund of its own for the bill reopened first.
    await giveBackUnheard(bill.venue, other);
    await confirmByHand(bill.venue);
    await answerNotPaid(spare, other.billId);
    await giveBack(spare, other);
    await answerNotPaid(spare, bill.billId);
    ok(await printReopened(spare, bill.billId));
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual([-1200, -1200]);
    await comesBack(bill.venue, spare);
    const said = (await alerts(spare)).map(({ params }) => params.orderId);
    expect(said.sort()).toEqual([other.billId, bill.billId].sort());
  });

  it("is said when a person confirmed on each box a refund of a different card payment", async () => {
    const bill = await saladOff();
    await giveBack(bill.venue, bill);
    const again = await saladOffAgain(bill.venue, bill);
    const sendAndConfirm = async (box: BillVenue, of: Bill) => {
      await giveBackUnheard(box, of);
      await confirmByHand(box);
    };
    const spare = await takeOver(bill.venue, "N", () => sendAndConfirm(bill.venue, bill));
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await sendAndConfirm(spare, again);
    const own = [-1200, 1200, -1200];
    for (const box of [bill.venue, spare]) expect(corrected(box)).toEqual(own);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([...own, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said when each box gave back its own cash", async () => {
    const bill = await saladOff("receipt", { cash: "37.00" });
    const spare = await takeOver(bill.venue, "N", () => giveBack(bill.venue, bill));
    await inTx(spare, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
    await answerNotPaid(spare, bill.billId);
    await giveBack(spare, bill);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200, -1200]);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said of a kept tip's refund both boxes finished", async () => {
    const bill = await saladOff();
    await keepAsTip(bill.venue, bill.billId);
    bill.venue.card.scriptNextRefund({ made: "completed", answer: "throw" });
    const url = `/api/working-orders/${bill.billId}/payments/${bill.paid}/refunds`;
    const body = {
      submissionId: randomUUID(),
      keptTip: true,
      appliedAmount: "0.00",
      reason: "Tip",
    };
    const tip = { ...body, tipAmount: "5.00", override: manager(bill.venue) };
    ok(await send(bill.venue.app, bill.venue.cookie, "POST", url, tip));
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) {
      await check(box);
      await takeOff(box, bill.billId, 1);
      await keepAsTip(box, bill.billId, "25.00");
    }
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said only of the second box's correction when a third corrects the bill again", async () => {
    const { old, now } = clocks(-10);
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    now(2);
    const second = await switched(bill.venue);
    old(2.5);
    await check(bill.venue);
    now(3);
    await finish(second, bill.billId);
    old(4);
    const third = await switched(second, "M");
    await giveBack(third, await saladOffAgain(third, bill, "cash"));
    now(20);
    await comesBack(bill.venue, third);
    expect(await told(third)).toEqual(["A/1"]);
    const said = sql`select sale_id as id from incidents where code = 'bill.corrected_twice'`;
    const own = sql`select id from sales where node_id = ${second.cfg.nodeId}`;
    expect(third.db.all(said)).toEqual(third.db.all(own));
  });

  it.each([0, 1])(
    "is said only of the last box's correction of a refund it shares, %i boxes before",
    async (earlier) => {
      const { old, now } = clocks(-10);
      const bill = await saladOff();
      const closed = earlier ? await switched(bill.venue, "O") : bill.venue;
      if (earlier) await answerNotPaid(closed, bill.billId);
      await giveBack(closed, bill);
      now(2);
      const second = await switched(closed);
      await takeOff(second, bill.billId, 1);
      await giveBackUnheard(second, bill, "25.00");
      old(3);
      const third = await switched(second, "M");
      await check(second);
      await finish(third, bill.billId);
      now(20);
      await comesBack(second, third);
      expect(await told(third)).toEqual(["A/1"]);
    },
  );

  it("is not said when only one box corrected it", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await comesBack(bill.venue, spare);
    expect(corrected(spare)).toEqual([-1200]);
    expect(await alerts(spare)).toEqual([]);
  });

  it("is still said when staff changed the bill further before closing it", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await answerNotPaid(spare, bill.billId);
    await order(spare, bill.billId, "Steak");
    await sale.payPart(spare, bill.billId, { cash: "25.00" });
    expect(corrected(spare)).toEqual([1300]);
    await comesBack(bill.venue, spare);
    expect(await told(spare)).toEqual(["A/1"]);
  });

  it("is said of a printed bill's part payment, which no sale holds yet", async () => {
    const { venue } = await sold("receipt");
    const party = await printed(venue, await seatedWith(venue, "Steak", "House salad"));
    const billId = party.tabId;
    const paid = await payByCard(venue, billId, "30.00");
    await takeOff(venue, billId);
    const bill = { venue, billId, paid, saleId: await sale.saleOf(venue, billId) };
    await giveBackUnheard(venue, bill, "5.00");
    const spare = await switched(venue);
    await check(venue);
    await finish(spare, billId);
    for (const box of [venue, spare]) expect(corrected(box)).toEqual([-1200]);
    await comesBack(venue, spare);
    expect(await told(spare)).toEqual(["A/2"]);
  });

  it("is said once, of the deposit's receipt, when a deposit's money went back", async () => {
    const { venue, offerFor } = await provisionAdvanceVenue(first.db);
    await stampDeployment(first.db, "preproduction");
    await letTheTillPrintReceipts(venue);
    const table = advanceBills(() => ({ venue, offerFor }));
    const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    await table.cardDeposit(billId, "22.00", "reader");
    await table.payRest(billId, "49.50");
    const saleId = await table.restId(billId);
    const [deposit] = venue.db.all<{ id: string }>(
      sql`select bill_payment_id as id from bill_advances`,
    );
    await takeOff(venue, billId);
    await giveBackUnheard(venue, { venue, billId, saleId, paid: deposit!.id }, "11.00");
    const spare = await switched(venue);
    await check(venue);
    await finish(spare, billId);
    for (const box of [venue, spare]) expect(corrected(box)).toEqual([-1100]);
    await comesBack(venue, spare);
    const said = (await alerts(spare)).filter(({ code }) => code === "bill.corrected_twice");
    expect(said.map(({ params }) => params.invoice)).toEqual(["A/1"]);
  });

  it("is not said when the old box's correction is back first: the new box files none (A2463)", async () => {
    const bill = await saladOff();
    await giveBackUnheard(bill.venue, bill);
    const spare = await switched(bill.venue);
    for (const box of [bill.venue, spare]) await check(box);
    await comesBack(bill.venue, spare);
    await finish(spare, bill.billId);
    expect(corrected(spare)).toEqual([-1200]);
    expect(await alerts(spare)).toEqual([]);
  });
});

describe("a bill the old box corrected, whose records came back (A2463)", () => {
  type Bill = { venue: BillVenue; billId: string; saleId: string; paid: string };

  /** A table's bill of `dishes`, printed and paid whole by card. */
  async function paidTable(on: BillVenue, amount: string, ...dishes: string[]): Promise<Bill> {
    const { tabId: billId } = await printed(on, await seatedWith(on, ...dishes));
    const paid = await payByCard(on, billId, amount);
    return { venue: on, billId, paid, saleId: await sale.saleOf(on, billId) };
  }
  /** 37.00 paid by card at a table, and its records' box. */
  async function paid37(kind: "receipt" | "invoice" = "receipt"): Promise<Bill> {
    if (kind === "invoice") return sold(kind, { reader: "37.00" }, "House salad");
    const { venue } = await sold("receipt");
    return paidTable(venue, "37.00", "Steak", "House salad");
  }

  const partyOf = (box: BillVenue, billId: string) =>
    box.db.all<{ partyId: string }>(
      sql`select party_id as partyId from working_orders where id = ${billId}`,
    )[0]!;

  /** 71.50, 22.00 of it a card deposit with its own receipt. */
  async function withDeposit(until = "paid") {
    const { venue, offerFor } = await provisionAdvanceVenue(first.db);
    await stampDeployment(first.db, "preproduction");
    await letTheTillPrintReceipts(venue);
    const table = advanceBills(() => ({ venue, offerFor }));
    const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
    const deposit = await table.cardDeposit(billId, "22.00", "reader");
    if (until === "paid") await table.payRest(billId, "49.50");
    else await printed(venue, { ...partyOf(venue, billId), tabId: billId });
    const saleId = await table.restId(billId);
    const [paid] = venue.db.all<{ id: string }>(
      sql`select bill_payment_id as id from bill_advances`,
    );
    return { deposit, bill: { venue, billId, saleId, paid: paid!.id } };
  }
  /** Asks to give `amount` of the sale `saleId` back on its card. */
  async function askRefund(on: BillVenue, saleId: string, amount: string) {
    const way = { way: sale.tenderOf(on, saleId, "card") };
    const asked = sale.ask("goodwill", amount, way);
    const body = await sale.giveBackBody(on, on.cookie, saleId, asked, await comp(on));
    const url = `/api/transactions/${saleId}/give-back`;
    return send(on.app, on.cookie, "POST", url, { ...body, override: manager(on) });
  }

  async function cancelLine(box: BillVenue, billId: string, line: number) {
    const reasonId = await inTx(box, cancel.cancelReasonId);
    const allowed = { reasonId, approver: manager(box) };
    ok(await cancel.cancelItemHttp(box.db, box.app, box.cookie, billId, line, undefined, allowed));
  }
  async function takeOff(box: BillVenue, billId: string, line = 2) {
    ok(await reopenInPlace(box, billId));
    await cancelLine(box, billId, line);
  }
  const giveBack = async ({ venue, billId, paid }: Bill, amount = "12.00") =>
    ok(await refundAsManager(venue, billId, paid, amount, { overpaid: true }));
  const isOpen = (box: BillVenue, billId: string) => reopeningsOf(box, billId).at(-1) === null;
  const reopenIfClosed = async (box: BillVenue, billId: string) => {
    if (!isOpen(box, billId)) ok(await reopenInPlace(box, billId));
  };
  const printIfOpen = async (box: BillVenue, billId: string) => {
    if (isOpen(box, billId)) ok(await printReopened(box, billId));
  };
  const goodwill = ({ venue, saleId }: Bill, amount = "5.00") =>
    refund(venue, saleId, amount, sale.tenderOf(venue, saleId, "card"));

  /** Does `run` with `box`'s clock three hours fast. */
  async function threeHoursAhead(box: BillVenue, run: () => Promise<void>) {
    const now = box.clock.now.bind(box.clock);
    const fast = vi.spyOn(box.clock, "now").mockImplementation(() => {
      const reading = now();
      return { ...reading, instant: new Date(reading.instant.getTime() + 3 * 3_600_000) };
    });
    await run().finally(() => fast.mockRestore());
  }

  const marked = (box: BillVenue) =>
    inTx(box, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
  /** The new box, `bill` as on the last copy; the old one does `last` after it. */
  async function switched(bill: Bill, last = async () => {}, code = "N") {
    const spare = await takeOver(bill.venue, code, last);
    await marked(spare);
    return spare;
  }

  /** Every correction `box` holds, 0.00 too, in the order stored: whose, and what it took off. */
  const corrections = (box: BillVenue) =>
    box.db
      .all<{ own: number; total: number }>(
        sql`select node_id = ${box.cfg.nodeId} as own, total from sales
          where corrects_sale_id is not null order by rowid`,
      )
      .map(({ own, total }) => `${own ? "new" : "old"} ${(total / 100).toFixed(2)}`);
  /** What `box`'s documents of the bill add up to. */
  const documentsTotal = (box: BillVenue, { saleId }: Bill) =>
    box.db.all<{ sum: number }>(sql`select sum(total) as sum from sales
      where id = ${saleId} or corrects_sale_id = ${saleId}`)[0]!.sum / 100;
  const money = async (box: BillVenue, billId: string) => {
    const url = `/api/working-orders/${billId}/payments`;
    const { status, total, received, outstanding, overpaid } = (
      await send(box.app, box.cookie, "GET", url)
    ).json;
    return [status, total, received, outstanding, overpaid].join(" ");
  };
  /** The papers the new box queued: each one's number and total. */
  async function papers(box: BillVenue) {
    const jobs = box.db.all<{ id: string }>(sql`select sale_id as id from print_jobs
      where kind = 'document' and sale_id is not null
        and created_at > (select max(activated_at) from handover_activations) order by rowid`);
    return Promise.all(
      jobs.map(({ id }) =>
        inTx(box, async (tx) => {
          const ticket = await readTransactionReceipt(box.backend, tx, box.cfg, id);
          return `${ticket.invoiceNumber} ${ticket.total}`;
        }),
      ),
    );
  }
  async function latest(box: BillVenue, { saleId }: Bill) {
    const id = await inTx(box, (tx) => latestVersionOf(tx, brandSaleId(saleId)));
    return records.filedInvoiceOf(box.db, id).number;
  }
  /** Forgets every paper of the bill's latest document, and answers that document. */
  async function withoutPaper(box: BillVenue, { saleId }: Bill) {
    const id = await inTx(box, (tx) => latestVersionOf(tx, brandSaleId(saleId)));
    for (const table of ["invoice_deliveries", "print_jobs"])
      box.db.run(sql`delete from ${sql.identifier(table)} where sale_id = ${id}`);
    return id;
  }
  /** Each paper `box` queued of `id`: 1 for a copy, 0 for the original. */
  const copies = (box: BillVenue, id: string) =>
    box.db
      .all<{ copy: number }>(sql`select receipt_copy as copy from print_jobs where sale_id = ${id}`)
      .map(({ copy }) => copy);

  /** The old box took money for its last correction that this box never heard of. */
  async function leaveUnpaid(box: BillVenue, billId: string) {
    const { partyId } = partyOf(box, billId);
    ok(
      await send(box.app, box.cookie, "POST", `/api/parties/${partyId}/unpaid-departure`, {
        billId,
        expectedPartyRevision: await partyRevisionOf(box, billId),
        expectedEdits: await inTx(box, (tx) => closingEditsForTest(tx, partyId)),
        reason: "Paid on the old box",
        override: manager(box),
      }),
    );
  }
  /** Frees the table of a closed bill, by the way staff have for what it says is owed. */
  async function freeTable(box: BillVenue, bill: Bill) {
    const [, , , outstanding, overpaid] = (await money(box, bill.billId)).split(" ");
    if (Number(overpaid) > 0) await giveBack({ ...bill, venue: box }, overpaid);
    if (Number(outstanding) > 0) await leaveUnpaid(box, bill.billId);
    await finishTable(box, partyOf(box, bill.billId));
    const table = sql`select state from parties where id =
      (select party_id from working_orders where id = ${bill.billId})`;
    expect(box.db.all(table)).toEqual([{ state: "closed" }]);
    expect(corrections(box).filter((row) => row.startsWith("new"))).toEqual([]);
  }

  /** Print closes the bill: nothing is filed, the old box's total stands, and the guest gets the
   * latest paper of the old box. */
  async function closesFilingNothing(box: BillVenue, bill: Bill, old: string[], total: number) {
    const already = (await papers(box)).length;
    ok(await printReopened(box, bill.billId));
    expect(corrections(box)).toEqual(old.map((amount) => `old ${amount}`));
    expect(documentsTotal(box, bill)).toBe(total);
    expect(isOpen(box, bill.billId)).toBe(false);
    expect((await money(box, bill.billId)).split(" ").slice(0, 2)).toEqual([
      "settled",
      total.toFixed(2),
    ]);
    // Any paper after it is an earlier one the guest never got.
    const given = await papers(box);
    expect(given[already]).toBe(`${await latest(box, bill)} ${total.toFixed(2)}`);
  }
  const REFUSED = expect.stringMatching(/^sale\.correction_(breakdown|reopening)_invalid$/);
  async function refusedFilingNothing(box: BillVenue, billId: string, code: string = REFUSED) {
    const before = corrections(box);
    const answer = await printReopened(box, billId);
    expect(answer.status, JSON.stringify(answer.json)).toBe(400);
    expect(answer.json).toMatchObject({ code });
    expect(corrections(box)).toEqual(before);
    expect(isOpen(box, billId)).toBe(true);
  }

  /** What the old box did after the last copy, which shows the bill open with the salad off. */
  const AFTER: Record<string, [(bill: Bill) => Promise<unknown>, string[], number]> = {
    "gave the 12.00 back": [(bill) => giveBack(bill), ["-12.00"], 25],
    "gave it back, then sold a beer": [
      async (bill) => {
        await giveBack(bill);
        await reopenIfClosed(bill.venue, bill.billId);
        await order(bill.venue, bill.billId, "Small beer");
        await sale.payPart(bill.venue, bill.billId, { cash: "3.00" });
      },
      ["-12.00", "3.00"],
      28,
    ],
    "sold a beer in the same correction": [
      async ({ venue, billId }) => {
        await order(venue, billId, "Small beer");
        await printIfOpen(venue, billId);
      },
      ["-9.00"],
      28,
    ],
    "gave it back, then 5.00 more": [
      async (bill) => {
        await giveBack(bill);
        await printIfOpen(bill.venue, bill.billId);
        await goodwill(bill);
      },
      ["-12.00", "-5.00"],
      20,
    ],
    "sold a steak": [
      async ({ venue, billId }) => {
        await order(venue, billId, "Steak");
        await sale.payPart(venue, billId, { cash: "13.00" });
      },
      ["13.00"],
      50,
    ],
  };

  async function tableBalance(box: BillVenue, billId: string) {
    const { partyId } = partyOf(box, billId);
    return (await send(box.app, box.cookie, "GET", `/api/parties/${partyId}/bills`)).json;
  }

  it("A2473 refuses a second payout after a refund from the deposit", async () => {
    const { bill } = await withDeposit();
    const { venue, billId, paid } = bill;
    const spare = await switched(bill, async () => {
      await takeOff(venue, billId);
      await printIfOpen(venue, billId);
    });
    await comesBack(venue, spare);
    ok(await reopenInPlace(spare, billId));
    expect(await money(spare, billId)).toBe("open 60.50 71.50 -11.00 11.00");
    const payout = () => refundAsManager(spare, billId, paid, "11.00", { overpaid: true });
    ok(await payout());
    expect.soft(await money(spare, billId)).toBe("open 60.50 60.50 0.00 0.00");
    expect(await payout()).toMatchObject({
      status: 409,
      json: { code: "bill.overpaid_changed", params: { overpaid: "0.00" } },
    });
  });

  it("A2473 counts refunds before and after the last copy once", async () => {
    const bill = await paid37();
    await goodwill(bill, "3.00");
    const spare = await switched(bill, () => goodwill(bill));
    await comesBack(bill.venue, spare);
    expect(corrections(spare)).toEqual(["old -3.00", "old -5.00"]);
    ok(await reopenInPlace(spare, bill.billId));
    const url = `/api/working-orders/${bill.billId}/payments`;
    expect((await send(spare.app, spare.cookie, "GET", url)).json).toMatchObject({
      alreadyRefunded: "3.00",
      total: "32.00",
      received: "32.00",
      outstanding: "0.00",
      overpaid: "0.00",
    });
    expect(await tableBalance(spare, bill.billId)).toMatchObject([{ total: "32.00" }]);
    ok(await printReopened(spare, bill.billId));
    expect(await money(spare, bill.billId)).toBe("settled 29.00 29.00 0.00 0.00");
  });

  it("A2473 counts the deposit once after a returned refund on the balance", async () => {
    const { bill } = await withDeposit();
    const { venue, billId, saleId } = bill;
    const spare = await switched(bill, () => refund(venue, saleId, "5.00"));
    await comesBack(venue, spare);
    ok(await reopenInPlace(spare, billId));
    expect.soft(await money(spare, billId)).toBe("open 66.50 66.50 0.00 0.00");
    expect
      .soft(await tableBalance(spare, billId))
      .toMatchObject([{ workingOrderId: billId, total: "66.50", outstanding: "0.00" }]);
    ok(await printReopened(spare, billId));
    expect(await money(spare, billId)).toBe("settled 66.50 66.50 0.00 0.00");
  });

  it("A2473 Pay agrees with close after the other box gave back 5.00", async () => {
    const bill = await paid37();
    const { billId } = bill;
    const spare = await switched(bill, () => goodwill(bill));
    await comesBack(bill.venue, spare);
    ok(await reopenInPlace(spare, billId));
    expect.soft(await money(spare, billId)).toBe("open 32.00 32.00 0.00 0.00");
    expect(await tableBalance(spare, billId)).toMatchObject([
      { workingOrderId: billId, total: "32.00", outstanding: "0.00" },
    ]);
    const grouped = await inTx(spare, (tx) => reopenedBillMoney(tx, [billId]));
    expect(grouped.get(billId)).toEqual({
      due: 3200,
      kept: 3200,
      owed: 0,
      returnedAdjustment: -500,
    });
    const answer = await send(
      spare.app,
      spare.cookie,
      "POST",
      `/api/working-orders/${billId}/payments`,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "5.00",
        method: "cash",
        tendered: "5.00",
        applied: "5.00",
        tip: "0.00",
        expectedEdit: await inTx(spare, (tx) => readBillEditState(tx, billId)),
      },
    );
    expect(answer.json.code).toBe("bill.nothing_outstanding");
    ok(await printReopened(spare, billId));
    expect(await money(spare, billId)).toBe("settled 32.00 32.00 0.00 0.00");
    expect(corrections(spare)).toEqual(["old -5.00"]);
  });

  it.each(["before the last copy", "on the old box after it"])(
    "A2397 takes a returned correction off the deferred part first, the salad taken off %s",
    async (when) => {
      const kit = await deferredCloseVenue(first.db);
      const { venue } = kit;
      await stampDeployment(first.db, "preproduction");
      await letTheTillPrintReceipts(venue);
      const { tabId: billId, partyId } = await seatedWith(venue, "Steak", "House salad");
      await sale.payPart(venue, billId, { cash: "32.00" });
      await kit.close(await kit.requestFor(billId, "37.00", partyId, { partyFinish: null }));
      const bill = { venue, billId, saleId: await sale.saleOf(venue, billId), paid: "" };
      const early = when === "before the last copy";
      if (early) await takeOff(venue, billId);
      const spare = await switched(bill, async () => {
        if (!early) await takeOff(venue, billId);
        await printIfOpen(venue, billId);
      });
      await comesBack(venue, spare);
      expect(
        spare.db.all(sql`select sum(l.line_gross) as gross from sale_lines l
          join sales c on c.id = l.sale_id where c.corrects_sale_id is not null group by c.id`),
      ).toEqual([{ gross: -1200 }]);
      if (early) await answerNotPaid(spare, billId);
      else ok(await reopenInPlace(spare, billId));
      expect.soft(await money(spare, billId)).toBe("open 25.00 32.00 -7.00 7.00");
      expect
        .soft(await tableBalance(spare, billId))
        .toMatchObject([{ total: "25.00", outstanding: "0.00", overpaid: "7.00" }]);
      ok(await printReopened(spare, billId));
      expect(await money(spare, billId)).toBe("settled 25.00 32.00 -7.00 7.00");
      expect(corrections(spare)).toEqual(["old -12.00"]);
    },
  );

  describe("open with a dish off at the last copy, untouched here", () => {
    /** Paid, with a dish off, then `last` done on the old box and its records brought here. */
    const backAfter = async (last: (bill: Bill) => Promise<unknown>) => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, async () => void (await last(bill)));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      return { bill, spare };
    };

    it("A2473 Steak shows the missing cash in Alerts and counts only payments held here", async () => {
      const { bill, spare } = await backAfter(AFTER["sold a steak"]![0]);
      const { billId } = bill;
      const returned = await inTx(bill.venue, returnMoney);
      await inTx(spare, (tx) => warnMissingMoney(tx, returned.money, new Date(), () => {}));
      expect.soft(await inTx(spare, listOpenIncidents)).toContainEqual(
        expect.objectContaining({
          code: "bill.returned_payment_conflict",
          params: expect.objectContaining({
            lines: expect.arrayContaining([
              expect.objectContaining({
                orderId: billId,
                cents: 1300,
                method: "cash",
                refunded: false,
              }),
            ]),
          }),
        }),
      );
      expect(await money(spare, billId)).toBe("open 50.00 37.00 13.00 0.00");
      expect(await tableBalance(spare, billId)).toMatchObject([
        { workingOrderId: billId, total: "50.00", outstanding: "13.00" },
      ]);
      await sale.payPart(spare, billId, { cash: "13.00" });
      expect(await money(spare, billId)).toBe("settled 50.00 50.00 0.00 0.00");
      expect(corrections(spare)).toEqual(["old 13.00"]);
    });

    it("closes by the button that takes 0.00, filing nothing over the old box's correction", async () => {
      const { bill, spare } = await backAfter(giveBack);

      for (let press = 1; press <= 2; press++) {
        const answer = await pressClose(spare, spare.cookie, bill.billId);
        ok(answer);
        expect(answer.json.outcome).toBe("settled");
        expect(answer.json).not.toHaveProperty("correction");
        expect(corrections(spare)).toEqual(["old -12.00"]);
        expect(isOpen(spare, bill.billId)).toBe(false);
        expect(await money(spare, bill.billId)).toBe("settled 25.00 25.00 0.00 0.00");
      }
    });

    it("refuses zero with the beer still owing and answers both presses after Print", async () => {
      const [last, old] = AFTER["gave it back, then sold a beer"]!;
      const { bill, spare } = await backAfter(last);

      expect(await money(spare, bill.billId)).toBe("open 28.00 25.00 3.00 0.00");
      expect(await pressClose(spare, spare.cookie, bill.billId)).toMatchObject({
        status: 400,
        json: { code: "management.request_invalid", params: { field: "amount" } },
      });
      expect(isOpen(spare, bill.billId)).toBe(true);
      expect(corrections(spare)).toEqual(old.map((amount) => `old ${amount}`));
      ok(await printReopened(spare, bill.billId));

      for (let press = 1; press <= 2; press++) {
        const { status, json } = await pressClose(spare, spare.cookie, bill.billId);
        expect({ status, outcome: json.outcome }).toEqual({ status: 200, outcome: "settled" });
        expect(corrections(spare)).toEqual(old.map((amount) => `old ${amount}`));
        expect(await money(spare, bill.billId)).toBe("settled 28.00 25.00 3.00 0.00");
      }
    });

    it.each(Object.keys(AFTER))("closes and files nothing: the old box %s", async (what) => {
      const [last, old, total] = AFTER[what]!;
      const { bill, spare } = await backAfter(last);
      await closesFilingNothing(spare, bill, old, total);
      await comesBack(bill.venue, spare);
      // Reopened later with nothing changed: the same answer.
      ok(await reopenInPlace(spare, bill.billId));
      await closesFilingNothing(spare, bill, old, total);
      await freeTable(spare, bill);
    });

    it.each(["print", "unchanged"])("closes a full invoice by %s, files nothing", async (how) => {
      const bill = await paid37("invoice");
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, () => giveBack(bill));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      const before = corrections(spare);
      const url = `/api/working-orders/${bill.billId}/close-reopened`;
      const expectedRevision = await billRevisionOf(spare, bill.billId);
      ok(await send(spare.app, spare.cookie, "POST", url, { how, expectedRevision }));
      expect(corrections(spare)).toEqual(before);
      expect(await money(spare, bill.billId)).toBe("settled 25.00 25.00 0.00 0.00");
      expect(await papers(spare)).toEqual(how === "print" ? ["FR/2 25.00"] : []);
    });

    it("prints a copy of a full invoice's correction whose original the old box printed", async () => {
      const bill = await paid37("invoice");
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, () => giveBack(bill));
      const id = await withoutPaper(bill.venue, bill);
      bill.venue.db.run(sql`insert into print_jobs
        (id, printer_id, payload, receipt_copy, sale_id, status, created_at)
        select ${randomUUID()}, id, x'00', 0, ${id}, 'done', ${new Date().toISOString()}
        from printers limit 1`);
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      ok(await printReopened(spare, bill.billId));
      expect(copies(spare, id)).toEqual([1]);
    });

    it("files its own correction when only another table's money was given back there", async () => {
      const bill = await paid37();
      const other = await paidTable(bill.venue, "37.00", "Steak", "House salad");
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, () => goodwill(other));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      ok(await printReopened(spare, bill.billId));
      expect(corrections(spare)).toEqual(["old -5.00", "new -12.00"]);
    });

    it("closes and files nothing: the old box's correction came to 0.00", async () => {
      const { venue } = await sold("receipt");
      const bill = await paidTable(venue, "20.00", "Octopus");
      ok(await reopenInPlace(venue, bill.billId));
      await order(venue, bill.billId, "Croquettes");
      await cancelLine(venue, bill.billId, 1);
      const spare = await switched(bill, async () => {
        await order(venue, bill.billId, "Croquettes");
        await printIfOpen(venue, bill.billId);
      });
      await comesBack(venue, spare);
      await answerNotPaid(spare, bill.billId);
      await closesFilingNothing(spare, bill, ["0.00"], 20);
    });

    it("closes and files nothing: the whole bill was given back", async () => {
      const { venue } = await sold("receipt");
      const bill = await paidTable(venue, "25.00", "Steak");
      await takeOff(venue, bill.billId, 1);
      const spare = await switched(bill, () => giveBack(bill, "25.00"));
      await comesBack(venue, spare);
      await answerNotPaid(spare, bill.billId);
      ok(await printReopened(spare, bill.billId));
      expect(corrections(spare)).toEqual(["old -25.00"]);
      expect(await money(spare, bill.billId)).toBe("settled 0.00 0.00 0.00 0.00");
    });

    it("closes a bill holding a discount once, then is refused when reopened unchanged", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const reason = await inTx(bill.venue, (tx) => cancel.reasonIdOf(tx, cancel.COMP_BILL_REASON));
      await holdTenPercent(bill.venue, reason, bill.billId);
      const spare = await switched(bill, () => giveBack(bill, "14.50"));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      await closesFilingNothing(spare, bill, ["-14.50"], 22.5);
      ok(await reopenInPlace(spare, bill.billId));
      await refusedFilingNothing(spare, bill.billId, "sale.correction_breakdown_invalid");
      expect(corrections(spare)).toEqual(["old -14.50"]);
    });

    it("closes on the second box, the records coming twice and in two parts, but not on a third", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, async () => {
        await giveBack(bill);
        await printIfOpen(bill.venue, bill.billId);
      });
      await comesBack(bill.venue, spare);
      await comesBack(bill.venue, spare);
      await goodwill(bill);
      await comesBack(bill.venue, spare);
      const third = await switched({ ...bill, venue: spare }, undefined, "M");
      for (const box of [spare, third]) await answerNotPaid(box, bill.billId);
      await closesFilingNothing(spare, bill, ["-12.00", "-5.00"], 20);
      await refusedFilingNothing(third, bill.billId);
    });

    it("closes with a deposit that has its own receipt, files nothing", async () => {
      const { bill } = await withDeposit();
      const { venue, billId } = bill;
      await takeOff(venue, billId);
      const spare = await switched(bill, () => giveBack(bill, "11.00"));
      await comesBack(venue, spare);
      const before = corrections(spare);
      expect(before).toEqual(["old -11.00", "old 0.00"]);
      await answerNotPaid(spare, billId);
      ok(await printReopened(spare, billId));
      expect(corrections(spare)).toEqual(before);
      expect(isOpen(spare, billId)).toBe(false);
    });

    it("closes and files nothing: the old box's day close took off only part of a deposit", async () => {
      const { venue, offerFor } = await provisionAdvanceVenue(first.db);
      await stampDeployment(first.db, "preproduction");
      await letTheTillPrintReceipts(venue);
      const table = advanceBills(() => ({ venue, offerFor }));
      const billId = await table.seated("Salad bowl", "Small plate");
      await table.cardDeposit(billId, "22.00", "reader");
      await table.payRest(billId, "3.00");
      const bill = { venue, billId, saleId: await table.restId(billId), paid: "" };
      await takeOff(venue, billId);
      const at = new Date(Date.now() + 86_400_000);
      const spare = await switched(bill, async () => {
        expect(await newDayCloseJob(venue, { at }).pass()).toBeNull();
        expect(isOpen(venue, billId)).toBe(false);
      });
      await comesBack(venue, spare, false, at);
      await answerNotPaid(spare, billId);
      expect(await money(spare, billId)).toBe("open 20.00 25.00 -5.00 5.00");
      ok(await printReopened(spare, billId));
      expect(corrections(spare)).toEqual(["old -3.00"]);
      expect(await money(spare, billId)).toBe("settled 20.00 23.00 -3.00 5.00");
    });

    it("waits with a deposit's money given back here once the old box had taken a dish off", async () => {
      const { bill, deposit } = await withDeposit("printed, unpaid");
      const spare = await switched(bill, async () => {
        await takeOff(bill.venue, bill.billId);
        await printIfOpen(bill.venue, bill.billId);
      });
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      ok(await askRefund(spare, deposit, "3.00"));
      expect(corrections(spare)).toEqual(["old -11.00"]);
    });

    it.each(["nothing", "a beer it had sold, and corrected, before the copy"])(
      "files its own correction when the old box left the bill open: before it, %s",
      async (before) => {
        const bill = await paid37();
        const own = before === "nothing" ? [] : ["old 3.00"];
        if (own.length > 0) {
          ok(await reopenInPlace(bill.venue, bill.billId));
          await order(bill.venue, bill.billId, "Small beer");
          await sale.payPart(bill.venue, bill.billId, { cash: "3.00" });
        }
        await takeOff(bill.venue, bill.billId);
        const spare = await switched(bill);
        await comesBack(bill.venue, spare);
        await answerNotPaid(spare, bill.billId);
        ok(await printReopened(spare, bill.billId));
        expect(corrections(spare)).toEqual([...own, "new -12.00"]);
      },
    );

    it("files nothing more when both boxes had corrected it, at a total of 13.00 that is wrong", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, () => giveBack(bill));
      await answerNotPaid(spare, bill.billId);
      ok(await printReopened(spare, bill.billId));
      await comesBack(bill.venue, spare);
      ok(await reopenInPlace(spare, bill.billId));
      ok(await printReopened(spare, bill.billId));
      expect(corrections(spare)).toEqual(["new -12.00", "old -12.00"]);
      expect(documentsTotal(spare, bill)).toBe(13);
    });

    it.each(["never", "once, changing nothing"])(
      "stays open: a third box, the first gave 5.00 back on the bill it had reopened %s, the second took a dish off",
      async (before) => {
        const bill = await paid37();
        if (before !== "never") {
          ok(await reopenInPlace(bill.venue, bill.billId));
          ok(await printReopened(bill.venue, bill.billId));
        }
        const second = await switched(bill, () => goodwill(bill));
        await comesBack(bill.venue, second);
        await takeOff(second, bill.billId);
        const third = await switched({ ...bill, venue: second }, undefined, "M");
        await answerNotPaid(third, bill.billId);
        await refusedFilingNothing(third, bill.billId);
      },
    );

    it("is not taken as closed there when only the customer's details came back", async () => {
      const bill = await paid37("invoice");
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(
        bill,
        async () => void (await rename(bill.venue, bill.saleId, "Pier SL")),
      );
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      await refusedFilingNothing(spare, bill.billId);
    });

    it("no box corrects the bill's money while it is reopened", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const refused = await askRefund(bill.venue, bill.saleId, "5.00");
      expect(refused.status).toBe(409);
      expect(refused.json.code).toBe("bill.reopened");
      expect(corrections(bill.venue)).toEqual([]);
    });
  });

  describe("closed at the last copy", () => {
    const LATER = {
      "took the salad off": async (bill: Bill) => {
        await takeOff(bill.venue, bill.billId);
        await giveBack(bill);
      },
      "gave 5.00 back": (bill: Bill) => goodwill(bill),
      "took the salad off, then sold a beer": async (bill: Bill) => {
        await takeOff(bill.venue, bill.billId);
        await giveBack(bill);
        await reopenIfClosed(bill.venue, bill.billId);
        await order(bill.venue, bill.billId, "Small beer");
        await sale.payPart(bill.venue, bill.billId, { cash: "3.00" });
      },
    };
    it.each([
      ["took the salad off", "before", ["-12.00"], 25],
      ["took the salad off", "while", ["-12.00"], 25],
      ["took the salad off", "after", ["-12.00"], 25],
      ["gave 5.00 back", "before", ["-5.00"], 32],
      ["gave 5.00 back", "while", ["-5.00"], 32],
      ["took the salad off, then sold a beer", "before", ["-12.00", "3.00"], 28],
      ["took the salad off, then sold a beer", "while", ["-12.00", "3.00"], 28],
    ] as const)(
      "closes, files nothing: the old box %s, its records back %s it is reopened here",
      async (what, when, old, total) => {
        const bill = await paid37();
        const spare = await switched(bill, () => LATER[what](bill));
        if (when === "before") await comesBack(bill.venue, spare);
        ok(await reopenInPlace(spare, bill.billId));
        if (when === "after") {
          ok(await printReopened(spare, bill.billId));
          expect(corrections(spare)).toEqual([]);
        }
        if (when !== "before") await comesBack(bill.venue, spare);
        if (when === "after") ok(await reopenInPlace(spare, bill.billId));
        await closesFilingNothing(spare, bill, [...old], total);
        await comesBack(bill.venue, spare);
        await freeTable(spare, bill);
      },
    );

    it.each(["closed", "reopened with nothing changed", "reopened with the salad off"])(
      "closes a bill %s at the copy, files nothing: two later corrections, the old box's clock 3 hours ahead",
      async (at) => {
        const bill = await paid37();
        if (at !== "closed")
          await threeHoursAhead(bill.venue, async () => {
            ok(await reopenInPlace(bill.venue, bill.billId));
            if (at.endsWith("off")) await cancelLine(bill.venue, bill.billId, 2);
          });
        const spare = await switched(bill, () =>
          threeHoursAhead(bill.venue, async () => {
            await reopenIfClosed(bill.venue, bill.billId);
            if (!at.endsWith("off")) await cancelLine(bill.venue, bill.billId, 2);
            await giveBack(bill);
            await reopenIfClosed(bill.venue, bill.billId);
            await order(bill.venue, bill.billId, "Small beer");
            await sale.payPart(bill.venue, bill.billId, { cash: "3.00" });
          }),
        );
        // A record dated ahead of the new box is not taken until its time has come.
        const later = new Date(Date.now() + 3 * 3_600_000);
        await comesBack(bill.venue, spare, false, later);
        if (at === "closed") ok(await reopenInPlace(spare, bill.billId));
        else await answerNotPaid(spare, bill.billId);
        const [last] = spare.db.all<{ at: string }>(sql`select max(issued_at) as at from sales`);
        expect(Date.parse(last!.at)).toBeGreaterThan(spare.clock.now().instant.getTime());
        await closesFilingNothing(spare, bill, ["-12.00", "3.00"], 28);
      },
    );
  });

  it("prints the original of a full invoice's correction that never went out, on a box that took over from none", async () => {
    const bill = await paid37("invoice");
    const { venue, billId } = bill;
    await takeOff(venue, billId);
    await giveBack(bill);
    await printIfOpen(venue, billId);
    const id = await withoutPaper(venue, bill);
    const before = corrections(venue);
    expect(before.at(-1)).toBe("new -12.00");
    ok(await reopenInPlace(venue, billId));
    ok(await printReopened(venue, billId));
    expect(copies(venue, id)).toEqual([0]);
    expect(corrections(venue)).toEqual(before);
  });

  it.each(["printed it", "sold a beer on it and printed it"])(
    "stays open and files nothing: every dish moved to another bill at the copy, the old box %s",
    async (what) => {
      const bill = await paid37();
      ok(await reopenInPlace(bill.venue, bill.billId));
      const other = await tabWith(bill.venue, "Small beer");
      bill.venue.db.run(sql`update working_order_lines set working_order_id = ${other},
        line_no = line_no + 10 where working_order_id = ${bill.billId}`);
      const spare = await switched(bill, async () => {
        if (what.startsWith("sold")) await order(bill.venue, bill.billId, "Small beer");
        await printIfOpen(bill.venue, bill.billId);
      });
      await comesBack(bill.venue, spare);
      const before = corrections(spare);
      await answerNotPaid(spare, bill.billId);
      expect((await printReopened(spare, bill.billId)).status).toBe(409);
      expect(corrections(spare)).toEqual(before);
    },
  );

  describe("changed here", () => {
    it.each([
      ["gave the 12.00 back", "Small beer"],
      ["sold a beer in the same correction", "Steak"],
      ["sold a steak", "Steak"],
    ])("stays open and files nothing: the old box %s, a %s sold here", async (what, dish) => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, async () => void (await AFTER[what]![0](bill)));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      await order(spare, bill.billId, dish);
      await refusedFilingNothing(spare, bill.billId);
    });

    it("stays open and files nothing: the old box sold a steak, the first one taken off here", async () => {
      const bill = await paid37();
      await takeOff(bill.venue, bill.billId);
      const spare = await switched(bill, async () => void (await AFTER["sold a steak"]![0](bill)));
      await comesBack(bill.venue, spare);
      await answerNotPaid(spare, bill.billId);
      await cancelLine(spare, bill.billId, 1);
      await refusedFilingNothing(spare, bill.billId);
    });

    it.each(["", ", with a restore's mark answered there"])(
      "stays open and files nothing: a beer added before the copy and paid for there%s, taken off here",
      async (mark) => {
        const { venue } = await sold("receipt");
        const bill = await paidTable(venue, "30.00", "Octopus", "Croquettes");
        ok(await reopenInPlace(venue, bill.billId));
        await order(venue, bill.billId, "Small beer");
        if (mark) await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "restore"));
        const spare = await switched(bill, async () => {
          if (mark) await answerNotPaid(venue, bill.billId);
          await sale.payPart(venue, bill.billId, { cash: "3.00" });
        });
        await comesBack(venue, spare);
        expect(corrections(spare)).toEqual(["old 3.00"]);
        await answerNotPaid(spare, bill.billId);
        await cancelLine(spare, bill.billId, 3);
        expect(isOpen(spare, bill.billId)).toBe(true);
        await refusedFilingNothing(spare, bill.billId);
        // Owing nothing, it has the button, which files nothing either and says why.
        expect(await pressClose(spare, spare.cookie, bill.billId)).toMatchObject({
          status: 400,
          json: { code: REFUSED },
        });
        const url = `/api/invoice-delivery-options?orderId=${bill.billId}`;
        const due = (await send(spare.app, spare.cookie, "GET", url)).json;
        expect(due).not.toHaveProperty("nothingToCorrect");
        expect(due.correctionDue).toEqual({ fullInvoice: false });
        expect(corrections(spare)).toEqual(["old 3.00"]);
        expect(isOpen(spare, bill.billId)).toBe(true);
        expect(documentsTotal(spare, bill)).toBe(33);
      },
    );

    it.each(["Small beer", "Steak"])(
      "stays open and files nothing: closed at the copy, 5.00 given back there, a %s sold here",
      async (dish) => {
        const bill = await paid37();
        const spare = await switched(bill, () => goodwill(bill));
        await comesBack(bill.venue, spare);
        ok(await reopenInPlace(spare, bill.billId));
        await order(spare, bill.billId, dish);
        await refusedFilingNothing(spare, bill.billId);
      },
    );

    it("stays open and files nothing: a beer sent before the copy moved here from another bill, into its set menu", async () => {
      const bill = await saladBill(true);
      const other = await tabWith(bill.venue, "Croquettes");
      await order(bill.venue, other, "Small beer");
      bill.venue.db.run(sql`update working_orders set bill_number = 2, party_id =
        (select party_id from working_orders where id = ${bill.billId}) where id = ${other}`);
      const spare = await switched(bill, async () => {
        await takeOff(bill.venue, bill.billId, 1);
        await printIfOpen(bill.venue, bill.billId);
      });
      await comesBack(bill.venue, spare);
      ok(await reopenInPlace(spare, bill.billId));
      await answerNotPaid(spare, other);
      const steps = dayCloseReopenedSteps(() => ({ venue: spare, offerFor: spare.offerFor }));
      await steps.moveDish(other, bill.billId, 2);
      expect((await money(spare, bill.billId)).split(" ")[1]).toBe("24.00");
      await refusedFilingNothing(spare, bill.billId);
    });

    /** 10.00 croquettes and a 12.00 salad: with `menu`, in a 14.00 set menu that covers a beer too. */
    async function saladBill(menu: boolean, discount?: "bill" | "dish") {
      const { venue } = await sold("receipt");
      if (menu)
        await inTx(venue, async (tx) => {
          const [salad, beer] = ["House salad", "Small beer"].map(
            (dish) =>
              tx.all<{ menu: string; id: string }>(sql`select menu_id as menu, product_id as id
                from menu_items where id = ${venue.offerFor(dish)}`)[0]!,
          );
          const copy = await setMenuOnFullMenu(tx, salad!.menu, salad!.id);
          const course = { name: "Drinks", displayOrder: 5 };
          const [{ id: courseId }] = await tx.insert(kitchenCourses).values(course).returning();
          tx.run(sql`update products set course_id = ${courseId} where id = ${beer!.id}`);
          await addSetMenuDishes(tx, copy.menuId, [
            { productId: beer!.id, excludedVariantIds: [] },
          ]);
          await priceSetMenuDish(tx, copy, { aLaCarte: 2000 });
        });
      const billId = await tabWith(venue, "House salad", "Croquettes");
      if (discount) await giveDiscount(venue, billId, discount);
      const reader = menu ? "24.00" : discount ? "20.00" : "22.00";
      const paid = (await sale.payPart(venue, billId, { reader }))!;
      return { venue, billId, paid, saleId: await sale.saleOf(venue, billId) };
    }
    async function giveDiscount(box: BillVenue, billId: string, on: "bill" | "dish") {
      const { billDiscount, discountDish } = settledBillSteps(() => box);
      if (on === "bill") ok(await billDiscount(billId, "2.00"));
      else ok(await discountDish(billId, "House salad", "2.00"));
    }
    async function removeDiscount(box: BillVenue, billId: string) {
      const [held] = box.db.all<{ id: string }>(sql`select id from bill_discounts`);
      const url = `/api/working-orders/${billId}/discounts/${held!.id}`;
      const expectedEdit = await inTx(box, (tx) => readBillEditState(tx, billId));
      const expectedRevision = await billRevisionOf(box, billId);
      const body = { submissionId: randomUUID(), expectedRevision, expectedEdit };
      ok(await send(box.app, box.cookie, "DELETE", url, { ...body, approver: manager(box) }));
    }
    const GIVEN_AND_REMOVED = "takes 2.00 off a dish, then removes that discount";
    const HERE: Record<string, (box: BillVenue, billId: string) => Promise<unknown>> = {
      "takes its set menu off and orders it again": async (box, billId) => {
        await cancelLine(box, billId, 1);
        await order(box, billId, "House salad");
      },
      "orders a beer its set menu covers": (box, billId) => order(box, billId, "Small beer"),
      "orders a beer its set menu covers, with no time it was sent": async (box, billId) => {
        await order(box, billId, "Small beer");
        box.db.run(sql`update working_order_lines set sent_at = null
          where working_order_id = ${billId} and name = 'Small beer'`);
      },
      "orders a beer, then takes it off, its other dishes in no set menu": async (box, billId) => {
        await order(box, billId, "Small beer");
        await cancelLine(box, billId, 3);
      },
      [GIVEN_AND_REMOVED]: async (box, billId) => {
        await giveDiscount(box, billId, "dish");
        await removeDiscount(box, billId);
      },
      "takes its discount off and gives it again": async (box, billId) => {
        await removeDiscount(box, billId);
        await giveDiscount(box, billId, "bill");
      },
      "takes its discount off and gives it again, the history cleared since": async (
        box,
        billId,
      ) => {
        await HERE["takes its discount off and gives it again"]!(box, billId);
        const later = new Date(Date.now() + 31 * 86_400_000);
        await clearOldActivityLog(box.db, later, new AbortController().signal);
        expect(box.db.all(sql`select id from activity_log`)).toEqual([]);
      },
      "takes its discount on a dish off and gives it again": async (box, billId) => {
        await removeDiscount(box, billId);
        await giveDiscount(box, billId, "dish");
      },
      "moves a dish to another bill and back": async (box, billId) => {
        const steps = dayCloseReopenedSteps(() => ({ venue: box, offerFor: box.offerFor }));
        const other = await steps.moveToNewBill(billId, 2);
        await steps.moveDish(other, billId, (await dishesOf(box, other))[0]!.lineNo);
      },
    };
    const EARLIER = "changes nothing: a discount given and a dish taken off before the copy";
    const COVERED = "changes nothing: a beer its set menu covers added before the copy";
    it.each([...Object.keys(HERE), "changes nothing", EARLIER, COVERED])(
      "stays open and files nothing if staff here change it and its total comes to the same, closes if nothing on it differs: %s",
      async (what) => {
        const menu = !/discount|moves|no set menu/.test(what);
        const on = /discount on a dish/.test(what) ? "dish" : "bill";
        const bill = await saladBill(menu, /its discount|a discount/.test(what) ? on : undefined);
        if (what === EARLIER) {
          await takeOff(bill.venue, bill.billId, 1);
          await giveBack(bill);
          await printIfOpen(bill.venue, bill.billId);
        }
        if (what === COVERED) {
          ok(await reopenInPlace(bill.venue, bill.billId));
          await order(bill.venue, bill.billId, "Small beer");
          await printIfOpen(bill.venue, bill.billId);
        }
        const spare = await switched(bill, async () => {
          if (!menu) return goodwill(bill);
          await takeOff(bill.venue, bill.billId, 1);
          await printIfOpen(bill.venue, bill.billId);
        });
        await comesBack(bill.venue, spare);
        ok(await reopenInPlace(spare, bill.billId));
        if (what === EARLIER) return closesFilingNothing(spare, bill, ["-12.00", "-5.00"], 3);
        if (what === COVERED) return closesFilingNothing(spare, bill, ["-11.00"], 13);
        if (what === "changes nothing") return closesFilingNothing(spare, bill, ["-14.00"], 10);
        await HERE[what]!(spare, bill.billId);
        if (what === GIVEN_AND_REMOVED) return closesFilingNothing(spare, bill, ["-5.00"], 17);
        expect(corrections(spare)).toEqual([menu ? "old -14.00" : "old -5.00"]);
        await refusedFilingNothing(spare, bill.billId);
      },
    );
  });
});

describe.each(["receipt", "invoice"] as const)("what the old box did with a %s's paper", (kind) => {
  /** The old box files a document after the copy: a new sale, or the correction of an older one. */
  async function filed(what: "sale" | "correction") {
    const { venue, saleId } = await sold(kind);
    const spare = await takeOver(venue, "N");
    if (what === "sale") return { venue, spare, id: (await sell(venue, kind)).saleId };
    await refund(venue, saleId, "5.00");
    const [last] = venue.db.all<{ id: string }>(sql`select id from sales order by rowid desc`);
    return { venue, spare, id: last!.id };
  }

  const papers = (box: BillVenue, id: string) =>
    box.db.all(sql`select status, receipt_copy as copy from print_jobs where sale_id = ${id}`);

  /** What the new box lists as undelivered once the records are back; it prints and sends nothing. */
  async function listed({ venue, spare, id }: Awaited<ReturnType<typeof filed>>, strip = false) {
    await comesBack(venue, spare, strip);
    const owed = owedReceiptJob({
      ...spare,
      layOutSaleReceipt: () => Promise.reject(new Error("printed by itself")),
      isPrimary: () => true,
      log: () => {},
    });
    for (const hours of [1, 25]) {
      const now = new Date(Date.now() + hours * 3_600_000);
      await owed.pass({ now, signal: new AbortController().signal });
    }
    expect(papers(spare, id)).toEqual([]);
    expect(spare.db.all(sql`select id from outgoing_mail`)).toEqual([]);
    const rows = await inTx(spare, (tx) =>
      readUndeliveredInvoices(tx, new Date(), { holdOn: () => null }),
    );
    return rows.filter((row) => row.sale.id === id).map((row) => row.found.kind);
  }

  /** {@link listed}, and what a person's Reprint there then prints. */
  async function after(box: Awaited<ReturnType<typeof filed>>, strip = false) {
    const kinds = await listed(box, strip);
    const { spare, id } = box;
    const cookie = await inTx(spare, (tx) => sale.adminTillCookie(tx, spare));
    const url = `/api/transactions/${id}/reprint`;
    expect((await send(spare.app, cookie, "POST", url, {})).status).toBe(200);
    const [paper] = papers(spare, id) as { copy: number }[];
    return [...kinds, paper!.copy ? "copy" : "original"];
  }

  const GUEST = "guest@example.test";
  const deliver = (
    box: BillVenue,
    id: string,
    medium: string,
    status: string,
    by = box.adminId,
    round = 9,
  ) =>
    box.db.run(sql`insert into invoice_deliveries (id, sale_id, request_key, medium, designation,
        status, generation, recipient, person_id, created_at)
      values (${randomUUID()}, ${id}, ${"old" + round}, ${medium}, 'original', ${status}, ${round},
        ${medium === "email" ? GUEST : null}, ${by}, ${new Date().toISOString()})`);

  describe.each(["sale", "correction"] as const)("%s", (what) => {
    it.each([
      ["printed", "receipt", null],
      ["email", "email", "active"],
      ["a4", "a4", "active"],
      ["email by new staff", "email", "suspended"],
    ])("%s there prints as a copy", async (way, medium, person) => {
      const box = await filed(what);
      box.venue.db.run(sql`delete from invoice_deliveries where sale_id = ${box.id}`);
      if (way === "printed") {
        box.venue.db.run(sql`delete from print_jobs where sale_id = ${box.id}`);
        box.venue.db
          .run(sql`insert into print_jobs (id, printer_id, payload, receipt_copy, sale_id, status, created_at)
          select ${randomUUID()}, id, x'00', ${Number(kind === "receipt" && what === "sale")}, ${box.id}, 'done', ${new Date().toISOString()} from printers limit 1`);
      } else if (way === "email by new staff")
        deliver(box.venue, box.id, "email", "sent", await inTx(box.venue, (tx) => seedPerson(tx)));
      else {
        if (way === "email") deliver(box.venue, box.id, way, "failed", box.venue.adminId, 8);
        deliver(box.venue, box.id, way, "sent");
      }
      expect(await after(box)).toEqual(["copy"]);
      expect(
        box.spare.db
          .all(sql`select d.request_key as key, d.medium, d.status, d.recipient, p.status as person
            from invoice_deliveries d left join persons p on p.id = d.person_id
            where d.sale_id = ${box.id} and d.generation = 1`),
      ).toEqual([
        {
          key: `returned:${box.id}`,
          medium,
          status: "sent",
          recipient: medium === "email" ? GUEST : null,
          person,
        },
      ]);
    });

    it("never delivered there is listed as undelivered and prints as an original", async () => {
      expect(await after(await filed(what))).toEqual(["failed", "original"]);
    });

    it("perhaps delivered there is listed as uncertain", async () => {
      const box = await filed(what);
      box.venue.db.run(sql`delete from invoice_deliveries where sale_id = ${box.id}`);
      deliver(box.venue, box.id, "email", "sending");
      expect(await listed(box)).toEqual(["uncertain"]);
    });
  });

  it("does not list a correction the old box never tried to print or email", async () => {
    const box = await filed("correction");
    for (const table of ["invoice_deliveries", "print_jobs"])
      box.venue.db.run(sql`delete from ${sql.identifier(table)} where sale_id = ${box.id}`);
    expect(await listed(box)).toEqual([]);
  });

  it("comes back from an older box that does not say", async () => {
    const box = await filed("correction");
    expect(await after(box, true)).toEqual([kind === "receipt" ? "copy" : "original"]);
  });
});

it.each(["F/1", "R/1"])(
  "refunds once against returned %s using its issued lines",
  async (invoice) => {
    const { venue, saleId } = await sold("receipt");
    const spare = await takeOver(venue, "N");
    const issued =
      invoice === "F/1"
        ? (await sale.makeFullInvoice(venue.app, venue.cookie, saleId)).invoiceSaleId
        : await replaceRefused(venue, saleId, "corrective");
    await comesBack(venue, spare);
    const request = sale.ask("goodwill", "5.00", { way: "cash" });
    const body = await sale.giveBackBody(spare, spare.cookie, saleId, request, await comp(spare));
    const lines = sql`select * from sale_lines where sale_id = ${issued}`;
    expect(venue.db.all(lines)).toHaveLength(1);
    expect(spare.db.all(lines)).toEqual(venue.db.all(lines));
    const url = `/api/transactions/${saleId}/give-back`;
    const payload = { ...body, override: manager(spare) };
    for (let i = 0; i < 2; i++) {
      const answer = await send(spare.app, spare.cookie, "POST", url, payload);
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    }
    expect(spare.db.all(sql`select applied_amount from refunds`)).toEqual([
      { applied_amount: 500 },
    ]);
    const [correction] = spare.db.all<{ id: string }>(
      sql`select id from sales where corrects_sale_id = ${issued}`,
    );
    expect(records.filedInvoiceOf(spare.db, correction!.id)).toMatchObject({
      total: "20.00",
      corrects: [{ number: invoice }],
    });
    if (invoice === "F/1")
      expect(records.filedRecipientsOf(spare.db, correction!.id)).toEqual(
        records.filedRecipientsOf(venue.db, issued),
      );
    expect(
      spare.db.all(
        sql`select corrects_line_id as id from sale_lines where sale_id=${correction!.id}`,
      ),
    ).toEqual(venue.db.all(sql`select id from sale_lines where sale_id=${issued}`));
    const over = await send(
      spare.app,
      spare.cookie,
      "POST",
      url + "/preview",
      sale.ask("goodwill", "25.00", { way: "cash" }),
    );
    expect(over.json).toMatchObject({
      code: "management.request_invalid",
      params: { field: "amount" },
    });
    expect(await named(spare, issued)).toEqual([`N${invoice} corrects ${invoice}`]);
  },
);

it("refunds against the serving receipt when both boxes deducted the same deposit", async () => {
  const { venue, offerFor } = await provisionAdvanceVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  const table = advanceBills(() => ({ venue, offerFor }));
  const billId = await table.seated("Burger", "Salad", "Bottle of wine", "Bottle of wine");
  const deposit = await table.advance(billId, "22.00");
  const spare = await takeOver(venue, "N", undefined, true);
  await table.payRest(billId, "49.50");
  const serving = advanceBills(() => ({ venue: spare, offerFor }));
  await serving.payRest(billId, "49.50");
  const final = await serving.restId(billId);
  await comesBack(venue, spare);
  const third = await takeOver(spare, "M");
  for (const box of [spare, third]) {
    const rows = await inTx(box, (tx) =>
      readAccountantInvoices(tx, { range: { from: "2026-01-01", to: "2099-12-31" } }),
    );
    expect.soft(rows.find((row) => row.id === deposit)?.advance?.takenOffBy).toBe("NS/1");
  }
  await serving.giveBack(final, "55.00");
  expect(await serving.correctivesAgainst(final)).toHaveLength(1);
});

it("names missing invoice items even when the original receipt has its dishes", async () => {
  const venue = await preparedVenue();
  const billId = await tabWith(venue, "Steak");
  await sale.payPart(venue, billId, { cash: "25.00" });
  const saleId = await sale.saleOf(venue, billId);
  const spare = await takeOver(venue, "N", undefined, true);
  const request = sale.ask("goodwill", "5.00", { way: "cash" });
  const body = await sale.giveBackBody(spare, spare.cookie, saleId, request, await comp(spare));
  const { invoiceSaleId } = await sale.makeFullInvoice(venue.app, venue.cookie, saleId);
  const source = venue.cfg.nodeId;
  const snapshot = await inTx(venue, (tx) => returns.readReturnedOriginals(tx, source));
  const invoice = snapshot.sales.find((row) => row.id === invoiceSaleId)!;
  invoice.lines = String(invoice.lines).padEnd(256 * 1024);
  for (const batch of returns.makeReturnedBatches(snapshot))
    expect(
      await inTx(spare, (tx) => returns.receiveReturnedOriginals(tx, source, batch, new Date())),
    ).toMatchObject({ complete: true });
  const url = `/api/transactions/${saleId}/give-back`;
  const reason = { code: "give_back.items_missing", params: {} };
  const effects = () => [
    spare.db.all(sql`select * from refunds`),
    spare.db.all(sql`select id from verifactu_records`),
  ];
  const before = effects();
  expect.soft(await send(spare.app, spare.cookie, "GET", url)).toMatchObject({
    status: 200,
    json: { lines: [], choices: { goodwill: { available: false, reason } } },
  });
  expect
    .soft(await send(spare.app, spare.cookie, "POST", `${url}/preview`, request))
    .toEqual({ status: 409, json: reason });
  expect
    .soft(await send(spare.app, spare.cookie, "POST", url, { ...body, override: manager(spare) }))
    .toEqual({ status: 409, json: reason });
  expect(effects()).toEqual(before);
});

it("reprints the dish and makes a full invoice with the same VAT for a returned receipt", async () => {
  const venue = await preparedVenue();
  const spare = await takeOver(venue, "N", undefined, true);
  await inTx(spare, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  const { saleId } = await sell(venue, "receipt");
  await comesBack(venue, spare);
  const copy = await inTx(spare, (tx) =>
    readTransactionReceipt(spare.backend, tx, spare.cfg, saleId),
  );
  expect(copy.lines).toMatchObject([
    { descriptions: { "es-ES": "Grilled ribeye" }, gross: "25.00" },
  ]);
  const { invoiceSaleId } = await sale.makeFullInvoice(spare.app, spare.cookie, saleId);
  for (const id of [saleId, invoiceSaleId])
    expect(records.filedInvoiceOf(spare.db, id)).toMatchObject({
      total: "25.00",
      vatTotal: "2.27",
    });
});

it.each([100, 300])(
  "returns a %i-dish receipt and refunds only with its issued items",
  async (count) => {
    const venue = await preparedVenue();
    const spare = await takeOver(venue, "N", undefined, true);
    const billId = await tabWith(venue, ...Array<string>(count).fill("Small beer"));
    await sale.payPart(venue, billId, { cash: `${3 * count}.00` });
    const id = await sale.saleOf(venue, billId);
    const lines = sql`select id from sale_lines where sale_id = ${id}`;
    expect(venue.db.all(lines)).toHaveLength(count);
    await comesBack(venue, spare);
    expect(records.filedInvoiceOf(spare.db, id).total).toBe(`${3 * count}.00`);
    expect(spare.db.all(lines)).toHaveLength(count === 100 ? count : 0);
    if (count === 100) {
      await refund(spare, id, "5.00");
      expect(spare.db.all(sql`select applied_amount from refunds`)).toEqual([
        { applied_amount: 500 },
      ]);
    } else {
      const preview = await send(
        spare.app,
        spare.cookie,
        "POST",
        `/api/transactions/${id}/give-back/preview`,
        sale.ask("goodwill", "5.00", { way: "cash" }),
      );
      expect(preview).toEqual({
        status: 409,
        json: { code: "give_back.items_missing", params: {} },
      });
    }
  },
);

it("keeps the full invoice’s 130 dishes when the third box already holds the receipt", async () => {
  const venue = await preparedVenue();
  const bill = await tabWith(venue, ...Array<string>(130).fill("Small beer"));
  await sale.payPart(venue, bill, { cash: "390.00" });
  const id = await sale.saleOf(venue, bill);
  const second = await takeOver(venue, "N", undefined, true);
  const third = await takeOver(second, "M");
  const { invoiceSaleId } = await sale.makeFullInvoice(venue.app, venue.cookie, id);
  await comesBack(venue, second);
  const held = third.db.all<{ nodeId: string; sifId: string; after: number }>(
    sql`select node_id as nodeId, sif_id as sifId, ${records.chainPlaceOf(third.db, id).sequence} as "after" from verifactu_records where sale_id = ${id}`,
  );
  const snapshot = await inTx(second, (tx) => returns.readReturnedOriginals(tx, held));
  expect(snapshot.sales.map((row) => row.id)).toContain(id);
  for (const batch of returns.makeReturnedBatches(snapshot))
    expect(
      await inTx(third, (tx) =>
        returns.receiveReturnedOriginals(tx, second.cfg.nodeId, batch, new Date(), {
          others: { destinationNodeId: third.cfg.nodeId },
        }),
      ),
    ).toMatchObject({ complete: true });
  const lines = sql`select id from sale_lines where sale_id = ${invoiceSaleId} order by line_no`;
  expect(venue.db.all(lines)).toHaveLength(130);
  const preview = await send(
    third.app,
    third.cookie,
    "POST",
    `/api/transactions/${id}/give-back/preview`,
    sale.ask("goodwill", "5.00", { way: "cash" }),
  );
  expect(preview).toMatchObject({
    status: 200,
    json: { parts: [{ kind: "correction", amount: "5.00", way: "cash" }] },
  });
  expect(third.db.all(lines)).toEqual(venue.db.all(lines));
});
