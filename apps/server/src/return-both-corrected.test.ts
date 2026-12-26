import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished } from "vitest";
import { latestVersionOf, listOpenIncidents, markIncidentHandled } from "@waitron/core";
import { openVenueDatabase, stampDeployment, taxpayer } from "@waitron/db";
import { seedPerson } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import * as returns from "@waitron/fiscal-verifactu/src/handover-return.js";
import * as records from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { saleId as brandSaleId } from "@waitron/shared";
import { parseTransactionsQuery } from "./find-bill-query.js";
import { readFindTransactions } from "./find-bill-transactions.js";
import { readUndeliveredInvoices } from "./alert-sources.js";
import { latestVersionIdSql } from "./latest-version-sql.js";
import { owedReceiptJob } from "./owed-receipts.js";
import { listTaxOfficeInvoices } from "./tax-office-list.js";
import { readPartyBillReopen } from "./party-bill-reopen.js";
import { billDocumentsOf } from "./receipt-version.js";
import { recoverTenderRefunds } from "./tender-refund-recovery.js";
import { advanceBills, provisionAdvanceVenue } from "./testing/advance-bills.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { refundAsManager } from "./testing/bill-venue.js";
import * as cancel from "./testing/cancel-line.js";
import { correctCustomer } from "./testing/customer-fix.js";
import * as sale from "./testing/full-invoice-give-back.js";
import { openedCorrection, previewedSplit } from "./testing/invoice-correction.js";
import { letTheTillPrintReceipts } from "./testing/receipt-printing-till.js";
import { closeReopening, reopenInPlace } from "./testing/split-after-print-fixture.js";
import { takeOver as recordSuccessor } from "./testing/taken-over.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { readTransactionReceipt } from "./transaction-receipt.js";

const migrations = migrationOptionsFor(manifestSets(), null);
const first = useVenueDb({ migrations, timeoutMs: 120_000 });
const manager = (on: BillVenue) => ({ personId: on.adminId, pin: "1234" });
const comp = (on: BillVenue) => inTx(on, (tx) => cancel.reasonIdOf(tx, cancel.GIVE_AWAY_REASON));

async function sold(kind: "receipt" | "invoice", part?: sale.Part, salad = "") {
  const venue = await provisionBillVenue(first.db, { printReceipts: true });
  await stampDeployment(first.db, "preproduction");
  await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: "2 Main Street, Madrid" }));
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

/** The box that takes over from `from`, on a last copy made now; `from` can go on alone. */
async function takeOver(from: BillVenue, code: string): Promise<BillVenue> {
  const folder = await mkdtemp(join(tmpdir(), "both-corrected-"));
  onTestFinished(() => rm(folder, { recursive: true }));
  from.db.run(sql`vacuum into ${join(folder, "venue.db")}`);
  const { venue: db, close } = await openVenueDatabase(folder);
  onTestFinished(close);
  const cfg = { ...from.cfg };
  await recordSuccessor({ ...from, db, cfg }, { series: code });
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

async function comesBack(old: BillVenue, to: BillVenue, withoutPaper = false) {
  const source = old.cfg.nodeId;
  const originals = await inTx(old, (tx) => returns.readReturnedOriginals(tx, source));
  if (withoutPaper) for (const row of originals.sales) delete row.paper;
  for (const batch of returns.makeReturnedBatches(originals))
    expect(
      await inTx(to, (tx) => returns.receiveReturnedOriginals(tx, source, batch, new Date())),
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
  return (await alerts(now)).map(({ params }) => [params.invoice, params.amount].join(" "));
}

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
  expect(await raised(second, third)).toEqual(how === "once" ? [`${invoice} ${amount}`] : []);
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

it("alerts on a deposit's money given back once, not on an equal refund of it", async () => {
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
  expect(await raised(venue, third)).toEqual([]);
  expect(await raised(second, third)).toEqual(["A/2 2.00"]);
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
  expect(await raised(venue, await takeOver(venue, "N"))).toEqual(["A/1 5.00"]);
});

it("names the money given back, not the larger amount asked for", async () => {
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
  expect(await raised(venue, spare)).toEqual(["A/1 3.00"]);
});

it("says once that two boxes corrected an invoice for one refund, until a person marks it handled", async () => {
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
  const handle = async (amount: string) => {
    const open = await alerts(last);
    const params = { invoice: "F/1", amount, receipt: false, orderId: expect.any(String) };
    expect(open).toMatchObject([{ code: "bill.corrected_twice", severity: "error", params }]);
    const mark = { id: open[0]!.id, personId: last.adminId, handledAt: new Date() };
    await inTx(last, (tx) => markIncidentHandled(tx, mark));
  };
  await comesBack(oldest, last);
  expect(await alerts(last)).toEqual([]);
  await comesBack(venue, last);
  await handle("5.00");
  await comesBack(venue, last);
  expect(await alerts(last)).toEqual([]);
  await comesBack(spare, last);
  await handle("4.00");
  const later = await takeOver(last, "P");
  for (const old of [oldest, venue, spare, last]) await comesBack(old, later);
  expect(await alerts(later)).toEqual([]);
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
