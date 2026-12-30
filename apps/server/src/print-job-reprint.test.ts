import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { formatOrderNumberSlip } from "./order-number-slip.js";
import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import {
  diningTables,
  invoiceDeliveries,
  kitchenPrintJobs,
  kitchenStations,
  parties,
  partyTables,
  printJobs,
  printers,
  receiptReprints,
  sales,
  tenders,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { receiptLabelsFor } from "@waitron/country-packs";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedCompletedCashRefund } from "@waitron/db/testing/seed.js";
import {
  MAX_DELIVERY_ATTEMPTS,
  createPrinter,
  enqueuePrintJob,
  esc,
  readPrintArea,
  textGrid,
  updatePrinter,
  type EscSetting,
} from "@waitron/printing";
import { AppError } from "@waitron/shared";
import { clearOldPrintPayloads } from "./housekeeping.js";
import { deletePrinter } from "./printer-delete.js";
import { createPairingMode } from "./pairing-mode.js";
import { mountPrintApi } from "./print-api.js";
import { reprintJobOn } from "./print-job-reprint.js";
import {
  RECEIPT_OUT_OF_DATE,
  enqueueOriginalReceipt,
  enqueueReceiptCopy,
  layOutSaleReceipt,
  readOriginalReceiptPrint,
  refreshWaitingOriginals,
  resolveReceiptPrinter,
} from "./receipt-print.js";
import { startFreshRounds } from "./owed-receipts.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { printSaleReceipt } from "./till-sale.js";
import { attachPrinterToStation } from "./station-printers.js";
import { inTx, send as rawGroupSend } from "./testing/bill-venue.js";
import { observedGroupSender } from "./testing/group-composition-fixture.js";
import { decodeTicket, opensDrawer, printedLines } from "./testing/decode-ticket.js";
import { createTable } from "./testing/live-table.js";
import { cancelLine } from "./testing/cancel-line.js";
import { insertCorrective } from "./testing/replacement-fixture.js";
import { seedReissuedReceipt } from "./testing/reissued-receipt.js";
import {
  billlessSale,
  collect,
  credit,
  parked,
  placedIssuedBill,
  provisionOrderVenue,
  type OrderVenue,
} from "./testing/order-venue.js";
import { payment, rollSamples } from "./testing/print-job-samples.js";
import { formatPaymentSlip } from "./payment-slip.js";
import "./errors.js";

let venue: OrderVenue;
let kitchenPrinterId: string;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionOrderVenue(db);
    kitchenPrinterId = await inTx(venue, async (tx) => {
      const [station] = await tx
        .select({ id: kitchenStations.id })
        .from(kitchenStations)
        .where(eq(kitchenStations.isDefault, true));
      const { id } = await createPrinter(tx, {
        name: "Kitchen",
        transport: "network_tcp",
        host: "kitchen.test",
      });
      await attachPrinterToStation(tx, { stationId: station!.id, printerId: id });
      return id;
    });
  },
});

const send = observedGroupSender(() => venue.db, rawGroupSend);

const at58: EscSetting = { paperWidth: "58mm", resolution: "180dpi" };
const at80: EscSetting = { paperWidth: "80mm", resolution: "180dpi" };
const at80fine: EscSetting = { paperWidth: "80mm", resolution: "203dpi" };
const dots = (setting: EscSetting) => textGrid(setting.paperWidth, setting.resolution).widthDots;

const layOut = (
  tx: Transaction,
  saleId: string,
  duplicate: boolean,
  printer: EscSetting,
  language: string | null,
) => layOutSaleReceipt(venue.backend, tx, venue.cfg, saleId, duplicate, printer, language);

function printApi(now?: () => Date): Hono {
  const app = new Hono();
  mountPrintApi(
    app,
    {
      ...(now && { now }),
      db: venue.db,
      cfg: venue.cfg,
      pairingMode: createPairingMode(),
      readMembership: async () => null,
      readInvoiceDocument: () => Promise.reject(new Error("No invoice is read here")),
      layOutSaleReceipt: layOut,
      venueLocale: "es-ES",
    },
    () => {},
  );
  return app;
}

function resend(jobId: string, printerId?: string, now?: () => Date) {
  return printApi(now).request(`/management-api/print-jobs/${jobId}/resend`, {
    method: "POST",
    headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
    body: JSON.stringify(printerId === undefined ? {} : { printerId }),
  });
}

function reprint(jobId: string, printerId: string, ownPrinterUnseen = false) {
  return inTx(venue, (tx) =>
    reprintJobOn(tx, layOut, jobId, printerId, venue.adminId, undefined, {
      seen: () => !ownPrinterUnseen,
    }),
  );
}

async function refusal(jobId: string, printerId: string): Promise<AppError> {
  const error = await reprint(jobId, printerId).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(AppError);
  return error as AppError;
}

function printerAt(setting: EscSetting, name = `Recibos ${randomUUID().slice(0, 8)}`) {
  return inTx(
    venue,
    async (tx) =>
      (
        await createPrinter(tx, {
          name,
          transport: "network_tcp",
          host: "receipt.test",
          ...setting,
        })
      ).id,
  );
}

async function jobRow(id: string) {
  return (await inTx(venue, (tx) => tx.select().from(printJobs).where(eq(printJobs.id, id))))[0]!;
}

function setJob(id: string, values: Partial<typeof printJobs.$inferInsert>) {
  return inTx(venue, (tx) => tx.update(printJobs).set(values).where(eq(printJobs.id, id)));
}

const exhausted = { status: "failed", attempts: MAX_DELIVERY_ATTEMPTS } as const;

/** Moves a job onto a new printer at `setting` that is then switched off. */
async function onDisabledPrinter(
  jobId: string,
  setting: EscSetting,
  status: "queued" | "printing" = "queued",
) {
  const disabled = await printerAt(setting);
  await setJob(jobId, { printerId: disabled, status });
  await inTx(venue, (tx) => updatePrinter(tx, disabled, { active: false }));
  return disabled;
}

/** A counter bill paid in cash on the till's receipt printer at `setting`, and its original receipt. */
async function paidSale(setting: EscSetting) {
  await inTx(venue, (tx) =>
    tx.update(printers).set(setting).where(eq(printers.id, venue.printerId)),
  );
  try {
    const billId = await placedIssuedBill(venue, "Seafood rice");
    expect((await collect(venue, billId, "35.00")).status).toBe(200);
    const [sale] = await inTx(venue, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    // Paper is printed only when chosen (A739 cut 7b, #2791): choose it, as the till does.
    await printSaleReceipt({ db: venue.db, backend: venue.backend }, venue.cfg, billId, "original");
    const [original] = await inTx(venue, (tx) =>
      tx
        .select()
        .from(printJobs)
        .where(
          and(
            eq(printJobs.saleId, sale!.id),
            eq(printJobs.receiptCopy, false),
            eq(printJobs.kind, "document"),
          ),
        ),
    );
    return { billId, saleId: sale!.id, original: original! };
  } finally {
    await inTx(venue, (tx) =>
      tx.update(printers).set(at80).where(eq(printers.id, venue.printerId)),
    );
  }
}

/** Queue a fired dish at the requested width and return its ticket or its subsequent VOID slip. */
async function kitchenTicket(
  setting: EscSetting,
  kind: "ticket" | "void" = "ticket",
): Promise<string> {
  await inTx(venue, (tx) =>
    tx.update(printers).set(setting).where(eq(printers.id, kitchenPrinterId)),
  );
  const { id: tableId } = await inTx(venue, (tx) =>
    createTable(tx, { label: `P-${randomUUID().slice(0, 8)}`, zoneId: venue.zoneId }),
  );
  const seat = await send(venue.app, venue.cookie, "POST", `/api/tables/${tableId}/seat`, {});
  expect(seat.status).toBe(200);
  const { partyId, tabId } = seat.json as unknown as { partyId: string; tabId: string };
  const [party] = await inTx(venue, (tx) =>
    tx.select({ revision: parties.revision }).from(parties).where(eq(parties.id, partyId)),
  );
  const submitted = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
    allergy: { party: { answer: "none", guests: [] }, ticks: [] },
    submissionId: randomUUID(),
    expectedPartyRevision: party!.revision,
    groups: [
      { lines: [{ menuItemId: venue.offerFor("Octopus"), quantity: "1" }], release: "fire" },
    ],
  });
  expect(submitted.status).toBe(200);
  const [link] = await inTx(venue, (tx) =>
    tx
      .select({ jobId: kitchenPrintJobs.printJobId })
      .from(kitchenPrintJobs)
      .where(eq(kitchenPrintJobs.workingOrderId, tabId)),
  );
  await setJob(link!.jobId, { status: "done" });
  if (kind === "ticket") return link!.jobId;
  return inTx(venue, async (tx) => {
    await cancelLine(tx, venue.cfg, tabId, 1);
    const [slip] = await tx
      .select({ id: printJobs.id, payload: printJobs.payload })
      .from(printJobs)
      .where(eq(printJobs.printerId, kitchenPrinterId))
      .orderBy(desc(sql`${printJobs}.rowid`))
      .limit(1);
    expect(decodeTicket(slip!.payload!)).toContain("*** CANCELADO ***");
    return slip!.id;
  });
}

async function refundReceipt(payload: Uint8Array): Promise<string> {
  const saleId = await billlessSale(venue);
  return inTx(venue, async (tx) => {
    const [tender] = await tx
      .select({ id: tenders.id })
      .from(tenders)
      .where(eq(tenders.saleId, saleId));
    const tenderRefundId = await seedCompletedCashRefund(tx, {
      saleId,
      tenderId: tender!.id,
      nodeId: venue.cfg.nodeId,
      personId: venue.operatorId,
    });
    const { jobId } = await enqueuePrintJob(tx, venue.printerId, payload, null, {
      tenderRefundId,
    });
    await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
    return jobId;
  });
}

const ticketAt = (setting: EscSetting) =>
  esc(setting).init().printArea(dots(setting)).line("Refund").feedAndCut().bytes();

describe("reprintJobOn", () => {
  it("expired print payload wins over the alternate-printer width refusal", async () => {
    const id = await kitchenTicket(at58);
    const target = await printerAt(at80);
    await setJob(id, { createdAt: "2026-11-01T00:00:00.000Z" });
    const links = () =>
      inTx(venue, (tx) =>
        tx.select().from(kitchenPrintJobs).where(eq(kitchenPrintJobs.printJobId, id)),
      );
    const before = await links();
    expect((await jobRow(id)).reprintDocument).toMatchObject({ version: 1 });
    await clearOldPrintPayloads(
      venue.db,
      new Date("2026-11-14T04:00:00.000Z"),
      new AbortController().signal,
    );
    const expired = await jobRow(id);
    expect(expired.payload!.byteLength).toBe(0);
    expect(expired.reprintDocument).toBeNull();
    expect(await links()).toEqual(before);
    expect((await refusal(id, target)).code).toBe("print_job.payload_expired");
  });

  it("keeps the number on a moved original and its retry, leaving it off a copy", async () => {
    const { saleId, original } = await paidSale(at58);
    const input = { orderNumber: 54, language: "en" };
    await setJob(original.id, {
      ...exhausted,
      reprintDocument: { version: 1, builder: "collection_ticket", input },
    });
    const target = await printerAt(at80fine);
    const moved = await reprint(original.id, target);
    const ordinary = await inTx(venue, (tx) => layOut(tx, saleId, false, at80fine, null));
    const prefix = formatOrderNumberSlip(input, at80fine);
    prefix[prefix.length - 1] = 1;
    const expected = Buffer.concat([prefix, ordinary]);
    expect(expected.equals((await jobRow(moved.jobId)).payload!)).toBe(true);
    await setJob(moved.jobId, exhausted);
    const retried = await reprint(moved.jobId, target);
    expect(expected.equals((await jobRow(retried.jobId)).payload!)).toBe(true);
    await setJob(retried.jobId, { status: "done" });
    const copy = await reprint(retried.jobId, target);
    expect((await jobRow(copy.jobId)).payload).toEqual(
      await inTx(venue, (tx) => layOut(tx, saleId, true, at80fine, null)),
    );
  });

  it("lays a receipt out again for a printer of the same setting as the bytes it first printed", async () => {
    const { original } = await paidSale(at80);
    await setJob(original.id, exhausted);
    const target = await printerAt(at80);
    const { jobId } = await reprint(original.id, target);
    const job = await jobRow(jobId);
    expect(job.printerId).toBe(target);
    expect(job.payload).toEqual(original.payload);
  });

  it("lays a failed original receipt out again for a printer of another width, still as the original", async () => {
    const { saleId, original } = await paidSale(at58);
    await setJob(original.id, exhausted);
    const target = await printerAt(at80fine);
    const { jobId } = await reprint(original.id, target);
    const job = await jobRow(jobId);
    const expected = await inTx(venue, (tx) => layOut(tx, saleId, false, at80fine, null));
    expect(job).toMatchObject({
      printerId: target,
      resendOf: original.id,
      saleId,
      receiptCopy: false,
      status: "queued",
    });
    expect(job.payload).toEqual(expected);
    expect(job.payload).not.toEqual(original.payload);
    expect(await inTx(venue, (tx) => readOriginalReceiptPrint(tx, saleId))).toMatchObject({
      status: "queued",
      jobId,
    });
  });

  it("keeps a receipt copy marked as a copy when it is laid out again", async () => {
    const { saleId } = await paidSale(at80);
    const copy = await inTx(venue, async (tx) => {
      const { jobId } = await enqueuePrintJob(tx, venue.printerId, Uint8Array.of(1), null, {
        saleId,
        receiptCopy: true,
      });
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
      return jobId;
    });
    const target = await printerAt(at58);
    const { jobId } = await reprint(copy, target);
    const job = await jobRow(jobId);
    const expected = await inTx(venue, (tx) => layOut(tx, saleId, true, at58, null));
    expect(job).toMatchObject({ printerId: target, resendOf: copy, receiptCopy: true });
    expect(job.payload).toEqual(expected);
  });

  it("centres a kitchen ticket on a wider printer", async () => {
    const ticket = await kitchenTicket(at58);
    await setJob(ticket, { reprintDocument: null });
    const stored = (await jobRow(ticket)).payload;
    const target = await printerAt(at80);
    const first = await reprint(ticket, target);
    expect(await jobRow(first.jobId)).toMatchObject({
      printerId: target,
      resendOf: ticket,
      payload: readPrintArea(stored!)!.centredOn(dots(at80)),
    });
    await setJob(first.jobId, { status: "done" });
    const wider = await printerAt(at80fine);
    const second = await reprint(first.jobId, wider);
    expect(await jobRow(second.jobId)).toMatchObject({
      printerId: wider,
      resendOf: ticket,
      payload: readPrintArea(stored!)!.centredOn(dots(at80fine)),
    });
  });

  it("centres a refund receipt with no history entry on a wider printer", async () => {
    const stored = ticketAt(at58);
    const refund = await refundReceipt(stored);
    const target = await printerAt(at80);
    const { jobId } = await reprint(refund, target);
    expect(await jobRow(jobId)).toMatchObject({
      printerId: target,
      saleId: null,
      payload: readPrintArea(stored!)!.centredOn(dots(at80)),
    });
  });

  it("uses the stored width for a kitchen ticket from an unknown document version", async () => {
    const ticket = await kitchenTicket(at80);
    await setJob(ticket, { reprintDocument: { version: 2, builder: "kitchen_ticket" } });
    const target = await printerAt(at58);
    expect(await refusal(ticket, target)).toMatchObject({
      code: "print_job.printer_unsuitable",
      params: { id: ticket, printerId: target },
    });
  });

  it("reads a kitchen ticket's width from the job, not from its printer's setting now", async () => {
    const ticket = await kitchenTicket(at80fine);
    await setJob(ticket, { reprintDocument: null });
    await inTx(venue, (tx) =>
      tx.update(printers).set(at80).where(eq(printers.id, kitchenPrinterId)),
    );
    const narrower = await printerAt(at80);
    expect((await refusal(ticket, narrower)).code).toBe("print_job.printer_unsuitable");
    const asWide = await printerAt(at80fine);
    const { jobId } = await reprint(ticket, asWide);
    expect((await jobRow(jobId)).printerId).toBe(asWide);
  });

  it("refuses a refund receipt whose bytes the walk does not recognise on another printer", async () => {
    const refund = await refundReceipt(Uint8Array.of(0x1b, 0x74, 0));
    const target = await printerAt(at80);
    expect(await refusal(refund, target)).toMatchObject({
      code: "print_job.own_printer_only",
      params: { id: refund },
    });
  });

  it("refuses a test page on another printer", async () => {
    const page = await inTx(venue, async (tx) => {
      const { jobId } = await enqueuePrintJob(tx, venue.printerId, ticketAt(at80), null);
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
      return jobId;
    });
    const target = await printerAt(at80);
    expect(await refusal(page, target)).toMatchObject({
      code: "print_job.own_printer_only",
      params: { id: page },
    });
  });

  it("refuses a disabled and a deleted printer", async () => {
    const { original } = await paidSale(at80);
    await setJob(original.id, exhausted);
    const disabled = await printerAt(at80);
    await inTx(venue, (tx) => updatePrinter(tx, disabled, { active: false }));
    const deleted = await printerAt(at80);
    await inTx(venue, (tx) => deletePrinter(tx, deleted));
    for (const target of [disabled, deleted])
      expect(await refusal(original.id, target)).toMatchObject({
        code: "print_job.printer_unsuitable",
        params: { id: original.id, printerId: target },
      });
  });

  it("moves a queued original receipt off a disabled printer, ending it there", async () => {
    const { saleId, original } = await paidSale(at80);
    await onDisabledPrinter(original.id, at80);
    const target = await printerAt(at58);
    const { jobId } = await reprint(original.id, target);
    expect(await jobRow(original.id)).toMatchObject({
      status: "failed",
      attempts: MAX_DELIVERY_ATTEMPTS,
      lastError: "print_job.moved",
    });
    expect(await jobRow(jobId)).toMatchObject({
      printerId: target,
      resendOf: original.id,
      receiptCopy: false,
    });
    expect(await inTx(venue, (tx) => readOriginalReceiptPrint(tx, saleId))).toMatchObject({
      jobId,
    });
  });

  it("never moves a job an agent is printing, even on a disabled printer", async () => {
    const refund = await refundReceipt(ticketAt(at58));
    await onDisabledPrinter(refund, at58, "printing");
    expect(await refusal(refund, await printerAt(at80))).toMatchObject({
      code: "print_job.not_resendable",
      params: { id: refund },
    });
  });

  it("leaves a stuck kitchen ticket waiting when the printer chosen is narrower", async () => {
    const ticket = await kitchenTicket(at80);
    await setJob(ticket, { reprintDocument: null });
    await onDisabledPrinter(ticket, at80);
    expect((await refusal(ticket, await printerAt(at58))).code).toBe(
      "print_job.printer_unsuitable",
    );
    expect((await jobRow(ticket)).status).toBe("queued");
  });

  it("refuses a drawer job on another printer as on its own", async () => {
    const drawer = await inTx(venue, async (tx) => {
      const { jobId } = await enqueuePrintJob(tx, venue.printerId, Uint8Array.of(1), null, {
        kind: "drawer",
      });
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
      return jobId;
    });
    const target = await printerAt(at80);
    expect(await refusal(drawer, target)).toMatchObject({
      code: "print_job.not_resendable",
      params: { id: drawer },
    });
  });

  it("refuses a job that does not exist", async () => {
    const id = randomUUID();
    expect(await refusal(id, venue.printerId)).toMatchObject({
      code: "print_job.not_found",
      params: { id },
    });
  });

  it("resends the same bytes when the target is the job's own printer", async () => {
    const page = await inTx(venue, async (tx) => {
      const { jobId } = await enqueuePrintJob(tx, venue.printerId, Uint8Array.of(7, 8), null);
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
      return jobId;
    });
    const { jobId } = await reprint(page, venue.printerId);
    expect(await jobRow(jobId)).toMatchObject({
      printerId: venue.printerId,
      resendOf: page,
      payload: Uint8Array.of(7, 8),
    });
  });
});

describe("the print queue's resend to another printer", () => {
  it("offers waiting and exhausted jobs together after a network connection fails", async () => {
    const source = await printerAt(at80, "Stuck kitchen");
    const target = await printerAt(at80fine, "Other kitchen");
    const narrow = await printerAt(at58);
    const waiting = await kitchenTicket(at80);
    const failed = await kitchenTicket(at80);
    const { original } = await paidSale(at58);
    const ownOnly = await inTx(
      venue,
      async (tx) => (await enqueuePrintJob(tx, source, ticketAt(at80), null)).jobId,
    );
    const failureAt = "2026-12-01T10:00:00.000Z";
    await setJob(waiting, { printerId: source, status: "queued", reprintDocument: null });
    await setJob(original.id, { printerId: source });
    await setJob(failed, {
      ...exhausted,
      reprintDocument: null,
      printerId: source,
      lastError: "print_job.connection_refused",
      lastDeliveryFailure: "print_job.connection_refused",
      lastDeliveryFailureAt: failureAt,
    });

    const readQueue = async (completedPage = 0) => {
      const response = await printApi().request(
        `/management-api/print-jobs?moveOffers=1&completedPage=${completedPage}`,
        {
          headers: { cookie: venue.adminDashboard },
        },
      );
      expect(response.status).toBe(200);
      return response.json();
    };
    const queue = await readQueue();
    expect(queue).toHaveProperty("moveOffers");
    const offer = queue.moveOffers.find(
      (each: { sourcePrinterId: string }) => each.sourcePrinterId === source,
    );
    expect(offer).toMatchObject({
      printerName: "Stuck kitchen",
      jobIds: expect.arrayContaining([waiting, failed, original.id]),
      targetPrinterIds: expect.arrayContaining([target]),
      ownOnlyCount: 1,
    });
    expect(offer.jobIds).toHaveLength(3);
    expect(offer.jobIds).not.toContain(ownOnly);
    expect(offer.targetPrinterIds).not.toContain(narrow);
    expect(queue.jobs.find((job: { id: string }) => job.id === waiting)).toMatchObject({
      stuck: true,
      canResend: true,
      waitReason: "print_job.connection_refused",
    });

    const waitingPayload = (await jobRow(waiting)).payload!;
    await inTx(venue, (tx) =>
      tx.insert(printJobs).values(
        Array.from({ length: 101 }, () => ({
          printerId: source,
          payload: waitingPayload,
          resendOf: waiting,
        })),
      ),
    );
    const older = (await readQueue(1)).moveOffers.find(
      (each: { sourcePrinterId: string }) => each.sourcePrinterId === source,
    );
    expect(older.jobIds).toHaveLength(104);
    expect(older.jobIds).toEqual(expect.arrayContaining(offer.jobIds));

    const recovery = await inTx(
      venue,
      async (tx) => (await enqueuePrintJob(tx, source, ticketAt(at80), null)).jobId,
    );
    await setJob(recovery, { status: "done", deliveredAt: "2026-12-01T10:00:01.000Z" });
    expect((await readQueue()).moveOffers).not.toContainEqual(
      expect.objectContaining({ sourcePrinterId: source }),
    );
  });

  it("moves only the offered jobs still waiting or exhausted, once each", async () => {
    const source = await printerAt(at80);
    const target = await printerAt(at80fine);
    const waiting = await kitchenTicket(at80);
    const failed = await kitchenTicket(at80);
    const claimed = await kitchenTicket(at80);
    const arrival = await kitchenTicket(at80);
    const { original, saleId } = await paidSale(at58);
    await setJob(waiting, { printerId: source, status: "queued", reprintDocument: null });
    await setJob(original.id, { printerId: source });
    await setJob(arrival, { printerId: source, status: "queued" });
    await setJob(claimed, { printerId: source, status: "printing" });
    await setJob(failed, {
      ...exhausted,
      reprintDocument: null,
      printerId: source,
      lastError: "print_job.could_not_connect",
      lastDeliveryFailure: "print_job.could_not_connect",
      lastDeliveryFailureAt: "2026-12-01T10:00:00.000Z",
    });
    const move = () =>
      printApi().request("/management-api/print-jobs/move-stuck", {
        method: "POST",
        headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
        body: JSON.stringify({
          sourcePrinterId: source,
          targetPrinterId: target,
          jobIds: [original.id, claimed, failed, waiting],
        }),
      });

    const response = await move();
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ moved: 3, skipped: 1 });
    const again = await move();
    expect(again.status).toBe(202);
    expect(await again.json()).toEqual({ moved: 0, skipped: 4 });
    expect(await jobRow(arrival)).toMatchObject({ status: "queued", printerId: source });
    expect(await jobRow(claimed)).toMatchObject({ status: "printing", printerId: source });
    expect(await jobRow(waiting)).toMatchObject({ status: "failed", lastError: "print_job.moved" });
    expect(await jobRow(original.id)).toMatchObject({
      status: "failed",
      lastError: "print_job.moved",
    });
    const copies = await inTx(venue, (tx) =>
      tx
        .select()
        .from(printJobs)
        .where(eq(printJobs.printerId, target))
        .orderBy(sql`${printJobs}.rowid`),
    );
    expect(copies.map(({ resendOf }) => resendOf)).toEqual([waiting, failed, original.id]);
    expect(copies[2]).toMatchObject({ saleId, receiptCopy: false, status: "queued" });
    for (const [copy, sourceJob] of [
      [copies[0]!, waiting],
      [copies[1]!, failed],
    ] as const) {
      const area = readPrintArea((await jobRow(sourceJob)).payload!)!;
      expect(copy.payload).toEqual(area.centredOn(dots(at80fine)));
      expect(readPrintArea(copy.payload!)?.widthDots).toBe(dots(at80));
    }
    expect(readPrintArea(copies[2]!.payload!)?.widthDots).toBe(dots(at80fine));
  });

  it("leaves a receipt blocked by email intact and rolls back earlier moves on storage failure", async () => {
    const source = await printerAt(at80);
    const target = await printerAt(at80fine);
    await inTx(venue, (tx) => updatePrinter(tx, source, { active: false }));
    const ticket = await kitchenTicket(at58);
    const blocked = await paidSale(at58);
    const next = await kitchenTicket(at58);
    await setJob(ticket, { status: "queued", printerId: source });
    await setJob(blocked.original.id, { printerId: source });
    await setJob(next, { status: "queued", printerId: source });
    await inTx(venue, (tx) =>
      tx.insert(invoiceDeliveries).values({
        saleId: blocked.saleId,
        medium: "email",
        designation: "original",
        generation: 1,
        requestKey: randomUUID(),
        personId: venue.adminId,
        recipient: "guest@example.com",
      }),
    );
    const listing = await printApi().request("/management-api/print-jobs?moveOffers=1", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(listing.status).toBe(200);
    const queue = await listing.json();
    const offer = queue.moveOffers.find(
      (each: { sourcePrinterId: string }) => each.sourcePrinterId === source,
    );
    expect.soft(offer.jobIds).toHaveLength(2);
    expect.soft(offer.jobIds).toEqual(expect.arrayContaining([ticket, next]));
    expect
      .soft(queue.jobs.find((job: { id: string }) => job.id === blocked.original.id))
      .toMatchObject({ canResend: false });
    const move = () =>
      printApi().request("/management-api/print-jobs/move-stuck", {
        method: "POST",
        headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
        body: JSON.stringify({
          sourcePrinterId: source,
          targetPrinterId: target,
          jobIds: [next, blocked.original.id, ticket],
        }),
      });
    const readCopies = () =>
      inTx(venue, (tx) =>
        tx
          .select()
          .from(printJobs)
          .where(eq(printJobs.printerId, target))
          .orderBy(sql`${printJobs}.rowid`),
      );
    await inTx(venue, async (tx) =>
      tx.execute(
        sql.raw(`create trigger refuse_second_move before insert on print_jobs
      when new.resend_of = '${next}' begin select raise(abort, 'write failed'); end`),
      ),
    );
    try {
      const refused = await move();
      expect(refused.status).toBe(500);
      expect(await readCopies()).toEqual([]);
      expect(await jobRow(ticket)).toMatchObject({ status: "queued", lastError: null });
    } finally {
      await inTx(venue, async (tx) => tx.execute(sql`drop trigger refuse_second_move`));
    }
    const before = await jobRow(blocked.original.id);
    const moved = await move();
    expect(moved.status).toBe(202);
    expect(await moved.json()).toEqual({ moved: 2, skipped: 1 });
    expect(await jobRow(blocked.original.id)).toEqual(before);
    expect((await readCopies()).map(({ resendOf }) => resendOf)).toEqual([ticket, next]);
  });

  it("excludes jobs from an earlier outage and destinations with a failed connection", async () => {
    const source = await printerAt(at80, "Kitchen with repeated outages");
    const target = await printerAt(at80fine, "Unreachable backup");
    const healthy = await printerAt(at80fine, "Working backup");
    const older = await kitchenTicket(at58);
    const recovery = await kitchenTicket(at58);
    const recent = await kitchenTicket(at58);
    const replaced = await kitchenTicket(at58);
    const targetFailure = await kitchenTicket(at58);
    const failAt = (printerId: string, lastDeliveryFailureAt: string) => ({
      ...exhausted,
      printerId,
      lastError: "print_job.could_not_connect" as const,
      lastDeliveryFailure: "print_job.could_not_connect" as const,
      lastDeliveryFailureAt,
    });
    await setJob(older, failAt(source, "2026-12-01T10:00:00.000Z"));
    await setJob(recovery, {
      printerId: source,
      status: "done",
      deliveredAt: "2026-12-01T10:01:00.000Z",
    });
    await setJob(recent, failAt(source, "2026-12-01T10:02:00.000Z"));
    await setJob(targetFailure, failAt(target, "2026-12-01T10:03:00.000Z"));
    await setJob(replaced, failAt(source, "2026-12-01T10:02:30.000Z"));
    await inTx(venue, (tx) =>
      tx.insert(printJobs).values({
        printerId: healthy,
        payload: ticketAt(at58),
        resendOf: replaced,
      }),
    );
    const response = await printApi().request("/management-api/print-jobs?moveOffers=1", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(response.status).toBe(200);
    const queue = await response.json();
    const offer = queue.moveOffers.find(
      (each: { sourcePrinterId: string }) => each.sourcePrinterId === source,
    );
    expect.soft(offer.jobIds).toEqual([recent]);
    expect.soft(offer.targetPrinterIds).toContain(healthy);
    expect.soft(offer.targetPrinterIds).not.toContain(target);
    const moved = await printApi().request("/management-api/print-jobs/move-stuck", {
      method: "POST",
      headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
      body: JSON.stringify({ sourcePrinterId: source, targetPrinterId: target, jobIds: [recent] }),
    });
    expect(moved.status).toBe(409);
  });

  it("keeps exhausted jobs within the recent failures shown in the queue", async () => {
    const source = await printerAt(at80);
    const target = await printerAt(at80fine);
    const old = await kitchenTicket(at58);
    const latest = await kitchenTicket(at58);
    await setJob(old, { ...exhausted, printerId: source, createdAt: "2020-01-01T00:00:00.000Z" });
    await setJob(latest, {
      ...exhausted,
      printerId: source,
      lastDeliveryFailure: "print_job.could_not_connect",
      lastDeliveryFailureAt: "2026-12-01T10:04:00.000Z",
    });
    await inTx(venue, (tx) =>
      tx.insert(printJobs).values(
        Array.from({ length: 100 }, () => ({
          ...exhausted,
          printerId: source,
          payload: ticketAt(at58),
          createdAt: "2026-12-01T00:00:00.000Z",
        })),
      ),
    );
    const response = await printApi().request("/management-api/print-jobs?moveOffers=1", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(response.status).toBe(200);
    const queue = await response.json();
    expect(queue.jobs.map(({ id }: { id: string }) => id)).not.toContain(old);
    expect(queue.moveOffers).toContainEqual(
      expect.objectContaining({ sourcePrinterId: source, jobIds: [latest] }),
    );

    const move = await printApi().request("/management-api/print-jobs/move-stuck", {
      method: "POST",
      headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
      body: JSON.stringify({
        sourcePrinterId: source,
        targetPrinterId: target,
        jobIds: [old, latest],
      }),
    });
    expect(move.status).toBe(202);
    expect(await move.json()).toEqual({ moved: 1, skipped: 1 });
    expect(await jobRow(old)).toMatchObject({ printerId: source, status: "failed" });
  });

  it("does not offer or move a ticket ended at day close", async () => {
    const source = await printerAt(at80);
    const target = await printerAt(at80);
    const ticket = await kitchenTicket(at80);
    await setJob(ticket, {
      printerId: source,
      ...exhausted,
      lastError: "print_job.day_closed",
      lastDeliveryFailure: "print_job.connection_refused",
      lastDeliveryFailureAt: new Date().toISOString(),
    });
    const response = await printApi().request("/management-api/print-jobs?moveOffers=1", {
      headers: { cookie: venue.adminDashboard },
    });
    const queue = await response.json();
    expect(queue.jobs.find((j: { id: string }) => j.id === ticket)).toMatchObject({
      canResend: false,
    });
    expect(queue.moveOffers).not.toContainEqual(
      expect.objectContaining({ sourcePrinterId: source }),
    );
    expect(await refusal(ticket, target)).toMatchObject({ code: "print_job.not_resendable" });
  });

  it("moves waiting paper from a visible printer only after five failures", async () => {
    const source = await printerAt(at80);
    const target = await printerAt(at80);
    const ticket = await kitchenTicket(at80);
    const slip = await kitchenTicket(at80, "void");
    for (const id of [ticket, slip])
      await setJob(id, { printerId: source, status: "queued", attempts: 5 });
    const headers = { cookie: venue.adminDashboard, "content-type": "application/json" };
    const app = printApi();
    const listing = await app.request("/management-api/print-jobs?moveOffers=1", { headers });
    expect((await listing.json()).moveOffers).toContainEqual(
      expect.objectContaining({
        sourcePrinterId: source,
        jobIds: expect.arrayContaining([ticket, slip]),
      }),
    );
    const moved = await app.request("/management-api/print-jobs/move-stuck", {
      method: "POST",
      headers,
      body: JSON.stringify({ sourcePrinterId: source, targetPrinterId: target, jobIds: [slip] }),
    });
    expect(await moved.json()).toEqual({ moved: 1, skipped: 0 });
    const usb = await inTx(venue, (tx) =>
      createPrinter(tx, {
        name: "USB kitchen",
        transport: "usb",
        localKey: randomUUID(),
        ...at80,
      }),
    );
    await setJob(ticket, { printerId: usb.id, attempts: 4 });
    expect(await refusal(ticket, target)).toMatchObject({ code: "print_job.not_resendable" });
    await setJob(ticket, { attempts: 5 });
    const copy = await reprint(ticket, target);
    expect(await jobRow(copy.jobId)).toMatchObject({ resendOf: ticket, status: "queued" });
    for (const id of [ticket, slip])
      expect(await jobRow(id)).toMatchObject({ status: "failed", lastError: "print_job.moved" });
  });

  it("keeps the original bytes on a first delivery retried on its own printer", async () => {
    const id = await kitchenTicket(at80);
    await setJob(id, exhausted);
    const original = await jobRow(id);
    const response = await resend(id);
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    expect((await jobRow(jobId)).payload).toEqual(original.payload);
  });

  it("dates each finished copy on the original and a narrower printer", async () => {
    const id = await kitchenTicket(at80);
    const original = await jobRow(id);
    const sendTime = printedLines(original.payload)
      .join(" ")
      .match(/\d{2}:\d{2}/)?.[0];
    expect(sendTime).toBeDefined();
    const target = await printerAt(at58);
    let source = id;
    for (const [minute, printer] of [
      ["20", undefined],
      ["31", target],
    ] as const) {
      const response = await resend(
        source,
        printer,
        () => new Date("2026-12-29T14:" + minute + ":00Z"),
      );
      expect(response.status).toBe(202);
      const { jobId } = (await response.json()) as { jobId: string };
      const copy = await jobRow(jobId);
      expect(copy.payload).not.toEqual(original.payload);
      expect(copy.resendOf).toBe(id);
      const lines = printedLines(copy.payload);
      const mark = kitchenTicketWords("es").reprint.replace("{time}", "15:" + minute);
      expect(lines.filter((line) => line.includes("***"))).toEqual(["*** " + mark + " ***"]);
      expect(lines.some((line) => line.endsWith(sendTime!))).toBe(true);
      expect(lines).toContain("OCTO × 1");
      if (printer) expect(readPrintArea(copy.payload!)?.widthDots).toBe(360);
      await setJob(jobId, { status: "done" });
      source = jobId;
    }
    expect(await jobRow(id)).toEqual(original);

    const waiting = await reprint(id, target);
    await inTx(venue, (tx) => updatePrinter(tx, target, { active: false }));
    const moved = await printApi(() => new Date("2026-12-29T14:45:00Z")).request(
      "/management-api/print-jobs/move-stuck",
      {
        method: "POST",
        headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
        body: JSON.stringify({
          sourcePrinterId: target,
          targetPrinterId: kitchenPrinterId,
          jobIds: [waiting.jobId],
        }),
      },
    );
    expect(await moved.json()).toEqual({ moved: 1, skipped: 0 });
    const [last] = await inTx(venue, (tx) =>
      tx
        .select()
        .from(printJobs)
        .where(eq(printJobs.resendOf, id))
        .orderBy(sql`rowid desc`),
    );
    expect(printedLines(last!.payload)[0]).toBe(
      "*** " + kitchenTicketWords("es").reprint.replace("{time}", "15:45") + " ***",
    );
  });

  it("moves a kitchen ticket and a correction slip together to a narrower printer", async () => {
    const source = await printerAt(at80);
    const target = await printerAt(at58);
    const ticket = await kitchenTicket(at80);
    const slip = await kitchenTicket(at80, "void");
    for (const id of [ticket, slip]) await setJob(id, { printerId: source, status: "queued" });
    await inTx(venue, (tx) => updatePrinter(tx, source, { active: false }));

    const app = printApi();
    const listing = await app.request("/management-api/print-jobs?moveOffers=1", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(listing.status).toBe(200);
    expect(await listing.json()).toMatchObject({
      moveOffers: expect.arrayContaining([
        expect.objectContaining({
          sourcePrinterId: source,
          jobIds: expect.arrayContaining([ticket, slip]),
          targetPrinterIds: expect.arrayContaining([target]),
          ownOnlyCount: 0,
        }),
      ]),
    });
    const moved = await app.request("/management-api/print-jobs/move-stuck", {
      method: "POST",
      headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
      body: JSON.stringify({
        sourcePrinterId: source,
        targetPrinterId: target,
        jobIds: [ticket, slip],
      }),
    });
    expect(moved.status).toBe(202);
    expect(await moved.json()).toEqual({ moved: 2, skipped: 0 });

    const copies = await inTx(venue, (tx) =>
      tx
        .select()
        .from(printJobs)
        .where(eq(printJobs.printerId, target))
        .orderBy(sql`rowid`),
    );
    expect(copies.map(({ resendOf }) => resendOf)).toEqual([ticket, slip]);
    expect(printedLines(copies[0]!.payload).join(" ")).not.toContain("***");
    expect(copies.map(({ payload }) => readPrintArea(payload!)?.widthDots)).toEqual([360, 360]);
    for (const id of [ticket, slip])
      expect(await jobRow(id)).toMatchObject({ status: "failed", lastError: "print_job.moved" });
  });

  it("can move a current job when a large offer has gone stale", async () => {
    const source = await printerAt(at80);
    const target = await printerAt(at80fine);
    await inTx(venue, (tx) => updatePrinter(tx, source, { active: false }));
    const ticket = await kitchenTicket(at58);
    await setJob(ticket, { status: "queued", printerId: source });
    const jobIds = [ticket, ...Array.from({ length: 33_000 }, () => randomUUID())];
    const response = await printApi().request("/management-api/print-jobs/move-stuck", {
      method: "POST",
      headers: { cookie: venue.adminDashboard, "content-type": "application/json" },
      body: JSON.stringify({ sourcePrinterId: source, targetPrinterId: target, jobIds }),
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ moved: 1, skipped: 33_000 });
  });

  it("queues a receipt laid out on the printer the request names", async () => {
    const { saleId, original } = await paidSale(at80);
    await setJob(original.id, exhausted);
    const target = await printerAt(at58);
    const response = await resend(original.id, target);
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    const expected = await inTx(venue, (tx) => layOut(tx, saleId, false, at58, null));
    expect(await jobRow(jobId)).toMatchObject({
      printerId: target,
      resendOf: original.id,
      payload: expected,
    });
  });

  it("offers a printed original receipt and queues an audited copy on the chosen printer", async () => {
    const { saleId, original } = await paidSale(at80);
    await setJob(original.id, { status: "done" });
    const printed = await jobRow(original.id);
    const target = await printerAt(at58);

    const listing = await printApi().request("/management-api/print-jobs", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(listing.status).toBe(200);
    const jobs = (await listing.json()) as { id: string; canResend: boolean }[];
    expect(jobs.find((job) => job.id === original.id)).toMatchObject({
      canResend: true,
      printout: { kind: "receipt" },
    });

    const response = await resend(original.id, target);
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    const job = await jobRow(jobId);
    expect(job).toMatchObject({ printerId: target, kind: "document", saleId, receiptCopy: true });
    const bytes = job.payload!;
    expect(readPrintArea(bytes)?.widthDots).toBe(dots(at58));
    expect(decodeTicket(bytes)).toContain("DUPLICADO");
    expect(opensDrawer(bytes)).toBe(false);
    expect(await jobRow(original.id)).toEqual(printed);
    const [audit] = await venue.db
      .select()
      .from(receiptReprints)
      .where(eq(receiptReprints.printJobId, jobId));
    expect(audit).toMatchObject({ saleId, personId: venue.adminId });
  });

  it.each(rollSamples)(
    "offers and lays out $builder on narrower paper",
    async ({ kind, render, ...document }) => {
      const source = await printerAt(at80);
      const target = await printerAt(at58);
      const { jobId } = await inTx(venue, (tx) =>
        enqueuePrintJob(tx, source, render(at80), kind, {
          reprintDocument: { version: 1, ...document },
        }),
      );
      await setJob(jobId, exhausted);
      const listing = await printApi().request("/management-api/print-jobs", {
        headers: { cookie: venue.adminDashboard },
      });
      const jobs = (await listing.json()) as { id: string }[];
      expect(jobs.find((job) => job.id === jobId)).toMatchObject({
        canResend: true,
        reprintRule: "any",
        reprintPrinterIds: expect.arrayContaining([target]),
      });
      const response = await resend(jobId, target);
      expect(response.status).toBe(202);
      const copy = await jobRow(((await response.json()) as { jobId: string }).jobId);
      expect(copy.payload).toEqual(render(at58));
      expect(opensDrawer(copy.payload)).toBe(false);
    },
  );

  it("lays out a payment slip again after the original printer changes roll", async () => {
    const source = await printerAt(at80);
    const { jobId } = await inTx(venue, (tx) =>
      enqueuePrintJob(
        tx,
        source,
        formatPaymentSlip({ ...payment, printer: at80 }),
        "payment_slip",
        {
          reprintDocument: { version: 1, builder: "payment_slip", input: payment },
        },
      ),
    );
    await setJob(jobId, { status: "done" });
    await inTx(venue, (tx) => updatePrinter(tx, source, at58));
    const response = await resend(jobId);
    expect(response.status).toBe(202);
    const copy = await jobRow(((await response.json()) as { jobId: string }).jobId);
    expect(
      Buffer.from(copy.payload!).equals(formatPaymentSlip({ ...payment, printer: at58 })),
    ).toBe(true);
  });

  it("answers a printout's or a printer's refusal as a conflict", async () => {
    const page = await inTx(venue, async (tx) => {
      const { jobId } = await enqueuePrintJob(tx, venue.printerId, ticketAt(at80), null);
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
      return jobId;
    });
    const ownOnly = await resend(page, await printerAt(at80));
    expect(ownOnly.status).toBe(409);
    expect(await ownOnly.json()).toMatchObject({ error: { code: "print_job.own_printer_only" } });
    const oldTicket = await kitchenTicket(at80);
    await setJob(oldTicket, { reprintDocument: null });
    const narrower = await resend(oldTicket, await printerAt(at58));
    expect(narrower.status).toBe(409);
    expect(await narrower.json()).toMatchObject({
      error: { code: "print_job.printer_unsuitable" },
    });
  });

  it.each([
    ["ticket", "OCTO × 1", "kitchen_ticket"],
    ["void", "*** CANCELADO ***", "kitchen_notice"],
  ] as const)(
    "offers and lays out a kitchen %s for a narrower printer",
    async (kind, text, label) => {
      const source = await kitchenTicket(at80, kind);
      await setJob(source, exhausted);
      const target = await printerAt(at58);
      const listing = await printApi().request("/management-api/print-jobs", {
        headers: { cookie: venue.adminDashboard },
      });
      expect(listing.status).toBe(200);
      const jobs = (await listing.json()) as { id: string }[];
      expect(jobs.find((job) => job.id === source)).toMatchObject({
        canResend: true,
        reprintRule: "any",
        reprintPrinterIds: expect.arrayContaining([target]),
        printout: { kind: label },
      });

      const response = await resend(source, target);
      expect(response.status).toBe(202);
      const { jobId } = (await response.json()) as { jobId: string };
      const copy = await jobRow(jobId);
      expect(copy).toMatchObject({ printerId: target, resendOf: source });
      expect(readPrintArea(copy.payload!)?.widthDots).toBe(360);
      expect(decodeTicket(copy.payload!)).toContain(text);
      const prefix = kitchenTicketWords("es").reprint.split("{time}")[0]!;
      expect(decodeTicket(copy.payload!)).not.toContain(prefix);

      await setJob(jobId, { status: "done" });
      await inTx(venue, (tx) => updatePrinter(tx, target, at80fine));
      const samePrinter = await resend(jobId);
      expect(samePrinter.status).toBe(202);
      const again = (await samePrinter.json()) as { jobId: string };
      const resized = await jobRow(again.jobId);
      expect(resized).toMatchObject({ printerId: target, resendOf: source });
      expect(readPrintArea(resized.payload!)?.widthDots).toBe(576);
      expect(decodeTicket(resized.payload!)).toContain(text);
      if (kind === "ticket") {
        expect(decodeTicket(resized.payload!)).toContain(prefix);
        const repeated = await reprint(source, target);
        expect(decodeTicket((await jobRow(repeated.jobId)).payload!)).toContain(prefix);
      } else expect(decodeTicket(resized.payload!)).not.toContain(prefix);
    },
  );

  it("names a resent kitchen ticket from a released table's saved label and a linked counter order number", async () => {
    const id = await kitchenTicket(at58);
    const counterId = await placedIssuedBill(venue, "Seafood rice");
    const counterNumber = await inTx(venue, async (tx) => {
      const [link] = await tx
        .select({ orderId: kitchenPrintJobs.workingOrderId, stationId: kitchenPrintJobs.stationId })
        .from(kitchenPrintJobs)
        .where(eq(kitchenPrintJobs.printJobId, id));
      const [order] = await tx
        .update(workingOrders)
        .set({ label: "Table 12" })
        .where(eq(workingOrders.id, link!.orderId))
        .returning({ partyId: workingOrders.partyId });
      await tx
        .update(partyTables)
        .set({ leftAt: "2026-11-24T11:00:00.000Z" })
        .where(eq(partyTables.partyId, order!.partyId!));
      await tx.insert(kitchenPrintJobs).values({
        printJobId: id,
        workingOrderId: counterId,
        stationId: link!.stationId,
        reprint: false,
      });
      const [counter] = await tx
        .select({ number: workingOrders.orderNumber })
        .from(workingOrders)
        .where(eq(workingOrders.id, counterId));
      return counter!.number;
    });
    const copy = await reprint(id, kitchenPrinterId);
    const response = await printApi().request("/management-api/print-jobs", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(response.status).toBe(200);
    const rows = (await response.json()) as { id: string }[];
    for (const jobId of [id, copy.jobId]) {
      expect(rows.find((row) => row.id === jobId)).toMatchObject({
        printout: { kind: "kitchen_ticket", detail: `Table 12, #${counterNumber}` },
      });
    }
  });

  it("names a receipt from the place saved at issuance after a table is renamed", async () => {
    const ticketId = await kitchenTicket(at80);
    const [place] = await venue.db
      .select({ orderId: workingOrders.id, tableId: diningTables.id, label: diningTables.label })
      .from(kitchenPrintJobs)
      .innerJoin(workingOrders, eq(workingOrders.id, kitchenPrintJobs.workingOrderId))
      .innerJoin(partyTables, eq(partyTables.partyId, workingOrders.partyId))
      .innerJoin(diningTables, eq(diningTables.id, partyTables.tableId))
      .where(eq(kitchenPrintJobs.printJobId, ticketId));
    expect((await collect(venue, place!.orderId, "100.00")).status).toBe(200);
    await venue.db
      .update(diningTables)
      .set({ todayName: "Terrace" })
      .where(eq(diningTables.id, place!.tableId));
    await printSaleReceipt(
      { db: venue.db, backend: venue.backend },
      venue.cfg,
      place!.orderId,
      "original",
    );
    const [receipt] = await venue.db
      .select({ id: printJobs.id })
      .from(printJobs)
      .innerJoin(sales, eq(sales.id, printJobs.saleId))
      .where(eq(sales.workingOrderId, place!.orderId));
    const listing = await printApi().request("/management-api/print-jobs", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(listing.status).toBe(200);
    expect(await listing.json()).toContainEqual(
      expect.objectContaining({
        id: receipt!.id,
        printout: { kind: "receipt", detail: place!.label },
      }),
    );
  });

  it.each([
    ["a correction of part of it", "10.00", "-11.00", "corrective_receipt"],
    ["a cancellation", "31.82", "-35.00", "cancellation_receipt"],
  ])(
    "names the receipt's corrective %s and shows its printed number",
    async (_case, base, total, kind) => {
      const { billId, saleId } = await paidSale(at80);
      await credit(venue, billId, base, total);
      const [corrective] = await venue.db
        .select({ id: sales.id, number: sales.invoiceNumber })
        .from(sales)
        .where(eq(sales.correctsSaleId, saleId));
      const jobId = await inTx(venue, async (tx) => {
        const ticket = await readTransactionReceipt(venue.backend, tx, venue.cfg, corrective!.id);
        await enqueueOriginalReceipt(tx, venue.cfg, ticket, corrective!.id);
        const [job] = await tx
          .select({ id: printJobs.id })
          .from(printJobs)
          .where(eq(printJobs.saleId, corrective!.id));
        return job!.id;
      });
      const response = await printApi().request("/management-api/print-jobs", {
        headers: { cookie: venue.adminDashboard },
      });
      expect(await response.json()).toContainEqual(
        expect.objectContaining({
          id: jobId,
          printout: { kind, detail: `R/${corrective!.number}` },
        }),
      );
    },
  );

  it.each([
    [
      "a full invoice's",
      "replacement_invoice",
      async () =>
        (await seedReissuedReceipt(venue, await parked(venue, "Seafood rice"))).fullInvoice.saleId,
    ],
    ["a receipt's", "replacement_receipt", () => billlessSale(venue)],
  ] as const)("names %s replacement %s, not a correction", async (_case, kind, original) => {
    const replaced = await original();
    const { jobId, number } = await inTx(venue, async (tx) => {
      const replacement = await insertCorrective(tx, replaced, { replaces: true });
      const [job] = await tx
        .insert(printJobs)
        .values({ printerId: venue.printerId, payload: ticketAt(at80), saleId: replacement })
        .returning({ id: printJobs.id });
      const [row] = await tx
        .select({ number: sales.invoiceNumber })
        .from(sales)
        .where(eq(sales.id, replacement));
      return { jobId: job!.id, number: row!.number };
    });
    const response = await printApi().request("/management-api/print-jobs", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(await response.json()).toContainEqual(
      expect.objectContaining({
        id: jobId,
        printout: {
          kind,
          detail: expect.stringMatching(new RegExp(`/${number}$`)),
        },
      }),
    );
  });

  it("names a receipt's credit and the credit's replacement a receipt's credit, as Find a bill does", async () => {
    const swap = await seedReissuedReceipt(venue, await parked(venue, "Seafood rice"));
    const printed = await inTx(venue, async (tx) => {
      const replacement = await insertCorrective(tx, swap.credit.saleId, { replaces: true });
      const jobs: { jobId: string; number: string }[] = [];
      for (const saleId of [swap.credit.saleId, replacement]) {
        const ticket = await readTransactionReceipt(venue.backend, tx, venue.cfg, saleId);
        await enqueueOriginalReceipt(tx, venue.cfg, ticket, saleId);
        const [job] = await tx
          .select({ id: printJobs.id })
          .from(printJobs)
          .where(eq(printJobs.saleId, saleId));
        const [row] = await tx
          .select({ number: sales.invoiceNumber })
          .from(sales)
          .where(eq(sales.id, saleId));
        jobs.push({ jobId: job!.id, number: String(row!.number) });
      }
      return jobs;
    });
    const response = await printApi().request("/management-api/print-jobs", {
      headers: { cookie: venue.adminDashboard },
    });
    const queue = await response.json();
    for (const { jobId, number } of printed)
      expect(queue).toContainEqual(
        expect.objectContaining({
          id: jobId,
          printout: {
            kind: "receipt_credit",
            detail: expect.stringMatching(new RegExp(`/${number}$`)),
          },
        }),
      );
  });

  it("lists the queue with an expired kitchen payload without decoding a null head", async () => {
    const id = await kitchenTicket(at58);
    await setJob(id, { createdAt: "2026-11-01T00:00:00.000Z" });
    await clearOldPrintPayloads(
      venue.db,
      new Date("2026-11-14T04:00:00.000Z"),
      new AbortController().signal,
    );
    expect((await jobRow(id)).payload!.byteLength).toBe(0);
    const response = await printApi().request("/management-api/print-jobs", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(response.status).toBe(200);
    const rows = (await response.json()) as { id: string; reprintRule: string }[];
    expect(rows.find((row) => row.id === id)?.reprintRule).toBe("own");
  });

  it("lists which printers each printout may go to", async () => {
    const { original: receipt } = await paidSale(at80);
    const ticket = await kitchenTicket(at80);
    await setJob(ticket, { reprintDocument: null });
    const refund = await refundReceipt(ticketAt(at80fine));
    const page = await inTx(venue, async (tx) => {
      const { jobId } = await enqueuePrintJob(tx, venue.printerId, ticketAt(at58), null);
      await tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, jobId));
      return jobId;
    });
    const narrow = await printerAt(at58);
    const wide = await printerAt(at80);
    const wider = await printerAt(at80fine);
    const disabled = await printerAt(at80fine);
    await inTx(venue, (tx) => updatePrinter(tx, disabled, { active: false }));

    const response = await printApi().request("/management-api/print-jobs", {
      headers: { cookie: venue.adminDashboard },
    });
    expect(response.status).toBe(200);
    const rows = (await response.json()) as {
      id: string;
      reprintRule: string;
      reprintPrinterIds: string[];
    }[];
    const row = (id: string) => rows.find((each) => each.id === id)!;

    expect(row(receipt.id).reprintRule).toBe("any");
    expect(row(receipt.id).reprintPrinterIds).toEqual(
      expect.arrayContaining([narrow, wide, wider, kitchenPrinterId]),
    );
    expect(row(ticket).reprintRule).toBe("wide_enough");
    expect(row(ticket).reprintPrinterIds).toEqual(expect.arrayContaining([wide, wider]));
    expect(row(refund).reprintRule).toBe("wide_enough");
    expect(row(refund).reprintPrinterIds).toContain(wider);
    expect(row(refund)).toMatchObject({ printout: { kind: "refund_receipt" } });
    for (const id of [narrow, wide]) expect(row(refund).reprintPrinterIds).not.toContain(id);
    expect(row(ticket).reprintPrinterIds).not.toContain(narrow);
    for (const [id, own] of [
      [receipt.id, venue.printerId],
      [ticket, kitchenPrinterId],
      [refund, venue.printerId],
    ] as const) {
      expect(row(id).reprintPrinterIds).not.toContain(own);
      expect(row(id).reprintPrinterIds).not.toContain(disabled);
    }
    expect(row(page)).toMatchObject({ reprintRule: "own", reprintPrinterIds: [] });
  });

  it("lists a job stuck on a disabled or unseen printer as movable, and moves the unseen one", async () => {
    const offDisabled = await refundReceipt(ticketAt(at58));
    await onDisabledPrinter(offDisabled, at58);
    const unseen = await inTx(
      venue,
      async (tx) =>
        (
          await createPrinter(tx, {
            name: `BT ${randomUUID().slice(0, 8)}`,
            transport: "bluetooth",
            localKey: `5A:4A:45:${randomUUID().slice(0, 2).toUpperCase()}:FB:BB`,
          })
        ).id,
    );
    const offUnseen = await refundReceipt(ticketAt(at58));
    const failure = {
      lastDeliveryFailure: "print_job.delivery_failed",
      lastDeliveryFailureAt: "2026-12-01T10:00:00.000Z",
    } as const;
    await setJob(offUnseen, { printerId: unseen, status: "queued", ...failure });
    const waiting = await refundReceipt(ticketAt(at58));
    await setJob(waiting, { status: "queued" });
    await printerAt(at80);

    const response = await printApi().request("/management-api/print-jobs", {
      headers: { cookie: venue.adminDashboard },
    });
    const rows = (await response.json()) as { id: string; stuck: boolean; canResend: boolean }[];
    const row = (id: string) => rows.find((each) => each.id === id)!;
    for (const id of [offDisabled, offUnseen])
      expect(row(id)).toMatchObject({ stuck: true, canResend: true });
    expect(row(waiting)).toMatchObject({ stuck: false, canResend: false });

    const moved = await resend(offUnseen, await printerAt(at80));
    expect(moved.status).toBe(202);
    expect(await jobRow(offUnseen)).toMatchObject({ lastError: "print_job.moved", ...failure });
  });
});

describe("a receipt queued in a language other than the sale's", () => {
  const heading = (locale: string) => {
    const labels = receiptLabelsFor(locale);
    return new RegExp(`\\b${labels.taxRateColumn} +${labels.taxBaseColumn}\\b`, "u");
  };
  const catalan = (text: string) => heading("ca-ES").test(text) && !heading("es-ES").test(text);
  const spanish = (text: string) => heading("es-ES").test(text) && !heading("ca-ES").test(text);

  /** A paid bill's receipt, original or copy, queued through the receipt helpers in `language`. */
  async function printedIn(language: string | undefined, kind: "original" | "copy") {
    const billId = await placedIssuedBill(venue, "Seafood rice");
    expect((await collect(venue, billId, "35.00")).status).toBe(200);
    const { saleId, jobId } = await inTx(venue, async (tx) => {
      const [sale] = await tx
        .select({ id: sales.id, locale: sales.locale })
        .from(sales)
        .where(eq(sales.workingOrderId, billId));
      expect(sale!.locale).toBe("es-ES");
      const ticket = await readTransactionReceipt(venue.backend, tx, venue.cfg, sale!.id);
      const printer = (await resolveReceiptPrinter(tx, venue.cfg.origin))!;
      const job =
        kind === "copy"
          ? await enqueueReceiptCopy(tx, venue.cfg, ticket, sale!.id, printer, language)
          : await enqueueOriginalReceipt(tx, venue.cfg, ticket, sale!.id, {
              printers: async () => printer,
              language,
            });
      if (typeof job !== "object") throw new Error(`no receipt queued: ${job}`);
      return { saleId: sale!.id, jobId: job.jobId };
    });
    const job = await jobRow(jobId);
    expect(decodeTicket(job.payload)).toSatisfy(language === "ca-ES" ? catalan : spanish);
    return { billId, saleId, job };
  }

  it("stores the language it was printed in, and null when none was chosen", async () => {
    expect((await printedIn("ca-ES", "copy")).job.pageLanguage).toBe("ca-ES");
    expect((await printedIn(undefined, "copy")).job.pageLanguage).toBeNull();
  });

  it("keeps the language when the print queue resends it on its own printer", async () => {
    const { job } = await printedIn("ca-ES", "copy");
    await setJob(job.id, { status: "done" });
    const response = await resend(job.id);
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    expect(decodeTicket((await jobRow(jobId)).payload)).toSatisfy(catalan);
  });

  it("still resends a receipt printed in the sale's own language in that language", async () => {
    const { job } = await printedIn(undefined, "copy");
    await setJob(job.id, { status: "done" });
    const response = await resend(job.id);
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    const resent = await jobRow(jobId);
    expect(resent.pageLanguage).toBeNull();
    expect(decodeTicket(resent.payload)).toSatisfy(spanish);
  });

  it("keeps the language when the print queue moves it to another printer", async () => {
    const { job } = await printedIn("ca-ES", "original");
    await setJob(job.id, exhausted);
    const target = await printerAt(at58);
    const response = await resend(job.id, target);
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    const moved = await jobRow(jobId);
    expect(moved).toMatchObject({ printerId: target, pageLanguage: "ca-ES" });
    expect(decodeTicket(moved.payload)).toSatisfy(catalan);
  });

  it("keeps the language when the print queue reprints a completed original as a copy", async () => {
    const { saleId, job } = await printedIn("ca-ES", "original");
    await setJob(job.id, { status: "done" });
    const response = await resend(job.id);
    expect(response.status).toBe(202);
    const { jobId } = (await response.json()) as { jobId: string };
    const copy = await jobRow(jobId);
    expect(copy).toMatchObject({ saleId, receiptCopy: true, pageLanguage: "ca-ES" });
    expect(decodeTicket(copy.payload)).toSatisfy(catalan);

    await setJob(jobId, { status: "done" });
    const again = await resend(jobId);
    expect(again.status).toBe(202);
    const { jobId: againId } = (await again.json()) as { jobId: string };
    expect(decodeTicket((await jobRow(againId)).payload)).toSatisfy(catalan);
  });

  it("keeps the language when a payment refreshes the original still waiting to print", async () => {
    const { billId, job } = await printedIn("ca-ES", "original");
    await setJob(job.id, { payload: Uint8Array.of(27, 64) });
    await inTx(venue, (tx) => refreshWaitingOriginals(venue.backend, tx, venue.cfg, billId));
    expect(decodeTicket((await jobRow(job.id)).payload)).toSatisfy(catalan);
  });

  it("previews an out-of-date original in its language", async () => {
    const { job } = await printedIn("ca-ES", "original");
    await setJob(job.id, { ...exhausted, lastError: RECEIPT_OUT_OF_DATE });
    const response = await printApi().request(`/management-api/print-jobs/${job.id}/preview`, {
      headers: { cookie: venue.adminDashboard },
    });
    expect(response.status).toBe(200);
    const { text } = (await response.json()) as { text: string };
    expect(text).toSatisfy(catalan);
  });

  it("keeps the language when the background round resends an owed original", async () => {
    const { job } = await printedIn("ca-ES", "original");
    const now = new Date();
    await setJob(job.id, {
      ...exhausted,
      claimedAt: new Date(now.getTime() - 11 * 60_000).toISOString(),
    });
    const { resent } = await startFreshRounds(venue.db, layOut, venue.cfg.nodeId, now, () => {});
    const rows = await Promise.all(resent.map(jobRow));
    const retry = rows.find((row) => row.resendOf === job.id);
    expect(retry?.pageLanguage).toBe("ca-ES");
    expect(decodeTicket(retry!.payload)).toSatisfy(catalan);
  });
});
