import { setTipsForTest } from "./testing/payment-settings.js";
import { readBillTenderLines } from "./receipt-payments.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedDevice, seedPerson, seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { abandonHeldOrder } from "./testing/order-writer-fixture.js";
import { updateHeldOrder, setOrderInvoiceChoice } from "./testing/order-writer-fixture.js";
import { randomUUID } from "node:crypto";
import { setImmediate as yieldTurn } from "node:timers/promises";
import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { mountTillApi } from "./till-api.js";
import { SESSION_COOKIE } from "./till-session.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  billAdvances,
  deviceProfiles,
  devices,
  refunds,
  billPayments,
  BILL_PAYMENT_CHANGE_REFUSAL,
  captureError,
  personStaffRoles,
  printJobs,
  saleSettlements,
  sales,
  invoiceSeries,
  invoiceDeliveries,
  printers,
  tenders,
  taxpayer,
  triggerRaised,
  withTransaction,
  workingOrderLines,
  workingOrders,
  settings,
  nextInvoiceNumberOf,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import { assignMenuToVenue, createMenu, createCategory, createProduct } from "@waitron/menu";
import { verifactuIdentities, verifactuRecords, VerifactuBackend } from "@waitron/fiscal-verifactu";
import { ensureFixtureJobRole, seedNode, seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { hashPassword, hashPin, loginWithPin, persons } from "@waitron/identity";
import {
  insertCapturedPayment,
  recordRefund,
  payments,
  SimulatorPaymentProvider,
} from "@waitron/payments";
import { createPrinter, MAX_DELIVERY_ATTEMPTS, resendPrintJob } from "@waitron/printing";
import {
  confirmReceiptHandover,
  enqueueOriginalReceipt,
  printerLookup,
  readOriginalReceiptPrint,
  resolveInvoicePrinter,
} from "./receipt-print.js";
import { readInvoiceDeliveryState } from "./invoice-delivery-status.js";
import { receiptPrinterLookup, usedReceiptLookup } from "./staged-invoice-printer.js";
import { departments } from "@waitron/venue-service";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import {
  decimal,
  deviceOrigin,
  workingOrderId as brandWorkingOrderId,
  nodeId as brandNodeId,
  saleId as brandSaleId,
  seriesId as brandSeriesId,
} from "@waitron/shared";
import {
  completeBillPayment,
  failBillPayment,
  issueIfFullyPaid,
} from "./bill-payment-settlement.js";
import { readBillBalance } from "./bill-balance.js";
import { readPaymentsByBill } from "./bill-payment-rows.js";
import {
  billRefundFields,
  takeBillPayment,
  takeReaderBillPayment,
  type BillPaymentRequest,
} from "./testing/bill-payment-fixture.js";
import { deploymentEnvironment } from "./config.js";
import { ALL_MODULES } from "./modules.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { readReceiptIssuer } from "./receipt-issuer.js";
import { createTable } from "./testing/live-table.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { readDeviceProfileId } from "./document-printer-offers.js";
import { decodeTicket, opensDrawer } from "./testing/decode-ticket.js";
import { descendingIds, mockRowIdOrder } from "./testing/descending-ids.js";
import { offerProducts, type ZoneOffers } from "./testing/zone-offers.js";
import type { DeviceRequestConfig } from "./trading-context.js";
import { readSettledTicket, printSaleReceipt, reprintSale } from "./till-sale.js";
import { creditWholeInvoice, readOrderInvoice } from "./cancel-credit.js";
import "./errors.js";
import { openPartyTab, splitPartyBill } from "./testing/serve-line.js";
import { writeGroupedLines } from "./testing/grouped-counter-order.js";
import { cancelLine } from "./testing/cancel-line.js";
import { deviceRequestCfg, openTillSession } from "./testing/session-device.js";

// Synchronous work runs from case to case; let the venue watchdog tick between them.
afterEach(() => yieldTurn());

const LOCALE = "es-ES";
const OPERATOR = "cccccccc-0000-4000-8000-000000000001";

const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
  setup: async (db) => {
    await seedPerson(db, { id: OPERATOR, displayName: "Operator" });
    venue = await provision(db);
  },
});

let backend: FiscalBackend;
let clock: TrustedClock;

interface Venue {
  cfg: DeviceRequestConfig;
  /** OPERATOR's open session on the venue's device, which a bill payment is taken under. */
  operator: { personId: string; sessionId: string };
  offers: ZoneOffers;
  productIds: Map<string, string>;
}
let venue: Venue;

const MENU: { name: string; customer: string; kitchen: string; price: string }[] = [
  { name: "Steak", customer: "Chuletón a la brasa", kitchen: "STEAK", price: "25.00" },
  { name: "Cake", customer: "Tarta de queso", kitchen: "CAKE", price: "18.00" },
  { name: "Beer", customer: "Caña de cerveza", kitchen: "BEER", price: "3.00" },
];

async function provision(db: typeof suite.db): Promise<Venue> {
  clock = {
    now: () => {
      const instant = new Date();
      return {
        instant,
        offsetMinutes: -instant.getTimezoneOffset(),
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      };
    },
    anchor: () => {
      throw new Error("bill-payments.test: anchor() is not used");
    },
    currentAnchor: () => null,
  };
  backend = new VerifactuBackend({
    clock,
    db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
  const provisioned = await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: "62000001M",
        legalName: "Pagos SL",
        taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid",
        name: "Dining room",
        fiscalTerritory: "ES-common",
        invoiceLocales: [LOCALE],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "05:00",
        seriesCode: "A",
        correctiveSeriesCode: "R",
        admin: {
          displayName: "Administrator",
          pinHash: hashPin("1234"),
          passwordHash: hashPassword("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db, modules: ALL_MODULES },
  );
  const cfg = await deviceRequestCfg(db, {
    nodeId: brandNodeId(provisioned.nodeId),
    seriesId: brandSeriesId(provisioned.seriesIds[0]!),
    locale: LOCALE,
    invoiceLocales: [LOCALE],
    simplifiedInvoiceLimit: null,
  });
  const rows = await db.select().from(departments);
  for (const department of rows)
    await seedDepartmentReceipt(db, department.id, { operationDescription: "Restaurant" });
  const operator = {
    personId: OPERATOR,
    sessionId: await openTillSession(db, { deviceId: cfg.origin.deviceId, personId: OPERATOR }),
  };
  return withTransaction(db, async (tx) => {
    const [admin] = await tx
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    await tx
      .insert(personStaffRoles)
      .values({ personId: admin!.id, staffRoleId: await ensureFixtureJobRole(tx) });
    const cat = await createMenu(tx, { name: `Bill payments menu ${provisioned.nodeId}` });
    const dishes = await createCategory(tx, { name: "Dishes" });
    const productIds = new Map<string, string>();
    for (const item of MENU) {
      const product = await createProduct(tx, {
        categoryId: dishes.id,
        name: item.name,
        customerName: { es: item.customer },
        kitchenName: item.kitchen,
        pricingUnit: "each",
        unitPrice: item.price,
      });
      productIds.set(item.name, product.id);
    }
    await assignMenuToVenue(tx, cat.id);
    const printer = await createPrinter(tx, {
      name: "Receipts",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
    });
    await tx.run(
      sql`update devices set receipt_printer_id = ${printer.id}, payment_slip_printer_id = ${printer.id}`,
    );
    return {
      cfg,
      operator,
      offers: await offerProducts(tx, { zone: "tables" }),
      productIds,
    };
  });
}

const inTx = <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> => withTransaction(suite.db, fn);

/** Makes `pagePrinterId` the only invoice printer on the till's profile, as its default. */
async function tillInvoicePrinter(tx: Transaction, pagePrinterId: string): Promise<void> {
  await unlistInvoicePrinters(tx);
  await listInvoicePrinter(tx, {
    profileId: await tillProfileId(tx),
    pagePrinterId,
    isDefault: true,
  });
}

async function tillProfileId(tx: Transaction): Promise<string> {
  return (await readDeviceProfileId(tx, venue.cfg.origin.deviceId))!;
}

/** Empties the till profile's invoice printer list. */
async function unlistInvoicePrinters(tx: Transaction): Promise<void> {
  await tx
    .update(deviceProfiles)
    .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` })
    .where(eq(deviceProfiles.id, await tillProfileId(tx)));
}
const fiscal = () => ({ db: suite.db, backend, clock });

function offer(name: string): string {
  return venue.offers.offerFor(venue.productIds.get(name)!);
}

async function freshTable(): Promise<string> {
  return inTx(async (tx) => {
    const table = await createTable(tx, {
      label: `M-${randomUUID().slice(0, 8)}`,
      zoneId: venue.offers.zoneId,
    });
    return table.id;
  });
}

async function freshTableIn(tx: Transaction): Promise<string> {
  const table = await createTable(tx, {
    label: `M-${randomUUID().slice(0, 8)}`,
    zoneId: venue.offers.zoneId,
  });
  return table.id;
}

async function tabWith(...names: string[]): Promise<string> {
  const tableId = await freshTable();
  return inTx(async (tx) => {
    const { tabId } = await openPartyTab(tx, venue.cfg, {
      tableId,
      lines: names.map((name) => ({ menuItemId: offer(name), quantity: "1" })),
    });
    return tabId;
  });
}

function cash(amount: string, over: Partial<BillPaymentRequest> = {}): BillPaymentRequest {
  return {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method: "cash",
    tendered: amount,
    applied: amount,
    tip: "0.00",
    ...over,
  };
}

function take(billId: string, request: BillPaymentRequest) {
  return takeBillPayment(
    { ...fiscal(), admission: testTradingAdmission() },
    venue.cfg,
    billId,
    request,
    venue.operator,
  );
}

/** Two hand-keyed card payments that settle the bill, each asking for its slip. */
async function cardsWithSlips(
  billId: string,
  cfg: typeof venue.cfg,
  order: readonly { applied: string; tip: string }[],
  printCardSlip = true,
) {
  await setTipsForTest(suite.db, true);
  for (const { applied, tip } of order) {
    const paid = await takeBillPayment(
      { ...fiscal(), admission: testTradingAdmission() },
      cfg,
      billId,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: applied,
        method: "card",
        entry: "manual",
        applied,
        addedTip: tip,
        tip,
        printCardSlip,
      },
      venue.operator,
    );
    expect(paid).not.toHaveProperty("slipPrintFailed");
  }
}

async function slipsSince(before: readonly { id: string }[]) {
  // In the order they were written: `rowid`, as `print_jobs` has no sequence of its own.
  const jobs = await inTx((tx) =>
    tx
      .select({ id: printJobs.id, payload: printJobs.payload })
      .from(printJobs)
      .orderBy(sql`rowid`),
  );
  return jobs
    .filter((job) => !before.some((old) => old.id === job.id))
    .map((job) => decodeTicket(job.payload))
    .filter((text) => text.includes(receiptLabelsFor("es-ES").paymentHeading));
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  const error = await captureError(() => promise);
  return (error as { code?: string }).code;
}

async function statusOf(billId: string): Promise<string> {
  const [row] = await inTx((tx) =>
    tx
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row!.status;
}

/** A bill payment written directly, in the state a card on a reader leaves it (plan Part 3). */
async function insertPayment(
  billId: string,
  values: Partial<typeof billPayments.$inferInsert>,
): Promise<string> {
  const [row] = await inTx((tx) =>
    tx
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: "f",
        kind: "contribution",
        method: "card",
        applied: 1000,
        state: "pending",
        requestedBy: OPERATOR,
        source: venue.cfg.origin.source,
        deviceId: venue.cfg.origin.deviceId,
        ...values,
      })
      .returning({ id: billPayments.id }),
  );
  return row!.id;
}

async function withDepartmentContact(
  receipt: Record<string, unknown>,
  body: () => Promise<void>,
): Promise<void> {
  const written = { operationDescription: "Restaurant", ...receipt };
  const original = await inTx((tx) => tx.select().from(departments));
  try {
    await inTx(async (tx) => {
      const rows = await tx.select({ id: departments.id }).from(departments);
      for (const { id } of rows) {
        await seedDepartmentReceipt(tx, id, written);
      }
    });
    await body();
  } finally {
    await inTx(async (tx) => {
      await tx.update(departments).set({
        receiptText: null,
        receiptLogoImageId: null,
        receiptLogoRasters: null,
        receiptUpdatedAt: null,
      });
      for (const row of original)
        await tx.update(departments).set(row).where(eq(departments.id, row.id));
    });
  }
}

describe("invoice selection before reserving new bill money", () => {
  async function snapshot(billId: string) {
    return inTx(async (tx) => ({
      order: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      billPayments: await tx
        .select()
        .from(billPayments)
        .where(eq(billPayments.workingOrderId, billId)),
      providerPayments: await tx.select().from(payments).where(eq(payments.workingOrderId, billId)),
      series: await tx.select(seriesWithNextNumber).from(invoiceSeries),
      jobs: await tx.select().from(printJobs),
    }));
  }

  async function pay(
    billId: string,
    cfg: DeviceRequestConfig,
    method: "cash" | "manual" | "reader",
    amount = "1.00",
    over: Partial<BillPaymentRequest> = {},
  ) {
    const req = cash(amount, {
      method: method === "cash" ? "cash" : "card",
      tendered: method === "cash" ? amount : undefined,
      ...over,
    });
    if (method === "reader") {
      return takeReaderBillPayment(
        {
          admission: testTradingAdmission(),
          ...fiscal(),
          provider: new SimulatorPaymentProvider(suite.db),
        },
        cfg,
        billId,
        req,
        venue.operator,
      );
    }
    return takeBillPayment(
      { ...fiscal(), admission: testTradingAdmission() },
      cfg,
      billId,
      req,
      venue.operator,
    );
  }

  it.each(["cash", "manual", "reader"] as const)(
    "takes a %s payment for a bill another box opened, filing it on this box's series and SIF",
    async (method) => {
      const billId = await tabWith("Beer");
      await inTx(async (tx) => {
        const nodeId = await seedNode(tx);
        await tx.update(workingOrders).set({ nodeId }).where(eq(workingOrders.id, billId));
      });
      const result = await pay(billId, venue.cfg, method, "3.00");
      expect(result.payment).toMatchObject({ state: "received", applied: "3.00" });
      expect(await statusOf(billId)).toBe("settled");
      const filed = await inTx(async (tx) => {
        const saleRows = await tx
          .select({ id: sales.id, nodeId: sales.nodeId, seriesNode: invoiceSeries.nodeId })
          .from(sales)
          .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
          .where(eq(sales.workingOrderId, billId));
        const records = await tx
          .select({ nodeId: verifactuRecords.nodeId, sifNode: verifactuIdentities.nodeId })
          .from(verifactuRecords)
          .innerJoin(verifactuIdentities, eq(verifactuIdentities.id, verifactuRecords.sifId))
          .where(eq(verifactuRecords.saleId, saleRows[0]?.id ?? ""));
        return { saleRows, records };
      });
      const here = venue.cfg.nodeId;
      expect(filed.saleRows).toEqual([{ id: expect.any(String), nodeId: here, seriesNode: here }]);
      expect(filed.records).toEqual([{ nodeId: here, sifNode: here }]);
    },
  );

  // An advance is never more than what its bill still owes, so the bill's own ceiling bounds its
  // ticket too.
  const OWN_RECEIPT = [
    ...(["cash", "manual", "reader"] as const).map((method) => [method, false] as const),
    ...(["cash", "manual", "reader"] as const).map((method) => [method, true] as const),
  ];

  it.each(OWN_RECEIPT)(
    "accepts a %s reservation (own receipt: %s) for this node's F2 bill at the ceiling",
    async (method, ownReceipt) => {
      const billId = await tabWith("Beer");
      const result = await pay(
        billId,
        { ...venue.cfg, simplifiedInvoiceLimit: decimal("3.00") },
        method,
        "1.00",
        { ownReceipt },
      );
      expect(result.payment).toMatchObject({ state: "received", applied: "1.00" });
      expect(result.invoice).toBeUndefined();
      expect(await statusOf(billId)).toBe("open");
      const saved = await snapshot(billId);
      expect(saved.billPayments).toHaveLength(1);
      expect(saved.billPayments[0]).toMatchObject({ applied: 100, state: "received" });
      expect(saved.providerPayments).toHaveLength(method === "cash" ? 0 : 1);
      const advances = await inTx((tx) =>
        tx.select().from(billAdvances).where(eq(billAdvances.workingOrderId, billId)),
      );
      expect(advances).toHaveLength(ownReceipt ? 1 : 0);
    },
  );

  it.each(OWN_RECEIPT)(
    "retains the F2 ceiling before a %s reservation (own receipt: %s)",
    async (method, ownReceipt) => {
      const billId = await tabWith("Beer");
      const before = await snapshot(billId);
      const error = await captureError(() =>
        pay(billId, { ...venue.cfg, simplifiedInvoiceLimit: decimal("2.00") }, method, "1.00", {
          ownReceipt,
        }),
      );
      expect(error).toMatchObject({ code: "sale.total_exceeds_simplified_limit" });
      expect(await snapshot(billId)).toEqual(before);
    },
  );

  it.each(["cash", "manual", "reader"] as const)(
    "accepts a saved F1 before a %s reservation above the F2 ceiling",
    async (method) => {
      const billId = await tabWith("Beer");
      await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      const result = await pay(
        billId,
        { ...venue.cfg, simplifiedInvoiceLimit: decimal("2.00") },
        method,
      );
      expect(result.payment).toMatchObject({ state: "received", applied: "1.00" });
      expect(result.invoice).toBeUndefined();
      const saved = await snapshot(billId);
      expect(saved.order[0]).toMatchObject({
        status: "open",
        invoiceType: "F1",
        recipientTaxId: "B12345674",
      });
      expect(saved.billPayments).toHaveLength(1);
      expect(saved.billPayments[0]).toMatchObject({ state: "received", applied: 100 });
      expect(saved.providerPayments).toHaveLength(method === "cash" ? 0 : 1);
    },
  );
});

describe("the writers with no route of their own", () => {
  it("refuses splitting off the last dish of a bill with applied money", async () => {
    const billId = await tabWith("Steak");
    await take(billId, cash("20.00"));

    await expect(
      inTx((tx) => splitPartyBill(tx, venue.cfg, billId, [{ lineNo: 1 }])),
    ).rejects.toMatchObject({
      code: "bill.received_exceeds_total",
      params: { workingOrderId: billId, excess: "20.00" },
    });
    expect(await inTx((tx) => readBillBalance(tx, billId))).toMatchObject({ total: "25.00" });
  });

  it("the balance counts a pending card’s reservation against what is owed", async () => {
    const billId = await tabWith("Steak", "Cake");
    await insertPayment(billId, { applied: 5000 });

    expect(await inTx((tx) => readBillBalance(tx, billId))).toMatchObject({
      total: "43.00",
      received: "0.00",
      reserved: "50.00",
      outstanding: "-7.00",
    });
  });

  it("cutting part of a grouped line leaves the excess on the open bill", async () => {
    const billId = await inTx(async (tx) => {
      const { tabId } = await openPartyTab(tx, venue.cfg, { tableId: await freshTableIn(tx) });
      await writeGroupedLines(tx, venue.cfg, tabId, [{ menuItemId: offer("Beer"), quantity: "3" }]);
      return tabId;
    });
    await take(billId, cash("6.00"));
    const quantities = () =>
      inTx((tx) =>
        tx
          .select({ quantity: workingOrderLines.quantity })
          .from(workingOrderLines)
          .where(eq(workingOrderLines.workingOrderId, billId)),
      );

    await inTx((tx) => cancelLine(tx, venue.cfg, billId, 1, "2"));
    expect(await quantities()).toEqual([{ quantity: 1000 }]);
    expect(await inTx((tx) => readBillBalance(tx, billId))).toMatchObject({
      status: "open",
      total: "3.00",
      overpaid: "3.00",
    });
  });

  it("refuses a void while a card payment of part of the bill is pending, before the invariant", async () => {
    const billId = await tabWith("Steak", "Cake");
    await insertPayment(billId, { applied: 2000 });

    const error = await captureError(() => inTx((tx) => cancelLine(tx, venue.cfg, billId, 1)));

    expect(error).toMatchObject({ code: "order.payment_in_flight" });
  });

  it.each([false, true])("saving a cheaper held order (advance: %s)", async (ownReceipt) => {
    const billId = await tabWith("Steak", "Cake", "Beer");
    await take(billId, cash("25.00", { ownReceipt }));
    const lines = await inTx((tx) =>
      tx
        .select({ id: workingOrderLines.id, lineNo: workingOrderLines.lineNo })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, billId))
        .orderBy(workingOrderLines.lineNo),
    );
    const [order] = await inTx((tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, billId)),
    );
    const keep = (lineNo: number, name: string) => ({
      workingOrderLineId: lines[lineNo - 1]!.id,
      menuItemId: offer(name),
      quantity: "1",
    });

    const save = () =>
      updateHeldOrder({ admission: testTradingAdmission(), db: suite.db }, venue.cfg, billId, {
        lines: [keep(2, "Cake"), keep(3, "Beer")],
        revision: order!.revision,
      });

    if (ownReceipt) {
      await expect(save()).rejects.toMatchObject({
        code: "bill.below_advances",
        params: { workingOrderId: billId, advances: "25.00", excess: "4.00" },
      });
      expect(await inTx((tx) => readBillBalance(tx, billId))).toMatchObject({
        status: "open",
        total: "46.00",
        outstanding: "21.00",
      });
      return;
    }
    expect(await save()).toBe(order!.revision + 1);
    expect(await inTx((tx) => readBillBalance(tx, billId))).toMatchObject({
      status: "open",
      total: "21.00",
      overpaid: "4.00",
    });
  });
});

describe("a bill holding money", () => {
  it("can be abandoned once every payment on it is refunded in full, tip included", async () => {
    const billId = await tabWith("Steak");
    const paid = await take(billId, cash("10.00"));
    await inTx((tx) =>
      tx.insert(refunds).values({
        billPaymentId: paid.payment.id,
        ...billRefundFields(tx, venue.cfg.nodeId, paid.payment.id),
        submissionId: randomUUID(),
        fingerprint: "f",
        appliedAmount: 1000,
        reason: "error",
        authorizedBy: OPERATOR,
        requestedBy: OPERATOR,
        source: venue.cfg.origin.source,
        deviceId: venue.cfg.origin.deviceId,
        state: "completed",
        completedAt: new Date().toISOString(),
      }),
    );

    expect(await inTx((tx) => readBillBalance(tx, billId))).toMatchObject({
      received: "0.00",
      outstanding: "25.00",
    });
    await abandonHeldOrder({ db: suite.db }, venue.cfg, billId);
    expect(await statusOf(billId)).toBe("abandoned");
  });

  it("answers working_order.not_open, not its money, when discarding a bill already closed", async () => {
    const billId = await tabWith("Steak");
    await take(billId, cash("10.00"));
    await inTx((tx) =>
      tx
        .update(workingOrders)
        .set({ status: "settled", settledAt: new Date().toISOString() })
        .where(eq(workingOrders.id, billId)),
    );

    expect(await codeOf(abandonHeldOrder({ db: suite.db }, venue.cfg, billId))).toBe(
      "working_order.not_open",
    );
    expect(await statusOf(billId)).toBe("settled");
  });
});

describe("settling a card payment of part of the bill", () => {
  it("refuses completing a payment that is no longer pending, and failing one received", async () => {
    const billId = await tabWith("Steak", "Cake");
    const failed = await insertPayment(billId, {
      state: "failed",
      failedAt: "2026-09-27T10:00:00Z",
    });
    const received = await insertPayment(billId, {
      state: "received",
      receivedAt: "2026-09-27T10:00:00Z",
    });

    const completing = await captureError(() =>
      inTx((tx) =>
        completeBillPayment(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          failed,
          new Date(),
        ),
      ),
    );
    const failing = await captureError(() =>
      inTx((tx) =>
        failBillPayment(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          received,
          new Date(),
        ),
      ),
    );

    expect(triggerRaised(completing, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
    expect(triggerRaised(failing, BILL_PAYMENT_CHANGE_REFUSAL)).toBe(true);
  });
});

describe("the guests a manager's confirmation stores", () => {
  it("stores the party's count read when the manager confirms the card, as payments-api's attest does", async () => {
    const billId = await tabWith("Beer");
    suite.db.run(
      sql`update parties set guest_count = 4
          where id = (select party_id from working_orders where id = ${billId})`,
    );
    const paymentId = await insertPayment(billId, { applied: 300 });

    const done = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
        {
          attestation: {
            attestedBy: OPERATOR,
            note: "The terminal shows the transaction",
          },
        },
      ),
    );

    expect(done.invoice).not.toBeNull();
    expect(
      await inTx((tx) =>
        tx
          .select({ guests: sales.receiptGuestCount })
          .from(sales)
          .where(eq(sales.workingOrderId, billId)),
      ),
    ).toEqual([{ guests: 4 }]);
  });
});

describe("the money a bill has received", () => {
  it("counts only received payments, net of their refunds", async () => {
    const billId = await tabWith("Steak", "Cake");
    const other = await tabWith("Beer");
    const received = await take(billId, cash("5.00"));
    await inTx((tx) =>
      tx.insert(refunds).values({
        billPaymentId: received.payment.id,
        ...billRefundFields(tx, venue.cfg.nodeId, received.payment.id),
        submissionId: randomUUID(),
        fingerprint: "f",
        appliedAmount: 100,
        reason: "error",
        authorizedBy: OPERATOR,
        requestedBy: OPERATOR,
        source: venue.cfg.origin.source,
        deviceId: venue.cfg.origin.deviceId,
        state: "completed",
        completedAt: new Date().toISOString(),
      }),
    );
    await insertPayment(billId, { applied: 1000 });
    await insertPayment(billId, {
      applied: 700,
      state: "failed",
      failedAt: new Date().toISOString(),
    });

    const { received: byBill } = await inTx((tx) => readPaymentsByBill(tx, [billId, other]));

    expect([...byBill]).toEqual([[billId, "4.00"]]);
  });

  it("holds a bill with a received or a pending payment, and not one whose only payment failed", async () => {
    const received = await tabWith("Steak");
    const pending = await tabWith("Cake");
    const failed = await tabWith("Beer");
    const none = await tabWith("Beer");
    await take(received, cash("5.00"));
    await insertPayment(pending, { applied: 100 });
    await insertPayment(failed, {
      applied: 100,
      state: "failed",
      failedAt: new Date().toISOString(),
    });

    const { holding } = await inTx((tx) =>
      readPaymentsByBill(tx, [received, pending, failed, none]),
    );

    expect([...holding].sort()).toEqual([received, pending].sort());
  });
});

// Read-model fixtures include attempts independently of the resend command's admission rules.
async function insertReceiptAttempt(tx: Transaction, sourceId: string): Promise<{ jobId: string }> {
  const [source] = await tx.select().from(printJobs).where(eq(printJobs.id, sourceId));
  const [attempt] = await tx
    .insert(printJobs)
    .values({
      printerId: source!.printerId,
      payload: source!.payload,
      kind: "document",
      saleId: source!.saleId,
      receiptCopy: source!.receiptCopy,
      resendOf: source!.resendOf ?? source!.id,
    })
    .returning({ jobId: printJobs.id });
  return attempt!;
}

describe("the invoice at full payment", () => {
  it("refuses a whole credit of a settled F1 as already settled, without changing its sale, settlement or series", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await insertPayment(billId, {
      applied: 300,
      state: "received",
      receivedAt: new Date().toISOString(),
    });
    await inTx((tx) =>
      issueIfFullyPaid(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        OPERATOR,
      ),
    );
    const invoice = (await inTx((tx) => readOrderInvoice(tx, billId)))!;
    const session = await inTx(async (tx) => {
      const [admin] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      return loginWithPin(tx, {
        deviceId: venue.cfg.origin.deviceId,
        personId: admin!.id,
        pin: "1234",
      });
    });
    const before = await inTx((tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, invoice.id)),
    );
    const settledBefore = await inTx((tx) =>
      tx.select().from(saleSettlements).where(eq(saleSettlements.saleId, invoice.id)),
    );
    const [correctiveBefore] = await inTx((tx) =>
      tx
        .select({ nextNumber: nextInvoiceNumberOf(invoiceSeries.id) })
        .from(invoiceSeries)
        .where(eq(invoiceSeries.purpose, "corrective")),
    );
    // A full invoice's credit is numbered in the full invoices' corrective series.
    const fullCorrectiveNext = () =>
      inTx((tx) =>
        tx
          .select({ nextNumber: nextInvoiceNumberOf(invoiceSeries.id) })
          .from(invoiceSeries)
          .where(eq(invoiceSeries.purpose, "full_corrective")),
      );
    const fullCorrectiveBefore = await fullCorrectiveNext();
    expect(before).toEqual([]);
    expect(settledBefore).toHaveLength(1);
    expect(correctiveBefore).toBeDefined();
    expect(fullCorrectiveBefore).toHaveLength(1);

    await expect(
      inTx((tx) =>
        creditWholeInvoice(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          invoice,
          { sessionId: session.id },
          { reason: "article_80", personId: session.personId },
        ),
      ),
    ).rejects.toMatchObject({ code: "sale.already_settled" });

    expect(
      await inTx((tx) =>
        tx.select({ id: sales.id }).from(sales).where(eq(sales.correctsSaleId, invoice.id)),
      ),
    ).toEqual(before);
    expect(
      await inTx((tx) =>
        tx.select().from(saleSettlements).where(eq(saleSettlements.saleId, invoice.id)),
      ),
    ).toEqual(settledBefore);
    const [correctiveAfter] = await inTx((tx) =>
      tx
        .select({ nextNumber: nextInvoiceNumberOf(invoiceSeries.id) })
        .from(invoiceSeries)
        .where(eq(invoiceSeries.purpose, "corrective")),
    );
    expect(correctiveAfter).toEqual(correctiveBefore);
    expect(await fullCorrectiveNext()).toEqual(fullCorrectiveBefore);
  });

  it("finds a settled F1 by its invoice number or saved customer name without changing sale or print rows", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Recovery O'Brien 100%_SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 300 });
    const completed = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    expect(completed.invoice).toMatchObject({ invoiceType: "F1", total: "3.00" });
    const wildcardBill = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, wildcardBill, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Wildcard control 100XXSL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const wildcardPayment = await insertPayment(wildcardBill, { applied: 300 });
    await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        wildcardPayment,
        new Date(),
      ),
    );
    const [saved] = await inTx((tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    const session = await inTx(async (tx) => {
      const [admin] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      return loginWithPin(tx, {
        deviceId: venue.cfg.origin.deviceId,
        personId: admin!.id,
        pin: "1234",
      });
    });
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        ...fiscal(),
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: LOCALE,
      },
      () => {},
    );
    const snapshot = () =>
      inTx(async (tx) => ({
        sales: await tx.select().from(sales),
        payments: await tx.select().from(payments),
        portions: await tx.select().from(billPayments),
        tenders: await tx.select().from(tenders),
        series: await tx.select(seriesWithNextNumber).from(invoiceSeries),
        jobs: await tx.select().from(printJobs),
      }));
    const before = await snapshot();
    for (const q of [
      completed.invoice!.invoiceNumber,
      "o'brien",
      "100%_",
      "  Recovery O'Brien 100%_SL  ",
    ]) {
      const res = await app.request(`/api/invoices/lookup?q=${encodeURIComponent(q)}`, {
        headers: { cookie: `${SESSION_COOKIE}=${session.token}` },
      });
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toEqual({
        invoices: [
          {
            workingOrderId: billId,
            invoiceNumber: completed.invoice!.invoiceNumber,
            issuedAt: saved!.issuedAt,
            customerName: "Recovery O'Brien 100%_SL",
            total: "3.00",
          },
        ],
      });
    }
    for (const q of ["Recovery O'Brien 100XXSL", "no such filed invoice", "' OR 1=1 --"]) {
      const res = await app.request(`/api/invoices/lookup?q=${encodeURIComponent(q)}`, {
        headers: { cookie: `${SESSION_COOKIE}=${session.token}` },
      });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ invoices: [] });
    }
    expect(await snapshot()).toEqual(before);
  });

  it("limits invoice lookup to twenty newest filed F1 bills before returning rows", async () => {
    const expected: { workingOrderId: string; invoiceNumber: string }[] = [];
    for (let index = 0; index < 21; index++) {
      const billId = await tabWith("Beer");
      await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Lookup batch SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      const paymentId = await insertPayment(billId, { applied: 300 });
      const completed = await inTx((tx) =>
        completeBillPayment(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          paymentId,
          new Date(),
        ),
      );
      expected.unshift({ workingOrderId: billId, invoiceNumber: completed.invoice!.invoiceNumber });
    }
    const unissued = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, unissued, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Lookup batch SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const f2Id = await tabWith("Beer");
    const f2Payment = await insertPayment(f2Id, { applied: 300 });
    const f2 = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        f2Payment,
        new Date(),
      ),
    );
    expect(f2.invoice).toMatchObject({ invoiceType: "F2" });
    const session = await inTx(async (tx) => {
      const [admin] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      return loginWithPin(tx, {
        deviceId: venue.cfg.origin.deviceId,
        personId: admin!.id,
        pin: "1234",
      });
    });
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        ...fiscal(),
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: LOCALE,
      },
      () => {},
    );
    const lookup = (q: string) =>
      app.request(`/api/invoices/lookup?q=${encodeURIComponent(q)}`, {
        headers: { cookie: `${SESSION_COOKIE}=${session.token}` },
      });
    const res = await lookup("Lookup batch SL");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      invoices: { workingOrderId: string; invoiceNumber: string; total: string }[];
    };
    expect(
      body.invoices.map(({ workingOrderId, invoiceNumber }) => ({ workingOrderId, invoiceNumber })),
    ).toEqual(expected.slice(0, 20));
    expect(body.invoices.every((row) => row.total === "3.00")).toBe(true);
    const f2Res = await lookup(f2.invoice!.invoiceNumber);
    expect(f2Res.status).toBe(200);
    expect(await f2Res.json()).toEqual({ invoices: [] });
    const byNumber = await lookup(expected[20]!.invoiceNumber);
    expect(byNumber.status).toBe(200);
    expect(await byNumber.json()).toMatchObject({
      invoices: [
        {
          workingOrderId: expected[20]!.workingOrderId,
          invoiceNumber: expected[20]!.invoiceNumber,
        },
      ],
    });
  });

  it("finds an invoice by every word of the customer's name, closest first, keeping a trailing space", async () => {
    const issueTo = async (legalName: string) => {
      const billId = await tabWith("Beer");
      await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName,
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      const paymentId = await insertPayment(billId, { applied: 300 });
      const completed = await inTx((tx) =>
        completeBillPayment(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          paymentId,
          new Date(),
        ),
      );
      return { billId, invoiceNumber: completed.invoice!.invoiceNumber };
    };
    const nunez = await issueTo("Distribuciones Núñez SL");
    const closest = await issueTo("Rank Vermut SL");
    const looser = await issueTo("Rank Vermutería SL");
    const gin = await issueTo("Gin SL");
    const ginger = await issueTo("Ginger Club SL");
    const ampersand = await issueTo("Smith & Sons SL");
    const session = await inTx(async (tx) => {
      const [admin] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      return loginWithPin(tx, {
        deviceId: venue.cfg.origin.deviceId,
        personId: admin!.id,
        pin: "1234",
      });
    });
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        ...fiscal(),
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: LOCALE,
      },
      () => {},
    );
    const found = async (q: string) => {
      const res = await app.request(`/api/invoices/lookup?q=${encodeURIComponent(q)}`, {
        headers: { cookie: `${SESSION_COOKIE}=${session.token}` },
      });
      expect(res.status).toBe(200);
      return ((await res.json()) as { invoices: { workingOrderId: string }[] }).invoices.map(
        (row) => row.workingOrderId,
      );
    };
    expect(await found("nunez distribuciones")).toEqual([nunez.billId]);
    expect(await found("&")).toEqual([]);
    expect(await found(nunez.invoiceNumber)).toEqual([nunez.billId]);
    expect(await found(` ${nunez.invoiceNumber} `)).toEqual([nunez.billId]);
    expect(await found("smith sons")).toEqual([ampersand.billId]);
    expect(await found("rank vermut")).toEqual([closest.billId, looser.billId]);
    const finished = await found("gin ");
    expect(finished).toContain(gin.billId);
    expect(finished).not.toContain(ginger.billId);
    expect(await found("gin")).toEqual(expect.arrayContaining([gin.billId, ginger.billId]));
    expect(await found(`${"x".repeat(100)}  `)).toEqual([]);
  });

  it("requires a session and a bounded nonempty invoice search", async () => {
    const session = await inTx(async (tx) => {
      const [admin] = await tx
        .select({ id: persons.id })
        .from(persons)
        .where(eq(persons.email, "owner@example.test"));
      return loginWithPin(tx, {
        deviceId: venue.cfg.origin.deviceId,
        personId: admin!.id,
        pin: "1234",
      });
    });
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        ...fiscal(),
        cfg: venue.cfg,
        secureCookies: false,
        venueLocale: LOCALE,
      },
      () => {},
    );
    const anonymous = await app.request("/api/invoices/lookup?q=FF/1");
    expect(anonymous.status).toBe(401);
    expect(await anonymous.json()).toMatchObject({ error: { code: "session.required" } });
    for (const q of [undefined, "", "   ", "x".repeat(101)]) {
      const res = await app.request(
        `/api/invoices/lookup${q === undefined ? "" : `?q=${encodeURIComponent(q)}`}`,
        {
          headers: { cookie: `${SESSION_COOKIE}=${session.token}` },
        },
      );
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "q" } },
      });
    }
  });

  it("reads a captured-card F1 over HTTP after changing live invoice identity without taking or refiling payment", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 300 });
    const completed = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    expect(completed.invoice).toMatchObject({ invoiceType: "F1", total: "3.00" });
    const originalDomicile = (await inTx((tx) => tx.select().from(taxpayer)))[0]!.taxpayerDomicile;
    try {
      await inTx((tx) => tx.update(taxpayer).set({ taxpayerDomicile: "Changed live domicile" }));
      const session = await inTx(async (tx) => {
        const [admin] = await tx
          .select({ id: persons.id })
          .from(persons)
          .where(eq(persons.email, "owner@example.test"));
        return loginWithPin(tx, {
          deviceId: venue.cfg.origin.deviceId,
          personId: admin!.id,
          pin: "1234",
        });
      });
      const snapshot = () =>
        inTx(async (tx) => ({
          sales: await tx.select().from(sales),
          payments: await tx.select().from(payments),
          portions: await tx.select().from(billPayments),
          tenders: await tx.select().from(tenders),
          series: await tx.select(seriesWithNextNumber).from(invoiceSeries),
          jobs: await tx.select().from(printJobs),
        }));
      const before = await snapshot();
      const app = new Hono();
      mountTillApi(
        app,
        {
          admission: testTradingAdmission(),
          ...fiscal(),
          cfg: venue.cfg,
          secureCookies: false,
          venueLocale: LOCALE,
        },
        () => {},
      );
      for (let read = 0; read < 2; read++) {
        const res = await app.request(`/api/sales/${billId}`, {
          headers: { cookie: `${SESSION_COOKIE}=${session.token}` },
        });
        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
          invoiceType: "F1",
          invoiceNumber: completed.invoice!.invoiceNumber,
          total: "3.00",
          issuer: { domicile: "Calle Fiscal 8, 28013 Madrid" },
          recipient: {
            taxId: "B12345674",
            legalName: "Cliente SL",
            address: "2 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          lines: [
            {
              descriptions: { "es-ES": "Caña de cerveza" },
              quantity: "1",
              gross: "3.00",
              net: { base: "2.73", tax: "0.27" },
            },
          ],
        });
      }
      expect(await snapshot()).toEqual(before);
    } finally {
      await inTx((tx) => tx.update(taxpayer).set({ taxpayerDomicile: originalDomicile }));
    }
  });

  it("files the saved full invoice when a captured card completes the bill", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 300 });

    const completed = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    const [filed] = await inTx((tx) =>
      tx
        .select({
          purpose: invoiceSeries.purpose,
          taxId: sales.counterpartyTaxId,
          address: sales.counterpartyAddress,
        })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.workingOrderId, billId)),
    );

    expect(completed.invoice).toMatchObject({
      total: "3.00",
      issuer: {
        venueName: "Pagos SL",
        nif: "62000001M",
        domicile: "Calle Fiscal 8, 28013 Madrid",
      },
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(filed).toEqual({
      purpose: "full",
      taxId: "B12345674",
      address: "2 Main Street, 28013 Madrid, Madrid",
    });
    const [sale] = await inTx((tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    expect(await inTx((tx) => readReceiptIssuer(backend, tx, brandSaleId(sale!.id)))).toMatchObject(
      {
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      },
    );
  });

  it.each(["share", "contribution"] as const)(
    "retains explicit net money without changing a pending %s's kind",
    async (kind) => {
      const billId = await tabWith("Beer");
      const id = await insertPayment(billId, {
        kind,
        applied: 300,
        ...(kind === "share" ? { shareOf: 1 } : {}),
      });
      const key = { provider: "simulator", paymentRef: randomUUID() };
      await inTx(async (tx) => {
        await insertCapturedPayment(tx, {
          ...key,
          nodeId: venue.cfg.nodeId,
          workingOrderId: brandWorkingOrderId(billId),
          billPaymentId: id,
          origin: venue.cfg.origin,
          amount: decimal("3.00"),
          settledAt: clock.now().instant,
        });
        await recordRefund(tx, {
          ...key,
          amount: decimal("1.00"),
          providerRefundRef: "outside-return",
        });
      });
      const complete = (applied: string) =>
        inTx((tx) =>
          completeBillPayment(
            tx,
            { ...fiscal(), admission: testTradingAdmission() },
            venue.cfg,
            id,
            clock.now().instant,
            {
              attestation: { attestedBy: OPERATOR, note: "Confirmed net" },
              confirmedNet: { applied: decimal(applied), tip: decimal("0.00") },
            },
          ),
        );
      await expect(complete("3.00")).rejects.toMatchObject({
        code: "bill.attestation_contradicted",
      });
      const done = await complete("2.00");
      expect(done.payment).toMatchObject({
        kind,
        applied: 200,
        tip: 0,
        requestedBy: OPERATOR,
        state: "received",
      });
      expect(done.invoice).toBeNull();
      expect((await inTx((tx) => readBillBalance(tx, billId))).outstanding).toBe("1.00");
      await take(billId, cash("1.00"));
      const [sale] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, billId));
      expect(
        await suite.db
          .select({ amount: tenders.amount })
          .from(tenders)
          .where(eq(tenders.saleId, sale!.id)),
      ).toEqual([{ amount: 200 }, { amount: 100 }]);
    },
  );

  it.each(["F1", "F2"] as const)(
    "captured-card completion retains the %s invoice and explicitly requested paper on replay",
    async (invoiceType) => {
      const billId = await tabWith("Beer");
      if (invoiceType === "F1") {
        await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
          revision: 0,
          invoiceType,
          recipient: {
            taxId: "B12345674",
            legalName: "Cliente SL",
            address: "2 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
        });
      }
      const paymentId = await insertPayment(billId, { applied: 300 });
      const completed = await inTx((tx) =>
        completeBillPayment(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          paymentId,
          new Date(),
        ),
      );
      const [sale] = await inTx((tx) =>
        tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
      );
      expect(
        await inTx((tx) => tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id))),
      ).toEqual([]);
      await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
      const jobs = await inTx((tx) =>
        tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id)),
      );
      expect(completed.invoice).toMatchObject({ invoiceType, total: "3.00" });
      expect(jobs).toHaveLength(1);
      for (const job of jobs) {
        expect(job.kind).toBe("document");
        expect(opensDrawer(new Uint8Array(job.payload!))).toBe(false);
        expect(decodeTicket(new Uint8Array(job.payload!))).toContain(
          completed.invoice!.invoiceNumber,
        );
        expect(decodeTicket(new Uint8Array(job.payload!))).not.toContain("DUPLICADO");
      }
      if (invoiceType === "F1") {
        expect(decodeTicket(new Uint8Array(jobs[0]!.payload!)).replace(/\s+/g, " ")).toContain(
          `FACTURA ${completed.invoice!.invoiceNumber}`,
        );
        expect(decodeTicket(new Uint8Array(jobs[0]!.payload!))).toContain("Cliente SL");
      }
      expect(
        await inTx((tx) =>
          issueIfFullyPaid(
            tx,
            { ...fiscal(), admission: testTradingAdmission() },
            venue.cfg,
            billId,
          ),
        ),
      ).toBeNull();
      const replay = await inTx((tx) => readSettledTicket(backend, tx, venue.cfg, billId));
      expect(replay.invoiceNumber).toBe(completed.invoice!.invoiceNumber);
      expect(
        await inTx((tx) => tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id))),
      ).toEqual(jobs);
      expect(
        await inTx((tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId))),
      ).toEqual([sale]);
    },
  );

  it("tracks the captured-card F1 original separately from its manual copy", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 300 });
    const completed = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
    const before = await inTx((tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    await reprintSale({ db: suite.db, backend }, venue.cfg, billId);
    const jobs = await inTx((tx) =>
      tx.select().from(printJobs).where(eq(printJobs.saleId, before[0]!.id)),
    );
    expect(jobs).toHaveLength(2);
    const original = jobs.find((job) => job.receiptCopy === false);
    const copy = jobs.find((job) => job.receiptCopy === true);
    expect(original).toBeDefined();
    expect(copy).toBeDefined();
    for (const job of [original!, copy!]) {
      const bytes = new Uint8Array(job.payload!);
      expect(decodeTicket(bytes)).toContain(completed.invoice!.invoiceNumber);
      expect(decodeTicket(bytes)).toContain("Cliente SL");
      expect(opensDrawer(bytes)).toBe(false);
    }
    expect(decodeTicket(new Uint8Array(original!.payload!))).not.toContain("DUPLICADO");
    expect(decodeTicket(new Uint8Array(copy!.payload!))).toContain("DUPLICADO");
    expect(
      await inTx((tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId))),
    ).toEqual(before);
  });

  it.each([
    { missingPrinter: true, copyFirst: false, status: "queued", count: 1 },
    { missingPrinter: true, copyFirst: true, status: "queued", count: 2 },
    { missingPrinter: false, copyFirst: false, status: "queued", count: 1 },
    { missingPrinter: false, copyFirst: false, status: "printing", count: 1 },
    { missingPrinter: false, copyFirst: false, status: "done", count: 1 },
    { missingPrinter: false, copyFirst: false, status: "failed", count: 1 },
  ] as const)(
    "queues only one F1 original across repeated requests (missing=$missingPrinter, copy=$copyFirst, status=$status)",
    async ({ missingPrinter, copyFirst, status, count }) => {
      const [device] = await inTx((tx) =>
        tx.select().from(devices).where(eq(devices.id, venue.cfg.origin.deviceId!)),
      );
      try {
        if (missingPrinter)
          await inTx((tx) =>
            tx.update(devices).set({ receiptPrinterId: null }).where(eq(devices.id, device!.id)),
          );
        const billId = await tabWith("Beer");
        await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "B12345674",
            legalName: "Cliente SL",
            address: "2 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
        });
        const paymentId = await insertPayment(billId, { applied: 300 });
        const completed = await inTx((tx) =>
          completeBillPayment(
            tx,
            { ...fiscal(), admission: testTradingAdmission() },
            venue.cfg,
            paymentId,
            new Date(),
          ),
        );
        const before = await inTx((tx) =>
          tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
        );
        if (!missingPrinter)
          await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
        if (!missingPrinter)
          await inTx((tx) =>
            tx
              .update(printJobs)
              .set({ status, attempts: status === "failed" ? 5 : 0 })
              .where(eq(printJobs.saleId, before[0]!.id)),
          );
        const beforeJobs = await inTx((tx) =>
          tx.select().from(printJobs).where(eq(printJobs.saleId, before[0]!.id)),
        );
        expect(beforeJobs).toHaveLength(missingPrinter ? 0 : 1);
        await inTx((tx) =>
          tx
            .update(devices)
            .set({ receiptPrinterId: device!.receiptPrinterId })
            .where(eq(devices.id, device!.id)),
        );
        if (copyFirst) await reprintSale({ db: suite.db, backend }, venue.cfg, billId);
        await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
        await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
        const jobs = await inTx((tx) =>
          tx.select().from(printJobs).where(eq(printJobs.saleId, before[0]!.id)),
        );
        expect(jobs).toHaveLength(count);
        const originals = jobs.filter((job) => job.receiptCopy === false);
        expect(originals).toHaveLength(1);
        if (copyFirst) expect(jobs.filter((job) => job.receiptCopy === true)).toHaveLength(1);
        if (!missingPrinter) expect(jobs).toEqual(beforeJobs);
        const bytes = new Uint8Array(originals[0]!.payload!);
        expect(decodeTicket(bytes)).toContain(completed.invoice!.invoiceNumber);
        expect(decodeTicket(bytes)).not.toContain("DUPLICADO");
        expect(opensDrawer(bytes)).toBe(false);
        expect(
          await inTx((tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId))),
        ).toEqual(before);
      } finally {
        await inTx((tx) =>
          tx
            .update(devices)
            .set({ receiptPrinterId: device!.receiptPrinterId })
            .where(eq(devices.id, device!.id)),
        );
      }
    },
  );

  it.each(["queued", "printing", "done", "failed"] as const)(
    "retains the complete F1 original job when the issuance hook repeats after %s",
    async (status) => {
      const billId = await tabWith("Beer");
      await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      const paymentId = await insertPayment(billId, { applied: 300 });
      const completed = await inTx((tx) =>
        completeBillPayment(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          paymentId,
          new Date(),
        ),
      );
      expect(completed.invoice!.invoiceType).toBe("F1");
      const [sale] = await inTx((tx) =>
        tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
      );
      await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
      await inTx((tx) =>
        tx
          .update(printJobs)
          .set({ status, attempts: status === "failed" ? 5 : 0 })
          .where(eq(printJobs.saleId, sale!.id)),
      );
      const before = await inTx((tx) => tx.select().from(printJobs));
      expect(
        before.filter((job) => job.saleId === sale!.id && job.receiptCopy === false),
      ).toHaveLength(1);
      await inTx((tx) => enqueueOriginalReceipt(tx, venue.cfg, completed.invoice!, sale!.id));
      await inTx((tx) => enqueueOriginalReceipt(tx, venue.cfg, completed.invoice!, sale!.id));
      expect(await inTx((tx) => tx.select().from(printJobs))).toEqual(before);
      expect(await inTx((tx) => tx.select().from(sales).where(eq(sales.id, sale!.id)))).toEqual([
        sale,
      ]);
    },
  );

  it("keeps an F1 handover confirmation after a later original resend completes", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 300 });
    await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    const [sale] = await inTx((tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    expect(
      (await inTx((tx) => readSettledTicket(backend, tx, venue.cfg, billId))).invoiceType,
    ).toBe("F1");
    await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
    const [original] = await inTx((tx) =>
      tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id)),
    );
    await inTx((tx) =>
      tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, original!.id)),
    );
    const confirmed = await inTx((tx) => confirmReceiptHandover(tx, sale!.id, OPERATOR));
    expect(confirmed).toEqual({
      status: "done",
      jobId: original!.id,
      canRetry: false,
      handover: { personId: OPERATOR, confirmedAt: expect.any(String) },
    });
    const resend = await inTx((tx) => insertReceiptAttempt(tx, original!.id));
    await inTx((tx) =>
      tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, resend.jobId)),
    );
    const later = await inTx((tx) => readOriginalReceiptPrint(tx, sale!.id));
    expect(later).toEqual({ ...confirmed, jobId: resend.jobId });
    expect(await inTx((tx) => tx.select().from(sales).where(eq(sales.id, sale!.id)))).toEqual([
      sale,
    ]);
  });

  it("reads an F1 original's print attempts without treating its duplicate as the original", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 300 });
    await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    const [sale] = await inTx((tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
    const [original] = await inTx((tx) =>
      tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id)),
    );
    const read = () => inTx((tx) => readOriginalReceiptPrint(tx, sale!.id));
    expect(await read()).toEqual({ status: "queued", jobId: original!.id, canRetry: false });
    await reprintSale({ db: suite.db, backend }, venue.cfg, billId);
    const copy = (
      await inTx((tx) => tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id)))
    ).find((job) => job.receiptCopy === true)!;
    await inTx((tx) =>
      tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, copy.id)),
    );
    expect(await read()).toEqual({ status: "queued", jobId: original!.id, canRetry: false });
    await inTx((tx) =>
      tx.update(printJobs).set({ status: "printing" }).where(eq(printJobs.id, original!.id)),
    );
    expect(await read()).toEqual({ status: "printing", jobId: original!.id, canRetry: false });
    await inTx((tx) =>
      tx
        .update(printJobs)
        .set({ status: "failed", attempts: 1 })
        .where(eq(printJobs.id, original!.id)),
    );
    expect(await read()).toEqual({ status: "failed", jobId: original!.id, canRetry: false });
    await inTx((tx) =>
      tx
        .update(printJobs)
        .set({ attempts: MAX_DELIVERY_ATTEMPTS })
        .where(eq(printJobs.id, original!.id)),
    );
    expect(await read()).toEqual({ status: "failed", jobId: original!.id, canRetry: true });
    const retry = await inTx((tx) => resendPrintJob(tx, original!.id));
    // Matching timestamps deliberately leave row insertion order to distinguish the retry.
    await inTx((tx) =>
      tx
        .update(printJobs)
        .set({ createdAt: original!.createdAt })
        .where(eq(printJobs.saleId, sale!.id)),
    );
    expect(await read()).toEqual({ status: "queued", jobId: retry.jobId, canRetry: false });
    await inTx((tx) =>
      tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.id, retry.jobId)),
    );
    expect(await read()).toEqual({ status: "done", jobId: retry.jobId, canRetry: false });
    const extra = await inTx((tx) => insertReceiptAttempt(tx, retry.jobId));
    await inTx((tx) =>
      tx
        .update(printJobs)
        .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
        .where(eq(printJobs.id, extra.jobId)),
    );
    expect(await read()).toEqual({ status: "done", jobId: retry.jobId, canRetry: false });
    expect(await inTx((tx) => tx.select().from(sales).where(eq(sales.id, sale!.id)))).toEqual([
      sale,
    ]);
  });

  it("reports no queued original after printerless F1 issuance, even with a completed duplicate", async () => {
    const [device] = await inTx((tx) =>
      tx.select().from(devices).where(eq(devices.id, venue.cfg.origin.deviceId!)),
    );
    try {
      await inTx((tx) =>
        tx.update(devices).set({ receiptPrinterId: null }).where(eq(devices.id, device!.id)),
      );
      const billId = await tabWith("Beer");
      await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      const paymentId = await insertPayment(billId, { applied: 300 });
      await inTx((tx) =>
        completeBillPayment(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          paymentId,
          new Date(),
        ),
      );
      const [sale] = await inTx((tx) =>
        tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
      );
      expect(await inTx((tx) => readOriginalReceiptPrint(tx, sale!.id))).toEqual({
        status: "not_queued",
      });
      await inTx((tx) =>
        tx
          .update(devices)
          .set({ receiptPrinterId: device!.receiptPrinterId })
          .where(eq(devices.id, device!.id)),
      );
      await reprintSale({ db: suite.db, backend }, venue.cfg, billId);
      await inTx((tx) =>
        tx.update(printJobs).set({ status: "done" }).where(eq(printJobs.saleId, sale!.id)),
      );
      expect(await inTx((tx) => readOriginalReceiptPrint(tx, sale!.id))).toEqual({
        status: "not_queued",
      });
      await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
      const original = (
        await inTx((tx) => tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id)))
      ).find((job) => job.receiptCopy === false)!;
      expect(await inTx((tx) => readOriginalReceiptPrint(tx, sale!.id))).toEqual({
        status: "queued",
        jobId: original.id,
        canRetry: false,
      });
    } finally {
      await inTx((tx) =>
        tx
          .update(devices)
          .set({ receiptPrinterId: device!.receiptPrinterId })
          .where(eq(devices.id, device!.id)),
      );
    }
  });

  it("returns the saved issue offset on an F2 original and replay", async () => {
    const billId = await tabWith("Beer");
    const paymentId = await insertPayment(billId, { applied: 300 });
    const completed = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    const replay = await inTx((tx) => readSettledTicket(backend, tx, venue.cfg, billId));
    const [saved] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, billId));
    for (const invoice of [completed.invoice!, replay]) {
      expect(invoice.invoiceType).toBe("F2");
      expect(invoice.issuedOffsetMinutes).toBe(saved!.issuedOffsetMinutes);
    }
  });

  it("returns saved line VAT on an original F1 and its settled replay", async () => {
    const billId = await tabWith("Beer", "Steak");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 2800 });
    const completed = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    const replay = await inTx((tx) => readSettledTicket(backend, tx, venue.cfg, billId));
    for (const invoice of [completed.invoice!, replay]) {
      expect(invoice.lines).toMatchObject([
        { net: { base: "2.73", tax: "0.27" } },
        { net: { base: "22.73", tax: "2.27" } },
      ]);
      expect(invoice.vatBreakdown).toEqual([{ rate: "10.00", base: "25.46", tax: "2.54" }]);
    }
  });

  it("returns filed net line figures on the original F1 and a settled replay", async () => {
    const billId = await tabWith("Beer", "Steak");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 2800 });
    const completed = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    const replay = await inTx((tx) => readSettledTicket(backend, tx, venue.cfg, billId));

    const expected = [
      {
        gross: "3.00",
        net: { unitPrice: "2.73", priceQuantity: "1.000", base: "2.73", rate: "10.00" },
      },
      {
        gross: "25.00",
        net: { unitPrice: "22.73", priceQuantity: "1.000", base: "22.73", rate: "10.00" },
      },
    ];
    expect(completed.invoice!.lines).toMatchObject(expected);
    expect(replay.lines).toMatchObject(expected);
    expect(replay.vatBreakdown).toEqual([{ rate: "10.00", base: "25.46", tax: "2.54" }]);
    expect(replay.total).toBe("28.00");
  });

  it("replays a settled F1 with the filed recipient and taxpayer domicile after setup changes", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    const paymentId = await insertPayment(billId, { applied: 300 });
    const completed = await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        paymentId,
        new Date(),
      ),
    );
    const before = await inTx((tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    const [taxpayerRow] = await inTx((tx) => tx.select().from(taxpayer).where(eq(taxpayer.id, 1)));
    try {
      await inTx((tx) =>
        tx
          .update(taxpayer)
          .set({ taxpayerDomicile: "Calle Nueva 20, 08001 Barcelona" })
          .where(eq(taxpayer.id, 1)),
      );
      const replay = await inTx((tx) => readSettledTicket(backend, tx, venue.cfg, billId));

      expect(replay).toMatchObject({
        invoiceType: "F1",
        total: "3.00",
        issuer: {
          venueName: "Pagos SL",
          nif: "62000001M",
          domicile: "Calle Fiscal 8, 28013 Madrid",
        },
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      expect(replay.invoiceNumber).toBe(completed.invoice!.invoiceNumber);
      expect(replay.issuedAt).toBe(completed.invoice!.issuedAt);
      expect(
        await inTx((tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId))),
      ).toEqual(before);
    } finally {
      await inTx((tx) =>
        tx
          .update(taxpayer)
          .set({ taxpayerDomicile: taxpayerRow!.taxpayerDomicile })
          .where(eq(taxpayer.id, 1)),
      );
    }
  });

  it.each([
    { cap: null, legalName: "Á".repeat(121) },
    { cap: 3, legalName: "𐐀𐐀𐐀" },
  ])("saves a name allowed by the backend's name limit ($cap)", async ({ cap, legalName }) => {
    const billId = await tabWith("Beer");
    expect(
      await setOrderInvoiceChoice(suite.db, { recipientNameMaxLength: cap }, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName,
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      }),
    ).toBe(1);
    const [saved] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(saved!.recipientLegalName).toBe(legalName);
  });

  it("uses the backend's smaller name limit when saving a recipient", async () => {
    const billId = await tabWith("Beer");
    const [before] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    await expect(
      setOrderInvoiceChoice(suite.db, { recipientNameMaxLength: 3 }, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "𐐀𐐀𐐀𐐀",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      }),
    ).rejects.toMatchObject({ code: "invoice.recipient_invalid", params: { field: "legalName" } });
    const [after] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(after).toEqual(before);
  });

  it.each([
    { field: "address", change: { recipientAddress: "Madrid" } },
    { field: "legalName", change: { recipientLegalName: "x".repeat(121) } },
    { field: "taxId", change: { recipientTaxId: "B12345675" } },
  ])(
    "revalidates the saved F1 $field before filing received bill money",
    async ({ field, change }) => {
      const billId = await tabWith("Beer");
      await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
      });
      await inTx(async (tx) => {
        await tx.update(workingOrders).set(change).where(eq(workingOrders.id, billId));
      });
      await insertPayment(billId, {
        applied: 300,
        state: "received",
        receivedAt: new Date().toISOString(),
      });
      const before = await inTx(async (tx) => ({
        order: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        payments: await tx
          .select()
          .from(billPayments)
          .where(eq(billPayments.workingOrderId, billId)),
        series: await tx.select(seriesWithNextNumber).from(invoiceSeries),
      }));

      await expect(
        inTx((tx) =>
          issueIfFullyPaid(
            tx,
            { ...fiscal(), admission: testTradingAdmission() },
            venue.cfg,
            billId,
            OPERATOR,
          ),
        ),
      ).rejects.toMatchObject({ code: "invoice.recipient_invalid", params: { field } });

      const after = await inTx(async (tx) => ({
        order: await tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        payments: await tx
          .select()
          .from(billPayments)
          .where(eq(billPayments.workingOrderId, billId)),
        series: await tx.select(seriesWithNextNumber).from(invoiceSeries),
      }));
      expect(after).toEqual(before);
      expect(
        await inTx((tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId))),
      ).toEqual([]);
    },
  );

  it("stages an email choice for the authenticated staff member under the bill revision", async () => {
    const billId = await tabWith("Beer");
    await withDepartmentContact({ email: "dining@example.test" }, async () => {
      const request = {
        revision: 0,
        invoiceType: "F1" as const,
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "email", recipient: " customer@example.test ", personId: "forged" },
      };
      expect(
        await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, request, {
          personId: OPERATOR,
          emailAvailable: true,
        }),
      ).toBe(1);
      const [saved] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      expect(saved!.invoiceDelivery).toEqual({
        medium: "email",
        recipient: "customer@example.test",
        personId: OPERATOR,
      });
      await expect(
        setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
          ...request,
          delivery: { medium: "receipt" },
        }),
      ).rejects.toMatchObject({
        code: "working_order.out_of_date",
        params: { workingOrderId: billId, revision: 1 },
      });
      const [reloaded] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      expect(reloaded!.invoiceDelivery).toEqual(saved!.invoiceDelivery);
      await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 1,
        invoiceType: "F2",
        recipient: null,
      });
      const [cleared] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      expect(cleared).toMatchObject({ revision: 2, invoiceType: "F2", invoiceDelivery: null });
    });
  });

  it.each([null, {}, { accepted: false }, { accepted: true, statementVersion: "old" }])(
    "ignores a consent key %j the request still sends",
    async (consent) => {
      const billId = await tabWith("Beer");
      await withDepartmentContact({ email: "dining@example.test" }, async () => {
        await setOrderInvoiceChoice(
          suite.db,
          backend,
          venue.cfg,
          billId,
          {
            revision: 0,
            invoiceType: "F1",
            recipient: {
              taxId: "B12345674",
              legalName: "Cliente SL",
              address: "2 Main Street, 28013 Madrid, Madrid",
              countryCode: "ES",
            },
            delivery: { medium: "email", recipient: "customer@example.test", consent },
          },
          { personId: OPERATOR, emailAvailable: true },
        );
        const [saved] = await inTx((tx) =>
          tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        );
        expect(saved).toMatchObject({ revision: 1, invoiceType: "F1" });
        expect(saved!.invoiceDelivery).toEqual({
          medium: "email",
          recipient: "customer@example.test",
          personId: OPERATOR,
        });
      });
    },
  );

  it.each([
    [null, "delivery"],
    [[], "delivery"],
    [{ medium: "fax" }, "delivery.medium"],
    [{ medium: 1 }, "delivery.medium"],
    [{ medium: "a4", pagePrinterId: null }, "delivery.pagePrinterId"],
    [{ medium: "email", recipient: "bad" }, "delivery.recipient"],
  ])("refuses malformed staged delivery %j without advancing the bill", async (delivery, field) => {
    const billId = await tabWith("Beer");
    const request = {
      revision: 0,
      invoiceType: "F1" as const,
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      delivery,
    };
    await expect(
      setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, request, {
        personId: OPERATOR,
        emailAvailable: true,
      }),
    ).rejects.toMatchObject({ code: "management.request_invalid", params: { field } });
    const [saved] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(saved).toMatchObject({ revision: 0, invoiceType: "F2", invoiceDelivery: null });
  });

  it("refuses staged email when no mail transport is available", async () => {
    const billId = await tabWith("Beer");
    await withDepartmentContact({ email: "dining@example.test", phone: "910000000" }, async () => {
      const request = {
        revision: 0,
        invoiceType: "F1" as const,
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "email", recipient: "valid@example.test" },
      };
      await expect(
        setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, request, {
          personId: OPERATOR,
          emailAvailable: false,
        }),
      ).rejects.toMatchObject({ code: "invoice_delivery.email_unavailable", params: {} });
    });
  });

  describe("email delivery", () => {
    const F1_RECIPIENT = {
      taxId: "B12345674",
      legalName: "Cliente SL",
      address: "2 Main Street, 28013 Madrid, Madrid",
      countryCode: "ES",
    };

    const stageEmail = (billId: string, revision = 0) =>
      setOrderInvoiceChoice(
        suite.db,
        backend,
        venue.cfg,
        billId,
        {
          revision,
          invoiceType: "F1",
          recipient: F1_RECIPIENT,
          delivery: { medium: "email", recipient: " customer@example.test " },
        },
        { personId: OPERATOR, emailAvailable: true },
      );

    it("stages an email choice that names a recipient", async () => {
      await withDepartmentContact({ email: "dining@example.test" }, async () => {
        const billId = await tabWith("Beer");
        expect(await stageEmail(billId)).toBe(1);
        const [saved] = await inTx((tx) =>
          tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        );
        expect(saved!.invoiceDelivery).toEqual({
          medium: "email",
          recipient: "customer@example.test",
          personId: OPERATOR,
        });
      });
    });

    it("refuses with only a venue-wide contact and stages with a department contact", async () => {
      {
        await withDepartmentContact({}, async () => {
          const billId = await tabWith("Beer");
          await expect(stageEmail(billId)).rejects.toMatchObject({
            code: "invoice_delivery.email_unavailable",
            params: {},
          });
          const [saved] = await inTx((tx) =>
            tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
          );
          expect(saved).toMatchObject({ revision: 0, invoiceType: "F2", invoiceDelivery: null });
        });
      }
      {
        await withDepartmentContact({ email: "dining@example.test" }, async () => {
          const billId = await tabWith("Beer");
          expect(await stageEmail(billId)).toBe(1);
        });
      }
    });

    it.each([
      ["only the order's own department", { own: true, fallback: false }, true],
      ["only the default department, as a fallback", { own: false, fallback: true }, true],
      ["neither department", { own: false, fallback: false }, false],
    ] as const)(
      "reads the contact of a non-default order department: %s has one",
      async (_label, contacts, stages) => {
        const billId = await tabWith("Beer");
        const [context] = await inTx((tx) =>
          tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        );
        const [fallback] = await inTx((tx) =>
          tx
            .select({ id: departments.id })
            .from(departments)
            .where(and(eq(departments.isDefault, true))),
        );
        expect(context!.departmentId).toBe(fallback!.id);
        const [own] = await inTx((tx) =>
          tx
            .insert(departments)
            .values({
              name: `Terrace ${randomUUID()}`,
              tradingName: "Terrace",
            })
            .returning(),
        );
        const original = await inTx((tx) => tx.select().from(departments));
        try {
          await inTx(async (tx) => {
            await tx
              .update(workingOrders)
              .set({ departmentId: own!.id })
              .where(eq(workingOrders.id, billId));
            await tx.update(departments).set({
              receiptText: null,
              receiptLogoImageId: null,
              receiptLogoRasters: null,
              receiptUpdatedAt: null,
            });
            if (contacts.own)
              await seedDepartmentReceipt(tx, own!.id, { email: "terrace@example.test" });
            if (contacts.fallback)
              await seedDepartmentReceipt(tx, fallback!.id, { email: "default@example.test" });
          });
          if (stages) {
            expect(await stageEmail(billId)).toBe(1);
          } else {
            await expect(stageEmail(billId)).rejects.toMatchObject({
              code: "invoice_delivery.email_unavailable",
              params: {},
            });
            const [saved] = await inTx((tx) =>
              tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
            );
            expect(saved).toMatchObject({ revision: 0, invoiceType: "F2", invoiceDelivery: null });
          }
        } finally {
          await inTx(async (tx) => {
            await tx
              .update(workingOrders)
              .set({ departmentId: context!.departmentId })
              .where(eq(workingOrders.id, billId));
            await tx.update(departments).set({
              receiptText: null,
              receiptLogoImageId: null,
              receiptLogoRasters: null,
              receiptUpdatedAt: null,
            });
            for (const row of original)
              await tx.update(departments).set(row).where(eq(departments.id, row.id));
            await tx.delete(departments).where(eq(departments.id, own!.id));
          });
        }
      },
    );

    it.each([
      ["a malformed recipient", { recipient: "bad" }, "management.request_invalid"],
      ["no mail transport", { emailAvailable: false }, "invoice_delivery.email_unavailable"],
      ["no department contact", { contact: {} }, "invoice_delivery.email_unavailable"],
      [
        "an empty department contact",
        { contact: { email: "" } },
        "invoice_delivery.email_unavailable",
      ],
      [
        "a malformed department contact",
        { contact: { email: "malformed" } },
        "invoice_delivery.email_unavailable",
      ],
      ["a stale revision", { revision: 5 }, "working_order.out_of_date"],
    ] as const)(
      "refuses an email choice with %s without advancing the bill",
      async (_label, change, code) => {
        const contact = "contact" in change ? change.contact : { email: "dining@example.test" };
        await withDepartmentContact(contact, async () => {
          const billId = await tabWith("Beer");
          await expect(
            setOrderInvoiceChoice(
              suite.db,
              backend,
              venue.cfg,
              billId,
              {
                revision: "revision" in change ? change.revision : 0,
                invoiceType: "F1",
                recipient: F1_RECIPIENT,
                delivery: {
                  medium: "email",
                  recipient: "recipient" in change ? change.recipient : "valid@example.test",
                },
              },
              {
                personId: OPERATOR,
                emailAvailable: "emailAvailable" in change ? change.emailAvailable : true,
              },
            ),
          ).rejects.toMatchObject({ code });
          const [saved] = await inTx((tx) =>
            tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
          );
          expect(saved).toMatchObject({ revision: 0, invoiceType: "F2", invoiceDelivery: null });
        });
      },
    );

    it("reserves a staged email original at paid-bill issuance and keeps it when contacts change", async () => {
      await withDepartmentContact({ email: "dining@example.test" }, async () => {
        const billId = await tabWith("Beer");
        await stageEmail(billId);
        const paymentId = await insertPayment(billId, { applied: 300 });
        const result = await inTx((tx) =>
          completeBillPayment(
            tx,
            { ...fiscal(), admission: testTradingAdmission() },
            venue.cfg,
            paymentId,
            new Date(),
          ),
        );
        expect(result.invoice).toMatchObject({ invoiceType: "F1" });
        const [sale] = await inTx((tx) =>
          tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
        );
        const deliveries = () =>
          inTx((tx) =>
            tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale!.id)),
          );
        const reserved = await deliveries();
        expect(reserved).toEqual([
          expect.objectContaining({
            medium: "email",
            status: "queued",
            designation: "original",
            recipient: "customer@example.test",
            personId: OPERATOR,
          }),
        ]);
        expect(Object.keys(reserved[0]!)).not.toContain("consent");
        {
          await withDepartmentContact({ email: "changed-dining@example.test" }, async () => {
            expect(await deliveries()).toEqual(reserved);
          });
        }
      });
    });
  });

  it("stages a receipt choice explicitly", async () => {
    const billId = await tabWith("Beer");
    const request = {
      revision: 0,
      invoiceType: "F1" as const,
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      delivery: { medium: "receipt" },
    };
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, request);
    const [saved] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(saved!.invoiceDelivery).toEqual({
      medium: "receipt",
      deviceId: venue.cfg.origin.deviceId,
    });
  });

  it.each(["active", "disabled", "missing"] as const)(
    "stages only an active A4 destination: %s",
    async (kind) => {
      const billId = await tabWith("Beer");
      const pagePrinterId = randomUUID();
      if (kind !== "missing")
        await inTx(async (tx) => {
          await insertA4Printer(tx, {
            id: pagePrinterId,
            name: "Office",
            host: pagePrinterId,
            active: kind !== "disabled",
          });
          await tillInvoicePrinter(tx, pagePrinterId);
        });
      const request = {
        revision: 0,
        invoiceType: "F1" as const,
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "a4", pagePrinterId },
      };
      const context = { personId: OPERATOR, emailAvailable: false };
      if (kind === "active") {
        expect(
          await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, request, context),
        ).toBe(1);
        const [saved] = await inTx((tx) =>
          tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        );
        expect(saved!.invoiceDelivery).toEqual({
          medium: "a4",
          pagePrinterId,
          personId: OPERATOR,
          deviceId: venue.cfg.origin.deviceId,
        });
      } else {
        await expect(
          setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, request, context),
        ).rejects.toMatchObject({ code: "invoice_delivery.printer_invalid", params: {} });
        const [saved] = await inTx((tx) =>
          tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
        );
        expect(saved).toMatchObject({ revision: 0, invoiceType: "F2", invoiceDelivery: null });
      }
    },
  );

  it("refuses an A4 choice that comes with no signed-in staff member", async () => {
    const billId = await tabWith("Beer");
    const pagePrinterId = randomUUID();
    await inTx(async (tx) => {
      await insertA4Printer(tx, { id: pagePrinterId, name: "Office", host: pagePrinterId });
      await tillInvoicePrinter(tx, pagePrinterId);
    });
    await expect(
      setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F1",
        recipient: {
          taxId: "B12345674",
          legalName: "Cliente SL",
          address: "2 Main Street, 28013 Madrid, Madrid",
          countryCode: "ES",
        },
        delivery: { medium: "a4", pagePrinterId, personId: OPERATOR },
      }),
    ).rejects.toMatchObject({ code: "management.request_invalid", params: { field: "personId" } });
    const [saved] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(saved).toMatchObject({ revision: 0, invoiceType: "F2", invoiceDelivery: null });
  });

  it.each(["email", "a4"])("refuses %s delivery for a simplified bill", async (medium) => {
    const billId = await tabWith("Beer");
    await expect(
      setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
        revision: 0,
        invoiceType: "F2",
        recipient: null,
        delivery: { medium },
      }),
    ).rejects.toMatchObject({
      code: "management.request_invalid",
      params: { field: "delivery.medium" },
    });
    const [saved] = await inTx((tx) =>
      tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
    );
    expect(saved).toMatchObject({ revision: 0, invoiceType: "F2", invoiceDelivery: null });
  });

  it.each(["email", "a4", "disabled-a4"] as const)(
    "associates the staged %s original with paid-bill issuance and rolls it back with the sale",
    async (kind) => {
      const medium = kind === "email" ? "email" : "a4";
      const billId = await tabWith("Beer");
      const pagePrinterId = randomUUID();
      const expectedJobs = (jobId: string | null) =>
        kind === "a4"
          ? [
              expect.objectContaining({
                id: jobId,
                kind: "a4",
                printerId: pagePrinterId,
                payload: null,
              }),
            ]
          : [];

      await withDepartmentContact({ email: "dining@example.test" }, async () => {
        await inTx(async (tx) => {
          await insertA4Printer(tx, { id: pagePrinterId, name: "Invoice", host: pagePrinterId });
          await tillInvoicePrinter(tx, pagePrinterId);
        });
        await setOrderInvoiceChoice(
          suite.db,
          backend,
          venue.cfg,
          billId,
          {
            revision: 0,
            invoiceType: "F1",
            recipient: {
              taxId: "B12345674",
              legalName: "Cliente SL",
              address: "2 Main Street, 28013 Madrid, Madrid",
              countryCode: "ES",
            },
            delivery:
              medium === "email"
                ? { medium, recipient: "customer@example.test" }
                : { medium, pagePrinterId },
          },
          { personId: OPERATOR, emailAvailable: true },
        );
        if (kind === "disabled-a4") {
          await inTx((tx) =>
            tx.update(printers).set({ active: false }).where(eq(printers.id, pagePrinterId)),
          );
        }
        const paymentId = await insertPayment(billId, { applied: 300 });
        const before = await inTx(async (tx) => ({
          sales: await tx.select().from(sales),
          series: await tx.select(seriesWithNextNumber).from(invoiceSeries),
          deliveries: await tx.select().from(invoiceDeliveries),
          jobs: await tx.select().from(printJobs),
          payment: await tx.select().from(billPayments).where(eq(billPayments.id, paymentId)),
        }));
        const rollback = new Error("synthetic rollback after issue");
        await expect(
          inTx(async (tx) => {
            const result = await completeBillPayment(
              tx,
              { ...fiscal(), admission: testTradingAdmission() },
              venue.cfg,
              paymentId,
              new Date(),
            );
            expect(result.invoice).toMatchObject({ invoiceType: "F1" });
            const [sale] = await tx.select().from(sales).where(eq(sales.workingOrderId, billId));
            const rows = await tx
              .select()
              .from(invoiceDeliveries)
              .where(eq(invoiceDeliveries.saleId, sale!.id));
            expect(rows).toEqual([
              expect.objectContaining({
                saleId: sale!.id,
                medium,
                ...(kind === "disabled-a4"
                  ? { status: "failed", failureCode: "printer_disabled" }
                  : { status: "queued" }),
                designation: "original",
                personId: OPERATOR,
                ...(medium === "email"
                  ? { recipient: "customer@example.test", printerId: null }
                  : { recipient: null, printerId: pagePrinterId }),
              }),
            ]);
            expect(await tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id))).toEqual(
              expectedJobs(rows[0]!.printJobId),
            );
            throw rollback;
          }),
        ).rejects.toBe(rollback);
        expect(
          await inTx(async (tx) => ({
            sales: await tx.select().from(sales),
            series: await tx.select(seriesWithNextNumber).from(invoiceSeries),
            deliveries: await tx.select().from(invoiceDeliveries),
            jobs: await tx.select().from(printJobs),
            payment: await tx.select().from(billPayments).where(eq(billPayments.id, paymentId)),
          })),
        ).toEqual(before);
        const result = await inTx((tx) =>
          completeBillPayment(
            tx,
            { ...fiscal(), admission: testTradingAdmission() },
            venue.cfg,
            paymentId,
            new Date(),
          ),
        );
        expect(result.invoice).toMatchObject({ invoiceType: "F1", total: "3.00" });
        const [sale] = await inTx((tx) =>
          tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
        );
        const deliveries = await inTx((tx) =>
          tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale!.id)),
        );
        expect(deliveries).toHaveLength(1);
        expect(deliveries[0]).toMatchObject({
          medium,
          ...(kind === "disabled-a4"
            ? { status: "failed", failureCode: "printer_disabled" }
            : { status: "queued" }),
          designation: "original",
        });
        await inTx((tx) =>
          issueIfFullyPaid(
            tx,
            { ...fiscal(), admission: testTradingAdmission() },
            venue.cfg,
            billId,
            OPERATOR,
          ),
        );
        expect(
          await inTx((tx) =>
            tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale!.id)),
          ),
        ).toEqual(deliveries);
        expect(
          await inTx((tx) => tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id))),
        ).toEqual(expectedJobs(deliveries[0]!.printJobId));
      });
    },
  );

  describe("an A4 printer the device's profile lists that is not its own invoice printer", () => {
    const fullInvoice = (pagePrinterId: string) => ({
      revision: 0,
      invoiceType: "F1" as const,
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
      delivery: { medium: "a4", pagePrinterId },
    });
    const context = { personId: OPERATOR, emailAvailable: false };

    it("stages the full invoice on it and prints the paid bill's original there", async () => {
      const billId = await tabWith("Beer");
      const office = randomUUID();
      const backOffice = randomUUID();
      await inTx(async (tx) => {
        await insertA4Printer(tx, { id: office, name: "Office", host: office });
        await insertA4Printer(tx, { id: backOffice, name: "Back office", host: backOffice });
        await tillInvoicePrinter(tx, office);
        await listInvoicePrinter(tx, {
          profileId: await tillProfileId(tx),
          pagePrinterId: backOffice,
          isDefault: false,
        });
      });
      expect(
        await setOrderInvoiceChoice(
          suite.db,
          backend,
          venue.cfg,
          billId,
          fullInvoice(backOffice),
          context,
        ),
      ).toBe(1);
      const paymentId = await insertPayment(billId, { applied: 300 });
      await inTx((tx) =>
        completeBillPayment(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          paymentId,
          new Date(),
        ),
      );
      const [sale] = await inTx((tx) =>
        tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
      );
      const rows = await inTx((tx) =>
        tx.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.saleId, sale!.id)),
      );
      expect(rows).toEqual([
        expect.objectContaining({
          medium: "a4",
          status: "queued",
          designation: "original",
          printerId: backOffice,
        }),
      ]);
      expect(
        await inTx((tx) => tx.select().from(printJobs).where(eq(printJobs.saleId, sale!.id))),
      ).toEqual([
        expect.objectContaining({ id: rows[0]!.printJobId, kind: "a4", printerId: backOffice }),
      ]);
    });

    it("still stages on the device's own A4 invoice printer when its profile does not list it", async () => {
      const billId = await tabWith("Beer");
      const office = randomUUID();
      await inTx(async (tx) => {
        await insertA4Printer(tx, { id: office, name: "Office", host: office });
        await unlistInvoicePrinters(tx);
        await tx
          .update(devices)
          .set({ invoicePrinterId: office })
          .where(eq(devices.id, venue.cfg.origin.deviceId));
      });
      expect(
        await setOrderInvoiceChoice(
          suite.db,
          backend,
          venue.cfg,
          billId,
          fullInvoice(office),
          context,
        ),
      ).toBe(1);
      const [saved] = await inTx((tx) =>
        tx.select().from(workingOrders).where(eq(workingOrders.id, billId)),
      );
      expect(saved!.invoiceDelivery).toEqual({
        medium: "a4",
        pagePrinterId: office,
        personId: OPERATOR,
        deviceId: venue.cfg.origin.deviceId,
      });
    });
  });

  /** A bill whose full invoice the till saved as `saved`, paid on another device whose own invoice
   * printer is `payerInvoice`, and whose receipt printer is "payer". */
  async function paidOnAnotherDevice(
    saved: "a4" | "receipt",
    payerInvoice: "office" | "bar" | null,
  ) {
    const billId = await tabWith("Beer");
    const ids = {
      office: randomUUID(),
      backOffice: randomUUID(),
      bar: "",
      payer: "",
    };
    const payer = await inTx(async (tx) => {
      await insertA4Printer(tx, { id: ids.office, name: "Office", host: ids.office });
      await insertA4Printer(tx, {
        id: ids.backOffice,
        name: "Back office",
        host: ids.backOffice,
      });
      await tillInvoicePrinter(tx, ids.backOffice);
      for (const name of ["bar", "payer"] as const) {
        const made = await createPrinter(tx, {
          name,
          transport: "cloud_poll",
          pollId: `poll-${randomUUID()}`,
        });
        ids[name] = made.id;
      }
      const { deviceId } = await seedDevice(tx);
      await tx
        .update(devices)
        .set({
          receiptPrinterId: ids.payer,
          invoicePrinterId: payerInvoice === null ? null : ids[payerInvoice],
        })
        .where(eq(devices.id, deviceId));
      return { ...venue.cfg, origin: deviceOrigin(deviceId) };
    });
    expect(
      await setOrderInvoiceChoice(
        suite.db,
        backend,
        venue.cfg,
        billId,
        {
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "B12345674",
            legalName: "Cliente SL",
            address: "2 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery:
            saved === "a4"
              ? { medium: "a4", pagePrinterId: ids.backOffice }
              : { medium: "receipt" },
        },
        { personId: OPERATOR, emailAvailable: false },
      ),
    ).toBe(1);
    const paymentId = await insertPayment(billId, {
      applied: 300,
      deviceId: payer.origin.deviceId,
    });
    await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        payer,
        paymentId,
        new Date(),
      ),
    );
    const [sale] = await inTx((tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    expect(sale!.deviceId).toBe(payer.origin.deviceId);
    return { billId, ids, payer, sale: sale! };
  }

  const saleJobs = (saleId: string) =>
    inTx((tx) =>
      tx
        .select({ printerId: printJobs.printerId })
        .from(printJobs)
        .where(eq(printJobs.saleId, saleId)),
    );

  /** The receipt printer of the till `venue.cfg` names. */
  const tillReceiptPrinter = async () => {
    const [till] = await inTx((tx) =>
      tx
        .select({ receiptPrinterId: devices.receiptPrinterId })
        .from(devices)
        .where(eq(devices.id, venue.cfg.origin.deviceId!)),
    );
    expect(till!.receiptPrinterId).not.toBeNull();
    return till!.receiptPrinterId!;
  };

  it.each([
    ["a4", "office", { a4: "office" }],
    ["a4", "bar", { receipt: "bar" }],
    ["a4", null, { receipt: "payer" }],
    ["receipt", "office", { a4: "office" }],
  ] as const)(
    "prints a full invoice saved as %s on the till where the paying device prints invoices (its invoice printer, else its receipt printer: %s)",
    async (saved, payerInvoice, expected) => {
      const { billId, ids, payer, sale } = await paidOnAnotherDevice(saved, payerInvoice);
      if ("receipt" in expected)
        await printSaleReceipt({ db: suite.db, backend }, payer, billId, "original");
      const a4 = await inTx((tx) =>
        tx
          .select({ printerId: invoiceDeliveries.printerId })
          .from(invoiceDeliveries)
          .where(and(eq(invoiceDeliveries.saleId, sale.id), eq(invoiceDeliveries.medium, "a4"))),
      );
      const printerId = "a4" in expected ? ids[expected.a4] : ids[expected.receipt];
      expect(a4).toEqual("a4" in expected ? [{ printerId }] : []);
      expect(await saleJobs(sale.id)).toEqual([{ printerId }]);
    },
  );

  it.each(["original", "owed"] as const)(
    "puts a full invoice saved elsewhere on the paying device's receipt printer when it has no invoice printer, whichever till asks for the %s",
    async (mode) => {
      const { billId, ids, sale } = await paidOnAnotherDevice("a4", null);
      expect(await tillReceiptPrinter()).not.toBe(ids.payer);
      await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, mode);
      expect(await saleJobs(sale.id)).toEqual([{ printerId: ids.payer }]);
    },
  );

  it("prints the original of a full invoice saved elsewhere on the asking till's receipt printer when the paying device has no printer for it", async () => {
    const { billId, payer, sale } = await paidOnAnotherDevice("a4", null);
    await inTx((tx) =>
      tx
        .update(devices)
        .set({ receiptPrinterId: null })
        .where(eq(devices.id, payer.origin.deviceId)),
    );
    await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, "original");
    expect(await saleJobs(sale.id)).toEqual([{ printerId: await tillReceiptPrinter() }]);
  });

  it("answers the asking till's own slip printer through a receipt lookup that prints on the paying device", async () => {
    const { ids, payer } = await paidOnAnotherDevice("a4", null);
    await inTx(async (tx) => {
      await tx
        .update(devices)
        .set({ paymentSlipPrinterId: ids.bar })
        .where(eq(devices.id, payer.origin.deviceId));
      const own = await printerLookup(tx, venue.cfg.origin)("payment_slip");
      expect(own).toBeDefined();
      expect(own!.id).not.toBe(ids.bar);
      const paying = (await printerLookup(tx, payer.origin)("receipt"))!;
      const used = { medium: "receipt", receiptDeviceId: payer.origin.deviceId } as const;
      for (const lookup of [
        usedReceiptLookup(tx, venue.cfg, used, printerLookup(tx, venue.cfg.origin)),
        receiptPrinterLookup(tx, venue.cfg, paying),
      ]) {
        expect((await lookup("receipt"))?.id).toBe(ids.payer);
        expect((await lookup("payment_slip"))?.id).toBe(own!.id);
      }
    });
  });

  it.each([
    ["owed", "payer"],
    ["original", "till"],
  ] as const)(
    "puts the %s of a full invoice saved elsewhere, whose paying device's receipt printer is switched off, on the %s's receipt printer",
    async (mode, expected) => {
      const { billId, ids, sale } = await paidOnAnotherDevice("a4", null);
      await inTx((tx) =>
        tx.update(printers).set({ active: false }).where(eq(printers.id, ids.payer)),
      );
      await printSaleReceipt({ db: suite.db, backend }, venue.cfg, billId, mode);
      const printerId = expected === "payer" ? ids.payer : await tillReceiptPrinter();
      expect(await saleJobs(sale.id)).toEqual([{ printerId }]);
    },
  );

  /** A phone that may print receipts, whose own receipt printer is Terrace and whose profile lists
   * the receipt printer Bar for invoices, saves a full invoice on Bar; `gone` then happens to Bar,
   * the phone pays, and the device `askedBy` names asks for the original as `mode`. */
  async function phonePaysOnBar(
    gone?: "switched off" | "deleted" | "taken off the list",
    {
      askedBy = "phone",
      mode = "original",
    }: { askedBy?: "phone" | "till"; mode?: "original" | "owed" } = {},
  ) {
    const billId = await tabWith("Beer");
    const { phone, ids } = await inTx(async (tx) => {
      const receipt = (name: string) =>
        createPrinter(tx, { name, transport: "cloud_poll", pollId: `poll-${randomUUID()}` });
      const ids = { bar: (await receipt("Bar")).id, terrace: (await receipt("Terrace")).id };
      const { deviceId, profileId } = await seedDevice(tx, {
        formFactor: "pos",
        capabilities: ["print-receipt"],
      });
      await tx
        .update(devices)
        .set({ receiptPrinterId: ids.terrace })
        .where(eq(devices.id, deviceId));
      await listInvoicePrinter(tx, { profileId, printerId: ids.bar, isDefault: false });
      return { phone: { ...venue.cfg, origin: deviceOrigin(deviceId), profileId }, ids };
    });
    expect(
      await setOrderInvoiceChoice(
        suite.db,
        backend,
        phone,
        billId,
        {
          revision: 0,
          invoiceType: "F1",
          recipient: {
            taxId: "B12345674",
            legalName: "Cliente SL",
            address: "2 Main Street, 28013 Madrid, Madrid",
            countryCode: "ES",
          },
          delivery: { medium: "receipt", printerId: ids.bar },
        },
        { personId: OPERATOR, emailAvailable: false },
      ),
    ).toBe(1);
    await inTx(async (tx) => {
      if (gone === "switched off")
        await tx.update(printers).set({ active: false }).where(eq(printers.id, ids.bar));
      if (gone === "deleted")
        await tx
          .update(printers)
          .set({ active: false, deletedAt: new Date().toISOString() })
          .where(eq(printers.id, ids.bar));
      if (gone === "taken off the list")
        await tx
          .update(deviceProfiles)
          .set({ printerLists: sql`json_remove(${deviceProfiles.printerLists}, '$.invoice')` })
          .where(eq(deviceProfiles.id, phone.profileId));
    });
    const paymentId = await insertPayment(billId, {
      applied: 300,
      deviceId: phone.origin.deviceId,
    });
    await inTx((tx) =>
      completeBillPayment(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        phone,
        paymentId,
        new Date(),
      ),
    );
    await printSaleReceipt(
      { db: suite.db, backend },
      askedBy === "phone" ? phone : venue.cfg,
      billId,
      mode,
      { personId: OPERATOR },
    );
    const [sale] = await inTx((tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, billId)),
    );
    const jobs = await saleJobs(sale!.id);
    return { phone, ids, sale: sale!, jobs };
  }

  it("prints a full invoice the paying phone saved on a receipt printer on that printer", async () => {
    const { ids, sale, jobs } = await phonePaysOnBar();
    expect(jobs).toEqual([{ printerId: ids.bar }]);
    expect(await inTx((tx) => readOriginalReceiptPrint(tx, sale.id))).toEqual({
      status: "queued",
      jobId: expect.any(String),
      canRetry: false,
    });
  });

  it.each(["switched off", "deleted", "taken off the list"] as const)(
    "prints a full invoice saved on a receipt printer since %s on the paying phone's own receipt printer, and names both",
    async (gone) => {
      const { ids, sale, jobs } = await phonePaysOnBar(gone);
      expect(jobs).toEqual([{ printerId: ids.terrace }]);
      expect(await inTx((tx) => readOriginalReceiptPrint(tx, sale.id))).toEqual({
        status: "queued",
        jobId: expect.any(String),
        canRetry: false,
        fallback: { chosen: "Bar", printer: "Terrace" },
      });
    },
  );

  it.each(["original", "owed"] as const)(
    "prints the %s of a full invoice the paying phone saved on a receipt printer since switched off on the phone's own receipt printer when the till asks, and names both",
    async (mode) => {
      const { ids, sale, jobs } = await phonePaysOnBar("switched off", { askedBy: "till", mode });
      expect(await tillReceiptPrinter()).not.toBe(ids.terrace);
      expect(jobs).toEqual([{ printerId: ids.terrace }]);
      expect(await inTx((tx) => readOriginalReceiptPrint(tx, sale.id))).toEqual({
        status: "queued",
        jobId: expect.any(String),
        canRetry: false,
        fallback: { chosen: "Bar", printer: "Terrace" },
      });
    },
  );

  it("retries a failed original on the chosen receipt printer from the phone that saved it", async () => {
    const { phone, ids, sale } = await phonePaysOnBar();
    await inTx((tx) =>
      tx
        .update(printJobs)
        .set({ status: "failed", attempts: MAX_DELIVERY_ATTEMPTS })
        .where(eq(printJobs.saleId, sale.id)),
    );
    const state = (await inTx(async (tx) => {
      const own = await resolveInvoicePrinter(tx, phone.origin);
      return readInvoiceDeliveryState(tx, sale.id, {
        emailAvailable: false,
        printers: async () => (own === undefined ? [] : [own]),
      });
    }))!;
    expect(state.receipt).toMatchObject({ status: "failed", canRetry: true });
    expect(state.receiptPrinterWithdrawn).toBe(false);
    await inTx((tx) => resendPrintJob(tx, (state.receipt as { jobId: string }).jobId));
    expect(await saleJobs(sale.id)).toEqual([{ printerId: ids.bar }, { printerId: ids.bar }]);
  });

  it("files a saved full-invoice choice through the full series when its bill is paid", async () => {
    const billId = await tabWith("Beer");
    await setOrderInvoiceChoice(suite.db, backend, venue.cfg, billId, {
      revision: 0,
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName: "Cliente SL",
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    await insertPayment(billId, {
      applied: 300,
      state: "received",
      receivedAt: new Date().toISOString(),
    });

    const issued = await inTx((tx) =>
      issueIfFullyPaid(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        OPERATOR,
      ),
    );

    expect(issued).toMatchObject({ invoiceType: "F1" });

    const [filed] = await inTx((tx) =>
      tx
        .select({
          purpose: invoiceSeries.purpose,
          taxId: sales.counterpartyTaxId,
          legalName: sales.counterpartyLegalName,
          address: sales.counterpartyAddress,
        })
        .from(sales)
        .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
        .where(eq(sales.workingOrderId, billId)),
    );
    expect(filed).toEqual({
      purpose: "full",
      taxId: "B12345674",
      legalName: "Cliente SL",
      address: "2 Main Street, 28013 Madrid, Madrid",
    });
  });

  it("files nothing more for a bill already settled", async () => {
    const billId = await tabWith("Beer");
    const paid = await take(billId, cash("3.00"));
    expect(paid.invoice).toBeDefined();
    expect(paid.invoice!.qrText).toEqual({ caption: "QR tributario:", legend: "VERI*FACTU" });

    const again = await inTx((tx) =>
      issueIfFullyPaid(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        OPERATOR,
      ),
    );

    expect(again).toBeNull();
    expect(
      await inTx((tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId))),
    ).toHaveLength(1);
  });

  it("files no invoice for a bill whose lines and money are both gone", async () => {
    const billId = await tabWith("Beer");
    const paid = await take(billId, cash("1.00"));
    await inTx((tx) =>
      tx.insert(refunds).values({
        billPaymentId: paid.payment.id,
        ...billRefundFields(tx, venue.cfg.nodeId, paid.payment.id),
        submissionId: randomUUID(),
        fingerprint: "f",
        appliedAmount: 100,
        reason: "error",
        authorizedBy: OPERATOR,
        requestedBy: OPERATOR,
        source: venue.cfg.origin.source,
        deviceId: venue.cfg.origin.deviceId,
        state: "completed",
        completedAt: new Date().toISOString(),
      }),
    );
    await inTx((tx) => cancelLine(tx, venue.cfg, billId, 1));

    const issued = await inTx((tx) =>
      issueIfFullyPaid(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        OPERATOR,
      ),
    );

    expect(issued).toBeNull();
    expect(await statusOf(billId)).toBe("open");
    expect(
      await inTx((tx) => tx.select().from(sales).where(eq(sales.workingOrderId, billId))),
    ).toEqual([]);
  });

  it("files a card payment no provider row stands behind as a card tender, linking nothing", async () => {
    const billId = await tabWith("Beer");
    const paymentId = await insertPayment(billId, {
      applied: 300,
      state: "received",
      receivedAt: new Date().toISOString(),
    });

    const issued = await inTx((tx) =>
      issueIfFullyPaid(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        OPERATOR,
      ),
    );

    expect(issued).toMatchObject({ total: "3.00" });
    expect(await statusOf(billId)).toBe("settled");
    const [tender] = suite.db.all<{ method: string; amount: number; bill_payment_id: string }>(
      sql`select t.method, t.amount, t.bill_payment_id from tenders t
          join sales s on s.id = t.sale_id where s.working_order_id = ${billId}`,
    );
    expect(tender).toEqual({ method: "card", amount: 300, bill_payment_id: paymentId });
    expect(
      await inTx((tx) => tx.select().from(payments).where(eq(payments.workingOrderId, billId))),
    ).toEqual([]);
  });

  it.each(["es-ES", "en-GB"])(
    "prints a requested slip for each card payment, each with its own tip (config %s)",
    async (locale) => {
      const billId = await tabWith("Steak", "Cake");
      const before = await inTx((tx) => tx.select({ id: printJobs.id }).from(printJobs));

      const settingsReads = async (bill: string, printCardSlip: boolean) => {
        const selects = vi.spyOn(suite.db, "select");
        try {
          await cardsWithSlips(
            bill,
            { ...venue.cfg, locale },
            [
              { applied: "20.00", tip: "0.00" },
              { applied: "23.00", tip: "2.00" },
            ],
            printCardSlip,
          );
          return selects.mock.calls.filter(
            ([fields]) =>
              fields !== undefined &&
              "document" in fields &&
              (fields.document as { module?: unknown })?.module === settings.module,
          ).length;
        } finally {
          selects.mockRestore();
        }
      };
      const unasked = await settingsReads(await tabWith("Steak", "Cake"), false);
      expect(await slipsSince(before)).toHaveLength(0);
      expect(await settingsReads(billId, true)).toBe(unasked);
      expect(await statusOf(billId)).toBe("settled");

      const printed = await slipsSince(before);
      expect(printed).toHaveLength(2);
      // In the order the money moved: the €20.00 card with no tip, then the €23.00 one with its tip.
      expect(printed[0]).toContain("20,00");
      expect(printed[0]).not.toContain("Propina");
      expect(printed[1]).toContain("23,00");
      expect(printed[1]).toContain("Propina");
    },
  );
});

describe("the receipt's payments, taken within one millisecond", () => {
  const AMOUNTS = [100, 200, 300, 400, 500, 2800];

  async function tenderLinesOf(billId: string) {
    const [sale] = await inTx((tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, billId)),
    );
    return inTx((tx) => readBillTenderLines(tx, brandSaleId(sale!.id)));
  }

  it("lists the payments in the order they were taken", async () => {
    const billId = await tabWith("Steak", "Cake");
    const start = Date.now();
    const receivedAt = new Date(start + AMOUNTS.length).toISOString();
    const paymentId = descendingIds();
    for (const [taken, applied] of AMOUNTS.entries()) {
      await insertPayment(billId, {
        id: paymentId(),
        applied,
        state: "received",
        createdAt: new Date(start + taken).toISOString(),
        receivedAt,
      });
    }

    const restoreIds = mockRowIdOrder("descending");
    try {
      await inTx((tx) =>
        issueIfFullyPaid(
          tx,
          { ...fiscal(), admission: testTradingAdmission() },
          venue.cfg,
          billId,
          OPERATOR,
        ),
      );
    } finally {
      restoreIds();
    }

    const tenderIdsTaken = (
      await inTx((tx) =>
        tx
          .select({ id: tenders.id })
          .from(tenders)
          .innerJoin(billPayments, eq(billPayments.id, tenders.billPaymentId))
          .where(eq(billPayments.workingOrderId, billId))
          .orderBy(billPayments.createdAt),
      )
    ).map((row) => row.id);
    // Sorting by tender id, the old tie-break, would reverse the taking order.
    expect(tenderIdsTaken).toEqual([...tenderIdsTaken].sort().reverse());
    expect((await tenderLinesOf(billId)).map((line) => line.amount)).toEqual(
      AMOUNTS.map((cents) => (cents / 100).toFixed(2)),
    );
  });

  it("lists a payment's refunds in the order they were asked for", async () => {
    const billId = await tabWith("Steak", "Cake");
    const refunded = AMOUNTS.reduce((sum, cents) => sum + cents, 0);
    const paymentId = await insertPayment(billId, {
      applied: 4300 + refunded,
      state: "received",
      receivedAt: new Date().toISOString(),
    });
    const completedAt = new Date().toISOString();
    const refundId = descendingIds();
    for (const appliedAmount of AMOUNTS) {
      await inTx((tx) =>
        tx.insert(refunds).values({
          id: refundId(),
          billPaymentId: paymentId,
          ...billRefundFields(tx, venue.cfg.nodeId, paymentId),
          submissionId: randomUUID(),
          fingerprint: "f",
          appliedAmount,
          reason: "error",
          authorizedBy: OPERATOR,
          requestedBy: OPERATOR,
          source: venue.cfg.origin.source,
          deviceId: venue.cfg.origin.deviceId,
          state: "completed",
          completedAt,
        }),
      );
    }

    await inTx((tx) =>
      issueIfFullyPaid(
        tx,
        { ...fiscal(), admission: testTradingAdmission() },
        venue.cfg,
        billId,
        OPERATOR,
      ),
    );

    const [line] = await tenderLinesOf(billId);
    expect(line!.refunds.map((refund) => refund.amount)).toEqual(
      AMOUNTS.map((cents) => (cents / 100).toFixed(2)),
    );
  });
});

describe("the bill's payments, taken within one millisecond", () => {
  const AMOUNTS = [100, 200, 300, 400, 500, 2800];
  const decimals = AMOUNTS.map((cents) => (cents / 100).toFixed(2));

  it("shows the bill's payments in the order they were taken", async () => {
    const billId = await tabWith("Steak", "Cake");
    const at = new Date().toISOString();
    const paymentId = descendingIds();
    for (const applied of AMOUNTS) {
      await insertPayment(billId, {
        id: paymentId(),
        applied,
        state: "received",
        createdAt: at,
        receivedAt: at,
      });
    }

    const balance = await inTx((tx) => readBillBalance(tx, billId));

    expect(balance.payments.map((payment) => payment.applied)).toEqual(decimals);
  });

  it("shows a payment's refunds in the order they were asked for", async () => {
    const billId = await tabWith("Steak", "Cake");
    const at = new Date().toISOString();
    await insertPayment(billId, {
      applied: 4300 + AMOUNTS.reduce((sum, cents) => sum + cents, 0),
      state: "received",
      receivedAt: at,
    });
    const [payment] = (await inTx((tx) => readBillBalance(tx, billId))).payments;
    const refundId = descendingIds();
    for (const appliedAmount of AMOUNTS) {
      await inTx((tx) =>
        tx.insert(refunds).values({
          id: refundId(),
          billPaymentId: payment!.id,
          ...billRefundFields(tx, venue.cfg.nodeId, payment!.id),
          submissionId: randomUUID(),
          fingerprint: "f",
          appliedAmount,
          reason: "error",
          authorizedBy: OPERATOR,
          requestedBy: OPERATOR,
          source: venue.cfg.origin.source,
          deviceId: venue.cfg.origin.deviceId,
          state: "completed",
          createdAt: at,
          completedAt: at,
        }),
      );
    }

    const balance = await inTx((tx) => readBillBalance(tx, billId));

    expect(balance.payments[0]!.refunds.map((refund) => refund.appliedAmount)).toEqual(decimals);
  });

  it("prints the card slips in the order the cards were taken", async () => {
    const billId = await tabWith("Steak", "Cake");
    const before = await inTx((tx) => tx.select({ id: printJobs.id }).from(printJobs));

    await cardsWithSlips(billId, venue.cfg, [
      { applied: "23.00", tip: "2.00" },
      { applied: "20.00", tip: "0.00" },
    ]);

    const printed = await slipsSince(before);
    expect(printed).toHaveLength(2);
    expect(printed[0]).toContain("23,00");
    expect(printed[0]).toContain("Propina");
    expect(printed[1]).toContain("20,00");
    expect(printed[1]).not.toContain("Propina");
  });
});

describe("bill answer receipt presentation", () => {
  it("resolves live department settings on direct bill issuance and resultOf replay", async () => {
    const billId = await tabWith("Beer");
    const departmentId = await invoiceContactDepartment();
    const [original] = await inTx((tx) =>
      tx.select().from(departments).where(eq(departments.id, departmentId)),
    );
    try {
      await inTx((tx) =>
        seedDepartmentReceipt(tx, departmentId, {
          operationDescription: "Restaurant",
          headerSubtitle: { "es-ES": "Bill subtitle" },
          printAddress: false,
        }),
      );
      const request = cash("3.00");
      const first = await take(billId, request);
      expect(first.invoice?.receiptTrim).toEqual({ headerSubtitle: "Bill subtitle" });
      expect(first.invoice?.receiptSettings).toEqual({ printAddress: false });
      await inTx((tx) =>
        tx.update(departments).set({ receiptText: {} }).where(eq(departments.id, departmentId)),
      );
      const replay = await take(billId, request);
      expect(replay.invoice?.receiptTrim).toEqual({});
      expect(replay.invoice?.receiptSettings).toEqual({ printAddress: false });
      expect(replay.invoice?.invoiceNumber).toBe(first.invoice?.invoiceNumber);
      expect(replay.invoice?.tender).toEqual(first.invoice?.tender);
      expect(replay.payment).toEqual(first.payment);
      expect(replay.balance).toEqual(first.balance);
    } finally {
      if (original === undefined)
        await inTx((tx) =>
          tx
            .update(departments)
            .set({
              receiptText: null,
              receiptLogoImageId: null,
              receiptLogoRasters: null,
              receiptUpdatedAt: null,
            })
            .where(eq(departments.id, departmentId)),
        );
      else
        await inTx((tx) =>
          tx
            .update(departments)
            .set({
              receiptText: original.receiptText,
              receiptLogoImageId: original.receiptLogoImageId,
              receiptLogoRasters: original.receiptLogoRasters,
              receiptUpdatedAt: original.receiptUpdatedAt,
            })
            .where(eq(departments.id, departmentId)),
        );
    }
  });
});

async function invoiceContactDepartment() {
  const rows = await inTx((tx) =>
    tx.select({ id: departments.id, isDefault: departments.isDefault }).from(departments),
  );
  return rows.find((row) => row.isDefault)!.id;
}

it("marks the simulator payment in the settled bill's customer document", async () => {
  const billId = await tabWith("Beer");
  const result = await takeReaderBillPayment(
    {
      ...fiscal(),
      admission: testTradingAdmission(),
      provider: new SimulatorPaymentProvider(suite.db),
    },
    { ...venue.cfg, practiceMode: true },
    billId,
    cash("3.00", { method: "card", tendered: undefined }),
    venue.operator,
  );
  expect(result.invoice?.simulatedCardPayment).toBe(true);
});
