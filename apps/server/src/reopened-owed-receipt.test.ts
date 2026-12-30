import { TORTE } from "./testing/venue-dessert.js";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import {
  invoiceDeliveries,
  printers,
  printJobs,
  receiptReprints,
  sales,
  taxpayer,
} from "@waitron/db";
import { MAX_DELIVERY_ATTEMPTS, PRINT_JOB_MOVED } from "@waitron/printing";
import { AppError } from "@waitron/shared";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { readBillEditState } from "./bill-editing.js";
import { mountOrdersApi } from "./orders-api.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { billDocumentsOf } from "./receipt-version.js";
import { enqueueReceiptReprint } from "./receipt-again.js";
import { recordReceiptUndelivered } from "./receipt-undelivered.js";
import { cancelBillRequest, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { adminTillCookie, makeFullInvoice, saleOf } from "./testing/full-invoice-give-back.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import { fiscalRecordCount, inTx, seatedWith, send, type Answer } from "./testing/bill-venue.js";
import { provisionOrderVenue, voidInvoice, type OrderVenue } from "./testing/order-venue.js";
import {
  billRevisionOf,
  printBill,
  printed,
  reopenInPlace,
  revisionOf,
  serve,
} from "./testing/split-after-print-fixture.js";
import { undeliveredSaleIds } from "./testing/undelivered-alerts.js";
import { offerProducts } from "./testing/zone-offers.js";
import "./errors.js";

const store = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});
let venue: OrderVenue;
beforeEach(async () => {
  venue = await provisionOrderVenue(store.db);
  await inTx(venue, (tx) => offerProducts(tx, { zone: "tables" }));
  store.db
    .run(sql`update device_profiles set capabilities = json_insert(capabilities, '$[#]', 'print-receipt')
    where name = 'Counter till'`);
  // A receipt can be emailed only from a department with an address to send it from.
  store.db.run(sql`update departments
    set receipt_text = json_set(coalesce(receipt_text, '{}'), '$.email', 'receipts@example.test')`);
});

type Party = { partyId: string; tabId: string };
const ok = (answer: Answer) => expect(answer.status, JSON.stringify(answer.json)).toBe(200);

async function order(party: Party, name: string) {
  ok(
    await send(venue.app, venue.cookie, "POST", `/api/parties/${party.partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, party.tabId)),
      submissionId: randomUUID(),
      expectedPartyRevision: revisionOf(venue, party.partyId),
      groups: [{ lines: [{ menuItemId: venue.offerFor(name), quantity: "1" }], release: "fire" }],
    }),
  );
}

const closeReopened = async (billId: string, how: string, more: object = {}) =>
  send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/close-reopened`, {
    how,
    expectedRevision: await billRevisionOf(venue, billId),
    ...more,
  });

/** Every print job so far printed. */
const printAll = () => venue.db.update(printJobs).set({ status: "done" });

/** A bill whose receipt went out no way and is listed as not delivered; `printedReceipt`, a bill
 * whose receipt printed. */
async function listedBill({ printedReceipt = false } = {}): Promise<{
  party: Party;
  receipt: string;
}> {
  const party = await seatedWith(venue, TORTE, "Croquettes");
  await printed(venue, party);
  const receipt = await saleOf(venue, party.tabId);
  if (printedReceipt) await printAll();
  else {
    await forgetDelivery(receipt);
    await inTx(venue, (tx) => recordReceiptUndelivered(tx, receipt, venue.operatorId));
  }
  return { party, receipt };
}

/** As though nobody tried to deliver `saleId`. */
async function forgetDelivery(saleId: string) {
  await venue.db.delete(receiptReprints).where(eq(receiptReprints.saleId, saleId));
  await venue.db.delete(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, saleId));
  await venue.db.delete(printJobs).where(eq(printJobs.saleId, saleId));
}

/** The bill reopened in place, a dish added and closed with Print; every job that close queued but
 * the correction's is deleted and the rest marked printed, so its earlier documents stay owed. The
 * correction. */
async function restate(party: Party): Promise<string> {
  const own = await saleOf(venue, party.tabId);
  const before = (await venue.db.select().from(sales).where(eq(sales.correctsSaleId, own))).length;
  ok(await reopenInPlace(venue, party.tabId));
  await order(party, "Croquettes");
  ok(await closeReopened(party.tabId, "print"));
  const corrections = await venue.db
    .select()
    .from(sales)
    .where(eq(sales.correctsSaleId, own))
    .orderBy(sql`${sales}.rowid`);
  expect(corrections).toHaveLength(before + 1);
  const correction = corrections.at(-1)!.id;
  await venue.db
    .delete(printJobs)
    .where(and(eq(printJobs.status, "queued"), sql`${printJobs.saleId} <> ${correction}`));
  await printAll();
  return correction;
}

/** {@link listedBill}, then {@link restate}d. */
async function restatedBill(
  options: Parameters<typeof listedBill>[0] = {},
): Promise<{ party: Party; receipt: string; correction: string }> {
  const { party, receipt } = await listedBill(options);
  return { party, receipt, correction: await restate(party) };
}

/** The receipt jobs since `after` (a job count), in the order they were queued. */
async function jobsSince(after: number) {
  const rows = await venue.db
    .select({ saleId: printJobs.saleId, copy: printJobs.receiptCopy })
    .from(printJobs)
    .where(eq(printJobs.kind, "document"))
    .orderBy(sql`${printJobs}.rowid`);
  return rows.slice(after);
}
const jobCount = async () =>
  (await venue.db.select().from(printJobs).where(eq(printJobs.kind, "document"))).length;

const listed = () => undeliveredSaleIds(venue);

const ordersReprint = (billId: string) =>
  send(venue.orders, venue.adminDashboard, "POST", `/management-api/orders/${billId}/reprint`, {
    printerId: venue.printerId,
  });

/** The Orders routes with an email transport that can send now. */
function ordersEmailing(): Hono {
  const app = new Hono();
  mountOrdersApi(
    app,
    {
      db: venue.db,
      backend: venue.backend,
      cfg: { nodeId: venue.cfg.nodeId },
      tradingContext: venue.cfg,
      invoiceEmailAvailable: () => Promise.resolve(true),
    },
    () => {},
  );
  return app;
}
const tillEmailing = () => venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });

const ordersDeliver = (billId: string, body: object, app = venue.orders) =>
  send(app, venue.adminDashboard, "POST", `/management-api/orders/${billId}/invoice-deliveries`, {
    requestKey: randomUUID(),
    ...body,
  });
const tillDeliver = (billId: string, body: object, app = venue.app) =>
  send(app, venue.cookie, "POST", `/api/sales/${billId}/deliveries`, {
    requestKey: randomUUID(),
    ...body,
  });
const recipient = "guest@example.test";

/** The documents each of `saleIds` was emailed as, in the order the emails were asked for. */
async function emailed(saleIds: readonly string[]) {
  const rows = await venue.db
    .select({ saleId: invoiceDeliveries.saleId })
    .from(invoiceDeliveries)
    .where(and(eq(invoiceDeliveries.medium, "email"), inArray(invoiceDeliveries.saleId, saleIds)))
    .orderBy(sql`${invoiceDeliveries}.rowid`);
  return rows.map(({ saleId }) => saleId);
}

describe("a receipt listed as not delivered, then restated by a correction", () => {
  it("Orders' Print copies the correction, then the receipt, and the alert clears", async () => {
    const { party, receipt, correction } = await restatedBill();
    expect(await listed()).toEqual([receipt]);
    const filed = fiscalRecordCount(venue);
    const before = await jobCount();

    expect((await ordersReprint(party.tabId)).status).toBe(202);

    expect(await jobsSince(before)).toEqual([
      { saleId: correction, copy: true },
      { saleId: receipt, copy: true },
    ]);
    await printAll();
    expect(await listed()).toEqual([]);
    expect(fiscalRecordCount(venue)).toBe(filed);
  });
});

describe("each way of sending the bill again also sends its earlier receipt still owed", () => {
  const sentAgain = async (send: (billId: string) => Promise<Answer>) => {
    const { party, receipt, correction } = await restatedBill();
    const before = await jobCount();
    const filed = fiscalRecordCount(venue);
    const answer = await send(party.tabId);
    expect(answer.status, JSON.stringify(answer.json)).toBeLessThan(300);
    expect(fiscalRecordCount(venue)).toBe(filed);
    return { party, receipt, correction, jobs: await jobsSince(before) };
  };
  const printedAgain = async (send: (billId: string) => Promise<Answer>) => {
    const { receipt, correction, jobs } = await sentAgain(send);
    expect(jobs.map(({ saleId }) => saleId)).toEqual([correction, receipt]);
    await printAll();
    expect(await listed()).toEqual([]);
  };
  const emailedAgain = async (send: (billId: string) => Promise<Answer>) => {
    const { receipt, correction } = await sentAgain(send);
    expect(await emailed([receipt, correction])).toEqual([correction, receipt]);
  };

  it("Orders' Email", () =>
    emailedAgain((billId) =>
      ordersDeliver(billId, { medium: "email", recipient }, ordersEmailing()),
    ));

  it("the till's Email", () =>
    emailedAgain((billId) => tillDeliver(billId, { medium: "email", recipient }, tillEmailing())));

  it("the till's Reprint", () =>
    printedAgain((billId) =>
      send(venue.app, venue.cookie, "POST", `/api/sales/${billId}/reprint`, {}),
    ));

  it("Print when a reopened bill is closed with no changes", () =>
    printedAgain(async (billId) => {
      ok(await reopenInPlace(venue, billId));
      return closeReopened(billId, "print");
    }));

  it("lists it instead when Print closes an unchanged bill on a till with no printer", async () => {
    const { party, receipt } = await restatedBill();
    await forgetDelivery(receipt);
    expect(await listed()).toEqual([]);
    ok(await reopenInPlace(venue, party.tabId));
    const before = await jobCount();
    const receiptsOn = (id: string | null) =>
      venue.db.run(sql`update devices set receipt_printer_id = ${id} where id = ${venue.deviceId}`);
    receiptsOn(null);
    onTestFinished(() => void receiptsOn(venue.printerId));

    ok(await closeReopened(party.tabId, "print"));

    expect(await jobsSince(before)).toEqual([]);
    expect(await listed()).toEqual([receipt]);
  });

  it("Email when a reopened bill is closed with no changes", () =>
    emailedAgain(async (billId) => {
      ok(await reopenInPlace(venue, billId));
      return send(
        tillEmailing(),
        venue.cookie,
        "POST",
        `/api/working-orders/${billId}/close-reopened`,
        {
          how: "email",
          expectedRevision: await billRevisionOf(venue, billId),
          recipient,
          requestKey: randomUUID(),
        },
      );
    }));

  const changedClose = async (how: "print" | "email") => {
    const { party, receipt } = await listedBill();
    ok(await reopenInPlace(venue, party.tabId));
    await order(party, "Croquettes");
    const before = await jobCount();
    const filed = fiscalRecordCount(venue);
    ok(
      await send(
        how === "email" ? tillEmailing() : venue.app,
        venue.cookie,
        "POST",
        `/api/working-orders/${party.tabId}/close-reopened`,
        {
          how,
          expectedRevision: await billRevisionOf(venue, party.tabId),
          ...(how === "email" ? { recipient, requestKey: randomUUID() } : {}),
        },
      ),
    );
    const [correction] = await venue.db
      .select()
      .from(sales)
      .where(eq(sales.correctsSaleId, receipt));
    expect(fiscalRecordCount(venue)).toBe(filed + 1);
    return { receipt, correction: correction!.id, jobs: await jobsSince(before) };
  };

  it("Print when a changed reopened bill is closed", async () => {
    const { receipt, correction, jobs } = await changedClose("print");
    expect(jobs).toEqual([
      { saleId: correction, copy: false },
      { saleId: receipt, copy: true },
    ]);
  });

  it("Email when a changed reopened bill is closed", async () => {
    const { receipt, correction } = await changedClose("email");
    expect(await emailed([receipt, correction])).toEqual([correction, receipt]);
  });

  it("Orders' Print after the bill is closed without paying", async () => {
    const party = await seatedWith(venue, TORTE, "Croquettes");
    ok(await serve(venue, party, party.tabId, TORTE));
    ok(await printBill(venue, party, party.tabId, true));
    const receipt = await saleOf(venue, party.tabId);
    await forgetDelivery(receipt);
    await inTx(venue, (tx) => recordReceiptUndelivered(tx, receipt, venue.operatorId));
    ok(await reopenInPlace(venue, party.tabId));
    ok(await closeReopened(party.tabId, "unchanged"));
    const path = closeWithoutPayingPath(party.tabId);
    const view = (await send(venue.app, venue.cookie, "GET", path)).json as {
      ending: string;
      shown: unknown;
    };
    const request = await cancelBillRequest(venue.db, party.tabId, view.shown, {
      personId: venue.adminId,
      pin: "1234",
    });
    ok(await send(venue.app, venue.cookie, "POST", path, { ...request, ending: view.ending }));
    await printAll();
    const [correction] = await venue.db
      .select()
      .from(sales)
      .where(eq(sales.correctsSaleId, receipt));
    const before = await jobCount();
    const filed = fiscalRecordCount(venue);

    expect((await ordersReprint(party.tabId)).status).toBe(202);

    expect((await jobsSince(before)).map(({ saleId }) => saleId)).toEqual([
      correction!.id,
      receipt,
    ]);
    expect(fiscalRecordCount(venue)).toBe(filed);
  });
});

describe("which earlier documents a request also sends", () => {
  const email = (billId: string, requestKey = randomUUID()) =>
    tillDeliver(billId, { medium: "email", recipient, requestKey }, tillEmailing());

  it("sends an earlier correction nobody tried to deliver, and not a receipt already printed", async () => {
    const { party, receipt } = await listedBill({ printedReceipt: true });
    const first = await restate(party);
    await forgetDelivery(first);
    const second = await restate(party);

    ok(await email(party.tabId));

    expect(await emailed([receipt, first, second])).toEqual([second, first]);
  });

  it("does not send a receipt a copy of which printed", async () => {
    const { party, receipt } = await listedBill();
    expect((await ordersReprint(party.tabId)).status).toBe(202);
    await printAll();
    await restate(party);

    ok(await email(party.tabId));

    expect(await emailed([receipt])).toEqual([]);
  });

  it("does not send the bill's latest version twice", async () => {
    const { party, receipt, correction } = await restatedBill();
    await forgetDelivery(correction);
    const before = await jobCount();

    expect((await ordersReprint(party.tabId)).status).toBe(202);

    expect((await jobsSince(before)).map(({ saleId }) => saleId)).toEqual([correction, receipt]);
  });

  // Orders' and the till's Reprint refuse this bill, and the till's Email sends the full invoice
  // in its place, so the helper is asked directly.
  it("does not count a receipt made a full invoice as owed", async () => {
    const { party, receipt } = await restatedBill();
    await venue.db.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, 28001 Madrid" });
    const admin = await inTx(venue, (tx) => adminTillCookie(tx, venue));
    await makeFullInvoice(venue.app, admin, receipt);

    expect(
      (await inTx(venue, (tx) => billDocumentsOf(tx, party.tabId, receipt))).owedEarlier,
    ).toEqual([]);
  });

  // Close without paying cannot void this bill, so core's void writer voids it.
  it("does not count a voided receipt as owed", async () => {
    const { party, receipt } = await restatedBill();
    await voidInvoice(venue, party.tabId);

    expect(
      (await inTx(venue, (tx) => billDocumentsOf(tx, party.tabId, receipt))).owedEarlier,
    ).toEqual([]);
  });

  it("does not send a receipt already emailed again", async () => {
    const { party, receipt, correction } = await restatedBill();
    await venue.db
      .update(invoiceDeliveries)
      .set({ medium: "email", status: "sent", recipient })
      .where(eq(invoiceDeliveries.saleId, receipt));
    const before = await emailed([receipt]);

    ok(await email(party.tabId));

    expect(await emailed([receipt])).toEqual(before);
    expect(await emailed([correction])).toEqual([correction]);
  });

  it("does not send a receipt whose copy is still waiting to print", async () => {
    const { party, receipt } = await restatedBill();
    expect((await ordersReprint(party.tabId)).status).toBe(202);

    ok(await email(party.tabId));

    expect(await emailed([receipt])).toEqual([]);
  });

  it.each([
    ["failed with an attempt left, which the print worker retries", false, 1],
    ["used up its attempts", true, MAX_DELIVERY_ATTEMPTS],
  ])("a receipt whose copy %s is copied again: %s", async (_, copiedAgain, attempts) => {
    const { party, receipt, correction } = await restatedBill();
    expect((await ordersReprint(party.tabId)).status).toBe(202);
    await venue.db
      .update(printJobs)
      .set({ status: "failed", attempts })
      .where(eq(printJobs.saleId, receipt));
    const before = await jobCount();

    expect((await ordersReprint(party.tabId)).status).toBe(202);

    expect((await jobsSince(before)).map(({ saleId }) => saleId)).toEqual(
      copiedAgain ? [correction, receipt] : [correction],
    );
  });

  it("emails a receipt whose copy waits on a switched-off printer, and ends that copy there", async () => {
    const { party, receipt } = await restatedBill();
    expect((await ordersReprint(party.tabId)).status).toBe(202);
    await venue.db.update(printers).set({ active: false }).where(eq(printers.id, venue.printerId));
    expect(await listed()).toEqual([receipt]);

    ok(await email(party.tabId));

    expect(await emailed([receipt])).toEqual([receipt]);
    expect(
      await venue.db
        .select({ status: printJobs.status, lastError: printJobs.lastError })
        .from(printJobs)
        .where(eq(printJobs.saleId, receipt)),
    ).toEqual([{ status: "failed", lastError: PRINT_JOB_MOVED }]);
  });

  it("answers the same request sent again with its first attempt, sending nothing owed since", async () => {
    const { party, receipt, correction } = await restatedBill();
    expect((await ordersReprint(party.tabId)).status).toBe(202);
    const requestKey = randomUUID();
    ok(await email(party.tabId, requestKey));
    await venue.db
      .update(printJobs)
      .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
      .where(eq(printJobs.saleId, receipt));

    ok(await email(party.tabId, requestKey));

    expect(await emailed([receipt, correction])).toEqual([correction]);
  });
});

describe("an earlier document that cannot be sent", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is listed as not delivered and leaves the request's own document sent", async () => {
    const { party, receipt, correction } = await restatedBill();
    await forgetDelivery(receipt);
    expect(await listed()).toEqual([]);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const before = await jobCount();

    await inTx(venue, async (tx) => {
      const { owedEarlier: owed } = await billDocumentsOf(tx, party.tabId, receipt);
      const ticket = await readTransactionReceipt(venue.backend, tx, venue.cfg, correction);
      await enqueueReceiptReprint(tx, venue.cfg, ticket, correction);
      await deliverOwedEarlier(tx, owed, venue.operatorId, () => {
        throw new AppError("receipt.no_printer", {});
      });
    });

    expect(await jobsSince(before)).toEqual([{ saleId: correction, copy: true }]);
    expect(await listed()).toEqual([receipt]);
    expect(warn).toHaveBeenCalledWith("receipt.optional_document_failed", {
      operation: "deliverOwedEarlier",
      saleId: receipt,
      code: "receipt.no_printer",
    });
  });
});
