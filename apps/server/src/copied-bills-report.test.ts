import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { formatInvoiceNumber } from "@waitron/core";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedNode } from "@waitron/db/testing/seed.js";
import { invoiceSeries, saleSettlements, sales } from "@waitron/db";
import { readBillEditState } from "./bill-editing.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { answerCopiedBill } from "./copied-bill-answer.js";
import { closeBillsSoldOnOldBox } from "./copied-bill-return.js";
import { worksheetText } from "./testing/xlsx-rows.js";
import { renderCopiedBillsWorkbook } from "./copied-bills-workbook.js";
import { readCopiedBills } from "./copied-bills-report.js";
import {
  cashPayment,
  takeCashContribution,
  inTx,
  provisionBillVenue,
  send,
  tabWith,
  torteByReaderBody,
  type BillVenue,
} from "./testing/bill-venue.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { seedReturnedSale } from "./testing/returned-sale.js";
import { fireAll, serveLine } from "./testing/serve-line.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { jobOrigin } from "@waitron/shared";
import "./errors.js";

let venue: BillVenue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db);
  },
});

function deps() {
  return {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: venue.clock,
  };
}

function mark(marking: "emergency_switch" | "restore" = "emergency_switch") {
  return inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, marking));
}

/** A party bill of `dishes`, sent to the kitchen, served when `served`, printed when `printed`. */
async function sentBill(dishes = ["Seafood rice"], printed = false, served = false) {
  const billId = await tabWith(venue, ...dishes);
  await inTx(venue, (tx) => fireAll(tx, venue.cfg, billId));
  for (let lineNo = 1; served && lineNo <= dishes.length; lineNo++)
    await inTx(venue, (tx) => serveLine(tx, venue.cfg, billId, lineNo));
  if (printed) await printOrderForTest(deps(), venue.cfg, billId, venue.operatorId);
  return billId;
}

/** The old box's sale for `billId`, invoice `OLD-<billId>/1`, linked to it, settled unless
 * `settled` is false; its figures copy a printed bill of a Seafood rice. */
async function returned(
  billId: string,
  opts: Pick<Parameters<typeof seedReturnedSale>[1], "settled" | "vatBreakdown" | "method"> = {},
) {
  const template = await tabWith(venue, "Seafood rice");
  await printOrderForTest(deps(), venue.cfg, template, venue.operatorId);
  const templateSaleId = saleOf(template).id;
  return inTx(venue, async (tx) =>
    seedReturnedSale(tx, { billId, nodeId: await seedNode(tx), templateSaleId, ...opts }),
  );
}

async function answer(
  billId: string,
  choice: { answer: "normal" } | { answer: "paid_on_old_box"; oldInvoiceNumber: string | null },
) {
  const [{ revision }] = venue.db.all<{ revision: number }>(
    sql`select revision from working_orders where id = ${billId}`,
  ) as [{ revision: number }];
  await inTx(venue, async (tx) =>
    answerCopiedBill(
      tx,
      deps(),
      venue.cfg,
      billId,
      { expectedRevision: revision, expectedEdit: await readBillEditState(tx, billId), ...choice },
      venue.operatorId,
    ),
  );
}

/** The bill's sale, or the sale `saleId`, with its formatted number. */
function saleOf(billId: string | null, saleId?: string) {
  const [row] = venue.db.all<{ id: string; total: number; code: string; number: number }>(
    sql`select s.id as id, s.total as total, sr.code as code, s.invoice_number as number
      from sales s join invoice_series sr on sr.id = s.series_id
      where s.working_order_id = ${billId} or s.id = ${saleId ?? null}`,
  );
  return { ...row!, invoice: formatInvoiceNumber(row!.code, row!.number) };
}

/** The sale's tender and settlement, as a payment taken for it on the old box. */
function settle(sale: { id: string; total: number }) {
  return inTx(venue, async (tx) => {
    await tx.execute(sql`insert into tenders (id, sale_id, method, amount, settled_at)
      values (${randomUUID()}, ${sale.id}, 'cash', ${sale.total}, ${new Date().toISOString()})`);
    await tx
      .insert(saleSettlements)
      .values({ saleId: sale.id, settledAt: new Date().toISOString() });
  });
}

/** A corrective of the sale taking `cents` off, invoice 1 of a series of its own; its number. */
function correct(saleId: string, cents: number) {
  return inTx(venue, async (tx) => {
    const [sale] = await tx.select().from(sales).where(eq(sales.id, saleId));
    const code = `R-${randomUUID()}`;
    const [series] = await tx
      .insert(invoiceSeries)
      .values({ nodeId: sale!.nodeId, code })
      .returning({ id: invoiceSeries.id });
    await tx.insert(sales).values({
      ...sale!,
      id: randomUUID(),
      seriesId: series!.id,
      invoiceNumber: 1,
      correctsSaleId: saleId,
      correctionReason: "article_80",
      total: -cents,
    });
    return formatInvoiceNumber(code, 1);
  });
}

function read(nodeId: string = venue.cfg.nodeId) {
  return inTx(venue, (tx) => readCopiedBills(tx, nodeId));
}

/** The rows for `billId`, expected to be exactly one. */
async function rowOf(billId: string, nodeId?: string) {
  const rows = (await read(nodeId)).filter((row) => row.billId === billId);
  expect(rows).toHaveLength(1);
  return rows[0]!;
}

// First in the file: the database is shared, and every later case marks bills.
it("lists nothing when no bill was ever marked", async () => {
  const billId = await sentBill();
  expect((await cashPayment(venue, venue.cookie, billId, "100.00")).status).toBe(200);

  expect(await read()).toEqual([]);
});

it("a bill still asking, then its old invoice arrives", async () => {
  const billId = await tabWith(venue, "Seafood rice", TORTE);
  await mark();

  expect(await rowOf(billId)).toMatchObject({
    ending: "not_answered",
    markedBy: "emergency_switch",
    counter: false,
    total: "53.00",
    answer: null,
    invoices: [],
    oldInvoice: null,
    twoInvoices: null,
  });
  expect((await rowOf(billId)).tables).toHaveLength(1);

  await returned(billId);

  expect(await rowOf(billId)).toMatchObject({
    ending: "not_answered",
    oldInvoice: { number: `OLD-${billId}/1`, source: "returned", paid: true },
    twoInvoices: null,
  });
});

it("a bill closed as paid on the old box with a typed number, then its invoice arrives", async () => {
  const billId = await sentBill();
  await mark();
  await answer(billId, { answer: "paid_on_old_box", oldInvoiceNumber: "T1-000415" });

  expect(await rowOf(billId)).toMatchObject({
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", by: "Anna", typedNumber: "T1-000415" },
    invoices: [],
    oldInvoice: { number: "T1-000415", source: "typed", paid: null },
    twoInvoices: null,
  });

  await returned(billId);

  expect(await rowOf(billId)).toMatchObject({
    ending: "paid_on_old_box",
    answer: { typedNumber: "T1-000415" },
    oldInvoice: { number: `OLD-${billId}/1`, source: "returned", paid: true },
  });
});

it("a printed bill closed as paid on the old box, then its receipt paid", async () => {
  const billId = await sentBill(["Seafood rice"], true);
  const receipt = saleOf(billId);
  await mark();
  await answer(billId, { answer: "paid_on_old_box", oldInvoiceNumber: null });

  expect(await rowOf(billId)).toMatchObject({
    ending: "paid_on_old_box",
    invoices: [],
    oldInvoice: { number: receipt.invoice, source: "printed", paid: false },
  });

  await settle(receipt);

  expect(await rowOf(billId)).toMatchObject({
    oldInvoice: { source: "printed", paid: true },
    twoInvoices: null,
  });
});

it("a bill closed by itself", async () => {
  const billId = await sentBill();
  await mark();
  const old = await returned(billId);
  const cfg = { ...venue.cfg, origin: jobOrigin("handover_return") };
  await inTx(venue, (tx) => closeBillsSoldOnOldBox(tx, cfg, [billId], () => {}));
  const corrective = await correct(old, 500);

  expect(await rowOf(billId)).toMatchObject({
    ending: "sold_on_old_box",
    answer: { kind: "sold_on_old_box", by: null, typedNumber: null },
    invoices: [],
    oldInvoice: {
      number: `OLD-${billId}/1`,
      source: "returned",
      paid: true,
      correctives: [corrective],
    },
  });

  // Credited down to nothing after it was paid.
  const rest = await correct(old, saleOf(null, old).total - 500);

  expect((await rowOf(billId)).oldInvoice).toMatchObject({
    paid: false,
    correctives: [corrective, rest],
  });
});

it("includes the separately receipted advance in the copied bill total", async () => {
  const billId = await sentBill();
  await takeCashContribution(venue, billId, "7.00", true);
  await mark();
  await answer(billId, { answer: "normal" });
  expect((await cashPayment(venue, venue.cookie, billId, "28.00")).status).toBe(200);
  const row = await rowOf(billId);
  expect(row.total).toBe("35.00");
  const workbook = await renderCopiedBillsWorkbook([row], "en", "Europe/Madrid");
  expect(worksheetText(workbook)).toMatch(/<c r="E2" t="n"[^>]*><v>35\.00<\/v>/);
});

it("a bill treated as normal and paid here, then the old box's receipt arrives, then is paid", async () => {
  const billId = await sentBill();
  await mark();
  await answer(billId, { answer: "normal" });
  expect((await cashPayment(venue, venue.cookie, billId, "100.00")).status).toBe(200);
  const { invoice } = saleOf(billId);

  expect(await rowOf(billId)).toMatchObject({
    ending: "paid",
    answer: { kind: "normal", by: "Anna", typedNumber: null },
    invoices: [{ number: invoice, correctives: [] }],
    oldInvoice: null,
    twoInvoices: null,
  });

  const old = await returned(billId, {
    settled: false,
    vatBreakdown: [
      { rate: "10.00", base: "25.00", tax: "2.50" },
      { rate: "21.00", base: "9.76", tax: "2.05" },
    ],
  });

  expect(await rowOf(billId)).toMatchObject({
    invoices: [{ number: invoice }],
    oldInvoice: { source: "returned", paid: false },
    twoInvoices: null,
  });

  // Waitron records no money arriving for a deferred payment, so it never reads as paid.
  await returned(billId, { method: "deferred" });

  expect(await rowOf(billId)).toMatchObject({
    oldInvoice: { source: "returned", paid: false },
    twoInvoices: null,
  });

  await settle(saleOf(null, old));

  expect(await rowOf(billId)).toMatchObject({
    ending: "paid",
    oldInvoice: { source: "returned", paid: true },
    twoInvoices: { vatOld: "4.55" },
  });

  // A newer unpaid invoice for the bill does not hide the paid one.
  await returned(billId, { settled: false });

  expect(await rowOf(billId)).toMatchObject({
    oldInvoice: { source: "returned", paid: true },
    twoInvoices: { vatOld: "4.55" },
  });
});

it("a printed bill paid in part through Pay for items lists the reopened and split-off invoices of this box", async () => {
  const billId = await sentBill(["Seafood rice", TORTE], true, true);
  const receipt = saleOf(billId).invoice;
  await mark();
  await answer(billId, { answer: "normal" });
  const body = { ...(await torteByReaderBody(venue, billId)), entry: undefined, method: "cash" };
  const path = `/api/working-orders/${billId}/item-payments`;
  const paid = await send(venue.app, venue.cookie, "POST", path, { ...body, tendered: "18.00" });
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const splitOff = saleOf(paid.json.billId as string).invoice;
  // Read as a box that issued neither invoice, the receipt is the old box's invoice; crediting it
  // settled it with no money taken.
  const otherBox = randomUUID();
  const asOther = await rowOf(billId, otherBox);
  expect(asOther).toMatchObject({
    invoices: [],
    oldInvoice: {
      number: receipt,
      source: "printed",
      paid: false,
      correctives: [expect.any(String)],
    },
    twoInvoices: null,
  });

  await returned(billId, { vatBreakdown: [{ rate: "10.00", base: "48.18", tax: "4.82" }] });

  const row = await rowOf(billId);
  expect(row.invoices).toMatchObject([
    { number: receipt, correctives: asOther.oldInvoice!.correctives },
    { number: splitOff, correctives: [] },
  ]);
  expect(row.twoInvoices).toEqual({ vatOld: "4.82" });

  expect(await rowOf(billId, otherBox)).toMatchObject({
    invoices: [],
    oldInvoice: { number: `OLD-${billId}/1`, source: "returned", paid: true, correctives: [] },
    twoInvoices: null,
  });
});

it("a bill marked twice", async () => {
  const billId = await sentBill();
  await mark();
  await answer(billId, { answer: "normal" });
  await mark();

  expect(await rowOf(billId)).toMatchObject({
    ending: "not_answered",
    answer: { kind: "normal" },
  });

  await answer(billId, { answer: "paid_on_old_box", oldInvoiceNumber: null });

  expect(await rowOf(billId)).toMatchObject({
    ending: "paid_on_old_box",
    answer: { kind: "paid_on_old_box", typedNumber: null },
    oldInvoice: { number: null, source: "typed", paid: null },
  });
});

it("an empty bill closed as paid on the old box is listed", async () => {
  const billId = await tabWith(venue);
  await mark();
  await answer(billId, { answer: "paid_on_old_box", oldInvoiceNumber: null });

  expect(await rowOf(billId)).toMatchObject({ ending: "paid_on_old_box", total: "0.00" });
});

it("bills only a restore marked, newest opened first", async () => {
  const first = await tabWith(venue, TORTE);
  const second = await tabWith(venue, TORTE);
  await mark("restore");

  const rows = (await read()).filter(({ billId }) => [first, second].includes(billId));
  expect(rows).toMatchObject([
    { billId: second, markedBy: "restore", ending: "not_answered" },
    { billId: first, markedBy: "restore" },
  ]);
});
