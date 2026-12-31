import { seedUnserved } from "./testing/kept-cancelled-dish.js";
import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { TORTE } from "./testing/venue-dessert.js";
import { billlessSale } from "./testing/order-venue.js";
import { overpaidBillAlertSource } from "./overpaid-bill-alert.js";
import { outstandingBills } from "./overpaid-bills.js";
import { readUndeliveredInvoices } from "./alert-sources.js";
import {
  serve,
  finishTable,
  dishesOf,
  reopenInPlace,
  printReopened,
} from "./testing/split-after-print-fixture.js";
import { readOrderDetail } from "./orders-detail.js";
import { readPaymentsSince } from "./old-box-data-since.js";
import { actionsPersonalData } from "./personal-data-actions.js";
import { billRefundFields } from "./testing/bill-payment-fixture.js";
import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import {
  collectionSchedule,
  refunds,
  saleSettlements,
  billPayments,
  invoiceDeliveries,
  invoiceSeries,
  menuItems,
  parties,
  printers,
  printJobs,
  products,
  readVenueClock,
  saleLines,
  sales,
  taxpayer,
  ticketItems,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { invoiceRecords } from "@waitron/fiscal-verifactu/test/invoice-records.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { adjustments, createAdjustmentReason } from "@waitron/adjustments";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedNode } from "@waitron/db/testing/seed.js";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { AppError, businessDayAt, businessDayBounds } from "@waitron/shared";
import { createDepartment, createServiceZone, setRoutingCell } from "@waitron/venue-service";
// Imported before anything that reaches till-sale.js: entered first, close-of-day.js binds to the
// mocked till-sale.js below rather than to the original still loading inside the mock factory.
import { closeOfDayConfig, issueBillAtClose, type CloseOfDayRule } from "./close-of-day.js";
import { bookings } from "@waitron/bookings";
import { issueBookingPayment, venueToday } from "./testing/booked-party.js";
import { bookingAdvanceServices } from "./booking-advance.js";
import { freeTableAtClose } from "./day-close-finish.js";
import { readBillEditState } from "./bill-editing.js";
import { liveKitchenDish } from "./kitchen-ticket-state.js";
import type { Logger } from "./logger.js";
import { saveDepartmentReceiptPrinter } from "./department-printers.js";
import { endMeal } from "./meal-end.js";
import { moveGuests } from "./table-actions.js";
import { seatedWithOneHeld } from "./testing/added-dish.js";
import { REASONS } from "./testing/adjustment-venue.js";
import { observedBillActionBody } from "./testing/bill-action-fixture.js";
import { holdDiscount } from "./testing/bill-discounts.js";
import { getBillBalance } from "./bill-balance.js";
import { billHasUnsent } from "./bill-unsent.js";
import { cancelItemForTest, seedGivenAwayLine } from "./testing/cancel-line.js";
import { decodeTicket } from "./testing/decode-ticket.js";
import { clockAt } from "./testing/deferred-close-fixture.js";
import { saveDraftForTest as saveDraft } from "./testing/draft-command-fixture.js";
import {
  fiscalRecordCount,
  inTx,
  paymentRows,
  provisionBillVenue,
  seatedHeldWith,
  placedCounterBillMovedTo,
  seatedWith,
  send,
  statusOf,
  strandedPending,
  takeCashContribution,
  type BillVenue,
} from "./testing/bill-venue.js";
import { saveCounterAddition } from "./testing/counter-addition.js";
import {
  collectedAt,
  filedOf,
  heldCounterOrder,
  sentCounterOrder,
  storeCash,
} from "./testing/exactly-paid-fixture.js";
import { createTable } from "./testing/live-table.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { alertsOf } from "./testing/undelivered-alerts.js";
import {
  addPrintAgent,
  drawerJobs,
  printNextJob,
  receiptPrinter,
  useDepartmentPrinters,
} from "./testing/venue-printing.js";
import { offerProducts } from "./testing/zone-offers.js";
import { zeroBillHoldingMoney } from "./testing/zero-bill-holding-money.js";
import { parkOrder } from "./working-order-open.js";
import { serveSent } from "./testing/serve-line.js";
import "./errors.js";

const inFlightCheck = vi.hoisted(() => ({ refusal: undefined as Error | undefined }));
vi.mock("./till-sale.js", async (importOriginal) => {
  const original = await importOriginal<typeof import("./till-sale.js")>();
  return {
    ...original,
    refuseBillPaymentInFlight: (...args: Parameters<typeof original.refuseBillPaymentInFlight>) =>
      inFlightCheck.refusal === undefined
        ? original.refuseBillPaymentInFlight(...args)
        : Promise.reject(inFlightCheck.refusal),
  };
});

let venue: BillVenue;
let counterZone: string;
/** A Counter zone that sends an order before it is paid. */
let sendFirst: string;
/** The business day that began after every bill in this file was opened. */
let rule: CloseOfDayRule;
let closeClock: ReturnType<typeof clockAt>;

useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    venue = await provisionBillVenue(db, { printReceipts: true });
    await inTx(venue, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
    );
    counterZone = (
      await inTx(venue, (tx) => offerProducts(tx, { zone: "counter", orderStart: "counter" }))
    ).zoneId;
    sendFirst = await inTx(venue, async (tx) => {
      const { id: departmentId } = await createDepartment(tx, { name: "Takeaway" });
      const { id: zoneId } = await createServiceZone(tx, { name: "Takeaway", departmentId });
      const zone = {
        zone: { zoneId },
        orderStart: "counter",
        paidWhen: "ticket_then_pay",
      } as const;
      return (await offerProducts(tx, zone)).zoneId;
    });
    const dayClock = await inTx(venue, (tx) => readVenueClock(tx));
    const nextDayStart = businessDayBounds(dayClock, businessDayAt(dayClock, new Date())).endAt;
    rule = { dayStartedAt: new Date(nextDayStart), venueClock: dayClock };
    closeClock = clockAt(Date.parse(nextDayStart) + 60_000);
  },
});

type Party = Awaited<ReturnType<typeof seatedWith>>;

function deps() {
  return {
    admission: testTradingAdmission(),
    db: venue.db,
    backend: venue.backend,
    clock: closeClock,
  };
}

function close(billId: string, at: CloseOfDayRule = rule, log?: Logger) {
  serveSent(venue, billId);
  return withTransaction(venue.db, (tx) =>
    issueBillAtClose(tx, { ...deps(), log }, closeOfDayConfig(venue.cfg), billId, at),
  );
}

/** Frees the table as the day close does once its bills are done with. */
async function freeTable(partyId: string) {
  await withTransaction(venue.db, (tx) =>
    freeTableAtClose(tx, deps(), closeOfDayConfig(venue.cfg), partyId, rule),
  );
}

function trustOpeningAt(billId: string, at: Date) {
  venue.db.run(
    sql`update working_orders set trusted_opened_at = ${at.toISOString()} where id = ${billId}`,
  );
}

async function partyStateOf(partyId: string) {
  const [row] = await inTx(venue, (tx) =>
    tx.select({ state: parties.state }).from(parties).where(eq(parties.id, partyId)),
  );
  return row!.state;
}

/** Print the bill through its own function, as a till does. */
async function printTheBill(party: Pick<Party, "partyId" | "tabId">) {
  const { billId, editorVersion, draftId, draftRevision } = await inTx(venue, (tx) =>
    readBillEditState(tx, party.tabId),
  );
  return inTx(venue, (tx) =>
    endMeal(
      tx,
      {
        admission: testTradingAdmission(),
        db: venue.db,
        backend: venue.backend,
        clock: venue.clock,
      },
      venue.cfg,
      party.partyId,
      {
        billId: party.tabId,
        expectedPartyRevision: revisionOf(party.partyId),
        expectedEdits: [{ billId, editorVersion, draftId, draftRevision }],
        submissionId: randomUUID(),
        printAnyway: true,
      },
      venue.operatorId,
      null,
    ),
  );
}

function revisionOf(partyId: string): number {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return row!.revision;
}

const leftUnpaid = (billId: string) =>
  venue.db.all(sql`select amount from unpaid_departures where working_order_id = ${billId}`);

function salesOf(billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        id: sales.id,
        total: sales.total,
        counterpartyTaxId: sales.counterpartyTaxId,
        source: sales.source,
        deviceId: sales.deviceId,
        operatorId: sales.operatorId,
      })
      .from(sales)
      .where(eq(sales.workingOrderId, billId)),
  );
}

function recordSources(billId: string) {
  return venue.db
    .select({ source: invoiceRecords.source, deviceId: invoiceRecords.deviceId })
    .from(invoiceRecords)
    .innerJoin(sales, eq(sales.id, invoiceRecords.saleId))
    .where(eq(sales.workingOrderId, billId))
    .all();
}

function countOf(
  table: typeof printJobs | typeof ticketItems | typeof invoiceDeliveries | typeof refunds,
) {
  return venue.db.all<{ n: number }>(sql`select count(*) as n from ${table}`)[0]!.n;
}

function owedOn(billId: string): string {
  const [row] = venue.db.all<{ owed: number }>(sql`
    select s.total - coalesce((select sum(p.applied) from bill_payments p
      where p.working_order_id = s.working_order_id and p.state = 'received'), 0) as owed
    from sales s where s.working_order_id = ${billId}
  `);
  return (row!.owed / 100).toFixed(2);
}

function deliveriesOf(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ medium: invoiceDeliveries.medium })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );
}

function deliveryRowsOf(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        medium: invoiceDeliveries.medium,
        status: invoiceDeliveries.status,
        failureCode: invoiceDeliveries.failureCode,
      })
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, saleId)),
  );
}

function jobsOf(saleId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({ kind: printJobs.kind, page: printJobs.pageDocument })
      .from(printJobs)
      .where(eq(printJobs.saleId, saleId)),
  );
}

function payInCash(billId: string, amount: string) {
  return send(venue.app, venue.cookie, "POST", `/api/working-orders/${billId}/payments`, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
  });
}

async function chooseFullInvoice(billId: string) {
  const [order] = await inTx(venue, (tx) =>
    tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
  );
  const { editorVersion, draftId, draftRevision } = await inTx(venue, (tx) =>
    readBillEditState(tx, billId),
  );
  const answer = await send(
    venue.app,
    venue.cookie,
    "PUT",
    `/api/working-orders/${billId}/invoice-choice`,
    {
      revision: order!.revision,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Harbour Foods",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      expectedEdit: { billId, editorVersion, draftId, draftRevision },
    },
  );
  expect(answer.status).toBe(200);
}

/** What the bill holds over its total, in cents, as Overpaid bills lists it. */
async function overpaidOn(billId: string): Promise<number> {
  const bills = await inTx(venue, async (tx) =>
    outstandingBills(tx, await readVenueClock(tx), closeClock.now().instant),
  );
  return bills.find(({ bill }) => bill === billId)?.cents ?? 0;
}

/** Nothing written for the bill: no sale, no record, the same status and party revision. */
async function leftAlone(party: Pick<Party, "partyId" | "tabId">, run: () => Promise<unknown>) {
  const status = await statusOf(venue, party.tabId);
  const revision = revisionOf(party.partyId);
  const jobs = countOf(printJobs);
  const outcome = await run();
  expect(await salesOf(party.tabId)).toEqual([]);
  expect(fiscalRecordCount(venue, party.tabId)).toBe(0);
  expect(await statusOf(venue, party.tabId)).toBe(status);
  expect(revisionOf(party.partyId)).toBe(revision);
  expect(countOf(printJobs)).toBe(jobs);
  return outcome;
}

function insertPayment(
  billId: string,
  state: "pending" | "received",
  applied: number,
  customer = false,
) {
  return inTx(venue, (tx) =>
    tx
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        kind: "contribution",
        method: "cash",
        applied,
        tendered: applied,
        tip: 0,
        state,
        ...(state === "received" ? { receivedAt: new Date().toISOString() } : {}),
        requestedBy: customer ? null : venue.operatorId,
        source: customer ? "customer" : "device",
        deviceId: customer ? null : venue.deviceId,
      })
      .returning({ id: billPayments.id }),
  );
}

describe("issueBillAtClose", () => {
  async function phoneTable(guest = true) {
    const party = await seatedWith(venue, "Red wine bottle");
    if (guest)
      venue.db.run(
        sql`update parties set opened_by = null, opened_by_customer = 1 where id = ${party.partyId}`,
      );
    expect(
      venue.db.run(sql`update order_groups set submitted_by = null, submitted_by_customer = 1,
      fired_by = null, fired_by_device_id = null where party_id = ${party.partyId}`).changes,
    ).toBe(1);
    return party;
  }

  it.each([false, true])(
    "places an unpaid phone bill once at day close, printer %s",
    async (print) => {
      const printer = print ? await useDepartmentPrinters(venue) : undefined;
      const { tabId, partyId } = await phoneTable();
      const drawers = await drawerJobs(venue);
      const kitchen = countOf(ticketItems);
      expect(await close(tabId)).toMatchObject({ kind: "issued" });
      expect(await close(tabId)).toEqual({ kind: "not_due" });
      const issued = await salesOf(tabId);
      expect(issued).toMatchObject([
        { total: 3000, operatorId: null, source: "business_day_close" },
      ]);
      const saleId = issued[0]!.id;
      expect(fiscalRecordCount(venue, tabId)).toBe(1);
      expect(
        venue.db.all(
          sql`select kind, actor_id, captured_by_source, captured_by_node_id from order_amendments where working_order_id = ${tabId}`,
        ),
      ).toEqual([
        {
          kind: "order_placed",
          actor_id: null,
          captured_by_source: "business_day_close",
          captured_by_node_id: venue.cfg.nodeId,
        },
      ]);
      expect(owedOn(tabId)).toBe("30.00");
      expect(await partyStateOf(partyId)).toBe("open");
      expect(await drawerJobs(venue)).toBe(drawers);
      expect(countOf(ticketItems)).toBe(kitchen);
      if (printer)
        expect(
          await venue.db.select().from(printJobs).where(eq(printJobs.saleId, saleId)),
        ).toMatchObject([{ printerId: printer.printsOn, receiptCopy: false }]);
      else
        expect(
          await venue.db
            .select()
            .from(invoiceDeliveries)
            .where(eq(invoiceDeliveries.saleId, saleId)),
        ).toMatchObject([{ medium: "receipt", status: "failed", personId: null }]);
      const detail = await inTx(venue, (tx) => readOrderDetail(tx, tabId, "all", false));
      expect(detail.invoices).toMatchObject([{ rungBy: null, closedByBox: true }]);
    },
  );

  it.each([true, false])(
    "keeps the staff opener or payment requester on a phone bill, guest opener %s",
    async (guest) => {
      const { tabId } = await phoneTable(guest);
      if (guest) await insertPayment(tabId, "received", 500);
      await close(tabId);
      expect(await salesOf(tabId)).toMatchObject([{ operatorId: venue.operatorId }]);
      const detail = await inTx(venue, (tx) => readOrderDetail(tx, tabId, "all", false));
      expect(detail.invoices[0]).not.toHaveProperty("closedByBox");
    },
  );

  it("does not name the box on a customer sale with no operator", async () => {
    const id = await billlessSale(venue, {
      origin: { source: "customer", deviceId: null },
      operatorId: null,
    });
    const detail = await inTx(venue, (tx) => readOrderDetail(tx, id, "all", false));
    expect(detail.invoices).toMatchObject([{ rungBy: null }]);
    expect(detail.invoices[0]).not.toHaveProperty("closedByBox");
  });

  it("uses the last staff payment even after a later phone payment", async () => {
    const { tabId } = await phoneTable();
    await insertPayment(tabId, "received", 500);
    await insertPayment(tabId, "received", 500, true);
    await close(tabId);
    expect(await salesOf(tabId)).toMatchObject([{ operatorId: venue.operatorId }]);
    expect(owedOn(tabId)).toBe("20.00");
  });

  it("issues the Counter order moved to a guest table without placing it again", async () => {
    const id = await placedCounterBillMovedTo(venue, counterZone, await phoneTable());
    const history = () =>
      venue.db.all(sql`select * from order_amendments where working_order_id=${id}`);
    const before = history();
    expect(before).toHaveLength(1);
    expect(await close(id)).toMatchObject({ kind: "issued" });
    expect(await salesOf(id)).toMatchObject([{ total: 1800, operatorId: null }]);
    expect(history()).toEqual(before);
  });

  it("settles a guest bill for zero when no dishes are waiting to be sent", async () => {
    const { tabId } = await phoneTable();
    await seedGivenAwayLine(venue, tabId, 1);
    expect(await close(tabId)).toMatchObject({ kind: "issued" });
    expect(await salesOf(tabId)).toMatchObject([{ total: 0, operatorId: null }]);
    expect(await statusOf(venue, tabId)).toBe("settled");
  });

  it.each(["draft", "overpaid", "counter", "mixed counter"])(
    "issues %s with the available attribution",
    async (kind) => {
      const mixed = kind === "mixed counter";
      const counter = mixed || kind === "counter";
      const party = counter ? undefined : await phoneTable();
      const id = party?.tabId ?? randomUUID();
      if (!party) {
        const orderDeps = { db: venue.db, backend: venue.backend, clock: venue.clock };
        await parkOrder(orderDeps, venue.cfg, {
          id,
          lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
          zoneId: counterZone,
          operatorId: venue.operatorId,
        });
        await placeOrder(
          { ...orderDeps, admission: testTradingAdmission() },
          venue.cfg,
          id,
          venue.operatorId,
        );
      }
      if (kind === "overpaid" || counter) {
        if (mixed) await insertPayment(id, "received", 500);
        await insertPayment(id, "received", mixed ? 5500 : 6000, true);
      } else await seedGivenAwayLine(venue, id, 1);
      if (kind === "draft") await basket(party!);
      expect(await close(id)).toMatchObject({ kind: "issued" });
      expect(await close(id)).toEqual({ kind: "not_due" });
      expect(await salesOf(id)).toMatchObject([
        {
          operatorId: mixed ? venue.operatorId : null,
          total: counter ? 1800 : kind === "draft" ? 0 : 3000,
        },
      ]);
      expect(fiscalRecordCount(venue, id)).toBe(1);
      expect(await statusOf(venue, id)).toBe("settled");
      if (kind === "draft") {
        expect(await inTx(venue, (tx) => readBillEditState(tx, id))).toMatchObject({
          editorId: null,
          draftId: null,
        });
      } else {
        const alerts = await inTx(venue, (tx) =>
          overpaidBillAlertSource().read({ tx, now: closeClock.now().instant }),
        );
        expect(alerts.find((a) => a.key === "bill.overpaid")?.params.billIds).toContain(id);
        expect(
          venue.db.all(
            sql`select count(*) as payments, sum(applied) as applied, sum(held) as held from bill_payments where working_order_id=${id}`,
          ),
        ).toEqual([
          counter
            ? { payments: mixed ? 2 : 1, applied: 1800, held: 4200 }
            : { payments: 1, applied: 3000, held: 3000 },
        ]);
        if (party) {
          await freeTable(party.partyId);
          expect(await partyStateOf(party.partyId)).toBe("closed");
        }
      }
    },
  );

  it("completes a seated booking when the day ends with the balance unpaid", async () => {
    const { tabId, tableId } = await seatedWith(venue, "Red wine bottle");
    const day = venueToday();
    const bookingId = randomUUID();
    await seedBooking(venue.db, {
      id: bookingId,
      tableId,
      tabId,
      ...(await bookingSlot(venue.db, day, "21:00")),
      partySize: 2,
      contactName: "Mia",
      createdBy: venue.adminId,
      status: "seated",
    });
    const sale = await issueBookingPayment(
      { venue },
      { bookingId, tableId, day },
      { amount: "10.00", invoice: "ticket" },
    );
    await inTx(venue, (tx) =>
      bookingAdvanceServices(venue.cfg, {
        ...venue,
        admission: testTradingAdmission(),
      }).applySeatedAdvances(tx, tabId, venue.adminId, [sale]),
    );
    await close(tabId);
    expect(leftUnpaid(tabId)).toEqual([{ amount: 2000 }]);
    expect(
      await venue.db.select().from(bookings).where(eq(bookings.id, bookingId)).get(),
    ).toMatchObject({ status: "completed" });
  });

  it("issues an unprinted, unpaid table bill for its total, with no print or kitchen job", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const revision = revisionOf(party.partyId);
    const jobs = countOf(printJobs);
    const kitchen = countOf(ticketItems);
    const [seatedBy] = venue.db.all<{ id: string }>(
      sql`select opened_by as id from parties where id = ${party.partyId}`,
    );

    const outcome = await close(party.tabId);

    const issued = await salesOf(party.tabId);
    expect(issued).toEqual([
      {
        id: expect.any(String),
        total: 3000,
        counterpartyTaxId: null,
        source: "business_day_close",
        deviceId: null,
        operatorId: seatedBy!.id,
      },
    ]);
    expect(outcome).toEqual({ kind: "issued", saleId: issued[0]!.id });
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
    expect(recordSources(party.tabId)).toEqual([{ source: "business_day_close", deviceId: null }]);
    expect(await statusOf(venue, party.tabId)).toBe("placed");
    expect(revisionOf(party.partyId)).toBeGreaterThan(revision);
    expect(await partyStateOf(party.partyId)).toBe("open");
    expect(countOf(printJobs)).toBe(jobs);
    expect(countOf(ticketItems)).toBe(kitchen);
  });

  it("lists its bill as not delivered, for the person who seated the table, once", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await close(party.tabId);
    expect(await close(party.tabId)).toEqual({ kind: "not_due" });

    const [sale] = await salesOf(party.tabId);
    const rows = await inTx(venue, (tx) =>
      tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale!.id)),
    );
    expect(rows).toMatchObject([
      {
        medium: "receipt",
        designation: "original",
        status: "failed",
        failureCode: null,
        personId: sale!.operatorId,
      },
    ]);
    expect(await alertsOf(venue, sale!.id)).toEqual(["failed"]);
  });

  describe("with a receipt printer chosen", () => {
    const receiptsOf = (saleId: string) =>
      inTx(venue, (tx) => tx.select().from(printJobs).where(eq(printJobs.saleId, saleId)));

    const listedAt = async (saleId: string, now: Date) =>
      (await inTx(venue, (tx) => readUndeliveredInvoices(tx, now, { holdOn: () => null }))).some(
        ({ sale }) => sale.id === saleId,
      );

    it("prints its receipt once on its department's printer, opening no drawer", async () => {
      const { printsOn } = await useDepartmentPrinters(venue);
      const drawers = await drawerJobs(venue);
      const party = await seatedWith(venue, "Red wine bottle");
      await close(party.tabId);
      expect(await close(party.tabId)).toEqual({ kind: "not_due" });

      const [sale] = await salesOf(party.tabId);
      const jobs = await receiptsOf(sale!.id);
      expect(jobs).toMatchObject([
        { printerId: printsOn, kind: "document", receiptCopy: false, status: "queued" },
      ]);
      expect(decodeTicket(jobs[0]!.payload!)).toContain("30,00");
      expect(await deliveryRowsOf(sale!.id)).toEqual([]);
      expect(await alertsOf(venue, sale!.id)).toEqual([]);
      expect(await drawerJobs(venue)).toBe(drawers);
    });

    it("prints a bill moved to a Terrace table on Terrace's printer", async () => {
      const terrace = await inTx(venue, async (tx) => {
        const { id: departmentId } = await createDepartment(tx, { name: "Terrace" });
        const { id: zoneId } = await createServiceZone(tx, { name: "Terrace", departmentId });
        await offerProducts(tx, { zone: { zoneId }, orderStart: "table" });
        return { departmentId, tableId: (await createTable(tx, { label: "T-1", zoneId })).id };
      });
      await useDepartmentPrinters(venue);
      const { id: printerId } = await receiptPrinter(venue);
      await inTx(venue, (tx) =>
        saveDepartmentReceiptPrinter(tx, terrace.departmentId, printerId, null),
      );
      const party = await seatedWith(venue, "Red wine bottle");
      await inTx(venue, async (tx) =>
        moveGuests(tx, venue.cfg, party.partyId, terrace.tableId, {
          expectedEdits: [await readBillEditState(tx, party.tabId)],
          expectedPartyRevision: revisionOf(party.partyId),
          operatorId: venue.operatorId,
          otherPartyId: null,
        }),
      );
      await close(party.tabId);

      const [sale] = await salesOf(party.tabId);
      expect(await receiptsOf(sale!.id)).toMatchObject([{ printerId }]);
    });

    it("waits at the printer while it is switched off, listed until it prints", async () => {
      const { printsOn, switched } = await useDepartmentPrinters(venue);
      await switched(false);
      const party = await seatedWith(venue, "Red wine bottle");
      await close(party.tabId);

      const [sale] = await salesOf(party.tabId);
      expect(await receiptsOf(sale!.id)).toMatchObject([{ printerId: printsOn, status: "queued" }]);
      expect(await alertsOf(venue, sale!.id)).toEqual(["failed"]);
      await switched(true);
      await printNextJob(venue, await addPrintAgent(venue), printsOn);
      expect(await alertsOf(venue, sale!.id)).toEqual([]);
    });

    it("is listed once its print has failed for over a day, until it prints", async () => {
      await useDepartmentPrinters(venue);
      const party = await seatedWith(venue, "Red wine bottle");
      await close(party.tabId);
      const [sale] = await salesOf(party.tabId);
      const report = (values: Partial<typeof printJobs.$inferInsert>) =>
        inTx(venue, (tx) => tx.update(printJobs).set(values).where(eq(printJobs.saleId, sale!.id)));
      const claimedAt = closeClock.now().instant;
      await report({
        status: "failed",
        attempts: MAX_DELIVERY_ATTEMPTS,
        lastError: "refused",
        claimedAt: claimedAt.toISOString(),
      });
      const overADay = new Date(claimedAt.getTime() + 25 * 3600_000);

      expect(await listedAt(sale!.id, overADay)).toBe(true);
      await report({ status: "done" });
      expect(await listedAt(sale!.id, overADay)).toBe(false);
    });

    it("issues once when a cancellation leaves the waiter’s cash covering the bill", async () => {
      const { printsOn } = await useDepartmentPrinters(venue);
      const { tabId, partyId } = await seatedWith(venue, "Octopus", TORTE);
      const opened = new Date(rule.dayStartedAt.getTime() - 36 * 60 * 60 * 1000);
      trustOpeningAt(tabId, opened);
      const { venueClock } = rule;
      const { endAt } = businessDayBounds(venueClock, businessDayAt(venueClock, opened));
      expect((await payInCash(tabId, "20.00")).status).toBe(200);
      const drawers = await drawerJobs(venue);
      const payments = await paymentRows(venue, tabId);
      expect(payments).toMatchObject([{ method: "cash", applied: 2000, state: "received" }]);
      await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, tabId, 2));

      expect(await getBillBalance(venue, tabId, { now: new Date() })).toMatchObject({
        status: "open",
        received: "20.00",
        outstanding: "0.00",
      });
      expect(await inTx(venue, (tx) => billHasUnsent(tx, tabId))).toBe(false);
      expect(await salesOf(tabId)).toEqual([]);
      expect(fiscalRecordCount(venue, tabId)).toBe(0);

      expect(await partyStateOf(partyId)).toBe("open");
      expect(await close(tabId)).toMatchObject({ kind: "issued" });
      expect(await close(tabId)).toEqual({ kind: "not_due" });
      expect(await statusOf(venue, tabId)).toBe("settled");
      await freeTable(partyId);
      expect(await partyStateOf(partyId)).toBe("closed");
      const [order] = await venue.db
        .select({ at: workingOrders.settledAt })
        .from(workingOrders)
        .where(eq(workingOrders.id, tabId));
      expect(order!.at).toBe(new Date(Date.parse(endAt) - 1).toISOString());
      const issued = await salesOf(tabId);
      expect(issued).toMatchObject([
        { total: 2000, operatorId: venue.operatorId, source: "business_day_close" },
      ]);
      expect(fiscalRecordCount(venue, tabId)).toBe(1);
      expect(await receiptsOf(issued[0]!.id)).toMatchObject([
        { printerId: printsOn, kind: "document", receiptCopy: false, status: "queued" },
      ]);
      expect(await paymentRows(venue, tabId)).toEqual(payments);
      expect(await drawerJobs(venue)).toBe(drawers);
    });

    it("prints the payment on the receipt of a bill paid more than its total", async () => {
      await useDepartmentPrinters(venue);
      const party = await seatedWith(venue, "Red wine bottle");
      await insertPayment(party.tabId, "received", 3500);
      await close(party.tabId);

      expect(await statusOf(venue, party.tabId)).toBe("settled");
      const [sale] = await salesOf(party.tabId);
      const [job] = await receiptsOf(sale!.id);
      expect(decodeTicket(job!.payload!)).toContain("35,00");
    });

    it("prints a full invoice nobody chose a way for, as a tracked original", async () => {
      const { printsOn } = await useDepartmentPrinters(venue);
      const party = await seatedWith(venue, "Red wine bottle");
      await chooseFullInvoice(party.tabId);
      await close(party.tabId);

      const [sale] = await salesOf(party.tabId);
      expect(await receiptsOf(sale!.id)).toMatchObject([{ printerId: printsOn }]);
      expect(await deliveryRowsOf(sale!.id)).toEqual([
        { medium: "receipt", status: "queued", failureCode: null },
      ]);
    });

    it("still files the bill, and lists it, when its print cannot be queued", async () => {
      await useDepartmentPrinters(venue);
      const party = await seatedWith(venue, "Red wine bottle");
      venue.db.run(sql`create trigger no_print_job before insert on print_jobs
        begin select raise(abort, 'injected print fault'); end`);
      try {
        expect(await close(party.tabId)).toMatchObject({ kind: "issued" });
      } finally {
        venue.db.run(sql`drop trigger no_print_job`);
      }

      const [sale] = await salesOf(party.tabId);
      expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
      expect(await alertsOf(venue, sale!.id)).toEqual(["failed"]);
    });

    it.each(["a4", "email"] as const)(
      "lists, and never prints, a full invoice staged for %s that cannot be queued",
      async (medium) => {
        await useDepartmentPrinters(venue);
        const pagePrinterId = randomUUID();
        await inTx(venue, (tx) =>
          insertA4Printer(tx, { id: pagePrinterId, name: "Office", host: pagePrinterId }),
        );
        const party = await seatedWith(venue, "Red wine bottle");
        await chooseFullInvoice(party.tabId);
        const way =
          medium === "a4" ? { medium, pagePrinterId } : { medium, recipient: "ana@example.com" };
        await inTx(venue, (tx) =>
          tx
            .update(workingOrders)
            .set({ invoiceDelivery: { ...way, personId: venue.operatorId } })
            .where(eq(workingOrders.id, party.tabId)),
        );
        venue.db.run(sql`create trigger no_staged_delivery before insert on invoice_deliveries
          when new.medium <> 'receipt' begin select raise(abort, 'injected fault'); end`);
        try {
          expect(await close(party.tabId)).toMatchObject({ kind: "issued" });
        } finally {
          venue.db.run(sql`drop trigger no_staged_delivery`);
        }

        const [sale] = await salesOf(party.tabId);
        expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
        expect(await receiptsOf(sale!.id)).toEqual([]);
        expect(await alertsOf(venue, sale!.id)).toEqual(["failed"]);
      },
    );
  });

  it("a part-paid bill's ticket is for the whole bill, the paid part kept against it", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    expect((await payInCash(party.tabId, "5.00")).status).toBe(200);

    const outcome = await close(party.tabId);

    expect(outcome).toMatchObject({ kind: "issued" });
    expect(await salesOf(party.tabId)).toMatchObject([{ total: 3000 }]);
    expect(owedOn(party.tabId)).toBe("25.00");
  });

  it("charges a dish never marked served on a bill holding money", async () => {
    const party = await seatedWith(venue, "Red wine bottle", TORTE);
    await storeCash(venue, party.tabId, "5.00");

    expect(await close(party.tabId)).toMatchObject({ kind: "issued" });
    expect(await salesOf(party.tabId)).toMatchObject([{ total: 4800 }]);
  });

  it("ends an unpaid bill whose only course was held, filing nothing", async () => {
    const party = await seatedHeldWith(venue, TORTE);
    const records = fiscalRecordCount(venue);
    const log = vi.fn<Logger>();

    expect(await close(party.tabId, rule, log)).toEqual({ kind: "empty_ended" });

    expect(log.mock.calls).toEqual([
      ["info", "close_of_day.ended", { workingOrderId: party.tabId, kind: "empty_ended" }],
    ]);
    expect(fiscalRecordCount(venue)).toBe(records);
    expect(await statusOf(venue, party.tabId)).toBe("abandoned");
    await freeTable(party.partyId);
    expect(await partyStateOf(party.partyId)).toBe("closed");
  });

  it("issues a full invoice staged for email, queuing its delivery and no receipt", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await chooseFullInvoice(party.tabId);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "email",
            recipient: "customer@example.com",
            personId: venue.operatorId,
          },
        })
        .where(eq(workingOrders.id, party.tabId)),
    );

    const outcome = await close(party.tabId);

    const [sale] = await salesOf(party.tabId);
    expect(outcome).toEqual({ kind: "issued", saleId: sale!.id });
    expect(sale).toMatchObject({
      counterpartyTaxId: "B12345674",
      source: "business_day_close",
      deviceId: null,
    });
    expect(await deliveriesOf(sale!.id)).toEqual([{ medium: "email" }]);
    expect(await jobsOf(sale!.id)).toEqual([]);
  });

  it("issues a full invoice staged for A4, queuing the page and no receipt", async () => {
    const pagePrinterId = randomUUID();
    await inTx(venue, (tx) =>
      insertA4Printer(tx, { id: pagePrinterId, name: "Office", host: pagePrinterId }),
    );
    const party = await seatedWith(venue, "Red wine bottle");
    await chooseFullInvoice(party.tabId);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ invoiceDelivery: { medium: "a4", pagePrinterId, personId: venue.operatorId } })
        .where(eq(workingOrders.id, party.tabId)),
    );

    await close(party.tabId);

    const [sale] = await salesOf(party.tabId);
    expect(sale).toMatchObject({
      counterpartyTaxId: "B12345674",
      source: "business_day_close",
      deviceId: null,
    });
    expect(await deliveriesOf(sale!.id)).toEqual([{ medium: "a4" }]);
    expect(await jobsOf(sale!.id)).toEqual([{ kind: "a4", page: "invoice" }]);
  });

  it("still issues a full invoice staged for an A4 printer switched off since, printing no receipt", async () => {
    await useDepartmentPrinters(venue);
    const pagePrinterId = randomUUID();
    await inTx(venue, (tx) =>
      insertA4Printer(tx, { id: pagePrinterId, name: "Office", host: pagePrinterId }),
    );
    const party = await seatedWith(venue, "Red wine bottle");
    await chooseFullInvoice(party.tabId);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({ invoiceDelivery: { medium: "a4", pagePrinterId, personId: venue.operatorId } })
        .where(eq(workingOrders.id, party.tabId)),
    );
    await inTx(venue, (tx) =>
      tx.update(printers).set({ active: false }).where(eq(printers.id, pagePrinterId)),
    );

    const outcome = await close(party.tabId);

    const [sale] = await salesOf(party.tabId);
    expect(outcome).toEqual({ kind: "issued", saleId: sale!.id });
    expect(sale).toMatchObject({ counterpartyTaxId: "B12345674", source: "business_day_close" });
    expect(await jobsOf(sale!.id)).toEqual([]);
    expect(await deliveryRowsOf(sale!.id)).toEqual([
      { medium: "a4", status: "failed", failureCode: "printer_disabled" },
    ]);
  });

  it("still issues a full invoice staged for an A4 printer that no longer exists, queuing nothing", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await chooseFullInvoice(party.tabId);
    await inTx(venue, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "a4",
            pagePrinterId: randomUUID(),
            personId: venue.operatorId,
          },
        })
        .where(eq(workingOrders.id, party.tabId)),
    );

    const outcome = await close(party.tabId);

    const [sale] = await salesOf(party.tabId);
    expect(outcome).toEqual({ kind: "issued", saleId: sale!.id });
    expect(sale).toMatchObject({ counterpartyTaxId: "B12345674", source: "business_day_close" });
    expect(await deliveryRowsOf(sale!.id)).toEqual([
      { medium: "receipt", status: "failed", failureCode: null },
    ]);
    expect(await jobsOf(sale!.id)).toEqual([]);
  });

  it("issues and settles a €0.00 bill", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await seedGivenAwayLine(venue, party.tabId, 1);
    expect((await serve(venue, party, party.tabId)).status).toBe(200);

    expect(await close(party.tabId)).toMatchObject({ kind: "issued" });

    expect(await salesOf(party.tabId)).toMatchObject([{ total: 0 }]);
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(
      venue.db.all(sql`select closed_at as at from parties where id = ${party.partyId}`),
    ).toEqual([{ at: null }]);
    await finishTable(venue, party);
    const detail = await inTx(venue, (tx) => readOrderDetail(tx, party.tabId, "all", false));
    expect(detail.party?.closedBy).toBe("Anna");
    expect(detail.party?.closedAtDayClose).toBeUndefined();
  });

  it("keeps the original table close when day close settles a later bill", async () => {
    const party = await seatedWith(venue, "Red wine bottle", "Steak", "Croquettes");
    const { tabId, partyId } = party;
    expect((await serve(venue, party, tabId)).status).toBe(200);
    expect((await payInCash(tabId, "65.00")).status).toBe(200);
    await finishTable(venue, party);
    const details = () => inTx(venue, (tx) => readOrderDetail(tx, tabId, "all", false));
    const before = (await details()).party!;
    expect(before.closedBy).toBe("Anna");
    expect(before.tables).toHaveLength(1);
    const reopened = await reopenInPlace(venue, tabId);
    expect(reopened.status, JSON.stringify(reopened.json)).toBe(200);
    const moved = await send(venue.app, venue.cookie, "POST", `/api/bills/${tabId}/move-dishes`, {
      partyId,
      toBillId: null,
      expectedPartyRevision: revisionOf(partyId),
      expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, tabId))],
      lineIds: (await dishesOf(venue, tabId))
        .filter((line) => line.name !== "Red wine bottle")
        .map((line) => line.id),
    });
    expect(moved.status, JSON.stringify(moved.json)).toBe(200);
    const later = moved.json.billId as string;
    const printed = await printReopened(venue, tabId);
    expect(printed.status, JSON.stringify(printed.json)).toBe(200);
    expect((await payInCash(later, "34.00")).status).toBe(200);
    seedUnserved(venue, later, 2);
    await inTx(venue, (tx) => cancelItemForTest(tx, venue.cfg, later, 2));
    expect(collectedAt(venue, later)).toBeNull();
    expect(await close(later)).toMatchObject({ kind: "issued" });
    expect(await statusOf(venue, later)).toBe("settled");
    expect(collectedAt(venue, later)).not.toBeNull();
    expect(collectedAt(venue, later)).not.toBe(before.closedAt);
    const after = (await details()).party!;
    expect(after).toMatchObject({
      closedAt: before.closedAt,
      closedBy: before.closedBy,
      tables: before.tables,
    });
    expect(after.closedAtDayClose).toBeUndefined();
  });

  it("settles a €50 meal once and leaves the extra €10 undecided", async () => {
    const { tabId, partyId } = await seatedWith(
      venue,
      "Red wine bottle",
      "Croquettes",
      "Croquettes",
    );
    const [payment] = await insertPayment(tabId, "received", 6000);
    await basket({ tabId, partyId });
    const edit = () => inTx(venue, (tx) => readBillEditState(tx, tabId));
    const before = await edit();
    const interrupted = new Error("interrupted close");
    await leftAlone({ tabId, partyId }, async () => {
      await expect(
        withTransaction(venue.db, async (tx) => {
          const outcome = await issueBillAtClose(
            tx,
            deps(),
            closeOfDayConfig(venue.cfg),
            tabId,
            rule,
          );
          expect(outcome.kind).toBe("issued");
          throw interrupted;
        }),
      ).rejects.toBe(interrupted);
    });
    expect(await edit()).toEqual(before);
    expect(
      venue.db.all(sql`select applied, held from bill_payments where working_order_id = ${tabId}`),
    ).toEqual([{ applied: 6000, held: 0 }]);

    const jobs = countOf(printJobs);
    const beforeRefunds = countOf(refunds);

    expect(await close(tabId)).toMatchObject({ kind: "issued" });
    expect(await close(tabId)).toEqual({ kind: "not_due" });

    const issued = await salesOf(tabId);
    expect(issued).toMatchObject([{ total: 5000, source: "business_day_close" }]);
    expect(fiscalRecordCount(venue, tabId)).toBe(1);
    const saleId = issued[0]!.id;
    expect(await alertsOf(venue, saleId)).toEqual(["failed"]);
    expect(countOf(printJobs)).toBe(jobs);
    expect(countOf(refunds)).toBe(beforeRefunds);
    expect(await venue.db.$count(saleSettlements, eq(saleSettlements.saleId, saleId))).toBe(1);
    expect(await statusOf(venue, tabId)).toBe("settled");
    await freeTable(partyId);
    expect(await partyStateOf(partyId)).toBe("closed");
    const [order] = await venue.db
      .select({ at: workingOrders.settledAt })
      .from(workingOrders)
      .where(eq(workingOrders.id, tabId));
    expect(businessDayAt(rule.venueClock, new Date(order!.at!))).toBe(
      businessDayAt(rule.venueClock, new Date(rule.dayStartedAt.getTime() - 1)),
    );
    expect(
      venue.db.all(sql`select applied, tip, held, tendered from bill_payments
      where working_order_id = ${tabId}`),
    ).toEqual([{ applied: 5000, tip: 0, held: 1000, tendered: 6000 }]);
    const detail = await inTx(venue, (tx) => readOrderDetail(tx, tabId, "all", false));
    expect(detail.party).toMatchObject({ closedBy: null, closedAtDayClose: true });
    expect.soft(detail.payments).toMatchObject([{ applied: "60.00", tip: "0.00" }]);
    const history = await readPaymentsSince(venue.db, { kind: "all" });
    expect.soft(history.find((row) => row.id === payment!.id)).toMatchObject({
      amount: "60.00",
      tip: "0.00",
    });
    const [actions] = actionsPersonalData(venue.db);
    const build = await venue.db.withWriteLock(() =>
      actions!.part.prepare(venue.db, {
        personId: venue.operatorId,
        language: "en",
        at: new Date(),
        timeZone: "UTC",
      }),
    );
    const [file] = await build();
    expect(JSON.parse(file!.content as string)).toMatchObject({
      billPayments: expect.arrayContaining([
        expect.objectContaining({ amount: "60.00", tip: "0.00" }),
      ]),
    });
  });

  it.each([3000, 0])("issues a bill of %i cents once and settles only its meal", async (total) => {
    let billId: string;
    if (total === 0) {
      ({ billId } = await zeroBillHoldingMoney(venue));
    } else {
      billId = (await seatedWith(venue, "Red wine bottle")).tabId;
      await insertPayment(billId, "received", 3500);
    }
    const jobs = countOf(printJobs);
    const beforeRefunds = countOf(refunds);

    expect(await close(billId)).toMatchObject({ kind: "issued" });
    expect(await close(billId)).toEqual({ kind: "not_due" });

    const issued = await salesOf(billId);
    expect(issued).toMatchObject([{ total, source: "business_day_close" }]);
    expect(fiscalRecordCount(venue, billId)).toBe(1);
    expect(await statusOf(venue, billId)).toBe("settled");
    expect(
      venue.db.all(sql`select applied, held from bill_payments where working_order_id = ${billId}`),
    ).toEqual([{ applied: total, held: total === 0 ? 1500 : 500 }]);
    const saleId = issued[0]!.id;
    expect(await venue.db.$count(saleSettlements, eq(saleSettlements.saleId, saleId))).toBe(1);
    expect(countOf(printJobs)).toBe(jobs);
    expect(countOf(refunds)).toBe(beforeRefunds);
  });

  async function basket(party: Pick<Party, "tabId" | "partyId">) {
    await inTx(venue, (tx) =>
      saveDraft(tx, party.partyId, venue.operatorId, {
        billId: party.tabId,
        draftId: null,
        revision: 0,
        lines: [
          {
            menuItemId: venue.offerFor(TORTE),
            quantity: "1",
            options: [],
            extras: [],
            note: null,
            courseId: null,
            makeAt: null,
          },
        ],
      }),
    );
  }

  it("settles an exactly paid bill and attributes its discarded basket to day close", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await insertPayment(party.tabId, "received", 3000);
    await basket(party);

    const kitchen = countOf(ticketItems);
    expect(await close(party.tabId)).toMatchObject({ kind: "issued" });
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(countOf(ticketItems)).toBe(kitchen);
    expect(await inTx(venue, (tx) => readBillEditState(tx, party.tabId))).toMatchObject({
      editorId: null,
      draftId: null,
    });
    expect(
      venue.db.all(sql`select actor_id, actor_device_id, json_extract(detail, '$.source') as source
        from order_events where kind = 'draft.discarded' and draft_id in
        (select id from order_drafts where bill_id = ${party.tabId} and state = 'discarded')`),
    ).toEqual([{ actor_id: null, actor_device_id: null, source: "business_day_close" }]);
  });

  it("applies the held discount when settling a paid bill with a basket", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const complaint = await inTx(
      venue,
      async (tx) => (await createAdjustmentReason(tx, REASONS.complaint)).id,
    );
    const heldId = await inTx(venue, (tx) =>
      holdDiscount(
        tx,
        {
          reasonId: { complaint } as Record<keyof typeof REASONS, string>,
          staffId: venue.operatorId,
        },
        { workingOrderId: party.tabId },
      ),
    );
    await insertPayment(party.tabId, "received", 2700);
    await basket(party);
    expect(await close(party.tabId)).toMatchObject({ kind: "issued" });
    expect(await statusOf(venue, party.tabId)).toBe("settled");
    expect(await salesOf(party.tabId)).toMatchObject([{ total: 2700 }]);
    expect(venue.db.all(sql`select id from bill_discounts where id = ${heldId}`)).toEqual([]);
    expect(await venue.db.$count(adjustments, eq(adjustments.workingOrderId, party.tabId))).toBe(1);
  });

  it("skips a bill whose payment is pending, and issues it once that payment is received", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await basket(party);
    const edit = () => inTx(venue, (tx) => readBillEditState(tx, party.tabId));
    const before = await edit();
    const [payment] = await insertPayment(party.tabId, "pending", 500);

    await leftAlone(party, () =>
      expect(close(party.tabId)).rejects.toMatchObject({ code: "order.payment_in_flight" }),
    );
    expect(await edit()).toEqual(before);

    await inTx(venue, (tx) =>
      tx
        .update(billPayments)
        .set({ state: "received", receivedAt: new Date().toISOString() })
        .where(eq(billPayments.id, payment!.id)),
    );
    expect(await close(party.tabId)).toMatchObject({ kind: "issued" });
    expect(await salesOf(party.tabId)).toMatchObject([{ total: 3000 }]);
    expect(owedOn(party.tabId)).toBe("25.00");
  });

  it("skips a bill with a refund still pending", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const [payment] = await insertPayment(party.tabId, "received", 500);
    await inTx(venue, (tx) =>
      tx.insert(refunds).values({
        billPaymentId: payment!.id,
        ...billRefundFields(tx, venue.cfg.nodeId, payment!.id),
        submissionId: randomUUID(),
        fingerprint: randomUUID(),
        appliedAmount: 500,
        reason: "error",
        authorizedBy: venue.operatorId,
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: venue.deviceId,
        state: "pending",
      }),
    );

    await leftAlone(party, () =>
      expect(close(party.tabId)).rejects.toMatchObject({ code: "bill.refund_in_progress" }),
    );
  });

  it("lets any other refusal from the payment-in-flight check through", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    inFlightCheck.refusal = new AppError("bill.nothing_outstanding", {
      workingOrderId: party.tabId,
    });
    try {
      await leftAlone(party, () =>
        expect(close(party.tabId)).rejects.toMatchObject({ code: "bill.nothing_outstanding" }),
      );
    } finally {
      inFlightCheck.refusal = undefined;
    }
  });

  describe("a sent Counter order nobody closed", () => {
    it("is issued once and handed over when it is exactly paid", async () => {
      const id = await sentCounterOrder(venue, sendFirst, [TORTE, "Croquettes"]);
      await storeCash(venue, id, "28.00");
      const records = fiscalRecordCount(venue);
      const drawers = await drawerJobs(venue);

      expect(await close(id)).toMatchObject({ kind: "issued" });
      expect(await close(id)).toEqual({ kind: "not_due" });

      expect(filedOf(venue, id)).toMatchObject([{ total: 2800, tendered: 2800 }]);
      expect(fiscalRecordCount(venue)).toBe(records + 1);
      expect(await salesOf(id)).toMatchObject([
        { source: "business_day_close", operatorId: venue.operatorId },
      ]);
      expect(await statusOf(venue, id)).toBe("settled");
      expect(collectedAt(venue, id)).not.toBeNull();
      expect(await drawerJobs(venue)).toBe(drawers);
    });

    async function freeTableBillMovedToCounter(name: string, served = true): Promise<string> {
      const { tabId, partyId } = await seatedWith(venue, name);
      await seedGivenAwayLine(venue, tabId, 1);
      if (served) serveSent(venue, tabId);
      const path = `/api/bills/${tabId}/move`;
      const body = await observedBillActionBody(venue.db, path, {
        to: { counter: { zoneId: sendFirst } },
        partyId,
        expectedPartyRevision: revisionOf(partyId),
        expectedEdits: [await readBillEditState(venue.db, tabId)],
      });
      const moved = await send(venue.app, venue.cookie, "POST", path, body);
      expect(moved.status, JSON.stringify(moved.json)).toBe(200);
      expect(await statusOf(venue, tabId)).toBe("open");
      return tabId;
    }

    it("is issued once at 0.00 when it is a free table bill, its dish served, moved to the Counter", async () => {
      const tabId = await freeTableBillMovedToCounter(TORTE);

      expect(await close(tabId)).toMatchObject({ kind: "issued" });
      expect(await close(tabId)).toEqual({ kind: "not_due" });

      expect(filedOf(venue, tabId)).toMatchObject([{ total: 0, tendered: 0 }]);
      expect(await statusOf(venue, tabId)).toBe("settled");
      expect(collectedAt(venue, tabId)).not.toBeNull();
    });

    it("is issued once at 0.00 when its only dish was served at a table and no station makes it", async () => {
      await inTx(venue, async (tx) => {
        const [item] = await tx
          .select({ productId: menuItems.productId })
          .from(menuItems)
          .where(eq(menuItems.id, venue.offerFor("Small beer")));
        const row = { kind: "product", productId: item!.productId! } as const;
        await setRoutingCell(tx, { row, zoneId: null }, { kind: "no_preparation" });
      });
      const items = countOf(ticketItems);
      const tabId = await freeTableBillMovedToCounter("Small beer");
      expect(countOf(ticketItems)).toBe(items);

      expect(await close(tabId)).toMatchObject({ kind: "issued" });
      expect(await close(tabId)).toEqual({ kind: "not_due" });

      expect(filedOf(venue, tabId)).toMatchObject([{ total: 0, tendered: 0 }]);
      expect(await statusOf(venue, tabId)).toBe("settled");
    });

    it("leaves the Counter's waiting list at 0.00 when it is ended", async () => {
      const id = await sentCounterOrder(venue, sendFirst, [TORTE], { givenAway: [1] });
      const waiting = async () => {
        const list = await send(venue.app, venue.cookie, "GET", "/api/orders/counter-waiting");
        return (list.json as unknown as { id: string }[]).find((order) => order.id === id);
      };
      expect(await waiting()).toMatchObject({ status: "placed", canHandOver: false });

      expect(await close(id)).toEqual({ kind: "empty_ended" });

      expect(await waiting()).toBeUndefined();
    });

    it("is issued and left unpaid while it owes, and waits for a pending card", async () => {
      const partPaid = await sentCounterOrder(venue, sendFirst, [TORTE]);
      await storeCash(venue, partPaid, "17.00");
      const cardWaiting = await sentCounterOrder(venue, sendFirst, [TORTE]);
      await strandedPending(venue, cardWaiting, 1800);

      expect(await close(partPaid)).toMatchObject({ kind: "issued" });
      expect(filedOf(venue, partPaid)).toMatchObject([{ total: 1800 }]);
      expect(leftUnpaid(partPaid)).toEqual([{ amount: 100 }]);
      await expect(close(cardWaiting)).rejects.toMatchObject({ code: "order.payment_in_flight" });
      expect(filedOf(venue, cardWaiting)).toEqual([]);
      expect(leftUnpaid(cardWaiting)).toEqual([]);
      for (const id of [partPaid, cardWaiting]) expect(await statusOf(venue, id)).toBe("placed");
    });

    it("is ended at 0.00 when it took no payment and nothing was served, sent or not, filing nothing", async () => {
      const sent = await sentCounterOrder(venue, sendFirst, [TORTE], { givenAway: [1] });
      const unsent = await heldCounterOrder(venue, sendFirst, [TORTE]);
      await seedGivenAwayLine(venue, unsent, 1);
      const moved = await freeTableBillMovedToCounter(TORTE, false);
      const records = fiscalRecordCount(venue);

      for (const id of [sent, unsent, moved]) {
        expect(await close(id)).toEqual({ kind: "empty_ended" });
        expect(await close(id)).toEqual({ kind: "not_due" });
        expect(filedOf(venue, id)).toEqual([]);
        expect(await statusOf(venue, id)).toBe("abandoned");
      }
      expect(fiscalRecordCount(venue)).toBe(records);
    });
  });

  describe("a bill below its advance", () => {
    /** A table's bill of `dishes` and a Torte, a €10.00 advance paid, the Torte then taken off in the
     * database: the till refuses to leave a bill below its advance. */
    async function belowAdvance(...dishes: string[]) {
      return torteOff(await seatedWith(venue, TORTE, ...dishes));
    }

    async function torteOff(party: Party) {
      await takeCashContribution(venue, party.tabId, "10.00", true);
      const other = await seatedWith(venue, "Small beer");
      venue.db
        .run(sql`update working_order_lines set working_order_id = ${other.tabId}, line_no = 101
        where working_order_id = ${party.tabId} and name = 'Torte'`);
      return party;
    }

    it("issues a bill below its advance at 0.00", async () => {
      const { tabId } = await belowAdvance("Small beer");

      expect(await close(tabId)).toMatchObject({ kind: "issued" });

      expect(filedOf(venue, tabId)).toMatchObject([{ total: 0, tendered: 0 }]);
      expect(await statusOf(venue, tabId)).toBe("settled");
      expect(await close(tabId)).toEqual({ kind: "not_due" });
    });

    it("holds the cash paid beside the advance", async () => {
      const { tabId } = await belowAdvance("Small beer");
      const paymentId = await storeCash(venue, tabId, "2.00");

      expect(await close(tabId)).toMatchObject({ kind: "issued" });

      expect(await statusOf(venue, tabId)).toBe("settled");
      expect(await paymentRows(venue, tabId)).toContainEqual(
        expect.objectContaining({ id: paymentId, applied: 0, held: 200 }),
      );
    });

    it("closes one with no dish left, filing nothing", async () => {
      const { tabId } = await belowAdvance();
      const records = fiscalRecordCount(venue);

      expect(await close(tabId)).toEqual({ kind: "closed_empty" });

      expect(await statusOf(venue, tabId)).toBe("settled");
      expect(fiscalRecordCount(venue)).toBe(records);
    });

    it("issues a Counter order whose only dish was given away", async () => {
      const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
      await takeCashContribution(venue, id, "10.00", true);
      venue.db.run(sql`update working_orders set status = 'open' where id = ${id}`);
      venue.db.run(sql`update working_order_lines set unit_price_gross = 0, line_total = 0
        where working_order_id = ${id}`);
      venue.db.run(sql`update working_orders set status = 'placed' where id = ${id}`);

      expect(await close(id)).toMatchObject({ kind: "issued" });

      expect(filedOf(venue, id)).toMatchObject([{ total: 0, tendered: 0 }]);
      expect(await statusOf(venue, id)).toBe("settled");
    });

    it("closes one whose only dish was on hold, filing nothing", async () => {
      const { tabId } = await torteOff(await seatedHeldWith(venue, TORTE, "Small beer"));

      expect(await close(tabId)).toEqual({ kind: "closed_empty" });

      expect(filedOf(venue, tabId)).toEqual([]);
      expect(await statusOf(venue, tabId)).toBe("settled");
      expect(await overpaidOn(tabId)).toBe(1000);
    });

    it("issues finding 4's bill at 0.00 once its dish on hold is off", async () => {
      // The held dish keeps the bill above its advance.
      const { tabId } = await seatedWithOneHeld(venue, ["Small beer"], "Octopus");
      await takeCashContribution(venue, tabId, "20.00", true);
      const records = fiscalRecordCount(venue);

      expect(await close(tabId)).toMatchObject({ kind: "issued" });

      expect(filedOf(venue, tabId)).toMatchObject([{ total: 0, tendered: 0 }]);
      expect(await statusOf(venue, tabId)).toBe("settled");
      expect(fiscalRecordCount(venue)).toBe(records + 1);
      expect(await overpaidOn(tabId)).toBe(1700);
    });
  });

  it.each([
    ["a paid", "18.00", "issued"],
    ["an unpaid", undefined, "empty_ended"],
  ])("leaves %s order for a later day until its day has passed", async (_, cash, kind) => {
    const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
    if (cash !== undefined) await storeCash(venue, id, cash);
    const wanted = rule.dayStartedAt.toISOString();
    await venue.db.insert(collectionSchedule).values({
      orderId: id,
      wantedAt: wanted,
      countedAt: wanted,
      prepareAt: wanted,
      name: "Guest",
      email: "guest@example.test",
      language: "en",
    });

    expect(await close(id)).toEqual({ kind: "not_due" });

    const before = new Date(rule.dayStartedAt.getTime() - 1).toISOString();
    venue.db.run(sql`update collection_schedule set wanted_at = ${before} where order_id = ${id}`);
    expect(await close(id)).toMatchObject({ kind });
  });

  describe("a dish the kitchen was never given", () => {
    const heldTable = async (...names: string[]) => (await seatedHeldWith(venue, ...names)).tabId;

    const heldCounter = (...names: string[]) => heldCounterOrder(venue, counterZone, names);

    /** A sent Counter order of a Torte, with 10.00 of Croquettes saved to it and not sent. */
    async function counterWithAddition() {
      const id = await sentCounterOrder(venue, sendFirst, [TORTE]);
      await inTx(venue, (tx) =>
        saveCounterAddition(tx, venue, venue.operatorId, id, venue.offerFor("Croquettes")),
      );
      return id;
    }

    /** What each close of the bill says it took off; then any alert of a dish not sent. */
    const dishAlerts = (id: string) =>
      venue.db.all(sql`
        select (select group_concat(value ->> 'name' || ' ' || (value ->> 'quantity'), ', ')
          from json_each(detail, '$.takenOff')) as off
        from order_events where kind = 'bill.closed' and from_order_id = ${id}
        union all select code from incidents
        where code = 'route.dish_not_sent' and params ->> 'workingOrderId' = ${id}`);

    /** What a station or the pass still shows of the bill. */
    const onKitchenScreens = (id: string) =>
      inTx(venue, (tx) =>
        tx
          .select({ id: ticketItems.id })
          .from(ticketItems)
          .innerJoin(workingOrderLines, eq(workingOrderLines.id, ticketItems.workingOrderLineId))
          .innerJoin(workingOrders, eq(workingOrders.id, workingOrderLines.workingOrderId))
          .where(and(eq(workingOrders.id, id), liveKitchenDish())),
      );

    const waitingAtCounter = async (id: string) => {
      const list = await send(venue.app, venue.cookie, "GET", "/api/orders/counter-waiting");
      return (list.json as unknown as { id: string }[]).some((order) => order.id === id);
    };

    const sentToKitchen = () => ({
      fired: venue.db.all(sql`select count(*) as n from ticket_items where fired_at is not null`),
      jobs: venue.db.all(sql`select count(*) as n from print_jobs where sale_id is null`),
    });

    /** A table's bill of a Torte the waiter asked for that waits at the pass. */
    async function torteAtThePass(): Promise<string> {
      const [{ station }] = venue.db.all<{ station: string }>(
        sql`select id as station from kitchen_stations where is_default = 1`,
      ) as [{ station: string }];
      await inTx(venue, (tx) => setStationsWaitForPass(tx, true, [station]));
      try {
        return (await seatedWith(venue, TORTE)).tabId;
      } finally {
        await inTx(venue, (tx) => setStationsWaitForPass(tx, false, [station]));
      }
    }

    it.each<
      [string, () => Promise<string>, string, { total: number; tendered: number }[], number, string]
    >([
      [
        "a table's held course",
        () => heldTable(TORTE, "Croquettes"),
        "28.00",
        [],
        2800,
        "Torte 1.000, Croquettes 1.000",
      ],
      [
        "a Counter order never sent",
        () => heldCounter(TORTE, TORTE),
        "36.00",
        [],
        3600,
        "Torte 2.000",
      ],
      [
        "a dish added to a sent Counter order",
        counterWithAddition,
        "28.00",
        [{ total: 1800, tendered: 1800 }],
        1000,
        "Croquettes 1.000",
      ],
    ])(
      "comes off an exactly paid bill, its money listed, sending nothing: %s",
      async (_, open, paid, filed, overpaid, off) => {
        const id = await open();
        await storeCash(venue, id, paid);
        const records = fiscalRecordCount(venue);
        const kitchen = sentToKitchen();

        expect((await close(id)).kind).toBe(filed.length > 0 ? "issued" : "closed_empty");
        expect(await close(id)).toEqual({ kind: "not_due" });

        expect(filedOf(venue, id)).toMatchObject(filed);
        expect(filedOf(venue, id)).toHaveLength(filed.length);
        expect(await overpaidOn(id)).toBe(overpaid);
        expect(fiscalRecordCount(venue)).toBe(records + filed.length);
        expect(await statusOf(venue, id)).toBe("settled");
        expect(sentToKitchen()).toEqual(kitchen);
        expect(dishAlerts(id)).toEqual([{ off }]);
        expect(await onKitchenScreens(id)).toEqual([]);
        expect(await waitingAtCounter(id)).toBe(false);
      },
    );

    it("closes the table, and takes off only the dish that was not sent", async () => {
      const party = await seatedWithOneHeld(venue, [TORTE], "Croquettes");
      await storeCash(venue, party.tabId, "28.00");
      expect(await onKitchenScreens(party.tabId)).not.toEqual([]);

      expect(await close(party.tabId)).toMatchObject({ kind: "issued" });

      expect(filedOf(venue, party.tabId)).toMatchObject([{ total: 1800, tendered: 1800 }]);
      expect(await overpaidOn(party.tabId)).toBe(1000);
      await freeTable(party.partyId);
      expect(await partyStateOf(party.partyId)).toBe("closed");
      expect(await onKitchenScreens(party.tabId)).toEqual([]);
      expect(dishAlerts(party.tabId)).toEqual([{ off: "Croquettes 1.000" }]);
    });

    it("charges a dish the waiter asked for that the pass has not released, taking nothing off", async () => {
      const id = await torteAtThePass();
      expect(
        venue.db.all(sql`select t.fired_at as fired, t.requested_at is not null as requested
          from ticket_items t join working_order_lines l on l.id = t.working_order_line_id
          where l.working_order_id = ${id}`),
      ).toEqual([{ fired: null, requested: 1 }]);
      await storeCash(venue, id, "18.00");

      expect(await close(id)).toMatchObject({ kind: "issued" });

      expect(filedOf(venue, id)).toMatchObject([{ total: 1800, tendered: 1800 }]);
      expect(dishAlerts(id)).toEqual([{ off: null }]);
    });

    it("comes off without charging a dish left in the basket, which is named too", async () => {
      const party = await seatedWithOneHeld(venue, ["Croquettes"], "Croquettes");
      await storeCash(venue, party.tabId, "20.00");
      await basket(party);

      expect(await close(party.tabId)).toMatchObject({ kind: "issued" });

      expect(filedOf(venue, party.tabId)).toMatchObject([{ total: 1000, tendered: 1000 }]);
      expect(await overpaidOn(party.tabId)).toBe(1000);
      expect(dishAlerts(party.tabId)).toEqual([{ off: "Croquettes 1.000, Torte 1.000" }]);
      expect(await inTx(venue, (tx) => readBillEditState(tx, party.tabId))).toMatchObject({
        draftId: null,
      });
    });

    it.each([
      ["settles a bill its advance covers alone, filing nothing", true],
      ["ends a bill at 0.00 that no advance paid", false],
    ])("%s", async (_, advance) => {
      const id = await heldTable(TORTE, "Croquettes");
      if (advance) await takeCashContribution(venue, id, "18.00", true);
      else await seedGivenAwayLine(venue, id, 1);
      await seedGivenAwayLine(venue, id, 2);
      const records = fiscalRecordCount(venue);
      const kitchen = sentToKitchen();

      expect(await close(id)).toEqual({ kind: advance ? "closed_empty" : "empty_ended" });

      expect(filedOf(venue, id)).toEqual([]);
      expect(fiscalRecordCount(venue)).toBe(records);
      expect(await statusOf(venue, id)).toBe(advance ? "settled" : "abandoned");
      expect(await overpaidOn(id)).toBe(advance ? 1800 : 0);
      expect(sentToKitchen()).toEqual(kitchen);
      expect(dishAlerts(id)).toEqual([{ off: "Torte 1.000, Croquettes 1.000" }]);
    });

    it("takes nothing off a paid bill whose dishes were all sent and marked served", async () => {
      const party = await seatedWith(venue, TORTE);
      const { tabId } = party;
      expect((await serve(venue, party, tabId)).status).toBe(200);
      await storeCash(venue, tabId, "18.00");

      expect(await close(tabId)).toMatchObject({ kind: "issued" });

      expect(dishAlerts(tabId)).toEqual([{ off: null }]);
    });

    it("comes off a paid bill though it has since been taken off sale", async () => {
      const id = await heldCounter(TORTE);
      await storeCash(venue, id, "18.00");
      const sell = (active: boolean) =>
        inTx(venue, (tx) => tx.update(products).set({ active }).where(eq(products.name, TORTE)));
      await sell(false);
      try {
        expect(await close(id)).toEqual({ kind: "closed_empty" });
      } finally {
        await sell(true);
      }

      expect(filedOf(venue, id)).toEqual([]);
      expect(await overpaidOn(id)).toBe(1800);
    });

    it("names a dish at the pass as its order line saved it when the product has since been renamed", async () => {
      const id = await torteAtThePass();
      await storeCash(venue, id, "10.00");
      const rename = (from: string, to: string) =>
        inTx(venue, (tx) =>
          tx.update(products).set({ name: to }).where(eq(products.name, from)).returning(),
        );
      expect(await rename(TORTE, "Chocolate cake")).toHaveLength(1);
      try {
        expect(await close(id)).toMatchObject({ kind: "issued" });
      } finally {
        await rename("Chocolate cake", TORTE);
      }

      const filed = await inTx(venue, (tx) =>
        tx
          .select({ name: saleLines.name })
          .from(saleLines)
          .innerJoin(sales, eq(sales.id, saleLines.saleId))
          .where(eq(sales.workingOrderId, id)),
      );
      expect(filed).toEqual([{ name: TORTE }]);
      expect(dishAlerts(id)).toEqual([{ off: null }]);
    });

    it("keeps the receipt when the database refuses the alert", async () => {
      const id = await counterWithAddition();
      await storeCash(venue, id, "28.00");
      const records = fiscalRecordCount(venue);
      const log = vi.fn<Logger>();
      // With the night's alert handled, this close raises a new one.
      venue.db.run(sql`update incidents set acknowledged_at = detected_at
        where code = 'bill.closed_at_day_end' and acknowledged_at is null`);
      venue.db.run(sql`create trigger refuse_alert before insert on incidents
        when new.code = 'bill.closed_at_day_end' begin select raise(abort, 'alert refused'); end`);
      try {
        expect(await close(id, rule, log)).toMatchObject({ kind: "issued" });
      } finally {
        venue.db.run(sql`drop trigger refuse_alert`);
      }

      expect(dishAlerts(id)).toEqual([{ off: "Croquettes 1.000" }]);
      expect(log).toHaveBeenCalledWith(
        "error",
        "bill.closed_at_day_end",
        expect.objectContaining({
          workingOrderId: id,
          error: expect.stringContaining("alert refused"),
        }),
      );
      expect(filedOf(venue, id)).toMatchObject([{ total: 1800, tendered: 1800 }]);
      expect(fiscalRecordCount(venue)).toBe(records + 1);
      expect(await statusOf(venue, id)).toBe("settled");
    });

    it.each([
      ["a table that owes", heldTable, "17.00", false, 0, 1700],
      ["an overpaid table", heldTable, "19.00", false, 0, 1900],
      ["a table at 0.00", heldTable, null, true, 0, 0],
      ["a table at 0.00 holding money", heldTable, "5.00", true, 0, 500],
      ["an unsent Counter order that owes", heldCounter, "17.00", false, 0, 1700],
      ["an overpaid unsent Counter order", heldCounter, "19.00", false, 0, 1900],
      ["an unsent Counter order at 0.00 holding money", heldCounter, "5.00", true, 0, 500],
      ["a sent Counter order that owes", counterWithAddition, "27.00", false, 1800, 900],
      ["an overpaid sent Counter order", counterWithAddition, "29.00", false, 1800, 1100],
    ])("comes off %s, which closes", async (_, open, paid, givenAway, total, overpaid) => {
      const id = await open(TORTE);
      if (givenAway) await seedGivenAwayLine(venue, id, 1);
      if (paid !== null) await storeCash(venue, id, paid);

      expect((await close(id)).kind).toBe(
        total > 0 ? "issued" : paid === null ? "empty_ended" : "closed_empty",
      );

      expect(filedOf(venue, id).map((sale) => sale.total)).toEqual(total > 0 ? [total] : []);
      expect(await overpaidOn(id)).toBe(overpaid);
      expect(dishAlerts(id)).toEqual([{ off: `${total > 0 ? "Croquettes" : TORTE} 1.000` }]);
      expect(await statusOf(venue, id)).toBe(paid === null ? "abandoned" : "settled");
    });
  });

  it("cancels an unpaid Counter order, filing nothing", async () => {
    const id = randomUUID();
    const orderDeps = { db: venue.db, backend: venue.backend, clock: venue.clock };
    await parkOrder(orderDeps, venue.cfg, {
      id,
      lines: [{ menuItemId: venue.offerFor(TORTE), quantity: "1" }],
      zoneId: counterZone,
      operatorId: venue.operatorId,
    });
    await placeOrder(
      { ...orderDeps, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
    const records = fiscalRecordCount(venue);

    expect(await close(id)).toEqual({ kind: "empty_ended" });

    expect(await salesOf(id)).toEqual([]);
    expect(fiscalRecordCount(venue)).toBe(records);
    expect(leftUnpaid(id)).toEqual([]);
    expect(await statusOf(venue, id)).toBe("abandoned");
  });

  describe("leaves alone, writing nothing", () => {
    it("a bill already printed", async () => {
      const party = await seatedWith(venue, "Red wine bottle");
      const printed = await printTheBill(party);
      const records = fiscalRecordCount(venue);
      const jobs = countOf(printJobs);
      const revision = revisionOf(party.partyId);

      expect(await close(party.tabId)).toEqual({ kind: "not_due" });

      expect(await salesOf(party.tabId)).toMatchObject([{ id: printed.saleId, source: "device" }]);
      expect(fiscalRecordCount(venue)).toBe(records);
      expect(revisionOf(party.partyId)).toBe(revision);
      expect(countOf(printJobs)).toBe(jobs);
    });

    it("a bill opened after the day began", async () => {
      const party = await seatedWith(venue, "Red wine bottle");
      const startedEarlier = { ...rule, dayStartedAt: new Date(Date.now() - 60_000) };

      expect(await leftAlone(party, () => close(party.tabId, startedEarlier))).toEqual({
        kind: "not_due",
      });
    });

    it("a bill counted as opened after the day began, whatever its stored time", async () => {
      const party = await seatedWith(venue, "Red wine bottle");
      trustOpeningAt(party.tabId, new Date(rule.dayStartedAt.getTime() + 1));

      expect(await leftAlone(party, () => close(party.tabId))).toEqual({
        kind: "not_due",
      });
    });

    it("a bill opened while the time was unconfirmed and not yet given a trusted opening time", async () => {
      const party = await seatedWith(venue, "Red wine bottle");
      venue.db.run(
        sql`update working_orders set trusted_opened_at = null where id = ${party.tabId}`,
      );

      expect(await leftAlone(party, () => close(party.tabId))).toEqual({
        kind: "not_due",
      });
    });

    it("a bill a restore left for staff", async () => {
      const party = await seatedWith(venue, "Red wine bottle");
      await inTx(venue, (tx) =>
        tx
          .update(workingOrders)
          .set({ beforeRestore: true })
          .where(eq(workingOrders.id, party.tabId)),
      );

      expect(await leftAlone(party, () => close(party.tabId))).toEqual({ kind: "not_due" });
    });
  });

  describe("a bill opened by another node", () => {
    async function seatedOnAnotherNode() {
      const party = await seatedWith(venue, "Red wine bottle");
      const other = await seedNode(venue.db);
      await inTx(venue, (tx) =>
        tx.update(workingOrders).set({ nodeId: other }).where(eq(workingOrders.id, party.tabId)),
      );
      return party;
    }

    it("is issued on this node's series", async () => {
      const party = await seatedOnAnotherNode();

      const outcome = await close(party.tabId);

      const issued = await salesOf(party.tabId);
      expect(issued).toHaveLength(1);
      expect(outcome).toEqual({ kind: "issued", saleId: issued[0]!.id });
      expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
      expect(
        venue.db.all(sql`select sales.node_id as saleNode, invoice_series.node_id as seriesNode
          from sales join invoice_series on invoice_series.id = sales.series_id
          where sales.id = ${issued[0]!.id}`),
      ).toEqual([{ saleNode: venue.cfg.nodeId, seriesNode: venue.cfg.nodeId }]);
    });

    it("an emergency switch left for staff is left alone", async () => {
      const party = await seatedOnAnotherNode();
      await inTx(venue, (tx) =>
        tx
          .update(workingOrders)
          .set({ beforeRestore: true })
          .where(eq(workingOrders.id, party.tabId)),
      );

      expect(await leftAlone(party, () => close(party.tabId))).toEqual({ kind: "not_due" });
    });
  });

  it("issues a bill opened before a later series retirement when no restore left it for staff", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    const [retired] = await inTx(venue, (tx) =>
      tx
        .insert(invoiceSeries)
        .values({
          nodeId: venue.cfg.nodeId,
          code: `OLD-${randomUUID().slice(0, 8)}`,
          retiredAt: new Date(Date.now() + 1000),
        })
        .returning({ id: invoiceSeries.id }),
    );
    try {
      expect(await close(party.tabId)).toMatchObject({ kind: "issued" });
    } finally {
      await inTx(venue, (tx) => tx.delete(invoiceSeries).where(eq(invoiceSeries.id, retired!.id)));
    }
  });

  it("called twice, issues one sale and one record", async () => {
    const party = await seatedWith(venue, "Red wine bottle");

    await close(party.tabId);
    await close(party.tabId);

    expect(await salesOf(party.tabId)).toHaveLength(1);
    expect(fiscalRecordCount(venue, party.tabId)).toBe(1);
  });

  it("refuses a full invoice once the venue's address is removed, rolling everything back", async () => {
    const party = await seatedWith(venue, "Red wine bottle");
    await chooseFullInvoice(party.tabId);
    await inTx(venue, (tx) => tx.update(taxpayer).set({ taxpayerDomicile: null }));
    try {
      await leftAlone(party, () =>
        expect(close(party.tabId)).rejects.toMatchObject({
          code: "fiscal.taxpayer_domicile_missing",
        }),
      );
    } finally {
      await inTx(venue, (tx) =>
        tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" }),
      );
    }
  });
});
