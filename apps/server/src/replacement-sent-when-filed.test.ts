import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { listAdjustmentReasons } from "@waitron/adjustments";
import {
  deviceProfiles,
  devices,
  invoiceDeliveries,
  outgoingMail,
  printJobs,
  printers,
  sales,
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
  acceptedByAeat,
  caseEventOutcome,
  refusedWithCaseOpen,
} from "@waitron/fiscal-verifactu/test/write-path-fixtures.js";
import { registerModulePermissions, startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  createPrinter,
  enqueueA4PrintJob,
  enqueuePrintJob,
  MAX_DELIVERY_ATTEMPTS,
} from "@waitron/printing";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { Hono } from "hono";
import { invoiceDeliveryAlertSource } from "./alert-sources.js";
import { readWayOf } from "./corrective-delivery.js";
import { deletePrinter } from "./printer-delete.js";
import { replacementDelivery } from "./replacement-delivery.js";
import { inTx, provisionBillVenue, send, tabWith, type BillVenue } from "./testing/bill-venue.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import * as fixture from "./testing/full-invoice-give-back.js";
import { useDepartmentPrinters } from "./testing/venue-printing.js";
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
      replacementDelivery: replacementDelivery(
        { backend: venue.backend, invoiceEmailAvailable: mail },
        venue.cfg,
      ),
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
  return answer.json as { saleId: string; sent: "email" | "print" | null };
}

const mailWorks = () => Promise.resolve(true);

/** A receipt for a Steak, paid in cash; its sale. */
async function receipt() {
  const billId = await tabWith(venue, "Steak");
  await fixture.payPart(venue, billId, { cash: "25.00" });
  return fixture.saleOf(venue, billId);
}

/** Prints `saleId`'s original on the till's receipt printer. */
const printOriginal = async (saleId: string) => printJob(saleId, await tillPrinter(), "done");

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

const tillPrinter = async () =>
  (await venue.db.select().from(devices).where(eq(devices.id, venue.deviceId)))[0]!
    .receiptPrinterId!;

const newPrinter = async () =>
  (
    await inTx(venue, (tx) =>
      createPrinter(tx, { name: randomUUID(), transport: "cloud_poll", pollId: randomUUID() }),
    )
  ).id;

/** Switches `printerId` off, or on; one switched off is on again after the test. */
async function switchPrinter(printerId: string, active: boolean) {
  await venue.db.update(printers).set({ active }).where(eq(printers.id, printerId));
  if (!active) onTestFinished(() => switchPrinter(printerId, true));
}

/** An original of `saleId`, or a copy, queued on `printerId` and ended as `status`. */
async function printJob(
  saleId: string,
  printerId: string,
  status: "done" | "failed" | "queued",
  receiptCopy = false,
) {
  const job = await inTx(venue, (tx) =>
    enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, { saleId, receiptCopy }),
  );
  if (status !== "queued")
    await venue.db
      .update(printJobs)
      .set({ status, attempts: status === "failed" ? MAX_DELIVERY_ATTEMPTS : 1 })
      .where(eq(printJobs.id, job.jobId));
}

const email = (saleId: string, outcome: "sent" | "failed" = "sent") =>
  fixture.markDelivered(venue, saleId, { medium: "email", recipient: "ana@example.com" }, outcome);

/** An email of `saleId` still waiting to go out. */
async function waitingEmail(saleId: string) {
  await email(saleId);
  await venue.db
    .update(invoiceDeliveries)
    .set({ status: "queued" })
    .where(eq(invoiceDeliveries.saleId, saleId));
}

/** What became of the replacement `saleId`: its printers (a copy's marked), its delivery rows and
 * whether it is listed as undelivered; with what the request answered was `sent`. */
async function wentOut({ saleId, sent }: { saleId: string; sent: string | null }) {
  const jobs = await venue.db.select().from(printJobs).where(eq(printJobs.saleId, saleId));
  return {
    sent,
    on: jobs.map((job) => (job.receiptCopy === true ? `copy:${job.printerId}` : job.printerId)),
    deliveries: (await deliveriesOf(saleId)).map(({ medium, status }) => `${medium}:${status}`),
    listed: (await alertOf(saleId)) !== undefined,
  };
}

const drawerJobs = () => venue.db.select().from(printJobs).where(eq(printJobs.kind, "drawer"));

/** Sends the replacement of `saleId`, and answers what became of it. */
async function replace(saleId: string, mail: (() => Promise<boolean>) | undefined = mailWorks) {
  return wentOut(await putRight(await refused(saleId), mail));
}

const printedOn = (printerId: string) => ({
  sent: "print",
  on: [printerId],
  deliveries: [],
  listed: false,
});
const emailed = { sent: "email", on: [], deliveries: ["email:queued"], listed: false };
const listed = { sent: null, on: [], deliveries: ["receipt:failed"], listed: true };

/** Rewrites `saleId` as a receipt the day close issued, which names no till. */
async function issuedByTheDayClose(saleId: string) {
  const triggers = venue.db.all<{ name: string; sql: string }>(
    sql`select name, sql from sqlite_master
      where type = 'trigger' and tbl_name = 'sales' and sql like '%update%'`,
  );
  for (const { name } of triggers) venue.db.run(sql.raw(`drop trigger "${name}"`));
  try {
    await venue.db
      .update(sales)
      .set({ source: "business_day_close", deviceId: null })
      .where(eq(sales.id, saleId));
  } finally {
    for (const trigger of triggers) venue.db.run(sql.raw(trigger.sql));
  }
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

  it("prints on the office printer when the full invoice went on A4, which a later corrective of it still goes by", async () => {
    const saleId = await fullInvoice();
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(await wentOut(answer)).toEqual({ ...printedOn(officeId), deliveries: ["a4:queued"] });
    expect((await inTx(venue, (tx) => readWayOf(tx, answer.saleId))).way).toEqual({
      medium: "a4",
      recipient: null,
      printerId: officeId,
    });
  });

  it("prints on the till's receipt printer when the full invoice was printed there", async () => {
    const saleId = await fullInvoice();
    await printOriginal(saleId);
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(await wentOut(answer)).toEqual({
      ...printedOn(await tillPrinter()),
      deliveries: ["receipt:queued"],
    });
  });

  it("is recorded and listed as undelivered when the full invoice was never delivered", async () => {
    const saleId = await fullInvoice();
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(answer.sent).toBeNull();
    expect(await deliveriesOf(answer.saleId)).toEqual(undelivered(`replacement:${answer.saleId}`));
    expect(await alertOf(answer.saleId)).toEqual(listedAs("replacement"));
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

describe("the printer a receipt's replacement prints on", () => {
  it("is the one the receipt came out of, once, opening no drawer", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    const drawers = (await drawerJobs()).length;
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(await wentOut(answer)).toEqual(printedOn(x));
    expect(
      await venue.db
        .select({ kind: printJobs.kind, receiptCopy: printJobs.receiptCopy })
        .from(printJobs)
        .where(eq(printJobs.saleId, answer.saleId)),
    ).toEqual([{ kind: "document", receiptCopy: false }]);
    expect(await drawerJobs()).toHaveLength(drawers);
  });

  it("is the one a copy came out of, when only a copy was printed", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done", true);
    expect(await replace(saleId)).toEqual(printedOn(x));
  });

  it("is one a copy came out of before one the original gave up on", async () => {
    const saleId = await receipt();
    const [x, y] = [await newPrinter(), await newPrinter()];
    await printJob(saleId, y, "done", true);
    await printJob(saleId, x, "failed");
    expect(await replace(saleId)).toEqual(printedOn(y));
  });

  it("is the original's before a later copy's", async () => {
    const saleId = await receipt();
    const [x, y] = [await newPrinter(), await newPrinter()];
    await printJob(saleId, x, "done");
    await printJob(saleId, y, "done", true);
    expect(await replace(saleId)).toEqual(printedOn(x));
  });

  it.each(["done", "queued"] as const)(
    "is the one the receipt was moved to, its print there %s",
    async (status) => {
      const saleId = await receipt();
      const [x, y] = [await newPrinter(), await newPrinter()];
      await printJob(saleId, x, "failed");
      await printJob(saleId, y, status);
      expect(await replace(saleId)).toEqual(printedOn(y));
    },
  );

  it("is a switched-on one before the switched-off one the original came out of", async () => {
    const saleId = await receipt();
    const [x, y] = [await newPrinter(), await newPrinter()];
    await printJob(saleId, x, "done");
    await printJob(saleId, y, "done", true);
    await switchPrinter(x, false);
    expect(await replace(saleId)).toEqual(printedOn(y));
  });

  it("is the issuing till's when the receipt's own is deleted", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await inTx(venue, (tx) => deletePrinter(tx, x));
    expect(await replace(saleId)).toEqual(printedOn(await tillPrinter()));
  });

  it("is none, so it is listed, when the issuing till's is switched off too", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await switchPrinter(x, false);
    await switchPrinter(await tillPrinter(), false);
    expect(await replace(saleId)).toEqual(listed);
  });

  it("is none, so it is listed, when it is switched off, no till issued the receipt and its department has none", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await switchPrinter(x, false);
    const record = await refused(saleId);
    await issuedByTheDayClose(saleId);
    expect(await wentOut(await putRight(record, mailWorks))).toEqual(listed);
  });

  it.each([
    ["the issuing till's is switched off too", false],
    ["the day close issued the receipt", true],
  ])("is its department's, where it waits while switched off, when %s", async (_why, dayClose) => {
    const { printsOn, switched } = await useDepartmentPrinters(venue);
    await switched(false);
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await switchPrinter(x, false);
    await switchPrinter(await tillPrinter(), false);
    const record = await refused(saleId);
    if (dayClose) await issuedByTheDayClose(saleId);
    const answer = await putRight(record, mailWorks);
    expect(await wentOut(answer)).toEqual({ ...printedOn(printsOn), listed: true });
    await switched(true);
    expect(await wentOut(answer)).toEqual(printedOn(printsOn));
  });

  it.each([
    ["its department's before the issuing till's", true],
    ["the issuing till's while its department's is switched off", false],
  ])("is %s, once the receipt's own is switched off", async (_which, departmentOn) => {
    const { printsOn, switched } = await useDepartmentPrinters(venue);
    await switched(departmentOn);
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await switchPrinter(x, false);
    expect(await replace(saleId)).toEqual(printedOn(departmentOn ? printsOn : await tillPrinter()));
  });

  it("is its department's for a receipt with no print job, unless it can be emailed", async () => {
    const { printsOn } = await useDepartmentPrinters(venue);
    expect(await replace(await receipt())).toEqual(printedOn(printsOn));
    const saleId = await receipt();
    await waitingEmail(saleId);
    expect(await replace(saleId)).toEqual(emailed);
  });

  it("is never an office printer", async () => {
    const saleId = await receipt();
    await inTx(venue, (tx) => enqueueA4PrintJob(tx, officeId, saleId, new Date().toISOString()));
    expect(await replace(saleId)).toEqual(listed);
  });

  it("is the receipt printer a copy waited on when an office printer printed it since", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "queued", true);
    const a4 = await inTx(venue, (tx) =>
      enqueueA4PrintJob(tx, officeId, saleId, new Date().toISOString()),
    );
    await venue.db.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, a4.jobId));
    expect(await replace(saleId)).toEqual(printedOn(x));
  });
});

describe("whether a receipt's replacement is printed or emailed", () => {
  it("is printed when the receipt was printed and its only email failed", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await email(saleId, "failed");
    expect(await replace(saleId)).toEqual(printedOn(x));
  });

  it("is printed when the receipt was printed and its email is still waiting", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await waitingEmail(saleId);
    expect(await replace(saleId)).toEqual(printedOn(x));
  });

  it("is emailed only, when the receipt was printed and its email was sent", async () => {
    const saleId = await receipt();
    await printJob(saleId, await newPrinter(), "done");
    await email(saleId);
    expect(await replace(saleId)).toEqual(emailed);
  });

  it("is emailed when the receipt never printed and its email is still waiting", async () => {
    const saleId = await receipt();
    await waitingEmail(saleId);
    expect(await replace(saleId)).toEqual(emailed);
  });

  it("is emailed when the receipt's print gave up and its email failed", async () => {
    const saleId = await receipt();
    await printJob(saleId, await newPrinter(), "failed");
    await email(saleId, "failed");
    expect(await replace(saleId)).toEqual(emailed);
  });

  it("is printed when the receipt went both ways and this box cannot send invoice email", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await email(saleId);
    expect(await wentOut(await putRight(await refused(saleId)))).toEqual(printedOn(x));
  });

  it("is printed when the receipt went both ways and the box fails to queue the email", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await email(saleId);
    const record = await refused(saleId);
    venue.db.run(sql`create trigger no_email_row before insert on invoice_deliveries
      when new.medium = 'email' begin select raise(abort, 'injected email fault'); end`);
    onTestFinished(() => {
      venue.db.run(sql`drop trigger no_email_row`);
    });
    expect(await wentOut(await putRight(record, mailWorks))).toEqual(printedOn(x));
  });

  it("is listed, not printed, once its own email has failed", async () => {
    const saleId = await receipt();
    await printJob(saleId, await newPrinter(), "done");
    await email(saleId);
    const { saleId: replacementId } = await putRight(await refused(saleId), mailWorks);
    await venue.db
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "transport_failed" })
      .where(eq(invoiceDeliveries.saleId, replacementId));
    expect(await wentOut({ saleId: replacementId, sent: null })).toEqual({
      sent: null,
      on: [],
      deliveries: ["email:failed"],
      listed: true,
    });
  });

  it.each(["printed", "emailed"] as const)(
    "goes the way a receipt's credit was %s, for that credit's replacement",
    async (way) => {
      const saleId = await receipt();
      const x = await newPrinter();
      const { creditSaleId, invoiceSaleId } = await fixture.makeFullInvoice(
        venue.app,
        adminTill,
        saleId,
      );
      await venue.db.delete(printJobs).where(eq(printJobs.saleId, creditSaleId));
      if (way === "printed") await printJob(creditSaleId, x, "done");
      else await email(creditSaleId);
      const record = await refused(creditSaleId);
      await acceptedByAeat(venue.db, saleId);
      await acceptedByAeat(venue.db, invoiceSaleId);
      expect(await wentOut(await putRight(record, mailWorks))).toEqual(
        way === "printed" ? printedOn(x) : emailed,
      );
    },
  );

  it("answers a repeated request from its print, queuing no other, and lists it once it gives up", async () => {
    const saleId = await receipt();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    const record = await refused(saleId);
    const actionKey = randomUUID();
    const first = await putRight(record, mailWorks, actionKey);
    const again = async (status: "queued" | "failed" | "done", attempts: number) => {
      await venue.db
        .update(printJobs)
        .set({ status, attempts })
        .where(eq(printJobs.saleId, first.saleId));
      return wentOut(await putRight(record, mailWorks, actionKey));
    };
    expect(await again("queued", 0)).toEqual(printedOn(x));
    expect(await again("failed", 1)).toEqual(printedOn(x));
    expect(await again("failed", MAX_DELIVERY_ATTEMPTS)).toEqual({
      ...printedOn(x),
      sent: null,
      listed: true,
    });
    expect(await again("done", 1)).toEqual(printedOn(x));
  });

  it("answers a repeated request that it printed, and lists it no longer, once a copy prints after its own print gave up", async () => {
    const saleId = await receipt();
    const [x, y] = [await newPrinter(), await newPrinter()];
    await printJob(saleId, x, "done");
    const record = await refused(saleId);
    const actionKey = randomUUID();
    const first = await putRight(record, mailWorks, actionKey);
    await venue.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.saleId, first.saleId));
    await printJob(first.saleId, y, "queued", true);
    const again = async () => wentOut(await putRight(record, mailWorks, actionKey));
    const withCopy = { ...printedOn(x), on: [x, `copy:${y}`] };
    expect(await again()).toEqual({ ...withCopy, sent: null, listed: true });
    await venue.db
      .update(printJobs)
      .set({ status: "done", attempts: 1 })
      .where(and(eq(printJobs.saleId, first.saleId), eq(printJobs.receiptCopy, true)));
    expect(await again()).toEqual(withCopy);
  });
});

describe("a printed full invoice's replacement", () => {
  const printedInvoice = (printerId: string) => ({
    ...printedOn(printerId),
    deliveries: ["receipt:queued"],
  });

  it("prints once where the full invoice did, under the person who sent it, opening no drawer", async () => {
    const saleId = await fullInvoice();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    const drawers = (await drawerJobs()).length;
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(await wentOut(answer)).toEqual(printedInvoice(x));
    expect(await deliveriesOf(answer.saleId)).toEqual([
      {
        requestKey: `replacement:${answer.saleId}`,
        personId: venue.adminId,
        medium: "receipt",
        designation: "original",
        status: "queued",
        recipient: null,
        failureCode: null,
      },
    ]);
    expect(await drawerJobs()).toHaveLength(drawers);
  });

  it("prints when a copy of the printed full invoice was emailed later", async () => {
    const saleId = await fullInvoice();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await email(saleId);
    expect(await replace(saleId)).toEqual(printedInvoice(x));
  });

  it("is recorded and listed as undelivered when its receipt printer is switched off", async () => {
    const saleId = await fullInvoice();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await switchPrinter(x, false);
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(await wentOut(answer)).toEqual(listed);
    expect(await deliveriesOf(answer.saleId)).toMatchObject([{ failureCode: "printer_disabled" }]);
  });

  it("is recorded and listed as undelivered when its receipt printer is deleted", async () => {
    const saleId = await fullInvoice();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    await inTx(venue, (tx) => deletePrinter(tx, x));
    expect(await replace(saleId)).toEqual(listed);
  });

  it("is recorded and listed as undelivered when its office printer is switched off", async () => {
    const saleId = await fullInvoice();
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    await switchPrinter(officeId, false);
    const answer = await putRight(await refused(saleId), mailWorks);
    expect(await wentOut(answer)).toEqual({ ...listed, deliveries: ["a4:failed"] });
    expect(await deliveriesOf(answer.saleId)).toMatchObject([{ failureCode: "printer_disabled" }]);
  });

  it("is listed once the receipt printer it waits on is switched off", async () => {
    const saleId = await fullInvoice();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    const answer = await putRight(await refused(saleId), mailWorks);
    await switchPrinter(x, false);
    expect(await wentOut(answer)).toEqual({ ...printedInvoice(x), listed: true });
  });

  it("answers a repeated request from its receipt print, queuing no other", async () => {
    const saleId = await fullInvoice();
    const x = await newPrinter();
    await printJob(saleId, x, "done");
    const record = await refused(saleId);
    const actionKey = randomUUID();
    const first = await putRight(record, mailWorks, actionKey);
    const again = async (
      job: "queued" | "failed" | "done",
      attempts: number,
      delivery: "queued" | "failed" | "sent",
    ) => {
      await venue.db
        .update(printJobs)
        .set({ status: job, attempts })
        .where(eq(printJobs.saleId, first.saleId));
      await venue.db
        .update(invoiceDeliveries)
        .set({ status: delivery })
        .where(eq(invoiceDeliveries.saleId, first.saleId));
      const { sent, on, listed } = await wentOut(await putRight(record, mailWorks, actionKey));
      return { sent, on, listed };
    };
    expect(await again("queued", 0, "queued")).toEqual({ sent: "print", on: [x], listed: false });
    expect(await again("failed", MAX_DELIVERY_ATTEMPTS, "failed")).toEqual({
      sent: null,
      on: [x],
      listed: true,
    });
    expect(await again("done", 1, "sent")).toEqual({ sent: "print", on: [x], listed: false });
  });

  it("answers a repeated request from its office print, queuing no other", async () => {
    const saleId = await fullInvoice();
    await fixture.markDelivered(venue, saleId, { medium: "a4", pagePrinterId: officeId });
    const record = await refused(saleId);
    const actionKey = randomUUID();
    const first = await putRight(record, mailWorks, actionKey);
    const again = async (status: "queued" | "failed" | "sent") => {
      await venue.db
        .update(invoiceDeliveries)
        .set({ status })
        .where(eq(invoiceDeliveries.saleId, first.saleId));
      const { sent, deliveries } = await wentOut(await putRight(record, mailWorks, actionKey));
      return { sent, deliveries };
    };
    expect(await again("queued")).toEqual({ sent: "print", deliveries: ["a4:queued"] });
    expect(await again("failed")).toEqual({ sent: null, deliveries: ["a4:failed"] });
    expect(await again("sent")).toEqual({ sent: "print", deliveries: ["a4:sent"] });
  });

  it("answers a repeated request that it printed, once one sent no way has been printed since", async () => {
    const saleId = await fullInvoice();
    const record = await refused(saleId);
    const actionKey = randomUUID();
    const first = await putRight(record, mailWorks, actionKey);
    expect(first.sent).toBeNull();
    await printJob(first.saleId, await newPrinter(), "done");
    expect((await putRight(record, mailWorks, actionKey)).sent).toBe("print");
  });

  it("answers a repeated request that nothing was sent, and still lists it, when only a copy has printed", async () => {
    const record = await refused(await fullInvoice());
    const actionKey = randomUUID();
    const first = await putRight(record, mailWorks, actionKey);
    const x = await newPrinter();
    await printJob(first.saleId, x, "done", true);
    expect(await wentOut(await putRight(record, mailWorks, actionKey))).toEqual({
      ...listed,
      on: [`copy:${x}`],
    });
  });
});
