import { randomUUID } from "node:crypto";
import { eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, expect, it } from "vitest";
import {
  deviceProfiles,
  devices,
  printAgents,
  printers,
  printJobs,
  saleVoids,
  taxpayer,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashDeviceToken } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { endDeletedPrinterJobs, enqueuePrintJob } from "@waitron/printing";
import { clearOldPrintPayloads } from "./housekeeping.js";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import { invoiceMail } from "./invoice-mail.js";
import { reportInvoicePrintJob } from "./invoice-print.js";
import { LiveEvents } from "./live-api.js";
import { startFreshRounds } from "./owed-receipts.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import { printersInTrouble } from "./print-job-trouble.js";
import { saleReceiptLayout, type LayOutSaleReceipt } from "./receipt-print.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { FULL_INVOICE_DOCUMENT_FIXTURE } from "./testing/full-invoice-fixture.js";
import {
  adminTillCookie,
  fullInvoice,
  makeFullInvoice,
  payPart,
  saleOf,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { forgetPrints } from "./testing/receipt-printing-till.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";

const HALFWAY = "print_job.stopped_answering";
const NO_POWER = "print_job.could_not_connect";
const SECRET = "s".repeat(43);
let venue: OrderVenue;
let agentId: string;
let agent: Hono;
const drawn: (boolean | undefined)[] = [];
const broken = new Set<string>();
const layOut: LayOutSaleReceipt = (tx, saleId, ...rest) =>
  broken.has(saleId)
    ? Promise.reject(new Error("no layout"))
    : saleReceiptLayout(venue.backend, venue.cfg)(tx, saleId, ...rest);

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    await inTx(venue, (tx) => setReceiptContact(tx, "venue@example.test"));
    await db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
    await db
      .update(deviceProfiles)
      .set({ capabilities: [...new Set([...BASIC_ACTIONS, "take-cash", "print-receipt"])] });
    await db.update(printers).set({ transport: "network_tcp", host: "192.0.2.9", pollId: null });
    await db.update(devices).set({ invoicePrinterId: venue.printerId });
    const [row] = await db
      .insert(printAgents)
      .values({ name: "Agent", tokenHash: hashDeviceToken(SECRET) })
      .returning();
    agentId = row!.id;
    agent = new Hono();
    mountPrintApi(
      agent,
      {
        db,
        cfg: venue.cfg,
        bus: new LiveEvents(),
        pairingMode: createPairingMode(),
        readMembership: () => Promise.resolve(null),
        readInvoiceDocument: () => Promise.resolve(FULL_INVOICE_DOCUMENT_FIXTURE),
        renderInvoicePage: ({ duplicate }) => Promise.resolve(Buffer.from([drawn.push(duplicate)])),
        layOutSaleReceipt: layOut,
        venueLocale: "es-ES",
      },
      () => {},
    );
  },
});

beforeEach(async () => {
  broken.clear();
  await venue.db.update(printJobs).set({ status: "done" });
});

const post = (path: string, body: object = {}) =>
  agent.request(`/print-api/agent/${path}`, {
    method: "POST",
    headers: { authorization: `Bearer ${agentId}.${SECRET}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });

/** The paper the agent is handed, if any, whose print then ends as `error` says. */
async function print(error?: string, wait = "") {
  if (wait === "") await venue.db.update(printJobs).set({ nextAttemptAt: null });
  const res = await post(`jobs${wait}`);
  const [job] = ((await res.json()) as { jobs: { id: string; payload: string }[] }).jobs;
  if (job === undefined) return "nothing";
  const { invoiceClaim } = job as { invoiceClaim?: { token: string } };
  const outcome =
    error === undefined ? ({ status: "done" } as const) : { status: "failed" as const, error };
  await inTx(venue, (tx) =>
    reportInvoicePrintJob(tx, { agentId, jobId: job.id, outcome, invoiceClaim }),
  );
  const bytes = Buffer.from(job.payload, "base64");
  return decodeTicket(bytes).includes("DUPLICADO") ? "DUPLICADO" : "original";
}

async function receipt() {
  const { tabId } = await seatedWith(venue, "House salad");
  await payPart(venue, tabId, { cash: "12.00" });
  await send(venue.app, venue.cookie, "POST", `/api/sales/${tabId}/receipt`, {});
  return { tabId, saleId: await saleOf(venue, tabId) };
}

it("prints DUPLICADO on the second try of a receipt that stopped halfway", async () => {
  await receipt();
  expect([await print(HALFWAY), await print(HALFWAY)]).toEqual(["original", "DUPLICADO"]);
});

it.each([
  ["no power on five tries", [NO_POWER, NO_POWER, NO_POWER, NO_POWER, NO_POWER], []],
  ["halfway between two tries without power", [NO_POWER, HALFWAY, NO_POWER, undefined], [2, 3]],
])("prints the original until paper may be out: %s", async (_name, tries, copies: number[]) => {
  await receipt();
  const papers = [];
  for (const error of tries) papers.push(await print(error));
  expect(papers).toEqual(tries.map((_, i) => (copies.includes(i) ? "DUPLICADO" : "original")));
});

it("fails only the print whose DUPLICADO cannot be laid out, and hands out the next", async () => {
  const { saleId } = await receipt();
  await print(HALFWAY);
  await receipt();
  broken.add(saleId);
  expect(await print()).toBe("original");
  const [failed] = await venue.db.select().from(printJobs).where(eq(printJobs.saleId, saleId));
  expect(failed).toMatchObject({
    status: "failed",
    attempts: 5,
    lastDeliveryFailure: "print_job.delivery_failed",
  });
  const trouble = await inTx(venue, (tx) => printersInTrouble(tx, new Date()));
  expect(JSON.stringify(trouble)).toContain(venue.printerId);

  broken.clear();
  const later = new Date(Date.now() + 11 * 60_000);
  await startFreshRounds(venue.db, layOut, venue.cfg.nodeId, later, () => {});
  expect(await print()).toBe("DUPLICADO");
});

it("refuses to resend a receipt since replaced by a full invoice", async () => {
  const { tabId, saleId } = await receipt();
  for (let i = 0; i < 5; i++) await print(NO_POWER);
  const admin = await inTx(venue, (tx) => adminTillCookie(tx, venue));
  await makeFullInvoice(venue.app, admin, saleId);
  const [job] = await venue.db.select().from(printJobs).where(eq(printJobs.saleId, saleId));
  const refused = { status: 409, json: { code: "print_job.not_resendable" } };
  const retry = `/api/sales/${tabId}/receipt/retry`;
  expect(await send(venue.app, venue.cookie, "POST", retry, {})).toMatchObject(refused);
  const queue = `/management-api/print-jobs/${job!.id}/resend`;
  expect(await send(agent, venue.adminDashboard, "POST", queue, {})).toMatchObject(refused);
});

it("repeats the bytes of a print with no sale", async () => {
  const bytes = Buffer.from("TEST");
  await inTx(venue, (tx) => enqueuePrintJob(tx, venue.printerId, bytes, "sample_receipt"));
  await print(HALFWAY);
  expect(await print()).toBe("original");
  const [job] = await venue.db.select().from(printJobs).where(isNull(printJobs.saleId));
  expect(Buffer.from(job!.payload!)).toEqual(bytes);
});

it("hands the DUPLICADO to an agent waiting for work", async () => {
  const { saleId } = await receipt();
  await print(HALFWAY);
  const nextAttemptAt = new Date(Date.now() + 700).toISOString();
  await venue.db.update(printJobs).set({ nextAttemptAt }).where(eq(printJobs.saleId, saleId));
  expect(await print(undefined, "?wait=5")).toBe("DUPLICADO");
});

const original = async (
  saleId: string,
  to: { medium: "email"; recipient: string } | { medium: "a4"; pagePrinterId: string },
) => {
  const sender = { requestKey: randomUUID(), personId: venue.adminId };
  const delivery = await inTx(venue, (tx) =>
    reserveInvoiceDelivery(tx, saleId, { ...sender, ...to }),
  );
  expect(delivery.designation).toBe("original");
  return delivery;
};
const said = () => (drawn.pop() ? "DUPLICADO" : "original");

async function email(saleId: string) {
  const delivery = await original(saleId, { medium: "email", recipient: "ana@example.test" });
  const mail = invoiceMail({
    db: venue.db,
    readDocument: () => Promise.resolve(FULL_INVOICE_DOCUMENT_FIXTURE),
    render: ({ document }) =>
      Promise.resolve({ subject: `${drawn.push(document.duplicate)}`, text: "" }),
  });
  await mail.compose(delivery, { notAfter: new Date() } as never);
  return said();
}

async function officePage(saleId: string, pagePrinterId: string, outcome: object) {
  await original(saleId, { medium: "a4", pagePrinterId });
  const { id, token } = (await (await post("page-jobs/claim")).json()) as Record<string, string>;
  expect((await post(`page-jobs/${id}/document`, { token })).status).toBe(200);
  expect((await post(`page-jobs/${id}/result`, { token, ...outcome })).status).toBeLessThan(300);
  return said();
}

it.each([
  ["stopped halfway and then lost power", HALFWAY, 0, "DUPLICADO"],
  ["stopped halfway and then lost power, eight days later", HALFWAY, 8, "DUPLICADO"],
  ["never had power", NO_POWER, 0, "original"],
])("emails after a print that %s", async (_name, first, days, says) => {
  const { saleId } = await receipt();
  for (const error of [first, NO_POWER, NO_POWER, NO_POWER, NO_POWER]) await print(error);
  if (days > 0) {
    await send(venue.app, venue.cookie, "POST", `/api/transactions/${saleId}/reprint`, {});
    await print();
    const later = new Date(Date.now() + days * 86_400_000);
    await clearOldPrintPayloads(venue.db, later, new AbortController().signal);
    const [job] = await venue.db.select().from(printJobs).where(eq(printJobs.saleId, saleId));
    expect(job!.payload).toHaveLength(0);
  }
  expect(await email(saleId)).toBe(says);
});

it("emails the original after a print no printer took", async () => {
  const { saleId } = await receipt();
  await inTx(venue, (tx) => endDeletedPrinterJobs(tx, venue.printerId));
  expect(await email(saleId)).toBe("original");
});

it.each([
  ["may have printed", { status: "unknown", failureCode: "timeout" }, "DUPLICADO"],
  ["was refused", { status: "failed", failureCode: "printer_refused" }, "original"],
])("marks an office page after one that %s", async (_name, outcome, says) => {
  const { saleId } = await fullInvoice(venue, { cash: "37.00" });
  const office = await inTx(venue, (tx) =>
    insertA4Printer(tx, { agentId, host: `${randomUUID()}.test` }),
  );
  expect(await officePage(saleId, office, outcome)).toBe("original");
  expect(await officePage(saleId, office, { status: "sent" })).toBe(says);
});

it("emails a voided full invoice as the original, and a voided receipt as a copy", async () => {
  const invoice = await fullInvoice(venue, { cash: "37.00" });
  const { saleId } = await receipt();
  const voided = { reason: "x", voidedAt: new Date().toISOString() };
  await venue.db
    .insert(saleVoids)
    .values([invoice, { saleId }].map((s) => ({ ...voided, saleId: s.saleId })));
  for (const id of [invoice.saleId, saleId]) forgetPrints(venue, id);
  expect([await email(invoice.saleId), await email(saleId)]).toEqual(["original", "DUPLICADO"]);
});
