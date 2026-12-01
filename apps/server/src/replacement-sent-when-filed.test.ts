import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  deviceProfiles,
  devices,
  invoiceDeliveries,
  printJobs,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { listFilingCases, openFilingCase } from "@waitron/fiscal-verifactu/src/filing-cases.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { mountRecordRemedies } from "@waitron/fiscal-verifactu/src/record-remedy-routes.js";
import { FULL_INVOICE_REPLACEMENT } from "@waitron/fiscal-verifactu/src/record-remedy.js";
import { verifactuRecords } from "@waitron/fiscal-verifactu/src/schema/verifactu-records.js";
import { refusedByAeat } from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { enqueuePrintJob } from "@waitron/printing";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { departments } from "@waitron/venue-service";
import { Hono } from "hono";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import { replacementDelivery } from "./replacement-delivery.js";
import { inTx, provisionBillVenue, send, type BillVenue } from "./testing/bill-venue.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { ask } from "./testing/full-invoice-give-back.js";

// The narrowest seam that makes the way read throw: this file's own module mock, which passes
// every other call through to the real reader.
const fault = vi.hoisted(() => ({ readWayOf: false }));
vi.mock("./corrective-delivery.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("./corrective-delivery.js")>();
  return {
    ...real,
    readWayOf: (...args: Parameters<typeof real.readWayOf>) =>
      fault.readWayOf ? Promise.reject(new Error("injected way fault")) : real.readWayOf(...args),
  };
});

let venue: BillVenue;
let reasonId: string;
let adminTill: string;
let managementCookie: string;
let officeId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    registerModulePermissions(FISCAL_PERMISSIONS);
    venue = await provisionBillVenue(db);
    await inTx(venue, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      reasonId = (await listAdjustmentReasons(tx))[0]!.id;
      adminTill = await fixture.adminTillCookie(tx, venue);
      officeId = await insertA4Printer(tx, { name: "Office", host: "10.0.0.9" });
      await withContact(tx, "dining@example.test");
      for (const profile of await tx.select().from(deviceProfiles))
        await tx
          .update(deviceProfiles)
          .set({ capabilities: [...(profile.capabilities as string[]), "print-receipt"] })
          .where(eq(deviceProfiles.id, profile.id));
      const { token } = await startManagementSession(tx, {
        method: "password",
        personId: venue.adminId,
      });
      await setFreshManagementSignIn(tx, token);
      managementCookie = `${MANAGEMENT_COOKIE}=${token}`;
    });
  },
});

/** Every department's receipt contact address; an invoice email needs one. */
async function withContact(tx: Parameters<typeof seedDepartmentReceipt>[0], email?: string) {
  for (const department of await tx.select().from(departments))
    await seedDepartmentReceipt(tx, department.id, {
      operationDescription: "Restaurante",
      ...(email !== undefined && { email }),
    });
}

/** A full invoice naming Harbour Foods, paid in cash; its sale. */
async function fullInvoice() {
  return (await fixture.fullInvoice(venue, { cash: "37.00" })).saleId;
}

/** The original's earlier delivery by `medium`, marked sent. */
async function deliveredOriginal(
  saleId: string,
  delivery: { medium: "email"; recipient: string } | { medium: "a4"; pagePrinterId: string },
) {
  const row = await inTx(venue, (tx) =>
    reserveInvoiceDelivery(tx, saleId, {
      requestKey: randomUUID(),
      personId: venue.adminId,
      ...delivery,
    }),
  );
  await venue.db
    .update(invoiceDeliveries)
    .set({ status: "sent" })
    .where(eq(invoiceDeliveries.id, row.id));
}

/** `saleId`'s full invoice record, refused by AEAT as dated in the future, with its case open. */
async function refused(saleId: string) {
  return inTx(venue, async (tx) => {
    const [record] = await tx
      .select({ id: verifactuRecords.id, date: verifactuRecords.fechaExpedicionFactura })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.saleId, saleId));
    await refusedByAeat(tx, saleId);
    await openFilingCase(tx, {
      registroId: record!.id,
      cause: "fiscal.registro_rechazado",
      evidence: { codigo: 1112, mensaje: null, csv: null },
      now: new Date(),
    });
    return record!;
  });
}

/** Puts `record` right with a replacement under `actionKey`, on a box whose invoice email is
 * `mail` (absent: it has none). */
async function putRight(
  record: { id: string; date: string },
  mail?: () => Promise<boolean>,
  actionKey = randomUUID(),
) {
  const app = new Hono();
  mountRecordRemedies(
    app,
    {
      db: venue.db,
      recordGeneration: {
        nodeId: venue.cfg.nodeId,
        environment: "preproduction",
        clock: venue.clock,
        requireClockConfirmed: () => {},
        requireWritable: () => {},
      },
      ...replacementDelivery({ invoiceEmailAvailable: mail }),
    },
    () => {},
    new Set(["replacement-invoice", FULL_INVOICE_REPLACEMENT]),
  );
  const answer = await send(
    app,
    managementCookie,
    "POST",
    "/management-api/fiscal-records/remedy",
    {
      kind: "replacement-invoice",
      caseRegistroId: record.id,
      registroId: record.id,
      actionKey,
      reason: "AEAT refused the invoice for a future date",
      operationDate: record.date,
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as { saleId: string; registroId: string; sent: "email" | null };
}

const mailWorks = () => Promise.resolve(true);

const deliveriesOf = (saleId: string) =>
  venue.db
    .select({
      requestKey: invoiceDeliveries.requestKey,
      personId: invoiceDeliveries.personId,
      medium: invoiceDeliveries.medium,
      designation: invoiceDeliveries.designation,
      status: invoiceDeliveries.status,
      recipient: invoiceDeliveries.recipient,
      failureCode: invoiceDeliveries.failureCode,
    })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));

describe("a full invoice's replacement filed by Put this right", () => {
  it("is emailed to the address the full invoice went to", async () => {
    const saleId = await fullInvoice();
    await deliveredOriginal(saleId, { medium: "email", recipient: "accounts@harbour.example" });
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBe("email");
    expect(await deliveriesOf(answer.saleId)).toEqual([
      {
        requestKey: `replacement:${answer.saleId}`,
        personId: venue.adminId,
        medium: "email",
        designation: "original",
        status: "queued",
        recipient: "accounts@harbour.example",
        failureCode: null,
      },
    ]);
  });

  it("is emailed to the address a corrective of the full invoice went to", async () => {
    const saleId = await fullInvoice();
    await deliveredOriginal(saleId, { medium: "email", recipient: "accounts@harbour.example" });
    const mailApp = venue.appWith({ invoiceEmailAvailable: mailWorks });
    const body = await fixture.giveBackBody(
      venue,
      adminTill,
      saleId,
      ask("goodwill", "10.00", {
        correctiveDelivery: { medium: "email", recipient: "billing@harbour.example" },
      }),
      reasonId,
      mailApp,
    );
    const given = await send(
      mailApp,
      adminTill,
      "POST",
      `/api/transactions/${saleId}/give-back`,
      body,
    );
    expect(given.status, JSON.stringify(given.json)).toBe(200);
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBe("email");
    expect(await deliveriesOf(answer.saleId)).toMatchObject([
      { medium: "email", status: "queued", recipient: "billing@harbour.example" },
    ]);
  });

  it("records a failed attempt it did not send, and answers nothing sent, when this box cannot send invoice email", async () => {
    const saleId = await fullInvoice();
    await deliveredOriginal(saleId, { medium: "email", recipient: "accounts@harbour.example" });
    const answer = await putRight(await refused(saleId));
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual([
      {
        requestKey: `replacement:${answer.saleId}`,
        personId: venue.adminId,
        medium: "email",
        designation: "original",
        status: "failed",
        recipient: "accounts@harbour.example",
        failureCode: "transport_failed",
      },
    ]);
  });

  it("records a failed attempt it did not send when the invoice has no contact address", async () => {
    const saleId = await fullInvoice();
    await deliveredOriginal(saleId, { medium: "email", recipient: "accounts@harbour.example" });
    const record = await refused(saleId);
    await inTx(venue, (tx) => withContact(tx));
    onTestFinished(() => inTx(venue, (tx) => withContact(tx, "dining@example.test")));
    const answer = await putRight(record, mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toMatchObject([
      { medium: "email", status: "failed", failureCode: "transport_failed" },
    ]);
  });

  it("sends nothing when the full invoice went on A4", async () => {
    const saleId = await fullInvoice();
    await deliveredOriginal(saleId, { medium: "a4", pagePrinterId: officeId });
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual([]);
  });

  it("sends nothing when the full invoice was printed on a receipt printer", async () => {
    const saleId = await fullInvoice();
    const [device] = await venue.db
      .select({ printerId: devices.receiptPrinterId })
      .from(devices)
      .where(eq(devices.id, venue.deviceId));
    const job = await inTx(venue, (tx) =>
      enqueuePrintJob(tx, device!.printerId!, new Uint8Array([27, 64]), "document", {
        saleId,
        receiptCopy: false,
      }),
    );
    await venue.db
      .update(printJobs)
      .set({ status: "done", attempts: 1 })
      .where(eq(printJobs.id, job.jobId));
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual([]);
  });

  it("sends nothing when the full invoice was never delivered", async () => {
    const saleId = await fullInvoice();
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual([]);
  });

  it("sends nothing again on a repeated request, and answers it as the first", async () => {
    const saleId = await fullInvoice();
    await deliveredOriginal(saleId, { medium: "email", recipient: "accounts@harbour.example" });
    const record = await refused(saleId);
    const actionKey = randomUUID();
    const first = await putRight(record, mailWorks, actionKey);
    const replay = await putRight(record, mailWorks, actionKey);
    expect(replay).toEqual(first);
    expect(first.sent).toBe("email");
    expect(await deliveriesOf(first.saleId)).toHaveLength(1);
  });

  it("keeps the replacement and its case event, and records a failed attempt, when reading the way throws", async () => {
    const saleId = await fullInvoice();
    await deliveredOriginal(saleId, { medium: "email", recipient: "accounts@harbour.example" });
    const record = await refused(saleId);
    fault.readWayOf = true;
    onTestFinished(() => {
      fault.readWayOf = false;
    });
    const answer = await putRight(record, mailWorks);
    fault.readWayOf = false;
    expect(answer.sent).toBeNull();
    const [filed] = await venue.db
      .select({ tipoFactura: verifactuRecords.tipoFactura })
      .from(verifactuRecords)
      .where(eq(verifactuRecords.id, answer.registroId));
    expect(filed).toEqual({ tipoFactura: "R4" });
    const cases = await withTransaction(venue.db, (tx) => listFilingCases(tx));
    expect(cases.find((item) => item.registroId === record.id)?.events.length).toBeGreaterThan(0);
    expect(await deliveriesOf(answer.saleId)).toEqual([
      {
        requestKey: `replacement:${answer.saleId}`,
        personId: venue.adminId,
        medium: "receipt",
        designation: "original",
        status: "failed",
        recipient: null,
        failureCode: null,
      },
    ]);
  });
});
