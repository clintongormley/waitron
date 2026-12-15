import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  deviceProfiles,
  devices,
  invoiceDeliveries,
  outgoingMail,
  printJobs,
  taxpayer,
  withTransaction,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { FISCAL_PERMISSIONS } from "@waitron/fiscal-verifactu/src/permissions.js";
import { mountRecordRemedies } from "@waitron/fiscal-verifactu/src/record-remedy-routes.js";
import { FULL_INVOICE_REPLACEMENT } from "@waitron/fiscal-verifactu/src/record-remedy.js";
import { filedInvoiceOf } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { remedyRequestBody } from "@waitron/fiscal-verifactu/test/remedy-request.js";
import {
  caseEventOutcome,
  refusedWithCaseOpen,
} from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { enqueuePrintJob } from "@waitron/printing";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { Hono } from "hono";
import { invoiceDeliveryAlertSource } from "./alert-sources.js";
import { readWayOf } from "./corrective-delivery.js";
import { replacementDelivery } from "./replacement-delivery.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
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
      await fixture.setReceiptContact(tx, "dining@example.test");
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

/** A full invoice naming Harbour Foods, paid in cash; its sale. */
async function fullInvoice() {
  return (await fixture.fullInvoice(venue, { cash: "37.00" })).saleId;
}

/** `saleId`'s full invoice record, refused by AEAT as dated in the future, with its case open. */
const refused = (saleId: string) =>
  inTx(venue, (tx) => refusedWithCaseOpen(tx, saleId, new Date()));

/** Fixes `record` with a replacement under `actionKey`, on a box whose invoice email is `mail`
 * (absent: it has none). */
async function putRight(
  record: { recordId: string; issuedOn: string },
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
      replacementDelivery: replacementDelivery({ invoiceEmailAvailable: mail }),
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
      ...remedyRequestBody({
        kind: "replacement-invoice",
        caseRecordId: record.recordId,
        recordId: record.recordId,
        actionKey,
        reason: "AEAT refused the invoice for a future date",
      }),
      operationDate: record.issuedOn,
    },
  );
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as { saleId: string; sent: "email" | null };
}

const mailWorks = () => Promise.resolve(true);

/** A receipt for a Steak, paid in cash; its sale. */
async function receipt() {
  const billId = await tabWith(venue, "Steak");
  await fixture.payPart(venue, billId, { cash: "25.00" });
  return fixture.saleOf(venue, billId);
}

/** Prints `saleId`'s original on the till's receipt printer. */
async function printOriginal(saleId: string) {
  const [device] = await venue.db
    .select({ printerId: devices.receiptPrinterId })
    .from(devices)
    .where(eq(devices.id, venue.deviceId));
  const job = await inTx(venue, (tx) =>
    enqueuePrintJob(tx, device!.printerId!, new Uint8Array([27, 64]), null, {
      saleId,
      receiptCopy: false,
    }),
  );
  await venue.db
    .update(printJobs)
    .set({ status: "done", attempts: 1 })
    .where(eq(printJobs.id, job.jobId));
}

/** What the dashboard's undelivered-invoice alert says of `saleId`, if it lists it. */
async function alertOf(saleId: string) {
  const alerts = await inTx(venue, (tx) =>
    invoiceDeliveryAlertSource({ testPages: { holdOn: () => null } }).read({
      tx,
      now: new Date(),
    }),
  );
  const found = alerts.find(({ key }) => key === `invoice_delivery.undelivered:${saleId}`);
  return found && { code: found.code, params: found.params, screen: found.screen };
}

const listedAs = (kind: "replacement" | "receiptReplacement") => ({
  code: "invoice_delivery.failed",
  params: { invoice: expect.stringMatching(/\S/), [kind]: true },
  screen: undefined,
});

/** The one attempt of a document recorded as sent no way under `requestKey`. */
const undelivered = (requestKey: string) => [
  {
    requestKey,
    personId: venue.adminId,
    medium: "receipt",
    designation: "original",
    status: "failed",
    recipient: null,
    failureCode: null,
  },
];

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

/** A full invoice emailed to accounts@harbour.example, whose later corrective was emailed to
 * `recipient`; its sale. */
async function emailedThenCorrectedTo(recipient: string) {
  const saleId = await fullInvoice();
  await fixture.markDelivered(venue, saleId, {
    medium: "email",
    recipient: "accounts@harbour.example",
  });
  const mailApp = venue.appWith({ invoiceEmailAvailable: mailWorks });
  const body = await fixture.giveBackBody(
    venue,
    adminTill,
    saleId,
    ask("goodwill", "10.00", {
      correctiveDelivery: { medium: "email", recipient },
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
  return saleId;
}

describe("a full invoice's replacement sent by Fix's Send the replacement", () => {
  it("is emailed to the address the full invoice went to", async () => {
    const saleId = await fullInvoice();
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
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
    const saleId = await emailedThenCorrectedTo("billing@harbour.example");
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBe("email");
    expect(await deliveriesOf(answer.saleId)).toMatchObject([
      { medium: "email", status: "queued", recipient: "billing@harbour.example" },
    ]);
  });

  it("records a failed attempt it did not send, and answers nothing sent, when this box cannot send invoice email", async () => {
    const saleId = await fullInvoice();
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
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
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const record = await refused(saleId);
    await inTx(venue, (tx) => fixture.setReceiptContact(tx));
    onTestFinished(() => inTx(venue, (tx) => fixture.setReceiptContact(tx, "dining@example.test")));
    const answer = await putRight(record, mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toMatchObject([
      { medium: "email", status: "failed", failureCode: "transport_failed" },
    ]);
  });

  it("is recorded and listed as undelivered when the full invoice went on A4, which a later corrective of it still goes by", async () => {
    const saleId = await fullInvoice();
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual(undelivered(`replacement:${answer.saleId}`));
    expect(await alertOf(answer.saleId)).toEqual(listedAs("replacement"));
    expect((await inTx(venue, (tx) => readWayOf(tx, answer.saleId))).way).toEqual({
      medium: "a4",
      recipient: null,
      printerId: officeId,
    });
  });

  it("is recorded as undelivered when the full invoice was printed on a receipt printer", async () => {
    const saleId = await fullInvoice();
    await printOriginal(saleId);
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual(undelivered(`replacement:${answer.saleId}`));
  });

  it("is recorded as undelivered when the full invoice was never delivered", async () => {
    const saleId = await fullInvoice();
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual(undelivered(`replacement:${answer.saleId}`));
  });

  it("recorded as sent no way, gives a later corrective of it the way of the full invoice's own corrective", async () => {
    const saleId = await emailedThenCorrectedTo("billing@harbour.example");
    const record = await refused(saleId);
    fault.readWayOf = true;
    onTestFinished(() => {
      fault.readWayOf = false;
    });
    const answer = await putRight(record, mailWorks);
    fault.readWayOf = false;
    expect(await deliveriesOf(answer.saleId)).toEqual(undelivered(`replacement:${answer.saleId}`));
    const wayOf = async (id: string) => (await inTx(venue, (tx) => readWayOf(tx, id))).way;
    const billing = { medium: "email", recipient: "billing@harbour.example", printerId: null };
    expect(await wayOf(saleId)).toEqual(billing);
    expect(await wayOf(answer.saleId)).toEqual(billing);
  });

  it("sends nothing again on a repeated request, and answers it as the first", async () => {
    const saleId = await fullInvoice();
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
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
    await fixture.markDelivered(venue, saleId, {
      medium: "email",
      recipient: "accounts@harbour.example",
    });
    const record = await refused(saleId);
    fault.readWayOf = true;
    onTestFinished(() => {
      fault.readWayOf = false;
    });
    const actionKey = randomUUID();
    const answer = await putRight(record, mailWorks, actionKey);
    fault.readWayOf = false;
    expect(answer.sent).toBeNull();
    expect(filedInvoiceOf(venue.db, answer.saleId).kind).toBe("R4");
    expect(await withTransaction(venue.db, (tx) => caseEventOutcome(tx, actionKey))).toEqual({
      kind: "resolved",
      remedySaleId: answer.saleId,
    });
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

describe("a receipt's replacement sent by Fix's Send the replacement", () => {
  it("is emailed to the address the receipt went to, and not listed as undelivered", async () => {
    const saleId = await receipt();
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: "ana@example.com" });
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(filedInvoiceOf(venue.db, answer.saleId).kind).toBe("R5");
    expect(answer.sent).toBe("email");
    expect(await deliveriesOf(answer.saleId)).toMatchObject([
      { medium: "email", status: "queued", recipient: "ana@example.com" },
    ]);
    expect(await alertOf(answer.saleId)).toBeUndefined();
  });

  it("is recorded and listed as undelivered when the receipt was not emailed", async () => {
    const answer = await putRight(await refused(await receipt()), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual(undelivered(`replacement:${answer.saleId}`));
    expect(await alertOf(answer.saleId)).toEqual(listedAs("receiptReplacement"));
  });

  it("is emailed to the address a copy of the receipt, printed at payment, was later emailed to", async () => {
    const saleId = await receipt();
    await printOriginal(saleId);
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: "ana@example.com" });
    expect(await deliveriesOf(saleId)).toMatchObject([{ designation: "duplicate" }]);
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBe("email");
    expect(await deliveriesOf(answer.saleId)).toEqual([
      {
        requestKey: `replacement:${answer.saleId}`,
        personId: venue.adminId,
        medium: "email",
        designation: "original",
        status: "queued",
        recipient: "ana@example.com",
        failureCode: null,
      },
    ]);
  });

  it("queues nothing, and is recorded and listed as undelivered, when the mailer refused the receipt's only address", async () => {
    const saleId = await receipt();
    await fixture.markDelivered(
      venue,
      saleId,
      { medium: "email", recipient: "ana@example.com" },
      "failed",
    );
    await venue.db
      .update(outgoingMail)
      .set({ status: "rejected", failureCode: "mail.address_refused" })
      .where(
        inArray(
          outgoingMail.subjectId,
          venue.db
            .select({ id: invoiceDeliveries.id })
            .from(invoiceDeliveries)
            .where(eq(invoiceDeliveries.saleId, saleId)),
        ),
      );
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual(undelivered(`replacement:${answer.saleId}`));
    expect(await alertOf(answer.saleId)).toEqual(listedAs("receiptReplacement"));
  });

  it("is recorded and listed as undelivered when this box cannot send invoice email", async () => {
    const saleId = await receipt();
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: "ana@example.com" });
    const answer = await putRight(await refused(saleId));
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual(undelivered(`replacement:${answer.saleId}`));
    expect(await alertOf(answer.saleId)).toEqual(listedAs("receiptReplacement"));
  });

  it("answers a repeated request that nothing was sent once its email has failed", async () => {
    const saleId = await receipt();
    await fixture.markDelivered(venue, saleId, { medium: "email", recipient: "ana@example.com" });
    const record = await refused(saleId);
    const actionKey = randomUUID();
    const first = await putRight(record, mailWorks, actionKey);
    expect(first.sent).toBe("email");
    await venue.db
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "transport_failed" })
      .where(eq(invoiceDeliveries.saleId, first.saleId));
    expect(await putRight(record, mailWorks, actionKey)).toEqual({ ...first, sent: null });
  });
});
