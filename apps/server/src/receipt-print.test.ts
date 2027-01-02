import { enqueueReceiptReprint } from "./receipt-again.js";
import { fillCapturedCard, payments, SimulatorPaymentProvider } from "@waitron/payments";
import { seedHeldReader } from "@waitron/payments/test/seed.js";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { ensureOperator } from "./testing/cancel-line.js";
import { holdPrinterForTest, seriesWithNextNumber } from "@waitron/db/testing/seed.js";
import { seedPhotoMetadata } from "@waitron/db/testing/seed.js";
import {
  seedDeviceProfiles,
  seedVenueSettings,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { writeContentLanguages } from "@waitron/menu";
import { kitchenTicketWords } from "./i18n/kitchen-ticket.js";
import { deletePrinter } from "./printer-delete.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { placeOrder } from "./testing/order-writer-fixture.js";
import { recordSale } from "@waitron/core";
import { reserveInvoiceDelivery } from "./invoice-delivery.js";
import { resendInvoicePrintJob } from "./invoice-print.js";
import { reserveStagedInvoiceDelivery } from "./invoice-choice-delivery.js";
import { issueOrderInvoice } from "./testing/issue-order.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { prepareImage, uploadImage, saveImage, renderRendition } from "@waitron/media";
import { drawLogoRasters } from "./receipt-logo.js";
import { and, eq, inArray, sql } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import type { Transaction } from "@waitron/db";
import * as database from "@waitron/db";
import * as receiptTicket from "./receipt-ticket.js";
import { VENUE_SERVICE } from "./modules.js";
import {
  devices,
  diningTables,
  drawerOpens,
  invoiceDeliveries,
  invoiceSeries,
  isReceiptPrinter,
  mediaImages,
  tenders,
  workingOrders,
  nowIso,
  partyTables,
  printers,
  printJobs,
  readTaxpayer,
  receiptRollColumns,
  sales,
  taxpayer,
  withTransaction,
  floorZones,
  nextInvoiceNumberOf,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { insertA4Printer, setPrinterListsForTest } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { departments, createDepartment } from "@waitron/venue-service";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  createProduct,
  listAvailableProducts,
  readSavedContentLanguages,
} from "@waitron/menu";
import type { AvailableProduct } from "@waitron/menu";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import { verifactuRecords } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { hashPassword, hashPin, persons } from "@waitron/identity";
import { provisionTestVenue } from "./testing/provision-test-venue.js";
import type { VenueResult } from "@waitron/provisioning";
import {
  createPrinter,
  updatePrinter,
  MAX_DELIVERY_ATTEMPTS,
  resendPrintJob,
} from "@waitron/printing";
import { NetworkTcpTransport, UsbTransport } from "@waitron/print-agent";
import {
  nodeId as brandNodeId,
  seriesId as brandSeriesId,
  deviceOrigin,
  workingOrderId as brandWorkingOrderId,
  jobOrigin,
  type ReceiptLogoRasters,
} from "@waitron/shared";
import { deploymentEnvironment } from "./config.js";
import { ALL_MODULES } from "./modules.js";
import type { OrderFlow } from "./testing/bill-payment-fixture.js";
import type { DeviceRequestConfig } from "./trading-context.js";

import { printSaleReceipt, readSettledTicket, reprintSale } from "./till-sale.js";
import { createOpenOrder, parkOrder } from "./working-order-open.js";
import { createTable } from "./testing/live-table.js";
import {
  payCounterBasket,
  payFreshCounterInCash,
  paySavedBillInCash,
  takeBillPayment,
  takeReaderPaymentWithRecovery,
} from "./testing/bill-payment-fixture.js";
import {
  DRAWER_KICK,
  layOutSaleReceipt,
  enqueueCollectionTicket,
  enqueueOriginalReceipt,
  enqueueSaleReceipt,
  printerLookup,
  resolveDrawerAssignment,
  resolveInvoicePrinter,
  resolvePaymentSlipPrinter,
  resolveReceiptPrinter,
  saleReceiptLayout,
} from "./receipt-print.js";
import {
  decodeTicket,
  opensDrawer,
  printedCommands,
  printedLines,
} from "./testing/decode-ticket.js";
import { enabledModules, fiscalSlot, parseModuleConfig } from "@waitron/module";
import { venueModuleConfig } from "./provision.js";
import { offerProducts } from "./testing/zone-offers.js";
import {
  putThemeInUse,
  saveThemeThroughRoute,
  THEME_DOTS,
  UNTRUSTED_CASES,
} from "./testing/theme-logo.js";
import { WAITRON_CHOICES } from "@waitron/ui-core/theme";
import {
  inTx,
  join,
  nameParty,
  orderForParty,
  partyRow,
  pay,
  revisionOf,
  seat,
  setupPartyVenue,
  split,
} from "./testing/party-venue.js";
import { setPartyGuestCount } from "./parties.js";
import { readReceiptOrder } from "./receipt-order.js";
import { openPartyTab } from "./testing/serve-line.js";
import { printingAlertSource } from "./alert-sources.js";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { deviceRequestCfg, openTillSession } from "./testing/session-device.js";
import { seedDevice } from "@waitron/db/testing/seed.js";
import { CAPABILITY_FLAGS } from "@waitron/layouts";
import type { TradingContext } from "./trading-context.js";

/**
 * PRINTING NEVER OPENS THE DRAWER (CLAUDE.md §5): a receipt is a `document` job carrying no drawer
 * command, the kick is a separate `drawer` job, and a cash or hand-keyed card payment writes its own
 * audit row.
 * NEVER-BLOCK: a broken or absent receipt printer never delays or fails a sale. Each test asserts
 * the fiscal record still lands, and the printer transports' `send` — the hardware entry points —
 * are spied to show the sale path delivers nothing.
 */
const LOCALE = "es-ES";
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

// The acting operator recorded in `drawer_opens.person_id`.
const OPERATOR = "cccccccc-0000-4000-8000-000000000001";

let backend: FiscalBackend;
let clock: TrustedClock;
let netSend: MockInstance;
let usbSend: MockInstance;

/** An already-anchored wall clock; `recordSale` reads `now()` once and never anchors. */
function systemClock(): TrustedClock {
  return {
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
      throw new Error("receipt-print.test: anchor() is not used by recordSale");
    },
    currentAnchor: () => null,
  };
}

let taxIdCounter = 0;
function nextTaxId(): string {
  taxIdCounter += 1;
  return nifWithControlLetter(60_000_000 + taxIdCounter);
}

function tillConfigFromVenue(venue: VenueResult): TradingContext {
  return {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
}

/**
 * A fresh chained venue and a one-`each`-product menu (1.50 gross), offered in
 * the counter zone under `orderFlow`.
 */
async function setupVenue(orderFlow: OrderFlow = "prepay"): Promise<{
  cfg: DeviceRequestConfig;
  each: AvailableProduct & { menuItemId: string };
  zoneId: string;
}> {
  const venue = await provisionTestVenue(suite.db, {
    taxId: nextTaxId(),
    legalName: "Receipt Deli Ltd",
    admin: {
      pinHash: hashPin("1234"),
      passwordHash: hashPassword("dashPass123"),
    },
  });

  const cfg = await deviceRequestCfg(suite.db, tillConfigFromVenue(venue));
  const { available, offers } = await withTransaction(suite.db, async (tx) => {
    await ensureOperator(tx, OPERATOR);
    const cat = await createMenu(tx, { name: "Delicatessen" });
    const drinksCategory = await createCategory(tx, { name: "Drinks" });
    await createProduct(tx, {
      categoryId: drinksCategory.id,
      name: "Mineral water",
      pricingUnit: "each",
      unitPrice: "1.50",
    });
    await assignMenuToVenue(tx, cat.id);
    return {
      available: (await listAvailableProducts(tx)).products,
      offers: await offerProducts(tx, {
        orderStart: "counter",
        paidWhen: orderFlow,
      }),
    };
  });
  const each = available.find((p) => p.pricingUnit === "each")!;
  const [{ departmentId }] = await suite.db
    .select({ departmentId: floorZones.departmentId })
    .from(floorZones)
    .where(eq(floorZones.id, offers.zoneId));
  await storeDepartmentReceipt(departmentId!, {});
  return { cfg, each: { ...each, menuItemId: offers.offerFor(each.id) }, zoneId: offers.zoneId };
}

async function storeDepartmentReceipt(
  departmentId: string,
  decoration: Record<string, unknown>,
  logoRasters: ReceiptLogoRasters | null = null,
) {
  const receipt = { operationDescription: "On-premises sale", ...decoration };
  if (typeof decoration.logo === "string") {
    const [image] = await suite.db
      .select({ id: mediaImages.id })
      .from(mediaImages)
      .where(eq(mediaImages.filename, decoration.logo));
    if (!image) await seedPhotoMetadata(suite.db, { filename: decoration.logo, names: {} });
  }
  await seedDepartmentReceipt(suite.db, departmentId, receipt, logoRasters);
}

/**
 * A receipt printer. `network_tcp` makes the transport spy cover its delivery path — a `cloud_poll`
 * printer is driven by neither adapter, so the spy would be vacuous. `192.0.2.1` is TEST-NET-1 (RFC
 * 5737, unroutable).
 */
async function makePrinter({
  active = true,
  transport = "cloud_poll" as "cloud_poll" | "network_tcp",
  hasCashDrawer = true,
} = {}): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const { id } = await createPrinter(
      tx,
      transport === "network_tcp"
        ? { name: "Receipts", transport: "network_tcp", host: "192.0.2.1", hasCashDrawer }
        : {
            name: "Receipts",
            transport: "cloud_poll",
            pollId: `poll-${randomUUID()}`,
            hasCashDrawer,
          },
    );
    if (!active) await updatePrinter(tx, id, { active: false });
    return id;
  });
}

async function configureReceipt(
  cfg: DeviceRequestConfig,
  opts: { printerId?: string | null },
): Promise<void> {
  await withTransaction(suite.db, async (tx) => {
    if (opts.printerId !== undefined) {
      await tx
        .update(devices)
        .set({
          receiptPrinterId: opts.printerId,
          paymentSlipPrinterId: opts.printerId,
          cashDrawerPrinterId: opts.printerId,
        })
        .where(eq(devices.id, cfg.origin.deviceId));
    }
  });
}

/** Every capability but the drawer. */
const NO_DRAWER_CAPABILITY = CAPABILITY_FLAGS.filter((flag) => flag !== "open-cash-drawer");

async function deviceWithout(
  cfg: DeviceRequestConfig,
  capability: string,
): Promise<DeviceRequestConfig> {
  const { deviceId } = await seedDevice(suite.db, {
    capabilities: CAPABILITY_FLAGS.filter((flag) => flag !== capability),
  });
  return { ...cfg, origin: deviceOrigin(deviceId) };
}

async function printJobsFor(): Promise<
  { printerId: string; status: string; payload: Uint8Array }[]
> {
  return withTransaction(suite.db, async (tx) => {
    return (
      await tx
        .select({
          printerId: printJobs.printerId,
          status: printJobs.status,
          payload: printJobs.payload,
        })
        .from(printJobs)
    ).map((job) => ({ ...job, payload: job.payload! }));
  });
}

async function drawerOpensFor(): Promise<
  {
    reason: string;
    saleId: string | null;
    personId: string;
    deviceId: string | null;
    printerId: string | null;
  }[]
> {
  return withTransaction(suite.db, async (tx) => {
    return tx
      .select({
        reason: drawerOpens.reason,
        saleId: sql<string | null>`coalesce(${drawerOpens.saleId}, ${tenders.saleId})`,
        personId: drawerOpens.personId,
        deviceId: drawerOpens.deviceId,
        printerId: drawerOpens.printerId,
      })
      .from(drawerOpens)
      .leftJoin(tenders, eq(tenders.billPaymentId, drawerOpens.billPaymentId));
  });
}

async function fiscalRecordCount(): Promise<number> {
  return withTransaction(suite.db, async (tx) => {
    const rows = await tx.select().from(verifactuRecords);
    return rows.length;
  });
}

/** A department's own logo pictures: bytes `[255, 255]` on 58 mm and `[255, 255, 255]` on 80 mm. */
const OWN_PAIR = {
  "58mm": { widthDots: 16, heightDots: 1, data: "//8=" },
  "80mm": { widthDots: 24, heightDots: 1, data: "////" },
};

/** A receipt job's logo pictures: its `GS v 0` raster images after the QR. */
function logos(payload: Uint8Array): number[][] {
  return printedCommands(payload)
    .filter((c) => c.name === "GS v 0" && c.text === undefined)
    .slice(1)
    .map((c) => [...c.bytes.subarray(8)]);
}

/** The one filed sale's id; the database is emptied after each test. */
async function onlySaleId(): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const rows = await tx.select({ id: sales.id }).from(sales);
    return rows[0]!.id;
  });
}

beforeAll(() => {
  clock = systemClock();
  backend = new VerifactuBackend({
    clock,
    db: suite.db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
});

// Spied for every test: no test may open a socket or write a device on the sale path.
beforeAll(() => {
  netSend = vi.spyOn(NetworkTcpTransport.prototype, "send");
  usbSend = vi.spyOn(UsbTransport.prototype, "send");
});
afterEach(() => {
  netSend.mockClear();
  usbSend.mockClear();
});

const deps = () => ({ db: suite.db, backend, clock });

async function counterOperator(cfg: DeviceRequestConfig) {
  const sessionId = await openTillSession(suite.db, {
    deviceId: cfg.origin.deviceId,
    personId: OPERATOR,
  });
  return { personId: OPERATOR, sessionId };
}

describe("the words around a receipt's QR come from the venue's fiscal backend", () => {
  async function sellOnce(backendForSale: FiscalBackend) {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    const workingOrderId = randomUUID();
    const ticket = await payFreshCounterInCash(
      { admission: testTradingAdmission(), db: suite.db, backend: backendForSale, clock },
      cfg,
      await counterOperator(cfg),
      workingOrderId,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "5.00",
    );
    const saleId = await onlySaleId();
    await withTransaction(suite.db, (tx) => enqueueOriginalReceipt(tx, cfg, ticket, saleId));
    const papers = (await printJobsFor()).map((job) => new Uint8Array(job.payload));
    const receipt = papers.find((payload) => decodeTicket(payload).includes("TOTAL"))!;
    return { ticket, lines: printedLines(receipt).map((line) => line.trim()) };
  }

  it("prints the Veri*Factu backend's caption above the QR and its legend under it, first", async () => {
    const { ticket, lines } = await sellOnce(backend);
    expect(ticket.qr).not.toBe("");
    expect(ticket.qrText).toEqual({ caption: "QR tributario:", legend: "VERI*FACTU" });
    expect(lines.indexOf("QR tributario:")).toBe(0);
    expect(lines.indexOf("VERI*FACTU")).toBeGreaterThan(0);
    expect(lines.indexOf("VERI*FACTU")).toBeLessThan(
      lines.findIndex((line) => line.startsWith("TOTAL")),
    );
  });

  it("prints neither on a sale filed through a venue with no fiscal regime", async () => {
    const config = venueModuleConfig(parseModuleConfig({}, ALL_MODULES), "GB-vat");
    const none = fiscalSlot(enabledModules(ALL_MODULES, config), null).makeBackend({
      db: suite.db,
      clock,
      environment: deploymentEnvironment(process.env),
    });
    expect(none.id).toBe("none");
    const { ticket, lines } = await sellOnce(none);
    expect(ticket.qr).toBe("");
    expect(ticket).not.toHaveProperty("qrText");
    expect(lines.some((line) => line.startsWith("TOTAL"))).toBe(true);
    expect(lines.join("\n")).not.toContain("VERI*FACTU");
    expect(lines.join("\n")).not.toContain("QR tributario");
  });
});

it.each(["en-GB", "ca-ES"])(
  "A964 collection caption follows saved content instead of formatter %s",
  async (locale) => {
    const { cfg: original, each, zoneId } = await setupVenue("ticket_then_pay");
    const cfg = { ...original, locale };
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    await suite.db.execute(sql`
    update departments
    set paid_when = 'ticket_then_pay', collection_number = 'numbered'
    where id = (select department_id from floor_zones where id = ${zoneId})
  `);
    const id = randomUUID();
    const { orderNumber } = await parkOrder({ db: suite.db }, cfg, {
      id,
      zoneId,
      lines: [{ menuItemId: each.menuItemId, quantity: "1" }],
    });
    await placeOrder({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR);
    const jobs = (await printJobsFor()).filter((job) => job.printerId === printerId);
    expect(jobs).toHaveLength(1);
    const ticket = decodeTicket(new Uint8Array(jobs[0]!.payload));
    expect(ticket).toContain(kitchenTicketWords("es").collectionOrder);
    expect(ticket).toContain(String(orderNumber));
    expect(ticket).not.toContain("INVOICE");
    expect(opensDrawer(new Uint8Array(jobs[0]!.payload))).toBe(false);
    expect(await fiscalRecordCount()).toBe(0);
  },
);

async function checkCollectionTicket(printerId: string, orderNumber: number) {
  const jobs = await suite.db.select().from(printJobs).where(eq(printJobs.printerId, printerId));
  expect(jobs.find((job) => job.printoutKind === "collection_ticket")?.reprintDocument).toEqual({
    version: 1,
    builder: "collection_ticket",
    input: { orderNumber, language: "es-ES" },
  });
}

it("prints one non-fiscal numbered collection ticket when a pay-on-collection order is placed", async () => {
  const { cfg, each, zoneId } = await setupVenue("ticket_then_pay");
  const printerId = await makePrinter();
  await configureReceipt(cfg, { printerId });
  await suite.db.execute(sql`
    update departments
    set paid_when = 'ticket_then_pay', collection_number = 'numbered'
    where id = (select department_id from floor_zones where id = ${zoneId})
  `);
  const id = randomUUID();
  const { orderNumber } = await parkOrder({ db: suite.db }, cfg, {
    id,
    zoneId,
    lines: [{ menuItemId: each.menuItemId, quantity: "1" }],
  });

  expect(
    (await suite.db.execute(sql`select service_mode from working_orders where id = ${id}`)).rows,
  ).toEqual([{ service_mode: "ticket_then_pay" }]);
  await placeOrder({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR);

  const jobs = (await printJobsFor()).filter((job) => job.printerId === printerId);
  expect(jobs).toHaveLength(1);
  const [job] = await suite.db
    .select({
      kind: printJobs.kind,
      saleId: printJobs.saleId,
      printoutKind: printJobs.printoutKind,
    })
    .from(printJobs)
    .where(eq(printJobs.printerId, printerId));
  expect(job).toEqual({ kind: "document", saleId: null, printoutKind: "collection_ticket" });
  await checkCollectionTicket(printerId, orderNumber);
  const ticket = decodeTicket(new Uint8Array(jobs[0]!.payload));
  expect(ticket).toContain("Pedido");
  expect(ticket).toContain(String(orderNumber));
  expect(ticket).not.toContain("FACTURA");
  expect(ticket).not.toContain("TOTAL");
  expect(opensDrawer(new Uint8Array(jobs[0]!.payload))).toBe(false);
  expect(await fiscalRecordCount()).toBe(0);
  expect(await drawerOpensFor()).toEqual([]);
  await expect(
    placeOrder({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR),
  ).resolves.toEqual({
    id,
    status: "placed",
  });
  expect((await printJobsFor()).filter((job) => job.printerId === printerId)).toHaveLength(1);
});

it("a counter order paid at collection records its flow but prints no collection ticket when numbering is off", async () => {
  const { cfg, each, zoneId } = await setupVenue("ticket_then_pay");
  const printerId = await makePrinter();
  await configureReceipt(cfg, { printerId });
  await suite.db.execute(
    sql`update departments set paid_when = 'ticket_then_pay', collection_number = 'none' where id = (select department_id from floor_zones where id = ${zoneId})`,
  );
  const id = randomUUID();
  await parkOrder({ db: suite.db }, cfg, {
    id,
    zoneId,
    lines: [{ menuItemId: each.menuItemId, quantity: "1" }],
  });
  expect(
    (await suite.db.execute(sql`select service_mode from working_orders where id = ${id}`)).rows,
  ).toEqual([{ service_mode: "ticket_then_pay" }]);
  await placeOrder({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR);
  expect((await printJobsFor()).filter((job) => job.printerId === printerId)).toEqual([]);
  expect(await fiscalRecordCount()).toBe(0);
  expect(await drawerOpensFor()).toEqual([]);
});

it.each(["joined", "owed", "late", "clock rollback", "alone", "different printer"] as const)(
  "numbered prepaid order: %s",
  async (mode) => {
    const { cfg, each, zoneId } = await setupVenue("prepay");
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    await suite.db.execute(sql`
    update departments
    set paid_when = 'prepay', collection_number = 'numbered'
    where id = (select department_id from floor_zones where id = ${zoneId})
  `);
    const id = randomUUID();
    const { orderNumber } = await parkOrder({ db: suite.db }, cfg, {
      id,
      zoneId,
      lines: [{ menuItemId: each.menuItemId, quantity: "1" }],
    });

    const operator = await counterOperator(cfg);
    const pay = () =>
      payCounterBasket(
        { ...deps(), admission: testTradingAdmission() },
        cfg,
        operator,
        id,
        { lines: [] },
        { method: "cash" as const, tendered: "2.00", noReceiptRequest: mode === "alone" },
        id,
      );
    await pay();
    await checkCollectionTicket(printerId, orderNumber);
    const documents = () => suite.db.select().from(printJobs).where(eq(printJobs.kind, "document"));
    const [slip] = await documents();
    expect(slip!.saleId).toBeNull();
    const collection = decodeTicket(new Uint8Array(slip!.payload!));
    expect(collection).toContain(String(orderNumber));
    expect(collection).not.toContain("FACTURA");
    expect(collection).not.toContain("TOTAL");
    expect(await fiscalRecordCount()).toBe(1);
    if (mode === "alone") {
      expect(slip!.nextAttemptAt).toBeNull();
      return;
    }
    expect(Date.parse(slip!.nextAttemptAt!)).toBeGreaterThan(Date.now() + 50_000);
    if (mode === "late" || mode === "clock rollback")
      await suite.db
        .update(printJobs)
        .set({
          nextAttemptAt: new Date(Date.now() + (mode === "late" ? 0 : 120_000)).toISOString(),
        })
        .where(eq(printJobs.id, slip!.id));
    if (mode === "different printer")
      await configureReceipt(cfg, { printerId: await makePrinter({ transport: "network_tcp" }) });
    await printSaleReceipt(deps(), cfg, id, mode === "owed" ? "owed" : "original");
    await pay();
    await printSaleReceipt(deps(), cfg, id, "original");
    const jobs = await documents();
    const joined = mode === "joined" || mode === "owed";
    expect(jobs).toHaveLength(joined ? 1 : 2);
    const first = jobs.find((job) => job.id === slip!.id)!;
    if (!joined) {
      expect(first.payload).toEqual(slip!.payload);
      expect(first.saleId).toBeNull();
      expect(Date.parse(first.nextAttemptAt ?? "1970-01-01")).toBeLessThanOrEqual(Date.now());
      expect(jobs.some((j) => j.receiptCopy === false)).toBe(true);
      return;
    }
    expect(first).toMatchObject({
      saleId: slip!.id,
      receiptCopy: false,
      printoutKind: null,
      nextAttemptAt: null,
    });
    const [printer] = await suite.db
      .select({ ...receiptRollColumns })
      .from(printers)
      .where(and(isReceiptPrinter(), eq(printers.id, printerId)));
    const ordinary = await withTransaction(suite.db, (tx) =>
      layOutSaleReceipt(backend, tx, cfg, first.saleId!, false, printer!, null),
    );
    await withTransaction(suite.db, (tx) =>
      enqueueCollectionTicket(tx, cfg, zoneId, orderNumber, undefined, first.saleId!),
    );
    expect(await documents()).toHaveLength(1);
    const prefix = new Uint8Array(slip!.payload!);
    prefix[prefix.length - 1] = 1;
    expect(Buffer.from(first.payload!).equals(Buffer.concat([prefix, ordinary]))).toBe(true);
    expect(opensDrawer(new Uint8Array(first.payload!))).toBe(false);
  },
);

it("keeps a switched-off drawer assigned without opening it or rereading its printer", async () => {
  const { cfg } = await setupVenue();
  const printerId = await makePrinter();
  await configureReceipt(cfg, { printerId });
  await suite.db.update(printers).set({ active: false }).where(eq(printers.id, printerId));
  const selects = vi.spyOn(suite.db, "select");
  try {
    const lookup = printerLookup(suite.db, cfg.origin);
    expect(await resolveDrawerAssignment(lookup)).toMatchObject({ id: printerId });
    expect(await lookup("cash_drawer")).toBeUndefined();
    expect(selects.mock.calls).toHaveLength(2);
  } finally {
    selects.mockRestore();
  }
  await suite.db
    .update(printers)
    .set({ deletedAt: new Date().toISOString() })
    .where(eq(printers.id, printerId));
  expect(await resolveDrawerAssignment(printerLookup(suite.db, cfg.origin))).toBeUndefined();
});

it("a prepaid cash sale reads the device's printers once for its collection ticket and drawer", async () => {
  const { cfg, each, zoneId } = await setupVenue("prepay");
  const printerId = await makePrinter();
  await configureReceipt(cfg, { printerId });
  async function collectionNumber(value: "numbered" | "none"): Promise<void> {
    await suite.db.execute(sql`
      update departments
      set paid_when = 'prepay', collection_number = ${value}
      where id = (select department_id from floor_zones where id = ${zoneId})
    `);
  }
  async function readsOfSale(): Promise<number> {
    const id = randomUUID();
    const operator = await counterOperator(cfg);
    const selects = vi.spyOn(suite.db, "select");
    try {
      await payFreshCounterInCash(
        { ...deps(), admission: testTradingAdmission() },
        cfg,
        operator,
        id,
        { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
        "2.00",
      );
      return selects.mock.calls.filter(
        ([fields]) =>
          fields !== undefined && "hasCashDrawer" in fields && "holderDeviceId" in fields,
      ).length;
    } finally {
      selects.mockRestore();
    }
  }
  await collectionNumber("numbered");

  expect(await readsOfSale()).toBe(1);
  expect(await drawerOpensFor()).toHaveLength(1);
});

it("a cash bill payment that pays the bill in full reads the device's printers once for its drawer and receipt", async () => {
  const { cfg, each } = await setupVenue();
  const printerId = await makePrinter();
  await configureReceipt(cfg, { printerId });
  const tabId = await withTransaction(suite.db, async (tx) => {
    const offers = await offerProducts(tx, { zone: "tables" });
    const table = await createTable(tx, { label: "Table 4", zoneId: offers.zoneId });
    const { tabId } = await openPartyTab(tx, cfg, {
      tableId: table.id,
      lines: [{ menuItemId: offers.offerFor(each.id), quantity: "1" }],
    });
    return tabId;
  });
  const operator = {
    personId: OPERATOR,
    sessionId: await openTillSession(suite.db, {
      deviceId: cfg.origin.deviceId,
      personId: OPERATOR,
    }),
  };

  const selects = vi.spyOn(suite.db, "select");
  let printerReads: number;
  try {
    const { invoice } = await takeBillPayment(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      tabId,
      {
        submissionId: randomUUID(),
        kind: "contribution",
        amount: "1.50",
        method: "cash",
        tendered: "1.50",
        applied: "1.50",
        tip: "0.00",
      },
      operator,
    );
    expect(invoice).not.toBeNull();
    printerReads = selects.mock.calls.filter(
      ([fields]) => fields !== undefined && "hasCashDrawer" in fields && "holderDeviceId" in fields,
    ).length;
  } finally {
    selects.mockRestore();
  }

  expect((await drawerOpensFor()).map((open) => open.reason)).toEqual(["bill_payment"]);
  const jobs = (await printJobsFor()).filter((job) => job.printerId === printerId);
  expect(jobs.filter((job) => opensDrawer(new Uint8Array(job.payload)))).toHaveLength(1);
  expect(jobs.filter((job) => decodeTicket(new Uint8Array(job.payload)))).toHaveLength(0);
  expect(printerReads).toBe(1);
});

describe("receipt grouping after table changes", () => {
  it.each(["prepay", "ticket_then_pay", "issued"] as const)(
    "%s freezes the table label at issuance across renaming, collection and table turnover",
    async (orderFlow) => {
      const base = await setupVenue(orderFlow === "issued" ? "ticket_then_pay" : orderFlow);
      const cfg = base.cfg;
      const printerId = await makePrinter();
      await configureReceipt(cfg, { printerId });
      // A tab opens only in a table_tab zone, so the order that carries the table here is a counter
      // order in a zone of this flow, delivered to the table.
      const { tableId, orderId } = await withTransaction(suite.db, async (tx) => {
        const table = await createTable(tx, {
          label: "Terrace 6",
          zoneId: (await offerProducts(tx, { zone: "tables" })).zoneId,
        });
        const orderId = randomUUID();
        await createOpenOrder(
          tx,
          cfg,
          orderId,
          [{ menuItemId: base.each.menuItemId, quantity: "1" }],
          null,
          { deliveryTableId: table.id, zoneId: base.zoneId },
        );
        return { tableId: table.id, orderId };
      });
      if (orderFlow === "prepay") {
        await paySavedBillInCash(
          { ...deps(), admission: testTradingAdmission() },
          cfg,
          await counterOperator(cfg),
          orderId,
          "2.00",
        );
      } else {
        if (orderFlow === "issued")
          await issueOrderInvoice(
            { ...deps(), admission: testTradingAdmission() },
            cfg,
            orderId,
            OPERATOR,
          );
        await placeOrder({ ...deps(), admission: testTradingAdmission() }, cfg, orderId, OPERATOR);
        if (orderFlow === "issued") await printSaleReceipt(deps(), cfg, orderId, "original");
        if (orderFlow === "ticket_then_pay") {
          await paySavedBillInCash(
            { ...deps(), admission: testTradingAdmission() },
            cfg,
            await counterOperator(cfg),
            orderId,
            "2.00",
          );
        }
      }
      if (orderFlow !== "issued") await printSaleReceipt(deps(), cfg, orderId, "original");
      expect(
        (await printJobsFor())
          .map((job) => decodeTicket(new Uint8Array(job.payload)))
          .find((text) => text.includes("TOTAL")),
      ).toContain("Terrace 6");
      await withTransaction(suite.db, async (tx) => {
        await tx
          .update(diningTables)
          .set({ label: "Renamed table" })
          .where(eq(diningTables.id, tableId));
      });
      await reprintSale({ db: suite.db, backend }, cfg, orderId);
      if (orderFlow === "issued") {
        const collected = await paySavedBillInCash(
          { ...deps(), admission: testTradingAdmission() },
          cfg,
          await counterOperator(cfg),
          orderId,
          "2.00",
        );
        expect(collected.orderLabel).toBe("Terrace 6");
      }
      await withTransaction(suite.db, async (tx) => {
        await openPartyTab(tx, cfg, { tableId });
      });
      await reprintSale({ db: suite.db, backend }, cfg, orderId);
      const receiptTexts = (await printJobsFor())
        .map((job) => decodeTicket(new Uint8Array(job.payload)))
        .filter((text) => text.includes("TOTAL"));
      expect(receiptTexts).toHaveLength(3);
      for (const text of receiptTexts) {
        expect(text).toContain("Terrace 6");
        expect(text).not.toContain("Renamed table");
      }
      expect(await fiscalRecordCount()).toBe(1);
    },
  );
});

describe("receipt original and copy tracking", () => {
  it("prints card details filled after a reader capture on a later receipt copy", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    const operator = await counterOperator(cfg);
    const readerId = await seedHeldReader(suite.db, cfg.origin.deviceId);
    const orderId = randomUUID();
    const result = await takeReaderPaymentWithRecovery(
      {
        ...deps(),
        admission: testTradingAdmission(),
        provider: new FakePaymentProvider(suite.db),
        readerId,
      },
      cfg,
      orderId,
      {
        submissionId: orderId,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "reader",
        applied: "0.00",
        tip: "0.00",
      },
      operator,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
    );
    expect(result.outcome).toBe("received");
    await printSaleReceipt(deps(), cfg, orderId, "original");
    const [payment] = await suite.db
      .update(payments)
      .set({ externalRef: "txn-receipt" })
      .where(eq(payments.workingOrderId, orderId))
      .returning({ paymentRef: payments.paymentRef });
    expect(
      await withTransaction(suite.db, (tx) =>
        fillCapturedCard(
          tx,
          { provider: "fake", paymentRef: payment!.paymentRef, externalRef: "txn-receipt" },
          { scheme: "VISA", last4: "0421", entryMode: "chip", authCode: "A123" },
        ),
      ),
    ).toBe(true);

    await reprintSale(deps(), cfg, orderId);
    const [copy] = await suite.db.select().from(printJobs).where(eq(printJobs.receiptCopy, true));
    const ticket = decodeTicket(new Uint8Array(copy!.payload!));
    expect(ticket).toContain("DUPLICADO");
    expect(ticket).toContain("Visa ****0421 (Chip)");
    expect(ticket).toContain("Autorización A123");
  });

  it("distinguishes the F2 original, manual copy and drawer job without changing the sale", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    const workingOrderId = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      workingOrderId,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "2.00",
    );
    await printSaleReceipt(deps(), cfg, workingOrderId, "original");
    const before = await withTransaction(suite.db, (tx) =>
      tx.select().from(sales).where(eq(sales.workingOrderId, workingOrderId)),
    );
    await reprintSale({ db: suite.db, backend }, cfg, workingOrderId);
    const jobs = await withTransaction(suite.db, (tx) => tx.select().from(printJobs));
    const originals = jobs.filter((job) => job.kind === "document" && job.receiptCopy === false);
    const copies = jobs.filter((job) => job.kind === "document" && job.receiptCopy === true);
    const drawers = jobs.filter((job) => job.kind === "drawer");
    expect(originals).toHaveLength(1);
    expect(copies).toHaveLength(1);
    expect(drawers).toHaveLength(1);
    expect(drawers[0]!.receiptCopy).toBeNull();
    expect(decodeTicket(new Uint8Array(originals[0]!.payload!))).not.toContain("DUPLICADO");
    expect(decodeTicket(new Uint8Array(copies[0]!.payload!))).toContain("DUPLICADO");
    for (const job of [...originals, ...copies]) {
      expect(job.saleId).toBe(before[0]!.id);
      expect(opensDrawer(new Uint8Array(job.payload!))).toBe(false);
    }
    expect(
      await withTransaction(suite.db, (tx) =>
        tx.select().from(sales).where(eq(sales.workingOrderId, workingOrderId)),
      ),
    ).toEqual(before);
    await printSaleReceipt({ db: suite.db, backend }, cfg, workingOrderId, "original");
    await printSaleReceipt({ db: suite.db, backend }, cfg, workingOrderId, "original");
    const repeated = await withTransaction(suite.db, (tx) => tx.select().from(printJobs));
    expect(repeated.filter((job) => job.receiptCopy === false)).toHaveLength(1);
    expect(repeated.filter((job) => job.receiptCopy === true)).toHaveLength(1);
    expect(repeated.filter((job) => job.kind === "drawer")).toHaveLength(1);
    expect(await fiscalRecordCount()).toBe(1);
  });
});

describe("simplified invoice original requests", () => {
  it.each(["queued", "printing", "failed", "done"] as const)(
    "retains the F2 original and its bytes while it is %s",
    async (status) => {
      const { cfg, each, zoneId } = await setupVenue();
      const printerId = await makePrinter();
      await configureReceipt(cfg, { printerId });
      const workingOrderId = randomUUID();
      await payFreshCounterInCash(
        { ...deps(), admission: testTradingAdmission() },
        cfg,
        await counterOperator(cfg),
        workingOrderId,
        { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
        "2.00",
      );
      await printSaleReceipt(deps(), cfg, workingOrderId, "original");
      const saleId = await onlySaleId();
      await withTransaction(suite.db, (tx) =>
        tx
          .update(printJobs)
          .set({ status, attempts: status === "failed" ? 5 : 0 })
          .where(eq(printJobs.saleId, saleId)),
      );
      const before = await suite.db.select().from(printJobs);
      const fiscal = await suite.db.select().from(verifactuRecords);
      const invoices = await suite.db.select().from(sales);
      await Promise.all([
        printSaleReceipt(deps(), cfg, workingOrderId, "original"),
        printSaleReceipt(deps(), cfg, workingOrderId, "original"),
      ]);
      expect(await suite.db.select().from(printJobs)).toEqual(before);
      expect(await suite.db.select().from(sales)).toEqual(invoices);
      expect(await suite.db.select().from(verifactuRecords)).toEqual(fiscal);
    },
  );

  it("queues the first requested original after a sale had no printer", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const workingOrderId = randomUUID();
    const ticket = await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      workingOrderId,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "2.00",
    );
    expect(await suite.db.select().from(printJobs)).toEqual([]);
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    await Promise.all([
      printSaleReceipt(deps(), cfg, workingOrderId, "original"),
      printSaleReceipt(deps(), cfg, workingOrderId, "original"),
    ]);
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      saleId: await onlySaleId(),
      receiptCopy: false,
      kind: "document",
    });
    expect(decodeTicket(jobs[0]!.payload)).toContain(ticket.invoiceNumber);
    expect(opensDrawer(jobs[0]!.payload)).toBe(false);
  });
});

describe("cash payment drawer separation", () => {
  it("prints a cash receipt without a drawer command or audit when its printer has no drawer", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter({ hasCashDrawer: false });
    await configureReceipt(cfg, { printerId });
    const explicitPrintOrder1 = randomUUID();
    const result = await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder1,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "2.00",
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder1, "original");
    expect(result.total).toBe("1.50");
    expect(await fiscalRecordCount()).toBe(1);
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    expect(decodeTicket(new Uint8Array(jobs[0]!.payload))).toContain("TOTAL");
    expect(opensDrawer(new Uint8Array(jobs[0]!.payload))).toBe(false);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("keeps cash payment separate from document printing", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      randomUUID(),
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "2.00",
    );
    const jobs = await printJobsFor();
    const drawerJobs = jobs.filter((job) => opensDrawer(new Uint8Array(job.payload)));
    expect(drawerJobs).toHaveLength(1);
    expect([...drawerJobs[0]!.payload]).toEqual([...DRAWER_KICK]);
    const documents = jobs.filter((job) =>
      decodeTicket(new Uint8Array(job.payload)).includes("TOTAL"),
    );
    expect(documents).toHaveLength(0);
    for (const job of documents) expect(opensDrawer(new Uint8Array(job.payload))).toBe(false);
    expect(await drawerOpensFor()).toHaveLength(1);
  });
});

describe("receipt commands and cash drawer jobs after filing", () => {
  it("lays the requested receipt out for the device printer's paper width and resolution", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await withTransaction(suite.db, async (tx) => {
      await updatePrinter(tx, printerId, {
        paperWidth: "58mm",
        resolution: "203dpi",
      });
    });
    await configureReceipt(cfg, { printerId });
    const explicitPrintOrder2 = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder2,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "2" }] },
      "5.00",
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder2, "original");
    const receipt = (await printJobsFor())
      .map((job) => new Uint8Array(job.payload))
      .find((payload) => decodeTicket(payload).includes("VERI*FACTU"))!;
    expect([...receipt.subarray(0, 10)]).toEqual([
      0x1b,
      0x40,
      0x1d,
      0x4c,
      0x00,
      0x00,
      0x1d,
      0x57,
      384 & 0xff,
      384 >> 8,
    ]);
    for (const line of printedLines(receipt)) expect(line.length, line).toBeLessThanOrEqual(30);
  });

  it("auto + printer + CASH: enqueues separate receipt and drawer jobs, records the drawer open, never blocks filing", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    // network_tcp, so the transport spy is not vacuous (see `makePrinter`).
    const printerId = await makePrinter({ transport: "network_tcp" });
    await configureReceipt(cfg, { printerId });

    const explicitPrintOrder3 = randomUUID();
    const result = await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder3,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "2" }] },
      "5.00",
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder3, "original");

    // Filing is unaffected by the print hook: the chained fiscal record exists.
    expect(result.total).toBe("3.00");
    expect(await fiscalRecordCount()).toBe(1);
    // NEVER-BLOCK: the enqueue is an INSERT; delivery is the agent's.
    expect(netSend).not.toHaveBeenCalled();
    expect(usbSend).not.toHaveBeenCalled();

    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(2);
    for (const job of jobs) {
      expect(job.printerId).toBe(printerId);
      expect(job.status).toBe("queued");
    }
    const receipt = jobs.find((job) =>
      decodeTicket(new Uint8Array(job.payload)).includes("VERI*FACTU"),
    )!;
    const payload = new Uint8Array(receipt.payload);
    expect(decodeTicket(payload)).toContain("Receipt Deli Ltd");
    expect(opensDrawer(payload)).toBe(false);
    const drawer = jobs.find((job) => job !== receipt)!;
    expect([...drawer.payload]).toEqual([...DRAWER_KICK]);

    // The drawer open names the payment whose tender settled the invoice.
    const opens = await drawerOpensFor();
    expect(opens).toHaveLength(1);
    expect(opens[0]).toMatchObject({
      reason: "bill_payment",
      personId: OPERATOR,
      deviceId: cfg.origin.deviceId,
      printerId,
    });
    const [link] = suite.db.all<{ saleId: string }>(
      sql`select t.sale_id as saleId from drawer_opens d join tenders t
          on t.bill_payment_id = d.bill_payment_id`,
    );
    expect(link?.saleId).toBe(await onlySaleId());
  });

  it("ignores the venue footer while printing the filed invoice", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter({ transport: "network_tcp" });
    await configureReceipt(cfg, { printerId });

    const explicitPrintOrder4 = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder4,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "1.50",
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder4, "original");

    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(2);
    const decoded = decodeTicket(
      new Uint8Array(
        jobs.find((job) => decodeTicket(new Uint8Array(job.payload)).includes("TOTAL"))!.payload,
      ),
    );
    expect(decoded).toContain("VERI*FACTU"); // still a real fiscal receipt
    expect(decoded).not.toContain("Gracias por su visita");
  });

  it.each(["fake", "simulator"] as const)(
    "splits practice and no-charge marks for a saved %s payment in Prepare",
    async (provider) => {
      const base = await setupVenue();
      const cfg = { ...base.cfg, practiceMode: true };
      const printerId = await makePrinter();
      await configureReceipt(cfg, { printerId });
      const orderId = randomUUID();
      const result = await takeReaderPaymentWithRecovery(
        {
          ...deps(),
          admission: testTradingAdmission(),
          provider:
            provider === "simulator"
              ? new SimulatorPaymentProvider(suite.db)
              : new FakePaymentProvider(suite.db),
        },
        cfg,
        orderId,
        {
          submissionId: orderId,
          kind: "share",
          shareOf: 1,
          method: "card",
          entry: "reader",
          applied: "0.00",
          tip: "0.00",
        },
        await counterOperator(cfg),
        {
          zoneId: base.zoneId,
          lines: [{ menuItemId: base.each.menuItemId, quantity: "1" }],
        },
      );
      expect(result.outcome).toBe("received");
      expect(result.invoice?.simulatedCardPayment).toBe(provider === "simulator");
      await printSaleReceipt(deps(), cfg, orderId, "original");
      const receipt = (await printJobsFor()).find((job) =>
        decodeTicket(new Uint8Array(job.payload)).includes("TOTAL"),
      )!;
      expect(decodeTicket(new Uint8Array(receipt.payload))).toContain("TOTAL");
      expect(decodeTicket(new Uint8Array(receipt.payload)).includes("SIN COBRO REAL")).toBe(
        provider === "simulator",
      );
      expect(decodeTicket(new Uint8Array(receipt.payload))).toContain("DOCUMENTO DE PRUEBA");
    },
  );

  it("marks an explicitly printed practice sale as simulated", async () => {
    const base = await setupVenue();
    const cfg = { ...base.cfg, practiceMode: true };
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });

    const explicitPrintOrder5 = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder5,
      { zoneId: base.zoneId, lines: [{ menuItemId: base.each.menuItemId, quantity: "1" }] },
      "1.50",
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder5, "original");

    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(2);
    expect(
      decodeTicket(
        new Uint8Array(
          jobs.find((job) => decodeTicket(new Uint8Array(job.payload)).includes("TOTAL"))!.payload,
        ),
      ),
    ).toContain("DOCUMENTO DE PRUEBA");
  });

  it("auto + printer + hand-keyed CARD: the receipt carries NO kick; a separate drawer job opens the drawer for the card slip", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });

    const explicitPrintOrder6 = randomUUID();
    await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder6,
      { zoneId: zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      explicitPrintOrder6,
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder6, "original");

    expect(await fiscalRecordCount()).toBe(1);
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(2);
    for (const job of jobs) expect(job.printerId).toBe(printerId);
    const receipt = jobs.find((job) =>
      decodeTicket(new Uint8Array(job.payload)).includes("VERI*FACTU"),
    )!;
    expect(opensDrawer(new Uint8Array(receipt.payload))).toBe(false);
    const drawer = jobs.find((job) => job !== receipt)!;
    expect([...drawer.payload]).toEqual([...DRAWER_KICK]);
    expect(await drawerOpensFor()).toEqual([
      {
        reason: "card_slip",
        saleId: await onlySaleId(),
        personId: OPERATOR,
        deviceId: cfg.origin.deviceId,
        printerId,
      },
    ]);
  });

  it("hand-keyed CARD on a device that may not open the drawer: the receipt prints, and no drawer job or audit row", async () => {
    const { cfg: base, each, zoneId } = await setupVenue();
    const cfg = await deviceWithout(base, "open-cash-drawer");
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });

    const explicitPrintOrder7 = randomUUID();
    await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder7,
      { zoneId: zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      explicitPrintOrder7,
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder7, "original");

    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    expect(opensDrawer(new Uint8Array(jobs[0]!.payload))).toBe(false);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("hand-keyed CARD at a till whose printer has no drawer: the receipt prints, and no drawer job or audit row", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter({ hasCashDrawer: false });
    await configureReceipt(cfg, { printerId });

    const explicitPrintOrder8 = randomUUID();
    await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder8,
      { zoneId: zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      explicitPrintOrder8,
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder8, "original");

    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    expect(opensDrawer(new Uint8Array(jobs[0]!.payload))).toBe(false);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("hand-keyed CARD: files the sale and enqueues only the drawer job for the card slip", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });

    await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      randomUUID(),
      { zoneId: zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      randomUUID(),
    );

    expect(await fiscalRecordCount()).toBe(1);
    expect((await printJobsFor()).map((job) => [...job.payload])).toEqual([[...DRAWER_KICK]]);
    expect(await drawerOpensFor()).toEqual([
      {
        reason: "card_slip",
        saleId: await onlySaleId(),
        personId: OPERATOR,
        deviceId: cfg.origin.deviceId,
        printerId,
      },
    ]);
  });

  it("files the sale and enqueues only the cash drawer job", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });

    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      randomUUID(),
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "1.50",
    );

    expect(await fiscalRecordCount()).toBe(1); // sale still files
    expect((await printJobsFor()).map((job) => [...job.payload])).toEqual([[...DRAWER_KICK]]);
    expect(await drawerOpensFor()).toHaveLength(1);
  });

  it("files the sale and enqueues only the cash drawer job", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });

    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      randomUUID(),
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "1.50",
    );

    expect(await fiscalRecordCount()).toBe(1);
    expect((await printJobsFor()).map((job) => [...job.payload])).toEqual([[...DRAWER_KICK]]);
    expect(await drawerOpensFor()).toHaveLength(1);
  });

  it("auto but NO printer set: files the sale, enqueues nothing, opens no drawer", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      randomUUID(),
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "1.50",
    );

    expect(await fiscalRecordCount()).toBe(1); // the sale is unaffected by the absent printer
    expect(await printJobsFor()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("auto + INACTIVE printer: files the sale, enqueues nothing (printer.not_found stays unreachable)", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    // The hook's active filter drops a deactivated printer, so `enqueuePrintJob`'s
    // `printer.not_found` throw, which would abort the sale (§5), stays unreachable.
    const printerId = await makePrinter({ active: false });
    await configureReceipt(cfg, { printerId });

    const result = await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      randomUUID(),
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "1.50",
    );

    expect(result.total).toBe("1.50"); // the sale files cleanly
    expect(await fiscalRecordCount()).toBe(1);
    expect(await printJobsFor()).toEqual([]); // nothing enqueued to the inactive printer
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("files a cash sale without printing when the profile's default receipt printer is an office printer", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await withTransaction(suite.db, async (tx) => {
      const printerId = await insertA4Printer(tx);
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, cfg.origin.deviceId));
      await setPrinterListsForTest(tx, device!.profileId, {
        receipt: { ids: [printerId], defaultId: printerId },
      });
    });
    const orderId = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      orderId,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      "1.50",
    );
    await expect(printSaleReceipt(deps(), cfg, orderId, "original")).rejects.toMatchObject({
      code: "receipt.no_printer",
    });
    expect(await fiscalRecordCount()).toBe(1);
    expect(await printJobsFor()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("an explicit original print of an unpaid invoice routes to the issuing device's printer", async () => {
    const base = await setupVenue("ticket_then_pay");
    const { cfg } = base;
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    const id = randomUUID();
    await parkOrder({ db: suite.db }, cfg, {
      id,
      zoneId: base.zoneId,
      lines: [{ menuItemId: base.each.menuItemId, quantity: "1" }],
    });
    await placeOrder({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR);
    await issueOrderInvoice({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR);
    await printSaleReceipt(deps(), cfg, id, "original");
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.printerId).toBe(printerId);
    expect(await fiscalRecordCount()).toBe(1);
  });

  it("an explicitly printed unpaid original no printer has taken lists the collection's cash; collection opens and audits the drawer", async () => {
    const base = await setupVenue("ticket_then_pay");
    const { cfg } = base;
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });

    const id = randomUUID();
    await parkOrder({ db: suite.db }, cfg, {
      id,
      zoneId: base.zoneId,
      lines: [{ menuItemId: base.each.menuItemId, quantity: "1" }],
    });
    await placeOrder({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR);
    await issueOrderInvoice({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR);
    await printSaleReceipt(deps(), cfg, id, "original");
    const issuedJobs = await printJobsFor();
    expect(issuedJobs).toHaveLength(1);
    const original = new Uint8Array(issuedJobs[0]!.payload);
    const text = decodeTicket(original);
    expect(text).toContain("TOTAL");
    const caption = text.indexOf("QR tributario:");
    expect(caption).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("VERI*FACTU")).toBeGreaterThan(caption);
    expect(text.indexOf("VERI*FACTU")).toBeLessThan(text.indexOf("TOTAL"));
    expect(text).not.toContain("Efectivo");
    expect(text).not.toContain("Cambio");
    expect(text).not.toContain("Tarjeta");
    expect(text).not.toContain("DUPLICADO");
    expect(opensDrawer(original)).toBe(false);
    expect(await drawerOpensFor()).toEqual([]);

    await paySavedBillInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      id,
      "2.00",
    );

    // Collection settles the same invoice and emits only the cash-drawer command.
    expect(await fiscalRecordCount()).toBe(1);
    expect(netSend).not.toHaveBeenCalled();
    expect(usbSend).not.toHaveBeenCalled();
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(2);
    expect(jobs[0]!.printerId).toBe(printerId);
    const receipts = jobs.filter((job) => !opensDrawer(job.payload));
    expect(receipts).toHaveLength(1);
    const listed = decodeTicket(receipts[0]!.payload);
    expect(listed).toMatch(/Efectivo\s+2,00/u);
    expect(listed).not.toContain("DUPLICADO");
    expect(jobs.map((job) => [...job.payload])).toContainEqual([...DRAWER_KICK]);
    const opens = await drawerOpensFor();
    expect(opens).toHaveLength(1);
    expect(opens[0]).toMatchObject({ reason: "bill_payment", personId: OPERATOR });
    // The `sale_id` back-reference is PINNED to the settled invoice's sale.
    expect(opens[0]!.saleId).toBe(await onlySaleId());
  });
});

describe("every device whose profile allows the drawer opens its chosen drawer", () => {
  async function addNode(
    cfg: DeviceRequestConfig,
    name: string,
    capabilities: string[] = [...CAPABILITY_FLAGS],
  ): Promise<DeviceRequestConfig> {
    const { deviceId } = await seedDevice(suite.db, {
      label: name,
      capabilities,
    });
    return { ...cfg, origin: deviceOrigin(deviceId) };
  }

  async function sale(
    cfg: DeviceRequestConfig,
    product: { zoneId: string; menuItemId: string },
    method: "cash" | "card" = "cash",
  ): Promise<void> {
    const workingOrderId = randomUUID();
    await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      workingOrderId,
      { zoneId: product.zoneId, lines: [{ menuItemId: product.menuItemId, quantity: "1" }] },
      method === "cash" ? { method, tendered: "1.50" } : { method, entry: "manual" },
      workingOrderId,
    );
    await printSaleReceipt(deps(), cfg, workingOrderId, "original");
  }

  /** Each job's printer, and whether it is a drawer kick or a document. */
  async function jobKinds(): Promise<{ printerId: string; kick: boolean }[]> {
    return (await printJobsFor()).map((job) => ({
      printerId: job.printerId,
      kick: Buffer.from(job.payload).equals(Buffer.from(DRAWER_KICK)),
    }));
  }

  async function sharedDrawer(
    orderFlow: OrderFlow = "prepay",
    otherCapabilities: string[] = [...CAPABILITY_FLAGS],
  ) {
    const base = await setupVenue(orderFlow);
    const cfg = await deviceRequestCfg(suite.db, { ...base.cfg });
    const other = await addNode(cfg, "Till 2", otherCapabilities);
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    await configureReceipt(other, { printerId });
    return {
      ...base,
      cfg,
      other,
      printerId,
      product: { zoneId: base.zoneId, menuItemId: base.each.menuItemId },
    };
  }

  it.each(["cash", "card"] as const)(
    "two tills sharing one drawer printer, both allowed the drawer: a %s sale on each opens the drawer, naming that device",
    async (method) => {
      const { cfg, other, printerId, product } = await sharedDrawer();

      await sale(cfg, product, method);
      await sale(other, product, method);

      expect(await fiscalRecordCount()).toBe(2);
      expect((await jobKinds()).filter((job) => job.kick)).toEqual([
        { printerId, kick: true },
        { printerId, kick: true },
      ]);
      expect(
        (await drawerOpensFor()).map((row) => [row.reason, row.deviceId, row.printerId]),
      ).toEqual([
        [method === "cash" ? "bill_payment" : "card_slip", cfg.origin.deviceId, printerId],
        [method === "cash" ? "bill_payment" : "card_slip", other.origin.deviceId, printerId],
      ]);
    },
  );

  it.each(["cash", "card"] as const)(
    "with one of them on a profile without the drawer, its %s sale prints its receipt there and opens nothing, while the other's still opens it",
    async (method) => {
      const { cfg, other, printerId, product } = await sharedDrawer("prepay", NO_DRAWER_CAPABILITY);

      await sale(other, product, method);
      expect(await jobKinds()).toEqual([{ printerId, kick: false }]);
      expect(await drawerOpensFor()).toEqual([]);

      await sale(cfg, product, method);
      expect((await jobKinds()).filter((job) => job.kick)).toEqual([{ printerId, kick: true }]);
      expect(await drawerOpensFor()).toEqual([
        {
          reason: method === "cash" ? "bill_payment" : "card_slip",
          saleId: expect.any(String),
          personId: OPERATOR,
          deviceId: cfg.origin.deviceId,
          printerId,
        },
      ]);
    },
  );

  it("a kitchen display opens no drawer, even when its stored list names the drawer", async () => {
    const { cfg, printerId, product } = await sharedDrawer();
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: `Display ${randomUUID()}`,
      formFactor: "kds",
      capabilities: [...CAPABILITY_FLAGS],
    });
    const device = {
      id: (
        await seedDevice(suite.db, {
          label: `Display ${randomUUID()}`,
          profileId: profile!.id,
        })
      ).deviceId,
    };
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: printerId, cashDrawerPrinterId: printerId })
      .where(eq(devices.id, device.id));
    const display = { ...cfg, origin: deviceOrigin(device!.id) };

    await expect(sale(display, product, "cash")).rejects.toMatchObject({
      code: "receipt.no_printer",
    });
    expect((await jobKinds()).filter((job) => job.kick)).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);

    await sale(cfg, product, "cash");
    expect((await jobKinds()).filter((job) => job.kick)).toEqual([{ printerId, kick: true }]);
  });

  it.each(["ticket_then_pay", "issued"] as const)(
    "collecting a placed %s order in cash opens the drawer only on the till allowed the drawer",
    async (orderFlow) => {
      const { cfg, other, printerId, zoneId, each } = await sharedDrawer(
        "ticket_then_pay",
        NO_DRAWER_CAPABILITY,
      );

      const collectOn = async (till: DeviceRequestConfig): Promise<void> => {
        const id = randomUUID();
        await parkOrder({ db: suite.db }, till, {
          id,
          zoneId,
          lines: [{ menuItemId: each.menuItemId, quantity: "1" }],
        });
        await placeOrder({ ...deps(), admission: testTradingAdmission() }, till, id, OPERATOR);
        if (orderFlow === "issued")
          await issueOrderInvoice(
            { ...deps(), admission: testTradingAdmission() },
            till,
            id,
            OPERATOR,
          );
        await paySavedBillInCash(
          { ...deps(), admission: testTradingAdmission() },
          till,
          await counterOperator(till),
          id,
          "2.00",
        );
      };

      await collectOn(other);
      expect((await jobKinds()).filter((job) => job.kick)).toEqual([]);
      expect(await drawerOpensFor()).toEqual([]);

      await collectOn(cfg);
      expect((await jobKinds()).filter((job) => job.kick)).toEqual([{ printerId, kick: true }]);
      expect((await drawerOpensFor()).map((row) => [row.reason, row.deviceId])).toEqual([
        ["bill_payment", cfg.origin.deviceId],
      ]);
    },
  );
});

describe("the drawer follows the device's drawer choice, not its receipt printer", () => {
  /** Every print job, oldest first, with what it is and what it carries. */
  async function allJobs() {
    return withTransaction(suite.db, (tx) =>
      tx
        .select({
          printerId: printJobs.printerId,
          kind: printJobs.kind,
          saleId: printJobs.saleId,
          payload: printJobs.payload,
        })
        .from(printJobs)
        .orderBy(sql`rowid`),
    );
  }

  async function sell(
    cfg: DeviceRequestConfig,
    product: { zoneId: string; menuItemId: string },
    method: "cash" | "card",
    workingOrderId: string = randomUUID(),
  ): Promise<void> {
    await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      workingOrderId,
      { zoneId: product.zoneId, lines: [{ menuItemId: product.menuItemId, quantity: "1" }] },
      method === "cash" ? { method, tendered: "2.00" } : { method, entry: "manual" },
      workingOrderId,
    );
    await printSaleReceipt(deps(), cfg, workingOrderId, "original");
  }

  /** A venue whose device prints receipts on `receipt` and opens the drawer of `drawer`. */
  async function venue(opts: { receiptHasDrawer: boolean }) {
    const base = await setupVenue();
    const cfg = base.cfg;
    const drawer = await makePrinter();
    const receipt = await makePrinter({ hasCashDrawer: opts.receiptHasDrawer });
    await configureReceipt(cfg, { printerId: receipt });
    await withTransaction(suite.db, (tx) =>
      tx
        .update(devices)
        .set({ cashDrawerPrinterId: drawer })
        .where(eq(devices.id, cfg.origin.deviceId)),
    );
    return {
      cfg,
      drawer,
      receipt,
      product: { zoneId: base.zoneId, menuItemId: base.each.menuItemId },
    };
  }

  it("a device switching to a portable receipt printer without a drawer still opens its chosen drawer on a cash sale", async () => {
    const { cfg, drawer, product } = await venue({ receiptHasDrawer: true });
    const portable = await makePrinter({ hasCashDrawer: false });
    await withTransaction(suite.db, async (tx) => {
      await tx.update(printers).set({ portable: true }).where(eq(printers.id, portable));
      await holdPrinterForTest(tx, portable, cfg.origin.deviceId);
      await tx
        .update(devices)
        .set({ receiptPrinterId: portable })
        .where(eq(devices.id, cfg.origin.deviceId));
    });

    await sell(cfg, product, "cash");

    const saleId = await onlySaleId();
    const jobs = await allJobs();
    expect(jobs.map((job) => [job.printerId, job.kind])).toEqual([
      [drawer, "drawer"],
      [portable, "document"],
    ]);
    const kick = jobs.find((job) => job.kind === "drawer")!;
    expect(kick.saleId).toBeNull();
    expect([...new Uint8Array(kick.payload!)]).toEqual([...DRAWER_KICK]);
    expect(opensDrawer(new Uint8Array(jobs.find((job) => job.kind === "document")!.payload!))).toBe(
      false,
    );
    expect(await drawerOpensFor()).toEqual([
      {
        reason: "bill_payment",
        saleId,
        personId: OPERATOR,
        deviceId: cfg.origin.deviceId,
        printerId: drawer,
      },
    ]);
  });

  it("a hand-keyed card opens one audited drawer job on the drawer printer, not the receipt printer", async () => {
    const { cfg, drawer, receipt, product } = await venue({ receiptHasDrawer: true });

    await sell(cfg, product, "card");

    expect((await allJobs()).map((job) => [job.printerId, job.kind])).toEqual([
      [drawer, "drawer"],
      [receipt, "document"],
    ]);
    expect(await drawerOpensFor()).toEqual([
      {
        reason: "card_slip",
        saleId: await onlySaleId(),
        personId: OPERATOR,
        deviceId: cfg.origin.deviceId,
        printerId: drawer,
      },
    ]);
  });

  it("a device whose drawer choice resolves to none opens nothing on a cash sale, though its receipt printer has a drawer", async () => {
    const { cfg, receipt, product } = await venue({ receiptHasDrawer: true });
    await withTransaction(suite.db, (tx) =>
      tx
        .update(devices)
        .set({ cashDrawerPrinterId: null })
        .where(eq(devices.id, cfg.origin.deviceId)),
    );

    await sell(cfg, product, "cash");

    expect((await allJobs()).map((job) => [job.printerId, job.kind])).toEqual([
      [receipt, "document"],
    ]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("a device with no drawer choice of its own opens its profile's default drawer", async () => {
    const { cfg, drawer, receipt, product } = await venue({ receiptHasDrawer: true });
    await withTransaction(suite.db, async (tx) => {
      const [device] = await tx
        .update(devices)
        .set({ cashDrawerPrinterId: null })
        .where(eq(devices.id, cfg.origin.deviceId))
        .returning({ profileId: devices.deviceProfileId });
      await setPrinterListsForTest(tx, device!.profileId, {
        cash_drawer: { ids: [drawer], defaultId: drawer },
      });
    });

    await sell(cfg, product, "cash");

    expect((await allJobs()).map((job) => [job.printerId, job.kind])).toEqual([
      [drawer, "drawer"],
      [receipt, "document"],
    ]);
    expect((await drawerOpensFor()).map((row) => [row.reason, row.printerId])).toEqual([
      ["bill_payment", drawer],
    ]);
  });

  it("a receipt document and a reprint open no drawer, though the device has one it could open", async () => {
    const { cfg, drawer, receipt, product } = await venue({ receiptHasDrawer: true });
    await configureReceipt(cfg, {});
    const workingOrderId = randomUUID();
    await payFreshCounterInCash(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      workingOrderId,
      { zoneId: product.zoneId, lines: [{ menuItemId: product.menuItemId, quantity: "1" }] },
      "2.00",
    );
    expect((await allJobs()).map((job) => [job.printerId, job.kind])).toEqual([[drawer, "drawer"]]);

    await printSaleReceipt({ db: suite.db, backend }, cfg, workingOrderId, "original");
    await reprintSale({ db: suite.db, backend }, cfg, workingOrderId);

    const jobs = await allJobs();
    expect(jobs.map((job) => [job.printerId, job.kind])).toEqual([
      [drawer, "drawer"],
      [receipt, "document"],
      [receipt, "document"],
    ]);
    for (const job of jobs.slice(1)) expect(opensDrawer(new Uint8Array(job.payload!))).toBe(false);
    expect(await drawerOpensFor()).toHaveLength(1);
  });
});

describe("a receipt reprint and the printer's alert (A167)", () => {
  /** Every print job, oldest first. */
  async function jobs() {
    return withTransaction(suite.db, (tx) =>
      tx
        .select({
          id: printJobs.id,
          kind: printJobs.kind,
          printerId: printJobs.printerId,
          saleId: printJobs.saleId,
        })
        .from(printJobs)
        .orderBy(sql`rowid`),
    );
  }

  async function setJobs(
    ids: string[],
    values: { status: "done" } | { status: "failed"; attempts: number },
  ): Promise<void> {
    await withTransaction(suite.db, (tx) =>
      tx.update(printJobs).set(values).where(inArray(printJobs.id, ids)),
    );
  }

  const exhausted = { status: "failed", attempts: MAX_DELIVERY_ATTEMPTS } as const;

  // These cases count receipts; a card sale at a printer with a drawer also opens it (B30).
  const NO_DRAWER = { hasCashDrawer: false } as const;

  /** The count the printer's "jobs waiting" alert shows for `printerId`, or 0 when it raises none. */
  async function waitingAt(printerId: string): Promise<number> {
    const alerts = await withTransaction(suite.db, (tx) =>
      printingAlertSource("serving-box").read({ tx, now: new Date() }),
    );
    const alert = alerts.find((a) => a.key === `printer.jobs_waiting:${printerId}`);
    return alert === undefined ? 0 : Number(alert.params.count);
  }

  /** Files a 1.50 sale paid as `method`, answering the sale and its bill. */
  async function sell(
    venue: Awaited<ReturnType<typeof setupVenue>>,
    method: "card" | "cash" = "card",
  ): Promise<{ saleId: string; workingOrderId: string }> {
    await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      venue.cfg,
      await counterOperator(venue.cfg),
      randomUUID(),
      { zoneId: venue.zoneId, lines: [{ menuItemId: venue.each.menuItemId, quantity: "1" }] },
      method === "cash" ? { method, tendered: "1.50" } : { method, entry: "manual" },
      randomUUID(),
    );
    const [sale] = await withTransaction(suite.db, (tx) =>
      tx
        .select({ saleId: sales.id, workingOrderId: sales.workingOrderId })
        .from(sales)
        .orderBy(sql`rowid desc`)
        .limit(1),
    );
    await printSaleReceipt(deps(), venue.cfg, sale!.workingOrderId!, "original");
    return { saleId: sale!.saleId, workingOrderId: sale!.workingOrderId! };
  }

  async function failedThenReprinted() {
    const venue = await setupVenue();
    const printerId = await makePrinter(NO_DRAWER);
    await configureReceipt(venue.cfg, { printerId });
    const sale = await sell(venue);
    const [original] = await jobs();
    await setJobs([original!.id], exhausted);
    await reprintSale({ db: suite.db, backend }, venue.cfg, sale.workingOrderId);
    const reprint = (await jobs()).at(-1)!;
    expect(reprint.id).not.toBe(original!.id);
    return { venue, printerId, sale, original: original!.id, reprint: reprint.id };
  }

  it("records the sale on its original and duplicate receipts, and not on its drawer job", async () => {
    const venue = await setupVenue();
    const printerId = await makePrinter({ hasCashDrawer: true });
    await configureReceipt(venue.cfg, { printerId });
    const sale = await sell(venue, "cash");
    await printSaleReceipt({ db: suite.db, backend }, venue.cfg, sale.workingOrderId, "original");
    await reprintSale({ db: suite.db, backend }, venue.cfg, sale.workingOrderId);

    expect((await jobs()).map(({ kind, saleId }) => ({ kind, saleId }))).toEqual([
      { kind: "drawer", saleId: null },
      { kind: "document", saleId: sale.saleId },
      { kind: "document", saleId: sale.saleId },
    ]);
  });

  it("records the sale on an automatically printed receipt", async () => {
    const venue = await setupVenue();
    await configureReceipt(venue.cfg, {
      printerId: await makePrinter(NO_DRAWER),
    });
    const sale = await sell(venue);

    expect((await jobs()).map(({ kind, saleId }) => ({ kind, saleId }))).toEqual([
      { kind: "document", saleId: sale.saleId },
    ]);
  });

  it("counts a failed receipt while the till's reprint waits, and drops it once the reprint has printed", async () => {
    const { printerId, reprint } = await failedThenReprinted();
    expect(await waitingAt(printerId)).toBe(1);

    await setJobs([reprint], { status: "done" });
    expect(await waitingAt(printerId)).toBe(0);
  });

  it("drops a failed resend of the receipt from the Printers screen once the till's reprint has printed", async () => {
    const venue = await setupVenue();
    const printerId = await makePrinter(NO_DRAWER);
    await configureReceipt(venue.cfg, { printerId });
    const sale = await sell(venue);
    const [original] = await jobs();
    await setJobs([original!.id], exhausted);
    const resent = await withTransaction(suite.db, (tx) => resendPrintJob(tx, original!.id));
    await setJobs([resent.jobId], exhausted);
    await reprintSale({ db: suite.db, backend }, venue.cfg, sale.workingOrderId);
    expect(await waitingAt(printerId)).toBe(2);

    await setJobs([(await jobs()).at(-1)!.id], { status: "done" });
    expect(await waitingAt(printerId)).toBe(0);
  });

  it("counts both when the reprint also runs out of attempts", async () => {
    const { printerId, reprint } = await failedThenReprinted();
    await setJobs([reprint], exhausted);

    expect(await waitingAt(printerId)).toBe(2);
  });

  it("counts a reprint that runs out of attempts after the original printed", async () => {
    const venue = await setupVenue();
    const printerId = await makePrinter(NO_DRAWER);
    await configureReceipt(venue.cfg, { printerId });
    const sale = await sell(venue);
    const [original] = await jobs();
    await setJobs([original!.id], { status: "done" });
    await reprintSale({ db: suite.db, backend }, venue.cfg, sale.workingOrderId);
    await setJobs([(await jobs()).at(-1)!.id], exhausted);

    expect(await waitingAt(printerId)).toBe(1);
  });

  it("keeps counting a failed receipt when the reprint prints on another printer", async () => {
    const venue = await setupVenue();
    const first = await makePrinter(NO_DRAWER);
    await configureReceipt(venue.cfg, { printerId: first });
    const sale = await sell(venue);
    const [original] = await jobs();
    await setJobs([original!.id], exhausted);
    const second = await makePrinter(NO_DRAWER);
    await configureReceipt(venue.cfg, { printerId: second });
    await reprintSale({ db: suite.db, backend }, venue.cfg, sale.workingOrderId);
    const reprint = (await jobs()).at(-1)!;
    expect(reprint.printerId).toBe(second);

    await setJobs([reprint.id], { status: "done" });
    expect(await waitingAt(first)).toBe(1);
    expect(await waitingAt(second)).toBe(0);
  });

  it("keeps counting another sale's failed receipt when this sale's reprint prints", async () => {
    const venue = await setupVenue();
    const printerId = await makePrinter(NO_DRAWER);
    await configureReceipt(venue.cfg, { printerId });
    await sell(venue);
    const other = await sell(venue);
    const [failed, printed] = await jobs();
    await setJobs([failed!.id], exhausted);
    await setJobs([printed!.id], { status: "done" });
    await reprintSale({ db: suite.db, backend }, venue.cfg, other.workingOrderId);
    await setJobs([(await jobs()).at(-1)!.id], { status: "done" });

    expect(await waitingAt(printerId)).toBe(1);
  });
});

describe("a record with no device prints nothing", () => {
  it.each(["demo_seed", "readiness_test", "operator_script", "payment_check"] as const)(
    "finds no receipt or payment slip printer for the %s source",
    async (source) => {
      const { cfg } = await setupVenue();
      await configureReceipt(cfg, { printerId: await makePrinter() });
      const found = await withTransaction(suite.db, async (tx) => [
        await resolveReceiptPrinter(tx, jobOrigin(source)),
        await resolvePaymentSlipPrinter(tx, jobOrigin(source)),
      ]);
      expect(found).toEqual([undefined, undefined]);
      // The control: the same venue's device does find its printer.
      expect(
        await withTransaction(suite.db, (tx) => resolveReceiptPrinter(tx, cfg.origin)),
      ).toBeDefined();
    },
  );
});

describe("the device's invoice printer", () => {
  async function officePrinter(active = true): Promise<string> {
    const printerId = await insertA4Printer(suite.db, {
      name: active ? "Back office" : "Old office",
      host: `192.0.2.${active ? 40 : 41}`,
      active,
    });
    return printerId;
  }

  async function profileOf(cfg: DeviceRequestConfig): Promise<string> {
    const [device] = await suite.db
      .select({ profileId: devices.deviceProfileId })
      .from(devices)
      .where(eq(devices.id, cfg.origin.deviceId));
    return device!.profileId;
  }

  const resolve = (origin: Parameters<typeof resolveInvoicePrinter>[1]) =>
    withTransaction(suite.db, (tx) => resolveInvoicePrinter(tx, origin));

  it("resolves the profile's default A4 printer", async () => {
    const { cfg } = await setupVenue();
    const office = await officePrinter();
    await withTransaction(suite.db, async (tx) =>
      listInvoicePrinter(tx, {
        profileId: await profileOf(cfg),
        pagePrinterId: office,
        isDefault: true,
      }),
    );

    expect(await resolve(cfg.origin)).toEqual({ kind: "a4", id: office, name: "Back office" });
    expect(await printerLookup(suite.db, cfg.origin)("invoice")).toBeUndefined();
  });

  it("resolves the device's own receipt-printer choice over the profile's default", async () => {
    const { cfg } = await setupVenue();
    const office = await officePrinter();
    const receipt = await makePrinter();
    await withTransaction(suite.db, async (tx) => {
      const profileId = await profileOf(cfg);
      await listInvoicePrinter(tx, { profileId, pagePrinterId: office, isDefault: true });
      await listInvoicePrinter(tx, { profileId, printerId: receipt, isDefault: false });
      await tx
        .update(devices)
        .set({ invoicePrinterId: receipt })
        .where(eq(devices.id, cfg.origin.deviceId));
    });

    expect(await resolve(cfg.origin)).toEqual({ kind: "receipt", id: receipt, name: "Receipts" });
  });

  it("resolves none when the profile lists no invoice printer, or the origin is not a device", async () => {
    const { cfg } = await setupVenue();
    await officePrinter();

    expect(await resolve(cfg.origin)).toBeUndefined();
    expect(await resolve(jobOrigin("operator_script"))).toBeUndefined();
  });

  it("resolves none for a switched-off choice, never falling back to the profile's default", async () => {
    const { cfg } = await setupVenue();
    const office = await officePrinter();
    const old = await officePrinter(false);
    await withTransaction(suite.db, async (tx) => {
      const profileId = await profileOf(cfg);
      await listInvoicePrinter(tx, { profileId, pagePrinterId: office, isDefault: true });
      await listInvoicePrinter(tx, { profileId, pagePrinterId: old, isDefault: false });
      await tx
        .update(devices)
        .set({ invoicePrinterId: old })
        .where(eq(devices.id, cfg.origin.deviceId));
    });

    expect(await resolve(cfg.origin)).toBeUndefined();
  });
});

describe("receipt issuer", () => {
  it("keeps a department's printed trading name on reprint after its settings change", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter({ hasCashDrawer: false }) });
    await withTransaction(suite.db, (tx) =>
      tx.execute(sql`update departments set trading_name = 'Deli Counter' `),
    );
    const explicitPrintOrder9 = randomUUID();
    const filed = await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      explicitPrintOrder9,
      { zoneId: zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      explicitPrintOrder9,
    );
    await printSaleReceipt(deps(), cfg, explicitPrintOrder9, "original");
    const saleId = await onlySaleId();
    const original = (await printJobsFor()).map((job) =>
      printedLines(new Uint8Array(job.payload)).map((line) => line.trim()),
    )[0]!;
    expect(original.indexOf("Deli Counter")).toBeGreaterThanOrEqual(0);
    const issuerAt = (lines: string[]) =>
      lines.findIndex(
        (line, at) => line === "Receipt Deli Ltd" && lines[at + 1]?.startsWith("NIF: "),
      );
    expect(issuerAt(original)).toBeGreaterThan(0);
    expect(original.indexOf("Deli Counter")).toBeLessThan(issuerAt(original));

    await withTransaction(suite.db, (tx) =>
      tx.execute(sql`update departments set trading_name = 'Renamed', active = 0 `),
    );
    await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, filed, saleId));
    const jobs = await printJobsFor();
    const reprint = printedLines(new Uint8Array(jobs.at(-1)!.payload)).map((line) => line.trim());
    expect(reprint.indexOf("Deli Counter")).toBeGreaterThanOrEqual(0);
    expect(issuerAt(reprint)).toBeGreaterThan(0);
    expect(reprint.indexOf("Deli Counter")).toBeLessThan(issuerAt(reprint));
    expect(reprint).not.toContain("Renamed");
  });

  it("leaves a manual till reprint unqueued when its taxpayer row is missing", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter({ hasCashDrawer: false }) });
    const filed = await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      randomUUID(),
      { zoneId: zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      randomUUID(),
    );
    const saleId = await onlySaleId();
    await withTransaction(suite.db, (tx) => tx.delete(taxpayer));

    await expect(
      withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, filed, saleId)),
    ).resolves.toBeUndefined();
    expect(await printJobsFor()).toEqual([]);
  });

  it("prints the taxpayer's own name and NIF when the ticket carries no filed issuer", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter({ hasCashDrawer: false }) });
    const filed = await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      randomUUID(),
      { zoneId: zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      randomUUID(),
    );
    const withoutIssuer = { ...filed, issuer: undefined };
    const taxpayer = (await withTransaction(suite.db, (tx) => readTaxpayer(tx)))!;
    const saleId = await onlySaleId();

    await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, withoutIssuer, saleId));
    const [fallback] = (await printJobsFor()).map((job) =>
      decodeTicket(new Uint8Array(job.payload)),
    );
    expect(fallback).toContain(taxpayer.legalName);
    expect(fallback).toContain(taxpayer.taxId);

    // The control: a ticket that does carry a filed issuer prints that one instead.
    await withTransaction(suite.db, (tx) => tx.delete(printJobs));
    await withTransaction(suite.db, (tx) =>
      enqueueReceiptReprint(
        tx,
        cfg,
        { ...filed, issuer: { venueName: "Recorded issuer SL", nif: "B99999999" } },
        saleId,
      ),
    );
    const [recorded] = (await printJobsFor()).map((job) =>
      decodeTicket(new Uint8Array(job.payload)),
    );
    expect(recorded).toContain("Recorded issuer SL");
    expect(recorded).not.toContain(taxpayer.legalName);
  });
});

describe("a party's receipt names the party and its tables (spec §8)", () => {
  /** The receipt a party at Table 4 and 5 is printed when it pays, named `name` when one is given. */
  async function receiptOfJoinedParty(name?: string): Promise<string> {
    const v = await setupPartyVenue(suite.db);
    const [{ departmentId }] = await suite.db
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, v.tables.zoneId));
    await storeDepartmentReceipt(departmentId!, { operationDescription: "Restaurant" });
    await configureReceipt(v.cfg, { printerId: await makePrinter() });
    const table4Id = await v.table("Table 4");
    const table5Id = await v.table("Table 5");
    const { partyId, tabId } = await seat(v, table4Id);
    await join(v, partyId, table5Id);
    if (name !== undefined) await nameParty(v, partyId, name);
    await orderForParty(v, partyId, ["Burger"], tabId);

    await pay(v, tabId, "12.00");
    await printSaleReceipt({ db: v.db, backend: v.backend }, v.cfg, tabId, "original");

    const receipts = (await printJobsFor())
      .map((job) => decodeTicket(new Uint8Array(job.payload)))
      .filter((text) => text.includes("TOTAL"));
    expect(receipts).toHaveLength(1);
    return receipts[0]!;
  }

  it("prints a named party's name and all its tables", async () => {
    expect(await receiptOfJoinedParty("Ann")).toMatch(/^Ann · Table 4, Table 5 +Pedido \d+$/mu);
  });

  it("prints an unnamed party's tables alone", async () => {
    const receipt = await receiptOfJoinedParty();
    expect(receipt).toMatch(/^Table 4, Table 5 +Pedido \d+$/mu);
    expect(receipt).not.toContain("· Table 4, Table 5");
  });

  it("names a party's bill by its own label once the party holds no table", async () => {
    const v = await setupPartyVenue(suite.db);
    const table4Id = await v.table("Table 4");
    const { partyId, tabId } = await seat(v, table4Id);
    await nameParty(v, partyId, "Ann");
    await orderForParty(v, partyId, ["Burger", "Red wine bottle"], tabId);
    const checkId = await split(v, partyId, tabId, [2]);
    await inTx(v, (tx) =>
      tx.update(partyTables).set({ leftAt: nowIso() }).where(eq(partyTables.partyId, partyId)),
    );

    const { orderLabel } = await inTx(v, (tx) => readReceiptOrder(tx, checkId));

    expect(orderLabel).toBe("Table 4");
  });

  it("still names a counter order's delivery table", async () => {
    const v = await setupPartyVenue(suite.db);
    const terraceTableId = await v.table("Terrace 2");
    const orderId = randomUUID();
    await inTx(v, (tx) =>
      createOpenOrder(tx, v.cfg, orderId, [], null, { deliveryTableId: terraceTableId }),
    );

    const { orderLabel } = await inTx(v, (tx) => readReceiptOrder(tx, orderId));

    expect(orderLabel).toBe("Terrace 2");
  });
});

describe("a party's receipt prints its guests and the amount per person", () => {
  /** The receipt printed when a party seated with `guests` pays one Burger at 12,00 €. */
  async function receiptOfParty(guests: number | null): Promise<string> {
    const v = await setupPartyVenue(suite.db);
    const [{ departmentId }] = await suite.db
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, v.tables.zoneId));
    await storeDepartmentReceipt(departmentId!, { operationDescription: "Restaurant" });
    await configureReceipt(v.cfg, { printerId: await makePrinter() });
    const { partyId, tabId } = await seat(v, await v.table("Table 12"), guests);
    await orderForParty(v, partyId, ["Burger"], tabId);

    await pay(v, tabId, "12.00");
    await printSaleReceipt({ db: v.db, backend: v.backend }, v.cfg, tabId, "original");

    const receipts = (await printJobsFor())
      .map((job) => decodeTicket(new Uint8Array(job.payload)))
      .filter((text) => text.includes("TOTAL"));
    expect(receipts).toHaveLength(1);
    return receipts[0]!;
  }

  it("prints a party of 4's guests and its share of 12,00 €", async () => {
    const receipt = await receiptOfParty(4);
    expect(receipt).toContain("4 comensales · por persona");
    expect(receipt).toContain("3,00 €");
  });

  it("prints no guests for a party seated with no count", async () => {
    expect(await receiptOfParty(null)).not.toContain("comensal");
  });

  /**
   * A party of 4 that paid one Burger at 12,00 € in a department printing on request, whose sale
   * holds `stored` as its receipt's guests.
   */
  async function partyWithStoredGuests(stored: number | null) {
    const v = await setupPartyVenue(suite.db);
    const printerId = await makePrinter();
    await configureReceipt(v.cfg, { printerId });
    const { partyId, tabId } = await seat(v, await v.table("Table 13"), 4);
    await orderForParty(v, partyId, ["Burger"], tabId);
    await pay(v, tabId, "12.00", stored);
    const deps = { db: v.db, backend: v.backend };
    /** Each receipt printed since the last call. */
    let seen = 0;
    const newReceipts = async () => {
      const jobs = await inTx(v, (tx) =>
        tx
          .select({ payload: printJobs.payload })
          .from(printJobs)
          .where(eq(printJobs.printerId, printerId))
          .orderBy(sql`rowid`),
      );
      const all = jobs
        .map((job) => decodeTicket(new Uint8Array(job.payload!)))
        .filter((text) => text.includes("TOTAL"));
      const fresh = all.slice(seen);
      seen = all.length;
      return fresh;
    };
    const changeCountTo = async (guestCount: number) => {
      const expectedPartyRevision = await revisionOf(v, partyId);
      await inTx(v, (tx) => setPartyGuestCount(tx, { partyId, guestCount, expectedPartyRevision }));
    };
    return {
      newReceipts,
      changeCountTo,
      print: () => printSaleReceipt(deps, v.cfg, tabId, "original"),
      reprint: () => reprintSale(deps, v.cfg, tabId),
    };
  }

  it("prints the stored guests on Print receipt and every Reprint, whatever the party's count becomes", async () => {
    const sale = await partyWithStoredGuests(5);
    expect(await sale.newReceipts()).toEqual([]);

    await sale.print();
    const [original] = await sale.newReceipts();
    expect(original).toContain("5 comensales · por persona");
    expect(original).toContain("2,40 €");
    expect(original).not.toContain("DUPLICADO");

    await sale.reprint();
    const [copy] = await sale.newReceipts();
    expect(copy).toContain("5 comensales · por persona");
    expect(copy).toContain("2,40 €");
    expect(copy).toContain("DUPLICADO");

    await sale.changeCountTo(6);
    await sale.reprint();
    const [later] = await sale.newReceipts();
    expect(later).toContain("5 comensales · por persona");
    expect(later).toContain("2,40 €");
  });

  it("prints no guests on Print receipt or Reprint when the stored row says none", async () => {
    const sale = await partyWithStoredGuests(null);

    await sale.print();
    await sale.reprint();
    const receipts = await sale.newReceipts();
    expect(receipts).toHaveLength(2);
    for (const receipt of receipts) expect(receipt).not.toContain("comensal");
  });

  /**
   * A venue printing automatically, and a way to seat a party of 4 at a new table that pays one
   * Burger at 12,00 € in cash, sending `chosen` as its guests unless it is left out.
   */
  async function partiesPaying() {
    const v = await setupPartyVenue(suite.db);
    const printerId = await makePrinter();
    await configureReceipt(v.cfg, { printerId });
    const deps = { db: v.db, backend: v.backend };
    const pays = async (table: string, ...chosen: [] | [number | null]) => {
      const { partyId, tabId } = await seat(v, await v.table(table), 4);
      await orderForParty(v, partyId, ["Burger"], tabId);
      await pay(v, tabId, "12.00", ...chosen);
      await printSaleReceipt({ db: v.db, backend: v.backend }, v.cfg, tabId, "original");
      const [sale] = await inTx(v, (tx) =>
        tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, tabId)),
      );
      const saleId = sale!.id;
      return {
        partyId,
        saleId,
        /** Every receipt of this sale printed so far, oldest first. */
        receipts: async () =>
          (
            await inTx(v, (tx) =>
              tx
                .select({ payload: printJobs.payload })
                .from(printJobs)
                .where(eq(printJobs.saleId, saleId))
                .orderBy(sql`rowid`),
            )
          )
            .map((job) => decodeTicket(new Uint8Array(job.payload!)))
            .filter((text) => text.includes("TOTAL")),
        stored: () =>
          inTx(v, (tx) =>
            tx.select({ guests: sales.receiptGuestCount }).from(sales).where(eq(sales.id, saleId)),
          ),
        guestCount: async () => (await partyRow(v, partyId)).guestCount,
        changeCountTo: async (guestCount: number) => {
          const expectedPartyRevision = await revisionOf(v, partyId);
          await inTx(v, (tx) =>
            setPartyGuestCount(tx, { partyId, guestCount, expectedPartyRevision }),
          );
        },
        reprint: () => reprintSale(deps, v.cfg, tabId),
      };
    };
    return { v, pays };
  }

  function filedFacts(v: { db: typeof suite.db }, saleId: string) {
    const strip = (row: Record<string, unknown>, keys: string[]) =>
      Object.fromEntries(Object.entries(row).filter(([key]) => !keys.includes(key)));
    const [sale] = v.db.all<Record<string, unknown>>(sql`select * from sales where id = ${saleId}`);
    const [fiscalRecord] = v.db.all<Record<string, unknown>>(
      sql`select * from verifactu_records where sale_id = ${saleId}`,
    );
    return {
      sale: strip(sale!, [
        "id",
        "working_order_id",
        "invoice_number",
        "issued_at",
        "receipt_guest_count",
      ]),
      fiscalRecord: strip(fiscalRecord!, [
        "id",
        "sale_id",
        "secuencia",
        "num_serie_factura",
        "fecha_hora_huso_gen_registro",
        "creado_en",
        "primer_registro",
        "anterior_id_emisor_factura",
        "anterior_num_serie_factura",
        "anterior_fecha_expedicion_factura",
        "anterior_huella",
        "huella",
      ]),
    };
  }

  it("prints the guests chosen at payment, files the same as without them, and repeats them on a Reprint", async () => {
    const { v, pays } = await partiesPaying();
    const chosen = await pays("Table 14", 5);
    const [original] = await chosen.receipts();
    expect(original).toContain("5 comensales · por persona");
    expect(original).toContain("2,40 €");
    expect(await chosen.guestCount()).toBe(4);

    const plain = await pays("Table 15");
    expect(filedFacts(v, chosen.saleId)).toEqual(filedFacts(v, plain.saleId));

    await chosen.changeCountTo(6);
    await chosen.reprint();
    const [, copy] = await chosen.receipts();
    expect(copy).toContain("5 comensales");
    expect(copy).toContain("DUPLICADO");
  });

  it("stores the party's count whether the field is sent as it was or not at all, and a later Reprint repeats it", async () => {
    const { pays } = await partiesPaying();
    const asItWas = await pays("Table 16", 4);
    const unsent = await pays("Table 17");
    expect(await asItWas.stored()).toEqual([{ guests: 4 }]);
    expect(await unsent.stored()).toEqual([{ guests: 4 }]);

    for (const sale of [asItWas, unsent]) {
      await sale.changeCountTo(6);
      await sale.reprint();
      const [, copy] = await sale.receipts();
      expect(copy).toContain("4 comensales · por persona");
      expect(copy).toContain("DUPLICADO");
    }
  });
});

describe("the receipt's top block: logo, address, phone and email", () => {
  const LOGO = `${"a".repeat(64)}.png`;
  /** 16 × 2 dots: a printable raster for either paper. */
  const LOGO_BITS = [0xff, 0x00, 0x0f, 0xf0];
  const logoRaster = {
    widthDots: 16,
    heightDots: 2,
    data: Buffer.from(LOGO_BITS).toString("base64"),
  };

  async function storeReceipt(
    receipt: Record<string, unknown> & { logoRasters?: ReceiptLogoRasters },
  ): Promise<void> {
    await withTransaction(suite.db, async (tx) => {
      const { logoRasters, ...decoration } = receipt;
      const authored = { operationDescription: "On-premises sale", ...decoration };
      if (typeof decoration.logo === "string") {
        const [image] = await tx
          .select({ id: mediaImages.id })
          .from(mediaImages)
          .where(eq(mediaImages.filename, decoration.logo));
        if (!image) await seedPhotoMetadata(tx, { filename: decoration.logo, names: {} });
      }
      const rows = await tx.select({ id: departments.id }).from(departments);
      for (const row of rows)
        await seedDepartmentReceipt(tx, row.id, authored, logoRasters ?? null);
    });
  }

  async function sellOne(cfg: DeviceRequestConfig, each: { menuItemId: string }, zoneId: string) {
    const workingOrderId = randomUUID();
    const ticket = await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      workingOrderId,
      { zoneId: zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      workingOrderId,
    );
    await printSaleReceipt(deps(), cfg, workingOrderId, "original");
    return ticket;
  }

  /** The receipt jobs' payloads, oldest first. */
  async function receiptPayloads(): Promise<Uint8Array[]> {
    return (await printJobsFor())
      .map((job) => new Uint8Array(job.payload))
      .filter((payload) => decodeTicket(payload).includes("VERI*FACTU"));
  }

  /** The pictures a payload prints that are not a drawn line of text, as width, height and bits. */
  function pictures(payload: Uint8Array): [number, number, number[]][] {
    return printedCommands(payload)
      .filter((command) => command.widthDots !== undefined && command.text === undefined)
      .map((command) => [command.widthDots!, command.heightDots!, [...command.bytes.subarray(8)]]);
  }

  /** The centred lines from the legal name to the rule that ends the block, trimmed. */
  function topBlock(payload: Uint8Array): string[] {
    const lines = printedLines(payload).map((line) => line.trim());
    const name = lines.indexOf("Receipt Deli Ltd");
    expect(name).toBeGreaterThanOrEqual(0);
    return lines.slice(
      name,
      lines.findIndex((line, at) => at > name && /^-+$/.test(line)),
    );
  }

  it("prints the stored logo for the printer's paper, then the venue's address, phone and email", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    await storeReceipt({
      printAddress: true,
      logo: LOGO,
      phone: "+34 910 000 000",
      email: "hola@deli.test",
      logoRasters: {
        "58mm": { widthDots: 8, heightDots: 1, data: Buffer.from([0x81]).toString("base64") },
        "80mm": logoRaster,
      },
    });

    await sellOne(cfg, each, zoneId);
    const [payload] = await receiptPayloads();
    // The QR first, then the 80 mm logo.
    expect(pictures(payload!).slice(1)).toEqual([[16, 2, LOGO_BITS]]);
    const taxId = (await withTransaction(suite.db, (tx) => readTaxpayer(tx)))!.taxId;
    expect(topBlock(payload!)).toEqual([
      "Receipt Deli Ltd",
      `NIF: ${taxId}`,
      "Calle Mayor 1",
      "28013 Madrid",
      "Tel. +34 910 000 000",
      "hola@deli.test",
    ]);
  });

  it("leaves out a province the taxpayer's country names the city by, reading the taxpayer once for the ticket and once for the paper", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter() });
    await storeReceipt({ printAddress: true });
    await seedVenueSettings(suite.db, {
      postalCode: "03001",
      city: "Alicante",
      province: "Alicante/Alacant",
    });
    const workingOrderId = randomUUID();
    await payCounterBasket(
      { ...deps(), admission: testTradingAdmission() },
      cfg,
      await counterOperator(cfg),
      workingOrderId,
      { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      { method: "card", entry: "manual" },
      workingOrderId,
    );
    const taxpayerReads = vi.spyOn(database, "readTaxpayer");
    try {
      await printSaleReceipt(deps(), cfg, workingOrderId, "original");
      expect(taxpayerReads).toHaveBeenCalledTimes(2);
    } finally {
      taxpayerReads.mockRestore();
    }
    const [payload] = await receiptPayloads();
    expect(topBlock(payload!).slice(2)).toEqual(["Calle Mayor 1", "03001 Alicante"]);
  });

  it("a photo replacement refreshes both papers and retained department logos while queued receipt bytes stay fixed", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter() });
    await suite.db.insert(departments).values({
      name: "Retained logo department",
      tradingName: "Retained",
      active: false,
    });
    const languages = await readSavedContentLanguages(suite.db);
    expect(languages).toBeDefined();
    const language = languages!.defaultLanguage;
    async function solid(background: string) {
      const bytes = await sharp({ create: { width: 800, height: 200, channels: 3, background } })
        .png()
        .toBuffer();
      return prepareImage(new Uint8Array(bytes), { maxUploadBytes: 20 * 1024 * 1024 });
    }
    const white = await solid("white");
    const black = await solid("black");
    const { image } = await withTransaction(suite.db, (tx) =>
      uploadImage(tx, { image: white, names: { [language]: "Logo" } }),
    );
    const whiteRasters = await drawLogoRasters(white.bytes);
    await storeReceipt({ logo: image.filename, phone: "910111111", logoRasters: whiteRasters });
    const first = await sellOne(cfg, each, zoneId);
    const answer = structuredClone(first);
    const queued = await printJobsFor();
    const saved = await suite.db
      .select({
        departmentId: departments.id,
        receipt: departments.receiptText,
      })
      .from(departments);
    const policySnapshot = async () =>
      (await suite.db.select().from(departments)).map((row) =>
        Object.fromEntries(
          Object.entries(row).filter(
            ([key]) =>
              ![
                "receiptText",
                "receiptLogoImageId",
                "receiptLogoRasters",
                "receiptUpdatedAt",
              ].includes(key),
          ),
        ),
      );
    const policies = await policySnapshot();
    const framing = { x: 7500, y: 5000, zoom: 200 };
    const blackRasters = await drawLogoRasters(
      await renderRendition(black.bytes, "display", framing),
    );
    await withTransaction(suite.db, (tx) =>
      saveImage(
        tx,
        image.id,
        { names: image.names, framing, expectedRevision: image.revision },
        black,
        blackRasters,
        language,
      ),
    );
    expect(
      await suite.db
        .select({
          departmentId: departments.id,
          receipt: departments.receiptText,
        })
        .from(departments),
    ).toEqual(saved);
    expect(await policySnapshot()).toEqual(policies);
    const retained = await suite.db.select().from(departments);
    expect(retained.length).toBeGreaterThanOrEqual(2);
    for (const row of retained)
      for (const paper of ["58mm", "80mm"] as const) {
        expect(row.receiptLogoRasters![paper]).not.toEqual(whiteRasters[paper]);
        expect(new Set(Buffer.from(row.receiptLogoRasters![paper].data, "base64"))).toEqual(
          new Set([255]),
        );
      }
    expect(await printJobsFor()).toEqual(queued);
    const second = await sellOne(cfg, each, zoneId);
    const payloads = await receiptPayloads();
    expect(payloads).toHaveLength(2);
    expect(new Set(pictures(payloads[0]!).at(-1)![2])).toEqual(new Set([0]));
    expect(new Set(pictures(payloads[1]!).at(-1)![2])).toEqual(new Set([255]));
    expect(first.receiptTrim).toMatchObject({
      logo: image.filename,
      logoUrl: `/media/renditions/v1/${white.filename}/display/5000-5000-100.webp`,
    });
    expect(second.receiptTrim).toMatchObject({
      logo: image.filename,
      logoUrl: `/media/renditions/v1/${black.filename}/display/7500-5000-200.webp`,
    });
    expect(first).toEqual(answer);
  });

  it("prints no address when the receipt switches it off", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter() });
    await storeReceipt({ printAddress: false });

    await sellOne(cfg, each, zoneId);
    const [payload] = await receiptPayloads();
    const taxId = (await withTransaction(suite.db, (tx) => readTaxpayer(tx)))!.taxId;
    expect(topBlock(payload!)).toEqual(["Receipt Deli Ltd", `NIF: ${taxId}`]);
  });

  it.each([
    // Three bytes for a 16 × 2 picture, which needs four: the printer command would refuse it.
    ["three bytes for a picture that needs four", "////"],
    ["ten million characters of data", "A".repeat(10_000_000)],
  ])("files and prints the sale without a logo when the stored picture has %s", async (_, data) => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter() });
    await storeReceipt({
      printAddress: true,
      logo: LOGO,
      logoRasters: { "58mm": logoRaster, "80mm": { ...logoRaster, data } },
    });

    const result = await sellOne(cfg, each, zoneId);
    expect(result.total).toBe("1.50");
    expect(await fiscalRecordCount()).toBe(1);
    const [payload] = await receiptPayloads();
    expect(pictures(payload!)).toHaveLength(1);
    expect(topBlock(payload!)).toContain("Calle Mayor 1");
  });

  it.each([
    ["a number for the slogan", { headerSubtitle: 5 }],
    ["a number for the phone", { phone: 5 }],
    ["an object for the email", { email: {} }],
    ["a list for the footer", { footerMessage: [] }],
    ["a word for the address switch, which omits the address", { printAddress: "no" }],
  ])("files and prints the sale without a trim field stored as %s", async (_, trim) => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter() });
    await storeReceipt(trim);

    const result = await sellOne(cfg, each, zoneId);
    expect(result.total).toBe("1.50");
    expect(await fiscalRecordCount()).toBe(1);
    const [payload] = await receiptPayloads();
    const taxId = (await withTransaction(suite.db, (tx) => readTaxpayer(tx)))!.taxId;
    expect(topBlock(payload!)).toEqual(["Receipt Deli Ltd", `NIF: ${taxId}`]);
    // The footer prints after the tender line.
    const lines = printedLines(payload!).map((line) => line.trim());
    const tenderAt = lines.findIndex((line) => /^Tarjeta\s+1,50 €$/.test(line));
    expect(tenderAt).toBeGreaterThan(0);
    expect(lines.slice(tenderAt + 1).filter(Boolean)).toEqual([]);
  });

  it("reprints with the trim saved since, as it does the slogan", async () => {
    const { cfg, each, zoneId } = await setupVenue();
    await configureReceipt(cfg, { printerId: await makePrinter() });
    const filed = await sellOne(cfg, each, zoneId);
    const saleId = await onlySaleId();
    await storeReceipt({
      logo: LOGO,
      phone: "910000000",
      printAddress: false,
      logoRasters: { "58mm": logoRaster, "80mm": logoRaster },
    });

    await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, filed, saleId));
    const [original, reprint] = await receiptPayloads();
    expect(pictures(original!)).toHaveLength(1);
    expect(topBlock(original!)).not.toContain("Calle Mayor 1");
    expect(pictures(reprint!).slice(1)).toEqual([[16, 2, LOGO_BITS]]);
    expect(topBlock(reprint!)).toContain("Tel. 910000000");
    expect(topBlock(reprint!)).not.toContain("Calle Mayor 1");
  });
});

describe("automatic F1 receipt delivery enrollment", () => {
  async function issued(
    attributed = true,
    full = true,
    beforeCommit?: (
      tx: Transaction,
      value: {
        cfg: DeviceRequestConfig;
        ticket: Awaited<ReturnType<typeof readSettledTicket>>;
        saleId: string;
      },
    ) => Promise<void>,
    receipt?: Parameters<typeof recordSale>[2]["receipt"],
  ) {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    return withTransaction(suite.db, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
      const [operator] = await tx.select({ id: persons.id }).from(persons);
      const [series] = await tx
        .select(seriesWithNextNumber)
        .from(invoiceSeries)
        .where(eq(invoiceSeries.purpose, full ? "full" : "standard"));
      const orderId = randomUUID();
      await createOpenOrder(
        tx,
        cfg,
        orderId,
        [{ menuItemId: each.menuItemId, quantity: "1" }],
        null,
        { zoneId },
      );
      const sale = await recordSale(tx, backend, {
        ...(receipt && { receipt }),
        operationDescription: "On-premises sale",
        origin: cfg.origin,
        nodeId: cfg.nodeId,
        seriesId: brandSeriesId(series!.id),
        workingOrderId: brandWorkingOrderId(orderId),
        locale: LOCALE,
        invoiceLocales: [LOCALE],
        counterparty: full
          ? { taxId: "12345678Z", legalName: "Customer", countryCode: "ES" }
          : null,
        recipientAddress: full ? "Customer Street 9, Madrid" : null,
        total: "1.50",
        lines: [
          {
            lineNo: 1,
            name: "Mineral water",
            descriptions: { "es-ES": "Mineral water" },
            quantity: "1",
            unitPrice: "1.50",
            vatRate: "21",
            lineTotal: "1.50",
          },
        ],
        clock,
        settlement: { kind: "deferred" },
        ...(attributed ? { operatorId: operator!.id } : {}),
      });
      const ticket = await readSettledTicket(backend, tx, cfg, orderId);
      await beforeCommit?.(tx, { cfg, ticket, saleId: sale.saleId });
      return {
        cfg,
        printerId,
        saleId: sale.saleId,
        orderId,
        zoneId,
        ticket,
        personId: operator!.id,
      };
    });
  }

  it.each([true, false])("waits for an explicit document command (full=%s)", async (full) => {
    const { cfg, saleId, ticket, personId } = await issued(true, full);
    await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
    expect(await suite.db.select().from(printJobs)).toEqual([]);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
    await withTransaction(suite.db, (tx) =>
      enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId }),
    );
    expect(await suite.db.select().from(printJobs)).toEqual([
      expect.objectContaining({ saleId, receiptCopy: false, kind: "document" }),
    ]);
    expect(await suite.db.select().from(drawerOpens)).toEqual([]);
  });

  it.each(["queued", "sending", "sent"] as const)(
    "keeps the simplified receipt's original with an email that is %s",
    async (status) => {
      const { cfg, saleId, ticket, personId } = await issued(true, false);
      const email = await withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, saleId, {
          medium: "email",
          requestKey: randomUUID(),
          personId,
          recipient: "guest@example.test",
        }),
      );
      await suite.db
        .update(invoiceDeliveries)
        .set({ status })
        .where(eq(invoiceDeliveries.id, email.id));
      const print = () =>
        withTransaction(suite.db, (tx) =>
          enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId }),
        );
      if (status === "sent") {
        await print();
        const jobs = await suite.db.select().from(printJobs);
        expect(jobs).toHaveLength(1);
        expect(jobs[0]).toMatchObject({ kind: "document", receiptCopy: true });
        expect(decodeTicket(new Uint8Array(jobs[0]!.payload!))).toContain(
          receiptLabelsFor(LOCALE).duplicate,
        );
        await suite.db
          .update(printJobs)
          .set({ status: "done" })
          .where(eq(printJobs.id, jobs[0]!.id));
        const resent = await withTransaction(suite.db, (tx) =>
          resendInvoicePrintJob(tx, saleReceiptLayout(backend, cfg), jobs[0]!.id, personId),
        );
        const [copy] = await suite.db
          .select()
          .from(printJobs)
          .where(eq(printJobs.id, resent.jobId));
        const [roll] = await suite.db
          .select({ ...receiptRollColumns })
          .from(printers)
          .where(and(isReceiptPrinter(), eq(printers.id, jobs[0]!.printerId)));
        expect(copy).toMatchObject({
          receiptCopy: true,
          resendOf: jobs[0]!.id,
          printerId: jobs[0]!.printerId,
          payload: await withTransaction(suite.db, (tx) =>
            saleReceiptLayout(backend, cfg)(tx, saleId, true, roll!, null),
          ),
        });
        expect(decodeTicket(new Uint8Array(copy!.payload!))).toContain(
          receiptLabelsFor(LOCALE).duplicate,
        );
      } else {
        await expect(print()).rejects.toMatchObject({ code: "invoice_delivery.active" });
        expect(await suite.db.select().from(printJobs)).toEqual([]);
      }
      expect(await suite.db.select().from(drawerOpens)).toEqual([]);
    },
  );

  it("propagates an engine rollback and reports no successful optional rollback", async () => {
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(
        issued(true, true, async (tx, value) => {
          const [sale] = await tx.select().from(sales).where(eq(sales.id, value.saleId));
          await tx
            .update(workingOrders)
            .set({
              invoiceDelivery: {
                medium: "email",
                recipient: "customer@example.test",
                personId: sale!.operatorId!,
              },
            })
            .where(eq(workingOrders.id, sale!.workingOrderId!));
          await tx.execute(
            sql`create trigger test_engine_receipt_rollback before insert on invoice_deliveries begin select raise(rollback, 'engine transaction invalidated'); end`,
          );
          await enqueueSaleReceipt(tx, value.cfg, value.ticket, value.saleId);
        }),
      ).rejects.toThrow("engine transaction invalidated");
      expect(warning.mock.calls).toEqual([]);
      expect(await suite.db.select().from(sales)).toEqual([]);
      expect(await suite.db.select().from(printJobs)).toEqual([]);
      expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
      expect(await suite.db.select().from(verifactuRecords)).toEqual([]);
      expect(
        (
          await suite.db.execute(
            sql`select name from sqlite_schema where name = 'test_engine_receipt_rollback'`,
          )
        ).rows,
      ).toEqual([]);
    } finally {
      warning.mockRestore();
    }
  });

  it("returns an explicit copy failure without rewriting an already-issued invoice", async () => {
    const { cfg, saleId, ticket } = await issued();
    const before = await suite.db.select().from(sales);
    const fiscalBefore = await suite.db.select().from(verifactuRecords);
    const formatter = vi.spyOn(receiptTicket, "formatReceipt").mockImplementationOnce(() => {
      throw new Error("explicit print failure");
    });
    try {
      await expect(
        withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, saleId)),
      ).rejects.toThrow("explicit print failure");
      expect(await suite.db.select().from(sales)).toEqual(before);
      expect(await suite.db.select().from(verifactuRecords)).toEqual(fiscalBefore);
      expect(await suite.db.select().from(printJobs)).toEqual([]);
      expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
    } finally {
      formatter.mockRestore();
    }
    await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, saleId));
    expect(await suite.db.select().from(printJobs)).toEqual([
      expect.objectContaining({ saleId, receiptCopy: true }),
    ]);
    expect(await suite.db.select().from(sales)).toEqual(before);
  });

  it("omits a refused staged delivery reservation inside an invoice transaction", async () => {
    await issued(true, true, async (tx, value) => {
      const [sale] = await tx.select().from(sales).where(eq(sales.id, value.saleId));
      await tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "email",
            recipient: "customer@example.test",
            personId: sale!.operatorId!,
          },
        })
        .where(eq(workingOrders.id, sale!.workingOrderId!));
      await tx.execute(
        sql`create trigger test_staged_delivery_refusal before insert on invoice_deliveries when new.medium = 'email' begin select raise(abort, 'optional staged refusal'); end`,
      );
      try {
        expect(await reserveStagedInvoiceDelivery(tx, value.saleId)).toBeUndefined();
        await enqueueSaleReceipt(tx, value.cfg, value.ticket, value.saleId);
        await tx.update(taxpayer).set({ legalName: "Staged refusal did not abort invoice" });
      } finally {
        await tx.execute(sql`drop trigger test_staged_delivery_refusal`);
      }
    });
    expect(await fiscalRecordCount()).toBe(1);
    expect(await suite.db.select().from(sales)).toHaveLength(1);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
    expect(await suite.db.select().from(printJobs)).toEqual([]);
    expect((await readTaxpayer(suite.db))!.legalName).toBe("Staged refusal did not abort invoice");
  });

  it("rolls back a partial explicit original on a delivery refusal without changing the issued invoice", async () => {
    const { cfg, saleId, ticket, personId } = await issued();
    const before = await suite.db.select().from(sales);
    await suite.db.execute(
      sql`create trigger test_receipt_delivery_refusal before insert on invoice_deliveries begin select raise(abort, 'explicit receipt refusal'); end`,
    );
    try {
      await expect(
        withTransaction(suite.db, (tx) =>
          enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId }),
        ),
      ).rejects.toThrow("explicit receipt refusal");
      expect(await suite.db.select().from(sales)).toEqual(before);
      expect(await suite.db.select().from(printJobs)).toEqual([]);
      expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
      expect(await fiscalRecordCount()).toBe(1);
    } finally {
      await suite.db.execute(sql`drop trigger test_receipt_delivery_refusal`);
    }
    await withTransaction(suite.db, (tx) =>
      enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId }),
    );
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(1);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([
      expect.objectContaining({ saleId, medium: "receipt", printJobId: jobs[0]!.id }),
    ]);
    expect(await fiscalRecordCount()).toBe(1);
  });

  it.each(["absent", "null"] as const)(
    "omits optional decoration with an %s department header",
    async (kind) => {
      const { cfg, saleId, ticket } = await issued(
        true,
        true,
        undefined,
        kind === "null"
          ? {
              guestCount: null,
              departmentId: null,
              tradingName: "Inconsistent brand",
              printsTradingName: true,
            }
          : undefined,
      );

      const [department] = await suite.db.select().from(departments);
      await storeDepartmentReceipt(department!.id, {
        headerSubtitle: { "es-ES": "Default department text" },
        email: "default@example.test",
      });
      await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, saleId));
      const jobs = await suite.db.select().from(printJobs);
      expect(jobs).toHaveLength(1);
      const text = decodeTicket(jobs[0]!.payload);
      expect(text).not.toContain("Venue subtitle");
      expect(text).not.toContain("Venue footer");
      expect(text).not.toContain("910000000");
      expect(text).not.toContain("venue@example.test");
      expect(text).not.toContain("Default department text");
      expect(text).not.toContain("default@example.test");
      expect(text).not.toContain("Inconsistent brand");
      expect(await fiscalRecordCount()).toBe(1);
    },
  );

  it.each(["absent", "null"] as const)(
    "a sale with no department prints the theme's logo: header %s",
    async (kind) => {
      const { cfg, saleId, ticket } = await issued(
        true,
        true,
        undefined,
        kind === "null"
          ? {
              guestCount: null,
              departmentId: null,
              tradingName: "Inconsistent brand",
              printsTradingName: true,
            }
          : undefined,
      );
      await putThemeInUse(suite.db);
      await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, saleId));
      const jobs = await suite.db.select().from(printJobs);
      expect(jobs).toHaveLength(1);
      expect(logos(jobs[0]!.payload!)).toEqual([[0xf0, 0x0f]]);
      expect(await fiscalRecordCount()).toBe(1);
    },
  );

  it("enrolls the explicit original with its recorded issuer", async () => {
    const { cfg, printerId, saleId, ticket, personId } = await issued();
    const invoices = await suite.db.select().from(sales);
    const fiscal = await suite.db.select().from(verifactuRecords);
    await withTransaction(suite.db, (tx) =>
      enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId }),
    );
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ saleId, printerId, receiptCopy: false, kind: "document" });
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([
      expect.objectContaining({
        saleId,
        printJobId: jobs[0]!.id,
        personId,
        medium: "receipt",
        designation: "original",
        status: "queued",
        generation: 1,
      }),
    ]);
    expect(decodeTicket(new Uint8Array(jobs[0]!.payload!))).not.toContain("DUPLICADO");
    expect(opensDrawer(new Uint8Array(jobs[0]!.payload!))).toBe(false);
    await withTransaction(suite.db, (tx) =>
      enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId }),
    );
    expect(await suite.db.select().from(printJobs)).toEqual(jobs);
    expect(await suite.db.select().from(invoiceDeliveries)).toHaveLength(1);
    expect(await suite.db.select().from(sales)).toEqual(invoices);
    expect(await suite.db.select().from(verifactuRecords)).toEqual(fiscal);
    expect(await suite.db.select().from(drawerOpens)).toEqual([]);
  });

  it.each(["email", "a4"] as const)(
    "queues the saved %s original without a receipt and replays its reservation after completion",
    async (medium) => {
      const { cfg, saleId, orderId, ticket, personId } = await issued();
      const pagePrinterId = randomUUID();
      await withTransaction(suite.db, async (tx) => {
        await insertA4Printer(tx, { id: pagePrinterId, name: "Invoice A4", host: "127.0.0.1" });
        await tx
          .update(workingOrders)
          .set({
            invoiceDelivery:
              medium === "email"
                ? { medium, recipient: "customer@example.test", personId }
                : { medium, pagePrinterId, personId, deviceId: cfg.origin.deviceId },
          })
          .where(eq(workingOrders.id, orderId));
      });
      const invoices = await suite.db.select().from(sales);
      const fiscal = await suite.db.select().from(verifactuRecords);
      await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
      const deliveries = await suite.db.select().from(invoiceDeliveries);
      expect(deliveries).toEqual([
        expect.objectContaining({
          saleId,
          medium,
          personId,
          designation: "original",
          status: "queued",
          generation: 1,
          printJobId: medium === "a4" ? expect.any(String) : null,
          ...(medium === "email"
            ? { recipient: "customer@example.test", printerId: null }
            : { recipient: null, printerId: pagePrinterId }),
        }),
      ]);
      const jobs = await suite.db.select().from(printJobs);
      expect(jobs).toEqual(
        medium === "a4"
          ? [
              expect.objectContaining({
                id: deliveries[0]!.printJobId,
                kind: "a4",
                printerId: pagePrinterId,
                saleId,
                payload: null,
              }),
            ]
          : [],
      );
      expect(await suite.db.select().from(drawerOpens)).toEqual([]);
      await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
      expect(await suite.db.select().from(invoiceDeliveries)).toEqual(deliveries);
      await withTransaction(suite.db, (tx) =>
        tx
          .update(invoiceDeliveries)
          .set({ status: "sent" })
          .where(eq(invoiceDeliveries.id, deliveries[0]!.id)),
      );
      const completed = await suite.db.select().from(invoiceDeliveries);
      await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
      expect(await suite.db.select().from(invoiceDeliveries)).toEqual(completed);
      expect(await suite.db.select().from(printJobs)).toEqual(jobs);
      expect(await suite.db.select().from(sales)).toEqual(invoices);
      expect(await suite.db.select().from(verifactuRecords)).toEqual(fiscal);
    },
  );

  it("attributes an unattributed sale's staged email to the staff member who chose it", async () => {
    const { cfg, saleId, orderId, ticket, personId } = await issued(false);
    await withTransaction(suite.db, (tx) =>
      tx
        .update(workingOrders)
        .set({
          invoiceDelivery: { medium: "email", recipient: "customer@example.test", personId },
        })
        .where(eq(workingOrders.id, orderId)),
    );
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
      expect(warning.mock.calls).toEqual([]);
    } finally {
      warning.mockRestore();
    }
    expect((await suite.db.select().from(sales))[0]!.operatorId).toBeNull();
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([
      expect.objectContaining({
        saleId,
        medium: "email",
        recipient: "customer@example.test",
        personId,
        designation: "original",
        status: "queued",
      }),
    ]);
    expect(await suite.db.select().from(printJobs)).toEqual([]);
  });

  it("reports an unattributed staged email that names no staff member as a missing operator", async () => {
    const { cfg, saleId, orderId, ticket } = await issued(false);
    await withTransaction(suite.db, (tx) =>
      tx.execute(
        sql`update working_orders set invoice_delivery = ${JSON.stringify({
          medium: "email",
          recipient: "customer@example.test",
        })} where id = ${orderId}`,
      ),
    );
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
      expect(warning.mock.calls).toEqual([
        [
          "receipt.optional_document_failed",
          {
            operation: "reserveStagedInvoiceDelivery",
            saleId,
            code: "management.request_invalid",
            field: "operatorId",
          },
        ],
      ]);
    } finally {
      warning.mockRestore();
    }
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
  });

  it("attributes an unattributed sale's staged A4 to the staff member who chose it", async () => {
    const { cfg, saleId, orderId, ticket, personId } = await issued(false);
    const pagePrinterId = randomUUID();
    await withTransaction(suite.db, async (tx) => {
      await insertA4Printer(tx, { id: pagePrinterId, name: "Invoice A4", host: "127.0.0.1" });
      const [device] = await tx
        .select({ profileId: devices.deviceProfileId })
        .from(devices)
        .where(eq(devices.id, cfg.origin.deviceId));
      await listInvoicePrinter(tx, {
        profileId: device!.profileId,
        pagePrinterId,
        isDefault: true,
      });
      await tx
        .update(workingOrders)
        .set({ invoiceDelivery: { medium: "a4", pagePrinterId, personId } })
        .where(eq(workingOrders.id, orderId));
    });
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
      expect(warning.mock.calls).toEqual([]);
    } finally {
      warning.mockRestore();
    }
    expect((await suite.db.select().from(sales))[0]!.operatorId).toBeNull();
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([
      expect.objectContaining({
        saleId,
        medium: "a4",
        printerId: pagePrinterId,
        recipient: null,
        personId,
        designation: "original",
        status: "queued",
      }),
    ]);
    expect(await suite.db.select().from(printJobs)).toMatchObject([
      { kind: "a4", printerId: pagePrinterId, saleId, payload: null },
    ]);
  });

  it("reports an unattributed staged A4 that names no staff member as a missing operator", async () => {
    const { cfg, saleId, orderId, ticket } = await issued(false);
    await withTransaction(suite.db, (tx) =>
      tx.execute(
        sql`update working_orders set invoice_delivery = ${JSON.stringify({
          medium: "a4",
          pagePrinterId: randomUUID(),
          deviceId: cfg.origin.deviceId,
        })} where id = ${orderId}`,
      ),
    );
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
      expect(warning.mock.calls).toEqual([
        [
          "receipt.optional_document_failed",
          {
            operation: "reserveStagedInvoiceDelivery",
            saleId,
            code: "management.request_invalid",
            field: "operatorId",
          },
        ],
      ]);
    } finally {
      warning.mockRestore();
    }
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
    expect(await suite.db.select().from(printJobs)).toEqual([]);
  });

  it("queues a number immediately if the original already went to the printer", async () => {
    const { cfg, saleId, zoneId, ticket } = await issued(true, false);
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`update departments set collection_number = 'numbered'
        where id = (select department_id from floor_zones where id = ${zoneId})`);
      await enqueueOriginalReceipt(tx, cfg, ticket, saleId);
      await enqueueCollectionTicket(tx, cfg, zoneId, ticket.orderNumber, undefined, saleId);
    });
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(2);
    expect(jobs).toContainEqual(expect.objectContaining({ saleId, receiptCopy: false }));
    expect(jobs).toContainEqual(
      expect.objectContaining({ printoutKind: "collection_ticket", nextAttemptAt: null }),
    );
  });

  it("keeps a prepaid collection ticket separate from an emailed invoice", async () => {
    const { cfg, saleId, orderId, zoneId, ticket, personId } = await issued();
    await withTransaction(suite.db, async (tx) => {
      await tx.execute(sql`update departments
        set paid_when = 'prepay', collection_number = 'numbered'
        where id = (select department_id from floor_zones where id = ${zoneId})`);
      await tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "email",
            recipient: "customer@example.test",
            personId,
          },
        })
        .where(eq(workingOrders.id, orderId));
      await enqueueSaleReceipt(tx, cfg, ticket, saleId);
    });
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({ kind: "document", saleId: null });
    const text = decodeTicket(new Uint8Array(jobs[0]!.payload!));
    expect(text).toContain(String(ticket.orderNumber));
    expect(text).not.toContain("FACTURA");
    expect(text).not.toContain("TOTAL");
    expect(opensDrawer(new Uint8Array(jobs[0]!.payload!))).toBe(false);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([
      expect.objectContaining({ saleId, medium: "email", status: "queued" }),
    ]);
  });

  it("does not interpret a synthetic F2's stale email draft as a full-invoice delivery", async () => {
    const { cfg, saleId, orderId, ticket, personId } = await issued(true, false);
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(workingOrders)
        .set({
          invoiceDelivery: {
            medium: "email",
            recipient: "customer@example.test",
            personId,
          },
        })
        .where(eq(workingOrders.id, orderId));
      await enqueueSaleReceipt(tx, cfg, ticket, saleId);
    });
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(0);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
  });

  it("refuses a competing email after an explicit paper original", async () => {
    const { cfg, saleId, ticket, personId } = await issued();
    await withTransaction(suite.db, (tx) =>
      enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId }),
    );
    await expect(
      withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, saleId, {
          requestKey: randomUUID(),
          personId,
          medium: "email",
          recipient: "synthetic@example.test",
        }),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.active" });
    expect(await suite.db.select().from(invoiceDeliveries)).toHaveLength(1);
  });

  it("leaves no paper job when an email original already reserves delivery", async () => {
    const { cfg, saleId, ticket, personId } = await issued();
    await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, saleId, {
        requestKey: randomUUID(),
        personId,
        medium: "email",
        recipient: "synthetic@example.test",
      }),
    );
    await expect(
      withTransaction(suite.db, (tx) =>
        enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId }),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.active" });
    expect(await suite.db.select().from(printJobs)).toEqual([]);
    expect(await suite.db.select().from(invoiceDeliveries)).toHaveLength(1);
  });

  it("preserves an unattributed sale's paper original without inventing a staff identity", async () => {
    const { cfg, saleId, ticket } = await issued(false);
    await withTransaction(suite.db, (tx) =>
      enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId: null }),
    );
    expect(await suite.db.select().from(printJobs)).toEqual([
      expect.objectContaining({ saleId, receiptCopy: false }),
    ]);
    const [job] = await suite.db.select().from(printJobs);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([
      expect.objectContaining({ saleId, printJobId: job!.id, personId: null, status: "queued" }),
    ]);
    expect((await suite.db.select().from(sales))[0]!.operatorId).toBeNull();
    await withTransaction(suite.db, (tx) =>
      enqueueOriginalReceipt(tx, cfg, ticket, saleId, { personId: null }),
    );
    expect(await suite.db.select().from(printJobs)).toHaveLength(1);
    expect(await suite.db.select().from(invoiceDeliveries)).toHaveLength(1);
  });

  it("queues no delivery for an automatic original without an active receipt printer", async () => {
    const { cfg, printerId, saleId, ticket } = await issued();
    await withTransaction(suite.db, (tx) => updatePrinter(tx, printerId, { active: false }));
    await withTransaction(suite.db, (tx) => enqueueSaleReceipt(tx, cfg, ticket, saleId));
    expect(await suite.db.select().from(printJobs)).toEqual([]);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
  });
});

describe("department receipt presentation on thermal jobs", () => {
  async function setupReceipt() {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    const [{ departmentId }] = await suite.db
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, zoneId));

    await suite.db
      .update(departments)
      .set({ tradingName: "Recorded brand" })
      .where(eq(departments.id, departmentId!));
    await suite.db
      .update(departments)
      .set({ printTradingName: true })
      .where(eq(departments.id, departmentId!));
    const pay = async (workingOrderId: string) =>
      payCounterBasket(
        { ...deps(), admission: testTradingAdmission() },
        cfg,
        await counterOperator(cfg),
        workingOrderId,
        { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
        { method: "cash", tendered: "1.50" },
        workingOrderId,
      );
    const sell = async () => {
      const workingOrderId = randomUUID();
      const ticket = await pay(workingOrderId);
      await printSaleReceipt(deps(), cfg, workingOrderId, "original");
      return ticket;
    };
    const documents = async () =>
      (await suite.db.select().from(printJobs)).filter(
        (job) => job.saleId !== null && job.kind === "document",
      );
    return { cfg, departmentId: departmentId!, zoneId, pay, sell, documents };
  }

  it.each(["58mm", "80mm"] as const)(
    "uses the current department logo on %s and omits it after clearing",
    async (paperWidth) => {
      const { cfg, departmentId, sell, documents } = await setupReceipt();
      await suite.db
        .update(printers)
        .set({ paperWidth })
        .where(sql`true`);

      await storeDepartmentReceipt(departmentId, { logo: `${"b".repeat(64)}.png` }, OWN_PAIR);
      const ticket = await sell();
      const saleId = await onlySaleId();
      await suite.db
        .update(departments)
        .set({ receiptText: {}, receiptLogoImageId: null, receiptLogoRasters: null })
        .where(eq(departments.id, departmentId));
      await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, saleId));
      const logoBytes = (await documents()).map((job) => logos(job.payload!));
      expect(logoBytes).toEqual(
        paperWidth === "58mm" ? [[[255, 255]], []] : [[[255, 255, 255]], []],
      );
      expect(await fiscalRecordCount()).toBe(1);
    },
  );

  it("lets a mandatory drawer refusal roll back the sale", async () => {
    const { sell } = await setupReceipt();
    await suite.db.execute(
      sql`create trigger test_mandatory_drawer_refusal before insert on drawer_opens begin select raise(abort, 'mandatory drawer refusal'); end`,
    );
    try {
      await expect(sell()).rejects.toThrow("mandatory drawer refusal");
      expect(await suite.db.select().from(sales)).toEqual([]);
      expect(await suite.db.select().from(tenders)).toEqual([]);
      expect(await suite.db.select().from(printJobs)).toEqual([]);
      expect(await suite.db.select().from(verifactuRecords)).toEqual([]);
    } finally {
      await suite.db.execute(sql`drop trigger test_mandatory_drawer_refusal`);
    }
  });

  it.each(["department"])(
    "omits a failed %s optional read with bounded diagnostic and surviving fields",
    async (source) => {
      const { departmentId, sell, documents } = await setupReceipt();
      await storeDepartmentReceipt(departmentId, {
        headerSubtitle: { "es-ES": "Own subtitle" },
        email: "own@example.test",
      });
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      let mandatoryRead: MockInstance | undefined;
      {
        const read = VENUE_SERVICE.readDepartmentReceipt;
        mandatoryRead = vi
          .spyOn(VENUE_SERVICE, "readDepartmentReceipt")
          .mockImplementationOnce(read)
          .mockImplementationOnce(async (tx, scope, id) => {
            const receipt = await read(tx, scope, id);
            expect(receipt.operationDescription).toBe("On-premises sale");
            await tx.execute(
              sql`alter table departments rename column receipt_text to test_hidden_receipt_text`,
            );
            return receipt;
          });
      }
      try {
        const ticket = await sell();
        expect(ticket.total).toBe("1.50");
        const jobs = await documents();
        expect(jobs).toHaveLength(1);
        const text = decodeTicket(jobs[0]!.payload);
        expect(text.includes("Own subtitle")).toBe(source === "venue");
        expect(text).not.toContain("Venue subtitle");
        expect(text).not.toContain("Venue footer");
        expect(text.includes("own@example.test")).toBe(source === "venue");
        expect(text).not.toContain("venue@example.test");
        expect(await fiscalRecordCount()).toBe(1);
        expect(await suite.db.select().from(tenders)).toHaveLength(1);
        const diagnostic = [
          "receipt.optional_read_failed",
          {
            operation: "readPrintedDepartmentReceipt",
            departmentId,
            code: "receipt.read_failed",
          },
        ];
        expect(warning.mock.calls).toEqual(
          source === "venue" ? [] : [diagnostic, diagnostic, diagnostic],
        );
        expect(ticket.receiptTrim).toEqual(
          source === "venue" ? { headerSubtitle: "Own subtitle", email: "own@example.test" } : {},
        );
      } finally {
        mandatoryRead?.mockRestore();
        await suite.db.execute(
          sql`alter table departments rename column test_hidden_receipt_text to receipt_text`,
        );
        warning.mockRestore();
      }
    },
  );

  it("keeps one committed sale, tender, header and drawer when an explicit print fails, including replay", async () => {
    const { cfg, pay, sell } = await setupReceipt();
    const formatter = vi.spyOn(receiptTicket, "formatReceipt").mockImplementationOnce(() => {
      throw new Error("untrusted imported detail");
    });
    try {
      await expect(sell()).rejects.toThrow("untrusted imported detail");
      const [filed] = await suite.db.select().from(sales);
      const ticket = await withTransaction(suite.db, (tx) =>
        readSettledTicket(backend, tx, cfg, filed!.workingOrderId!),
      );
      expect(ticket.total).toBe("1.50");
      expect(await fiscalRecordCount()).toBe(1);
      const sold = await suite.db.select().from(sales);
      expect(sold).toHaveLength(1);
      expect(await suite.db.select().from(tenders)).toHaveLength(1);
      expect(sold[0]!.receiptTradingName).not.toBeNull();
      expect((await suite.db.select().from(printJobs)).map((job) => job.kind)).toEqual(["drawer"]);
      expect(await drawerOpensFor()).toHaveLength(1);
      const before = await suite.db
        .select({ id: invoiceSeries.id, nextNumber: nextInvoiceNumberOf(invoiceSeries.id) })
        .from(invoiceSeries);
      const replay = await pay(sold[0]!.workingOrderId!);
      await printSaleReceipt(deps(), cfg, sold[0]!.workingOrderId!, "original");
      expect(replay.invoiceNumber).toBe(ticket.invoiceNumber);
      expect(await fiscalRecordCount()).toBe(1);
      expect(await suite.db.select().from(tenders)).toHaveLength(1);
      expect(
        await suite.db
          .select({ id: invoiceSeries.id, nextNumber: nextInvoiceNumberOf(invoiceSeries.id) })
          .from(invoiceSeries),
      ).toEqual(before);
      expect(await drawerOpensFor()).toHaveLength(1);
    } finally {
      formatter.mockRestore();
    }
  });

  it("refreshes a cash replay's text and address without another drawer or fiscal record", async () => {
    const { departmentId, pay, sell } = await setupReceipt();
    await storeDepartmentReceipt(departmentId, {
      headerSubtitle: { "es-ES": "Original subtitle" },
    });
    const first = await sell();
    expect(first.receiptTrim).toEqual({
      headerSubtitle: "Original subtitle",
    });
    const [sale] = await suite.db.select().from(sales);
    const before = {
      drawer: await suite.db.select().from(drawerOpens),
      jobs: await suite.db.select().from(printJobs),
      tenders: await suite.db.select().from(tenders),
      series: await suite.db.select(seriesWithNextNumber).from(invoiceSeries),
    };
    expect(before.drawer).toHaveLength(1);
    await suite.db
      .update(departments)
      .set({ receiptText: { headerSubtitle: { "es-ES": "Current subtitle" } } })
      .where(eq(departments.id, departmentId));
    await seedVenueSettings(suite.db, { addressLine1: "Current street" });
    const replay = await pay(sale!.workingOrderId!);
    expect(replay.receiptTrim).toEqual({ headerSubtitle: "Current subtitle" });
    expect(replay.venueAddress).toEqual(["Current street", "28013 Madrid"]);
    expect(replay.receiptSettings).toEqual({ printAddress: false });
    expect(replay.venueAddressLine).toBe("Current street, 28013 Madrid, Madrid");
    expect({
      ...replay,
      receiptTrim: first.receiptTrim,
      venueAddress: first.venueAddress,
      venueAddressLine: first.venueAddressLine,
      receiptSettings: first.receiptSettings,
    }).toEqual(first);
    expect(await fiscalRecordCount()).toBe(1);
    expect({
      drawer: await suite.db.select().from(drawerOpens),
      jobs: await suite.db.select().from(printJobs),
      tenders: await suite.db.select().from(tenders),
      series: await suite.db.select(seriesWithNextNumber).from(invoiceSeries),
    }).toEqual(before);
  });

  it("uses two recorded departments on one printer without inheriting venue contact", async () => {
    const { departmentId, zoneId, sell, documents } = await setupReceipt();
    await storeDepartmentReceipt(departmentId, {
      headerSubtitle: { "es-ES": "First subtitle" },
      phone: "911111111",
    });
    await sell();
    const other = await withTransaction(suite.db, (tx) =>
      createDepartment(tx, { name: "Second", tradingName: "Second brand" }),
    );
    await storeDepartmentReceipt(other.id, {
      headerSubtitle: { "es-ES": "Second subtitle" },
      email: "second@example.test",
    });
    await suite.db
      .update(floorZones)
      .set({ departmentId: other.id })
      .where(eq(floorZones.id, zoneId));
    await withTransaction(suite.db, (tx) => offerProducts(tx, { zone: { zoneId } }));
    await sell();
    const text = (await documents()).map((job) => decodeTicket(job.payload));
    expect(text).toHaveLength(2);
    expect(text[0]).toContain("First subtitle");
    expect(text[0]).toContain("911111111");
    expect(text[0]).not.toContain("Venue subtitle");
    expect(text[0]).not.toContain("venue@example.test");
    expect(text[1]).toContain("Second subtitle");
    expect(text[1]).toContain("second@example.test");
    expect(text[1]).not.toContain("910000000");
    expect(text[1]).not.toContain("First subtitle");
    expect(text.every((t) => !t.includes("Venue footer"))).toBe(true);
  });

  it("reprints a disabled recorded department with live text and recorded trading name", async () => {
    const { cfg, departmentId, sell, documents } = await setupReceipt();
    await storeDepartmentReceipt(departmentId, { headerSubtitle: { "es-ES": "Before edit" } });
    const ticket = await sell();
    const id = await onlySaleId();
    await suite.db
      .update(departments)
      .set({ active: false, tradingName: "New mutable brand" })
      .where(eq(departments.id, departmentId));
    await suite.db
      .update(departments)
      .set({ receiptText: { headerSubtitle: { "es-ES": "After edit" }, printAddress: true } })
      .where(eq(departments.id, departmentId));
    await seedVenueSettings(suite.db, { addressLine1: "New current address" });
    await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, id));
    const text = (await documents()).map((job) => decodeTicket(job.payload));
    expect(text[0]).toContain("Before edit");
    expect(text[1]).toContain("After edit");
    expect(text[1]).not.toContain("New venue footer");
    expect(text[1]).toContain("Recorded brand");
    expect(text[1]).not.toContain("New mutable brand");
    expect(text[1]).toContain("New current address");
    expect(text[1]).toContain("DUPLICADO");
    expect(await fiscalRecordCount()).toBe(1);
    await suite.db
      .update(departments)
      .set({ receiptText: { headerSubtitle: { "es-ES": "After edit" }, printAddress: false } })
      .where(eq(departments.id, departmentId));
    await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, id));
    expect(decodeTicket((await documents())[2]!.payload)).not.toContain("New current address");
  });

  it.each(["en-GB", "fr-FR"])(
    "retains the printed %s department text after the current receipt language changes",
    async (printed) => {
      const { cfg, departmentId, sell, documents } = await setupReceipt();
      await storeDepartmentReceipt(departmentId, {
        headerSubtitle: { [printed]: "Printed subtitle", "es-ES": "Current subtitle" },
        footerMessage: { [printed]: "Printed footer", "es-ES": "Current footer" },
      });
      const ticket = await sell();
      const id = await onlySaleId();
      await seedVenueSettings(suite.db, { invoiceLocales: ["es-ES"] });
      await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, id, printed));
      const text = decodeTicket((await documents())[1]!.payload);
      expect(text).toContain("Printed subtitle");
      expect(text).toContain("Printed footer");
      expect(text).not.toContain("Current subtitle");
      expect(text).not.toContain("Current footer");
      expect(await fiscalRecordCount()).toBe(1);
    },
  );

  it.each([
    { printed: "ca-ES", current: "es-ES", subtitle: "Catalan subtitle", footer: "Spanish footer" },
    { printed: "ca-ES", current: "gl-ES", subtitle: "Catalan subtitle", footer: "Galician footer" },
    { printed: "eu-ES", current: "gl-ES", subtitle: null, footer: "Galician footer" },
  ])(
    "resolves $printed against current $current without a third-language candidate",
    async ({ printed, current, subtitle, footer }) => {
      const { cfg, departmentId, sell, documents } = await setupReceipt();
      await storeDepartmentReceipt(departmentId, {
        headerSubtitle: { "ca-ES": "Catalan subtitle", "es-ES": "Spanish subtitle" },
        footerMessage: { "es-ES": "Spanish footer", "gl-ES": "Galician footer" },
      });
      const ticket = await sell();
      const id = await onlySaleId();
      await seedVenueSettings(suite.db, { invoiceLocales: [current] });
      await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, id, printed));
      const text = decodeTicket((await documents())[1]!.payload);
      if (subtitle === null) expect(text).not.toContain("Venue subtitle");
      else expect(text).toContain(subtitle);
      expect(text).toContain(footer);
      expect(text).not.toContain("venue@example.test");
      expect(text).not.toContain("Spanish subtitle");
      expect(await fiscalRecordCount()).toBe(1);
    },
  );
});

describe("the theme's logo on thermal receipts", () => {
  async function setupReceipt(paperWidth: "58mm" | "80mm" = "80mm") {
    const { cfg, each, zoneId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt(cfg, { printerId });
    await suite.db
      .update(printers)
      .set({ paperWidth })
      .where(sql`true`);
    const [{ departmentId }] = await suite.db
      .select({ departmentId: floorZones.departmentId })
      .from(floorZones)
      .where(eq(floorZones.id, zoneId));
    const sell = async () => {
      const workingOrderId = randomUUID();
      const ticket = await payFreshCounterInCash(
        { ...deps(), admission: testTradingAdmission() },
        cfg,
        await counterOperator(cfg),
        workingOrderId,
        { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
        "1.50",
      );
      await printSaleReceipt(deps(), cfg, workingOrderId, "original");
      return ticket;
    };
    const documents = async () =>
      (await suite.db.select().from(printJobs)).filter(
        (job) => job.saleId !== null && job.kind === "document",
      );
    const reprint = async (ticket: Awaited<ReturnType<typeof sell>>) => {
      const saleId = await onlySaleId();
      const before = new Set((await documents()).map((job) => job.id));
      await withTransaction(suite.db, (tx) => enqueueReceiptReprint(tx, cfg, ticket, saleId));
      const copies = (await documents()).filter((job) => !before.has(job.id));
      expect(copies).toHaveLength(1);
      return copies[0]!;
    };
    return { cfg, departmentId: departmentId!, sell, documents, reprint };
  }

  it.each(["58mm", "80mm"] as const)(
    "a department with no receipt logo prints the theme's logo on %s",
    async (paperWidth) => {
      const { sell, documents } = await setupReceipt(paperWidth);
      await putThemeInUse(suite.db);
      await sell();
      const [job] = await documents();
      expect(logos(job!.payload!)).toEqual(paperWidth === "58mm" ? [[0xf0]] : [[0xf0, 0x0f]]);
      expect(await fiscalRecordCount()).toBe(1);
    },
  );

  it("a department with saved texts but no logo prints its subtitle and the theme's logo", async () => {
    const { departmentId, sell, documents } = await setupReceipt();
    await storeDepartmentReceipt(departmentId, {
      headerSubtitle: { "es-ES": "Retained own text" },
    });
    await putThemeInUse(suite.db);
    await sell();
    const [job] = await documents();
    expect(logos(job!.payload!)).toEqual([[0xf0, 0x0f]]);
    expect(decodeTicket(job!.payload)).toContain("Retained own text");
    expect(await fiscalRecordCount()).toBe(1);
  });

  it("a department's own receipt logo wins", async () => {
    const { departmentId, sell, documents } = await setupReceipt();
    await storeDepartmentReceipt(departmentId, { logo: `${"b".repeat(64)}.png` }, OWN_PAIR);
    await putThemeInUse(suite.db);
    await sell();
    const [job] = await documents();
    expect(logos(job!.payload!)).toEqual([[255, 255, 255]]);
    expect(await fiscalRecordCount()).toBe(1);
  });

  it("a department naming a logo whose pictures are bad prints nothing, not the theme's", async () => {
    const { departmentId, sell, documents } = await setupReceipt();
    await storeDepartmentReceipt(departmentId, {
      logo: `${"b".repeat(64)}.png`,
      headerSubtitle: { "es-ES": "Retained own text" },
    });
    await suite.db.execute(
      sql`update departments set receipt_logo_rasters = ${JSON.stringify({ "58mm": { widthDots: 999999, heightDots: 1, data: "bad" }, "80mm": { widthDots: 8, heightDots: 1, data: "bad" } })} where id = ${departmentId}`,
    );
    await putThemeInUse(suite.db);
    await sell();
    const [job] = await documents();
    expect(logos(job!.payload!)).toEqual([]);
    expect(decodeTicket(job!.payload)).toContain("Retained own text");
    expect(await fiscalRecordCount()).toBe(1);
  });

  it.each(["58mm", "80mm"] as const)(
    "theme dots that cannot print on %s print no logo, and the sale prints",
    async (paperWidth) => {
      const { sell, documents } = await setupReceipt(paperWidth);
      await putThemeInUse(suite.db, {
        printedLogo: {
          "58mm": THEME_DOTS["58mm"],
          "80mm": { widthDots: 16, heightDots: 1, data: "x" },
        },
      });
      await sell();
      const [job] = await documents();
      expect(logos(job!.payload!)).toEqual(paperWidth === "58mm" ? [[0xf0]] : []);
      const text = decodeTicket(job!.payload);
      expect(text).toContain("Mineral water");
      expect(text).toContain("TOTAL");
      expect(await fiscalRecordCount()).toBe(1);
    },
  );

  it.each(["Remove", "Use Waitron's look"] as const)(
    "saving %s stops the logo printing",
    async (action) => {
      const { sell, documents, reprint } = await setupReceipt();
      const themeId = await putThemeInUse(suite.db);
      const ticket = await sell();
      const [original] = await documents();
      expect(logos(original!.payload!)).toEqual([[0xf0, 0x0f]]);
      const response = await saveThemeThroughRoute(
        suite.db,
        themeId,
        action === "Remove"
          ? { ...WAITRON_CHOICES, brandColor: "#1e5b3a", logo: null }
          : WAITRON_CHOICES,
      );
      expect(response.status).toBe(200);
      expect(logos((await reprint(ticket)).payload!)).toEqual([]);
    },
  );

  it("the reprint follows the theme in use now", async () => {
    const { sell, documents, reprint } = await setupReceipt();
    await putThemeInUse(suite.db);
    const ticket = await sell();
    const [original] = await documents();
    expect(logos(original!.payload!)).toEqual([[0xf0, 0x0f]]);
    await putThemeInUse(suite.db, {
      printedLogo: { ...THEME_DOTS, "80mm": { widthDots: 8, heightDots: 1, data: "/w==" } },
    });
    expect(logos((await reprint(ticket)).payload!)).toEqual([[0xff]]);
    await suite.db.execute(sql`update custom_themes set in_use = null where in_use = 1`);
    expect(logos((await reprint(ticket)).payload!)).toEqual([]);
  });

  async function expectTextOnlyReprint(job: { payload: Uint8Array | null }) {
    expect(logos(job.payload!)).toEqual([]);
    expect(decodeTicket(job.payload)).toContain("Mineral water");
    const lines = printedLines(job.payload).map((line) => line.trim().replace(/\s+/g, " "));
    expect(lines.find((line) => line.startsWith("TOTAL"))).toBe("TOTAL 1,50 €");
    expect(await fiscalRecordCount()).toBe(1);
  }

  it.each(UNTRUSTED_CASES.map((c) => [c.name, c] as const))(
    "prints no logo, not even the theme's, when the department's settings cannot be trusted: %s",
    async (_name, untrusted) => {
      const { departmentId, sell, documents, reprint } = await setupReceipt();
      const at = { departmentId };
      await storeDepartmentReceipt(departmentId, { logo: `${"b".repeat(64)}.png` }, OWN_PAIR);
      await putThemeInUse(suite.db);
      const ticket = await sell();
      const [original] = await documents();
      expect(logos(original!.payload!)).toEqual([[255, 255, 255]]);
      let applied = false;
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        await untrusted.apply(suite.db, at);
        applied = true;
        await expectTextOnlyReprint(await reprint(ticket));
        if (untrusted.name !== "the read throws") expect(warning).not.toHaveBeenCalled();
      } finally {
        warning.mockRestore();
        if (applied) await untrusted.undo(suite.db, at);
      }
    },
  );

  it.each(UNTRUSTED_CASES.map((c) => [c.name, c] as const))(
    "a department with no logo of its own stops the theme's printing once it cannot be trusted: %s",
    async (_name, untrusted) => {
      const { departmentId, sell, documents, reprint } = await setupReceipt();
      const at = { departmentId };
      await putThemeInUse(suite.db);
      const ticket = await sell();
      const [original] = await documents();
      expect(logos(original!.payload!)).toEqual([[0xf0, 0x0f]]);
      let applied = false;
      const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
      try {
        await untrusted.apply(suite.db, at);
        applied = true;
        await expectTextOnlyReprint(await reprint(ticket));
        if (untrusted.name !== "the read throws") expect(warning).not.toHaveBeenCalled();
      } finally {
        warning.mockRestore();
        if (applied) await untrusted.undo(suite.db, at);
      }
    },
  );

  it("a failed theme read prints the sale without a logo and reports it", async () => {
    const { sell, documents, reprint } = await setupReceipt();
    await putThemeInUse(suite.db);
    const ticket = await sell();
    const [original] = await documents();
    expect(logos(original!.payload!)).toEqual([[0xf0, 0x0f]]);
    let hidden = false;
    const warning = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await suite.db.execute(sql`alter table custom_themes rename to test_hidden_custom_themes`);
      hidden = true;
      const copy = await reprint(ticket);
      await expectTextOnlyReprint(copy);
      expect(warning).toHaveBeenCalledWith("receipt.optional_read_failed", {
        operation: "readPrintedThemeLogo",
        code: "receipt.read_failed",
      });
    } finally {
      warning.mockRestore();
      if (hidden)
        await suite.db.execute(sql`alter table test_hidden_custom_themes rename to custom_themes`);
    }
  });
});

it("keeps the original history after printer deletion and prints the original on its replacement", async () => {
  const { cfg, each, zoneId } = await setupVenue();
  const firstPrinter = await makePrinter();
  await configureReceipt(cfg, { printerId: firstPrinter });
  const workingOrderId = randomUUID();
  const ticket = await payFreshCounterInCash(
    { ...deps(), admission: testTradingAdmission() },
    cfg,
    await counterOperator(cfg),
    workingOrderId,
    { zoneId, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
    "2.00",
  );
  await printSaleReceipt(deps(), cfg, workingOrderId, "original");
  const fiscal = await suite.db.select().from(verifactuRecords);
  const drawer = await suite.db.select().from(drawerOpens);
  await withTransaction(suite.db, (tx) => deletePrinter(tx, firstPrinter));
  const replacement = await makePrinter();
  await configureReceipt(cfg, { printerId: replacement });
  await printSaleReceipt(deps(), cfg, workingOrderId, "original");
  await reprintSale(deps(), cfg, workingOrderId);
  const documents = (await suite.db.select().from(printJobs)).filter(
    (job) => job.receiptCopy !== null,
  );
  expect(documents).toEqual([
    expect.objectContaining({
      printerId: firstPrinter,
      status: "failed",
      lastError: "printer.deleted",
    }),
    expect.objectContaining({ printerId: replacement, status: "queued", receiptCopy: false }),
  ]);
  const paper = decodeTicket(documents[1]!.payload);
  expect(paper).not.toContain(receiptLabelsFor(ticket.locale).duplicate);
  expect(paper).toContain(ticket.invoiceNumber);
  expect(await suite.db.select().from(verifactuRecords)).toEqual(fiscal);
  expect(await suite.db.select().from(drawerOpens)).toEqual(drawer);
});

describe("A964 collection language", () => {
  it.each(["ticket_then_pay", "prepay"] as const)(
    "uses current venue frame for %s, keeping one slip on replay",
    async (mode) => {
      const v = await setupVenue(mode);
      const cfg = { ...v.cfg, locale: "de-DE" };
      const printerId = await makePrinter();
      await configureReceipt(cfg, { printerId });
      await suite.db.execute(
        sql`update departments set paid_when = ${mode}, collection_number = 'numbered' where id = (select department_id from floor_zones where id = ${v.zoneId})`,
      );
      for (const language of ["en", "es"] as const) {
        await withTransaction(suite.db, (tx) =>
          writeContentLanguages(tx, { defaultLanguage: language, languages: ["en", "es"] }),
        );
        const before = await suite.db.select().from(printJobs);
        const id = randomUUID();
        const { orderNumber } = await parkOrder({ db: suite.db }, cfg, {
          id,
          zoneId: v.zoneId,
          lines: [{ menuItemId: v.each.menuItemId, quantity: "1" }],
        });
        const operator = await counterOperator(cfg);
        const submit = () =>
          mode === "ticket_then_pay"
            ? placeOrder({ ...deps(), admission: testTradingAdmission() }, cfg, id, OPERATOR)
            : payCounterBasket(
                { ...deps(), admission: testTradingAdmission() },
                cfg,
                operator,
                id,
                { lines: [] },
                { method: "cash", tendered: "2.00" },
                id,
              );
        await submit();
        const added = (await suite.db.select().from(printJobs)).filter(
          (j) => !before.some((old) => old.id === j.id) && j.printerId === printerId,
        );
        const slip = added.filter(
          (j) =>
            printedLines(j.payload)
              .map((l) => l.trim())
              .join("\n") === `${kitchenTicketWords(language).collectionOrder}\n${orderNumber}\n`,
        );
        expect(slip).toHaveLength(1);
        expect(added.filter((j) => !opensDrawer(j.payload))).toHaveLength(1);
        expect(added.filter((j) => opensDrawer(j.payload))).toHaveLength(mode === "prepay" ? 1 : 0);
        expect(opensDrawer(slip[0]!.payload)).toBe(false);
        const after = await suite.db.select().from(printJobs);
        await submit();
        expect(await suite.db.select().from(printJobs)).toEqual(after);
        for (const old of before)
          expect(after.find((j) => j.id === old.id)?.payload).toEqual(old.payload);
      }
    },
  );
});
