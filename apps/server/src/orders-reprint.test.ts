import { TORTE } from "./testing/venue-dessert.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, inArray, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  drawerOpens,
  invoiceDeliveries,
  invoiceSeries,
  kitchenPrintJobs,
  printJobs,
  printers,
  receiptReprints,
  sales,
  taxpayer,
} from "@waitron/db";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { createPrinter } from "@waitron/printing";
import type { FiscalBackend } from "@waitron/fiscal";
import { previewCorrectionAmounts } from "@waitron/core";
import { seedReceiptCorrectionByDifferences } from "@waitron/core/test/seeded-corrections.js";
import {
  decimal,
  negateDecimal,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
  type SaleId,
} from "@waitron/shared";
import { AS_ADMITTED } from "./invoice-correction-legs.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { adminSessionOf } from "./testing/invoice-correction.js";
import {
  closeReopening,
  printed,
  printReopened,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import { addDish } from "./testing/added-dish.js";
import { chooseFullInvoice } from "./testing/full-invoice-give-back.js";
import { issueOrderInvoice } from "./testing/issue-order.js";

import { decodeTicket } from "./testing/decode-ticket.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { DEV_DEVICE_HEADER, DEVICE_COOKIE } from "./device-session.js";
import { mountOrdersApi } from "./orders-api.js";
import { deletePrinter } from "./printer-delete.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import {
  billlessSale,
  collect,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  voidInvoice,
  type OrderVenue,
} from "./testing/order-venue.js";

let venue: OrderVenue;

/** Sets the party's count through the till's route. */
async function guestsOf(partyId: string, guestCount: number): Promise<void> {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  const answer = await send(venue.app, venue.cookie, "PUT", `/api/parties/${partyId}/guests`, {
    expectedPartyRevision: row!.revision,
    guestCount,
  });
  if (answer.status !== 200) throw new Error(`guestsOf: the route answered ${answer.status}`);
}

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
  },
});

const post = (cookie: string, billId: string, printerId?: string) =>
  send(
    venue.orders,
    cookie,
    "POST",
    `/management-api/orders/${billId}/reprint`,
    printerId === undefined ? {} : { printerId },
  );

async function counts() {
  const [jobs, opens, saleRows, fiscalRows, settlements, tenders, reprints] = await Promise.all([
    venue.db.all<{ n: number }>(sql`select count(*) as n from print_jobs`),
    venue.db.all<{ n: number }>(sql`select count(*) as n from drawer_opens`),
    venue.db.all<{ n: number }>(sql`select count(*) as n from sales`),
    venue.db.all<{ n: number }>(sql`select count(*) as n from verifactu_records`),
    venue.db.all<{ n: number }>(sql`select count(*) as n from sale_settlements`),
    venue.db.all<{ n: number }>(sql`select count(*) as n from tenders`),
    venue.db.all<{ n: number }>(sql`select count(*) as n from receipt_reprints`),
  ]);
  return {
    jobs: jobs[0]!.n,
    opens: opens[0]!.n,
    saleRows: saleRows[0]!.n,
    fiscalRows: fiscalRows[0]!.n,
    settlements: settlements[0]!.n,
    tenders: tenders[0]!.n,
    reprints: reprints[0]!.n,
  };
}

describe("dashboard receipt reprint", () => {
  it("does not queue a job or audit row when a copy cannot be built", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    const before = await counts();
    const [taxpayerRow] = await inTx(venue, (tx) => tx.select().from(taxpayer));
    await inTx(venue, (tx) => tx.delete(taxpayer));
    try {
      expect(await post(venue.adminDashboard, billId, venue.printerId)).toMatchObject({
        status: 500,
        json: { code: "server.internal" },
      });
      expect(await counts()).toEqual(before);
    } finally {
      await inTx(venue, (tx) => tx.insert(taxpayer).values(taxpayerRow!));
    }
  });

  it("logs an Orders failure when receipt reconstruction throws, without queuing a copy", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    const backend = Object.create(venue.backend) as FiscalBackend;
    vi.spyOn(backend, "filedReceiptFor").mockRejectedValue(new Error("reconstruction probe"));
    const events: string[] = [];
    const app = new Hono();
    mountOrdersApi(
      app,
      {
        db: venue.db,
        backend,
        cfg: { nodeId: venue.cfg.nodeId },
        tradingContext: venue.cfg,
        invoiceEmailAvailable: () => Promise.resolve(false),
      },
      (_level, event) => events.push(event),
    );
    const before = await counts();
    expect(
      await send(app, venue.adminDashboard, "POST", `/management-api/orders/${billId}/reprint`, {
        printerId: venue.printerId,
      }),
    ).toMatchObject({ status: 500, json: { code: "server.internal" } });
    expect(events).toContain("orders.failed");
    expect(await counts()).toEqual(before);
  });

  it("prints one marked copy on the picked printer without opening a drawer or filing", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, billId, "3.00")).status).toBe(200);
    const [sale] = await inTx(venue, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    const before = await counts();
    const answer = await post(venue.adminDashboard, billId, venue.printerId);
    expect(answer.status).toBe(202);
    const jobId = (answer.json as { jobId: string }).jobId;
    const [job] = await inTx(venue, (tx) =>
      tx.select().from(printJobs).where(eq(printJobs.id, jobId)),
    );
    expect(job).toMatchObject({
      id: jobId,
      printerId: venue.printerId,
      kind: "document",
      saleId: sale!.id,
    });
    expect(decodeTicket(job!.payload)).toContain("DUPLICADO");
    const after = await counts();
    expect(after).toEqual({ ...before, jobs: before.jobs + 1, reprints: before.reprints + 1 });
    const [audit] = await inTx(venue, (tx) =>
      tx.select().from(receiptReprints).where(eq(receiptReprints.printJobId, jobId)),
    );
    expect(audit).toMatchObject({ saleId: sale!.id, printJobId: jobId, personId: venue.adminId });
    const [saleAfter] = await inTx(venue, (tx) =>
      tx.select().from(sales).where(eq(sales.id, sale!.id)),
    );
    expect(saleAfter).toEqual(sale);
    const detail = await send(
      venue.orders,
      venue.adminDashboard,
      "GET",
      `/management-api/orders/${billId}`,
    );
    expect(detail.json).toMatchObject({
      reprints: [{ personName: "Administrator", printerName: "Receipt printer" }],
    });
  });

  it("records who asked for the copy, not for the original, of a receipt listed as not delivered", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, billId, "3.00")).status).toBe(200);
    const saleId = await inTx(venue, async (tx) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
      expect(await recordReceiptUndelivered(tx, sale!.id, venue.operatorId)).toBe(true);
      return sale!.id;
    });
    const press = async () => {
      const answer = await post(venue.adminDashboard, billId, venue.printerId);
      expect(answer.status).toBe(202);
      const { jobId } = answer.json as { jobId: string };
      const [job] = await inTx(venue, (tx) =>
        tx.select().from(printJobs).where(eq(printJobs.id, jobId)),
      );
      const rows = await inTx(venue, (tx) =>
        tx.select().from(receiptReprints).where(eq(receiptReprints.saleId, saleId)),
      );
      return {
        jobId,
        copy: job!.receiptCopy,
        marked: decodeTicket(job!.payload).includes("DUPLICADO"),
        rows: rows.map(({ printJobId, personId }) => ({ printJobId, personId })),
      };
    };
    expect(await press()).toMatchObject({ copy: false, marked: false, rows: [] });
    const second = await press();
    expect(second).toMatchObject({
      copy: true,
      marked: true,
      rows: [{ printJobId: second.jobId, personId: venue.adminId }],
    });
  });

  it("prints the guests stored with the sale on the copy", async () => {
    const party = await seatedWith(venue, "Small beer");
    await guestsOf(party.partyId, 5);
    const billId = party.tabId;
    await placeOrder(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      billId,
      venue.operatorId,
    );
    await issueOrderInvoice(
      { ...venue, admission: testTradingAdmission() },
      venue.cfg,
      billId,
      venue.operatorId,
    );
    expect((await collect(venue, billId, "3.00")).status).toBe(200);
    await guestsOf(party.partyId, 2);
    const answer = await post(venue.adminDashboard, billId, venue.printerId);
    expect(answer.status).toBe(202);
    const jobId = (answer.json as { jobId: string }).jobId;
    const [job] = await inTx(venue, (tx) =>
      tx.select().from(printJobs).where(eq(printJobs.id, jobId)),
    );
    expect(decodeTicket(job!.payload)).toContain("5 comensales · por persona");
  });

  it("prints on a second printer chosen for this copy", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    const printer = await inTx(venue, (tx) =>
      createPrinter(tx, {
        name: "Oficina",
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
        hasCashDrawer: true,
      }),
    );
    const answer = await post(venue.adminDashboard, billId, printer.id);
    expect(answer.status).toBe(202);
    const [job] = await inTx(venue, (tx) =>
      tx
        .select()
        .from(printJobs)
        .where(eq(printJobs.id, (answer.json as { jobId: string }).jobId)),
    );
    expect(job?.printerId).toBe(printer.id);
  });

  it("prints on a printer named in upper case", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    const answer = await post(venue.adminDashboard, billId, venue.printerId.toUpperCase());
    expect(answer.status, JSON.stringify(answer.json)).toBe(202);
    const [job] = await inTx(venue, (tx) =>
      tx
        .select()
        .from(printJobs)
        .where(eq(printJobs.id, (answer.json as { jobId: string }).jobId)),
    );
    expect(job?.printerId).toBe(venue.printerId);
  });

  it("lets a staff dashboard session copy a receipt and a voided invoice", async () => {
    const paid = await placedIssuedBill(venue, "Small beer");
    const voided = await placedIssuedBill(venue, "Small beer");
    await voidInvoice(venue, voided);
    const first = await post(venue.staffDashboard, paid, venue.printerId);
    const second = await post(venue.staffDashboard, voided, venue.printerId);
    expect(first.status).toBe(202);
    expect(second.status).toBe(202);
    const ids = [first, second].map((answer) => (answer.json as { jobId: string }).jobId);
    const owing: boolean[] = [];
    for (const jobId of ids) {
      const [job] = await inTx(venue, (tx) =>
        tx.select().from(printJobs).where(eq(printJobs.id, jobId)),
      );
      expect(job?.kind).toBe("document");
      expect(decodeTicket(job!.payload)).toContain("DUPLICADO");
      owing.push(decodeTicket(job!.payload).includes("Pendiente"));
    }
    expect(owing).toEqual([true, false]);
    const audits = await inTx(venue, (tx) =>
      tx.select().from(receiptReprints).where(eq(receiptReprints.personId, venue.operatorId)),
    );
    expect(audits.map((audit) => audit.printJobId)).toEqual(expect.arrayContaining(ids));
  });

  it("applies the till copy's print-receipt capability to a bound dashboard device", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    const [profile] = await inTx(venue, (tx) =>
      seedDeviceProfiles(tx, {
        name: `No receipt ${randomUUID()}`,
        formFactor: "pos",
        capabilities: [],
      }),
    );
    const device = await enrolDeviceForTest(venue.db, venue.cfg, {
      name: "No receipt",
      profileId: profile!.id,
    });
    const cookie = `${venue.staffDashboard}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
    expect(await post(cookie, billId, venue.printerId)).toMatchObject({
      status: 403,
      json: { code: "device.forbidden_action", params: { action: "reprint" } },
    });
  });

  it("checks a development device header through the same print-receipt gate", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    const [profile] = await inTx(venue, (tx) =>
      seedDeviceProfiles(tx, {
        name: `No copy ${randomUUID()}`,
        formFactor: "pos",
        capabilities: [],
      }),
    );
    const device = await enrolDeviceForTest(venue.db, venue.cfg, {
      name: "No copy",
      profileId: profile!.id,
    });
    const app = new Hono();
    mountOrdersApi(
      app,
      {
        db: venue.db,
        backend: venue.backend,
        cfg: { nodeId: venue.cfg.nodeId },
        tradingContext: venue.cfg,
        devMode: true,
        invoiceEmailAvailable: () => Promise.resolve(false),
      },
      () => {},
    );
    const response = await app.request(`/management-api/orders/${billId}/reprint`, {
      method: "POST",
      headers: {
        cookie: venue.staffDashboard,
        [DEV_DEVICE_HEADER]: device.deviceId,
        "content-type": "application/json",
      },
      body: JSON.stringify({ printerId: venue.printerId }),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { code: "device.forbidden_action", params: { action: "reprint" } },
    });
  });

  it("refuses an office printer for a receipt copy", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    const printerId = await inTx(venue, insertA4Printer);
    const before = await counts();
    expect(await post(venue.adminDashboard, billId, printerId)).toMatchObject({
      status: 400,
      json: { code: "printer.not_found" },
    });
    expect(await counts()).toEqual(before);
  });

  it("prints a copy of a sale with no order, and refuses a bill's sale by its own id", async () => {
    const noBill = await billlessSale(venue);
    const billId = await placedIssuedBill(venue, "Small beer");
    const [billed] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    const before = await counts();

    expect(await post(venue.adminDashboard, billed!.id, venue.printerId)).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
    expect(await counts()).toEqual(before);

    const answer = await post(venue.adminDashboard, noBill, venue.printerId);
    expect(answer.status).toBe(202);
    const [job] = await inTx(venue, (tx) =>
      tx
        .select({ saleId: printJobs.saleId, kind: printJobs.kind, payload: printJobs.payload })
        .from(printJobs)
        .where(eq(printJobs.id, answer.json.jobId as string)),
    );
    expect(job).toMatchObject({ saleId: noBill, kind: "document" });
    const [sale] = await inTx(venue, (tx) =>
      tx
        .select({ code: invoiceSeries.code, number: sales.invoiceNumber })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.id, noBill)),
    );
    expect(decodeTicket(job!.payload)).toContain(`${sale!.code}/${sale!.number}`);
    expect(await counts()).toEqual({
      ...before,
      jobs: before.jobs + 1,
      reprints: before.reprints + 1,
    });
  });

  it("refuses an uninvoiced bill and an inactive printer without writing", async () => {
    const valid = await placedIssuedBill(venue, "Small beer");
    const open = await parked(venue, "Small beer");
    const other = await inTx(venue, (tx) =>
      createPrinter(tx, {
        name: "Inactive",
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
      }),
    );
    await inTx(venue, (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, other.id)),
    );
    const before = await counts();
    expect(await post(venue.adminDashboard, valid, randomUUID())).toMatchObject({
      status: 400,
      json: { code: "printer.not_found" },
    });
    expect(await post(venue.adminDashboard, valid)).toMatchObject({
      status: 400,
      json: { code: "management.request_invalid", params: { field: "printerId" } },
    });
    expect(await post(venue.adminDashboard, randomUUID(), venue.printerId)).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
    expect(await post(venue.adminDashboard, open, venue.printerId)).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found" },
    });
    expect(await post(venue.adminDashboard, valid, other.id)).toMatchObject({
      status: 400,
      json: { code: "printer.not_found" },
    });
    const after = await counts();
    expect(after.jobs).toBe(before.jobs);
    expect(after.reprints).toBe(before.reprints);
  });
});

describe("a receipt copy printed on a printer later deleted", () => {
  const newPrinter = (name: string) =>
    inTx(venue, (tx) =>
      createPrinter(tx, {
        name,
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
        paperWidth: "58mm",
      }),
    );

  it("keeps the old printer's name on the order, refuses it for a new copy, and prints the new copy on the replacement", async () => {
    const billId = await placedIssuedBill(venue, "Small beer");
    expect((await collect(venue, billId, "3.00")).status).toBe(200);
    const old = await newPrinter("Old kitchen");
    const first = await post(venue.adminDashboard, billId, old.id);
    expect(first.status).toBe(202);
    const oldJobId = (first.json as { jobId: string }).jobId;
    await inTx(venue, (tx) =>
      tx
        .update(printJobs)
        .set({ status: "done", deliveredAt: new Date().toISOString() })
        .where(eq(printJobs.id, oldJobId)),
    );
    const history = () =>
      inTx(venue, async (tx) => ({
        oldJob: await tx.select().from(printJobs).where(eq(printJobs.id, oldJobId)),
        drawers: await tx.select().from(drawerOpens),
        kitchenLinks: await tx.select().from(kitchenPrintJobs),
        sales: await tx.select().from(sales),
        records: await tx.all(sql`select * from verifactu_records`),
      }));
    const before = await history();

    await inTx(venue, (tx) => deletePrinter(tx, old.id));
    const replacement = await newPrinter("New kitchen");

    const choices = await send(
      venue.orders,
      venue.adminDashboard,
      "GET",
      "/management-api/orders/printers",
    );
    const chosen = (choices.json as unknown as { id: string }[]).map((row) => row.id);
    expect(chosen).toContain(replacement.id);
    expect(chosen).not.toContain(old.id);

    const refusedAt = await counts();
    expect(await post(venue.adminDashboard, billId, old.id)).toMatchObject({
      status: 400,
      json: { code: "printer.not_found" },
    });
    expect(await counts()).toEqual(refusedAt);

    const second = await post(venue.adminDashboard, billId, replacement.id);
    expect(second.status).toBe(202);
    const newJobId = (second.json as { jobId: string }).jobId;
    expect(await counts()).toEqual({
      ...refusedAt,
      jobs: refusedAt.jobs + 1,
      reprints: refusedAt.reprints + 1,
    });
    const [newJob] = await inTx(venue, (tx) =>
      tx.select().from(printJobs).where(eq(printJobs.id, newJobId)),
    );
    expect(newJob).toMatchObject({ printerId: replacement.id, kind: "document" });
    expect(decodeTicket(newJob!.payload)).toContain("DUPLICADO");
    const audits = await inTx(venue, (tx) =>
      tx
        .select()
        .from(receiptReprints)
        .where(
          eq(receiptReprints.saleId, before.sales.find((s) => s.workingOrderId === billId)!.id),
        ),
    );
    expect(audits.map((audit) => [audit.printJobId, audit.personId])).toEqual([
      [oldJobId, venue.adminId],
      [newJobId, venue.adminId],
    ]);

    const detail = await send(
      venue.orders,
      venue.adminDashboard,
      "GET",
      `/management-api/orders/${billId}`,
    );
    expect(detail.status).toBe(200);
    expect(
      (detail.json as { reprints: { printerName: string }[] }).reprints.map((r) => r.printerName),
    ).toEqual(["Old kitchen", "New kitchen"]);
    expect(await history()).toEqual(before);
    const [tombstone] = await inTx(venue, (tx) =>
      tx.select().from(printers).where(eq(printers.id, old.id)),
    );
    expect(tombstone).toMatchObject({ name: "Old kitchen", active: false });
    expect(tombstone!.deletedAt).not.toBeNull();
  });
});

describe("a dashboard receipt copy of a receipt corrected by differences", () => {
  /** An administrator's correction by differences of `gross` off the receipt `receiptId`. */
  async function correctByDifferences(receiptId: SaleId, gross: string): Promise<SaleId> {
    const sessionId = await adminSessionOf(venue);
    return inTx(venue, async (tx) => {
      const preview = await previewCorrectionAmounts(
        tx,
        venue.backend,
        receiptId,
        venue.cfg.nodeId,
        { gross: decimal(gross) },
        AS_ADMITTED,
      );
      const [series] = await tx
        .select({ id: invoiceSeries.id })
        .from(invoiceSeries)
        .where(
          and(eq(invoiceSeries.nodeId, venue.cfg.nodeId), eq(invoiceSeries.purpose, "corrective")),
        );
      const filed = await seedReceiptCorrectionByDifferences(tx, venue.backend, {
        operationDescription: "Restaurant service",
        origin: venue.cfg.origin,
        nodeId: venue.cfg.nodeId,
        seriesId: brandSeriesId(series!.id),
        correctsSaleId: receiptId,
        total: negateDecimal(preview.gross),
        lines: preview.lines,
        partialVatBreakdown: preview.vatBreakdown.map(({ rate, base, tax }) => ({
          rate,
          base: negateDecimal(base),
          tax: negateDecimal(tax),
        })),
        clock: venue.clock,
        authz: { sessionId },
      });
      return filed.saleId;
    });
  }

  /** A counter bill's paid receipt and a correction by differences filed after it; with `reopened`, the
   * bill was reopened in place and closed unchanged before the correction. */
  async function corrected(reopened: boolean) {
    const billId = await placedIssuedBill(venue, TORTE);
    expect((await collect(venue, billId, "18.00")).status).toBe(200);
    const [own] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    const receiptId = brandSaleId(own!.id);
    if (reopened) {
      const reopening = await reopenInPlace(venue, billId);
      expect(reopening.status, JSON.stringify(reopening.json)).toBe(200);
      closeReopening(venue, billId);
    }
    return { billId, receiptId, correctionId: await correctByDifferences(receiptId, "5.00") };
  }

  const allJobs = () =>
    venue.db
      .select({ id: printJobs.id, saleId: printJobs.saleId })
      .from(printJobs)
      .orderBy(sql`${printJobs}.rowid`)
      .all();

  it.each([
    ["reopened in place", true, "its receipt, then the correction", (ids: string[]) => ids],
    ["never reopened", false, "its receipt alone", (ids: string[]) => ids.slice(0, 1)],
  ])("copies a bill %s: %s", async (_how, reopened, _what, expected) => {
    const { billId, receiptId, correctionId } = await corrected(reopened);
    const was = allJobs();
    const reprintsBefore = (await counts()).reprints;

    const answer = await post(venue.adminDashboard, billId, venue.printerId);

    expect(answer.status, JSON.stringify(answer.json)).toBe(202);
    const added = allJobs().filter((job) => !was.some(({ id }) => id === job.id));
    expect(added.map(({ saleId }) => saleId)).toEqual(expected([receiptId, correctionId]));
    expect((answer.json as { jobId: string }).jobId).toBe(added[0]!.id);
    const audits = await inTx(venue, (tx) =>
      tx
        .select({ saleId: receiptReprints.saleId, printJobId: receiptReprints.printJobId })
        .from(receiptReprints)
        .where(
          inArray(
            receiptReprints.printJobId,
            added.map(({ id }) => id),
          ),
        ),
    );
    expect(audits).toHaveLength(added.length);
    expect((await counts()).reprints).toBe(reprintsBefore + added.length);
  });
});

describe("the invoice number answered for a reopened and corrected bill", () => {
  const correct = async (party: Awaited<ReturnType<typeof seatedWith>>) => {
    expect((await reopenInPlace(venue, party.tabId)).status).toBe(200);
    await addDish(venue, party, venue.offerFor("Croquettes"), "fire");
    expect((await printReopened(venue, party.tabId)).status).toBe(200);
  };
  const delivered = async () => {
    await venue.db.update(printJobs).set({ status: "done" });
    await venue.db.update(invoiceDeliveries).set({ status: "sent" });
  };
  const listedNumber = async (billId: string) => {
    const list = await send(venue.orders, venue.adminDashboard, "GET", "/management-api/orders");
    const { rows } = list.json as { rows: { id: string; invoiceNumber: string }[] };
    return rows.find(({ id }) => id === billId)!.invoiceNumber;
  };

  beforeAll(() => {
    venue.db.run(sql`update device_profiles
      set capabilities = json_insert(capabilities, '$[#]', 'print-receipt') where name = 'Counter till'`);
  });

  it("is the one on the receipt's paper, not the first invoice's", async () => {
    const party = await printed(venue, await seatedWith(venue, TORTE));
    await correct(party);

    const answer = await post(venue.adminDashboard, party.tabId, venue.printerId);

    const { jobId, invoiceNumber } = answer.json as { jobId: string; invoiceNumber: string };
    const [job] = await venue.db.select().from(printJobs).where(eq(printJobs.id, jobId));
    expect(invoiceNumber).not.toBe(await listedNumber(party.tabId));
    expect(invoiceNumber).toBe(filedInvoiceOf(venue.db, job!.saleId!).number);
    expect(decodeTicket(job!.payload)).toContain(invoiceNumber);
  });

  it("is the one on the full invoice's paper, also when the request is sent again after another correction", async () => {
    venue.db.run(sql`update taxpayer set taxpayer_domicile = '8 Tax Street, Madrid'`);
    const party = await seatedWith(venue, TORTE);
    await chooseFullInvoice(venue, party.tabId);
    await printed(venue, party);
    await delivered();
    await correct(party);
    await delivered();
    const requestKey = randomUUID();
    const print = () =>
      send(
        venue.orders,
        venue.adminDashboard,
        "POST",
        `/management-api/orders/${party.tabId}/invoice-deliveries`,
        { medium: "print", requestKey, printerId: venue.printerId },
      );

    const answer = await print();

    expect(answer.status, JSON.stringify(answer.json)).toBe(200);
    const { id, invoiceNumber } = answer.json as { id: string; invoiceNumber: string };
    const [paper] = await venue.db
      .select({ payload: printJobs.payload, saleId: printJobs.saleId })
      .from(invoiceDeliveries)
      .innerJoin(printJobs, eq(printJobs.id, invoiceDeliveries.printJobId))
      .where(eq(invoiceDeliveries.id, id));
    expect(invoiceNumber).toBe(filedInvoiceOf(venue.db, paper!.saleId!).number);
    expect(invoiceNumber).not.toBe(await listedNumber(party.tabId));
    expect(decodeTicket(paper!.payload)).toContain(invoiceNumber);
    await delivered();
    await correct(party);
    expect((await print()).json).toMatchObject({ id, invoiceNumber });
  });
});
