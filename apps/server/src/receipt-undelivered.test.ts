import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { createAdjustmentReason } from "@waitron/adjustments";
import {
  billPayments,
  deviceProfiles,
  devices,
  drawerOpens,
  invoiceDeliveries,
  printers,
  printJobs,
  sales,
  taxpayer,
  workingOrders,
} from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { deviceOrigin } from "@waitron/shared";
import type { Hono } from "hono";
import { readUndeliveredInvoices } from "./alert-sources.js";
import { readBillEditState } from "./bill-editing.js";
import { completeBillPayment, issueIfFullyPaid } from "./bill-payment-settlement.js";
import { leaveOpenBillsForStaffTx } from "./bills-left-for-staff.js";
import { printOwedTickets } from "./owed-receipts.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import {
  capturedPendingPayment,
  inTx,
  partyRevisionOf,
  provisionBillVenue,
  seatedWith,
  send,
  tabWith,
  tartaByReaderBody,
  type Answer,
  type BillVenue,
} from "./testing/bill-venue.js";
import { cancelItemHttp, seedGivenAwayLine } from "./testing/cancel-line.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { CUSTOMER_TAX_ID, setReceiptContact } from "./testing/full-invoice-give-back.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import "./errors.js";

/** Everything here is done on the venue's first till. */
let venue: BillVenue;
let app: Hono;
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
    venue = await provisionBillVenue(db);
    app = venue.appWith({ invoiceEmailAvailable: () => Promise.resolve(true) });
    await inTx(venue, async (tx) => {
      await setReceiptContact(tx, "venue@example.test");
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      const [device] = await tx.select().from(devices).where(eq(devices.id, venue.deviceId));
      printerId = device!.receiptPrinterId!;
      profileId = device!.deviceProfileId!;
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

const post = (path: string, body: unknown) => send(app, venue.cookie, "POST", path, body);

function ok(answer: Answer): Answer {
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer;
}

const pay = async (billId: string, amount: string, how: object = {}) =>
  ok(
    await post(`/api/working-orders/${billId}/payments`, {
      submissionId: randomUUID(),
      kind: "contribution",
      amount,
      method: "cash",
      tendered: amount,
      applied: amount,
      tip: "0.00",
      ...how,
    }),
  );

const lineId = (billId: string, lineNo: number) =>
  venue.db.all<{ id: string }>(
    sql`select id from working_order_lines where working_order_id = ${billId} and line_no = ${lineNo}`,
  )[0]!.id;

const orderOf = async (billId: string) =>
  (await venue.db.select().from(workingOrders).where(eq(workingOrders.id, billId)))[0]!;

const editOf = (billId: string) => inTx(venue, (tx) => readBillEditState(tx, billId));

/** Gives line `lineNo` away, answering the request's body. */
async function comp(billId: string, lineNo: number) {
  const body = {
    expectedEdit: await editOf(billId),
    submissionId: randomUUID(),
    expectedRevision: (await orderOf(billId)).revision,
    lineId: lineId(billId, lineNo),
    reasonId,
    note: null,
    action: "comp",
  };
  ok(await post(`/api/working-orders/${billId}/adjustments`, body));
  return body;
}

async function refund(billId: string, paymentId: string, amount: string) {
  ok(
    await post(`/api/working-orders/${billId}/payments/${paymentId}/refunds`, {
      submissionId: randomUUID(),
      appliedAmount: amount,
      tipAmount: "0.00",
      reason: "Overpaid",
      override: { personId: venue.adminId, pin: "1234" },
    }),
  );
}

async function chooseFullInvoice(billId: string, delivery?: object) {
  ok(
    await send(app, venue.cookie, "PUT", `/api/working-orders/${billId}/invoice-choice`, {
      revision: (await orderOf(billId)).revision,
      expectedEdit: await editOf(billId),
      invoiceType: "F1",
      recipient: {
        taxId: CUSTOMER_TAX_ID,
        legalName: "Acme SL",
        address: "Calle Mayor 2, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      ...(delivery === undefined ? {} : { delivery }),
    }),
  );
}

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
      payload: printJobs.payload,
    })
    .from(printJobs)
    .where(and(eq(printJobs.saleId, saleId), eq(printJobs.kind, "document")));

/** The dashboard's undelivered alerts for the sale. */
async function alertsOf(saleId: string) {
  const rows = await inTx(venue, (tx) =>
    readUndeliveredInvoices(tx, new Date(), { holdOn: () => null }),
  );
  return rows.filter(({ sale }) => sale.id === saleId).map(({ found }) => found.kind);
}

/** One pass of the job that prints owed receipts, 11 minutes from now. */
const owedPass = () =>
  printOwedTickets(
    { db: venue.db, backend: venue.backend, cfg: venue.cfg, log: () => {} },
    new Date(Date.now() + 11 * 60_000),
  );

const notDelivered = (personId: string | null = venue.operatorId) => ({
  medium: "receipt",
  designation: "original",
  status: "failed",
  personId,
});

const reader = { method: "card", entry: "reader", tendered: undefined };
const handKeyed = { method: "card", entry: "manual", tendered: undefined };

interface Closing {
  /** Line 1 House salad 12.00, line 2 Tarta 18.00, unless it says otherwise. */
  dishes?: string[];
  counter?: true;
  first?: { amount: string; how?: object };
  act: (bill: { tabId: string; paymentId: string }) => Promise<unknown>;
}

const closings: Record<string, Closing> = {
  "cancelling a dish": {
    first: { amount: "12.00" },
    act: async ({ tabId }) =>
      ok(
        await cancelItemHttp(venue.db, app, venue.cookie, tabId, 2, undefined, {
          closeConfirmed: true,
        }),
      ),
  },
  "a discount": { first: { amount: "12.00" }, act: ({ tabId }) => comp(tabId, 2) },
  "saving the order with a dish fewer": {
    counter: true,
    first: { amount: "12.00" },
    act: async ({ tabId }) =>
      ok(
        await send(app, venue.cookie, "PUT", `/api/working-orders/${tabId}`, {
          dining: "eat_in",
          lines: [
            {
              workingOrderLineId: lineId(tabId, 1),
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
    first: { amount: "12.00" },
    act: async ({ tabId }) => {
      const path = `/api/bills/${tabId}/move-dishes`;
      const body = await observedBillActionBody(venue.db, path, {
        lineIds: [lineId(tabId, 2)],
        toBillId: null,
        expectedPartyRevision: await partyRevisionOf(venue, tabId),
      });
      ok(await post(path, body));
    },
  },
  "paying for the other dish on its own bill": {
    first: { amount: "12.00" },
    act: async ({ tabId }) =>
      ok(
        await post(
          `/api/working-orders/${tabId}/item-payments`,
          await tartaByReaderBody(venue, tabId),
        ),
      ),
  },
  "giving cash back": {
    first: { amount: "15.00" },
    act: async ({ tabId, paymentId }) => {
      await comp(tabId, 2);
      await refund(tabId, paymentId, "3.00");
    },
  },
  "giving card money back": {
    first: { amount: "15.00", how: reader },
    act: async ({ tabId, paymentId }) => {
      await comp(tabId, 2);
      await refund(tabId, paymentId, "3.00");
    },
  },
  "keeping the excess as a tip": {
    first: { amount: "15.00", how: handKeyed },
    act: async ({ tabId }) => {
      await comp(tabId, 2);
      ok(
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
      await pay(tabId, "0.00");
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
  const dishes = closing.dishes ?? ["House salad", "Tarta"];
  const tabId =
    closing.counter === true
      ? await tabWith(venue, ...dishes)
      : (await seatedWith(venue, ...dishes)).tabId;
  await between(tabId);
  const paid =
    closing.first === undefined
      ? undefined
      : await pay(tabId, closing.first.amount, closing.first.how);
  expect(await saleOf(tabId)).toBeUndefined();
  await closing.act({
    tabId,
    paymentId: (paid?.json.payment as { id: string } | undefined)?.id ?? "",
  });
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
      expect(await alertsOf(sale.id)).toEqual(["failed"]);
    });

    it(`by ${name} on a till that can print is left to print once, and not listed`, async () => {
      const sale = await closedBy(closing, () => Promise.resolve());

      expect(await deliveriesOf(sale.id)).toEqual([]);
      expect(await alertsOf(sale.id)).toEqual([]);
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
    expect(await alertsOf(sale.id)).toEqual(["failed"]);
  });

  it("waits for a switched-off receipt printer, and is not listed", async () => {
    const sale = await closedBy(closings["a discount"]!, () => printerSwitched(false));

    expect(await deliveriesOf(sale.id)).toEqual([]);
    expect(await alertsOf(sale.id)).toEqual([]);
    expect((await owedPass()).queued).toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
  });

  it("as a full invoice is listed on a till with no receipt printer", async () => {
    const sale = await closedBy(closings["a discount"]!, async (billId) => {
      await withPrinter(false);
      await chooseFullInvoice(billId);
    });

    expect(sale.counterpartyTaxId).toBe(CUSTOMER_TAX_ID);
    expect(await deliveriesOf(sale.id)).toEqual([notDelivered()]);
    expect(await alertsOf(sale.id)).toEqual(["failed"]);
  });

  it("as a full invoice to be emailed is emailed, and not listed", async () => {
    const failed = failedDocuments();
    const sale = await closedBy(closings["a discount"]!, async (billId) => {
      await withPrinter(false);
      await chooseFullInvoice(billId, { medium: "email", recipient: "guest@example.test" });
    });

    expect(await deliveriesOf(sale.id)).toEqual([
      { ...notDelivered(), medium: "email", status: "queued" },
    ]);
    expect(await alertsOf(sale.id)).toEqual([]);
    expect(failed()).toEqual([]);
  });

  it("as a full invoice for a receipt printer staff chose is left to print there, and not listed", async () => {
    await inTx(venue, (tx) => listInvoicePrinter(tx, { profileId, isDefault: false, printerId }));
    const sale = await closedBy(closings["a discount"]!, async (billId) => {
      await withPrinter(false);
      await chooseFullInvoice(billId, { medium: "receipt", printerId });
    });

    expect(await deliveriesOf(sale.id)).toEqual([]);
    expect(await alertsOf(sale.id)).toEqual([]);
    expect((await owedPass()).queued).toContain(sale.id);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
  });

  it("is listed once when the till sends the same request again", async () => {
    await withPrinter(false);
    const { tabId } = await seatedWith(venue, "House salad", "Tarta");
    await pay(tabId, "12.00");
    const body = await comp(tabId, 2);

    ok(await post(`/api/working-orders/${tabId}/adjustments`, body));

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
        if (full) await chooseFullInvoice(billId);
      });
      expect(await alertsOf(sale.id)).toEqual(["failed"]);

      await withPrinter(true);
      ok(await post(`/api/sales/${sale.workingOrderId}/receipt`, {}));
      const jobs = await receiptsOf(sale.id);
      expect(jobs).toMatchObject([{ printerId, copy: false }]);
      await venue.db
        .update(printJobs)
        .set({ status: "done", deliveredAt: new Date().toISOString() })
        .where(eq(printJobs.id, jobs[0]!.id));

      expect(await alertsOf(sale.id)).toEqual([]);
      expect((await owedPass()).queued).not.toContain(sale.id);
    },
  );

  it("leaves the list once the till is given a printer and the owed receipt prints", async () => {
    const sale = await closedBy(closings["a discount"]!, () => withPrinter(false));

    await withPrinter(true);
    expect((await owedPass()).queued).toContain(sale.id);
    await venue.db
      .update(printJobs)
      .set({ status: "done", deliveredAt: new Date().toISOString() })
      .where(eq(printJobs.saleId, sale.id));

    expect(await alertsOf(sale.id)).toEqual([]);
  });
});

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
    expect(await alertsOf(sale.id)).toEqual([]);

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
    expect(await alertsOf(sale.id)).toEqual(["failed"]);
  });

  it("prints a full invoice as a tracked original", async () => {
    const { sale } = await depart((billId) => chooseFullInvoice(billId));

    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await deliveriesOf(sale.id)).toEqual([{ ...notDelivered(), status: "queued" }]);
    expect(await alertsOf(sale.id)).toEqual([]);
  });

  it("emails a full invoice whose customer chose email, printing nothing", async () => {
    const failed = failedDocuments();
    const { sale } = await depart((billId) =>
      chooseFullInvoice(billId, { medium: "email", recipient: "guest@example.test" }),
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
      await chooseFullInvoice(billId, { medium: "a4", pagePrinterId });
      await venue.db.update(printers).set({ active: false }).where(eq(printers.id, pagePrinterId));
    });

    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect(await deliveriesOf(sale.id)).toEqual([
      { ...notDelivered(), medium: "a4" },
      { ...notDelivered(), status: "queued" },
    ]);
    expect(await alertsOf(sale.id)).toEqual([]);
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

  it("settles a bill given away in full and prints it once", async () => {
    const { sale } = await depart((billId) => seedGivenAwayLine(venue, billId, 1));

    expect(sale.total).toBe(0);
    expect(await receiptsOf(sale.id)).toMatchObject([{ printerId, copy: false }]);
    expect((await owedPass()).queued).not.toContain(sale.id);
  });
});
