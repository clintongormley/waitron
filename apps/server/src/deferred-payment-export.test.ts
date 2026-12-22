import { randomUUID } from "node:crypto";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { unzipSync } from "fflate";
import { row, sheetNamed, worksheetRows } from "./testing/xlsx-rows.js";
import { describe, expect, it, onTestFinished } from "vitest";
import { sales, withTransaction } from "@waitron/db";
import { hashPin, startManagementSession } from "@waitron/identity";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { receiptLabelsFor } from "@waitron/country-packs";
import { saveBankAccount } from "@waitron/provisioning";
import { saleId as brandSaleId } from "@waitron/shared";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { readOrderRevision } from "./working-order-context.js";
import { setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { adminTillCookie, payPart } from "./testing/full-invoice-give-back.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { credit } from "./testing/order-venue.js";
import {
  RECIPIENT,
  clockAt,
  deferredCloseVenue,
  type DeferredCloseKit,
} from "./testing/deferred-close-fixture.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import { mountReportApi } from "./report-api.js";
import { DEFERRED_PAYMENT_EXPORT_WORDS } from "./i18n/deferred-payment-export.js";
import { deferredPaymentsSheet, listDeferredPaymentInvoices } from "./deferred-payment-export.js";
import { reissue } from "./testing/reissued-receipt.js";
import { movedDeferredInvoice } from "./testing/moved-deferred-invoice.js";
import { correctCustomer } from "./testing/customer-fix.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { printedLines } from "./testing/decode-ticket.js";
import { layOutSaleReceipt } from "./receipt-print.js";
import "./errors.js";

const labels = receiptLabelsFor("es-ES");
let t: DeferredCloseKit;
let managerCookie = "";

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    t = await deferredCloseVenue(db);
    managerCookie = await withTransaction(db, async (tx) => {
      const [person] = await seedPersons(tx, {
        displayName: "The manager",
        pinHash: hashPin("1234"),
        role: "manager",
      });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: person!.id,
      });
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
  },
});

const HOUR = 3_600_000;
const days: { issued?: string; closedLater?: string; closedNow?: string } = {};
let laterBill = "";

function list(from: string, to: string) {
  return inTx(t.venue, (tx) => listDeferredPaymentInvoices(tx, { from, to }));
}

function numberOf(id: string): string {
  return t.venue.db.all<{ number: string }>(
    sql`select sr.code || '/' || s.invoice_number as number from sales s
      join invoice_series sr on sr.id = s.series_id where s.id = ${id}`,
  )[0]!.number;
}

function closedDay(billId: string): string {
  const [row] = t.venue.db.all<{ day: string }>(
    sql`select business_day as day from deferred_closures where working_order_id = ${billId}`,
  );
  return row!.day;
}

describe("listDeferredPaymentInvoices", () => {
  it("filters by the day the bill was closed, not the day it was issued", async () => {
    laterBill = await t.counterOrder("placed", true);
    // 30 hours ahead, so the close lands on a later business day even before the 05:00 cutover.
    await t.close(
      await t.requestFor(laterBill, "18.00", null),
      t.depsWith({ clock: clockAt(Date.now() + 30 * HOUR) }),
    );
    const [sale] = t.venue.db.all<{ at: string; offset: number }>(
      sql`select issued_at as at, issued_offset_minutes as offset from sales where working_order_id = ${laterBill}`,
    );
    days.issued = new Date(Date.parse(sale!.at) + sale!.offset * 60_000).toISOString().slice(0, 10);
    days.closedLater = closedDay(laterBill);
    expect(days.closedLater > days.issued).toBe(true);

    expect(await list(days.closedLater, days.closedLater)).toEqual([
      {
        invoiceNumber: "A/1",
        invoiceType: "F2",
        issueDate: days.issued,
        closedOn: days.closedLater,
        recipientName: null,
        recipientTaxId: null,
        base: "16.36",
        vat: "1.64",
        total: "18.00",
        correctedBy: [],
        correctionsTotal: "0.00",
        replacedBy: null,
        reissuedAs: null,
        owed: "18.00",
      },
    ]);
    expect(await list(days.issued, days.issued)).toEqual([]);
  });

  it("names a full invoice's customer", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
    days.closedNow = closedDay(party.tabId);

    expect(await list(days.closedNow, days.closedNow)).toEqual([
      expect.objectContaining({
        invoiceType: "F1",
        recipientName: RECIPIENT.legalName,
        recipientTaxId: RECIPIENT.taxId,
        total: "12.00",
      }),
    ]);
  });

  it("names and totals a later credit without netting it off the invoice", async () => {
    await credit(t.venue, laterBill, "1.00", "-1.10");

    expect(await list(days.closedLater!, days.closedLater!)).toEqual([
      expect.objectContaining({
        invoiceNumber: "A/1",
        base: "16.36",
        vat: "1.64",
        total: "18.00",
        correctedBy: ["R/1"],
        correctionsTotal: "-1.10",
      }),
    ]);
  });

  it("orders the rows by the day each bill was closed", async () => {
    const rows = await list(days.closedNow!, days.closedLater!);

    expect(rows.map((row) => [row.invoiceType, row.closedOn])).toEqual([
      ["F1", days.closedNow],
      ["F2", days.closedLater],
    ]);
  });

  it("dates the invoice by the venue's local day, not the UTC one", async () => {
    const year = new Date(Math.max(Date.now(), t.latestRecordMs())).getUTCFullYear() + 1;
    const clock = t.venue.clock;
    t.venue.clock = clockAt(Date.parse(`${year}-01-01T23:30:00.000Z`));
    let bill: string;
    try {
      bill = await t.counterOrder("placed", true);
      await t.close(await t.requestFor(bill, "18.00", null));
    } finally {
      t.venue.clock = clock;
    }
    const [sale] = t.venue.db.all<{ at: string; offset: number }>(
      sql`select issued_at as at, issued_offset_minutes as offset from sales where working_order_id = ${bill}`,
    );
    expect(sale).toEqual({ at: `${year}-01-01T23:30:00.000Z`, offset: 60 });

    expect(await list(`${year}-01-01`, `${year}-01-02`)).toEqual([
      expect.objectContaining({ issueDate: `${year}-01-02`, closedOn: `${year}-01-01` }),
    ]);
    const sheet = await deferredSheet(await accountantDownload(`${year}-01-01`));
    expect(row(sheet, 3).slice(2, 4)).toEqual([`${year}-01-02`, `${year}-01-01`]);
    expect(row(sheet, 4)).toEqual([]);
  });
  it("names a replaced invoice's replacement apart, and totals only the corrections of the two", async () => {
    const bill = await t.counterOrder("placed", true);
    await t.close(await t.requestFor(bill, "18.00", null));
    const [sale] = t.venue.db.all<{ id: string }>(
      sql`select id from sales where working_order_id = ${bill}`,
    );
    const replacement = await inTx(t.venue, (tx) =>
      insertCorrective(tx, sale!.id, { replaces: true }),
    );
    const refund = await inTx(t.venue, (tx) =>
      insertCorrective(tx, replacement, { total: "-1.21" }),
    );

    const day = closedDay(bill);
    expect(
      (await list(day, day)).find((row) => row.invoiceNumber === numberOf(sale!.id)),
    ).toMatchObject({
      total: "18.00",
      correctedBy: [numberOf(refund)],
      correctionsTotal: "-1.21",
      replacedBy: numberOf(replacement),
    });
    const sheet = await deferredSheet(await accountantDownload(day));
    const original = worksheetRows(sheet).find(([number]) => number === numberOf(sale!.id));
    expect(original?.slice(9)).toEqual([
      numberOf(refund),
      "-1.21",
      numberOf(replacement),
      "",
      "18.00",
    ]);
  });

  it("keeps a receipt made a full invoice as it was, naming the full invoice and then its replacement", async () => {
    const bill = await t.counterOrder("placed", true);
    await t.close(await t.requestFor(bill, "18.00", null));
    const [sale] = t.venue.db.all<{ id: string }>(
      sql`select id from sales where working_order_id = ${bill}`,
    );
    const swap = await reissue(t.venue, brandSaleId(sale!.id));
    const day = closedDay(bill);
    const receiptRow = async () =>
      (await list(day, day)).find((row) => row.invoiceNumber === numberOf(sale!.id));

    const [issued] = t.venue.db.all<{ at: string; offset: number }>(
      sql`select issued_at as at, issued_offset_minutes as offset from sales where id = ${sale!.id}`,
    );
    expect(await receiptRow()).toEqual({
      invoiceNumber: numberOf(sale!.id),
      invoiceType: "F2",
      issueDate: new Date(Date.parse(issued!.at) + issued!.offset * 60_000)
        .toISOString()
        .slice(0, 10),
      closedOn: day,
      recipientName: null,
      recipientTaxId: null,
      base: "16.36",
      vat: "1.64",
      total: "18.00",
      correctedBy: [],
      correctionsTotal: "0.00",
      replacedBy: null,
      reissuedAs: numberOf(swap.invoiceSaleId),
      owed: "18.00",
    });
    const numbers = (await list(day, day)).map((row) => row.invoiceNumber);
    expect(numbers).not.toContain(numberOf(swap.creditSaleId));
    expect(numbers).not.toContain(numberOf(swap.invoiceSaleId));
    const sheet = await deferredSheet(await accountantDownload(day));
    const { replacedBy, reissuedAs, owed } = DEFERRED_PAYMENT_EXPORT_WORDS.es;
    expect(row(sheet, 2).slice(11)).toEqual([replacedBy, reissuedAs, owed]);
    expect(deferredPaymentsSheet([], "en").rows[1]!.slice(11)).toEqual([
      "Replaced by",
      "Invoiced again as",
      "Owed (EUR)",
    ]);
    expect(deferredPaymentsSheet([], "es").rows[1]!.slice(11)).toEqual([
      "Sustituida por",
      "Emitida de nuevo como",
      "Pendiente (EUR)",
    ]);
    expect(
      worksheetRows(sheet)
        .find(([number]) => number === numberOf(sale!.id))
        ?.slice(11),
    ).toEqual(["", numberOf(swap.invoiceSaleId), "18.00"]);

    const replacement = await inTx(t.venue, (tx) =>
      insertCorrective(tx, swap.invoiceSaleId, { replaces: true }),
    );
    await inTx(t.venue, (tx) =>
      saveBankAccount(tx, {
        expected: { iban: "", bankName: "" },
        iban: "ES9121000418450200051332",
        bankName: "",
        personId: t.venue.operatorId,
      }),
    );
    expect((await receiptRow())?.reissuedAs).toBe(numberOf(replacement));
    const roll = await inTx(t.venue, async (tx) =>
      printedLines(
        await layOutSaleReceipt(
          t.venue.backend,
          tx,
          t.venue.cfg,
          replacement,
          false,
          {
            paperWidth: "80mm",
            resolution: "180dpi",
          },
          null,
        ),
      ),
    );
    expect(roll.join(" ").replace(/\s+/g, " ")).toContain(
      labels.transferInstruction.replace("{number}", numberOf(replacement)),
    );
  });

  it.each(["ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
    "names the deferred payments sheet and its columns in %s",
    (language) => {
      const { sheet, note, ...columns } = DEFERRED_PAYMENT_EXPORT_WORDS[language];
      const { name, rows } = deferredPaymentsSheet([], language);
      expect(name).toBe(sheet);
      expect(name).not.toBe(DEFERRED_PAYMENT_EXPORT_WORDS.es.sheet);
      expect(rows).toEqual([[note], Object.values(columns)]);
      expect(rows[1]).toHaveLength(14);
    },
  );

  it("names a full invoice's customer as the till's Change customer last left them", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
    const [sale] = t.venue.db.all<{ id: string }>(
      sql`select id from sales where working_order_id = ${party.tabId}`,
    );
    const cookie = await inTx(t.venue, (tx) => adminTillCookie(tx, t.venue));
    const changed = await send(
      t.venue.app,
      cookie,
      "POST",
      `/api/transactions/${sale!.id}/customer-change`,
      {
        submissionId: randomUUID(),
        recipient: { ...RECIPIENT, legalName: "Quayside Provisions SL" },
      },
    );
    expect(changed.status, JSON.stringify(changed.json)).toBe(200);
    const day = closedDay(party.tabId);

    expect(
      (await list(day, day)).find((row) => row.invoiceNumber === numberOf(sale!.id)),
    ).toMatchObject({
      recipientName: "Quayside Provisions SL",
      recipientTaxId: RECIPIENT.taxId,
      total: "12.00",
    });
  });

  it("keeps a full invoice whose customer's details were corrected before it was deferred under its own number, naming the corrected customer and the correction under Corrected by", async () => {
    const party = await seatedWith(t.venue, "House salad");
    await setOrderInvoiceChoice(t.venue.db, t.venue.backend, t.venue.cfg, party.tabId, {
      revision: await inTx(t.venue, (tx) => readOrderRevision(tx, party.tabId)),
      invoiceType: "F1",
      recipient: RECIPIENT,
    });
    await issueOrderInvoice(
      {
        db: t.venue.db,
        backend: t.venue.backend,
        clock: t.venue.clock,
        admission: testTradingAdmission(),
      },
      t.venue.cfg,
      party.tabId,
      t.venue.operatorId,
    );
    const [sale] = t.venue.db.all<{ id: string }>(
      sql`select id from sales where working_order_id = ${party.tabId}`,
    );
    const correction = await correctCustomer(
      t.venue,
      sale!.id,
      { taxId: RECIPIENT.taxId, legalName: "Quayside Provisions SL", countryCode: "ES" },
      RECIPIENT.address,
    );
    await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
    const day = closedDay(party.tabId);

    expect(
      (await list(day, day)).find((row) => row.invoiceNumber === numberOf(sale!.id)),
    ).toMatchObject({
      recipientName: "Quayside Provisions SL",
      recipientTaxId: RECIPIENT.taxId,
      total: "12.00",
      correctedBy: [numberOf(correction)],
      correctionsTotal: "0.00",
      replacedBy: null,
      reissuedAs: null,
    });
  });

  it("keeps a full invoice moved to another customer standing, its credit left out, naming the new invoice as Invoiced again as", async () => {
    const moved = await movedDeferredInvoice(t);
    const day = closedDay(moved.billId);
    const number = numberOf(moved.originalSaleId);

    expect((await list(day, day)).find((row) => row.invoiceNumber === number)).toMatchObject({
      recipientName: RECIPIENT.legalName,
      total: "12.00",
      correctedBy: [],
      correctionsTotal: "0.00",
      reissuedAs: numberOf(moved.invoiceSaleId),
    });
    const numbers = (await list(day, day)).map((row) => row.invoiceNumber);
    expect(numbers).not.toContain(numberOf(moved.creditSaleId));
    expect(numbers).not.toContain(numberOf(moved.invoiceSaleId));
    const sheet = await deferredSheet(await accountantDownload(day));
    expect(
      worksheetRows(sheet)
        .find(([cell]) => cell === number)
        ?.slice(8),
    ).toEqual(["12.00", "", "0.00", "", numberOf(moved.invoiceSaleId), "12.00"]);
  });

  it("counts a refund of a moved invoice's new invoice on the moved invoice's row", async () => {
    const moved = await movedDeferredInvoice(t);
    const refund = await inTx(t.venue, (tx) =>
      insertCorrective(tx, moved.invoiceSaleId, { total: "-1.21" }),
    );
    const day = closedDay(moved.billId);
    const number = numberOf(moved.originalSaleId);

    expect((await list(day, day)).find((row) => row.invoiceNumber === number)).toMatchObject({
      total: "12.00",
      correctedBy: [numberOf(refund)],
      correctionsTotal: "-1.21",
      reissuedAs: numberOf(moved.invoiceSaleId),
    });
    const sheet = await deferredSheet(await accountantDownload(day));
    expect(
      worksheetRows(sheet)
        .find(([cell]) => cell === number)
        ?.slice(8),
    ).toEqual(["12.00", numberOf(refund), "-1.21", "", numberOf(moved.invoiceSaleId), "12.00"]);
  });

  it("gives a bill deferred after a tipped card part payment the deferred line's amount as owed, its tip left out", async () => {
    await setTipsForTest(t.venue.db, true);
    onTestFinished(() => setTipsForTest(t.venue.db, false));
    const party = await seatedWith(t.venue, "House salad");
    await payPart(t.venue, party.tabId, { reader: "5.00" }, { addedTip: "1.00", tip: "1.00" });
    await t.close(await t.requestFor(party.tabId, "12.00", party.partyId));
    const day = closedDay(party.tabId);
    const [sale] = await inTx(t.venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, party.tabId)),
    );
    const number = numberOf(sale!.id);

    expect((await list(day, day)).find((row) => row.invoiceNumber === number)).toMatchObject({
      total: "12.00",
      owed: "7.00",
    });
    const sheet = await deferredSheet(await accountantDownload(day));
    expect(
      worksheetRows(sheet)
        .find(([cell]) => cell === number)
        ?.slice(8),
    ).toEqual(["12.00", "", "0.00", "", "", "7.00"]);
  });
});

function accountantDownload(from: string, to = from) {
  const app = new Hono();
  mountReportApi(
    app,
    { db: t.venue.db, cfg: { nodeId: t.venue.cfg.nodeId }, venueLocale: "es-ES" },
    () => {},
  );
  return app.request(`/management-api/reports/accountant-export?from=${from}&to=${to}`, {
    method: "POST",
    headers: { cookie: managerCookie },
  });
}

async function deferredSheet(response: Response) {
  expect(response.status).toBe(200);
  const sheet = sheetNamed(
    unzipSync(new Uint8Array(await response.arrayBuffer())),
    DEFERRED_PAYMENT_EXPORT_WORDS.es.sheet,
  );
  expect(sheet).toBeDefined();
  return sheet!;
}

it("uses the complete range and keeps full invoice customer details", async () => {
  const sheet = await deferredSheet(await accountantDownload(days.closedNow!, days.closedLater!));
  const rows = worksheetRows(sheet);
  const full = rows.find((cells) => cells[1] === "F1");
  expect(full?.slice(3, 6)).toEqual([days.closedNow, RECIPIENT.legalName, RECIPIENT.taxId]);
  const ticket = rows.find(([number]) => number === "A/1");
  expect(ticket?.slice(1, 6)).toEqual(["F2", days.issued, days.closedLater, "", ""]);
});

it("includes signed credit amounts as numbers in the accountant attachment", async () => {
  const day = days.closedLater!;
  const response = await accountantDownload(day);
  expect(response.status).toBe(200);
  expect(response.headers.get("content-disposition")).toBe(
    `attachment; filename="accountant-${day}-${day}.xlsx"`,
  );
  const sheet = await deferredSheet(response);
  expect(row(sheet, 3)).toEqual([
    "A/1",
    "F2",
    days.issued,
    day,
    "",
    "",
    "16.36",
    "1.64",
    "18.00",
    "R/1",
    "-1.10",
    "",
    "",
    "18.00",
  ]);
  expect(sheet).toContain('<c r="K3" t="n" s="1"><v>-1.10</v></c>');
  expect(row(sheet, 4)).toEqual([]);
});
