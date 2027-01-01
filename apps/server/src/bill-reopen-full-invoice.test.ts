import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import {
  devices,
  invoiceSeries,
  printAgents,
  billReopenings,
  printJobs,
  sales,
  taxpayer,
  workingOrders,
} from "@waitron/db";
import { saleId as brandSaleId } from "@waitron/shared";
import { changeSinceLastClose } from "./bill-reopen-change.js";
import { statusOf, inTx, seatedWith, send } from "./testing/bill-venue.js";
import { replaceRefused } from "./testing/customer-fix.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import {
  adminSessionOf,
  openedCorrection,
  previewedSplit,
  seedFullInvoiceCorrection,
} from "./testing/invoice-correction.js";
import { clockDayAfter } from "./testing/later-sale-date-fixture.js";
import { moveTo } from "./testing/moved-deferred-invoice.js";
import { departed, provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  payInCash,
  printed,
  reopenInPlace,
} from "./testing/split-after-print-fixture.js";
import { offerProducts } from "./testing/zone-offers.js";

let venue: OrderVenue;
let adminCookie: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, async (tx) => {
      await offerProducts(tx, { zone: "tables" });
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
      adminCookie = await fixture.adminTillCookie(tx, venue);
    });
    db.run(sql`update departments
      set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`);
    db.run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
      where name = 'Counter till'`);
  },
});

/** A table's bill of a Torte (18.00), printed and paid, and its receipt. */
async function paidReceipt() {
  const { tabId: billId } = await printed(venue, await seatedWith(venue, TORTE));
  await payInCash(venue, billId, "18.00");
  return { billId, receiptId: await fixture.saleOf(venue, billId) };
}

/** {@link paidReceipt} made a full invoice: `invoiceId`. */
async function madeFullInvoice() {
  const { billId, receiptId } = await paidReceipt();
  const { invoiceSaleId } = await fixture.makeFullInvoice(venue.app, adminCookie, receiptId);
  return { billId, receiptId, invoiceId: brandSaleId(invoiceSaleId) };
}

/** A bill issued as a full invoice (37.00) and paid. */
async function fullInvoice() {
  const { billId, saleId } = await fixture.fullInvoice(venue, { cash: "37.00" });
  return { billId, invoiceId: brandSaleId(saleId) };
}

const correct = async (
  invoiceId: Parameters<typeof seedFullInvoiceCorrection>[1],
  gross: string,
  filing: "by differences" | "live",
) =>
  seedFullInvoiceCorrection(venue, invoiceId, gross, {
    sessionId: await adminSessionOf(venue),
    filing,
  });

async function restatesSale(saleId: string): Promise<boolean> {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
  return sale!.restatesSaleId !== null;
}

function reopenedVersions(billId: string): string[] {
  return venue.db
    .select({ id: billReopenings.reopenedVersionId })
    .from(billReopenings)
    .where(eq(billReopenings.workingOrderId, billId))
    .all()
    .map((row) => row.id);
}

async function expectReopenedAs(billId: string, versionId: string) {
  const answer = await reopenInPlace(venue, billId);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  expect(await statusOf(venue, billId)).toBe("open");
  expect(reopenedVersions(billId)).toEqual([versionId]);
}

async function expectRefused(
  billId: string,
  refusal: { status: number; code: string },
  app = venue.app,
) {
  const before = await statusOf(venue, billId);
  const answer = await reopenInPlace(venue, billId, { app });
  expect({ status: answer.status, code: answer.json.code }).toEqual(refusal);
  expect(await statusOf(venue, billId)).toBe(before);
  expect(reopenedVersions(billId)).toEqual([]);
}

describe("the document a reopening names as the one it started from", () => {
  it("is the full invoice a receipt was made into, not the credited receipt", async () => {
    const { billId, invoiceId } = await madeFullInvoice();
    await expectReopenedAs(billId, invoiceId);
  });

  it.each([
    ["made from a receipt", madeFullInvoice],
    ["issued as one", fullInvoice],
  ])("is the substitution that corrected a full invoice %s in part", async (_name, issued) => {
    const { billId, invoiceId } = await issued();
    const first = await correct(invoiceId, "5.00", "live");
    const second = await correct(invoiceId, "2.00", "live");
    expect([await restatesSale(first), await restatesSale(second)]).toEqual([true, true]);
    await expectReopenedAs(billId, second);
  });

  it.each([
    ["made from a receipt", madeFullInvoice],
    ["issued as one", fullInvoice],
  ])("is the full invoice %s itself once corrected by differences", async (_name, issued) => {
    const { billId, invoiceId } = await issued();
    expect(await restatesSale(await correct(invoiceId, "5.00", "by differences"))).toBe(false);
    await expectReopenedAs(billId, invoiceId);
  });

  it("is the new customer's invoice once Change customer moved it", async () => {
    const { billId, invoiceId } = await fullInvoice();
    const movedId = await moveTo({ venue }, invoiceId);
    expect(movedId).not.toBe(invoiceId);
    await expectReopenedAs(billId, movedId);
  });

  it("is the replacement of a full invoice AEAT refused", async () => {
    const { billId, invoiceId } = await fullInvoice();
    await expectReopenedAs(billId, await replaceRefused(venue, invoiceId));
  });

  it("is the full invoice of a bill left unpaid", async () => {
    const { tabId: billId } = await departed(venue, TORTE);
    const receiptId = await fixture.saleOf(venue, billId);
    const { invoiceSaleId } = await fixture.makeFullInvoice(venue.app, adminCookie, receiptId);
    await expectReopenedAs(billId, brandSaleId(invoiceSaleId));
  });
});

describe("what still refuses reopening a receipt made a full invoice", () => {
  it("a full invoice corrected to zero", async () => {
    const { billId, invoiceId } = await madeFullInvoice();
    await correct(invoiceId, "18.00", "live");
    await expectRefused(billId, { status: 409, code: "bill.closed_at_zero" });
  });

  it("an earlier day's receipt, though its full invoice was issued today", async () => {
    const { billId, receiptId } = await paidReceipt();
    const clock = await clockDayAfter(venue, billId);
    const app = venue.appAt(clock);
    const { invoiceSaleId } = await fixture.makeFullInvoice(app, adminCookie, receiptId);
    const [invoice] = await venue.db.select().from(sales).where(eq(sales.id, invoiceSaleId));
    expect(invoice!.issuedAt).toBe(clock.now().instant.toISOString());
    await expectRefused(billId, { status: 403, code: "authorization.not_permitted" }, app);
  });

  it("a give-back on its full invoice still open, kept on the receipt that holds the payments", async () => {
    const { billId, receiptId } = await madeFullInvoice();
    const [reason] = await inTx(venue, (tx) => listAdjustmentReasons(tx));
    await openedCorrection(
      venue,
      receiptId,
      {
        submissionId: randomUUID(),
        gross: "5.00",
        reasonId: reason!.id,
        note: "Cold",
        expectedSplit: await previewedSplit(venue, receiptId, { gross: "5.00" }),
      },
      adminCookie,
    );
    await expectRefused(billId, { status: 409, code: "invoice_correction.already_open" });
  });
});

describe("the change since a full invoice was last closed", () => {
  const change = (billId: string) =>
    inTx(venue, (tx) => changeSinceLastClose(tx, venue, venue.cfg, billId));

  it("is nothing for a bill issued as one and only reopened", async () => {
    const { billId, invoiceId } = await fullInvoice();
    await expectReopenedAs(billId, invoiceId);
    expect(await change(billId)).toMatchObject({ correctsSaleId: invoiceId, changed: false });
  });

  it("is nothing for a bill whose receipt was made into one and only reopened", async () => {
    const { billId, invoiceId } = await madeFullInvoice();
    await expectReopenedAs(billId, invoiceId);
    expect(await change(billId)).toMatchObject({ correctsSaleId: invoiceId, changed: false });
  });

  it("reads as reopened on the till's bill read of a bill whose receipt was made into one", async () => {
    const { billId, invoiceId } = await madeFullInvoice();
    await expectReopenedAs(billId, invoiceId);
    const [bill] = await venue.db
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId));

    const read = await send(venue.app, venue.cookie, "GET", `/api/parties/${bill!.partyId}/bills`);

    expect(read.status, JSON.stringify(read.json)).toBe(200);
    expect(
      (read.json as unknown as Record<string, unknown>[]).find(
        (row) => row.workingOrderId === billId,
      ),
    ).toMatchObject({ reopened: true });
  });
});

describe("Print on a reopened full invoice's deliveries", () => {
  const officePrinter = () =>
    inTx(venue, async (tx) => {
      const [agent] = await tx
        .insert(printAgents)
        .values({ name: "Office", tokenHash: "scrypt$x" })
        .returning();
      const pagePrinterId = await insertA4Printer(tx, {
        name: "Office",
        host: "192.0.2.20",
        resolutionDpi: 600,
        agentId: agent!.id,
      });
      const [device] = await tx.select().from(devices).where(eq(devices.id, venue.deviceId));
      await listInvoicePrinter(tx, {
        profileId: device!.deviceProfileId,
        pagePrinterId,
        isDefault: true,
      });
      return pagePrinterId;
    });

  it.each(["A4", "email"])(
    "switches a restated invoice from %s to paper with the restated number",
    async (source) => {
      const { billId, invoiceId } = await fullInvoice();
      const latest = await correct(invoiceId, "5.00", "live");
      await expectReopenedAs(billId, latest);
      const app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
      const url = `/api/sales/${billId}/deliveries`;
      const queued = await send(app, venue.cookie, "POST", url, {
        ...(source === "A4"
          ? { medium: "print", printerId: await officePrinter() }
          : { medium: "email", recipient: "guest@example.test" }),
        requestKey: randomUUID(),
      });
      expect(queued.status, JSON.stringify(queued.json)).toBe(200);
      const answer = await send(app, venue.cookie, "POST", `${url}/${queued.json.id}/to-receipt`, {
        requestKey: randomUUID(),
      });
      expect(answer.status, JSON.stringify(answer.json)).toBe(200);
      const [invoice] = await venue.db
        .select({ code: invoiceSeries.code, number: sales.invoiceNumber })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.id, latest));
      const jobs = await venue.db.select().from(printJobs).where(eq(printJobs.saleId, latest));
      const paper = jobs.find((job) => job.kind === "document");
      expect(decodeTicket(paper!.payload)).toContain(`${invoice!.code}/${invoice!.number}`);
    },
  );

  it("prints its latest version, then each correction by differences filed after it", async () => {
    const { billId, invoiceId } = await fullInvoice();
    await expectReopenedAs(billId, invoiceId);
    const closed = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/working-orders/${billId}/close-reopened`,
      { how: "unchanged", expectedRevision: await billRevisionOf(venue, billId) },
    );
    expect(closed.status, JSON.stringify(closed.json)).toBe(200);
    const correctionId = await correct(invoiceId, "5.00", "by differences");
    venue.db.run(
      sql`update devices set invoice_printer_id = ${venue.printerId} where id = ${venue.deviceId}`,
    );
    const was = venue.db.select({ id: printJobs.id }).from(printJobs).all();

    const printing = await send(
      venue.app,
      venue.cookie,
      "POST",
      `/api/sales/${billId}/deliveries`,
      {
        medium: "print",
        printerId: venue.printerId,
        requestKey: randomUUID(),
      },
    );

    expect(printing.status, JSON.stringify(printing.json)).toBe(200);
    const added = venue.db
      .select({ id: printJobs.id, saleId: printJobs.saleId })
      .from(printJobs)
      .orderBy(sql`${printJobs}.rowid`)
      .all()
      .filter((job) => !was.some(({ id }) => id === job.id));
    expect(added.map(({ saleId }) => saleId)).toEqual([invoiceId, correctionId]);
  });
});
