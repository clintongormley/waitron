import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { readSettings, VENUE_SETTINGS } from "@waitron/db";
import { AsyncResource } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import * as media from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { putThemeInUse } from "./testing/theme-logo.js";
import {
  CORE_MIGRATIONS,
  billPayments,
  UNIQUE_VIOLATION,
  checkFailed,
  refusalOn,
  sales,
  nodes,
  invoiceSeries,
  invoiceDeliveries,
  outgoingMail,
  readMail,
  printJobs,
  printAgents,
  printers,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  seedWorkingOrder,
  seedNode,
  seedPerson,
  seedTaxpayer,
  seedVenue,
} from "@waitron/db/testing/seed.js";
import {
  createPrinter,
  enqueueA4PrintJob,
  enqueuePrintJob,
  claimPrintJobs,
  endDeletedPrinterJobs,
  MAX_DELIVERY_ATTEMPTS,
  PRINTER_DELETED,
} from "@waitron/printing";
import { recordSale, settleSale } from "@waitron/core";
import { readPrivacyContact, savePrivacyContact } from "@waitron/provisioning";
import { enabledModules, fiscalSlot, parseModuleConfig } from "@waitron/module";
import type { FiledReceipt, FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { jobOrigin, nodeId, seriesId } from "@waitron/shared";
import { ALL_MODULES } from "./modules.js";
import {
  claimInvoicePrintJobs,
  claimInvoiceReceipt,
  endInvoicePrintDeliveries,
  reportInvoicePrintJob,
} from "./invoice-print.js";
import { venueModuleConfig } from "./provision.js";
import { invoiceMail } from "./invoice-mail.js";
import {
  abandonMailClaims,
  runMailPass,
  type MailSenderDeps,
  type MailTransport,
} from "./mail-sender.js";
import {
  composeInvoiceEmail,
  readInvoiceEmailPrivacy,
  type InvoiceEmailPrivacy,
} from "./invoice-email.js";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { FULL_INVOICE_DOCUMENT_FIXTURE as documentFixture } from "./testing/full-invoice-fixture.js";
import type { InvoiceDeliveryOutcome } from "./invoice-delivery.js";
import type { ReceiptDocumentInput } from "./receipt-document.js";
import {
  abandonInvoiceEmail,
  activePrintClaims,
  reserveInvoiceDelivery,
  startInvoiceEmail,
  claimInvoiceDelivery,
  expireInvoiceDeliveryClaims,
  invoiceDeliveryClaimsDue,
  reportInvoiceDelivery,
  settleInvoiceEmail,
  INVOICE_DELIVERY_LEASE_MS,
} from "./invoice-delivery.js";

const suite = useVenueDb({ migrations: [CORE_MIGRATIONS] });
const clock: TrustedClock = {
  now: () => ({
    instant: new Date("2026-10-07T12:00:00.000Z"),
    offsetMinutes: 0,
    confident: true,
    confidence: "anchored",
    anchorAgeSeconds: 0,
  }),
  anchor: () => {
    throw new Error("Unused anchor");
  },
  currentAnchor: () => null,
};
const email = () => ({
  requestKey: randomUUID(),
  personId: "staff-one",
  medium: "email" as const,
  recipient: "customer@example.test",
});

async function issue(
  full = true,
  origin: Parameters<typeof recordSale>[2]["origin"] = jobOrigin("operator_script"),
) {
  await seedPerson(suite.db, { id: "staff-one" });
  await seedTaxpayer(suite.db);
  await suite.db.update(taxpayer).set({ taxpayerDomicile: "Saved domicile" });
  const saved = await readSettings(suite.db, VENUE_SETTINGS);
  if (saved.revision === 0) {
    await seedVenue(suite.db, {
      name: "Bar",
      invoiceLocales: ["es-ES"],
    });
  }
  const nodeId = await seedNode(suite.db);
  const [series] = await suite.db
    .insert(invoiceSeries)
    .values({ nodeId, code: "F", purpose: full ? "full" : "standard" })
    .returning();
  const modules = enabledModules(
    ALL_MODULES,
    venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "GB-vat"),
  );
  const backend = fiscalSlot(modules, null).makeBackend({
    db: suite.db,
    clock,
    environment: "preproduction",
  });
  return withTransaction(suite.db, (tx) =>
    recordSale(tx, backend, {
      operationDescription: "Sale on premises",
      origin,
      nodeId,
      seriesId: seriesId(series!.id),
      locale: "es-ES",
      invoiceLocales: ["es-ES"],
      total: "1.00",
      lines: [
        {
          lineNo: 1,
          name: "Coffee",
          descriptions: { "es-ES": "House coffee" },
          quantity: "1",
          unitPrice: "1.00",
          vatRate: "0",
          lineTotal: "1.00",
        },
      ],
      clock,
      settlement: { kind: "deferred" },
      ...(full
        ? {
            counterparty: { taxId: "12345678Z", legalName: "Saved customer", countryCode: "ES" },
            recipientAddress: "Saved address",
          }
        : {}),
    }),
  );
}

async function rows() {
  return (await suite.db.execute(sql`select * from invoice_deliveries order by generation`)).rows;
}

describe("invoice delivery reservation", () => {
  it("releases a waiting number when the customer chooses email", async () => {
    const { saleId } = await issue(false);
    await withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Receipt",
        transport: "network_tcp",
        host: "printer.test",
      });
      await enqueuePrintJob(tx, printer.id, new Uint8Array([27, 64]), "collection_ticket", {
        id: saleId,
        nextAttemptAt: new Date(Date.now() + 60_000).toISOString(),
      });
      await reserveInvoiceDelivery(tx, saleId, email());
    });
    expect(await suite.db.select().from(printJobs)).toMatchObject([
      { id: saleId, saleId: null, status: "queued", nextAttemptAt: null },
    ]);
  });

  it("reserves and replays an explicit simplified-receipt email", async () => {
    const sale = await issue(false);
    const request = email();
    const first = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, request),
    );
    expect(first).toMatchObject({
      saleId: sale.saleId,
      medium: "email",
      recipient: request.recipient,
      designation: "original",
      status: "queued",
    });
    expect(
      await withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, request)),
    ).toEqual(first);
    expect(await rows()).toHaveLength(1);
    expect(await suite.db.select().from(outgoingMail)).toMatchObject([
      {
        kind: "invoice",
        dedupeKey: `invoice:${first.id}`,
        subjectId: first.id,
        personId: null,
        params: { attempt: 1 },
        queuedAt: first.createdAt,
        nextAttemptAt: first.createdAt,
        notAfter: new Date(Date.parse(first.createdAt) + 7 * 86_400_000).toISOString(),
      },
    ]);
  });

  it("reserves an A4 original with one print job and replays it", async () => {
    const sale = await issue();
    await suite.db.select().from(nodes);
    const printerId = await insertA4Printer(suite.db, {
      supportedFormats: ["application/pdf", "image/urf"],
    });
    const request = {
      requestKey: randomUUID(),
      personId: "staff-one",
      medium: "a4" as const,
      pagePrinterId: printerId,
    };
    const first = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, request),
    );
    expect(first).toMatchObject({
      medium: "a4",
      printerId,
      printJobId: expect.any(String),
      recipient: null,
      status: "queued",
      designation: "original",
    });
    await suite.db.update(printers).set({ active: false }).where(eq(printers.id, printerId));
    expect(
      await withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, request)),
    ).toEqual(first);
    expect(await rows()).toHaveLength(1);
    expect(await suite.db.select().from(printJobs)).toMatchObject([
      {
        id: first.printJobId,
        printerId,
        saleId: sale.saleId,
        kind: "a4",
        status: "queued",
        attempts: 0,
      },
    ]);
  });

  it.each(["disabled"])("refuses a %s A4 destination without queuing", async (kind) => {
    const sale = await issue();
    await suite.db.select().from(nodes);
    const printerId = await insertA4Printer(suite.db, {
      documentFormat: "image/urf",
      supportedFormats: ["image/urf"],
      active: kind !== "disabled",
    });
    const request = {
      requestKey: randomUUID(),
      personId: "staff-one",
      medium: "a4" as const,
      pagePrinterId: printerId,
    };
    await expect(
      withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, request)),
    ).rejects.toMatchObject({ code: "invoice_delivery.printer_invalid" });
    expect(await rows()).toEqual([]);
  });

  it("records issuance's A4 original for a disabled printer as failed, and the next one is still an original", async () => {
    const sale = await issue();
    await suite.db.select().from(nodes);
    const printerId = await insertA4Printer(suite.db, { active: false });
    const request = {
      requestKey: `issuance:${sale.saleId}`,
      personId: "staff-one",
      medium: "a4" as const,
      pagePrinterId: printerId,
    };
    const issued = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, request, { allowInactivePagePrinter: true }),
    );
    expect(issued).toMatchObject({
      medium: "a4",
      printerId,
      status: "failed",
      failureCode: "printer_disabled",
      designation: "original",
      completedAt: null,
    });
    expect(
      await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, request, { allowInactivePagePrinter: true }),
      ),
    ).toEqual(issued);
    expect(issued.printJobId).toBeNull();
    await suite.db.update(printers).set({ active: true }).where(eq(printers.id, printerId));
    const retry = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, { ...request, requestKey: randomUUID() }),
    );
    expect(retry).toMatchObject({
      status: "queued",
      failureCode: null,
      designation: "original",
      generation: 2,
    });
  });

  it("queues issuance's A4 original for an active printer when inactive printers are allowed", async () => {
    const sale = await issue();
    await suite.db.select().from(nodes);
    const printerId = await insertA4Printer(suite.db);
    expect(
      await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(
          tx,
          sale.saleId,
          {
            requestKey: `issuance:${sale.saleId}`,
            personId: "staff-one",
            medium: "a4",
            pagePrinterId: printerId,
          },
          { allowInactivePagePrinter: true },
        ),
      ),
    ).toMatchObject({ status: "queued", failureCode: null });
  });

  it("refuses a receipt printer as an A4 destination without reserving a delivery", async () => {
    const sale = await issue();
    const receipt = await createPrinter(suite.db, {
      name: "Receipt only",
      transport: "network_tcp",
      host: "192.0.2.10",
    });
    const request = { ...email(), medium: "a4" as const, pagePrinterId: receipt.id };
    await expect(
      withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, request)),
    ).rejects.toMatchObject({ code: "invoice_delivery.printer_invalid" });
    expect(await rows()).toEqual([]);
  });

  it("stores a queued original with its recipient and staff member without sending or retaining a document", async () => {
    const sale = await issue();
    const input = email();
    const delivery = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, input),
    );
    expect(delivery).toMatchObject({
      saleId: sale.saleId,
      medium: "email",
      designation: "original",
      status: "queued",
      generation: 1,
      recipient: "customer@example.test",
      personId: "staff-one",
    });
    expect(await rows()).toHaveLength(1);
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      status: "pending",
      attempts: 0,
    });
    const columns = (
      await suite.db.execute<{ name: string }>(
        sql`select name from pragma_table_info('invoice_deliveries')`,
      )
    ).rows.map((row) => row.name);
    expect(columns.some((name) => /payload|pdf|raster|document/.test(name))).toBe(false);
    expect(columns).toContain("recipient");
    expect(columns).not.toContain("consent");
  });

  it("replays the same request after completion without allocating another delivery", async () => {
    const sale = await issue();
    const input = email();
    const first = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, input),
    );
    await suite.db.execute(
      sql`update invoice_deliveries set status = 'sent' where id = ${first.id}`,
    );
    const replay = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, input),
    );
    expect(replay).toMatchObject({ id: first.id, status: "sent", designation: "original" });
    expect(await rows()).toHaveLength(1);
  });

  it("serializes competing requests, refuses a different key and keeps another sale eligible", async () => {
    const sale = await issue();
    const other = await issue();
    const results = await Promise.allSettled(
      [email(), email()].map((input) =>
        withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, input)),
      ),
    );
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({
      reason: { code: "invoice_delivery.active" },
    });
    const allowed = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, other.saleId, email()),
    );
    expect(allowed.designation).toBe("original");
  });

  it.each(["failed", "unknown"])(
    "reserves an original after %s, preserving the earlier address",
    async (status) => {
      const sale = await issue();
      const first = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, email()),
      );
      await suite.db.execute(
        sql`update invoice_deliveries set status = ${status} where id = ${first.id}`,
      );
      const next = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, {
          ...email(),
          recipient: "corrected@example.test",
        }),
      );
      expect(next).toMatchObject({
        designation: "original",
        generation: 2,
        recipient: "corrected@example.test",
      });
      expect((await rows())[0]).toMatchObject({ status, recipient: "customer@example.test" });
    },
  );

  it("marks another delivery after a completed original as duplicate", async () => {
    const sale = await issue();
    const first = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    await suite.db.execute(
      sql`update invoice_deliveries set status = 'sent' where id = ${first.id}`,
    );
    const next = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    expect(next).toMatchObject({ designation: "duplicate", generation: 2 });
  });

  it("rolls back its reservation with the caller's write", async () => {
    const sale = await issue();
    await expect(
      withTransaction(suite.db, async (tx) => {
        await reserveInvoiceDelivery(tx, sale.saleId, email());
        throw new Error("Caller refused");
      }),
    ).rejects.toThrow("Caller refused");
    expect(await rows()).toHaveLength(0);
  });

  it("refuses an absent sale and A4 delivery of an F2 with domain codes", async () => {
    await expect(
      withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, randomUUID(), email())),
    ).rejects.toMatchObject({ code: "invoice_delivery.not_found" });
    const sale = await issue(false);
    await expect(
      withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, {
          requestKey: randomUUID(),
          personId: "staff-one",
          medium: "a4",
          pagePrinterId: randomUUID(),
        }),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.full_invoice_required" });
    expect(await rows()).toHaveLength(0);
  });
});

const start = new Date("2026-10-07T12:00:00.000Z");
const expired = new Date("2026-10-07T12:01:00.000Z");
async function queued() {
  const sale = await issue();
  const delivery = await withTransaction(suite.db, (tx) =>
    reserveInvoiceDelivery(tx, sale.saleId, email()),
  );
  await dueAtStart(delivery.id);
  return { sale, delivery };
}
/** A reservation takes the real time; the suite's claims use fixed times, so date it to `start`. */
async function dueAtStart(id: string) {
  await withTransaction(suite.db, async (tx) => {
    await tx
      .update(outgoingMail)
      .set({
        queuedAt: start.toISOString(),
        nextAttemptAt: start.toISOString(),
        notAfter: "2026-10-14T12:00:00.000Z",
      })
      .where(eq(outgoingMail.dedupeKey, `invoice:${id}`));
  });
}
async function reservePrint(saleId: string, now = start) {
  return withTransaction(suite.db, async (tx) => {
    const pagePrinterId = await insertA4Printer(tx, { host: `${randomUUID()}.test` });
    const delivery = await reserveInvoiceDelivery(tx, saleId, {
      ...email(),
      medium: "a4",
      pagePrinterId,
    });
    await tx
      .update(printJobs)
      .set({ createdAt: now.toISOString() })
      .where(eq(printJobs.id, delivery.printJobId!));
    return delivery;
  });
}
async function queuedPrint() {
  const sale = await issue();
  await suite.db
    .insert(printAgents)
    .values(["server-one", "server-two"].map((id) => ({ id, name: id, tokenHash: id })));
  return { sale, delivery: await reservePrint(sale.saleId) };
}
async function printOf(deliveryId: string) {
  const [row] = await suite.db
    .select({ job: printJobs })
    .from(invoiceDeliveries)
    .innerJoin(printJobs, eq(printJobs.id, invoiceDeliveries.printJobId))
    .where(eq(invoiceDeliveries.id, deliveryId));
  return row!.job;
}

async function claim(id: string, holder = "server-one", now = start) {
  return withTransaction(suite.db, (tx) => claimInvoiceDelivery(tx, id, holder, now));
}
async function expire(restart = false) {
  return withTransaction(suite.db, (tx) =>
    expireInvoiceDeliveryClaims(tx, restart ? start : expired, restart),
  );
}

describe("invoice delivery claims", () => {
  it("looks up printing jobs by printer and status without reading completed A4 jobs", async () => {
    const query = suite.db.select({ id: printJobs.id }).from(printJobs).where(activePrintClaims());
    const plan = await suite.db.execute<{ detail: string }>(
      sql`explain query plan ${query.getSQL()}`,
    );
    expect(plan.rows.map((row) => row.detail)).toContain(
      "SEARCH print_jobs USING INDEX print_jobs_pull_idx (printer_id=? AND status=?)",
    );
  });

  it.each(["timeout", "restart"] as const)(
    "releases a held office test page on %s and leaves ordinary receipts to retry",
    async (reason) => {
      await queuedPrint();
      const { jobId, receiptId } = await withTransaction(suite.db, async (tx) => {
        const office = await insertA4Printer(tx, { agentId: "server-one" });
        const { jobId } = await enqueueA4PrintJob(tx, office, null, start.toISOString());
        const roll = await createPrinter(tx, {
          name: "Receipt",
          transport: "network_tcp",
          host: "printer.test",
        });
        const receipt = await enqueuePrintJob(tx, roll.id, new Uint8Array([27, 64]), null);
        const held = {
          status: "printing",
          claimedAt: start.toISOString(),
          claimedBy: "server-one",
        } as const;
        await tx
          .update(printJobs)
          .set({ ...held, printerHold: "paper_out" })
          .where(eq(printJobs.id, jobId));
        await tx.update(printJobs).set(held).where(eq(printJobs.id, receipt.jobId));
        return { jobId, receiptId: receipt.jobId };
      });
      const sweep = invoiceMail({ db: suite.db, readDocument: documentFor }).sweep!;
      if (reason === "restart") {
        expect(await expire(true)).toBe(1);
      } else {
        expect(await sweep.due(suite.db, start)).toEqual({ now: false, nextAt: expired });
        expect(await invoiceDeliveryClaimsDue(suite.db, expired)).toBe(true);
        await withTransaction(suite.db, (tx) => sweep.run(tx, expired));
      }
      const jobs = await suite.db.select().from(printJobs);
      expect(jobs.find((job) => job.id === jobId)).toMatchObject({
        status: "failed",
        lastError: reason,
        printerHold: "paper_out",
      });
      expect(jobs.find((job) => job.id === receiptId)?.status).toBe("printing");
      expect(await sweep.due(suite.db, expired)).toEqual({ now: false, nextAt: null });
    },
  );

  it("detects only sending claims outside their lease without changing them", async () => {
    const { delivery } = await queuedPrint();
    const due = (now: Date) =>
      suite.db.withWriteLock(() => invoiceDeliveryClaimsDue(suite.db, now));
    expect(await due(start)).toBe(false);
    await claim(delivery.id);
    const before = await rows();
    expect(await due(new Date(start.getTime() + 59_999))).toBe(false);
    expect(await due(expired)).toBe(true);
    expect(await due(new Date(start.getTime() - 60_000))).toBe(false);
    expect(await due(new Date(start.getTime() - 60_001))).toBe(true);
    expect(await rows()).toEqual(before);
    expect(await expire()).toBe(1);
    expect(await due(expired)).toBe(false);
  });

  it("claims once and excludes another worker before expiry", async () => {
    const { delivery } = await queuedPrint();
    const held = await claim(delivery.id);
    expect(held).toMatchObject({ deliveryId: delivery.id, generation: 1, holder: "server-one" });
    expect(await claim(delivery.id, "server-two")).toBeUndefined();
    expect(await rows()).toMatchObject([{ status: "sending" }]);
    const job = await printOf(delivery.id);
    expect(job).toMatchObject({ attempts: 1, claimedAt: start.toISOString() });
    expect(job.claimedBy).toBe("server-one");
  });

  it("keeps a queued print reserved against another delivery", async () => {
    const { sale, delivery } = await queuedPrint();
    await expect(
      withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, email())),
    ).rejects.toMatchObject({ code: "invoice_delivery.active" });
    expect(await claim(delivery.id)).toBeDefined();
  });

  it.each([false, true])(
    "expires a claim on timeout/restart=%s without silently replaying it",
    async (restart) => {
      const { delivery } = await queuedPrint();
      await claim(delivery.id);
      if (!restart) {
        await withTransaction(suite.db, (tx) =>
          expireInvoiceDeliveryClaims(tx, new Date(start.getTime() + 59_999)),
        );
        expect((await rows())[0]!.status).toBe("sending");
      }
      expect(await expire(restart)).toBe(1);
      expect(await claim(delivery.id, "server-two", expired)).toBeUndefined();
      expect(await rows()).toMatchObject([
        { status: "unknown", failure_code: restart ? "restart" : "timeout" },
      ]);
      expect(await printOf(delivery.id)).toMatchObject({ status: "failed", attempts: 5 });
    },
  );

  describe("times stamped ahead of the clock, as after a backward step", () => {
    const ahead = (ms: number) => new Date(start.getTime() + ms);
    it("expires a claim taken further ahead than its lease", async () => {
      const { delivery } = await queuedPrint();
      expect(await claim(delivery.id)).toBeDefined();
      await suite.db.execute(
        sql`update print_jobs set claimed_at = ${ahead(INVOICE_DELIVERY_LEASE_MS).toISOString()} where id = ${delivery.printJobId}`,
      );
      expect(await withTransaction(suite.db, (tx) => expireInvoiceDeliveryClaims(tx, start))).toBe(
        0,
      );
      await suite.db.execute(
        sql`update print_jobs set claimed_at = ${ahead(INVOICE_DELIVERY_LEASE_MS + 1).toISOString()} where id = ${delivery.printJobId}`,
      );
      expect(await withTransaction(suite.db, (tx) => expireInvoiceDeliveryClaims(tx, start))).toBe(
        1,
      );
      expect(await rows()).toMatchObject([{ status: "unknown", failure_code: "timeout" }]);
    });
  });

  it.each(["deliveryId", "generation", "holder"] as const)(
    "ignores a report with the wrong %s",
    async (field) => {
      const { delivery } = await queuedPrint();
      const held = (await claim(delivery.id))!;
      const bad = { ...held, [field]: field === "generation" ? 2 : "wrong" };
      expect(
        await withTransaction(suite.db, (tx) =>
          reportInvoiceDelivery(tx, bad, { status: "sent" }, expired),
        ),
      ).toEqual({ updated: false, historical: false });
      expect((await rows())[0]!.status).toBe("sending");
      expect(
        await withTransaction(suite.db, (tx) =>
          reportInvoiceDelivery(tx, held, { status: "sent" }, start),
        ),
      ).toEqual({ updated: true, historical: false });
      expect((await rows())[0]!.status).toBe("sent");
    },
  );

  it("applies the first authenticated result once and ignores a contradictory duplicate", async () => {
    const { delivery } = await queuedPrint();
    const held = (await claim(delivery.id))!;
    await withTransaction(suite.db, (tx) =>
      reportInvoiceDelivery(tx, held, { status: "sent" }, start),
    );
    expect(
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(
          tx,
          held,
          { status: "failed", failureCode: "transport_failed" },
          expired,
        ),
      ),
    ).toEqual({ updated: false, historical: false });
    expect(await rows()).toMatchObject([
      { status: "sent", completed_at: start.toISOString(), failure_code: null },
    ]);
  });

  it.each(["sent", "failed"] as const)(
    "resolves late %s before retry without treating failure as certainty",
    async (status) => {
      const { sale, delivery } = await queuedPrint();
      const held = (await claim(delivery.id))!;
      await expire();
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(
          tx,
          held,
          status === "sent" ? { status } : { status, failureCode: "transport_failed" },
          expired,
        ),
      );
      expect((await rows())[0]!.status).toBe(status === "sent" ? "sent" : "unknown");
      const next = await reservePrint(sale.saleId, expired);
      expect(next.designation).toBe(status === "sent" ? "duplicate" : "original");
    },
  );

  it.each([
    ["sent", "queued"],
    ["failed", "queued"],
    ["sent", "sending"],
    ["failed", "sending"],
    ["sent", "sent"],
    ["failed", "sent"],
    ["sent", "failed"],
    ["failed", "failed"],
  ] as const)(
    "records late %s only as history while the retry is %s",
    async (status, retryState) => {
      const { sale, delivery } = await queuedPrint();
      const held = (await claim(delivery.id))!;
      await expire();
      const next = await reservePrint(sale.saleId, expired);
      const retry =
        retryState === "queued" ? undefined : (await claim(next.id, "server-one", expired))!;
      if (retry !== undefined) {
        expect(retry).toMatchObject({ generation: 2, holder: "server-one" });
        expect(retry.deliveryId).not.toBe(held.deliveryId);
        if (retryState === "sent" || retryState === "failed") {
          await withTransaction(suite.db, (tx) =>
            reportInvoiceDelivery(
              tx,
              retry,
              retryState === "sent"
                ? { status: "sent" }
                : { status: "failed", failureCode: "transport_failed" },
              expired,
            ),
          );
        }
      }
      expect((await rows())[1]!.status).toBe(retryState);
      const before = (await rows())[1];
      expect(
        await withTransaction(suite.db, (tx) =>
          reportInvoiceDelivery(
            tx,
            held,
            status === "sent" ? { status } : { status, failureCode: "transport_failed" },
            expired,
          ),
        ),
      ).toEqual({ updated: false, historical: true });
      expect((await rows())[1]).toEqual(before);
      expect((await rows())[0]).toMatchObject({
        status: "unknown",
        reported_outcome: status,
        reported_failure_code: status === "failed" ? "transport_failed" : null,
      });
      if (retryState === "sending") {
        await withTransaction(suite.db, (tx) =>
          reportInvoiceDelivery(tx, retry!, { status: "sent" }, expired),
        );
        expect((await rows())[1]).toMatchObject({
          status: "sent",
          designation: "original",
        });
        expect(await printOf(next.id)).toMatchObject({ status: "done", attempts: 1 });
      }
      expect(
        await withTransaction(suite.db, (tx) =>
          reportInvoiceDelivery(tx, held, { status: "sent" }, expired),
        ),
      ).toEqual({ updated: false, historical: false });
    },
  );
});

describe("existing F1 receipt delivery", () => {
  async function receipt(
    saleId: string,
    status: "queued" | "printing" | "done" | "failed",
    attempts = 0,
    receiptCopy = false,
    kind: "document" | "drawer" = "document",
  ) {
    return withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Receipt",
        transport: "network_tcp",
        host: "printer.test",
      });
      const job = await enqueuePrintJob(tx, printer.id, new Uint8Array([27, 64]), null, {
        kind,
        saleId,
        receiptCopy,
      });
      await tx.update(printJobs).set({ status, attempts }).where(eq(printJobs.id, job.jobId));
      return job;
    });
  }
  it("makes email after a completed A231 receipt original a duplicate", async () => {
    const sale = await issue();
    await receipt(sale.saleId, "done");
    const next = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    expect(next.designation).toBe("duplicate");
  });
  it.each([
    ["queued", 0],
    ["printing", 0],
    ["failed", 4],
  ] as const)("refuses email beside an eligible existing %s receipt", async (status, attempts) => {
    const sale = await issue();
    await receipt(sale.saleId, status, attempts);
    await expect(
      withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, email())),
    ).rejects.toMatchObject({ code: "invoice_delivery.active" });
    expect(await rows()).toHaveLength(0);
  });
  it("permits an original after an exhausted receipt and ignores copies and drawers", async () => {
    const sale = await issue();
    await receipt(sale.saleId, "failed", 5);
    await receipt(sale.saleId, "done", 0, true);
    await receipt(sale.saleId, "done", 0, false, "drawer");
    const next = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    expect(next.designation).toBe("original");
  });
});

describe("active invoice outcome", () => {
  it.each(["failed", "unknown"] as const)(
    "records a current %s result and its safe failure code",
    async (status) => {
      const { delivery } = await queuedPrint();
      const held = (await claim(delivery.id))!;
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(
          tx,
          held,
          { status, failureCode: "transport_failed" },
          new Date("2026-10-07T14:00:30+02:00"),
        ),
      );
      expect((await rows())[0]).toMatchObject({
        status,
        failure_code: "transport_failed",
        reported_failure_code: "transport_failed",
        reported_at: "2026-10-07T12:00:30.000Z",
        reported_outcome: status,
        completed_at: null,
      });
    },
  );
});

describe("receipt delivery reservation", () => {
  async function receiptJob(
    saleId: string,
    receiptCopy: boolean | null = false,
    kind: "document" | "drawer" = "document",
  ) {
    return withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Receipt",
        transport: "network_tcp",
        host: "printer.test",
      });
      return enqueuePrintJob(tx, printer.id, new Uint8Array([27, 64]), null, {
        kind,
        saleId,
        receiptCopy,
      });
    });
  }
  const request = (printJobId: string) => ({
    requestKey: randomUUID(),
    personId: "staff-one",
    medium: "receipt" as const,
    printJobId,
  });

  it("tracks an unattributed paper original without fabricating an operator", async () => {
    const sale = await issue();
    const job = await receiptJob(sale.saleId);
    const input = { ...request(job.jobId), personId: null };
    const delivery = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, input),
    );
    expect(delivery).toMatchObject({
      saleId: sale.saleId,
      printJobId: job.jobId,
      personId: null,
      medium: "receipt",
      designation: "original",
      status: "queued",
    });
    expect(
      await withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, input)),
    ).toEqual(delivery);
    expect(await rows()).toHaveLength(1);
    expect(await suite.db.select().from(printJobs)).toHaveLength(1);
    await expect(
      withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, email())),
    ).rejects.toMatchObject({ code: "invoice_delivery.active" });
    const [agent] = await suite.db
      .insert(printAgents)
      .values({
        name: "Receipt agent",
        tokenHash: "scrypt$fixture",
      })
      .returning();
    const now = new Date();
    const [claimed] = await withTransaction(suite.db, (tx) =>
      claimInvoicePrintJobs(tx, agent!.id, { visibleKeys: [] }, now),
    );
    expect(claimed!.invoice).toBe(true);
    await withTransaction(suite.db, (tx) =>
      reportInvoicePrintJob(
        tx,
        {
          agentId: randomUUID(),
          jobId: job.jobId,
          outcome: { status: "done" },
        },
        now,
      ),
    );
    expect((await rows())[0]).toMatchObject({ status: "sending", person_id: null });
    await withTransaction(suite.db, (tx) =>
      reportInvoicePrintJob(
        tx,
        {
          agentId: agent!.id,
          jobId: job.jobId,
          outcome: { status: "done" },
        },
        now,
      ),
    );
    expect((await rows())[0]).toMatchObject({ status: "sent", person_id: null });
    expect((await suite.db.select().from(printJobs))[0]).toMatchObject({
      status: "done",
      receiptCopy: false,
    });
  });

  it("hands the receipt agent a queued copy immediately after a five-minute clock rollback", async () => {
    const sale = await issue();
    const job = await receiptJob(sale.saleId);
    await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, request(job.jobId)),
    );
    const [agent] = await suite.db
      .insert(printAgents)
      .values({ name: "Receipt agent", tokenHash: "scrypt$fixture" })
      .returning();
    const [claimed] = await withTransaction(suite.db, async (tx) => {
      await tx
        .update(printJobs)
        .set({ createdAt: new Date(start.getTime() + 300_000).toISOString() })
        .where(eq(printJobs.id, job.jobId));
      return claimInvoicePrintJobs(tx, agent!.id, { visibleKeys: [] }, start);
    });
    expect(claimed?.invoice).toBe(true);
  });

  it("correlates the existing queued original without another job or handover snapshot", async () => {
    const sale = await issue();
    const job = await receiptJob(sale.saleId);
    await seedPerson(suite.db, { id: "staff-two", displayName: "Receipt handover staff" });
    const handover = { handedOverBy: "staff-two", handedOverAt: "2026-10-07T12:00:00.000Z" };
    await suite.db.update(printJobs).set(handover).where(eq(printJobs.id, job.jobId));
    const input = request(job.jobId);
    const delivery = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, input),
    );
    expect(delivery).toMatchObject({
      medium: "receipt",
      printJobId: job.jobId,
      designation: "original",
      generation: 1,
      status: "queued",
      recipient: null,
    });
    const replay = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, input),
    );
    expect(replay.id).toBe(delivery.id);
    expect(await rows()).toHaveLength(1);
    expect(await suite.db.select().from(printJobs)).toMatchObject([
      { id: job.jobId, status: "queued", ...handover, receiptCopy: false },
    ]);
    await expect(
      withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, email())),
    ).rejects.toMatchObject({ code: "invoice_delivery.active" });
  });

  it.each(["missing", "other-sale", "drawer", "not-receipt", "done", "failed", "printing"])(
    "refuses a %s job without reserving delivery metadata",
    async (scenario) => {
      const sale = await issue();
      const other = scenario === "other-sale" ? await issue() : sale;
      const job = await receiptJob(
        other.saleId,
        scenario === "not-receipt" ? null : false,
        scenario === "drawer" ? "drawer" : "document",
      );
      if (scenario === "done" || scenario === "failed" || scenario === "printing") {
        await suite.db
          .update(printJobs)
          .set({ status: scenario })
          .where(eq(printJobs.id, job.jobId));
      }
      await expect(
        withTransaction(suite.db, (tx) =>
          reserveInvoiceDelivery(
            tx,
            sale.saleId,
            request(scenario === "missing" ? randomUUID() : job.jobId),
          ),
        ),
      ).rejects.toMatchObject({ code: "invoice_delivery.receipt_invalid" });
      expect(await rows()).toHaveLength(0);
    },
  );

  it("refuses another queued original while allowing only the selected job to be correlated", async () => {
    const sale = await issue();
    const selected = await receiptJob(sale.saleId);
    await receiptJob(sale.saleId);
    await expect(
      withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, request(selected.jobId)),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.active" });
    expect(await rows()).toHaveLength(0);
  });

  it("reserves a receipt copy after email completes and refuses original bytes", async () => {
    const sale = await issue();
    const delivery = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    await dueAtStart(delivery.id);
    await sendInvoice(start, { status: "sent" });
    const copy = await receiptJob(sale.saleId, true);
    const next = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, request(copy.jobId)),
    );
    expect(next).toMatchObject({
      medium: "receipt",
      designation: "duplicate",
      generation: 2,
      printJobId: copy.jobId,
    });
    await suite.db
      .update(invoiceDeliveries)
      .set({ status: "failed" })
      .where(eq(invoiceDeliveries.id, next.id));
    const original = await receiptJob(sale.saleId);
    await expect(
      withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, request(original.jobId)),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.receipt_invalid" });
  });

  it("refuses copy bytes before an original has completed", async () => {
    const sale = await issue();
    const copy = await receiptJob(sale.saleId, true);
    await expect(
      withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, request(copy.jobId)),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.receipt_invalid" });
    expect(await rows()).toHaveLength(0);
  });

  it("rolls back the job and its receipt reservation together", async () => {
    const sale = await issue();
    await expect(
      withTransaction(suite.db, async (tx) => {
        const printer = await createPrinter(tx, {
          name: "Receipt",
          transport: "network_tcp",
          host: "printer.test",
        });
        const job = await enqueuePrintJob(tx, printer.id, new Uint8Array([27, 64]), null, {
          saleId: sale.saleId,
          receiptCopy: false,
        });
        await reserveInvoiceDelivery(tx, sale.saleId, request(job.jobId));
        throw new Error("Caller refused");
      }),
    ).rejects.toThrow("Caller refused");
    expect(await rows()).toHaveLength(0);
    expect(await suite.db.select().from(printJobs)).toHaveLength(0);
  });

  it("cannot reuse a correlated receipt job for a new request even after delivery ends", async () => {
    const sale = await issue();
    const job = await receiptJob(sale.saleId);
    const first = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, request(job.jobId)),
    );
    await suite.db
      .update(invoiceDeliveries)
      .set({ status: "failed" })
      .where(eq(invoiceDeliveries.id, first.id));
    await expect(
      withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, request(job.jobId)),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.receipt_invalid" });
    expect(await rows()).toHaveLength(1);
  });

  async function receiptClaimSetup() {
    const sale = await issue();
    const job = await receiptJob(sale.saleId);
    const [agent] = await suite.db
      .insert(printAgents)
      .values({
        name: "Receipt agent",
        tokenHash: "scrypt$fixture",
      })
      .returning();
    const delivery = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, request(job.jobId)),
    );
    await suite.db
      .update(printJobs)
      .set({ createdAt: start.toISOString() })
      .where(eq(printJobs.id, job.jobId));
    return { sale, job, delivery, agentId: agent!.id };
  }
  async function pulled(ctx: Awaited<ReturnType<typeof receiptClaimSetup>>) {
    return withTransaction(suite.db, (tx) =>
      claimPrintJobs(tx, ctx.agentId, {
        visibleKeys: [],
        includeInvoiceReceipts: true,
      }),
    );
  }

  function claimReceipt(ctx: Awaited<ReturnType<typeof receiptClaimSetup>>, holder = ctx.agentId) {
    return withTransaction(suite.db, async (tx) => {
      const claim = await claimInvoiceReceipt(tx, ctx.job.jobId, holder, start);
      return claim;
    });
  }

  it("leaves an absent invoice delivery unclaimed", async () => {
    expect(await claim(randomUUID())).toBeUndefined();
    expect(await rows()).toHaveLength(0);
  });

  it.each(["queued", "done", "failed"] as const)(
    "does not attach an invoice claim to a %s print job retaining the holder",
    async (status) => {
      const ctx = await receiptClaimSetup();
      await suite.db
        .update(printJobs)
        .set({ status, claimedBy: ctx.agentId })
        .where(eq(printJobs.id, ctx.job.jobId));
      expect(await claimReceipt(ctx)).toBeUndefined();
      await suite.db
        .update(printJobs)
        .set({ status: "printing" })
        .where(eq(printJobs.id, ctx.job.jobId));
      expect(await claimReceipt(ctx)).toBeDefined();
    },
  );

  it("does not attach another job's print claim to this invoice attempt", async () => {
    const ctx = await receiptClaimSetup();
    const other = await receiptJob(ctx.sale.saleId, true);
    const [job] = await suite.db.select().from(printJobs).where(eq(printJobs.id, other.jobId));
    await withTransaction(suite.db, (tx) =>
      claimPrintJobs(tx, ctx.agentId, {
        visibleKeys: [],
        includeInvoiceReceipts: true,
        printerId: job!.printerId,
      }),
    );
    expect(await claimReceipt(ctx)).toBeUndefined();
    await pulled(ctx);
    expect(await claimReceipt(ctx)).toBeDefined();
  });

  it("requires the same agent's current print claim before starting an invoice delivery", async () => {
    const ctx = await receiptClaimSetup();
    expect(await claimReceipt(ctx)).toBeUndefined();
    expect(await pulled(ctx)).toHaveLength(1);
    const [otherAgent] = await suite.db
      .insert(printAgents)
      .values({
        name: "Another receipt agent",
        tokenHash: "scrypt$other-fixture",
      })
      .returning();
    expect(await claimReceipt(ctx, otherAgent!.id)).toBeUndefined();
    const held = await claimReceipt(ctx);
    expect(held).toMatchObject({ printJobId: ctx.job.jobId, holder: ctx.agentId });
    expect((await rows())[0]).toMatchObject({ status: "sending", generation: 1 });
    expect((await suite.db.select().from(printJobs))[0]).toMatchObject({ claimedBy: ctx.agentId });
  });

  it.each(["sent", "failed"] as const)(
    "projects current receipt %s without another handover or retry",
    async (status) => {
      const ctx = await receiptClaimSetup();
      await pulled(ctx);
      const held = (await claimReceipt(ctx))!;
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(
          tx,
          held,
          status === "sent" ? { status } : { status, failureCode: "transport_failed" },
          start,
        ),
      );
      const [job] = await suite.db.select().from(printJobs);
      expect(job).toMatchObject({
        status: status === "sent" ? "done" : "failed",
        attempts: status === "sent" ? 0 : 5,
        deliveredAt: status === "sent" ? start.toISOString() : null,
        lastError: status === "sent" ? null : "transport_failed",
      });
      expect(await pulled(ctx)).toHaveLength(0);
      const before = { ...job };
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(tx, held, { status: "sent" }, expired),
      );
      expect((await suite.db.select().from(printJobs))[0]).toEqual(before);
    },
  );

  it.each([false, true])(
    "expires receipt lease on restart=%s and ends old print eligibility before email retry",
    async (restart) => {
      const ctx = await receiptClaimSetup();
      await pulled(ctx);
      const held = (await claimReceipt(ctx))!;
      if (!restart) {
        expect(
          await withTransaction(suite.db, (tx) =>
            expireInvoiceDeliveryClaims(tx, new Date(start.getTime() + 59999)),
          ),
        ).toBe(0);
        expect((await suite.db.select().from(printJobs))[0]!.status).toBe("printing");
      }
      expect(await expire(restart)).toBe(1);
      expect((await suite.db.select().from(printJobs))[0]).toMatchObject({
        status: "failed",
        attempts: 5,
      });
      expect(await pulled(ctx)).toHaveLength(0);
      const next = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, ctx.sale.saleId, email()),
      );
      expect(next).toMatchObject({ medium: "email", designation: "original", generation: 2 });
      expect(
        await withTransaction(suite.db, (tx) =>
          reportInvoiceDelivery(tx, held, { status: "sent" }, expired),
        ),
      ).toEqual({ updated: false, historical: true });
      expect((await suite.db.select().from(printJobs))[0]).toMatchObject({
        status: "failed",
        attempts: 5,
        deliveredAt: null,
      });
      expect((await rows())[1]).toMatchObject({ status: "queued", designation: "original" });
      expect(await readMail(suite.db, `invoice:${next.id}`)).toMatchObject({ attempts: 0 });
    },
  );

  it("ends a lapsed receipt claim on a mail pass with no mail queued", async () => {
    const ctx = await receiptClaimSetup();
    await pulled(ctx);
    expect(await claimReceipt(ctx)).toBeDefined();
    expect(
      await runInvoiceMailPass({
        db: suite.db,
        now: () => expired,
        readDocument: async () => {
          throw new Error("No email is due");
        },
        send: async () => ({ status: "sent" }),
      }),
    ).toEqual({ processed: false });
    expect((await rows())[0]).toMatchObject({ status: "unknown", failure_code: "timeout" });
    expect((await suite.db.select().from(printJobs))[0]).toMatchObject({
      status: "failed",
      lastError: "timeout",
      attempts: MAX_DELIVERY_ATTEMPTS,
    });
  });

  it.each(["sent", "failed"] as const)(
    "projects latest late receipt %s before retry",
    async (status) => {
      const ctx = await receiptClaimSetup();
      await pulled(ctx);
      const held = (await claimReceipt(ctx))!;
      await expire();
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(
          tx,
          held,
          status === "sent" ? { status } : { status, failureCode: "transport_failed" },
          expired,
        ),
      );
      expect((await suite.db.select().from(printJobs))[0]).toMatchObject({
        status: status === "sent" ? "done" : "failed",
        deliveredAt: status === "sent" ? expired.toISOString() : null,
        attempts: 5,
        lastError: status === "sent" ? null : "timeout",
      });
      expect((await rows())[0]!.status).toBe(status === "sent" ? "sent" : "unknown");
      const next = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, ctx.sale.saleId, email()),
      );
      expect(next.designation).toBe(status === "sent" ? "duplicate" : "original");
    },
  );

  it("keeps the receipt job unchanged for a different agent or job", async () => {
    const ctx = await receiptClaimSetup();
    await pulled(ctx);
    const held = (await claimReceipt(ctx))!;
    const before = (await suite.db.select().from(printJobs))[0];
    for (const bad of [
      { ...held, holder: randomUUID() },
      { ...held, printJobId: randomUUID() },
    ]) {
      expect(
        await withTransaction(suite.db, (tx) =>
          reportInvoiceDelivery(tx, bad, { status: "sent" }, start),
        ),
      ).toEqual({ updated: false, historical: false });
      expect((await suite.db.select().from(printJobs))[0]).toEqual(before);
    }
    expect(
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(tx, held, { status: "sent" }, start),
      ),
    ).toEqual({ updated: true, historical: false });
    expect((await suite.db.select().from(printJobs))[0]!.status).toBe("done");
  });

  /** The printer delete's job and receipt endings and its tombstone write, in one transaction. */
  async function deleteReceiptPrinter(jobId: string, now = start) {
    const [job] = await suite.db.select().from(printJobs).where(eq(printJobs.id, jobId));
    const printerId = job!.printerId;
    await withTransaction(suite.db, async (tx) => {
      const live = await tx.execute<{ print_job_id: string }>(sql`
        select d.print_job_id from invoice_deliveries d
        join print_jobs j on j.id = d.print_job_id
        where j.printer_id = ${printerId} and d.medium = 'receipt'
          and d.status in ('queued', 'sending')`);
      await endDeletedPrinterJobs(tx, printerId);
      await endInvoicePrintDeliveries(
        tx,
        live.rows.map((row) => row.print_job_id),
        now,
      );
      await tx
        .update(printers)
        .set({ active: false, deletedAt: now.toISOString() })
        .where(eq(printers.id, printerId));
    });
    return printerId;
  }
  async function jobById(jobId: string) {
    return (await suite.db.select().from(printJobs).where(eq(printJobs.id, jobId)))[0]!;
  }

  it("answers printer.not_found to a receipt reservation naming a deleted printer's job, before replaying its request key", async () => {
    const sale = await issue();
    const job = await receiptJob(sale.saleId);
    const first = request(job.jobId);
    await withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, first));
    const printerId = await deleteReceiptPrinter(job.jobId);
    // Not a state the delete leaves; it shows a waiting job does not reopen the deleted printer.
    const [seeded] = await suite.db
      .insert(printJobs)
      .values({
        printerId,
        payload: new Uint8Array([27, 64]),
        saleId: sale.saleId,
        receiptCopy: false,
      })
      .returning();
    const before = await rows();
    const jobsBefore = await suite.db.select().from(printJobs);

    for (const input of [first, request(seeded!.id)]) {
      await expect(
        withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, input)),
      ).rejects.toMatchObject({ code: "printer.not_found", params: { id: printerId } });
    }
    await expect(
      withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, request(randomUUID())),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.receipt_invalid" });
    expect(await rows()).toEqual(before);
    expect(await suite.db.select().from(printJobs)).toEqual(jobsBefore);
  });

  it("does not claim a deleted printer's receipt, even with its job seeded back to printing", async () => {
    const ctx = await receiptClaimSetup();
    await pulled(ctx);
    await deleteReceiptPrinter(ctx.job.jobId);
    // Neither state is one the delete leaves; together they isolate the deleted-printer check.
    await suite.db
      .update(invoiceDeliveries)
      .set({ status: "queued" })
      .where(eq(invoiceDeliveries.id, ctx.delivery.id));
    await suite.db
      .update(printJobs)
      .set({ status: "printing", claimedBy: ctx.agentId, claimedAt: start.toISOString() })
      .where(eq(printJobs.id, ctx.job.jobId));
    const before = await rows();
    const job = await jobById(ctx.job.jobId);

    expect(await claimReceipt(ctx)).toBeUndefined();

    expect(await rows()).toEqual(before);
    expect(await jobById(ctx.job.jobId)).toEqual(job);
  });

  it.each(["sent", "failed"] as const)(
    "counts only success after printer deletion and records the first %s report",
    async (status) => {
      const ctx = await receiptClaimSetup();
      const [pulledJob] = await withTransaction(suite.db, (tx) =>
        claimInvoicePrintJobs(tx, ctx.agentId, { visibleKeys: [] }, start),
      );
      const held = { holder: ctx.agentId, printJobId: pulledJob!.id };
      await deleteReceiptPrinter(ctx.job.jobId);
      const ended = await jobById(ctx.job.jobId);
      expect(ended).toMatchObject({
        status: "failed",
        attempts: MAX_DELIVERY_ATTEMPTS,
        lastError: PRINTER_DELETED,
        claimedBy: ctx.agentId,
      });
      const [unknown] = await suite.db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.id, ctx.delivery.id));
      expect(unknown).toMatchObject({
        status: "unknown",
        failureCode: "transport_failed",
        expiredAt: start.toISOString(),
        completedAt: null,
      });
      const outcome: InvoiceDeliveryOutcome =
        status === "sent" ? { status } : { status, failureCode: "transport_failed" };

      expect(
        await withTransaction(suite.db, (tx) => reportInvoiceDelivery(tx, held, outcome, expired)),
      ).toEqual({ updated: status === "sent", historical: false });

      const [reported] = await suite.db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.id, ctx.delivery.id));
      expect(reported).toEqual({
        ...unknown,
        ...(status === "sent"
          ? { status, completedAt: expired.toISOString(), failureCode: null }
          : {}),
        reportedOutcome: status,
        reportedAt: expired.toISOString(),
        reportedFailureCode: status === "sent" ? null : "transport_failed",
      });
      const expectedJob =
        status === "sent"
          ? { ...ended, status: "done", deliveredAt: expired.toISOString(), lastError: null }
          : ended;
      expect(await jobById(ctx.job.jobId)).toEqual(expectedJob);
      expect(
        await withTransaction(suite.db, (tx) =>
          reportInvoiceDelivery(tx, held, { status: "sent" }, expired),
        ),
      ).toEqual({ updated: false, historical: false });
      expect(
        (
          await suite.db
            .select()
            .from(invoiceDeliveries)
            .where(eq(invoiceDeliveries.id, ctx.delivery.id))
        )[0],
      ).toEqual(reported);
      expect(await jobById(ctx.job.jobId)).toEqual(expectedJob);
    },
  );

  it("ends a live receipt whose job had already printed, leaves that job as it was, and refuses its late report", async () => {
    const ctx = await receiptClaimSetup();
    const [pulledJob] = await withTransaction(suite.db, (tx) =>
      claimInvoicePrintJobs(tx, ctx.agentId, { visibleKeys: [] }, start),
    );
    const held = { holder: ctx.agentId, printJobId: pulledJob!.id };
    await suite.db
      .update(printJobs)
      .set({ status: "done", deliveredAt: start.toISOString() })
      .where(eq(printJobs.id, ctx.job.jobId));
    const printed = await jobById(ctx.job.jobId);

    await deleteReceiptPrinter(ctx.job.jobId);

    expect(await jobById(ctx.job.jobId)).toEqual(printed);
    expect((await rows())[0]).toMatchObject({
      status: "unknown",
      failure_code: "transport_failed",
    });
    expect(
      await withTransaction(suite.db, (tx) =>
        reportInvoiceDelivery(
          tx,
          held,
          { status: "failed", failureCode: "transport_failed" },
          expired,
        ),
      ),
    ).toEqual({ updated: false, historical: false });
    expect(await jobById(ctx.job.jobId)).toEqual(printed);
    expect((await rows())[0]).toMatchObject({
      status: "unknown",
      reported_outcome: "failed",
      completed_at: null,
    });
  });

  it.each(["deleted printer", "deletion reason"] as const)(
    "expiry leaves the job of a %s as it was",
    async (fence) => {
      const ctx = await receiptClaimSetup();
      await pulled(ctx);
      await claimReceipt(ctx);
      if (fence === "deleted printer") {
        await deleteReceiptPrinter(ctx.job.jobId);
        await suite.db
          .update(invoiceDeliveries)
          .set({ status: "sending" })
          .where(eq(invoiceDeliveries.id, ctx.delivery.id));
        await suite.db
          .update(printJobs)
          .set({ status: "done", deliveredAt: start.toISOString() })
          .where(eq(printJobs.id, ctx.job.jobId));
      } else {
        await suite.db
          .update(printJobs)
          .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS, lastError: PRINTER_DELETED })
          .where(eq(printJobs.id, ctx.job.jobId));
      }
      const job = await jobById(ctx.job.jobId);

      expect(await expire()).toBe(1);

      expect(await jobById(ctx.job.jobId)).toEqual(job);
      expect((await rows())[0]).toMatchObject({ status: "unknown", failure_code: "timeout" });
    },
  );
});

describe("invoice delivery staff attribution", () => {
  it.each(["email", "a4"] as const)("refuses unattributed %s delivery rows", async (medium) => {
    const sale = await issue();
    await expect(
      withTransaction(suite.db, (tx) =>
        tx.insert(invoiceDeliveries).values({
          saleId: sale.saleId,
          requestKey: randomUUID(),
          medium,
          designation: "original",
          generation: 1,
          personId: null,
          ...(medium === "email" ? { recipient: "customer@example.test" } : {}),
        }),
      ),
    ).rejects.toThrow("CHECK constraint failed: invoice_deliveries_person_ck");
    expect(await rows()).toEqual([]);
  });
});

describe("email delivery recipient rules", () => {
  const plainEmail = () => ({
    requestKey: randomUUID(),
    personId: "staff-one",
    medium: "email" as const,
    recipient: "customer@example.test",
  });

  it("schedules a retry of a refused email with its recipient and staff member", async () => {
    const sale = await issue();
    const delivery = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, plainEmail()),
    );
    await dueAtStart(delivery.id);
    await sendInvoice(start, { status: "failed", failureCode: "transport_failed" });
    const history = await rows();
    expect(history).toHaveLength(2);
    expect(history[1]).toMatchObject({
      sale_id: sale.saleId,
      medium: "email",
      status: "queued",
      designation: "original",
      generation: 2,
      recipient: "customer@example.test",
      person_id: "staff-one",
    });
    expect(await readMail(suite.db, `invoice:${history[1]!.id}`)).toMatchObject({
      params: { attempt: 2 },
      attempts: 0,
    });
  });

  it.each([
    ["an email with no recipient", { medium: "email" as const, recipient: null }],
    ["an A4 delivery with a recipient", { medium: "a4" as const, recipient: "c@example.test" }],
  ])("refuses %s through the email check", async (_label, values) => {
    const sale = await issue();
    const refused = await withTransaction(suite.db, (tx) =>
      tx.insert(invoiceDeliveries).values({
        saleId: sale.saleId,
        requestKey: randomUUID(),
        designation: "original",
        generation: 1,
        personId: "staff-one",
        ...values,
      }),
    ).catch((error: unknown) => error);
    expect(checkFailed(refused, "invoice_deliveries_email_ck")).toBe(true);
    expect(await rows()).toEqual([]);
  });

  it("refuses a second active delivery for one sale and accepts one beside a finished row", async () => {
    const sale = await issue();
    const row = (generation: number, status: "queued" | "sending" | "sent") => ({
      saleId: sale.saleId,
      requestKey: randomUUID(),
      medium: "email" as const,
      designation: "original" as const,
      generation,
      status,
      personId: "staff-one",
      recipient: "customer@example.test",
    });
    await suite.db.insert(invoiceDeliveries).values(row(1, "sent"));
    await suite.db.insert(invoiceDeliveries).values(row(2, "queued"));
    const refused = await withTransaction(suite.db, (tx) =>
      tx.insert(invoiceDeliveries).values(row(3, "sending")),
    ).catch((error: unknown) => error);
    expect(
      refusalOn(refused, UNIQUE_VIOLATION, { table: "invoice_deliveries", columns: ["sale_id"] }),
    ).toBe(true);
    expect((await rows()).map((stored) => stored.status)).toEqual(["sent", "queued"]);
  });
});

describe("receipt delivery correlation key", () => {
  it("refuses an absent job through the declared foreign key", async () => {
    const sale = await issue();
    await expect(
      withTransaction(suite.db, (tx) =>
        tx.insert(invoiceDeliveries).values({
          saleId: sale.saleId,
          requestKey: randomUUID(),
          medium: "receipt",
          designation: "original",
          generation: 1,
          personId: "staff-one",
          printJobId: randomUUID(),
        }),
      ),
    ).rejects.toThrow("FOREIGN KEY constraint failed");
    expect(await rows()).toHaveLength(0);
  });
});

describe("receipt job claim holder", () => {
  it("refuses an absent agent through the job's declared foreign key", async () => {
    const { delivery } = await queuedPrint();
    await expect(
      withTransaction(suite.db, (tx) =>
        tx
          .update(printJobs)
          .set({ claimedBy: randomUUID() })
          .where(eq(printJobs.id, delivery.printJobId!)),
      ),
    ).rejects.toThrow("FOREIGN KEY constraint failed");
    expect(await printOf(delivery.id)).toMatchObject({ claimedBy: null });
  });
});

describe("invoice email automatic retries", () => {
  it("does not automatically retry a definite receipt refusal", async () => {
    const sale = await issue();
    const [agent] = await suite.db
      .insert(printAgents)
      .values({
        name: "Receipt agent",
        tokenHash: "scrypt$retry-fixture",
      })
      .returning();
    const delivery = await withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Receipt",
        transport: "network_tcp",
        host: "printer.test",
      });
      const job = await enqueuePrintJob(tx, printer.id, new Uint8Array([27, 64]), null, {
        saleId: sale.saleId,
        receiptCopy: false,
      });
      return reserveInvoiceDelivery(tx, sale.saleId, {
        requestKey: randomUUID(),
        personId: "staff-one",
        medium: "receipt",
        printJobId: job.jobId,
      });
    });
    const claimAt = new Date("2026-12-01T00:00:00.000Z");
    const printJobId = delivery.printJobId!;
    await suite.db
      .update(printJobs)
      .set({ status: "printing", claimedBy: agent!.id, createdAt: claimAt.toISOString() })
      .where(eq(printJobs.id, printJobId));
    const claim = await withTransaction(suite.db, (tx) =>
      claimInvoiceReceipt(tx, printJobId, agent!.id, claimAt),
    );
    await withTransaction(suite.db, (tx) =>
      reportInvoiceDelivery(
        tx,
        claim!,
        { status: "failed", failureCode: "transport_failed" },
        new Date("2026-12-01T00:00:01.000Z"),
      ),
    );
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({ status: "failed", medium: "receipt" });
    expect((await suite.db.select().from(printJobs))[0]).toMatchObject({
      status: "failed",
      attempts: 5,
    });
  });

  it.each(["sent", "unknown"] as const)("never automatically retries %s", async (status) => {
    const { delivery } = await queued();
    await sendInvoice(start, status === "sent" ? { status } : { status, failureCode: "timeout" });
    expect(await rows()).toMatchObject([{ status }]);
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      status,
      attempts: 1,
    });
    expect(await sendInvoice(expired, { status: "sent" })).toEqual({ processed: false });
  });

  it("keeps a duplicate's designation through a refusal and later acceptance", async () => {
    const { sale } = await queued();
    await sendInvoice(start, { status: "sent" });
    const copy = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    await dueAtStart(copy.id);
    await sendInvoice(start, { status: "failed", failureCode: "transport_failed" });
    const retry = (await rows())[2]!;
    expect(retry).toMatchObject({ status: "queued", designation: "duplicate", generation: 3 });
    expect(await readMail(suite.db, `invoice:${retry.id}`)).toMatchObject({
      params: { attempt: 2 },
      attempts: 0,
    });
    await sendInvoice(new Date("2026-10-07T12:00:05.000Z"), { status: "sent" });
    expect((await rows())[2]).toMatchObject({ status: "sent", designation: "duplicate" });
    expect(await readMail(suite.db, `invoice:${retry.id}`)).toMatchObject({
      params: { attempt: 2 },
      attempts: 1,
    });
    expect(await rows()).toHaveLength(3);
  });

  it("rolls back the refusal and scheduled retry with their caller", async () => {
    const { delivery } = await queued();
    await claimMailAt(delivery.id, start.toISOString());
    const before = await rows();
    const mail = await suite.db.select().from(outgoingMail);
    await expect(
      withTransaction(suite.db, async (tx) => {
        await settleInvoiceEmail(
          tx,
          delivery,
          1,
          { status: "failed", failureCode: "transport_failed" },
          start,
        );
        expect(await tx.select().from(invoiceDeliveries)).toHaveLength(2);
        throw new Error("Caller refused");
      }),
    ).rejects.toThrow("Caller refused");
    expect(await rows()).toEqual(before);
    expect(await suite.db.select().from(outgoingMail)).toEqual(mail);
  });
});

const documentFor = async (
  tx: import("@waitron/db").Transaction,
  delivery: { saleId: string; designation: string },
) => {
  const [sale] = await tx.select().from(sales).where(eq(sales.id, delivery.saleId));
  return {
    ...documentFixture,
    duplicate: false,
    result: {
      ...documentFixture.result,
      issuedAt: sale!.issuedAt,
    },
  };
};

function sendInvoice(now: Date, outcome: InvoiceDeliveryOutcome) {
  return runInvoiceMailPass({
    db: suite.db,
    now: () => now,
    readDocument: documentFor,
    send: async () => outcome,
  });
}

function runInvoiceMailPass(
  deps: Parameters<typeof invoiceMail>[0] & {
    now: () => Date;
    send(message: {
      recipient: string;
      document: ReceiptDocumentInput;
      privacy?: InvoiceEmailPrivacy;
      sent: Parameters<MailTransport>[1];
    }): Promise<InvoiceDeliveryOutcome>;
    signal?: AbortSignal;
  },
) {
  let content!: Omit<Parameters<typeof deps.send>[0], "recipient" | "sent">;
  const options: MailSenderDeps = {
    ...deps,
    signal: deps.signal ?? new AbortController().signal,
    owners: [
      invoiceMail({
        ...deps,
        render: async (message) => {
          content = message;
          return deps.render === undefined
            ? { subject: "Invoice", text: "Invoice attached" }
            : deps.render(message);
        },
      }),
    ],
    isPrimary: () => true,
    log: () => {},
    resolveDelivery: async () => ({
      mode: "smtp",
      smtp: { url: "smtp://mail.example.test", from: "sender@example.test" },
    }),
    send: async (_smtp, message) => {
      const outcome = await deps.send({ ...content, recipient: String(message.to), sent: message });
      if (outcome.status === "sent") return outcome;
      if (outcome.status === "failed") {
        return { status: "rejected", reason: "email.test_refused", serverRefused: true };
      }
      return {
        status: "unknown",
        reason: outcome.failureCode === "timeout" ? "email.test_timeout" : "email.test_refused",
      };
    },
  };
  return runMailPass(options);
}

async function claimMailAt(id: string, at: string) {
  await withTransaction(suite.db, async (tx) => {
    const delivery = await startInvoiceEmail(tx, id);
    await tx
      .update(outgoingMail)
      .set({
        status: "sending",
        claimToken: randomUUID(),
        claimedAt: at,
        recipient: delivery!.recipient,
        attempts: 1,
      })
      .where(eq(outgoingMail.dedupeKey, `invoice:${id}`));
  });
}

describe("invoice mail pass", () => {
  it("can send an invoice after its claim transaction failed once", async () => {
    const { delivery } = await queued();
    let now = start;
    const pass = () =>
      runInvoiceMailPass({
        db: suite.db,
        now: () => now,
        readDocument: documentFor,
        send: async () => ({ status: "sent" }),
      });
    await suite.db.execute(sql`create trigger refuse_invoice_mail_claim
      before update of status on invoice_deliveries when new.status = 'sending'
      begin select raise(abort, 'Claim write failed'); end`);
    try {
      expect(await pass()).toMatchObject({ processed: true, subjectId: delivery.id });
    } finally {
      await suite.db.execute(sql`drop trigger refuse_invoice_mail_claim`);
    }
    expect((await rows())[0]).toMatchObject({ status: "queued" });
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      status: "pending",
      attempts: 0,
      finishedAt: null,
      nextAttemptAt: "2026-10-07T12:00:05.000Z",
    });
    now = new Date("2026-10-07T12:00:05.000Z");
    await pass();
    expect((await rows())[0]).toMatchObject({ status: "sent" });
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      status: "sent",
      params: { attempt: 1 },
    });
  });

  it.each(["queued", "released"] as const)(
    "frees the sale if a %s mail reaches its seven-day deadline",
    async (state) => {
      const { sale, delivery } = await queued();
      const controller = new AbortController();
      const options = {
        db: suite.db,
        readDocument: documentFor,
        send: async () => ({ status: "sent" as const }),
      };
      if (state === "released") {
        await runInvoiceMailPass({
          ...options,
          now: () => start,
          signal: controller.signal,
          readDocument: async (tx, delivery) => {
            controller.abort();
            return documentFor(tx, delivery);
          },
        });
        expect((await rows())[0]).toMatchObject({ status: "sending" });
        expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
          status: "pending",
          claimToken: null,
          attempts: 0,
        });
      }
      await runInvoiceMailPass({ ...options, now: () => new Date("2026-10-14T12:00:00.000Z") });
      expect((await rows())[0]).toMatchObject({
        status: "failed",
        failure_code: "transport_failed",
      });
      expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
        status: "expired",
        attempts: 0,
      });
      const next = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, email()),
      );
      expect(next).toMatchObject({ status: "queued", generation: 2 });
    },
  );

  it("preserves the retry number across five refusals and starts a person's request at one", async () => {
    const { sale } = await queued();
    for (const [index, seconds] of [0, 5, 35, 155, 755].entries()) {
      const pending = (await rows())[index]!;
      expect(await readMail(suite.db, `invoice:${pending.id}`)).toMatchObject({
        status: "pending",
        params: { attempt: index + 1 },
      });
      await runInvoiceMailPass({
        db: suite.db,
        now: () => new Date(start.getTime() + seconds * 1_000),
        readDocument: documentFor,
        send: async () => ({ status: "failed", failureCode: "transport_failed" }),
      });
    }
    const history = await rows();
    expect(history.map((row) => row.status)).toEqual(Array(5).fill("failed"));
    for (const [index, delivery] of history.entries()) {
      expect(delivery).toMatchObject({
        generation: index + 1,
        sale_id: sale.saleId,
        reported_outcome: "failed",
        reported_failure_code: "transport_failed",
        reported_at: new Date(start.getTime() + [0, 5, 35, 155, 755][index]! * 1_000).toISOString(),
      });
      expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
        attempts: 1,
        params: { attempt: index + 1 },
      });
    }
    expect(await suite.db.select().from(outgoingMail)).toHaveLength(5);
    const next = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    expect(await readMail(suite.db, `invoice:${next.id}`)).toMatchObject({
      status: "pending",
      params: { attempt: 1 },
    });
  });

  it.each([
    ["mail.address_refused", 1],
    ["mail.relay_allowance_exhausted", 1],
    ["email.test_refused", 2],
  ] as const)(
    "after a %s refusal leaves %i attempt(s), failed first",
    async (failureCode, attempts) => {
      const { delivery } = await queued();
      await claimMailAt(delivery.id, start.toISOString());
      const mail = (await readMail(suite.db, `invoice:${delivery.id}`))!;
      const owner = invoiceMail({ db: suite.db, readDocument: documentFor });
      await withTransaction(suite.db, async (tx) => {
        const [sending] = await tx
          .select()
          .from(invoiceDeliveries)
          .where(eq(invoiceDeliveries.id, delivery.id));
        await owner.settle(
          tx,
          mail,
          { status: "rejected", failureCode, serverRefused: true },
          start,
          sending,
        );
      });
      const history = await rows();
      expect(history[0]).toMatchObject({ status: "failed", reported_outcome: "failed" });
      expect(history).toHaveLength(attempts);
      expect(await suite.db.select().from(outgoingMail)).toHaveLength(attempts);
    },
  );

  it("ends a fresh invoice mail claim as uncertain when boot abandons it", async () => {
    const { delivery } = await queued();
    await claimMailAt(delivery.id, start.toISOString());
    await withTransaction(suite.db, (tx) =>
      abandonMailClaims(tx, [invoiceMail({ db: suite.db, readDocument: documentFor })], start),
    );
    expect((await rows())[0]).toMatchObject({
      status: "unknown",
      failure_code: "timeout",
      expired_at: start.toISOString(),
    });
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      status: "unknown",
      failureCode: "mail.claim_abandoned",
    });
  });

  it("expires abandoned claims before selecting new work without replaying them", async () => {
    const { delivery } = await queued();
    await claimMailAt(delivery.id, start.toISOString());
    const options = {
      db: suite.db,
      readDocument: documentFor,
      send: async (): Promise<InvoiceDeliveryOutcome> => {
        throw new Error("Uncertain replay");
      },
    };
    expect(
      await runInvoiceMailPass({ ...options, now: () => new Date(start.getTime() + 59_999) }),
    ).toEqual({ processed: false });
    expect((await rows())[0]!.status).toBe("sending");
    expect(await runInvoiceMailPass({ ...options, now: () => expired })).toEqual({
      processed: true,
      mailId: null,
      subjectId: null,
    });
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({
      status: "unknown",
      failure_code: "timeout",
    });
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      attempts: 1,
      params: { attempt: 1 },
    });
  });

  it("marks the submitted document as a duplicate from delivery history", async () => {
    const { sale } = await queued();
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      send: async () => ({ status: "sent" }),
    });
    const copy = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    await dueAtStart(copy.id);
    let sent: Parameters<MailTransport>[1] | undefined;
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      render: composeInvoiceEmail,
      send: async (message) => {
        sent = message.sent;
        return { status: "sent" };
      },
    });
    expect(sent!.text).toBe("La Buena\nFactura FF/1 · DUPLICADO\nTotal\n19,69 €");
    const [attachment] = sent!.attachments as { content: Uint8Array }[];
    expect(await pdfText(attachment!.content)).toContain("DUPLICADO");
    expect((await rows())[1]).toMatchObject({
      id: copy.id,
      status: "sent",
      designation: "duplicate",
    });
  });

  it.each(["theme", "department", "untrusted", "failed read"])(
    "delivers the PDF with its selected logo: %s",
    async (kind) => {
      const readable = kind === "theme" || kind === "department";
      await queued();
      const own = kind === "department";
      const size = own ? { width: 200, height: 800 } : { width: 800, height: 200 };
      const source = await samplePreparedImage(size);
      const { image } = await withTransaction(suite.db, (tx) =>
        media.uploadImage(tx, { image: source, names: { en: "Logo" } }),
      );
      await putThemeInUse(suite.db, own ? {} : { light: image.filename });
      const raster = { widthDots: 8, heightDots: 1, bits: new Uint8Array([64]) };
      const log = vi.fn();
      const failure =
        kind === "failed read" &&
        vi.spyOn(media, "readCurrentImage").mockRejectedValueOnce(new Error("unavailable"));
      let sent: Parameters<MailTransport>[1] | undefined;
      try {
        await runInvoiceMailPass({
          db: suite.db,
          log,
          now: () => start,
          readDocument: async (tx, delivery) => ({
            ...(await documentFor(tx, delivery)),
            receipt: { ...documentFixture.receipt, logo: image.filename },
            logo: kind === "untrusted" ? null : raster,
          }),
          render: composeInvoiceEmail,
          send: async (message) => {
            sent = message.sent;
            return { status: "sent" };
          },
        });
      } finally {
        if (failure) failure.mockRestore();
      }
      if (failure) expect(log).toHaveBeenCalledWith("warn", "invoice.logo_unavailable");
      expect(sent?.attachments?.[0]).toMatchObject({ contentType: "application/pdf" });
      expect(sent?.attachments).toHaveLength(readable ? 2 : 1);
      if (readable) {
        expect(sent?.html).toContain(`width="${own ? 15 : 120}" height="36"`);
        expect(sent?.attachments?.[1]).toMatchObject({ cid: "logo@waitron", filename: "logo.png" });
      }
    },
  );

  it("rebuilds a paid email as a duplicate without changing the original delivery", async () => {
    const { delivery } = await queued();
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      send: async () => ({ status: "sent" }),
    });
    const original = (await rows())[0];
    const saved = (await readMail(suite.db, `invoice:${delivery.id}`))!;
    const owner = invoiceMail({ db: suite.db, readDocument: documentFor });
    const mail = { ...saved, notAfter: "2026-12-03T10:00:00.000Z" };
    const prepared = await owner.readRetry?.(suite.db, mail);
    expect(prepared?.prepared.designation).toBe("duplicate");
    const message = await owner.compose(prepared!.prepared, mail);
    const notice = message.staffNotice;
    if (notice?.class !== "invoice") throw new Error("Expected a paid invoice");
    expect(notice.expiresAt).toBe(mail.notAfter);
    expect(await pdfText(notice.pdf.bytes)).toContain("DUPLICADO");
    expect(await rows()).toEqual([original]);
  });

  it("sanitises a projection failure without a send or an automatic replay", async () => {
    await queued();
    let transported = false;
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: async () => {
        throw new Error("Saved customer private data");
      },
      send: async () => {
        transported = true;
        return { status: "sent" };
      },
    });
    expect(transported).toBe(false);
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({
      status: "unknown",
      failure_code: "transport_failed",
      reported_outcome: "unknown",
    });
    expect(JSON.stringify(await rows())).not.toContain("private data");
  });

  it("sends the privacy facts as stored, changed and cleared between passes", async () => {
    const { sale, delivery } = await queued();
    const filed: FiledReceipt = { verificationUrl: "https://example.com/verify", vatBreakdown: [] };
    const backend = { filedReceiptFor: async () => filed } as unknown as FiscalBackend;
    const sent: unknown[] = [];
    const pass = () =>
      runInvoiceMailPass({
        db: suite.db,
        now: () => start,
        readDocument: documentFor,
        readPrivacy: (tx, queuedEmail) => readInvoiceEmailPrivacy(backend, tx, queuedEmail.saleId),
        send: async (message) => {
          sent.push(message.privacy);
          return { status: "sent" };
        },
      });
    const store = (privacyEmail: string | null, privacyNoticeUrl: string | null) =>
      withTransaction(suite.db, (tx) =>
        savePrivacyContact(tx, { privacyEmail, privacyNoticeUrl }, null),
      );
    const queueCopy = async () => {
      const copy = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, email()),
      );
      await dueAtStart(copy.id);
      return copy.id;
    };

    await store("privacy@example.com", "https://example.com/privacy");
    expect(await pass()).toEqual({
      processed: true,
      mailId: expect.any(String),
      subjectId: delivery.id,
    });
    await store("rights@example.com", "https://example.com/rights");
    const second = await queueCopy();
    expect(await pass()).toEqual({
      processed: true,
      mailId: expect.any(String),
      subjectId: second,
    });
    await store(null, null);
    const third = await queueCopy();
    expect(await pass()).toEqual({ processed: true, mailId: expect.any(String), subjectId: third });

    expect(sent).toEqual([
      {
        privacyEmail: "privacy@example.com",
        privacyNoticeUrl: "https://example.com/privacy",
        taxRecord: true,
      },
      {
        privacyEmail: "rights@example.com",
        privacyNoticeUrl: "https://example.com/rights",
        taxRecord: true,
      },
      { privacyEmail: null, privacyNoticeUrl: null, taxRecord: true },
    ]);
  });

  it("sanitises a privacy read failure without a send or an automatic replay", async () => {
    await queued();
    let transported = false;
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      readPrivacy: async () => {
        throw new Error("Saved customer private data");
      },
      send: async () => {
        transported = true;
        return { status: "sent" };
      },
    });
    expect(transported).toBe(false);
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({
      status: "unknown",
      failure_code: "transport_failed",
      reported_outcome: "unknown",
    });
    expect(JSON.stringify(await rows())).not.toContain("private data");
  });

  it("reads the privacy facts after the document, in its transaction, and sends them", async () => {
    const { sale, delivery } = await queued();
    const privacy = {
      privacyNoticeUrl: "https://example.com/privacy",
      privacyEmail: "privacy@example.com",
      taxRecord: true,
    };
    const reads: { read: string; saleId: string; stored?: unknown }[] = [];
    const sent: unknown[] = [];
    let outsideWrite: Promise<unknown> | undefined;
    // Bound here, outside the pass, so the write queues as another caller's rather than the body's.
    const writeOutside = AsyncResource.bind(() =>
      withTransaction(suite.db, (outside) =>
        savePrivacyContact(outside, { privacyEmail: "privacy@example.com" }, null),
      ),
    );
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: async (tx, delivery) => {
        reads.push({ read: "document", saleId: delivery.saleId });
        // Queued behind the projection's write turn: a second transaction would let it in first.
        outsideWrite = writeOutside();
        return documentFor(tx, delivery);
      },
      readPrivacy: async (tx, delivery) => {
        const read: (typeof reads)[number] = { read: "privacy", saleId: delivery.saleId };
        reads.push(read);
        read.stored = (await readPrivacyContact(tx))?.privacyEmail;
        return privacy;
      },
      send: async (message) => {
        sent.push(message.privacy);
        return { status: "sent" };
      },
    });
    expect(await outsideWrite).toEqual({
      privacyNoticeUrl: null,
      privacyEmail: "privacy@example.com",
    });
    expect(reads).toEqual([
      { read: "document", saleId: sale.saleId },
      { read: "privacy", saleId: sale.saleId, stored: null },
    ]);
    expect(sent).toEqual([privacy]);
    expect((await rows())[0]).toMatchObject({ status: "sent" });
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      status: "sent",
      params: { attempt: 1 },
    });
  });
  async function within<T>(promise: Promise<T>): Promise<T> {
    let timer!: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([
        promise,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => reject(new Error("Worker operation exceeded 5 seconds")), 5000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  it("commits the claim before transport and serves another sale while the send waits", async () => {
    const { sale, delivery } = await queued();
    let answer!: (outcome: InvoiceDeliveryOutcome) => void;
    const waiting = new Promise<InvoiceDeliveryOutcome>((resolve) => {
      answer = resolve;
    });
    let started!: () => void;
    const sending = new Promise<void>((resolve) => {
      started = resolve;
    });
    let submitted: { recipient: string; document: ReceiptDocumentInput } | undefined;
    const work = runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      send: async (message) => {
        submitted = message;
        started();
        return waiting;
      },
    });
    try {
      await within(
        Promise.race([
          sending,
          work.then(() => {
            throw new Error("Worker ended before transport");
          }),
        ]),
      );
      expect((await rows())[0]).toMatchObject({
        status: "sending",
      });
      expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
        status: "sending",
        attempts: 1,
        claimToken: expect.any(String),
        claimedAt: start.toISOString(),
      });
      expect(submitted).toMatchObject({
        recipient: "customer@example.test",
        document: { duplicate: false },
      });
      expect(submitted!.document.result.issuedAt).toBe("2026-10-07T12:00:00.000Z");
      const [series] = await suite.db.select().from(invoiceSeries);
      const modules = enabledModules(
        ALL_MODULES,
        venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "GB-vat"),
      );
      const backend = fiscalSlot(modules, null).makeBackend({
        db: suite.db,
        clock,
        environment: "preproduction",
      });
      const another = await within(
        withTransaction(suite.db, (tx) =>
          recordSale(tx, backend, {
            operationDescription: "Sale on premises",
            origin: jobOrigin("operator_script"),
            nodeId: nodeId(series!.nodeId),
            seriesId: seriesId(series!.id),
            locale: "es-ES",
            invoiceLocales: ["es-ES"],
            total: "1.00",
            lines: [
              {
                lineNo: 1,
                name: "Tea",
                descriptions: { "es-ES": "Black tea" },
                quantity: "1",
                unitPrice: "1.00",
                vatRate: "0",
                lineTotal: "1.00",
              },
            ],
            clock,
            settlement: { kind: "deferred" },
            counterparty: { taxId: "12345678Z", legalName: "Another customer", countryCode: "ES" },
            recipientAddress: "Saved address",
          }),
        ),
      );
      expect(another.saleId).not.toBe(sale.saleId);
      expect(await suite.db.select().from(sales)).toHaveLength(2);
      expect(
        await runInvoiceMailPass({
          db: suite.db,
          now: () => start,
          readDocument: documentFor,
          send: async () => {
            throw new Error("Duplicate transport");
          },
        }),
      ).toEqual({ processed: false });
    } finally {
      answer({ status: "sent" });
      await work;
    }
    expect((await rows())[0]).toMatchObject({
      id: delivery.id,
      status: "sent",
      reported_outcome: "sent",
    });
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      status: "sent",
      attempts: 1,
      params: { attempt: 1 },
    });
  });

  it("does not claim another medium or an email before its due time", async () => {
    const { delivery } = await queued();
    const options = {
      db: suite.db,
      now: () => new Date(start.getTime() - 1),
      readDocument: documentFor,
      send: async (): Promise<InvoiceDeliveryOutcome> => {
        throw new Error("Early transport");
      },
    };
    expect(await runInvoiceMailPass(options)).toEqual({ processed: false });
    expect((await rows())[0]).toMatchObject({ id: delivery.id, status: "queued" });
    await suite.db
      .update(invoiceDeliveries)
      .set({ medium: "a4", recipient: null })
      .where(eq(invoiceDeliveries.id, delivery.id));
    expect(await runInvoiceMailPass({ ...options, now: () => start })).toEqual({
      processed: true,
      mailId: expect.any(String),
      subjectId: delivery.id,
    });
    expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
      status: "cancelled",
    });
    expect((await rows())[0]).toMatchObject({ status: "queued" });
  });

  it("retries the customer's original email after a refused send and clearing the payment address", async () => {
    const db = suite.db;
    const origin = { source: "customer", deviceId: null } as const;
    const { saleId } = await issue(false, origin);
    const recipient = email().recipient;
    await withTransaction(db, async (tx) => {
      const order = await seedWorkingOrder(tx, origin);
      const [payment] = await tx
        .insert(billPayments)
        .values({
          ...origin,
          workingOrderId: order.id,
          submissionId: randomUUID(),
          fingerprint: "order",
          kind: "contribution",
          method: "card",
          applied: 100,
          tip: 0,
          state: "received",
          receivedAt: start.toISOString(),
          receiptEmail: recipient,
        })
        .returning();
      await settleSale(tx, {
        saleId,
        tenders: [
          {
            billPaymentId: payment!.id,
            method: "card",
            amount: "1.00",
            tipAmount: "0.00",
            settledAt: start,
          },
        ],
      });
      const [delivery] = await tx
        .insert(invoiceDeliveries)
        .values({
          saleId,
          requestKey: randomUUID(),
          generation: 1,
          medium: "email",
          designation: "original",
          status: "sending",
          recipient,
        })
        .returning();
      await tx
        .update(billPayments)
        .set({ receiptEmail: null })
        .where(eq(billPayments.id, payment!.id));
      await settleInvoiceEmail(
        tx,
        delivery!,
        1,
        { status: "failed", failureCode: "transport_failed" },
        start,
      );
    });
    const sent: string[] = [];
    await runInvoiceMailPass({
      db,
      now: () => new Date(start.getTime() + 5000),
      readDocument: documentFor,
      send: async (message) => {
        sent.push(message.recipient);
        return { status: "sent" };
      },
    });
    expect(sent).toEqual([recipient]);
    expect(await rows()).toMatchObject([
      { status: "failed" },
      { status: "sent", designation: "original", person_id: null },
    ]);
  });

  it("records a certain refusal and claims its scheduled retry only when due", async () => {
    const { delivery } = await queued();
    const first = await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      send: async () => ({ status: "failed", failureCode: "transport_failed" }),
    });
    expect(first).toEqual({ processed: true, mailId: expect.any(String), subjectId: delivery.id });
    const [refused, retry] = await rows();
    expect(await rows()).toMatchObject([{ status: "failed" }, { status: "queued" }]);
    expect(await readMail(suite.db, `invoice:${refused!.id}`)).toMatchObject({
      attempts: 1,
      params: { attempt: 1 },
    });
    expect(await readMail(suite.db, `invoice:${retry!.id}`)).toMatchObject({
      attempts: 0,
      params: { attempt: 2 },
      nextAttemptAt: "2026-10-07T12:00:05.000Z",
    });
    const options = {
      db: suite.db,
      readDocument: documentFor,
      send: async (): Promise<InvoiceDeliveryOutcome> => ({ status: "sent" }),
    };
    expect(
      await runInvoiceMailPass({ ...options, now: () => new Date("2026-10-07T12:00:04.999Z") }),
    ).toEqual({ processed: false });
    expect(
      await runInvoiceMailPass({ ...options, now: () => new Date("2026-10-07T12:00:05.000Z") }),
    ).toEqual({ processed: true, mailId: expect.any(String), subjectId: (await rows())[1]!.id });
    expect((await rows())[1]).toMatchObject({
      status: "sent",
      designation: "original",
      completed_at: "2026-10-07T12:00:05.000Z",
    });
  });

  it("turns an unexpected transport throw into sanitised uncertainty without replay", async () => {
    await queued();
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      send: async () => {
        throw new Error("smtp://private:secret@host customer@example.test");
      },
    });
    expect(await rows()).toHaveLength(1);
    expect((await rows())[0]).toMatchObject({
      status: "unknown",
      failure_code: "transport_failed",
      reported_failure_code: "transport_failed",
    });
    expect(JSON.stringify(await rows())).not.toContain("private:secret");
  });

  it("ignores a refusal from a mail claim whose token was replaced", async () => {
    const { delivery } = await queued();
    const queueKey = `invoice:${delivery.id}`;
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      send: async () => {
        await suite.db
          .update(outgoingMail)
          .set({ claimToken: "replacement-claim" })
          .where(eq(outgoingMail.dedupeKey, queueKey));
        return { status: "failed", failureCode: "transport_failed" };
      },
    });
    expect(await rows()).toMatchObject([
      { id: delivery.id, status: "sending", reported_at: null, reported_outcome: null },
    ]);
    expect(await readMail(suite.db, queueKey)).toMatchObject({
      status: "sending",
      claimToken: "replacement-claim",
    });
    expect(await suite.db.select().from(outgoingMail)).toHaveLength(1);
  });

  it.each([
    { sameToken: true, outcome: "sent", withRetry: true },
    { sameToken: false, outcome: "sent", withRetry: true },
    { sameToken: true, outcome: "failed", withRetry: true },
    { sameToken: true, outcome: "failed", withRetry: false },
  ] as const)(
    "settles an expired mail result ($outcome, same token $sameToken, newer attempt $withRetry)",
    async ({ sameToken, outcome, withRetry }) => {
      const { sale, delivery } = await queued();
      let answer!: (outcome: InvoiceDeliveryOutcome) => void;
      let started!: () => void;
      const sending = new Promise<void>((resolve) => {
        started = resolve;
      });
      const waiting = new Promise<InvoiceDeliveryOutcome>((resolve) => {
        answer = resolve;
      });
      const work = runInvoiceMailPass({
        db: suite.db,
        now: () => start,
        readDocument: documentFor,
        send: async () => {
          started();
          return waiting;
        },
      });
      let nextBefore: Awaited<ReturnType<typeof rows>>[number] | undefined;
      try {
        await within(
          Promise.race([
            sending,
            work.then(() => {
              throw new Error("Worker ended before transport");
            }),
          ]),
        );
        await within(
          runInvoiceMailPass({
            db: suite.db,
            now: () => expired,
            readDocument: documentFor,
            send: async () => {
              throw new Error("An abandoned claim cannot send again");
            },
          }),
        );
        if (!sameToken) {
          await suite.db
            .update(outgoingMail)
            .set({ claimToken: randomUUID() })
            .where(eq(outgoingMail.dedupeKey, `invoice:${delivery.id}`));
        }
        if (withRetry) {
          await withTransaction(suite.db, (tx) => reserveInvoiceDelivery(tx, sale.saleId, email()));
          nextBefore = (await rows())[1]!;
          expect(nextBefore).toMatchObject({ status: "queued", reported_at: null });
        }
      } finally {
        answer(
          outcome === "sent"
            ? { status: outcome }
            : {
                status: outcome,
                failureCode: "transport_failed",
              },
        );
        await work;
      }
      const [abandoned, ...newer] = await rows();
      const countedLate = sameToken && outcome === "sent";
      expect(abandoned).toMatchObject({
        status: countedLate ? "sent" : "unknown",
        failure_code: countedLate ? null : "timeout",
        reported_outcome: sameToken ? outcome : null,
      });
      expect(newer).toEqual(
        withRetry ? [countedLate ? { ...nextBefore, designation: "duplicate" } : nextBefore] : [],
      );
      expect(await readMail(suite.db, `invoice:${delivery.id}`)).toMatchObject({
        status: "unknown",
        failureCode: "mail.claim_abandoned",
      });
    },
  );
  it("sends, as after a backward step, a queued email whose next attempt lies 400 days ahead on the worker's next pass", async () => {
    const { delivery } = await queued();
    await suite.db.execute(
      sql`update outgoing_mail set next_attempt_at = ${new Date(start.getTime() + 400 * 86_400_000).toISOString()} where subject_id = ${delivery.id}`,
    );
    const sent: string[] = [];
    expect(
      await runInvoiceMailPass({
        db: suite.db,
        now: () => start,
        readDocument: documentFor,
        send: async () => {
          sent.push(delivery.id);
          return { status: "sent" };
        },
      }),
    ).toEqual({ processed: true, mailId: expect.any(String), subjectId: delivery.id });
    expect(sent).toEqual([delivery.id]);
  });

  it("expires on the worker's next pass, as after a backward step, a claim taken 400 days ahead", async () => {
    const { delivery } = await queued();
    await claimMailAt(delivery.id, new Date(start.getTime() + 400 * 86_400_000).toISOString());
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      send: async (): Promise<InvoiceDeliveryOutcome> => {
        throw new Error("Uncertain replay");
      },
    });
    expect(await rows()).toMatchObject([{ status: "unknown", failure_code: "timeout" }]);
  });
});

it("does not join the write queue while invoice email has no due work", async () => {
  await issue();
  let entered!: () => void;
  let release!: () => void;
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writer = withTransaction(suite.db, async (tx) => {
    await tx.update(taxpayer).set({ legalName: "Writing beside idle email" });
    entered();
    await gate;
  });
  await started;
  const pass = runInvoiceMailPass({
    db: suite.db,
    now: () => start,
    readDocument: async () => {
      throw new Error("Idle cannot read a document");
    },
    send: async () => {
      throw new Error("Idle cannot send");
    },
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    expect(
      await Promise.race([
        pass,
        new Promise<null>((resolve) => {
          timer = setTimeout(() => resolve(null), 500);
        }),
      ]),
    ).toEqual({ processed: false });
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    release();
    await writer;
    await pass;
  }
});

async function pdfText(bytes: Uint8Array): Promise<string> {
  const loading = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: false });
  try {
    const page = await (await loading.promise).getPage(1);
    const content = await page.getTextContent();
    return content.items.flatMap((item) => ("str" in item ? [item.str] : [])).join(" ");
  } finally {
    await loading.destroy();
  }
}

describe("an invoice email whose success is reported after it was given up", () => {
  /** The first email's claim lapsed while sending, then staff asked for another original by email. */
  async function lapsedThenRetried() {
    const { sale, delivery } = await queued();
    await claimMailAt(delivery.id, start.toISOString());
    await withTransaction(suite.db, (tx) => abandonInvoiceEmail(tx, delivery.id, expired));
    const retry = await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, sale.saleId, email()),
    );
    await dueAtStart(retry.id);
    expect(retry).toMatchObject({ designation: "original", generation: 2 });
    return { first: delivery, retry };
  }
  const reportLate = (
    delivery: { id: string; generation: number },
    outcome: InvoiceDeliveryOutcome,
  ) => withTransaction(suite.db, (tx) => settleInvoiceEmail(tx, delivery, 1, outcome, expired));

  it("counts the first email as the original and sends the queued retry as a duplicate", async () => {
    const { first, retry } = await lapsedThenRetried();

    await reportLate(first, { status: "sent" });

    expect(await rows()).toMatchObject([
      {
        id: first.id,
        status: "sent",
        completed_at: expired.toISOString(),
        failure_code: null,
        reported_outcome: "sent",
      },
      { id: retry.id, status: "queued", designation: "duplicate" },
    ]);
    let sent: Parameters<MailTransport>[1] | undefined;
    await runInvoiceMailPass({
      db: suite.db,
      now: () => start,
      readDocument: documentFor,
      render: composeInvoiceEmail,
      send: async (message) => {
        sent = message.sent;
        return { status: "sent" };
      },
    });
    expect(sent!.text).toBe("La Buena\nFactura FF/1 · DUPLICADO\nTotal\n19,69 €");
    const [attachment] = sent!.attachments as { content: Uint8Array }[];
    expect(await pdfText(attachment!.content)).toContain("DUPLICADO");
    expect((await rows())[1]).toMatchObject({
      id: retry.id,
      status: "sent",
      designation: "duplicate",
    });
  });

  it.each(["sending", "sent"] as const)(
    "counts the first email as the original and leaves a retry already %s an original",
    async (retryState) => {
      const { first, retry } = await lapsedThenRetried();
      if (retryState === "sending") await claimMailAt(retry.id, start.toISOString());
      else await sendInvoice(start, { status: "sent" });
      expect((await rows())[1]).toMatchObject({ status: retryState });

      await reportLate(first, { status: "sent" });

      expect(await rows()).toMatchObject([
        { id: first.id, status: "sent", completed_at: expired.toISOString() },
        { id: retry.id, status: retryState, designation: "original" },
      ]);
    },
  );

  it("retries a refused retry, already being sent when the first email was counted, as a duplicate", async () => {
    const { first, retry } = await lapsedThenRetried();
    await claimMailAt(retry.id, start.toISOString());
    await reportLate(first, { status: "sent" });

    await reportLate(retry, { status: "failed", failureCode: "transport_failed" });

    expect(await rows()).toMatchObject([
      { id: first.id, status: "sent" },
      { id: retry.id, status: "failed", designation: "original" },
      { status: "queued", designation: "duplicate", generation: 3 },
    ]);
  });
});

it("retries a refused email as a duplicate once the sale's receipt original has printed", async () => {
  const { sale, delivery } = await queued();
  expect(delivery.designation).toBe("original");
  await claimMailAt(delivery.id, start.toISOString());
  // Seeded directly rather than printed through an agent.
  await withTransaction(suite.db, async (tx) => {
    const printer = await createPrinter(tx, {
      name: "Receipt",
      transport: "network_tcp",
      host: "printer.test",
    });
    const job = await enqueuePrintJob(tx, printer.id, new Uint8Array([27, 64]), null, {
      saleId: sale.saleId,
      receiptCopy: false,
    });
    await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, job.jobId));
  });

  await withTransaction(suite.db, (tx) =>
    settleInvoiceEmail(
      tx,
      delivery,
      1,
      { status: "failed", failureCode: "transport_failed" },
      start,
    ),
  );

  expect(await rows()).toMatchObject([
    { id: delivery.id, status: "failed", designation: "original" },
    { status: "queued", designation: "duplicate", generation: 2 },
  ]);
});
