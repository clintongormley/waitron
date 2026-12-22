import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import {
  billAdvances,
  billPayments,
  devices,
  printAgents,
  printJobs,
  readSettings,
  receiptReprints,
  sales,
  saveSettings,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { createPrinter, updatePrinter } from "@waitron/printing";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { bookingAdvanceServices } from "./booking-advance.js";
import { expireInvoiceEmail, startInvoiceEmail } from "./invoice-delivery.js";
import { claimInvoicePrintJobs, reportInvoicePrintJob } from "./invoice-print.js";
import { mountOrdersApi } from "./orders-api.js";
import type { AdvanceVenue } from "./testing/advance-bills.js";
import {
  cashPayment,
  fiscalRecordCount,
  inTx,
  seatedWith,
  send,
  type Answer,
} from "./testing/bill-venue.js";
import { ACME, bookedParty, provisionBookingVenue } from "./testing/booked-party.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import {
  adminTillCookie,
  makeFullInvoice,
  setReceiptContact,
} from "./testing/full-invoice-give-back.js";
import { sessionHolding } from "./testing/session-holding.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { VENUE_PRINTERS } from "./venue-printers.js";

let at: AdvanceVenue;
let adminToken: string;
let admin: string;
let agentId: string;
const orders = new Hono();
const venue = () => at.venue;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    at = await provisionBookingVenue(db);
    await inTx(at.venue, (tx) => setReceiptContact(tx, "sala@example.test"));
    adminToken = (
      await inTx(at.venue, (tx) =>
        startManagementSession(tx, { method: "password", personId: at.venue.adminId }),
      )
    ).token;
    admin = `${MANAGEMENT_COOKIE}=${adminToken}`;
    mountOrdersApi(
      orders,
      {
        db,
        backend: at.venue.backend,
        cfg: { nodeId: at.venue.cfg.nodeId },
        tradingContext: at.venue.cfg,
        invoiceEmailAvailable: () => Promise.resolve(true),
      },
      () => {},
    );
  },
});

beforeEach(async () => {
  await chooseVenuePrinter(null);
  [{ id: agentId }] = (await inTx(venue(), (tx) =>
    tx
      .insert(printAgents)
      .values({ name: `Agent ${randomUUID()}`, tokenHash: "scrypt$fixture" })
      .returning({ id: printAgents.id }),
  )) as [{ id: string }];
});

async function chooseVenuePrinter(printerId: string | null) {
  await inTx(venue(), async (tx) => {
    const { revision } = await readSettings(tx, VENUE_PRINTERS);
    await saveSettings(tx, VENUE_PRINTERS, {
      doc: { receiptPrinterId: printerId, invoicePrinterId: printerId },
      expectedRevision: revision,
      personId: null,
    });
  });
}

async function receiptPrinter(): Promise<string> {
  const { id } = await inTx(venue(), (tx) =>
    createPrinter(tx, {
      name: `Bar ${randomUUID().slice(0, 6)}`,
      transport: "network_tcp",
      host: `${randomUUID()}.test`,
      paperWidth: "80mm",
    }),
  );
  return id;
}

/** The agent takes the printer's one due job and reports it printed; what it printed. */
async function printed(printerId: string): Promise<string> {
  const jobs = await inTx(venue(), (tx) =>
    claimInvoicePrintJobs(tx, agentId, { visibleKeys: [], printerId }),
  );
  expect(jobs).toHaveLength(1);
  const [job] = jobs;
  const [stored] = await inTx(venue(), (tx) =>
    tx.select({ payload: printJobs.payload }).from(printJobs).where(eq(printJobs.id, job!.id)),
  );
  expect(
    await inTx(venue(), (tx) =>
      reportInvoicePrintJob(tx, {
        agentId,
        jobId: job!.id,
        invoiceClaim: job!.invoiceClaim,
        outcome: { status: "done" },
      }),
    ),
  ).toBe(true);
  return decodeTicket(stored!.payload);
}

const path = (id: string, action = "") => `/management-api/orders/${id}${action}`;
const detail = (id: string, cookie = admin) => send(orders, cookie, "GET", path(id));
const reprint = (id: string, printerId: string, cookie = admin) =>
  send(orders, cookie, "POST", path(id, "/reprint"), { printerId });
const print = (id: string, printerId: string, cookie = admin) =>
  send(orders, cookie, "POST", path(id, "/invoice-deliveries"), {
    medium: "print",
    printerId,
    requestKey: randomUUID(),
  });
const email = (id: string, cookie = admin) =>
  send(orders, cookie, "POST", path(id, "/invoice-deliveries"), {
    medium: "email",
    recipient: "guest@example.test",
    requestKey: randomUUID(),
  });
const retry = (id: string, deliveryId: string, cookie = admin) =>
  send(orders, cookie, "POST", path(id, `/invoice-deliveries/${deliveryId}/retry`), {
    requestKey: randomUUID(),
  });
const pdf = (id: string, cookie = admin) =>
  send(orders, cookie, "POST", path(id, "/invoice-pdf"), {});

const bookingPayment = async (invoice: "ticket" | "full") =>
  (await bookedParty(at, "Set dinner", { invoice, amount: "40.00" })).advanceSaleId;

/** A cash payment of €1.00 on an open bill, issued its own receipt or full invoice, which the till's
 * printer has printed; its sale id. */
async function paymentOnAccount(invoice: "ticket" | "full"): Promise<string> {
  const tillPrinter = await receiptPrinter();
  await inTx(venue(), (tx) =>
    tx
      .update(devices)
      .set({ receiptPrinterId: tillPrinter })
      .where(eq(devices.id, venue().deviceId)),
  );
  const { tabId } = await seatedWith(venue(), "Small beer");
  const paid = await send(
    venue().app,
    venue().cookie,
    "POST",
    `/api/working-orders/${tabId}/payments`,
    {
      submissionId: randomUUID(),
      kind: "contribution",
      amount: "1.00",
      method: "cash",
      tendered: "1.00",
      applied: "1.00",
      tip: "0.00",
      ownReceipt: true,
      ...(invoice === "full" && { invoice: { invoiceType: "F1", recipient: ACME } }),
    },
  );
  expect(paid.status, JSON.stringify(paid.json)).toBe(200);
  const [advance] = await inTx(venue(), (tx) =>
    tx
      .select({ saleId: billAdvances.advanceSaleId })
      .from(billAdvances)
      .innerJoin(billPayments, eq(billPayments.id, billAdvances.billPaymentId))
      .where(eq(billPayments.workingOrderId, tabId)),
  );
  await printed(tillPrinter);
  return advance!.saleId;
}

const numberOf = async (id: string) =>
  ((await detail(id)).json.row as { invoiceNumber: string }).invoiceNumber;

/** Every Orders action asked for `id`, answered as an order that does not exist. */
async function expectNotFound(id: string) {
  const printerId = await receiptPrinter();
  const answers: Record<string, Answer> = {
    reprint: await reprint(id, printerId),
    print: await print(id, printerId),
    email: await email(id),
    retry: await retry(id, randomUUID()),
    pdf: await pdf(id),
  };
  for (const [action, answer] of Object.entries(answers))
    expect(answer, action).toMatchObject({
      status: 404,
      json: { code: "working_order.not_found", params: { workingOrderId: id } },
    });
}

describe("a sale with no order, asked for by its own id", () => {
  it.each([
    ["a booking payment", bookingPayment],
    ["a payment on account", paymentOnAccount],
  ] as const)("reprints the receipt of %s, filing nothing", async (_name, issue) => {
    const saleId = await issue("ticket");
    const printerId = await receiptPrinter();
    const filed = fiscalRecordCount(venue());

    const answer = await reprint(saleId, printerId);

    expect(answer, JSON.stringify(answer.json)).toMatchObject({ status: 202 });
    expect(await printed(printerId)).toContain(await numberOf(saleId));
    expect(
      await inTx(venue(), (tx) =>
        tx
          .select({ personId: receiptReprints.personId, printJobId: receiptReprints.printJobId })
          .from(receiptReprints)
          .where(eq(receiptReprints.saleId, saleId)),
      ),
    ).toEqual([{ personId: venue().adminId, printJobId: answer.json.jobId }]);
    expect(fiscalRecordCount(venue())).toBe(filed);
  });

  it.each([
    ["a booking payment", bookingPayment, "original"],
    ["a payment on account", paymentOnAccount, "duplicate"],
  ] as const)("prints, emails and downloads the full invoice of %s", async (_, issue, first) => {
    const saleId = await issue("full");
    const number = await numberOf(saleId);
    const printerId = await receiptPrinter();
    const filed = fiscalRecordCount(venue());

    expect(await print(saleId, printerId)).toMatchObject({
      status: 200,
      json: { medium: "receipt", designation: first, status: "queued" },
    });
    const paper = await printed(printerId);
    expect(paper).toContain(number);
    expect(paper).toContain(ACME.legalName);

    expect(await email(saleId)).toMatchObject({
      status: 200,
      json: { medium: "email", designation: "duplicate", status: "queued" },
    });
    const download = await pdf(saleId);
    expect(download.status).toBe(200);
    expect(download.json.body).toMatch(/^%PDF-/);
    expect(fiscalRecordCount(venue())).toBe(filed);
  });

  it("sends a booking payment's failed email again", async () => {
    const saleId = await bookingPayment("full");
    const queued = await email(saleId);
    expect(queued.status).toBe(200);
    const deliveryId = queued.json.id as string;
    await inTx(venue(), async (tx) => {
      await startInvoiceEmail(tx, deliveryId);
      await expireInvoiceEmail(tx, deliveryId, new Date());
    });
    expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);

    expect(await retry(saleId, deliveryId)).toMatchObject({
      status: 200,
      json: { medium: "email", designation: "original", status: "queued" },
    });
    expect(await alertsOf(venue(), saleId)).toEqual([]);
  });

  it.each(["ticket", "full"] as const)(
    "takes a booking payment's %s off the undelivered list once its paper is out",
    async (invoice) => {
      const saleId = await bookingPayment(invoice);
      expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
      const printerId = await receiptPrinter();

      expect((await (invoice === "ticket" ? reprint : print)(saleId, printerId)).status).toBe(
        invoice === "ticket" ? 202 : 200,
      );
      await printed(printerId);

      expect(await alertsOf(venue(), saleId)).toEqual([]);
    },
  );

  it("takes a receipt waiting at a switched-off printer off the list once it is printed elsewhere", async () => {
    const off = await receiptPrinter();
    await chooseVenuePrinter(off);
    const saleId = await bookingPayment("ticket");
    await inTx(venue(), (tx) => updatePrinter(tx, off, { active: false }));
    expect(await alertsOf(venue(), saleId)).toEqual(["failed"]);
    const printerId = await receiptPrinter();

    expect((await reprint(saleId, printerId)).status).toBe(202);
    await printed(printerId);

    expect(await alertsOf(venue(), saleId)).toEqual([]);
  });

  it("emails the receipt of a booking payment, and refuses it as an invoice to print or download", async () => {
    const saleId = await bookingPayment("ticket");
    const printerId = await receiptPrinter();
    for (const answer of [await print(saleId, printerId), await pdf(saleId)])
      expect(answer).toMatchObject({
        status: 409,
        json: { code: "invoice_delivery.full_invoice_required" },
      });
    expect(await email(saleId)).toMatchObject({
      status: 200,
      json: { medium: "email", designation: "original", status: "queued" },
    });
  });

  it("asks for the permissions a bill's document asks for", async () => {
    const saleId = await bookingPayment("full");
    const printerId = await receiptPrinter();
    const { cookie: nobody } = await sessionHolding(venue().db, []);
    const { cookie: viewer } = await sessionHolding(venue().db, ["report.view"]);
    // Without report.view the Orders list shows no sale without an order.
    for (const answer of [
      await detail(saleId, nobody),
      await reprint(saleId, printerId, nobody),
      await print(saleId, printerId, nobody),
    ])
      expect(answer).toMatchObject({ status: 404, json: { code: "working_order.not_found" } });
    for (const cookie of [nobody, viewer])
      for (const answer of [
        await email(saleId, cookie),
        await retry(saleId, randomUUID(), cookie),
        await pdf(saleId, cookie),
      ])
        expect(answer).toMatchObject({
          status: 403,
          json: { code: "authorization.not_permitted" },
        });
    expect((await print(saleId, printerId, viewer)).status).toBe(200);
  });
});

describe("what Orders does not open stays refused", () => {
  it("an unknown id", async () => {
    await expectNotFound(randomUUID());
  });

  it("a bill's sale by its own id, while the bill's id prints it", async () => {
    const { tabId } = await seatedWith(venue(), "Small beer");
    const paid = await cashPayment(venue(), venue().cookie, tabId, "3.00");
    expect(paid.status, JSON.stringify(paid.json)).toBe(200);
    const [sale] = await inTx(venue(), (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, tabId)),
    );
    expect((await detail(sale!.id)).status).toBe(404);
    await expectNotFound(sale!.id);

    const printerId = await receiptPrinter();
    expect((await reprint(tabId, printerId)).status).toBe(202);
    expect(await printed(printerId)).toContain(await numberOf(tabId));
  });

  it.each(["ticket", "full"] as const)(
    "the correction a No-show files for a booking payment's %s",
    async (invoice) => {
      const saleId = await bookingPayment(invoice);
      const core = bookingAdvanceServices(venue().cfg, {
        admission: testTradingAdmission(),
        backend: venue().backend,
        clock: venue().clock,
        invoiceEmailAvailable: () => Promise.resolve(true),
      });
      const [described] = await inTx(venue(), (tx) => core.describeAdvances(tx, [saleId]));
      const [correction] = await core.withIssuance(venue().db, (tx) =>
        core.creditBookingAdvances(tx, {
          saleIds: [saleId],
          payments: [{ saleId, amount: described!.left!, invoiceNumber: described!.invoiceNumber }],
          outcome: "kept",
          authz: { managementSessionId: adminToken },
          personId: venue().adminId,
        }),
      );

      expect((await detail(correction!.correctiveSaleId)).status).toBe(404);
      await expectNotFound(correction!.correctiveSaleId);
      expect((await detail(saleId)).status).toBe(200);
    },
  );

  it("the credit and the full invoice filed when a booking payment's receipt is made a full invoice", async () => {
    const saleId = await bookingPayment("ticket");
    const made = await makeFullInvoice(
      venue().app,
      await inTx(venue(), (tx) => adminTillCookie(tx, venue())),
      saleId,
    );
    for (const id of [made.creditSaleId, made.invoiceSaleId]) {
      expect((await detail(id)).status).toBe(404);
      await expectNotFound(id);
    }
    expect((await detail(saleId)).status).toBe(200);
  });
});
