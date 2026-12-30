import { startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { ordersFor } from "./testing/order-venue.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { correctionTargetsFor, latestVersionOf, markIncidentHandled } from "@waitron/core";
import { invoiceSeries, printJobs, stampDeployment } from "@waitron/db";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { refusedWithCaseOpen } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { computeVatReturn } from "@waitron/reporting";
import { saleId as brandSaleId } from "@waitron/shared";
import { partPaymentsAmong, readAccountantInvoices } from "./accountant-export.js";
import { advancesTakenOff } from "./advance-taken-off.js";
import { readBillAdvances } from "./bill-advances.js";
import { currentDocuments } from "./booking-advance-left.js";
import { copiedRowSources } from "./copied-row-dishes.js";
import { listDeferredPaymentInvoices } from "./deferred-payment-export.js";
import { deferredCloseVenue } from "./testing/deferred-close-fixture.js";
import { readFindBills } from "./find-bill-bills.js";
import { parseBillsQuery, parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { readUndeliveredInvoices } from "./alert-sources.js";
import { newestCustomerJoin } from "./newest-customer.js";
import { readOrderDetail } from "./orders-detail.js";
import { latestVersionIdSql } from "./latest-version-sql.js";
import { owedReceiptJob } from "./owed-receipts.js";
import { listTaxOfficeInvoices } from "./tax-office-list.js";
import { readPartyBillReopen } from "./party-bill-reopen.js";
import { billDocumentsOf } from "./receipt-version.js";
import { advanceBills, provisionAdvanceVenue } from "./testing/advance-bills.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { addPrintAgent, claimJobs, printNextJob } from "./testing/venue-printing.js";
import { inTx, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { repeatRefused, replaceRefused } from "./testing/customer-fix.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { LIGHTHOUSE, moveTo } from "./testing/moved-deferred-invoice.js";
import {
  billRevisionOf,
  closeReopening,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import {
  first,
  manager,
  comp,
  preparedVenue,
  sold,
  sell,
  rename,
  ok,
  takeOver,
  refund,
  comesBack,
  alerts,
} from "./testing/return-both-corrected.test-support.js";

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
      const answer = await sale.pressChange(
        box.app,
        cookie,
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

it("names each box's last invoice once when this box moved the bill twice and the old box once", async () => {
  const venue = await preparedVenue();
  const billId = await tabWith(venue, "Steak");
  await sale.chooseFullInvoice(venue, billId);
  await sale.payPart(venue, billId, { cash: "25.00" });
  const saleId = await sale.saleOf(venue, billId);
  const spare = await takeOver(venue, "N", undefined, true);
  await inTx(spare, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  await moveTo({ venue }, saleId);
  const other = { ...LIGHTHOUSE, taxId: "B65410011", legalName: "Corner Bakery SL" };
  await moveTo({ venue: spare }, await moveTo({ venue: spare }, saleId), other);

  await comesBack(venue, spare);

  const numbers = { original: "F/1", returned: "F/2", standing: "NX/2" };
  expect(await alerts(spare)).toMatchObject([{ params: { invoiceInvoice: true, ...numbers } }]);
});

it.each([
  ["a receipt's full invoice", 1, false, [1, 1], ["Invoice", "F/1", "F/2", "NX/1"]],
  ["the second of two shared moves", 2, false, [1, 2], ["Invoice", "F/2", "F/3", "NX/2"]],
  ["a shared invoice since replaced", 2, true, [2, 1], ["Invoice", "F/2", "F/4", "NX/1"]],
  ["the receipt", 0, false, [2, 3], ["Receipt", "A/1", "F/2", "NX/3"]],
] as const)(
  "names %s where the two boxes' moves parted",
  async (_, shared, replaced, [byOld, byThis], [event, original, returned, standing]) => {
    const { venue, saleId, billId } = await sold("receipt");
    const bakery = { ...LIGHTHOUSE, taxId: "B65410011", legalName: "Corner Bakery SL" };
    const moved = async (box: BillVenue, from: string, start: number, moves: number) => {
      let id = from;
      for (let nth = start; nth < start + moves; nth++)
        id =
          nth === 0
            ? (await sale.makeFullInvoice(box.app, box.cookie, id)).invoiceSaleId
            : await moveTo({ venue: box }, id, nth % 2 ? LIGHTHOUSE : bakery);
      return id;
    };
    const parting = await moved(venue, saleId, 0, shared);
    if (replaced) await replaceRefused(venue, parting);
    const spare = await takeOver(venue, "N", undefined, true);
    await inTx(spare, (tx) =>
      tx.insert(invoiceSeries).values({ nodeId: spare.cfg.nodeId, code: "NX", purpose: "full" }),
    );
    await moved(venue, parting, shared, byOld);
    await moved(spare, parting, shared, byThis);

    await comesBack(venue, spare);

    const params = { [`invoice${event}`]: true, orderId: billId, original, returned, standing };
    expect((await alerts(spare)).map((alert) => alert.params)).toEqual([params]);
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

  if (kind === "receipt") {
    it("prints an original replacement when the paper delivery is unknown", async () => {
      const { venue, saleId } = await sold("receipt");
      const id = await replaceRefused(venue, saleId, "corrective");
      deliver(venue, id, "receipt", "unknown");
      const cookie = await inTx(venue, (tx) => sale.adminTillCookie(tx, venue));
      ok(await send(venue.app, cookie, "POST", `/api/transactions/${id}/reprint`, {}));
      const [job] = await venue.db.select().from(printJobs).where(eq(printJobs.saleId, id));
      expect(job!.receiptCopy).toBe(false);
      expect(decodeTicket(job!.payload)).not.toContain("DUPLICADO");
    });
  }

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

    it.each(kind === "invoice" ? ["email", "receipt", "a4"] : ["email"])(
      "perhaps delivered there by %s is listed as uncertain",
      async (medium) => {
        const box = await filed(what);
        box.venue.db.run(sql`delete from invoice_deliveries where sale_id = ${box.id}`);
        deliver(box.venue, box.id, medium, "sending");
        expect(await listed(box)).toEqual(["uncertain"]);
      },
    );
  });

  it("does not list a correction the old box never tried to print or email", async () => {
    const box = await filed("correction");
    for (const table of ["invoice_deliveries", "print_jobs"])
      box.venue.db.run(sql`delete from ${sql.identifier(table)} where sale_id = ${box.id}`);
    expect(await listed(box)).toEqual([]);
  });

  it("comes back with the time of the latest failed try", async () => {
    const { venue, spare, id } = await filed("correction");
    for (const table of ["invoice_deliveries", "print_jobs"])
      venue.db.run(sql`delete from ${sql.identifier(table)} where sale_id = ${id}`);
    const at = "2026-01-01T12:30:00.000Z";
    deliver(venue, id, "email", "failed");
    venue.db.run(sql`update invoice_deliveries set created_at = '2026-01-01T12:15:00.000Z'`);
    venue.db
      .run(sql`insert into print_jobs (id, printer_id, payload, receipt_copy, sale_id, status, created_at)
      select ${randomUUID()}, id, x'00', 0, ${id}, 'printing', ${at} from printers limit 1`);
    await comesBack(venue, spare);
    expect(
      spare.db.all(sql`select status, created_at as createdAt, reported_at as reportedAt
        from invoice_deliveries where sale_id = ${id}`),
    ).toEqual([{ status: "failed", createdAt: at, reportedAt: at }]);
  });

  it("comes back as emailed when it was printed again later", async () => {
    const { venue, spare, id } = await filed("correction");
    for (const table of ["invoice_deliveries", "print_jobs"])
      venue.db.run(sql`delete from ${sql.identifier(table)} where sale_id = ${id}`);
    deliver(venue, id, "email", "sent");
    venue.db
      .run(sql`insert into print_jobs (id, printer_id, payload, receipt_copy, sale_id, status, created_at)
      select ${randomUUID()}, id, x'00', 0, ${id}, 'done', '2099-01-01T00:00:00.000Z' from printers limit 1`);
    await comesBack(venue, spare);
    expect(
      spare.db.all(sql`select medium, status from invoice_deliveries where sale_id = ${id}`),
    ).toEqual([{ medium: "email", status: "sent" }]);
  });

  it("comes back from an older box that does not say", async () => {
    const box = await filed("correction");
    expect(await after(box, true)).toEqual([kind === "receipt" ? "copy" : "original"]);
  });
});

const receiptCases = ["sale", "correction", "replacement"] as const;
describe.each(receiptCases)("a receipt %s printed on the old box", (what) => {
  it.each([
    ["being sent when that box died", "printing", ["failed"], ["original", "DUPLICADO"]],
    ["surely printed", "done", [], ["DUPLICADO", "DUPLICADO"]],
  ] as const)("%s", async (_, state, kinds, papers) => {
    const { venue, saleId } = await sold("receipt");
    // A print agent takes no job of the fixture's cloud printer.
    venue.db.run(sql`update printers set transport = 'network_tcp', host = 'bar.test'`);
    const dropDrawerJobs = () => venue.db.run(sql`delete from print_jobs where kind = 'drawer'`);
    dropDrawerJobs();
    const spare = await takeOver(venue, "N");
    // A correction queues its own print.
    if (what === "correction") await refund(venue, saleId, "5.00");
    else if (what === "replacement") {
      const replacement = await replaceRefused(venue, saleId, "corrective");
      const cookie = await inTx(venue, (tx) => sale.adminTillCookie(tx, venue));
      ok(await send(venue.app, cookie, "POST", `/api/transactions/${replacement}/reprint`, {}));
    } else {
      const { billId } = await sell(venue, "receipt");
      ok(await send(venue.app, venue.cookie, "POST", `/api/sales/${billId}/receipt`, {}));
    }
    dropDrawerJobs();
    const [{ id, printerId }] = venue.db.all<{ id: string; printerId: string }>(
      sql`select sale_id as id, printer_id as printerId from print_jobs`,
    ) as [{ id: string; printerId: string }];
    const oldAgent = await addPrintAgent(venue);
    if (state === "done") await printNextJob(venue, oldAgent, printerId);
    else expect(await claimJobs(venue, oldAgent, printerId)).toHaveLength(1);
    expect(
      venue.db.all(sql`select status, receipt_copy as copy from print_jobs where sale_id = ${id}`),
    ).toEqual([{ status: state, copy: 0 }]);

    await comesBack(venue, spare);
    const listed = async () => {
      const rows = await inTx(spare, (tx) =>
        readUndeliveredInvoices(tx, new Date(), { holdOn: () => null }),
      );
      return rows.filter((row) => row.sale.id === id).map((row) => row.found.kind);
    };
    const before = await listed();
    const agent = await addPrintAgent(spare);
    const cookie = await inTx(spare, (tx) => sale.adminTillCookie(tx, spare));
    const out: string[] = [];
    while (out.length < 2) {
      ok(await send(spare.app, cookie, "POST", `/api/transactions/${id}/reprint`, {}));
      const jobId = await printNextJob(spare, agent, printerId);
      const [job] = await spare.db.select().from(printJobs).where(eq(printJobs.id, jobId));
      expect(job!.saleId).toBe(id);
      expect(job!.receiptCopy).toBe(papers[out.length] === "DUPLICADO");
      out.push(decodeTicket(job!.payload).includes("DUPLICADO") ? "DUPLICADO" : "original");
    }
    expect({ listed: before, out }).toEqual({ listed: kinds, out: papers });
    expect(await listed()).toEqual([]);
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

it("stores one old box's rename of an invoice, then another old box's move of it", async () => {
  const boxA = await preparedVenue();
  const billId = await tabWith(boxA, "Steak");
  await sale.chooseFullInvoice(boxA, billId);
  await sale.payPart(boxA, billId, { cash: "25.00" });
  const root = await sale.saleOf(boxA, billId);
  const boxB = await takeOver(boxA, "N", undefined, true);
  await inTx(boxB, (tx) =>
    tx.insert(invoiceSeries).values({ nodeId: boxB.cfg.nodeId, code: "NX", purpose: "full" }),
  );
  const boxC = await takeOver(boxB, "M", undefined, true);
  const invoiceSaleId = await moveTo({ venue: boxB }, root);
  await inTx(boxA, (tx) => refusedWithCaseOpen(tx, brandSaleId(root), new Date(), 1239));
  const admin = await inTx(boxA, (tx) => sale.adminTillCookie(tx, boxA));
  const path = `/api/transactions/${root}/customer-change`;
  const recipient = { ...LIGHTHOUSE, taxId: "B65410011", legalName: "Corner Bakery SL" };
  const press = { submissionId: randomUUID(), recipient };
  const renamed = await sale.pressChange(boxA.app, admin, path, press);
  expect(renamed).toMatchObject({ status: 200, json: { kind: "details" } });

  await comesBack(boxA, boxC);
  await comesBack(boxB, boxC);

  const links = sql`select original_sale_id as root, invoice_sale_id as invoice from sale_reissues`;
  expect(boxC.db.all(links)).toEqual([{ root, invoice: invoiceSaleId }]);
});

it("the accountant's list says nothing on the old box's own invoice of a deposit the serving box took off", async () => {
  const { venue, offerFor } = await provisionAdvanceVenue(first.db);
  await stampDeployment(first.db, "preproduction");
  const table = advanceBills(() => ({ venue, offerFor }));
  const billId = await table.seated("Burger");
  await table.advance(billId, "5.00");
  const spare = await takeOver(venue, "N", undefined, true);
  await sale.payPart(venue, billId, { cash: "11.50" });
  await sale.payPart(spare, billId, { cash: "11.50" });
  const old = await table.restId(billId);
  const { invoiceSaleId } = await sale.makeFullInvoice(venue.app, venue.cookie, old);
  await comesBack(venue, spare);

  const saleIds = [old, invoiceSaleId];
  const rows = await inTx(spare, (tx) => readAccountantInvoices(tx, { saleIds }));
  expect(rows.map((row) => [row.id, row.takesOff]).sort()).toEqual(
    saleIds.map((id) => [id, undefined]).sort(),
  );
});
