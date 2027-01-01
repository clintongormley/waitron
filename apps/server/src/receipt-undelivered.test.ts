import { TORTE } from "./testing/venue-dessert.js";
import { readUndeliveredInvoices } from "./alert-sources.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createAdjustmentReason } from "@waitron/adjustments";
import {
  billAdvances,
  billPayments,
  deviceProfiles,
  devices,
  drawerOpens,
  invoiceDeliveries,
  outgoingMail,
  printers,
  printJobs,
  readVenueClock,
  receiptReprints,
  sales,
  taxpayer,
  unpaidDepartures,
  workingOrders,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import {
  endDeletedPrinterJobs,
  enqueuePrintJob,
  MAX_DELIVERY_ATTEMPTS,
  PRINTER_DELETED,
} from "@waitron/printing";
import { businessDayAt, businessDayBounds, deviceOrigin } from "@waitron/shared";
import { readBillEditState } from "./bill-editing.js";
import { completeBillPayment, issueIfFullyPaid } from "./bill-payment-settlement.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { closeOfDayConfig, issueBillAtClose } from "./close-of-day.js";
import { closePrintedAtClose } from "./day-close-finish.js";
import type { CloseDeferredRequest } from "./deferred-close-types.js";
import {
  departureOwesReceipt,
  givenUpOriginals,
  printOwedTickets,
  startFreshRounds,
} from "./owed-receipts.js";
import {
  abandonInvoiceEmail,
  reserveInvoiceDelivery,
  startInvoiceEmail,
} from "./invoice-delivery.js";
import * as receiptPrint from "./receipt-print.js";
import { recordReceiptUndelivered, recordRestoredAdvance } from "./receipt-undelivered.js";
import { lineIdOf, REASONS } from "./testing/adjustment-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import {
  capturedPendingPayment,
  inTx,
  partyRevisionOf,
  refundAsManager,
  refundCashAsManager,
  seatedWith,
  send,
  tabWith,
  torteByReaderBody,
  type Answer,
} from "./testing/bill-venue.js";
import { cancelItemHttp, seedGivenAwayLine } from "./testing/cancel-line.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { clockAt, deferredCloseKit } from "./testing/deferred-close-fixture.js";
import { closeRequest, expectClosedByButton } from "./testing/exactly-paid-fixture.js";
import {
  adminTillCookie,
  chooseFullInvoice,
  CUSTOMER_TAX_ID,
  makeFullInvoice,
  payPart,
  setReceiptContact,
  type Part,
} from "./testing/full-invoice-give-back.js";
import { mailEnds } from "./testing/mail-ends.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { provisionOrderVenue, type OrderVenue } from "./testing/order-venue.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { closeBillOnNextDay } from "./testing/later-sale-date-fixture.js";
import { drawerJobs, useDepartmentPrinters } from "./testing/venue-printing.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

vi.mock("./owed-receipts.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./owed-receipts.js")>();
  return { ...actual, departureOwesReceipt: vi.fn(actual.departureOwesReceipt) };
});

/** Everything here is done on the venue's first till, unless it says otherwise. */
let venue: OrderVenue;
let printerId: string;
let profileId: string;
let reasonId: string;

const ACTIONS = [
  ...new Set([
    ...BASIC_ACTIONS,
    "hand-keyed-card-payment",
    "integrated-card-payment",
    "open-cash-drawer",
    "take-cash",
    "print-receipt",
  ]),
];

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    const made = await provisionOrderVenue(db);
    venue = {
      ...made,
      app: made.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) }),
    };
    printerId = venue.printerId;
    await inTx(venue, async (tx) => {
      await setReceiptContact(tx, "venue@example.test");
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      const [device] = await tx.select().from(devices).where(eq(devices.id, venue.deviceId));
      profileId = device!.deviceProfileId!;
      await listInvoicePrinter(tx, { profileId, isDefault: false, printerId });
      reasonId = (await createAdjustmentReason(tx, REASONS.house)).id;
    });
  },
});

const withPrinter = (on: boolean) =>
  inTx(venue, (tx) =>
    tx
      .update(devices)
      .set({ receiptPrinterId: on ? printerId : null })
      .where(eq(devices.id, venue.deviceId)),
  );

const withActions = (capabilities: string[]) =>
  inTx(venue, (tx) =>
    tx.update(deviceProfiles).set({ capabilities }).where(eq(deviceProfiles.id, profileId)),
  );

const printerSwitched = (active: boolean) =>
  inTx(venue, (tx) => tx.update(printers).set({ active }).where(eq(printers.id, printerId)));

beforeEach(async () => {
  await withPrinter(true);
  await withActions(ACTIONS);
  await printerSwitched(true);
});

/** Every document the server reports it failed to make, from here to the end of the test. */
function failedDocuments() {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => {});
  onTestFinished(() => warned.mockRestore());
  return () => warned.mock.calls.filter(([event]) => event === "receipt.optional_document_failed");
}

const post = (path: string, body: unknown) => send(venue.app, venue.cookie, "POST", path, body);

function ok(answer: Answer): Answer {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer;
}

const orderOf = async (billId: string) =>
  (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!;

const editOf = (billId: string) => inTx(venue, (tx) => readBillEditState(tx, billId));

/** Gives line `lineNo` away, answering what was sent and what came back. */
async function comp(billId: string, lineNo: number) {
  const body = {
    expectedEdit: await editOf(billId),
    submissionId: randomUUID(),
    expectedRevision: (await orderOf(billId)).revision,
    lineId: await lineIdOf(venue, billId, lineNo),
    reasonId,
    note: null,
    action: "comp",
  };
  const answer = ok(await post(`/api/working-orders/${billId}/adjustments`, body));
  return { body, answer };
}

/** The button's press after `change` left the bill with nothing to pay. */
const pressed = (billId: string, change: Answer) =>
  expectClosedByButton(venue, venue.cookie, billId, change);

async function saleOf(billId: string) {
  const [sale] = await venue.db.select().from(sales).where(eq(sales.workingOrderId, billId));
  return sale;
}

const deliveriesOf = (saleId: string) =>
  venue.db
    .select({
      medium: invoiceDeliveries.medium,
      designation: invoiceDeliveries.designation,
      status: invoiceDeliveries.status,
      personId: invoiceDeliveries.personId,
    })
    .from(invoiceDeliveries)
    .where(eq(invoiceDeliveries.saleId, saleId));

const receiptsOf = (saleId: string) =>
  venue.db
    .select({
      id: printJobs.id,
      printerId: printJobs.printerId,
      copy: printJobs.receiptCopy,
      status: printJobs.status,
      payload: printJobs.payload,
    })
    .from(printJobs)
    .where(and(eq(printJobs.saleId, saleId), eq(printJobs.kind, "document")));

const reportJob = (jobId: string, values: Partial<typeof printJobs.$inferInsert>) =>
  venue.db.update(printJobs).set(values).where(eq(printJobs.id, jobId));

const jobPrinted = (jobId: string) =>
  reportJob(jobId, { status: "done", deliveredAt: new Date().toISOString() });

const jobGaveUp = (jobId: string) =>
  reportJob(jobId, {
    status: "failed",
    attempts: MAX_DELIVERY_ATTEMPTS,
    lastError: "refused",
    claimedAt: new Date().toISOString(),
  });

const emailUnknown = (deliveryId: string) =>
  inTx(venue, async (tx) => {
    await startInvoiceEmail(tx, deliveryId);
    await abandonInvoiceEmail(tx, deliveryId, new Date());
  });

/** One pass of the job that prints owed receipts, 11 minutes from now. */
const owedPass = () =>
  printOwedTickets(
    { db: venue.db, backend: venue.backend, cfg: venue.cfg, log: () => {} },
    new Date(Date.now() + 11 * 60_000),
  );

async function copyFromOrders(sale: typeof sales.$inferSelect): Promise<string> {
  const copy = await send(
    venue.orders,
    venue.adminDashboard,
    "POST",
    `/management-api/orders/${sale.workingOrderId}/reprint`,
    { printerId },
  );
  expect(copy.status, JSON.stringify(copy.json)).toBe(202);
  return copy.json.jobId as string;
}

const notDelivered = (personId: string | null = venue.operatorId) => ({
  medium: "receipt",
  designation: "original",
  status: "failed",
  personId,
});

interface Closing {
  /** Line 1 House salad 12.00, line 2 Torte 18.00, unless it says otherwise. */
  dishes?: string[];
  counter?: true;
  first?: Part;
  act: (bill: { tabId: string; paymentId?: string | undefined }) => Promise<unknown>;
}

const closings: Record<string, Closing> = {
  "cancelling a dish": {
    first: { cash: "12.00" },
    act: async ({ tabId }) =>
      pressed(tabId, await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2)),
  },
  "a discount": {
    first: { cash: "12.00" },
    act: async ({ tabId }) => pressed(tabId, (await comp(tabId, 2)).answer),
  },
  "saving the order with a dish fewer": {
    counter: true,
    first: { cash: "12.00" },
    act: async ({ tabId }) =>
      pressed(
        tabId,
        await send(venue.app, venue.cookie, "PUT", `/api/working-orders/${tabId}`, {
          dining: "eat_in",
          lines: [
            {
              workingOrderLineId: await lineIdOf(venue, tabId, 1),
              menuItemId: venue.offerFor("House salad"),
              quantity: "1",
            },
          ],
          revision: (await orderOf(tabId)).revision,
          expectedEdit: await editOf(tabId),
        }),
      ),
  },
  "moving a dish to a new bill": {
    first: { cash: "12.00" },
    act: async ({ tabId }) => {
      const path = `/api/bills/${tabId}/move-dishes`;
      const body = await observedBillActionBody(venue.db, path, {
        lineIds: [await lineIdOf(venue, tabId, 2)],
        toBillId: null,
        expectedPartyRevision: await partyRevisionOf(venue, tabId),
      });
      await pressed(tabId, await post(path, body));
    },
  },
  "paying for the other dish on its own bill": {
    first: { cash: "12.00" },
    act: async ({ tabId }) =>
      ok(
        await post(
          `/api/working-orders/${tabId}/item-payments`,
          await torteByReaderBody(venue, tabId),
        ),
      ),
  },
  "giving cash back": {
    first: { cash: "15.00" },
    act: async ({ tabId, paymentId }) => {
      await comp(tabId, 2);
      await pressed(tabId, await refundAsManager(venue, tabId, paymentId!, "3.00"));
    },
  },
  "giving card money back": {
    first: { reader: "15.00" },
    act: async ({ tabId, paymentId }) => {
      await comp(tabId, 2);
      await pressed(tabId, await refundAsManager(venue, tabId, paymentId!, "3.00"));
    },
  },
  "keeping the excess as a tip": {
    first: { card: "15.00" },
    act: async ({ tabId }) => {
      await comp(tabId, 2);
      await pressed(
        tabId,
        await post(`/api/working-orders/${tabId}/overpaid/keep-as-tip`, {
          submissionId: randomUUID(),
          overpaid: "3.00",
          tip: "3.00",
        }),
      );
    },
  },
  "closing a bill given away in full": {
    dishes: ["House salad"],
    act: async ({ tabId }) => {
      await seedGivenAwayLine(venue, tabId, 1);
      await payPart(venue, tabId, { cash: "0.00" });
    },
  },
  "a card payment finishing later": {
    act: async ({ tabId }) => {
      const id = await capturedPendingPayment(venue, tabId, 3000, { deviceId: venue.deviceId });
      await inTx(venue, (tx) =>
        completeBillPayment(
          tx,
          {
            admission: testTradingAdmission(),
            db: venue.db,
            backend: venue.backend,
            clock: venue.clock,
          },
          venue.cfg,
          id,
          new Date(),
        ),
      );
    },
  },
  "answering a bill copied from the old box": {
    act: async ({ tabId }) => {
      await venue.db.insert(billPayments).values({
        workingOrderId: tabId,
        submissionId: randomUUID(),
        fingerprint: "copied",
        kind: "contribution",
        method: "cash",
        applied: 3000,
        tendered: 3000,
        state: "received",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        receivedAt: new Date().toISOString(),
      });
      await inTx(venue, (tx) => leaveOpenBillsForStaffTx(tx, "emergency_switch"));
      ok(
        await post(`/api/working-orders/${tabId}/copied-bill-answer`, {
          expectedRevision: (await orderOf(tabId)).revision,
          expectedEdit: await editOf(tabId),
          answer: "normal",
        }),
      );
    },
  },
};

/** A bill with its first payment taken, which `closing` then closes after `between` ran. */
async function closedBy(
  closing: Closing,
  between: (billId: string) => Promise<unknown>,
): Promise<typeof sales.$inferSelect> {
  const dishes = closing.dishes ?? ["House salad", TORTE];
  const tabId =
    closing.counter === true
      ? await tabWith(venue, ...dishes)
      : (await seatedWith(venue, ...dishes)).tabId;
  await between(tabId);
  const paymentId = closing.first && (await payPart(venue, tabId, closing.first));
  expect(await saleOf(tabId)).toBeUndefined();
  await closing.act({ tabId, paymentId });
  const sale = await saleOf(tabId);
  expect(sale).toBeDefined();
  return sale!;
}

describe("a bill that closes", () => {
  for (const [name, closing] of Object.entries(closings)) {
    it(`by ${name} on a till with no receipt printer is listed as not delivered`, async () => {
      const sale = await closedBy(closing, () => withPrinter(false));

      expect(await deliveriesOf(sale.id)).toEqual([notDelivered()]);
      expect(await receiptsOf(sale.id)).toEqual([]);
      expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
    });

    it(`by ${name} on a till that can print is left to print once, and not listed`, async () => {
      const sale = await closedBy(closing, () => Promise.resolve());

      expect(await deliveriesOf(sale.id)).toEqual([]);
      expect(await alertsOf(venue, sale.id)).toEqual([]);
      expect((await owedPass()).queued).toContain(sale.id);
      expect((await owedPass()).queued).not.toContain(sale.id);
      expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    });
  }

  it("is listed when the till has a printer but its profile may not print receipts", async () => {
    const sale = await closedBy(closings["a discount"]!, () =>
      withActions(ACTIONS.filter((action) => action !== "print-receipt")),
    );

    expect(await deliveriesOf(sale.id)).toEqual([notDelivered()]);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
  });

  it("is listed while queued at a switched-off receipt printer", async () => {
    const sale = await closedBy(closings["a discount"]!, () => printerSwitched(false));

    expect(await deliveriesOf(sale.id)).toEqual([]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
    expect((await owedPass()).queued).toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
    await printerSwitched(true);
    await jobPrinted((await receiptsOf(sale.id))[0]!.id);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("as a full invoice to be emailed is emailed, and not listed", async () => {
    const failed = failedDocuments();
    const sale = await closedBy(closings["a discount"]!, async (billId) => {
      await withPrinter(false);
      await chooseFullInvoice(venue, billId, { medium: "email", recipient: "guest@example.test" });
    });

    expect(await deliveriesOf(sale.id)).toEqual([
      { ...notDelivered(), medium: "email", status: "queued" },
    ]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
    expect(failed()).toEqual([]);
  });

  it("as a full invoice for a receipt printer staff chose is left to print there, and not listed", async () => {
    const sale = await closedBy(closings["a discount"]!, async (billId) => {
      await withPrinter(false);
      await chooseFullInvoice(venue, billId, { medium: "receipt", printerId });
    });

    expect(await deliveriesOf(sale.id)).toEqual([]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
    expect((await owedPass()).queued).toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
  });

  it.each([true, false])(
    "as a full invoice another till chose a receipt printer for follows this till's printer (has one: %s)",
    async (hasPrinter) => {
      const sale = await closedBy(closings["a discount"]!, async (billId) => {
        await withPrinter(hasPrinter);
        await chooseFullInvoice({ ...venue, cookie: venue.cookie2 }, billId, {
          medium: "receipt",
          printerId,
        });
        expect((await orderOf(billId)).invoiceDelivery).toEqual({
          medium: "receipt",
          printerId,
          deviceId: venue.device2Id,
        });
      });

      expect(sale.deviceId).toBe(venue.deviceId);
      expect(await alertsOf(venue, sale.id)).toEqual(hasPrinter ? [] : ["failed"]);
      const { queued } = await owedPass();
      expect(queued.includes(sale.id)).toBe(hasPrinter);
      expect(await receiptsOf(sale.id)).toMatchObject(
        hasPrinter ? [{ printerId, copy: false }] : [],
      );
    },
  );

  it("is left to the job that prints owed receipts when its print gives up, and not listed", async () => {
    const sale = await closedBy(closings["a discount"]!, () => Promise.resolve());
    await owedPass();
    await jobGaveUp((await receiptsOf(sale.id))[0]!.id);

    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("lists two exhausted originals once after a day until an Orders copy prints", async () => {
    const sale = await closedBy(closings["a discount"]!, () => Promise.resolve());
    await owedPass();
    await jobGaveUp((await receiptsOf(sale.id))[0]!.id);
    const retry = await inTx(venue, (tx) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, {
        saleId: sale.id,
        receiptCopy: false,
      }),
    );
    await jobGaveUp(retry.jobId);
    const day = Date.parse(sale.issuedAt) + 86400000;
    const listed = async (ms: number) =>
      (await inTx(venue, (tx) => readUndeliveredInvoices(tx, new Date(day + ms)))).filter(
        (row) => row.sale.id === sale.id,
      );
    expect(await listed(0)).toEqual([]);
    expect(await listed(1)).toMatchObject([
      { sale: { number: sale.invoiceNumber }, found: { kind: "failed" } },
    ]);
    await jobPrinted(await copyFromOrders(sale));
    expect(await listed(1)).toEqual([]);
  });

  it("is listed once when the till sends the same request again", async () => {
    await withPrinter(false);
    const { tabId } = await seatedWith(venue, "House salad", TORTE);
    await payPart(venue, tabId, { cash: "12.00" });
    const { body, answer } = await comp(tabId, 2);
    const press = closeRequest({ expectedEdit: await editOf(tabId) });
    const closed = ok(await post(`/api/working-orders/${tabId}/payments`, press));

    const again = ok(await post(`/api/working-orders/${tabId}/adjustments`, body));
    const pressedAgain = ok(await post(`/api/working-orders/${tabId}/payments`, press));

    expect(again.json).toEqual(answer.json);
    expect(pressedAgain.json.invoice).toEqual(closed.json.invoice);
    const sale = await saleOf(tabId);
    expect(await deliveriesOf(sale!.id)).toEqual([notDelivered()]);
    expect(await receiptsOf(sale!.id)).toEqual([]);
  });

  it("leaves neither the receipt nor its listing when what closed it is undone", async () => {
    await withPrinter(false);
    const { tabId } = await seatedWith(venue, "House salad");
    const before = venue.db.all(sql`select id from invoice_deliveries`);
    let listed = 0;
    await seedGivenAwayLine(venue, tabId, 1);

    await expect(
      inTx(venue, async (tx) => {
        await issueIfFullyPaid(
          tx,
          {
            admission: testTradingAdmission(),
            db: venue.db,
            backend: venue.backend,
            clock: venue.clock,
          },
          { ...venue.cfg, origin: deviceOrigin(venue.deviceId) },
          tabId,
          venue.operatorId,
          { closeZero: true },
        );

        listed = (await tx.select().from(invoiceDeliveries)).length - before.length;
        throw new Error("undone");
      }),
    ).rejects.toThrow("undone");

    expect(listed).toBe(1);
    expect(await saleOf(tabId)).toBeUndefined();
    expect(venue.db.all(sql`select id from invoice_deliveries`)).toEqual(before);
  });

  it.each([false, true])(
    "leaves the list once its receipt is printed from Find a bill (full invoice: %s)",
    async (full) => {
      const sale = await closedBy(closings["a discount"]!, async (billId) => {
        await withPrinter(false);
        if (full) await chooseFullInvoice(venue, billId);
      });
      expect(sale.counterpartyTaxId).toBe(full ? CUSTOMER_TAX_ID : null);
      expect(await deliveriesOf(sale.id)).toEqual([notDelivered()]);
      expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);

      await withPrinter(true);
      ok(await post(`/api/sales/${sale.workingOrderId}/receipt`, {}));
      const jobs = await receiptsOf(sale.id);
      expect(jobs).toMatchObject([{ printerId, copy: false }]);
      await jobPrinted(jobs[0]!.id);

      expect(await alertsOf(venue, sale.id)).toEqual([]);
      expect((await owedPass()).queued).not.toContain(sale.id);
    },
  );

  it("leaves the list once the till is given a printer and the owed receipt prints", async () => {
    const sale = await closedBy(closings["a discount"]!, () => withPrinter(false));

    await withPrinter(true);
    expect((await owedPass()).queued).toContain(sale.id);
    await jobPrinted((await receiptsOf(sale.id))[0]!.id);

    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("is not printed again by a till given a printer once Orders has printed it", async () => {
    const sale = await closedBy(closings["a discount"]!, () => withPrinter(false));
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);

    await jobPrinted(await copyFromOrders(sale));
    expect(await alertsOf(venue, sale.id)).toEqual([]);

    await withPrinter(true);
    expect((await owedPass()).queued).not.toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ copy: false }]);
  });

  it("leaves the list while a print from Orders waits, and is not printed again by a till given a printer", async () => {
    const sale = await closedBy(closings["a discount"]!, () => withPrinter(false));

    await copyFromOrders(sale);
    expect(await alertsOf(venue, sale.id)).toEqual([]);

    await withPrinter(true);
    expect((await owedPass()).queued).not.toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
  });

  it("is listed again once the print from Orders gives up", async () => {
    const sale = await closedBy(closings["a discount"]!, () => withPrinter(false));

    await jobGaveUp(await copyFromOrders(sale));

    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
  });

  it("as a full invoice is still listed, and printed, after a copy has printed", async () => {
    const sale = await closedBy(closings["a discount"]!, async (billId) => {
      await withPrinter(false);
      await chooseFullInvoice(venue, billId);
    });

    // Queued directly: Orders refuses a copy of a full invoice whose original has not gone out.
    const copy = await inTx(venue, (tx) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, {
        saleId: sale.id,
        receiptCopy: true,
      }),
    );
    await jobPrinted(copy.jobId);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);

    await withPrinter(true);
    expect((await owedPass()).queued).toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ copy: true }, { printerId, copy: false }]);
  });
});

describe("a bill's receipt emailed at payment", () => {
  async function emailedBill(outcome: "failed" | "unknown", full = false) {
    const { tabId } = await seatedWith(venue, "House salad");
    if (full) await chooseFullInvoice(venue, tabId);
    await payPart(venue, tabId, { cash: "12.00" });
    const sale = (await saleOf(tabId))!;
    expect(sale.counterpartyTaxId).toBe(full ? CUSTOMER_TAX_ID : null);
    expect(await receiptsOf(sale.id)).toEqual([]);
    const body = { medium: "email", recipient: "ana@example.test", requestKey: randomUUID() };
    const { json } = ok(await post(`/api/sales/${tabId}/deliveries`, body));
    if (outcome === "unknown") await emailUnknown(json.id as string);
    else await mailEnds(venue, outcome, sale.id);
    return { tabId, saleId: sale.id };
  }

  it.each([
    ["failed", false, false],
    ["unknown", false, true],
    ["failed", true, false],
    ["unknown", true, false],
  ] as const)(
    "that ended %s (full invoice: %s) first prints at the till's request as a copy: %s",
    async (outcome, full, copy) => {
      const { tabId, saleId } = await emailedBill(outcome, full);

      ok(await post(`/api/sales/${tabId}/receipt`, {}));

      const [printed, ...others] = await receiptsOf(saleId);
      expect(others).toEqual([]);
      expect(printed).toMatchObject({ printerId, copy });
      expect(decodeTicket(printed!.payload!).includes("DUPLICADO")).toBe(copy);
    },
  );

  it("that failed is followed by its print, and alerted again only if that gives up", async () => {
    const { tabId, saleId } = await emailedBill("failed");
    expect(await alertsOf(venue, saleId)).toEqual(["failed"]);

    ok(await post(`/api/sales/${tabId}/receipt`, {}));
    const [printed] = await receiptsOf(saleId);
    const read = await send(
      venue.app,
      venue.cookie,
      "GET",
      `/api/sales/${tabId}/deliveries?medium=email`,
    );
    expect(read.json).toMatchObject({
      current: { id: printed!.id, medium: "receipt", status: "queued" },
      history: [{ medium: "receipt" }, { medium: "email", status: "failed" }],
    });
    expect(await alertsOf(venue, saleId)).toEqual([]);

    await jobGaveUp(printed!.id);
    expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
  });

  it("that failed keeps its alert while its print waits at a printer switched off", async () => {
    const { tabId, saleId } = await emailedBill("failed");
    ok(await post(`/api/sales/${tabId}/receipt`, {}));
    await printerSwitched(false);

    expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
  });

  it("that may have arrived is not printed when the till asks for what is owed, and its copy ends the alert", async () => {
    const { tabId, saleId } = await emailedBill("unknown");
    ok(await post(`/api/sales/${tabId}/receipt`, { ifOwed: true }));
    expect((await owedPass()).queued).not.toContain(saleId);
    expect(await receiptsOf(saleId)).toEqual([]);
    expect(await alertsOf(venue, saleId)).toEqual(["uncertain"]);

    ok(await post(`/api/sales/${tabId}/reprint`, {}));
    const [copy, ...others] = await receiptsOf(saleId);
    expect(others).toEqual([]);
    expect(copy).toMatchObject({ printerId, copy: true });
    expect(decodeTicket(copy!.payload!)).toContain("DUPLICADO");
    await jobPrinted(copy!.id);
    expect(await alertsOf(venue, saleId)).toEqual([]);
  });
});

describe("a payer's own receipt", () => {
  const SALAD = "House salad";
  const email = (saleId: string, requestKey: string = randomUUID()) =>
    post(`/api/transactions/${saleId}/deliveries`, {
      medium: "email",
      recipient: "ana@example.test",
      requestKey,
    });

  /** €12.00 of a €30.00 bill paid with a receipt of its own, and that receipt's sale. */
  async function ownReceipt(part: Part = { cash: "12.00" }, extra: Record<string, unknown> = {}) {
    const { tabId } = await seatedWith(venue, SALAD, TORTE);
    await payPart(venue, tabId, part, { ownReceipt: true, ...extra });
    return { tabId, saleId: await advanceOf(tabId) };
  }

  async function advanceOf(tabId: string): Promise<string> {
    const rows = await venue.db
      .select()
      .from(billAdvances)
      .where(eq(billAdvances.workingOrderId, tabId));
    expect(rows).toHaveLength(1);
    return rows[0]!.advanceSaleId;
  }

  const mailsTo = async (saleId: string) =>
    (
      await venue.db
        .select({ key: outgoingMail.dedupeKey })
        .from(outgoingMail)
        .innerJoin(
          invoiceDeliveries,
          eq(outgoingMail.dedupeKey, sql`'invoice:' || ${invoiceDeliveries.id}`),
        )
        .where(eq(invoiceDeliveries.saleId, saleId))
    ).length;

  it.each<Part>([{ cash: "12.00" }, { card: "12.00" }, { reader: "12.00" }])(
    "is listed once as not delivered on a till with no receipt printer (%o)",
    async (part) => {
      await withPrinter(false);
      const submissionId = randomUUID();
      const { tabId, saleId } = await ownReceipt(part, { submissionId });
      await payPart(venue, tabId, part, { ownReceipt: true, submissionId });

      expect(await advanceOf(tabId)).toBe(saleId);
      expect(await deliveriesOf(saleId)).toEqual([notDelivered()]);
      expect(await receiptsOf(saleId)).toEqual([]);
      expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
    },
  );

  it("is printed at once on a till that can print, and not listed", async () => {
    const { saleId } = await ownReceipt();

    expect(await receiptsOf(saleId)).toMatchObject([{ printerId, copy: false }]);
    expect(await deliveriesOf(saleId)).toEqual([]);
    expect(await alertsOf(venue, saleId)).toEqual([]);
    expect((await owedPass()).queued).not.toContain(saleId);
    expect(await receiptsOf(saleId)).toHaveLength(1);
  });

  it("is not listed when it was printed though the profile may not print receipts", async () => {
    await withActions(ACTIONS.filter((action) => action !== "print-receipt"));
    const { saleId } = await ownReceipt();

    expect(await receiptsOf(saleId)).toMatchObject([{ printerId, copy: false }]);
    expect(await deliveriesOf(saleId)).toEqual([]);
  });

  it("is listed while queued at a switched-off receipt printer, not before", async () => {
    await printerSwitched(false);
    const { saleId } = await ownReceipt();

    expect(await receiptsOf(saleId)).toEqual([]);
    expect(await deliveriesOf(saleId)).toEqual([]);
    expect(await alertsOf(venue, saleId)).toEqual([]);
    expect((await owedPass()).queued).toContain(saleId);
    expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
    expect(await receiptsOf(saleId)).toMatchObject([{ printerId, copy: false }]);
  });

  it.each(["email", "receipt"] as const)(
    "as a full invoice staff chose to send by %s is not listed",
    async (medium) => {
      await withPrinter(false);
      const { tabId } = await seatedWith(venue, SALAD, TORTE);
      await chooseFullInvoice(
        venue,
        tabId,
        medium === "email" ? { medium, recipient: "guest@example.test" } : { medium, printerId },
      );
      await payPart(venue, tabId, { cash: "12.00" }, { ownReceipt: true });
      const saleId = await advanceOf(tabId);

      expect(await alertsOf(venue, saleId)).toEqual([]);
      expect(await deliveriesOf(saleId)).toEqual([{ ...notDelivered(), medium, status: "queued" }]);
      expect(await receiptsOf(saleId)).toMatchObject(
        medium === "receipt" ? [{ printerId, copy: false }] : [],
      );
    },
  );

  it("as a full invoice whose chosen receipt printer missed it is left to the later job, and not listed", async () => {
    await withPrinter(false);
    const { tabId } = await seatedWith(venue, SALAD, TORTE);
    await chooseFullInvoice(venue, tabId, { medium: "receipt", printerId });
    const queue = vi
      .spyOn(receiptPrint, "enqueueOriginalReceipt")
      .mockResolvedValueOnce("not_queued");
    onTestFinished(() => queue.mockRestore());
    await payPart(venue, tabId, { cash: "12.00" }, { ownReceipt: true });
    const saleId = await advanceOf(tabId);

    expect(await receiptsOf(saleId)).toEqual([]);
    expect(await deliveriesOf(saleId)).toEqual([]);
    expect(await alertsOf(venue, saleId)).toEqual([]);
    expect((await owedPass()).queued).toContain(saleId);
    expect(await receiptsOf(saleId)).toMatchObject([{ printerId, copy: false }]);
  });

  it.each([false, true])(
    "listed, is emailed once however often the same request is sent (full invoice: %s)",
    async (full) => {
      await withPrinter(false);
      const { tabId } = await seatedWith(venue, SALAD, TORTE);
      if (full) await chooseFullInvoice(venue, tabId);
      await payPart(venue, tabId, { cash: "12.00" }, { ownReceipt: true });
      const saleId = await advanceOf(tabId);
      expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
      const offered = await send(
        venue.app,
        venue.cookie,
        "GET",
        `/api/transactions/${saleId}/deliveries`,
      );
      expect(offered.json).toMatchObject({ actions: { email: { designation: "original" } } });

      const requestKey = randomUUID();
      const first = ok(await email(saleId, requestKey));
      expect(first.json).toMatchObject({
        medium: "email",
        designation: "original",
        status: "queued",
      });
      expect(await alertsOf(venue, saleId)).toEqual([]);
      expect(ok(await email(saleId, requestKey)).json).toEqual(first.json);
      expect((await email(saleId)).json.code).toBe("invoice_delivery.active");

      await mailEnds(venue, "sent", saleId);
      expect(ok(await email(saleId, requestKey)).json).toMatchObject({
        id: first.json.id,
        status: "sent",
      });
      expect((await email(saleId)).json.code).toBe(
        full ? "invoice_delivery.corrective_only" : "invoice_delivery.full_invoice_required",
      );
      expect(await mailsTo(saleId)).toBe(1);
      expect(await alertsOf(venue, saleId)).toEqual([]);

      await withPrinter(true);
      expect((await owedPass()).queued).not.toContain(saleId);
      expect(await receiptsOf(saleId)).toEqual([]);
    },
  );

  it("whose email failed is emailed again once however often that request is sent", async () => {
    await withPrinter(false);
    const { saleId } = await ownReceipt();
    const failed = ok(await email(saleId));
    await mailEnds(venue, "failed", saleId);
    expect(await alertsOf(venue, saleId)).toEqual(["failed"]);

    const requestKey = randomUUID();
    const retry = () =>
      post(`/api/transactions/${saleId}/deliveries/${String(failed.json.id)}/retry`, {
        requestKey,
      });
    const again = ok(await retry());
    expect(again.json).toMatchObject({ designation: "original", status: "queued" });
    await mailEnds(venue, "sent", saleId);

    expect(ok(await retry()).json).toMatchObject({ id: again.json.id, status: "sent" });
    expect(await mailsTo(saleId)).toBe(2);
    expect(await alertsOf(venue, saleId)).toEqual([]);
  });

  it("listed, first prints from Find a bill as the original, then as a copy", async () => {
    await withPrinter(false);
    const { saleId } = await ownReceipt();
    await withPrinter(true);
    const reprint = () => post(`/api/transactions/${saleId}/reprint`, {});

    ok(await reprint());
    const [original, ...others] = await receiptsOf(saleId);
    expect(others).toEqual([]);
    expect(original).toMatchObject({ printerId, copy: false });
    await jobPrinted(original!.id);
    expect(await alertsOf(venue, saleId)).toEqual([]);

    ok(await reprint());
    expect((await receiptsOf(saleId)).map(({ copy }) => copy)).toEqual([false, true]);
    expect((await email(saleId)).json.code).toBe("invoice_delivery.full_invoice_required");
  });

  it.each([
    ["failed", false],
    ["unknown", true],
    ["sent", true],
  ] as const)(
    "whose email from Find a bill ended %s first prints there as a copy: %s",
    async (outcome, copy) => {
      await withPrinter(false);
      const { saleId } = await ownReceipt();
      const { json } = ok(await email(saleId));
      if (outcome === "unknown") await emailUnknown(json.id as string);
      else await mailEnds(venue, outcome, saleId);
      await withPrinter(true);

      ok(await post(`/api/transactions/${saleId}/reprint`, {}));
      const [printed, ...others] = await receiptsOf(saleId);
      expect(others).toEqual([]);
      expect(printed).toMatchObject({ printerId, copy });
      expect(decodeTicket(printed!.payload!).includes("DUPLICADO")).toBe(copy);
    },
  );

  it.each([
    ["failed", true],
    ["unknown", false],
  ] as const)(
    "whose print gave up before its email ended %s offers Retry of the original: %s",
    async (outcome, offered) => {
      await withPrinter(false);
      const { saleId } = await ownReceipt();
      await withPrinter(true);
      ok(await post(`/api/transactions/${saleId}/reprint`, {}));
      await jobGaveUp((await receiptsOf(saleId))[0]!.id);
      const { json } = ok(await email(saleId));
      if (outcome === "unknown") await emailUnknown(json.id as string);
      else await mailEnds(venue, outcome, saleId);

      const path = `/api/transactions/${saleId}/receipt-print`;
      const print = await send(venue.app, venue.cookie, "GET", path);
      expect.soft(ok(print).json).toMatchObject({ status: "failed", canRetry: offered });
      const retry = await post(`${path}/retry`, {});
      expect(retry.status).toBe(offered ? 200 : 409);
      expect((await receiptsOf(saleId)).map(({ copy }) => copy)).toEqual(
        offered ? [false, false] : [false],
      );
      if (offered) return;

      ok(await post(`/api/transactions/${saleId}/reprint`, {}));
      const copy = (await receiptsOf(saleId)).at(-1)!;
      expect(copy.copy).toBe(true);
      expect(decodeTicket(copy.payload!)).toContain("DUPLICADO");
      expect(await alertsOf(venue, saleId)).toEqual(["uncertain"]);
      await jobPrinted(copy.id);
      expect(await alertsOf(venue, saleId)).toEqual([]);
    },
  );

  it("refuses a print while a second email is on its way, though the first ended unknown", async () => {
    await withPrinter(false);
    const { saleId } = await ownReceipt();
    const { json } = ok(await email(saleId));
    await emailUnknown(json.id as string);
    ok(await email(saleId));
    await withPrinter(true);

    expect(await post(`/api/transactions/${saleId}/reprint`, {})).toMatchObject({
      status: 409,
      json: { code: "invoice_delivery.active" },
    });
    expect(await receiptsOf(saleId)).toEqual([]);
  });

  /** A payer's own receipt or full invoice, with no print and no delivery but the email the box
   * queued by itself, which ended as `outcome`. */
  async function emailedByItself(outcome: "failed" | "unknown" | "sent", full = false) {
    await withPrinter(false);
    const { tabId } = await seatedWith(venue, SALAD, TORTE);
    if (full) await chooseFullInvoice(venue, tabId);
    await payPart(venue, tabId, { cash: "12.00" }, { ownReceipt: true });
    const saleId = await advanceOf(tabId);
    const { id } = await inTx(venue, async (tx) => {
      await tx.delete(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, saleId));
      return reserveInvoiceDelivery(tx, saleId, {
        medium: "email",
        requestKey: randomUUID(),
        personId: venue.operatorId,
        recipient: "guest@example.test",
      });
    });
    if (outcome === "unknown") await emailUnknown(id);
    else await mailEnds(venue, outcome, saleId);
    await withPrinter(true);
    return saleId;
  }
  const read = (saleId: string, what: "receipt" | "deliveries") =>
    send(venue.app, venue.cookie, "GET", `/api/transactions/${saleId}/${what}`);

  it.each([
    ["failed", "failed"],
    ["unknown", "uncertain"],
  ] as const)(
    "whose automatic email ended %s can be emailed once from Find a bill, and leaves the list",
    async (outcome, alert) => {
      const saleId = await emailedByItself(outcome);
      expect(await alertsOf(venue, saleId)).toEqual([alert]);
      expect.soft(ok(await read(saleId, "receipt")).json).toMatchObject({ deliveryTracked: true });
      expect
        .soft(await read(saleId, "deliveries"))
        .toMatchObject({ status: 200, json: { actions: { email: { designation: "original" } } } });

      const requestKey = randomUUID();
      const first = ok(await email(saleId, requestKey));
      expect(first.json).toMatchObject({ designation: "original", status: "queued" });
      expect(ok(await email(saleId, requestKey)).json).toEqual(first.json);
      expect((await email(saleId)).json.code).toBe("invoice_delivery.active");
      expect(await alertsOf(venue, saleId)).toEqual([]);

      await mailEnds(venue, "sent", saleId);
      expect(ok(await read(saleId, "deliveries")).json).toMatchObject({
        originalCompleted: true,
        actions: { email: null },
      });
      expect((await email(saleId)).json.code).toBe("invoice_delivery.full_invoice_required");
      expect(await mailsTo(saleId)).toBe(2);
      expect(await alertsOf(venue, saleId)).toEqual([]);
    },
  );

  it("whose automatic email was sent is not tracked and cannot be emailed again", async () => {
    const saleId = await emailedByItself("sent");
    expect(ok(await read(saleId, "receipt")).json).not.toHaveProperty("deliveryTracked");
    expect((await email(saleId)).json.code).toBe("invoice_delivery.full_invoice_required");
    expect(await mailsTo(saleId)).toBe(1);
  });

  it.each([
    ["failed", "failed"],
    ["unknown", "uncertain"],
  ] as const)(
    "as a full invoice whose automatic email ended %s is emailed once from Find a bill, and not reprinted",
    async (outcome, alert) => {
      const saleId = await emailedByItself(outcome, true);
      expect(await alertsOf(venue, saleId)).toEqual([alert]);
      expect(await post(`/api/transactions/${saleId}/reprint`, {})).toMatchObject({
        status: 409,
        json: { code: "invoice_delivery.receipt_invalid" },
      });
      await emailedOnce(saleId);
      expect((await email(saleId)).json.code).toBe("invoice_delivery.corrective_only");
      expect(await mailsTo(saleId)).toBe(2);
      expect(await receiptsOf(saleId)).toEqual([]);
    },
  );

  /** Emails the original from Find a bill, which offers it and refuses a second, until it is sent. */
  async function emailedOnce(saleId: string) {
    expect(ok(await read(saleId, "receipt")).json).toMatchObject({ deliveryTracked: true });
    const offered = ok(await read(saleId, "deliveries")).json;
    expect(offered).toMatchObject({ actions: { email: { designation: "original" } } });
    const first = ok(await email(saleId));
    expect(first.json).toMatchObject({ designation: "original", status: "queued" });
    expect((await email(saleId)).json.code).toBe("invoice_delivery.active");
    expect(await alertsOf(venue, saleId)).toEqual([]);
    await mailEnds(venue, "sent", saleId);
    const sent = ok(await read(saleId, "deliveries")).json;
    expect(sent).toMatchObject({ originalCompleted: true, actions: { email: null } });
    expect(await alertsOf(venue, saleId)).toEqual([]);
  }

  const own = async () => (await ownReceipt()).saleId;

  /** The full invoice of a payment, whose print waits on the till's receipt printer. */
  async function ownInvoice() {
    const { tabId } = await seatedWith(venue, SALAD, TORTE);
    await chooseFullInvoice(venue, tabId, { medium: "receipt", printerId });
    await payPart(venue, tabId, { cash: "12.00" }, { ownReceipt: true });
    return advanceOf(tabId);
  }

  async function gaveUp(saleId: string) {
    await jobGaveUp((await receiptsOf(saleId))[0]!.id);
    await venue.db
      .update(invoiceDeliveries)
      .set({ status: "failed", reportedAt: new Date().toISOString() })
      .where(eq(invoiceDeliveries.saleId, saleId));
    return saleId;
  }

  it.each<[string, () => Promise<string>]>([
    [
      "is emailed at once when the printer was off before the guest paid",
      () => printerSwitched(false).then(own),
    ],
    [
      "is emailed while its print waits at a switched-off printer",
      async () => {
        const saleId = await printerSwitched(false).then(own);
        expect((await owedPass()).queued).toContain(saleId);
        expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
        return saleId;
      },
    ],
    ["is emailed once its print gave up", () => own().then(gaveUp)],
    ["as a full invoice is emailed once its print gave up", () => ownInvoice().then(gaveUp)],
  ])("%s, and never printed after", async (_, made) => {
    const saleId = await made();
    await emailedOnce(saleId);
    expect((await email(saleId)).status).toBe(409);
    expect(await mailsTo(saleId)).toBe(1);
    expect(ok(await read(saleId, "receipt")).json).toMatchObject({ deliveryTracked: true });

    const jobs = await receiptsOf(saleId);
    expect(jobs.filter(({ status }) => status !== "failed")).toEqual([]);
    await printerSwitched(true);
    expect((await owedPass()).queued).not.toContain(saleId);
    expect(await receiptsOf(saleId)).toEqual(jobs);
  });

  async function billReceipt() {
    const { tabId } = await seatedWith(venue, SALAD);
    await payPart(venue, tabId, { cash: "12.00" });
    await owedPass();
    return (await saleOf(tabId))!.id;
  }

  it.each([
    ["a bill's receipt", billReceipt],
    ["a payer's own receipt", own],
    ["a payer's own full invoice", ownInvoice],
  ])(
    "%s whose email failed after ending its print is listed, and its next paper is the original",
    async (_, made) => {
      const saleId = await made();
      const invoicePrinter = (invoicePrinterId: string | null) =>
        venue.db.update(devices).set({ invoicePrinterId }).where(eq(devices.id, venue.deviceId));
      onTestFinished(async () => void (await invoicePrinter(null)));
      await invoicePrinter(printerId);
      await printerSwitched(false);
      expect(await receiptsOf(saleId)).toMatchObject([{ status: "queued", copy: false }]);
      const [sale] = await venue.db.select().from(sales).where(eq(sales.id, saleId));
      const request = { medium: "email", recipient: "ana@example.test", requestKey: randomUUID() };
      ok(
        sale!.workingOrderId === null
          ? await email(saleId)
          : await post(`/api/sales/${sale!.workingOrderId}/deliveries`, request),
      );
      await mailEnds(venue, "failed", saleId);
      expect(await alertsOf(venue, saleId)).toEqual(["failed"]);

      await printerSwitched(true);
      await owedPass();
      expect(await receiptsOf(saleId)).toMatchObject([{ status: "failed" }]);
      ok(
        made === ownInvoice
          ? await post(`/api/transactions/${saleId}/deliveries`, {
              medium: "print",
              requestKey: randomUUID(),
              printerId,
            })
          : await post(`/api/transactions/${saleId}/reprint`, {}),
      );
      const [, paper, ...others] = await receiptsOf(saleId);
      expect(others).toEqual([]);
      expect(paper).toMatchObject({ status: "queued", copy: false });
      expect(decodeTicket(paper!.payload!)).not.toContain("DUPLICADO");
      await jobPrinted(paper!.id);
      expect(await alertsOf(venue, saleId)).toEqual([]);
    },
  );

  it("whose printer was deleted, and may have printed it, prints the original after its email failed", async () => {
    const saleId = await own().then(gaveUp);
    await reportJob((await receiptsOf(saleId))[0]!.id, { lastError: PRINTER_DELETED });
    ok(await email(saleId));
    await mailEnds(venue, "failed", saleId);
    ok(await post(`/api/transactions/${saleId}/reprint`, {}));
    const papers = await receiptsOf(saleId);
    expect(papers.map(({ copy }) => copy)).toEqual([false, false]);
    expect(decodeTicket(papers[1]!.payload!)).not.toContain("DUPLICADO");
  });

  it("whose print was never handed out can be emailed, and still prints a copy from Find a bill", async () => {
    const saleId = await own();
    const [waiting] = await receiptsOf(saleId);
    await reportJob(waiting!.id, { createdAt: new Date(Date.now() - 120_000).toISOString() });
    expect(ok(await read(saleId, "deliveries")).json).toMatchObject({
      undelivered: true,
      actions: { email: { designation: "original" } },
    });
    ok(await post(`/api/transactions/${saleId}/reprint`, {}));
    const prints = await receiptsOf(saleId);
    expect(prints.map(({ status, copy }) => [status, copy])).toEqual([
      ["queued", false],
      ["queued", true],
    ]);
  });

  it("whose email failed prints as a copy once a copy of it has printed", async () => {
    const saleId = await emailedByItself("failed");
    const printed = await inTx(venue, (tx) =>
      enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, {
        saleId,
        receiptCopy: true,
      }),
    );
    await jobPrinted(printed.jobId);

    ok(await post(`/api/transactions/${saleId}/reprint`, {}));
    expect((await receiptsOf(saleId)).map(({ copy }) => copy)).toEqual([true, true]);
  });

  it("whose email failed is not listed again when its restored card is confirmed", async () => {
    const saleId = await emailedByItself("failed");
    const before = await deliveriesOf(saleId);
    await inTx(venue, async (tx) => {
      const [advance] = await tx
        .select()
        .from(billAdvances)
        .where(eq(billAdvances.advanceSaleId, saleId));
      expect(
        await recordRestoredAdvance(tx, advance!.billPaymentId, venue.operatorId),
      ).toBeUndefined();
    });
    expect(await deliveriesOf(saleId)).toEqual(before);
  });

  it("is marked for its delivery on the receipt read once listed, until a full invoice replaces it", async () => {
    const marked = async (saleId: string) =>
      ok(await send(venue.app, venue.cookie, "GET", `/api/transactions/${saleId}/receipt`)).json
        .deliveryTracked;
    const { saleId: printed } = await ownReceipt();
    expect(await marked(printed)).toBeUndefined();

    await withPrinter(false);
    const { saleId } = await ownReceipt();
    expect(await marked(saleId)).toBe(true);
    ok(await email(saleId));
    await mailEnds(venue, "sent", saleId);
    expect(await marked(saleId)).toBe(true);

    const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
    await makeFullInvoice(venue.app, cookie, saleId);
    expect(await marked(saleId)).toBeUndefined();
  });

  /** Lists the receipt `saleId`, already listed once, as a restored card's confirmed payment does. */
  const listedAsRestored = (saleId: string) =>
    inTx(venue, async (tx) => {
      await tx.delete(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, saleId));
      const [advance] = await tx
        .select()
        .from(billAdvances)
        .where(eq(billAdvances.advanceSaleId, saleId));
      expect(await recordRestoredAdvance(tx, advance!.billPaymentId, venue.operatorId)).toBe(
        saleId,
      );
    });

  const LISTINGS: [kind: string, list: (saleId: string) => Promise<unknown>][] = [
    ["a payer's own receipt", () => Promise.resolve()],
    ["a restored card's receipt", listedAsRestored],
  ];

  it.each(LISTINGS)(
    "%s, listed and then made a full invoice, is refused an email and prints as a copy",
    async (_, list) => {
      await withPrinter(false);
      const { saleId } = await ownReceipt();
      await list(saleId);
      expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
      const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
      await makeFullInvoice(venue.app, cookie, saleId);
      await withPrinter(true);
      const before = await deliveriesOf(saleId);

      expect(await email(saleId)).toMatchObject({
        status: 409,
        json: { code: "invoice_delivery.full_invoice_required" },
      });
      expect(await deliveriesOf(saleId)).toEqual(before);
      const path = `/api/transactions/${saleId}`;
      const offered = await send(venue.app, venue.cookie, "GET", `${path}/deliveries`);
      expect(offered.json).toMatchObject({ actions: { email: null } });

      ok(await post(`${path}/reprint`, {}));
      const [printed, ...others] = await receiptsOf(saleId);
      expect(others).toEqual([]);
      expect(printed).toMatchObject({ printerId, copy: true });
      expect(decodeTicket(printed!.payload!)).toContain("DUPLICADO");
    },
  );

  it("listed, leaves the rest of its bill to print and be listed on its own", async () => {
    await withPrinter(false);
    const { tabId, saleId } = await ownReceipt();
    ok(await email(saleId));
    await withPrinter(true);
    await payPart(venue, tabId, { cash: "18.00" });

    const rest = (await saleOf(tabId))!;
    expect(rest.id).not.toBe(saleId);
    expect(await deliveriesOf(rest.id)).toEqual([]);
    expect(await alertsOf(venue, rest.id)).toEqual([]);
    const { queued } = await owedPass();
    expect(queued).toContain(rest.id);
    expect(queued).not.toContain(saleId);
    expect(await receiptsOf(rest.id)).toMatchObject([{ printerId, copy: false }]);
  });
});

describe("a bill closed as a deferred payment", () => {
  /** Closes the €12.00 bill of a table as Defer payment does, once `before` has run. */
  async function deferred(
    before?: (billId: string) => Promise<unknown>,
    over: Partial<CloseDeferredRequest> = {},
  ) {
    const { tabId, partyId } = await seatedWith(venue, "House salad");
    await before?.(tabId);
    const kit = deferredCloseKit(venue, "");
    const asked = await kit.requestFor(tabId, "12.00", partyId, over);
    const request = { ...asked, recipient: asked.recipient && HARBOUR_FOODS };
    const cfg = { ...venue.cfg, origin: deviceOrigin(venue.deviceId) };
    const close = () => kit.close(request, undefined, { cfg });
    await close();
    return { sale: (await saleOf(tabId))!, again: close };
  }

  const HARBOUR_FOODS = {
    taxId: CUSTOMER_TAX_ID,
    legalName: "Harbour Foods",
    address: "2 Main Street, 28013 Madrid, Madrid",
    countryCode: "ES",
  };

  it.each([false, true])(
    "is listed once as not delivered on a till with no receipt printer (full invoice: %s)",
    async (full) => {
      await withPrinter(false);
      const { sale, again } = await deferred((billId) =>
        full ? chooseFullInvoice(venue, billId) : Promise.resolve(),
      );
      await again();

      expect(await deliveriesOf(sale.id)).toEqual([notDelivered()]);
      expect(await receiptsOf(sale.id)).toEqual([]);
      expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
    },
  );

  it("listed, is emailed once and leaves the list", async () => {
    await withPrinter(false);
    const { sale } = await deferred();
    const send = { medium: "email", recipient: "ana@example.test", requestKey: randomUUID() };
    const path = `/api/sales/${sale.workingOrderId}/deliveries`;
    const first = ok(await post(path, send));

    expect(first.json).toMatchObject({ designation: "original", status: "queued" });
    expect(ok(await post(path, send)).json).toEqual(first.json);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
    await withPrinter(true);
    expect((await owedPass()).queued).not.toContain(sale.id);
  });

  it("is listed when the till has a printer but its profile may not print receipts", async () => {
    await withActions(ACTIONS.filter((action) => action !== "print-receipt"));
    const { sale } = await deferred();

    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
  });

  it.each([true, false])(
    "is left to the later job on a till with a receipt printer, listed only once queued at a switched-off one (switched on: %s)",
    async (on) => {
      await printerSwitched(on);
      const { sale } = await deferred();

      expect(await deliveriesOf(sale.id)).toEqual([]);
      expect(await alertsOf(venue, sale.id)).toEqual([]);
      expect((await owedPass()).queued).toContain(sale.id);
      expect(await alertsOf(venue, sale.id)).toEqual(on ? [] : ["failed"]);
      expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    },
  );

  it("as a full invoice for a receipt printer staff chose is left to print there, and not listed", async () => {
    await withPrinter(false);
    const delivery = { medium: "receipt", printerId } as const;
    const { sale } = await deferred((billId) => chooseFullInvoice(venue, billId, delivery), {
      delivery,
    });

    expect(await alertsOf(venue, sale.id)).toEqual([]);
    expect((await owedPass()).queued).toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
  });

  it("is not listed again when its receipt was printed before", async () => {
    const { sale } = await deferred(async (billId) => {
      await printOrderForTest(
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        venue.cfg,
        billId,
        venue.operatorId,
      );
      ok(await post(`/api/sales/${billId}/receipt`, {}));
      const [original] = await receiptsOf((await saleOf(billId))!.id);
      await jobPrinted(original!.id);
      await withPrinter(false);
    });

    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await deliveriesOf(sale.id)).toEqual([]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
    await withPrinter(true);
    expect((await owedPass()).queued).not.toContain(sale.id);
    expect(await receiptsOf(sale.id)).toHaveLength(1);
  });
});

describe("a bill the day's close issued", () => {
  it("clears the missing receipt after printing from Find a bill while the excess is undecided", async () => {
    const { tabId } = await seatedWith(venue, "House salad", "House salad");
    await payPart(venue, tabId, { cash: "15.00" });
    expect((await cancelItemHttp(venue.db, venue.app, venue.cookie, tabId, 2)).status).toBe(200);
    await closeBillOnNextDay(venue, tabId);
    const sale = (await saleOf(tabId))!;
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);

    ok(await post(`/api/sales/${tabId}/receipt`, {}));
    const jobs = await receiptsOf(sale.id);
    expect(jobs).toMatchObject([{ printerId, copy: false }]);
    await jobPrinted(jobs[0]!.id);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
    expect(
      venue.db.all(sql`select held from bill_payments where working_order_id = ${tabId}`),
    ).toEqual([{ held: 300 }]);
  });

  const mayNotPrint = () => withActions(ACTIONS.filter((action) => action !== "print-receipt"));
  it.each([
    ["the receipt printer staff chose", true, () => Promise.resolve()],
    ["its department's when the chosen one is off", false, () => printerSwitched(false)],
    ["its department's when the till may no longer use the chosen one", false, mayNotPrint],
  ])("prints a full invoice once on %s", async (_which, chosen, between) => {
    const { printsOn } = await useDepartmentPrinters(venue);
    const { tabId } = await seatedWith(venue, "House salad");
    await chooseFullInvoice(venue, tabId, { medium: "receipt", printerId });
    await between();
    await closeBillOnNextDay(venue, tabId);

    const sale = (await saleOf(tabId))!;
    expect(await receiptsOf(sale.id)).toMatchObject([
      { printerId: chosen ? printerId : printsOn, copy: false },
    ]);
    expect(await deliveriesOf(sale.id)).toMatchObject([{ medium: "receipt", status: "queued" }]);
  });

  it("prints its receipt when it is paid, though a copy has printed", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    serveSent(venue, tabId);
    const clock = await inTx(venue, (tx) => readVenueClock(tx));
    const dayEnd = new Date(businessDayBounds(clock, businessDayAt(clock, new Date())).endAt);
    await inTx(venue, (tx) =>
      issueBillAtClose(
        tx,
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: clockAt(dayEnd.getTime() + 60_000),
        },
        closeOfDayConfig(venue.cfg),
        tabId,
        { dayStartedAt: dayEnd, venueClock: clock },
      ),
    );
    const sale = (await saleOf(tabId))!;
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
    await jobPrinted(await copyFromOrders(sale));
    expect(await alertsOf(venue, sale.id)).toEqual([]);

    await payPart(venue, tabId, { cash: "12.00" });
    ok(await post(`/api/sales/${tabId}/receipt`, { ifOwed: true }));

    expect(await receiptsOf(sale.id)).toMatchObject([{ copy: true }, { printerId, copy: false }]);
  });

  describe("and left unpaid, when it is paid the next day", () => {
    const originals = async (saleId: string) =>
      (await receiptsOf(saleId)).filter(({ copy }) => !copy);
    const originalEmails = async (saleId: string) =>
      (await deliveriesOf(saleId)).filter(
        ({ medium, designation }) => medium === "email" && designation === "original",
      );

    async function leftUnpaid() {
      const { tabId } = await seatedWith(venue, "House salad");
      await closeBillOnNextDay(venue, tabId);
      expect(
        await venue.db
          .select({ by: unpaidDepartures.recordedBy })
          .from(unpaidDepartures)
          .where(eq(unpaidDepartures.workingOrderId, tabId)),
      ).toEqual([{ by: null }]);
      return { tabId, sale: (await saleOf(tabId))! };
    }

    /** Pays the whole bill as the till does, asking for the receipt if it is still owed. */
    async function paid(tabId: string, how: "cash" | "card") {
      await payPart(venue, tabId, how === "cash" ? { cash: "12.00" } : { reader: "12.00" });
      expect((await orderOf(tabId)).status).toBe("settled");
      ok(await post(`/api/sales/${tabId}/receipt`, { ifOwed: true }));
    }

    it("is not listed while a print from the close that gave up waits to be tried again, paid or not", async () => {
      await useDepartmentPrinters(venue);
      const { tabId, sale } = await leftUnpaid();
      const { id } = (await originals(sale.id))[0]!;
      await jobGaveUp(id);
      const waits = async () => {
        expect(await alertsOf(venue, sale.id)).toEqual([]);
        expect(await originals(sale.id)).toHaveLength(1);
        const again = await givenUpOriginals(venue.db, venue.cfg.nodeId, new Date());
        expect(again.map((job) => job.id)).toContain(id);
      };
      await waits();
      await paid(tabId, "cash");
      await waits();
    });

    describe.each(["cash", "card"] as const)("by %s", (how) => {
      it.each([
        ["nothing went out", () => Promise.resolve()],
        [
          "a copy was printed",
          async (sale: typeof sales.$inferSelect) => jobPrinted(await copyFromOrders(sale)),
        ],
      ])("prints one original when %s before", async (_, before) => {
        const { tabId, sale } = await leftUnpaid();
        await before(sale);
        await paid(tabId, how);

        const [original, ...more] = await originals(sale.id);
        expect(original).toMatchObject({ printerId });
        expect(more).toEqual([]);
        await jobPrinted(original!.id);
        expect(await alertsOf(venue, sale.id)).toEqual([]);
        expect((await owedPass()).queued).not.toContain(sale.id);
      });

      it("prints none more when its department's printer printed it at the close", async () => {
        const { printsOn } = await useDepartmentPrinters(venue);
        const { tabId, sale } = await leftUnpaid();
        await paid(tabId, how);

        expect(await originals(sale.id)).toMatchObject([{ printerId: printsOn }]);
      });

      it("prints none when it was emailed before", async () => {
        const { tabId, sale } = await leftUnpaid();
        const send = { medium: "email", recipient: "ana@example.test", requestKey: randomUUID() };
        ok(await post(`/api/sales/${tabId}/deliveries`, send));
        await paid(tabId, how);

        expect(await originals(sale.id)).toEqual([]);
        expect(await originalEmails(sale.id)).toMatchObject([{ status: "queued" }]);
        expect(await alertsOf(venue, sale.id)).toEqual([]);
      });

      it("stays listed as not delivered when the till cannot print it", async () => {
        await withPrinter(false);
        const { tabId, sale } = await leftUnpaid();
        await paid(tabId, how);

        expect(await receiptsOf(sale.id)).toEqual([]);
        expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
      });
    });
  });

  it("still prints by itself a receipt a till issued and never printed, once the close leaves it unpaid", async () => {
    const { tabId } = await seatedWith(venue, "House salad");
    const deps = {
      admission: testTradingAdmission(),
      db: venue.db,
      backend: venue.backend,
      clock: venue.clock,
    };
    await printOrderForTest(deps, venue.cfg, tabId, venue.operatorId);
    const venueClock = await inTx(venue, (tx) => readVenueClock(tx));
    const { endAt } = businessDayBounds(venueClock, businessDayAt(venueClock, new Date()));
    const dayStartedAt = new Date(endAt);
    const closing = { ...deps, clock: clockAt(dayStartedAt.getTime() + 60_000) };
    await inTx(venue, (tx) =>
      closePrintedAtClose(tx, closing, closeOfDayConfig(venue.cfg), tabId, {
        dayStartedAt,
        venueClock,
      }),
    );
    const sale = (await saleOf(tabId))!;
    expect(await receiptsOf(sale.id)).toEqual([]);

    expect((await owedPass()).queued).toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
  });
});

const BUTTONS = {
  "Print again in Bills": (_billId: string, saleId: string) =>
    post(`/api/transactions/${saleId}/reprint`, {}),
  "Reprint on the bill": (billId: string) => post(`/api/sales/${billId}/reprint`, {}),
  "Print in Orders": (billId: string) =>
    send(venue.orders, venue.adminDashboard, "POST", `/management-api/orders/${billId}/reprint`, {
      printerId,
    }),
};
const buttons = Object.entries(BUTTONS);
type Press = (billId: string, saleId: string) => Promise<Answer>;

const failedWith =
  (lastDeliveryFailure: "print_job.could_not_connect" | "print_job.stopped_answering") =>
  async (jobId: string) => {
    await jobGaveUp(jobId);
    const lastDeliveryFailureAt = new Date().toISOString();
    await reportJob(jobId, { lastDeliveryFailure, lastDeliveryFailureAt });
  };
const noPower = failedWith("print_job.could_not_connect");

/** Presses the button and prints what it queued: whether that paper says it is a copy. */
async function paper(press: Press, billId: string, saleId: string) {
  expect((await press(billId, saleId)).status).toBeLessThan(300);
  const job = (await receiptsOf(saleId)).at(-1)!;
  expect(job.status).toBe("queued");
  expect(decodeTicket(job.payload!).includes("DUPLICADO")).toBe(job.copy);
  const listed = eq(receiptReprints.printJobId, job.id);
  if (!job.copy && press !== BUTTONS["Print in Orders"])
    expect(await venue.db.select().from(receiptReprints).where(listed)).toEqual([]);
  await jobPrinted(job.id);
  return job.copy;
}

describe("a table gone without paying", () => {
  async function depart(between: (billId: string) => Promise<unknown>, ...dishes: string[]) {
    const party = await seatedWith(venue, ...(dishes.length === 0 ? ["House salad"] : dishes));
    await between(party.tabId);
    const body = {
      billId: party.tabId,
      expectedPartyRevision: await partyRevisionOf(venue, party.tabId),
      reason: "Left without paying",
      override: { personId: venue.adminId, pin: "1234" },
    };
    const path = `/api/parties/${party.partyId}/unpaid-departure`;
    ok(await post(path, body));
    return { sale: (await saleOf(party.tabId))!, path, body };
  }

  it("prints its receipt once on the till that recorded it, opening no drawer", async () => {
    const drawersUsed = async () => ({
      opens: (await venue.db.select().from(drawerOpens)).length,
      jobs: (await venue.db.select().from(printJobs).where(eq(printJobs.kind, "drawer"))).length,
    });
    const drawers = await drawersUsed();
    const { sale, path, body } = await depart(() => Promise.resolve());

    const printed = await receiptsOf(sale.id);
    expect(printed).toMatchObject([{ printerId, copy: false }]);
    expect(decodeTicket(printed[0]!.payload!)).toContain("12,00");
    expect(await deliveriesOf(sale.id)).toEqual([]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);

    expect(await post(path, body)).toMatchObject({ status: 409 });
    expect((await owedPass()).queued).not.toContain(sale.id);
    expect(await receiptsOf(sale.id)).toHaveLength(1);
    expect(await drawersUsed()).toEqual(drawers);
  });

  it("prints on a switched-off receipt printer, where it waits", async () => {
    const { sale } = await depart(() => printerSwitched(false));

    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await deliveriesOf(sale.id)).toEqual([]);
  });

  it.each([
    ["the till has no receipt printer", () => withPrinter(false)],
    [
      "its profile may not print receipts",
      () => withActions(ACTIONS.filter((action) => action !== "print-receipt")),
    ],
  ])("is still recorded, and its receipt listed, when %s", async (_why, between) => {
    const { sale } = await depart(between);

    expect(await receiptsOf(sale.id)).toEqual([]);
    expect(await deliveriesOf(sale.id)).toEqual([notDelivered()]);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
  });

  describe("with a receipt printer chosen for its department", () => {
    it.each([
      ["its department's printer when the till has none", () => withPrinter(false)],
      [
        "its department's when the till's profile may not print receipts",
        () => withActions(ACTIONS.filter((action) => action !== "print-receipt")),
      ],
    ])("prints its receipt once on %s, opening no drawer", async (_which, between) => {
      const { printsOn } = await useDepartmentPrinters(venue);
      const drawers = await drawerJobs(venue);
      const { sale } = await depart(between);

      expect(await receiptsOf(sale.id)).toMatchObject([{ printerId: printsOn, copy: false }]);
      expect(await deliveriesOf(sale.id)).toEqual([]);
      expect(await alertsOf(venue, sale.id)).toEqual([]);
      expect(await drawerJobs(venue)).toBe(drawers);
    });

    it("prints on the till's own while it is switched off", async () => {
      await useDepartmentPrinters(venue);
      const { sale } = await depart(() => printerSwitched(false));

      expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    });

    it("waits at the department's while it is switched off, listed until it is back on", async () => {
      const { printsOn, switched } = await useDepartmentPrinters(venue);
      await switched(false);
      const { sale } = await depart(() => withPrinter(false));

      const [job] = await receiptsOf(sale.id);
      expect(job!.printerId).toBe(printsOn);
      expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
      await switched(true);
      expect(await alertsOf(venue, sale.id)).toEqual([]);
    });

    it("prints a full invoice on the printer another till chose for it", async () => {
      await useDepartmentPrinters(venue);
      const { sale } = await depart(async (billId) => {
        await chooseFullInvoice(venue, billId, { medium: "receipt", printerId });
        await withPrinter(false);
        venue.db.run(sql`update working_orders set invoice_delivery =
          json_set(invoice_delivery, '$.deviceId', ${venue.device2Id}) where id = ${billId}`);
      });

      expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    });

    it("is listed when its print on the till cannot be queued", async () => {
      await useDepartmentPrinters(venue);
      const failed = failedDocuments();
      const { sale } = await depart(() => {
        venue.db.run(sql`create trigger no_print_job before insert on print_jobs
          begin select raise(abort, 'injected print fault'); end`);
        onTestFinished(() => void venue.db.run(sql`drop trigger no_print_job`));
        return Promise.resolve();
      });

      expect(failed()).toMatchObject([
        [expect.anything(), { operation: "enqueueDepartureReceipt", saleId: sale.id }],
      ]);
      expect(await receiptsOf(sale.id)).toEqual([]);
      expect(await deliveriesOf(sale.id)).toEqual([notDelivered()]);
      expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
    });

    it("prints nothing beside an email that has not failed", async () => {
      await useDepartmentPrinters(venue);
      const { sale } = await depart(async (billId) => {
        await withPrinter(false);
        await chooseFullInvoice(venue, billId, {
          medium: "email",
          recipient: "guest@example.test",
        });
      });

      expect(await receiptsOf(sale.id)).toEqual([]);
      expect(await deliveriesOf(sale.id)).toMatchObject([{ medium: "email", status: "queued" }]);
    });
  });

  it("prints a full invoice as a tracked original", async () => {
    const { sale } = await depart((billId) => chooseFullInvoice(venue, billId));

    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await deliveriesOf(sale.id)).toEqual([{ ...notDelivered(), status: "queued" }]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("emails a full invoice whose customer chose email, printing nothing", async () => {
    const failed = failedDocuments();
    const { sale } = await depart((billId) =>
      chooseFullInvoice(venue, billId, { medium: "email", recipient: "guest@example.test" }),
    );

    expect(await receiptsOf(sale.id)).toEqual([]);
    expect(await deliveriesOf(sale.id)).toEqual([
      { ...notDelivered(), medium: "email", status: "queued" },
    ]);
    expect(failed()).toEqual([]);
  });

  it("prints a full invoice whose office printer is switched off on the till's receipt printer", async () => {
    const pagePrinterId = await inTx(venue, async (tx) => {
      const id = await insertA4Printer(tx);
      await listInvoicePrinter(tx, { profileId, isDefault: false, pagePrinterId: id });
      return id;
    });
    const { sale } = await depart(async (billId) => {
      await chooseFullInvoice(venue, billId, { medium: "a4", pagePrinterId });
      await venue.db.update(printers).set({ active: false }).where(eq(printers.id, pagePrinterId));
    });

    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await deliveriesOf(sale.id)).toEqual([
      { ...notDelivered(), medium: "a4" },
      { ...notDelivered(), status: "queued" },
    ]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("prints nothing and lists nothing for a bill whose receipt was issued before", async () => {
    const { sale } = await depart((billId) =>
      printOrderForTest(
        {
          admission: testTradingAdmission(),
          db: venue.db,
          backend: venue.backend,
          clock: venue.clock,
        },
        venue.cfg,
        billId,
        venue.operatorId,
      ),
    );

    expect(await receiptsOf(sale.id)).toEqual([]);
    expect(await deliveriesOf(sale.id)).toEqual([]);
  });

  /** Pays the bill in full and gives 5.00 back, so that the closed bill owes it. */
  async function paidThenOwing(billId: string) {
    const paymentId = await payPart(venue, billId, { cash: "12.00" });
    await refundCashAsManager(venue, billId, paymentId!, "5.00");
  }

  it("prints once a paid bill's receipt, not queued yet when a refund left it owing", async () => {
    const { sale } = await depart(paidThenOwing);

    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
    expect((await owedPass()).queued).not.toContain(sale.id);
  });

  it("lists that receipt once when the till has lost its printer since the payment", async () => {
    const { sale } = await depart(async (billId) => {
      await paidThenOwing(billId);
      await withPrinter(false);
    });

    expect(await receiptsOf(sale.id)).toEqual([]);
    expect(await deliveriesOf(sale.id)).toEqual([notDelivered()]);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
  });

  it("prints nothing more for a paid bill whose receipt was queued before", async () => {
    const { sale } = await depart(async (billId) => {
      await paidThenOwing(billId);
      expect((await owedPass()).queued).toContain((await saleOf(billId))!.id);
    });

    expect(await receiptsOf(sale.id)).toHaveLength(1);
    expect(await deliveriesOf(sale.id)).toEqual([]);
  });

  it("prints once the receipt of a bill paid more than a day before", async () => {
    const now = Date.now();
    const yesterday = vi.spyOn(Date, "now").mockReturnValue(now - 25 * 60 * 60_000);
    onTestFinished(() => yesterday.mockRestore());
    const { sale } = await depart(async (billId) => {
      await paidThenOwing(billId);
      yesterday.mockRestore();
    });

    expect(now - Date.parse(sale.issuedAt)).toBeGreaterThan(24 * 60 * 60_000);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it.each([
    ["prints", true, [{ copy: false }], []],
    ["lists", false, [], ["failed"]],
  ])(
    "is still recorded, and %s a paid bill's receipt, when checking for one fails",
    async (_does, printer, receipts, alerts) => {
      const failed = failedDocuments();
      const { sale } = await depart(async (billId) => {
        await paidThenOwing(billId);
        await withPrinter(printer);
        vi.mocked(departureOwesReceipt).mockRejectedValueOnce(new Error("the lookup failed"));
      });

      expect(failed()).toMatchObject([
        [expect.anything(), { operation: "enqueueDepartureReceipt", saleId: sale.id }],
      ]);
      expect(
        await venue.db.select().from(unpaidDepartures).where(eq(unpaidDepartures.saleId, sale.id)),
      ).toHaveLength(1);
      expect(await receiptsOf(sale.id)).toMatchObject(receipts);
      expect(await alertsOf(venue, sale.id)).toEqual(alerts);
    },
  );

  it("prints nothing more for a paid bill once a copy from Orders has printed", async () => {
    const { sale } = await depart(async (billId) => {
      await paidThenOwing(billId);
      await jobPrinted(await copyFromOrders((await saleOf(billId))!));
    });

    expect(await receiptsOf(sale.id)).toMatchObject([{ copy: true }]);
    expect(await deliveriesOf(sale.id)).toEqual([]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("prints a paid bill's receipt while a copy from Orders waits", async () => {
    const { sale } = await depart(async (billId) => {
      await paidThenOwing(billId);
      await copyFromOrders((await saleOf(billId))!);
    });

    expect(await receiptsOf(sale.id)).toMatchObject([{ copy: true }, { printerId, copy: false }]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("prints a paid bill's full invoice, though a copy has printed", async () => {
    const { sale } = await depart(async (billId) => {
      await chooseFullInvoice(venue, billId);
      await paidThenOwing(billId);
      const saleId = (await saleOf(billId))!.id;
      // Queued directly: Orders refuses a copy of a full invoice whose original has not gone out.
      const copy = await inTx(venue, (tx) =>
        enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, {
          saleId,
          receiptCopy: true,
        }),
      );
      await jobPrinted(copy.jobId);
    });

    expect(await receiptsOf(sale.id)).toMatchObject([{ copy: true }, { printerId, copy: false }]);
  });

  it("lists once a paid bill's receipt whose print had given up", async () => {
    const { sale } = await depart(async (billId) => {
      await paidThenOwing(billId);
      await owedPass();
      await jobGaveUp((await receiptsOf((await saleOf(billId))!.id))[0]!.id);
    });

    expect(await receiptsOf(sale.id)).toHaveLength(1);
    expect(await deliveriesOf(sale.id)).toEqual([]);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
  });

  it("prints nothing for a paid bill's receipt since made a full invoice", async () => {
    const { sale } = await depart(async (billId) => {
      await paidThenOwing(billId);
      const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
      await makeFullInvoice(venue.app, cookie, (await saleOf(billId))!.id);
    });

    expect(await receiptsOf(sale.id)).toEqual([]);
    expect(await deliveriesOf(sale.id)).toEqual([]);
  });

  it("settles a bill given away in full and prints it once", async () => {
    const { sale } = await depart((billId) => seedGivenAwayLine(venue, billId, 1));

    expect(sale.total).toBe(0);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect((await owedPass()).queued).not.toContain(sale.id);
  });

  it("is listed when its receipt gives up, until a copy from the dashboard's Orders prints", async () => {
    const { sale } = await depart(() => Promise.resolve());
    await jobGaveUp((await receiptsOf(sale.id))[0]!.id);

    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
    expect((await owedPass()).queued).not.toContain(sale.id);

    const copyJobId = await copyFromOrders(sale);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);

    await jobPrinted(copyJobId);
    expect(await receiptsOf(sale.id)).toMatchObject([{ copy: false }, { copy: true }]);
    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it.each(buttons)("prints a copy once its print gave up without power: %s", async (_, press) => {
    const { sale } = await depart(() => Promise.resolve());
    await noPower((await receiptsOf(sale.id))[0]!.id);
    expect(await paper(press, sale.workingOrderId!, sale.id)).toBe(true);
  });

  it("leaves the list when its receipt prints after all", async () => {
    const { sale } = await depart(() => Promise.resolve());
    const [job] = await receiptsOf(sale.id);
    await jobGaveUp(job!.id);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);

    await jobPrinted(job!.id);

    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("is not listed while its receipt has attempts left", async () => {
    const { sale } = await depart(() => Promise.resolve());
    await reportJob((await receiptsOf(sale.id))[0]!.id, {
      status: "failed",
      attempts: MAX_DELIVERY_ATTEMPTS - 1,
      lastError: "refused",
    });

    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("is not listed for a receipt that gave up and was then made a full invoice", async () => {
    const { sale } = await depart(() => Promise.resolve());
    await jobGaveUp((await receiptsOf(sale.id))[0]!.id);
    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);

    const cookie = await inTx(venue, (tx) => adminTillCookie(tx, venue));
    await makeFullInvoice(venue.app, cookie, sale.id);

    expect(await alertsOf(venue, sale.id)).toEqual([]);
  });

  it("is listed once when its full invoice gives up", async () => {
    const { sale } = await depart((billId) => chooseFullInvoice(venue, billId));
    await jobGaveUp((await receiptsOf(sale.id))[0]!.id);
    await venue.db
      .update(invoiceDeliveries)
      .set({ status: "failed", failureCode: "printer_refused" })
      .where(eq(invoiceDeliveries.saleId, sale.id));

    expect(await alertsOf(venue, sale.id)).toEqual(["failed"]);
  });
});

describe("a receipt whose print gave up", () => {
  const deleted = () => inTx(venue, (tx) => endDeletedPrinterJobs(tx, printerId));
  const collectedThenDeleted = async (jobId: string) => {
    await reportJob(jobId, { status: "printing", claimedAt: new Date().toISOString() });
    await deleted();
  };
  const copiedFirst = async (jobId: string, tabId: string, copyPrints = true) => {
    const copyId = await copyFromOrders((await saleOf(tabId))!);
    if (copyPrints) await jobPrinted(copyId);
    await noPower(jobId);
  };
  const copyWaits = (jobId: string, tabId: string) => copiedFirst(jobId, tabId, false);
  const GAVE_UP: [string, (jobId: string, tabId: string) => Promise<unknown>, boolean][] = [
    ["without power", noPower, false],
    ["without power, after a copy from Orders printed", copiedFirst, true],
    ["without power, while a copy from Orders waits", copyWaits, true],
    ["with no reason given", jobGaveUp, false],
    ["after the printer stopped answering", failedWith("print_job.stopped_answering"), false],
    ["when its printer was deleted before collecting it", deleted, false],
    ["when its printer was deleted after collecting it", collectedThenDeleted, false],
  ];

  const pay = (billId: string) => payPart(venue, billId, { cash: "12.00" });

  /** What happened to the receipt before its print. */
  const BEFORE: [string, (saleId: string) => Promise<unknown>][] = [
    ["", () => Promise.resolve()],
    ["listed undelivered, ", (id) => inTx(venue, (tx) => recordReceiptUndelivered(tx, id, null))],
    [
      "whose email failed, ",
      async (saleId) => {
        const request = { requestKey: randomUUID(), personId: venue.operatorId };
        const to = { medium: "email", recipient: "ana@example.test" } as const;
        await inTx(venue, (tx) => reserveInvoiceDelivery(tx, saleId, { ...request, ...to }));
        await mailEnds(venue, "failed", saleId);
      },
    ],
  ];

  async function paidReceipt(before = BEFORE[0]![1]) {
    const { tabId } = await seatedWith(venue, "House salad");
    await pay(tabId);
    const saleId = (await saleOf(tabId))!.id;
    await before(saleId);
    ok(await post(`/api/sales/${tabId}/receipt`, {}));
    return { tabId, saleId, jobId: (await receiptsOf(saleId))[0]!.id };
  }

  async function printsNothingLater(saleId: string) {
    const before = (await receiptsOf(saleId)).length;
    const layOut = receiptPrint.saleReceiptLayout(venue.backend, venue.cfg);
    const later = Date.now() + 11 * 60_000;
    await startFreshRounds(venue.db, layOut, venue.cfg.nodeId, new Date(later), () => {});
    await owedPass();
    expect(await receiptsOf(saleId)).toHaveLength(before);
  }

  describe.each(buttons)("%s", (_button, press) => {
    it.each(
      BEFORE.flatMap(([known, before]) =>
        GAVE_UP.map(([how, giveUp, copy]) => ({ name: known + how, before, giveUp, copy })),
      ),
    )("$name: prints a copy first: $copy", async ({ before, giveUp, copy }) => {
      const { tabId, saleId, jobId } = await paidReceipt(before);
      await giveUp(jobId, tabId);
      const papers = [await paper(press, tabId, saleId), await paper(press, tabId, saleId)];
      expect(papers).toEqual([copy, true]);
      if (!copy) await printsNothingLater(saleId);
    });

    it.each([true, false])("of an unpaid bill, paid before the press: %s", async (paidFirst) => {
      const { tabId } = await seatedWith(venue, "House salad");
      const deps = { ...venue, admission: testTradingAdmission() };
      await printOrderForTest(deps, venue.cfg, tabId, venue.operatorId);
      const saleId = (await saleOf(tabId))!.id;
      ok(await post(`/api/sales/${tabId}/receipt`, {}));
      await noPower((await receiptsOf(saleId))[0]!.id);
      if (paidFirst) await pay(tabId);
      expect(await paper(press, tabId, saleId)).toBe(false);
      if (!paidFirst) await pay(tabId);
      ok(await post(`/api/sales/${tabId}/receipt`, { ifOwed: true }));
      await printsNothingLater(saleId);
      expect(await paper(press, tabId, saleId)).toBe(true);
    });
  });

  it("gives one original, with its order number, to three presses at once", async () => {
    const { tabId, saleId, jobId } = await paidReceipt();
    await noPower(jobId);
    const input = { orderNumber: 4567, language: "en" };
    const reprintDocument = { version: 1, builder: "collection_ticket", input };
    await reportJob(jobId, { reprintDocument });

    await Promise.all(buttons.map(([, press]) => press(tabId, saleId)));
    const [, ...papers] = await receiptsOf(saleId);
    expect(papers.map(({ copy }) => copy)).toEqual([false, true, true]);
    const numbered = papers.map(({ payload }) => decodeTicket(payload!).includes("4567"));
    expect(numbered).toEqual([true, false, false]);
  });

  it("never prints the original of a receipt since made a full invoice", async () => {
    const { tabId, saleId, jobId } = await paidReceipt();
    await noPower(jobId);
    await makeFullInvoice(venue.app, await inTx(venue, (tx) => adminTillCookie(tx, venue)), saleId);
    expect(await paper(BUTTONS["Print again in Bills"], tabId, saleId)).toBe(true);
  });

  it("as a full invoice listed as not delivered, prints first only from Print again", async () => {
    await withPrinter(false);
    const sale = await closedBy(closings["a discount"]!, (billId) =>
      chooseFullInvoice(venue, billId),
    );
    await withPrinter(true);
    const billId = sale.workingOrderId!;
    const refused = { json: { code: "invoice_delivery.receipt_invalid" } };
    for (const button of ["Reprint on the bill", "Print in Orders"] as const)
      expect(await BUTTONS[button](billId)).toMatchObject(refused);
    expect(await receiptsOf(sale.id)).toEqual([]);
    ok(await BUTTONS["Print again in Bills"](billId, sale.id));
    expect(await receiptsOf(sale.id)).toMatchObject([{ copy: false }]);
  });
});
