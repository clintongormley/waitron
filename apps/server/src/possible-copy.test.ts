import { eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { beforeEach, expect, it } from "vitest";
import { deviceProfiles, devices, printAgents, printers, printJobs, taxpayer } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { hashDeviceToken } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { enqueuePrintJob } from "@waitron/printing";
import { reportInvoicePrintJob } from "./invoice-print.js";
import { LiveEvents } from "./live-api.js";
import { startFreshRounds } from "./owed-receipts.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import { printersInTrouble } from "./print-job-trouble.js";
import { saleReceiptLayout, type LayOutSaleReceipt } from "./receipt-print.js";
import { inTx, seatedWith, send } from "./testing/bill-venue.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import {
  adminTillCookie,
  makeFullInvoice,
  payPart,
  saleOf,
} from "./testing/full-invoice-give-back.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";

const HALFWAY = "print_job.stopped_answering";
const NO_POWER = "print_job.could_not_connect";
const SECRET = "s".repeat(43);
let venue: OrderVenue;
let agentId: string;
let agent: Hono;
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
        readInvoiceDocument: () => Promise.reject(new Error("unused")),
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
