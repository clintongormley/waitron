import { claimA4ForTest } from "./testing/a4-print-job.js";
import { liftPaymentGuard } from "@waitron/payments/src/testing/lift-payment-guard.js";
import { payments, recordVoid, SimulatorPaymentProvider } from "@waitron/payments";
import { printReceivedPaymentSlip } from "./payment-slip-print.js";
import { removeBuiltInPermissionForTest, seedPersons } from "@waitron/identity/test/person-rows.js";
import {
  seedDeviceProfiles,
  seedVenueSettings,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { receiptLabelsFor } from "@waitron/country-packs";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { offerMenuThroughZone } from "@waitron/venue-service/testing/zone-menus.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { and, eq, sql, isNull } from "drizzle-orm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  devices,
  drawerOpens,
  printAgents,
  printers,
  isReceiptPrinter,
  receiptRollColumns,
  printJobs,
  sales,
  saleLines,
  saleSettlements,
  tenders,
  invoiceSeries,
  invoiceDeliveries,
  receiptReprints,
  taxpayer,
  workingOrders,
  products,
  withTransaction,
  withFoldedPersonChanges,
} from "@waitron/db";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  addProductToMenu,
  createProduct,
  listAvailableProducts,
  updateProduct,
  writeContentLanguages,
  previewMenu,
  setTakeawayVatRate,
} from "@waitron/menu";
import type { AvailableProduct } from "@waitron/menu";
import { VerifactuBackend, verifactuRecords } from "@waitron/fiscal-verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { createPinThrottle, hashPin, persons, startManagementSession } from "@waitron/identity";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import type { VenueResult } from "@waitron/provisioning";
import {
  claimPrintJobs,
  createPrinter,
  enqueuePrintJob,
  textGrid,
  updatePrinter,
} from "@waitron/printing";
import { recordSale } from "@waitron/core";
import { createOpenOrder } from "./working-order-open.js";
import {
  startInvoiceEmail,
  settleInvoiceEmail,
  reserveInvoiceDelivery,
} from "./invoice-delivery.js";
import { departments, routingCells } from "@waitron/venue-service";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedWorkingOrder } from "@waitron/db/testing/seed.js";
import {
  nodeId as brandNodeId,
  PORTIONS_AT_ONCE,
  seriesId as brandSeriesId,
  workingOrderId as brandWorkingOrderId,
  jobOrigin,
  type DeviceId,
} from "@waitron/shared";
import { deploymentEnvironment } from "./config.js";
import type { Logger } from "./logger.js";
import { ALL_MODULES } from "./modules.js";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { mountMenuApi } from "./menu-api.js";
import type { TranslationItemPage } from "@waitron/menu/src/content-translation-types.js";
import { mountTillApi } from "./till-api.js";
import { readSettledTicket, type TillSaleResult } from "./till-sale.js";
import { readTransactionReceipt } from "./transaction-receipt.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { TradingContext } from "./trading-context.js";

import { enrolDeviceForTest } from "./testing/enrol.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import { CAPABILITY_FLAGS, emptyPrinterLists, setProfilePrinterLists } from "@waitron/layouts";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { mountDeviceApi } from "./device-api.js";
import { createPairingMode } from "./pairing-mode.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { readVenueDetails, writeVenueDetails } from "./venue-details.js";
import { DRAWER_KICK, layOutSaleReceipt } from "./receipt-print.js";
import { reprintOrderReceipt } from "./orders-reprint.js";
import { deletePrinter } from "./printer-delete.js";
import {
  commandNames,
  decodeTicket,
  opensDrawer,
  printedCommands,
  printedLines,
} from "./testing/decode-ticket.js";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import {
  watchDerivations,
  watchedOrder,
  watchedDerivationCount,
} from "./testing/watched-scrypt.js";
import { fixturePasswordHash, fixturePinHash } from "./testing/known-secret-hashes.js";

/** `quantity` of one offer as request lines of at most {@link PORTIONS_AT_ONCE}, the most
 * `refuseTooManyPortions` lets one line expand into. */
function linesOf(menuItemId: string, quantity: string): { menuItemId: string; quantity: string }[] {
  const lines = [];
  for (let left = Number(quantity); left > 0; left -= PORTIONS_AT_ONCE) {
    lines.push({ menuItemId, quantity: String(Math.min(left, PORTIONS_AT_ONCE)) });
  }
  return lines;
}

vi.mock("node:crypto", async (importOriginal) =>
  (await import("./testing/watched-scrypt.js")).watchedCrypto(await importOriginal()),
);

// The manual reprint and drawer-open routes over HTTP, against a GENUINE chained fiscal sale read
// back and paper enqueued for it.
const LOCALE = "es-ES";
const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

const anotherWriter = () => withTransaction(suite.db, (tx) => tx.execute(sql`select 1`));

let backend: FiscalBackend;
let clock: TrustedClock;

const noopLog: Logger = () => {};

/** `recordSale` reads `now()` once and touches neither `anchor` nor `currentAnchor`. */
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
      throw new Error("till-api.receipt.test: anchor() is not used by recordSale");
    },
    currentAnchor: () => null,
  };
}

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return nifWithControlLetter(64_000_000 + nifCounter);
}

function tillConfigFromVenue(venue: VenueResult): TradingContext {
  return {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
}

/** Stand up a fresh chained venue + a one-`each`-product menu (1.50 gross), a
 *  staff person ("Cashier") and a supervisor ("Supervisor"), both with PIN "5555". The supervisor
 *  holds `cash.drawer`; the fixture removes the grant from the cashier’s role. */
async function setupVenue(): Promise<{
  cfg: TradingContext;
  each: AvailableProduct & { menuItemId: string; menuId: string };
  operatorId: string;
  supervisorId: string;
}> {
  const venue = await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId: nextNif(),
        legalName: "Deli Recibos SL",
        name: "Sala principal",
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
          pinHash: fixturePinHash("1234"),
          passwordHash: fixturePasswordHash("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );

  const cfg = tillConfigFromVenue(venue);
  venueReceiptPrinter = null;
  const { each, operatorId, supervisorId } = await withTransaction(suite.db, async (tx) => {
    const cat = await createMenu(tx, { name: "Delicatessen" });
    const drinksCategory = await createCategory(tx, { name: "Bebidas" });
    const product = await createProduct(tx, {
      categoryId: drinksCategory.id,
      name: "Agua mineral",
      pricingUnit: "each",
      unitPrice: "1.50",
    });
    await assignMenuToVenue(tx, cat.id);
    const menuItem = await addProductToMenu(tx, {
      menuId: cat.id,
      productId: product.id,
      grossPrice: "1.50",
    });
    const counter = await tx.execute<{ zone_id: string }>(sql`
      select id as zone_id from floor_zones
      where is_counter_default`);
    await offerMenuThroughZone(tx, counter.rows[0]!.zone_id, cat.id, { makeDefault: true });
    await publishWorkingMenu(tx, cat.id);
    await tx.insert(routingCells).values({
      categoryId: drinksCategory.id,
      stationId: null,
      noPreparation: true,
    });
    await removeBuiltInPermissionForTest(tx, "staff", "cash.drawer");
    const [staff] = await seedPersons(tx, {
      displayName: "Cashier",
      pinHash: fixturePinHash("5555"),
      role: "staff",
    });
    const [supervisor] = await seedPersons(tx, {
      displayName: "Supervisor",
      pinHash: fixturePinHash("5555"),
      role: "supervisor",
    });
    const { products: available } = await listAvailableProducts(tx);
    for (const department of await tx
      .select({ id: departments.id })
      .from(departments)
      .where(isNull(departments.receiptUpdatedAt)))
      await seedDepartmentReceipt(tx, department.id, {
        operationDescription: "Venta en establecimiento",
      });
    return {
      each: {
        ...available.find((p) => p.pricingUnit === "each")!,
        menuItemId: menuItem.id,
        menuId: menuItem.menuId,
      },
      operatorId: staff!.id,
      supervisorId: supervisor!.id,
    };
  });
  return { cfg, each, operatorId, supervisorId };
}

function apiDeps(cfg: TradingContext): TillApiDeps {
  return {
    admission: testTradingAdmission(),
    db: suite.db,
    backend,
    clock,
    cfg,
    secureCookies: false,
    venueLocale: cfg.locale,
  };
}

/** Create a `cloud_poll` receipt printer (the enqueue is a pure INSERT, so no transport is touched). */
async function makePrinter(hasCashDrawer = true): Promise<string> {
  return withTransaction(suite.db, async (tx) => {
    const { id } = await createPrinter(tx, {
      name: "Recibos",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
      hasCashDrawer,
    });
    return id;
  });
}

/** The printer {@link configureReceipt} last gave the venue's devices; a device enrolled later
 *  starts on it too. */
let venueReceiptPrinter: string | null = null;

/** Puts every device of the venue, and each one enrolled after, on `printerId` for receipts and
 *  payment slips; `null` leaves them with no printer. */
async function configureReceipt(opts: { printerId?: string | null }): Promise<void> {
  await withTransaction(suite.db, async (tx) => {
    if (opts.printerId !== undefined) {
      venueReceiptPrinter = opts.printerId;
      await tx
        .update(devices)
        .set({
          receiptPrinterId: opts.printerId,
          paymentSlipPrinterId: opts.printerId,
          cashDrawerPrinterId: opts.printerId,
        })
        .where(sql`true`);
    }
  });
}

async function startOnVenuePrinter(deviceId: string): Promise<void> {
  await suite.db
    .update(devices)
    .set({
      receiptPrinterId: venueReceiptPrinter,
      paymentSlipPrinterId: venueReceiptPrinter,
      cashDrawerPrinterId: venueReceiptPrinter,
    })
    .where(eq(devices.id, deviceId));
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
    authorizedBy: string | null;
    viaOverride: boolean;
  }[]
> {
  return withTransaction(suite.db, async (tx) => {
    return tx
      .select({
        reason: drawerOpens.reason,
        saleId: drawerOpens.saleId,
        personId: drawerOpens.personId,
        deviceId: drawerOpens.deviceId,
        printerId: drawerOpens.printerId,
        authorizedBy: drawerOpens.authorizedBy,
        viaOverride: drawerOpens.viaOverride,
      })
      .from(drawerOpens);
  });
}

async function fiscalRecordCount(): Promise<number> {
  return withTransaction(suite.db, async (tx) => {
    return (await tx.select().from(verifactuRecords)).length;
  });
}

async function saleCount(): Promise<number> {
  return withTransaction(suite.db, async (tx) => {
    return (await tx.select({ id: sales.id }).from(sales)).length;
  });
}

/** Log in as `operatorId` (PIN "5555") over HTTP. The login is device-gated, so it carries an
 *  enrolled `till` device cookie, on a profile allowed every capability but the drawer, so a cash
 *  sale there queues documents only. */
async function login(app: Hono, cfg: TradingContext, operatorId: string): Promise<string> {
  const capabilities = CAPABILITY_FLAGS.filter((flag) => flag !== "open-cash-drawer");
  return loginOnDevice(app, await enrolTillCookie(cfg, capabilities), operatorId);
}

/** Log in as `operatorId` (PIN "5555") on `deviceCookie`'s device. */
async function loginOnDevice(app: Hono, deviceCookie: string, operatorId: string): Promise<string> {
  const res = await app.request("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: deviceCookie },
    body: JSON.stringify({ personId: operatorId, pin: "5555" }),
  });
  expect(res.status).toBe(200);
  return `${res.headers.get("set-cookie")!.split(";")[0]!}; ${deviceCookie}`;
}

let tillDeviceCounter = 0;
async function enrolTillCookie(
  cfg: TradingContext,
  capabilities: string[] = ["take-cash"],
): Promise<string> {
  tillDeviceCounter += 1;
  const n = tillDeviceCounter;
  const [profile] = await seedDeviceProfiles(suite.db, {
    name: `Counter till profile ${n}`,
    formFactor: "pos",
    capabilities: [...BASIC_ACTIONS, ...capabilities],
  });
  const dev = await enrolDeviceForTest(suite.db, cfg, {
    name: `Counter till ${n}`,
    profileId: profile!.id,
  });
  await startOnVenuePrinter(dev.deviceId);
  return `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`;
}

/** A till device that may open a drawer. */
async function enrolConfiguredTillCookie(cfg: TradingContext): Promise<string> {
  tillDeviceCounter += 1;
  const n = tillDeviceCounter;
  const [profile] = await seedDeviceProfiles(suite.db, {
    name: `Configured till profile ${n}`,
    formFactor: "pos",
    capabilities: [...BASIC_ACTIONS, "open-cash-drawer", "take-cash"],
  });
  const dev = await enrolDeviceForTest(suite.db, cfg, {
    name: `Configured till ${n}`,
    profileId: profile!.id,
  });
  await startOnVenuePrinter(dev.deviceId);
  return `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`;
}

/** Log in as `operatorId` at the configured till's device; the cookie carries both. */
async function loginAtTill(app: Hono, cfg: TradingContext, operatorId: string): Promise<string> {
  const deviceCookie = await enrolConfiguredTillCookie(cfg);
  const res = await app.request("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: deviceCookie },
    body: JSON.stringify({ personId: operatorId, pin: "5555" }),
  });
  expect(res.status).toBe(200);
  return `${res.headers.get("set-cookie")!.split(";")[0]!}; ${deviceCookie}`;
}

/** The device a {@link loginAtTill} cookie names. */
function deviceIn(cookie: string): string {
  return new RegExp(`${DEVICE_COOKIE}=([^.;]+)\\.`).exec(cookie)![1]!;
}

/** Ring a cash sale under a KNOWN client-minted `workingOrderId` (the reprint route keys on it). */
async function ringSale(
  app: Hono,
  cookie: string,
  menuItemId: string,
  method: "cash" | "card" = "cash",
  guestCount?: number,
): Promise<string> {
  const workingOrderId = randomUUID();
  const res = await app.request(`/api/working-orders/${workingOrderId}/payments`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      dining: "eat_in",
      submissionId: workingOrderId,
      kind: "share",
      shareOf: 1,
      method,
      ...(method === "cash" ? { tendered: "1.50" } : { entry: "manual" }),
      guestCount,
      basket: { lines: [{ menuItemId, quantity: "1" }] },
    }),
  });
  expect(res.status).toBe(200);
  return workingOrderId;
}

/** A counter cash sale, then Print payment slip for its payment; answers the slip request. */
async function cashSaleAskingSlip(app: Hono, cookie: string, menuItemId: string) {
  const workingOrderId = randomUUID();
  const res = await app.request(`/api/working-orders/${workingOrderId}/payments`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({
      dining: "eat_in",
      submissionId: workingOrderId,
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "1.50",
      basket: { lines: [{ menuItemId, quantity: "1" }] },
    }),
  });
  expect(res.status).toBe(200);
  const { payment } = (await res.json()) as { payment: { id: string } };
  const slip = await app.request(`/api/working-orders/${workingOrderId}/payment-slip`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify({ paymentId: payment.id }),
  });
  return { status: slip.status, json: (await slip.json()) as Record<string, unknown> };
}

/** Queues the slip of an order's card payment, asked for after the payment. */
async function printReaderSlip(cfg: TradingContext, workingOrderId: string) {
  const [payment] = await suite.db
    .select()
    .from(payments)
    .where(eq(payments.workingOrderId, workingOrderId));
  const deviceCfg = {
    ...cfg,
    origin: { source: "device" as const, deviceId: payment!.deviceId as DeviceId },
  };
  await withTransaction(suite.db, (tx) =>
    printReceivedPaymentSlip(tx, deviceCfg, workingOrderId, payment!.billPaymentId!),
  );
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

it.each(["cash", "card"] as const)(
  "%s counter payments link the sale to the bill and wait for explicit paper",
  async (method) => {
    const { cfg, each, operatorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const id = await ringSale(app, cookie, each.menuItemId, method);
    const rows = await suite.db.select().from(sales);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.workingOrderId).toBe(id);
    expect(await suite.db.select().from(printJobs).where(eq(printJobs.kind, "document"))).toEqual(
      [],
    );
  },
);
describe("GET /api/sales/:id (filed ticket recovery)", () => {
  it("reopens a filed ticket from another device without payment, filing, printing or drawer writes", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await seedVenueSettings(suite.db, { invoiceLocales: ["ca-ES"] });
    await suite.db
      .update(departments)
      .set({ tradingName: "Terrace Bar" })
      .where(eq(departments.isDefault, true));
    const printerId = await makePrinter();
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId, "cash", 2);
    expect(
      (await app.request(`/api/sales/${orderId}/receipt`, { method: "POST", headers: { cookie } }))
        .status,
    ).toBe(200);
    const readerCookie = await loginOnDevice(app, await enrolTillCookie(cfg, []), operatorId);
    const snapshot = () =>
      withTransaction(suite.db, async (tx) => ({
        sales: await tx.select().from(sales),
        lines: await tx.select().from(saleLines),
        settlements: await tx.select().from(saleSettlements),
        tenders: await tx.select().from(tenders),
        records: await tx.select().from(verifactuRecords),
        series: await tx.select().from(invoiceSeries),
        jobs: await tx.select().from(printJobs),
        drawers: await tx.select().from(drawerOpens),
      }));
    const before = await snapshot();
    expect(before.sales).toHaveLength(1);
    expect(before.records).toHaveLength(1);
    expect(before.jobs).toHaveLength(1);
    expect(before.drawers).toEqual([]);
    const freshApp = new Hono();
    mountTillApi(freshApp, apiDeps({ ...cfg, practiceMode: true }), noopLog);
    for (const mounted of [app, freshApp]) {
      const res = await mounted.request(`/api/sales/${orderId}`, {
        headers: { cookie: readerCookie },
      });
      expect(res.status).toBe(200);
      const result = await res.json();
      expect(result).not.toHaveProperty("receiptPreview");
      expect(result).toMatchObject({
        invoiceType: "F2",
        invoiceNumber: "A/1",
        locale: "ca-ES",
        issuedAt: new Date(before.sales[0]!.issuedAt).toISOString(),
        total: "1.50",
        tender: { method: "cash", change: "0.00" },
        lines: [{ descriptions: { "ca-ES": "Agua mineral" }, quantity: "1", gross: "1.50" }],
      });
    }
    for (const path of [
      `/api/sales/${orderId}?receiptPreview=1`,
      `/api/transactions/${before.sales[0]!.id}/receipt`,
    ]) {
      const res = await freshApp.request(path, { headers: { cookie: readerCookie } });
      expect(res.status).toBe(200);
      const preview = JSON.stringify((await res.json()).receiptPreview);
      for (const words of [
        "A/1",
        "Terrace Bar",
        "PROVA",
        "1  Agua mineral",
        "2 comensals · per persona",
      ])
        expect(preview).toContain(words);
      expect(preview).not.toContain("Calle Mayor 1");
    }
    expect(await snapshot()).toEqual(before);
  });

  it("requires a session and refuses malformed ids and orders without a filed sale", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const id = randomUUID();
    const denied = await app.request(`/api/sales/${id}?receiptPreview=1`);
    expect(denied.status).toBe(401);
    expect(await denied.json()).toMatchObject({ error: { code: "session.required" } });
    const cookie = await login(app, cfg, operatorId);
    const unissued = await withTransaction(suite.db, (tx) =>
      seedWorkingOrder(tx, { source: "dashboard", nodeId: cfg.nodeId, orderNumber: 1 }),
    );
    for (const unknown of [id, "invalid", unissued.id]) {
      const res = await app.request(`/api/sales/${unknown}`, { headers: { cookie } });
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toMatchObject({ error: { code: "working_order.not_found" } });
    }
    expect(await suite.db.select().from(workingOrders)).toEqual([unissued]);
    expect(await suite.db.select().from(sales)).toEqual([]);
    expect(await suite.db.select().from(printJobs)).toEqual([]);
  });
});

describe("GET /api/sales/:id/receipt (original print status)", () => {
  it("reads printerless issuance and later queued original without filing or printing on GET", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: null });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    const get = () => app.request(`/api/sales/${orderId}/receipt`, { headers: { cookie } });
    const missing = await get();
    expect(missing.status).toBe(200);
    expect(await missing.json()).toEqual({ status: "not_queued" });
    const printerId = await makePrinter();
    await configureReceipt({ printerId });
    const queued = await app.request(`/api/sales/${orderId}/receipt`, {
      method: "POST",
      headers: { cookie },
    });
    expect(queued.status).toBe(200);
    const [job] = await suite.db.select().from(printJobs);
    const status = await get();
    expect(status.status).toBe(200);
    expect(await status.json()).toEqual({ status: "queued", jobId: job!.id, canRetry: false });
    await get();
    expect(await suite.db.select().from(printJobs)).toEqual([job]);
    expect(await saleCount()).toBe(1);
    expect(await fiscalRecordCount()).toBe(1);
  });

  it("requires a session and refuses unknown or malformed order ids", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const unknown = randomUUID();
    const denied = await app.request(`/api/sales/${unknown}/receipt`);
    expect(denied.status).toBe(401);
    const cookie = await login(app, cfg, operatorId);
    for (const id of [unknown, "invalid"]) {
      const res = await app.request(`/api/sales/${id}/receipt`, { headers: { cookie } });
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code: "working_order.not_found" } });
    }
    expect(await suite.db.select().from(printJobs)).toEqual([]);
  });
});

describe("POST /api/sales/:id/receipt (original receipt)", () => {
  it("refuses with receipt.no_printer (409) and queues nothing when the device has no receipt printer", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: null });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    const res = await app.request(`/api/sales/${orderId}/receipt`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "receipt.no_printer" },
    });
    expect(await suite.db.select().from(printJobs)).toEqual([]);
    const status = await app.request(`/api/sales/${orderId}/receipt`, { headers: { cookie } });
    expect(await status.json()).toEqual({ status: "not_queued" });
    expect(await fiscalRecordCount()).toBe(1);
  });

  it("still answers 200 for a sale whose original already exists, with no printer now", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    const post = () =>
      app.request(`/api/sales/${orderId}/receipt`, { method: "POST", headers: { cookie } });
    expect((await post()).status).toBe(200);
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(1);
    await configureReceipt({ printerId: null });
    expect((await post()).status).toBe(200);
    expect(await suite.db.select().from(printJobs)).toEqual(jobs);
  });
});

describe("POST /api/sales/:id/receipt/handover (customer confirmation)", () => {
  it("persists the first staff confirmation without refiling or changing original bytes and print status", async () => {
    const { cfg, each, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    expect(
      (await app.request(`/api/sales/${orderId}/receipt`, { method: "POST", headers: { cookie } }))
        .status,
    ).toBe(200);
    await suite.db.update(printJobs).set({ status: "done" });
    const jobsBefore = await suite.db.select().from(printJobs);
    const salesBefore = await suite.db.select().from(sales);
    const fiscalBefore = await suite.db.select().from(verifactuRecords);
    const statusBefore = await app.request(`/api/sales/${orderId}/receipt`, {
      headers: { cookie },
    });
    expect(await statusBefore.json()).toEqual({
      status: "done",
      jobId: jobsBefore[0]!.id,
      canRetry: false,
    });
    const confirm = () =>
      app.request(`/api/sales/${orderId}/receipt/handover`, {
        method: "POST",
        headers: { cookie },
      });
    const responses = await Promise.all([confirm(), confirm()]);
    expect(responses.map((res) => res.status)).toEqual([200, 200]);
    const confirmed = await responses[0]!.json();
    expect(confirmed).toEqual({
      status: "done",
      jobId: jobsBefore[0]!.id,
      canRetry: false,
      handover: { personId: operatorId, confirmedAt: expect.any(String) },
    });
    expect(new Date(confirmed.handover.confirmedAt).toISOString()).toBe(
      confirmed.handover.confirmedAt,
    );
    expect(await responses[1]!.json()).toEqual(confirmed);
    const otherCookie = await login(app, cfg, supervisorId);
    expect(
      await (
        await app.request(`/api/sales/${orderId}/receipt/handover`, {
          method: "POST",
          headers: { cookie: otherCookie },
        })
      ).json(),
    ).toEqual(confirmed);
    const reopened = new Hono();
    mountTillApi(reopened, apiDeps(cfg), noopLog);
    expect(
      await (
        await reopened.request(`/api/sales/${orderId}/receipt`, { headers: { cookie } })
      ).json(),
    ).toEqual(confirmed);
    const jobsAfter = await suite.db.select().from(printJobs);
    expect(jobsAfter).toEqual([
      {
        ...jobsBefore[0],
        handedOverBy: confirmed.handover.personId,
        handedOverAt: confirmed.handover.confirmedAt,
      },
    ]);
    expect(await suite.db.select().from(sales)).toEqual(salesBefore);
    expect(await suite.db.select().from(verifactuRecords)).toEqual(fiscalBefore);
  });

  it("refuses unprinted originals even when a duplicate has completed", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: null });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    const refused = async () => {
      const res = await app.request(`/api/sales/${orderId}/receipt/handover`, {
        method: "POST",
        headers: { cookie },
      });
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        error: { code: "receipt.not_printed", params: {} },
      });
    };
    await refused();
    await configureReceipt({ printerId: await makePrinter() });
    expect(
      (
        await app.request(`/api/sales/${orderId}/reprint`, {
          method: "POST",
          headers: { cookie },
          body: "{}",
        })
      ).status,
    ).toBe(200);
    await suite.db.update(printJobs).set({ status: "done" });
    await refused();
    expect(
      (await app.request(`/api/sales/${orderId}/receipt`, { method: "POST", headers: { cookie } }))
        .status,
    ).toBe(200);
    for (const status of ["queued", "printing", "failed"] as const) {
      await suite.db.update(printJobs).set({ status }).where(eq(printJobs.receiptCopy, false));
      await refused();
    }
    expect(
      (await suite.db.select().from(printJobs)).every(
        (job) => job.handedOverBy === null && job.handedOverAt === null,
      ),
    ).toBe(true);
  });

  it("requires an active session and refuses unknown order ids before recording handover", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    await suite.db.update(printJobs).set({ status: "done" });
    expect(
      (await app.request(`/api/sales/${orderId}/receipt/handover`, { method: "POST" })).status,
    ).toBe(401);
    for (const id of [randomUUID(), "invalid"]) {
      const res = await app.request(`/api/sales/${id}/receipt/handover`, {
        method: "POST",
        headers: { cookie },
      });
      expect(res.status).toBe(404);
      expect(res.headers.get("content-type")).toContain("application/json");
      expect(await res.json()).toMatchObject({ error: { code: "working_order.not_found" } });
    }
    expect(
      (await suite.db.select().from(printJobs)).every(
        (job) => job.handedOverBy === null && job.handedOverAt === null,
      ),
    ).toBe(true);
  });
});

describe("POST /api/sales/:id/receipt/retry (failed original)", () => {
  it.each(["failed", "unknown"] as const)(
    "enrolls a synthetic full invoice's %s original retry with the authenticated staff member, in the language it was queued in",
    async (status) => {
      const { cfg, operatorId } = await setupVenue();
      const printerId = await makePrinter();
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const cookie = await login(app, cfg, operatorId);
      const orderId = randomUUID();
      const original = await withTransaction(suite.db, async (tx) => {
        await tx.update(taxpayer).set({ taxpayerDomicile: "Calle Fiscal 8, Madrid" });
        const [series] = await tx
          .select()
          .from(invoiceSeries)
          .where(eq(invoiceSeries.purpose, "full"));
        await createOpenOrder(
          tx,
          { ...cfg, origin: jobOrigin("operator_script") },
          orderId,
          [],
          null,
        );
        const sale = await recordSale(tx, backend, {
          operationDescription: "Venta en establecimiento",
          origin: jobOrigin("operator_script"),
          nodeId: cfg.nodeId,
          seriesId: brandSeriesId(series!.id),
          workingOrderId: brandWorkingOrderId(orderId),
          locale: LOCALE,
          invoiceLocales: [LOCALE],
          counterparty: { taxId: "12345678Z", legalName: "Cliente", countryCode: "ES" },
          recipientAddress: "Calle Cliente 9, Madrid",
          total: "1.00",
          lines: [
            {
              lineNo: 1,
              name: "Coffee",
              descriptions: { "es-ES": "Café" },
              quantity: "1",
              unitPrice: "1.00",
              vatRate: "0",
              lineTotal: "1.00",
            },
          ],
          clock,
          settlement: { kind: "deferred" },
          operatorId,
        });
        const job = await enqueuePrintJob(tx, printerId, new Uint8Array([27, 64]), null, {
          saleId: sale.saleId,
          receiptCopy: false,
          pageLanguage: "ca-ES",
        });
        if (status === "unknown") {
          const delivery = await reserveInvoiceDelivery(tx, sale.saleId, {
            requestKey: job.jobId,
            personId: operatorId,
            medium: "receipt",
            printJobId: job.jobId,
          });
          await tx
            .update(invoiceDeliveries)
            .set({ status: "sending" })
            .where(eq(invoiceDeliveries.id, delivery.id));
        }
        await tx
          .update(printJobs)
          .set({
            status: status === "failed" ? "failed" : "printing",
            attempts: status === "failed" ? 5 : 1,
            claimedAt: status === "unknown" ? new Date(Date.now() - 61_000).toISOString() : null,
          })
          .where(eq(printJobs.id, job.jobId));
        return { ...job, saleId: sale.saleId };
      });
      const retry = () =>
        app.request(`/api/sales/${orderId}/receipt/retry`, { method: "POST", headers: { cookie } });
      const responses = await Promise.all([retry(), retry()]);
      expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
      const { jobId } = (await responses.find((response) => response.status === 200)!.json()) as {
        jobId: string;
      };
      const [delivery] = await suite.db
        .select()
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.printJobId, jobId));
      expect(delivery).toMatchObject({
        saleId: original.saleId,
        printJobId: jobId,
        personId: operatorId,
        medium: "receipt",
        designation: "original",
        status: "queued",
        generation: status === "failed" ? 1 : 2,
      });
      if (status === "unknown") {
        const [expired] = await suite.db
          .select()
          .from(invoiceDeliveries)
          .where(eq(invoiceDeliveries.printJobId, original.jobId));
        expect(expired).toMatchObject({ status: "unknown", failureCode: "timeout" });
      }
      const jobs = await suite.db.select().from(printJobs);
      expect(jobs).toHaveLength(2);
      const [roll] = await suite.db
        .select({ ...receiptRollColumns })
        .from(printers)
        .where(and(isReceiptPrinter(), eq(printers.id, printerId)));
      const resent = jobs.find((job) => job.id === jobId)!;
      expect(resent).toMatchObject({
        payload: await withTransaction(suite.db, (tx) =>
          layOutSaleReceipt(backend, tx, cfg, original.saleId, false, roll!, "ca-ES"),
        ),
        printerId,
        resendOf: original.jobId,
        receiptCopy: false,
        pageLanguage: "ca-ES",
      });
      const text = decodeTicket(new Uint8Array(resent.payload!));
      expect(text).toContain(receiptLabelsFor("ca-ES").taxableBase);
      expect(text).not.toContain(receiptLabelsFor("es-ES").taxableBase);
      expect(await saleCount()).toBe(1);
      expect(await fiscalRecordCount()).toBe(1);
      expect(await drawerOpensFor()).toEqual([]);
    },
  );

  it("resends exhausted originals with the same bytes and printer without refiling or opening the drawer", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    expect(
      (await app.request(`/api/sales/${orderId}/receipt`, { method: "POST", headers: { cookie } }))
        .status,
    ).toBe(200);
    const [original] = await suite.db.select().from(printJobs);
    await suite.db
      .update(printJobs)
      .set({ status: "failed", attempts: 5 })
      .where(eq(printJobs.id, original!.id));
    await configureReceipt({ printerId: await makePrinter() });
    const retry = () =>
      app.request(`/api/sales/${orderId}/receipt/retry`, { method: "POST", headers: { cookie } });
    const responses = await Promise.all([retry(), retry()]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409]);
    const res = responses.find((response) => response.status === 200)!;
    const { jobId } = (await res.json()) as { jobId: string };
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(2);
    expect(jobs.find((job) => job.id === jobId)).toMatchObject({
      status: "queued",
      attempts: 0,
      kind: "document",
      receiptCopy: false,
      printerId,
      payload: original!.payload,
      saleId: original!.saleId,
      resendOf: original!.id,
    });
    expect(opensDrawer(original!.payload)).toBe(false);
    const repeated = await retry();
    expect(repeated.status).toBe(409);
    expect(await repeated.json()).toMatchObject({ error: { code: "print_job.not_resendable" } });
    expect(await suite.db.select().from(printJobs)).toEqual(jobs);
    expect(await saleCount()).toBe(1);
    expect(await fiscalRecordCount()).toBe(1);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("refuses absent, automatically retrying and completed originals even when a duplicate has failed", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: null });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    const retry = () =>
      app.request(`/api/sales/${orderId}/receipt/retry`, { method: "POST", headers: { cookie } });
    const absent = await retry();
    expect(absent.status).toBe(404);
    expect(absent.headers.get("content-type")).toContain("application/json");
    expect(await absent.json()).toMatchObject({ error: { code: "print_job.not_found" } });
    await configureReceipt({ printerId: await makePrinter() });
    expect(
      (await app.request(`/api/sales/${orderId}/receipt`, { method: "POST", headers: { cookie } }))
        .status,
    ).toBe(200);
    const [original] = await suite.db.select().from(printJobs);
    for (const [status, attempts] of [
      ["queued", 0],
      ["printing", 1],
      ["failed", 4],
      ["done", 1],
    ] as const) {
      await suite.db
        .update(printJobs)
        .set({ status, attempts })
        .where(eq(printJobs.id, original!.id));
      const before = await suite.db.select().from(printJobs);
      const refused = await retry();
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({ error: { code: "print_job.not_resendable" } });
      expect(await suite.db.select().from(printJobs)).toEqual(before);
    }
    expect(
      (
        await app.request(`/api/sales/${orderId}/reprint`, {
          method: "POST",
          headers: { cookie },
          body: "{}",
        })
      ).status,
    ).toBe(200);
    await suite.db
      .update(printJobs)
      .set({ status: "failed", attempts: 5 })
      .where(eq(printJobs.receiptCopy, true));
    await suite.db.insert(printJobs).values({
      printerId: original!.printerId,
      saleId: original!.saleId,
      payload: original!.payload,
      kind: "document",
      receiptCopy: false,
      resendOf: original!.id,
      status: "failed",
      attempts: 5,
    });
    const before = await suite.db.select().from(printJobs);
    const refused = await retry();
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({ error: { code: "print_job.not_resendable" } });
    expect(await suite.db.select().from(printJobs)).toEqual(before);
  });

  it("requires a session and the device's printing capability before retrying", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    await suite.db.update(printJobs).set({ status: "failed", attempts: 5 });
    const before = await suite.db.select().from(printJobs);
    const denied = await app.request(`/api/sales/${orderId}/receipt/retry`, { method: "POST" });
    expect(denied.status).toBe(401);
    const restrictedCookie = await loginOnDevice(
      app,
      await enrolTillCookie(
        cfg,
        CAPABILITY_FLAGS.filter((flag) => flag !== "print-receipt"),
      ),
      operatorId,
    );
    const forbidden = await app.request(`/api/sales/${orderId}/receipt/retry`, {
      method: "POST",
      headers: { cookie: restrictedCookie },
    });
    expect(forbidden.status).toBe(403);
    expect(await forbidden.json()).toMatchObject({ error: { code: "device.forbidden_action" } });
    for (const id of [randomUUID(), "invalid"]) {
      const unknown = await app.request(`/api/sales/${id}/receipt/retry`, {
        method: "POST",
        headers: { cookie },
      });
      expect(unknown.status).toBe(404);
      expect(await unknown.json()).toMatchObject({ error: { code: "working_order.not_found" } });
    }
    expect(await suite.db.select().from(printJobs)).toEqual(before);
  });
});

describe("an original receipt whose printer was deleted", () => {
  async function deleteVia(printerId: string): Promise<void> {
    await withTransaction(suite.db, (tx) => deletePrinter(tx, printerId));
  }

  async function snapshot() {
    return {
      jobs: await suite.db.select().from(printJobs),
      deliveries: await suite.db.select().from(invoiceDeliveries),
      reprints: await suite.db.select().from(receiptReprints),
      drawers: await suite.db.select().from(drawerOpens),
      sales: await suite.db.select().from(sales),
      fiscalRecords: await suite.db.select().from(verifactuRecords),
    };
  }

  async function open(): Promise<{
    app: Hono;
    cfg: TradingContext;
    orderId: string;
    cookie: string;
    printerId: string;
    menuItemId: string;
  }> {
    const { cfg, each, operatorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    expect(
      (await app.request(`/api/sales/${orderId}/receipt`, { method: "POST", headers: { cookie } }))
        .status,
    ).toBe(200);
    return { app, cfg, orderId, cookie, printerId, menuItemId: each.menuItemId };
  }

  it.each([
    ["was still waiting when the printer was deleted", null],
    ["had already used up its attempts before the printer was deleted", "offline"],
  ] as const)(
    "explains a failed original that %s and refuses its retry, writing nothing",
    async (_label, earlierError) => {
      const { app, orderId, cookie, printerId } = await open();
      const [original] = await suite.db.select().from(printJobs);
      if (earlierError !== null)
        await suite.db
          .update(printJobs)
          .set({ status: "failed", attempts: 5, lastError: earlierError })
          .where(eq(printJobs.id, original!.id));
      await deleteVia(printerId);

      const status = await app.request(`/api/sales/${orderId}/receipt`, { headers: { cookie } });
      expect(status.status).toBe(200);
      expect(await status.json()).toEqual({
        status: "failed",
        jobId: original!.id,
        canRetry: false,
        failureCode: "printer.deleted",
      });

      const before = await snapshot();
      const retry = await app.request(`/api/sales/${orderId}/receipt/retry`, {
        method: "POST",
        headers: { cookie },
      });
      expect(retry.status).toBe(409);
      expect(await retry.json()).toMatchObject({ error: { code: "print_job.not_resendable" } });
      expect(await snapshot()).toEqual(before);
    },
  );

  it("names no deletion for a live printer's failed original whose agent reported the same words", async () => {
    const { app, orderId, cookie } = await open();
    const [original] = await suite.db.select().from(printJobs);
    // An agent's failure text is stored as sent (`reportPrintJob`), so it can spell the marker.
    await suite.db
      .update(printJobs)
      .set({ status: "failed", attempts: 5, lastError: "printer.deleted" })
      .where(eq(printJobs.id, original!.id));

    const status = await app.request(`/api/sales/${orderId}/receipt`, { headers: { cookie } });
    const body = (await status.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ status: "failed", jobId: original!.id });
    expect(body).not.toHaveProperty("failureCode");
  });

  it("still reads a completed original and its handover, with no failure explained", async () => {
    const { app, orderId, cookie, printerId } = await open();
    await suite.db.update(printJobs).set({ status: "done" });
    const confirmed = await app.request(`/api/sales/${orderId}/receipt/handover`, {
      method: "POST",
      headers: { cookie },
    });
    const facts = (await confirmed.json()) as Record<string, unknown>;
    await deleteVia(printerId);

    const status = await app.request(`/api/sales/${orderId}/receipt`, { headers: { cookie } });
    expect(await status.json()).toEqual(facts);
    expect(facts).toMatchObject({ status: "done", canRetry: false });
    expect(facts).not.toHaveProperty("failureCode");
  });

  it("leaves the device with no receipt printer, as if none were set: a new sale queues no paper and a reprint refuses as with none", async () => {
    const { app, cookie, printerId, menuItemId } = await open();
    await deleteVia(printerId);
    const jobsBefore = await suite.db.select().from(printJobs);

    const orderId = await ringSale(app, cookie, menuItemId);
    const status = await app.request(`/api/sales/${orderId}/receipt`, { headers: { cookie } });
    expect(await status.json()).toEqual({ status: "not_queued" });
    const deletedReprint = await app.request(`/api/sales/${orderId}/reprint`, {
      method: "POST",
      headers: { cookie },
      body: "{}",
    });
    const deletedAnswer = [deletedReprint.status, await deletedReprint.text()];
    expect(deletedReprint.status).toBe(409);
    expect(JSON.parse(deletedAnswer[1] as string)).toMatchObject({
      error: { code: "receipt.no_printer" },
    });
    expect(await suite.db.select().from(printJobs)).toEqual(jobsBefore);

    await configureReceipt({ printerId: null });
    const noneReprint = await app.request(`/api/sales/${orderId}/reprint`, {
      method: "POST",
      headers: { cookie },
      body: "{}",
    });
    expect(deletedAnswer).toEqual([noneReprint.status, await noneReprint.text()]);
    expect(await suite.db.select().from(printJobs)).toEqual(jobsBefore);
  });

  it("keeps a completed original first when a later resend to the deleted printer was ended", async () => {
    const { app, orderId, cookie, printerId } = await open();
    const [original] = await suite.db.select().from(printJobs);
    await suite.db.update(printJobs).set({ status: "done" });
    await suite.db.insert(printJobs).values({
      printerId,
      saleId: original!.saleId,
      payload: original!.payload,
      kind: "document",
      receiptCopy: false,
      resendOf: original!.id,
    });
    await deleteVia(printerId);

    const status = await app.request(`/api/sales/${orderId}/receipt`, { headers: { cookie } });
    expect(await status.json()).toEqual({ status: "done", jobId: original!.id, canRetry: false });
  });
});

describe("POST /api/sales/:id/reprint (manual receipt reprint over HTTP)", () => {
  it("inline changes preserve publication and recorded names after a filed sale", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await withTransaction(suite.db, async (tx) => {
      await writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "en"] });
      await updateProduct(tx, each.id, {
        name: "Staff water",
        kitchenName: "KITCHEN WATER",
        customerName: { es: "Agua para clientes" },
      });
      await publishWorkingMenu(tx, each.menuId);
    });
    const printerId = await makePrinter();
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    mountMenuApi(
      app,
      {
        clock: systemClock(),
        clockUnconfirmed: () => false,
        db: suite.db,
        venueLocale: "es-ES",
        contentLanguageRules: { required: [], official: [] },
      },
      noopLog,
    );
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    const retained = () => ({
      sales: suite.db.all(sql`select * from sales order by id`),
      lines: suite.db.all(sql`select * from sale_lines order by id`),
      fiscal: suite.db.all(sql`select * from verifactu_records order by id`),
      series: suite.db.all(sql`select * from invoice_series order by id`),
      versions: suite.db.all(sql`select * from menu_versions order by id`),
      publications: suite.db.all(sql`select * from menu_releases order by menu_id`),
    });
    const before = retained();
    expect(before.fiscal).toHaveLength(1);
    expect(before.lines).toHaveLength(1);
    expect((await suite.db.select().from(saleLines))[0]).toMatchObject({
      name: "Staff water",
      kitchenName: "KITCHEN WATER",
      descriptions: { "es-ES": "Agua para clientes" },
    });
    const managerCookie = await withTransaction(suite.db, async (tx) => {
      const [manager] = await seedPersons(tx, {
        displayName: "Translation manager",
        role: "manager",
      });
      const session = await startManagementSession(tx, {
        method: "password",
        personId: manager!.id,
      });
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
    const path = "/management-api/content-translations";
    const read = await app.request(`${path}?language=es&target=product:${each.id}`, {
      headers: { cookie: managerCookie },
    });
    expect(read.status).toBe(200);
    const target = ((await read.json()) as TranslationItemPage).rows[0]!.cells[0]!;
    const response = await app.request(path, {
      method: "PUT",
      headers: {
        cookie: managerCookie,
        origin: "http://localhost",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        edits: [
          {
            kind: "product",
            id: each.id,
            language: "es",
            field: "name",
            expected: target.expected,
            text: "Agua recién traducida",
          },
        ],
      }),
    });
    expect(response.status).toBe(200);
    expect(
      (await suite.db.select().from(products).where(eq(products.id, each.id)))[0],
    ).toMatchObject({
      name: "Staff water",
      kitchenName: "KITCHEN WATER",
      customerName: { es: "Agua recién traducida" },
    });
    const preview = await withTransaction(suite.db, (tx) => previewMenu(tx, each.menuId));
    expect(preview.document.offers[each.menuItemId]!.customerName).toEqual({
      es: "Agua recién traducida",
    });
    expect(preview.live!.document.offers[each.menuItemId]!.customerName).toEqual({
      es: "Agua para clientes",
    });
    expect(retained()).toEqual(before);
    const reprint = await app.request(`/api/sales/${orderId}/reprint`, {
      method: "POST",
      headers: { cookie },
    });
    expect(reprint.status).toBe(200);
    const printed = decodeTicket(new Uint8Array((await printJobsFor())[0]!.payload));
    expect(printed).toContain("Agua para clientes");
    expect(printed).not.toContain("Agua recién traducida");
    expect(printed).not.toContain("Staff water");
    expect(printed).not.toContain("KITCHEN WATER");
    expect(retained()).toEqual(before);
  });

  it("keeps the filed identity and trading snapshot on reprint after venue corrections", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await suite.db.execute(
      sql`update departments set name = 'Staff department name', trading_name = 'Guest trading name' `,
    );
    await suite.db.execute(
      sql`update departments set print_trading_name = 1 where id in (select id from departments )`,
    );
    const printerId = await makePrinter();
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    const [header] = await suite.db
      .select({ departmentId: sales.receiptDepartmentId })
      .from(sales)
      .where(eq(sales.workingOrderId, orderId));
    await seedDepartmentReceipt(suite.db, header!.departmentId!, { printAddress: true });
    const reprint = () =>
      app.request(`/api/sales/${orderId}/reprint`, { method: "POST", headers: { cookie } });
    expect((await reprint()).status).toBe(200);
    const beforeJob = (await printJobsFor())[0]!;
    const beforeText = decodeTicket(new Uint8Array(beforeJob.payload));
    expect(beforeText).toContain("Deli Recibos SL");
    expect(beforeText).toContain("Guest trading name");
    expect(beforeText).not.toContain("Staff department name");
    expect(beforeText).not.toContain("Sala principal");
    const retained = () => ({
      sales: suite.db.all(sql`select * from sales order by id`),
      fiscal: suite.db.all(sql`select * from verifactu_records order by id`),
      drawer: suite.db.all(sql`select * from drawer_opens order by id`),
      series: suite.db.all(sql`select * from invoice_series order by id`),
      departments: suite.db.all(sql`select * from departments order by id`),
    });
    const before = retained();
    const initial = await withTransaction(suite.db, (tx) => readVenueDetails(tx));
    const saved = await withTransaction(suite.db, (tx) =>
      writeVenueDetails(tx, {
        expected: initial.details,
        changes: {
          name: "New venue display",
          addressLine1: "New street 17",
          city: "Alcalá de Henares",
        },
      }),
    );
    expect(saved.changed).toBe(true);
    expect((await reprint()).status).toBe(200);
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(2);
    const text = decodeTicket(new Uint8Array(jobs[1]!.payload));
    expect(text).not.toContain("New venue display");
    expect(beforeText).toContain("Calle Mayor 1");
    expect(beforeText).toContain("28013 Madrid");
    expect(text).toContain("New street 17");
    expect(text).toContain("28013 Alcalá de Henares");
    expect(text).toContain("Madrid");
    const oldAddress = ["Calle Mayor 1", "28013 Madrid"];
    const currentAddress = ["New street 17", "28013 Alcalá de Henares, Madrid"];
    expect(
      printedLines(new Uint8Array(jobs[1]!.payload)).filter(
        (line) => !currentAddress.includes(line.trim()),
      ),
    ).toEqual(
      printedLines(new Uint8Array(beforeJob.payload)).filter(
        (line) => !oldAddress.includes(line.trim()),
      ),
    );
    expect(opensDrawer(new Uint8Array(jobs[1]!.payload))).toBe(false);
    expect(retained()).toEqual(before);
  });

  it("re-enqueues the filed receipt to the device's printer WITHOUT re-filing", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);

    const workingOrderId = await ringSale(app, cookie, each.menuItemId);
    expect(await fiscalRecordCount()).toBe(1);
    expect(await saleCount()).toBe(1);
    expect(await printJobsFor()).toEqual([]);

    const res = await app.request(`/api/sales/${workingOrderId}/reprint`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(200);

    // NO re-filing: the immutable fiscal record + sale row counts are unchanged.
    expect(await fiscalRecordCount()).toBe(1);
    expect(await saleCount()).toBe(1);

    // Exactly ONE new outbox job, to the device's printer, carrying the full receipt and NO drawer kick
    // (a reprint never opens the drawer).
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.printerId).toBe(printerId);
    expect(jobs[0]!.status).toBe("queued");
    const payload = new Uint8Array(jobs[0]!.payload);
    expect(decodeTicket(payload)).toContain("DUPLICADO");
    expect(decodeTicket(payload)).toContain("VERI*FACTU"); // the legal legend proves it is the receipt
    expect(decodeTicket(payload)).toContain("Deli Recibos SL"); // issuer venue name (art. 7.1.d)
    expect(opensDrawer(payload)).toBe(false); // reprint = paper only, no kick
  });

  it("reprints again on a second request, still filing nothing (each reprint is paper only)", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const workingOrderId = await ringSale(app, cookie, each.menuItemId);

    for (let i = 0; i < 2; i++) {
      const res = await app.request(`/api/sales/${workingOrderId}/reprint`, {
        method: "POST",
        headers: { cookie },
      });
      expect(res.status).toBe(200);
    }
    // Two paper jobs, one immutable fiscal record — a reprint never re-files.
    expect(await printJobsFor()).toHaveLength(2);
    expect(await fiscalRecordCount()).toBe(1);
    expect(await saleCount()).toBe(1);
  });

  it("is a 200 no-op when the id names no filed sale (unknown / never-settled order)", async () => {
    const { cfg, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);

    const res = await app.request(`/api/sales/${randomUUID()}/reprint`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(200); // nothing to reprint → no-op, no error
    expect(await printJobsFor()).toEqual([]);
  });

  it("refuses with receipt.no_printer (409) when the device has no receipt printer set", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    // A real filed sale, but no printer on the device.
    await configureReceipt({ printerId: null });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const workingOrderId = await ringSale(app, cookie, each.menuItemId);

    const res = await app.request(`/api/sales/${workingOrderId}/reprint`, {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "receipt.no_printer" },
    });
    expect(await printJobsFor()).toEqual([]);
    expect(await suite.db.select().from(receiptReprints)).toEqual([]);
    expect(await fiscalRecordCount()).toBe(1);
  });

  it("refuses a malformed id with working_order.not_found (404) before any query", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);

    const res = await app.request("/api/sales/not-a-uuid/reprint", {
      method: "POST",
      headers: { cookie },
    });
    expect(res.status).toBe(404);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "working_order.not_found" },
    });
  });

  it("requires a session (401 without one)", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const res = await app.request(`/api/sales/${randomUUID()}/reprint`, { method: "POST" });
    expect(res.status).toBe(401);
  });
});

describe("POST /api/drawer/open (manual, audited cash-drawer open over HTTP)", () => {
  it("enqueues a KICK-ONLY job to the device's printer and records drawer_opens('manual')", async () => {
    const { cfg, supervisorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, supervisorId);

    const res = await app.request("/api/drawer/open", { method: "POST", headers: { cookie } });
    expect(res.status).toBe(200);

    // Exactly ONE job — the kick and NOTHING else (no receipt): the payload equals the kick sequence.
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.printerId).toBe(printerId);
    expect(jobs[0]!.status).toBe("queued");
    const payload = new Uint8Array(jobs[0]!.payload);
    expect([...payload]).toEqual([...DRAWER_KICK]);
    expect(decodeTicket(payload)).not.toContain("VERI*FACTU"); // no receipt, just the kick

    const opens = await drawerOpensFor();
    expect(opens).toHaveLength(1);
    expect(opens[0]).toMatchObject({
      reason: "manual",
      personId: supervisorId,
      deviceId: deviceIn(cookie),
      printerId,
      authorizedBy: supervisorId,
      viaOverride: false,
    });
    expect(opens[0]!.saleId).toBeNull();
  });

  it("throws drawer.no_printer (400) and writes nothing when the device has no drawer", async () => {
    const { cfg, supervisorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, supervisorId);

    const res = await app.request("/api/drawer/open", { method: "POST", headers: { cookie } });
    expect(res.status).toBe(400);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "drawer.no_printer" },
    });
    // Refused before any write: no job, no audit row.
    expect(await printJobsFor()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("refuses an unattached cash drawer without writing a command or audit", async () => {
    const { cfg, supervisorId } = await setupVenue();
    const printerId = await makePrinter(false);
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, supervisorId);
    const res = await app.request("/api/drawer/open", { method: "POST", headers: { cookie } });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "drawer.not_attached", params: { printerId } },
    });
    expect(await printJobsFor()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("requires a session (401 without one)", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const res = await app.request("/api/drawer/open", { method: "POST" });
    expect(res.status).toBe(401);
  });

  it("refuses an operator session whose device has been revoked with device.unauthorized, writing nothing", async () => {
    const { cfg, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolConfiguredTillCookie(cfg);
    const sessionOnly = (await loginOnDevice(app, deviceCookie, operatorId)).split(";")[0]!;
    const deviceId = /waitron_device=([^.]+)\./.exec(deviceCookie)![1]!;
    await suite.db.update(devices).set({ active: false }).where(eq(devices.id, deviceId));

    const res = await app.request("/api/drawer/open", {
      method: "POST",
      headers: { cookie: sessionOnly },
    });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "device.unauthorized", params: {} } });
    expect(await printJobsFor()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });
});

describe("POST /api/drawer/open from a device opens its own chosen drawer", () => {
  /** A till device allowed to open a drawer, and its cookie. */
  async function enrolDrawerTill(
    cfg: TradingContext,
  ): Promise<{ cookie: string; deviceId: string }> {
    tillDeviceCounter += 1;
    const n = tillDeviceCounter;
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: `Drawer till profile ${n}`,
      formFactor: "pos",
      capabilities: [...BASIC_ACTIONS, "open-cash-drawer"],
    });
    const dev = await enrolDeviceForTest(suite.db, cfg, {
      name: `Drawer till ${n}`,
      profileId: profile!.id,
    });
    await startOnVenuePrinter(dev.deviceId);
    return { cookie: `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`, deviceId: dev.deviceId };
  }

  async function setDevicePrinter(deviceId: string, printerId: string): Promise<void> {
    await suite.db
      .update(devices)
      .set({ receiptPrinterId: printerId, cashDrawerPrinterId: printerId })
      .where(eq(devices.id, deviceId));
  }

  async function venueWithAuthorizedOperator() {
    const venue = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(venue.cfg), noopLog);
    // The operator signed in on the pressing device.
    const press = async (deviceCookie: string) => {
      const session = (await loginOnDevice(app, deviceCookie, venue.supervisorId)).split(";")[0]!;
      return app.request("/api/drawer/open", {
        method: "POST",
        headers: { cookie: `${session}; ${deviceCookie}` },
      });
    };
    return { ...venue, app, press };
  }

  it("opens the pressing device's own chosen drawer, and the row names that device", async () => {
    const { cfg, supervisorId, press } = await venueWithAuthorizedOperator();
    const till = await enrolDrawerTill(cfg);
    const printerId = await makePrinter();
    await setDevicePrinter(till.deviceId, printerId);

    const res = await press(till.cookie);

    expect(res.status).toBe(200);
    const jobs = await printJobsFor();
    expect(jobs.map((job) => [job.printerId, [...job.payload]])).toEqual([
      [printerId, [...DRAWER_KICK]],
    ]);
    expect(await drawerOpensFor()).toEqual([
      {
        reason: "manual",
        saleId: null,
        personId: supervisorId,
        deviceId: till.deviceId,
        printerId,
        authorizedBy: supervisorId,
        viaOverride: false,
      },
    ]);
  });

  it("a device with its own drawer printer opens its own drawer, not the one the venue's other devices use", async () => {
    const { cfg, press } = await venueWithAuthorizedOperator();
    const boxPrinter = await makePrinter();
    await configureReceipt({ printerId: boxPrinter });
    const till = await enrolDrawerTill(cfg);
    const ownPrinter = await makePrinter();
    await setDevicePrinter(till.deviceId, ownPrinter);

    const res = await press(till.cookie);

    expect(res.status).toBe(200);
    expect((await printJobsFor()).map((job) => job.printerId)).toEqual([ownPrinter]);
    expect((await drawerOpensFor()).map((row) => [row.deviceId, row.printerId])).toEqual([
      [till.deviceId, ownPrinter],
    ]);
  });

  it("two devices sharing one drawer printer: each opens it, naming itself", async () => {
    const { cfg, press } = await venueWithAuthorizedOperator();
    const first = await enrolDrawerTill(cfg);
    const second = await enrolDrawerTill(cfg);
    const printerId = await makePrinter();
    for (const till of [first, second]) await setDevicePrinter(till.deviceId, printerId);

    for (const till of [first, second]) expect((await press(till.cookie)).status).toBe(200);

    expect((await printJobsFor()).map((job) => job.printerId)).toEqual([printerId, printerId]);
    expect((await drawerOpensFor()).map((row) => [row.deviceId, row.printerId])).toEqual([
      [first.deviceId, printerId],
      [second.deviceId, printerId],
    ]);
  });
});

describe("POST /api/drawer/open — manual opens always require authorization", () => {
  it.each([
    ["no override", "absent", 403, "authorization.not_permitted"],
    ["valid staff PIN", "staff", 403, "authorization.not_permitted"],
    ["wrong supervisor PIN", "wrong", 401, "pin.invalid"],
    ["unknown supervisor", "unknown", 401, "pin.invalid"],
    ["suspended supervisor", "suspended", 401, "pin.invalid"],
  ] as const)("refuses %s without a drawer command or audit", async (_, kind, status, code) => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);
    if (kind === "suspended") {
      await suite.db
        .update(persons)
        .set(withFoldedPersonChanges({ status: "suspended" }))
        .where(eq(persons.id, supervisorId));
    }
    const override =
      kind === "absent"
        ? undefined
        : {
            personId:
              kind === "staff" ? operatorId : kind === "unknown" ? randomUUID() : supervisorId,
            pin: kind === "wrong" ? "0000" : "5555",
          };
    const res = await app.request("/api/drawer/open", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ override }),
    });
    expect(res.status).toBe(status);
    expect(await res.json()).toEqual({
      error: {
        code,
        params: code === "authorization.not_permitted" ? { permission: "cash.drawer" } : {},
      },
    });
    expect(await drawerOpensFor()).toEqual([]);
    expect(await printJobsFor()).toEqual([]);
  });

  it.each([false, true])(
    "records only drawer facts when supervisor override is %s",
    async (viaOverride) => {
      const { cfg, operatorId, supervisorId } = await setupVenue();
      const printerId = await makePrinter();
      await configureReceipt({ printerId });

      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const personId = viaOverride ? operatorId : supervisorId;
      const cookie = await loginAtTill(app, cfg, personId);
      const res = await app.request("/api/drawer/open", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify(
          viaOverride ? { override: { personId: supervisorId, pin: "5555" } } : {},
        ),
      });
      expect(res.status).toBe(200);
      expect(await drawerOpensFor()).toEqual([
        {
          reason: "manual",
          saleId: null,
          personId,
          deviceId: deviceIn(cookie),
          printerId,
          authorizedBy: supervisorId,
          viaOverride,
        },
      ]);
      const jobs = await suite.db.select().from(printJobs);
      const audits = await suite.db.select().from(drawerOpens);
      expect(jobs).toHaveLength(1);
      expect(jobs[0]!.kind).toBe("drawer");
      expect([...jobs[0]!.payload!]).toEqual([...DRAWER_KICK]);
      expect(audits).toHaveLength(1);
      expect(audits[0]!.tenderRefundId).toBeNull();
      expect(jobs[0]!.tenderRefundId).toBeNull();
      expect(Object.keys(audits[0]!).sort()).toEqual(
        [
          "id",
          "billPaymentId",
          "tenderRefundId",
          "printerId",
          "deviceId",
          "saleId",
          "personId",
          "reason",
          "authorizedBy",
          "viaOverride",
          "openedAt",
        ].sort(),
      );
      expect(jobs[0]!.claimTokenHash).toBeNull();
      expect(jobs[0]!.printerHold).toBeNull();
      expect(jobs[0]).toMatchObject({
        pageDocument: null,
        pageLanguage: null,
        pageDesignation: null,
        printoutKind: null,
        lastDeliveryFailure: null,
        lastDeliveryFailureAt: null,
      });
      expect(Object.keys(jobs[0]!).sort()).toEqual(
        [
          "id",
          "printerId",
          "saleId",
          "payload",
          "kind",
          "receiptCopy",
          "pageDocument",
          "pageLanguage",
          "pageDesignation",
          "resendOf",
          "status",
          "attempts",
          "claimTokenHash",
          "printerHold",
          "printoutKind",
          "lastDeliveryFailure",
          "lastDeliveryFailureAt",
          "claimedAt",
          "lastError",
          "createdAt",
          "deliveredAt",
          "claimedBy",
          "handedOverBy",
          "handedOverAt",
          "nextAttemptAt",
          "tenderRefundId",
        ].sort(),
      );
    },
  );
});

describe("POST /api/drawer/open — authorization and supervisor override", () => {
  // The body a supervisor-override open carries. `override.pin` is the AUTHORIZING supervisor's PIN,
  // never the logged-in operator's; it reaches only this authenticated request.
  function withOverride(cookie: string, override: { personId: string; pin: string }) {
    return {
      method: "POST" as const,
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ override }),
    };
  }

  it("a supervisor opens directly (holds cash.drawer) — via_override false, authorized_by self", async () => {
    const { cfg, supervisorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, supervisorId);

    const res = await app.request("/api/drawer/open", { method: "POST", headers: { cookie } });
    expect(res.status).toBe(200); // the operator's OWN role satisfies the gate — no override needed

    const opens = await drawerOpensFor();
    expect(opens).toHaveLength(1);
    expect(opens[0]).toMatchObject({
      reason: "manual",
      personId: supervisorId,
      authorizedBy: supervisorId,
      viaOverride: false,
    });
    expect(await printJobsFor()).toHaveLength(1); // the kick still fires
  });

  it("a staff operator opens with a VALID supervisor override — via_override true, authorized_by the supervisor", async () => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId); // logged in as STAFF (lacks cash.drawer)

    const res = await app.request(
      "/api/drawer/open",
      withOverride(cookie, { personId: supervisorId, pin: "5555" }),
    );
    expect(res.status).toBe(200);

    // The audit records the OPERATOR who performed the open AND the supervisor who authorized it — the
    // authorized_by=supervisor + via_override=true pair is producible ONLY by authorize()'s override
    // branch consuming { personId: supervisorId, pin } and confirming the supervisor holds cash.drawer.
    const opens = await drawerOpensFor();
    expect(opens).toHaveLength(1);
    expect(opens[0]).toMatchObject({
      reason: "manual",
      personId: operatorId, // the operator who performed the open
      authorizedBy: supervisorId, // the supervisor who authorized it
      viaOverride: true,
    });
    // The kick still fires to the device's drawer printer.
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.printerId).toBe(printerId);
  });

  it("a staff operator with NO override is refused (403 authorization.not_permitted) and writes nothing", async () => {
    const { cfg, operatorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    const res = await app.request("/api/drawer/open", { method: "POST", headers: { cookie } });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
    // The gate refuses before any write — no kick, no audit row.
    expect(await printJobsFor()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("the gate runs BEFORE the printer check — a staff operator with no override is 403 even with NO printer", async () => {
    const { cfg, operatorId } = await setupVenue();
    // No printer configured. If the printer resolution ran first this would be 400 drawer.no_printer.
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    const res = await app.request("/api/drawer/open", { method: "POST", headers: { cookie } });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
  });

  it("a WRONG override PIN is 401 pin.invalid (valid supervisor id, bad PIN) and writes nothing", async () => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    const res = await app.request(
      "/api/drawer/open",
      withOverride(cookie, { personId: supervisorId, pin: "0000" }),
    );
    // The credential gate (verifyPersonCredential) throws pin.invalid → 401 (STATUS map), NOT 403: a
    // wrong PIN is a failed login, distinct from a valid credential lacking cash.drawer (403).
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "pin.invalid" },
    });
    expect(await printJobsFor()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("an override by a VALID staff credential (correct PIN, lacks cash.drawer) is 403 — proves the PERMISSION is checked", async () => {
    const { cfg, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    // The override names ANOTHER staff person? There is only one staff here — use the operator's own
    // id as the override: a valid credential (correct PIN) whose role (staff) lacks cash.drawer.
    const res = await app.request(
      "/api/drawer/open",
      withOverride(cookie, { personId: operatorId, pin: "5555" }),
    );
    // Person found, PIN correct, but role lacks cash.drawer → authorization.not_permitted (403). This is
    // the branch that proves the route asks authorize() for `cash.drawer` specifically.
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("a malformed override.personId (not a UUID) is 401 pin.invalid", async () => {
    const { cfg, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    const res = await app.request(
      "/api/drawer/open",
      withOverride(cookie, { personId: "not-a-uuid", pin: "5555" }),
    );
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "pin.invalid" },
    });
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("an override with a NON-STRING pin is 401 pin.invalid — never reaches verifyPin", async () => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    // A malformed body: a well-formed supervisor id but a NUMERIC pin. `override.pin` must be a string;
    // a non-string is refused pin.invalid (401) before it can reach verifyPin as a non-string.
    const res = await app.request("/api/drawer/open", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ override: { personId: supervisorId, pin: 5555 } }),
    });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "pin.invalid" },
    });
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("a well-formed-but-unknown override.personId is 401 pin.invalid", async () => {
    const { cfg, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    const res = await app.request(
      "/api/drawer/open",
      withOverride(cookie, { personId: randomUUID(), pin: "5555" }),
    );
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "pin.invalid" },
    });
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("an override that cannot sign in gets one answer, whether the person is unknown, suspended, malformed or gave a wrong PIN", async () => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const [suspended] = await seedPersons(suite.db, {
      displayName: "Suspended supervisor",
      pinHash: hashPin("5555"),
      role: "supervisor",
      status: "suspended",
    });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    const causes = {
      unknown: { personId: randomUUID(), pin: "5555" },
      // The suspended supervisor's own PIN, so only the suspension can be the cause.
      suspended: { personId: suspended!.id, pin: "5555" },
      notAUuid: { personId: "not-a-uuid", pin: "5555" },
      wrongPin: { personId: supervisorId, pin: "0000" },
    };
    const answers: Record<string, unknown> = {};
    for (const [cause, override] of Object.entries(causes)) {
      const res = await app.request("/api/drawer/open", withOverride(cookie, override));
      answers[cause] = { status: res.status, body: await res.json() };
    }
    const refused = { status: 401, body: { error: { code: "pin.invalid", params: {} } } };
    expect(answers).toEqual({
      unknown: refused,
      suspended: refused,
      notAUuid: refused,
      wrongPin: refused,
    });
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("a well-formed body with NO override, sent by staff, is still 403 (an empty body is no override)", async () => {
    const { cfg, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, operatorId);

    // An empty JSON object body — parsed cleanly, no override → the gate refuses. (Proves the optional
    // body is handled without a throw: a malformed/empty body must not become a 500.)
    const res = await app.request("/api/drawer/open", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: "{}",
    });
    expect(res.status).toBe(403);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "authorization.not_permitted" },
    });
  });
});

describe("POST /api/drawer/open — the limit on wrong override PINs", () => {
  /** The drawer route with a wrong-PIN limit on a clock the case moves. */
  function throttledApp(cfg: TradingContext) {
    const clockAt = { now: 1_000_000 };
    const app = new Hono();
    mountTillApi(
      app,
      { ...apiDeps(cfg), pinThrottle: createPinThrottle({ now: () => clockAt.now }) },
      noopLog,
    );
    return { app, clockAt };
  }

  /** Signs `personId` in on an already enrolled till device, so several sessions share one till. */
  async function loginOn(app: Hono, deviceCookie: string, personId: string): Promise<string> {
    const res = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: deviceCookie },
      body: JSON.stringify({ personId, pin: "5555" }),
    });
    expect(res.status).toBe(200);
    return `${res.headers.get("set-cookie")!.split(";")[0]!}; ${deviceCookie}`;
  }

  function openWith(app: Hono, cookie: string, override: { personId: string; pin: string }) {
    return app.request("/api/drawer/open", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ override }),
    });
  }

  it("after four wrong PINs even the right one is 429 pin.throttled and writes nothing, until the wait is over", async () => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const { app, clockAt } = throttledApp(cfg);
    const cookie = await loginAtTill(app, cfg, operatorId);

    for (let i = 0; i < 4; i += 1) {
      const wrong = await openWith(app, cookie, { personId: supervisorId, pin: "0000" });
      expect(wrong.status).toBe(401);
      expect(await wrong.json()).toMatchObject({ error: { code: "pin.invalid" } });
    }
    const throttled = await openWith(app, cookie, { personId: supervisorId, pin: "5555" });

    expect(throttled.status).toBe(429);
    expect(await throttled.json()).toEqual({
      error: { code: "pin.throttled", params: { retryAfterSeconds: 2 } },
    });
    expect(await drawerOpensFor()).toEqual([]);
    expect(await printJobsFor()).toEqual([]);

    clockAt.now += 2_001;
    const opened = await openWith(app, cookie, { personId: supervisorId, pin: "5555" });
    expect(opened.status).toBe(200);
    expect(await drawerOpensFor()).toMatchObject([
      { personId: operatorId, authorizedBy: supervisorId, viaOverride: true },
    ]);
  });

  it("a right PIN before the limit opens the drawer and starts the count again", async () => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const { app } = throttledApp(cfg);
    const cookie = await loginAtTill(app, cfg, operatorId);
    const wrongThrice = async () => {
      for (let i = 0; i < 3; i += 1) {
        const wrong = await openWith(app, cookie, { personId: supervisorId, pin: "0000" });
        expect(wrong.status).toBe(401);
      }
    };

    await wrongThrice();
    expect((await openWith(app, cookie, { personId: supervisorId, pin: "5555" })).status).toBe(200);
    await wrongThrice();
    expect((await openWith(app, cookie, { personId: supervisorId, pin: "5555" })).status).toBe(200);
    expect(await drawerOpensFor()).toHaveLength(2);
  });

  it("signing in again on the same till does not start the count again", async () => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const { app } = throttledApp(cfg);
    const device = await enrolConfiguredTillCookie(cfg);
    const first = await loginOn(app, device, operatorId);

    for (let i = 0; i < 4; i += 1) {
      expect((await openWith(app, first, { personId: supervisorId, pin: "0000" })).status).toBe(
        401,
      );
    }
    const fresh = await loginOn(app, device, operatorId);
    const still = await openWith(app, fresh, { personId: supervisorId, pin: "5555" });

    expect(still.status).toBe(429);
    expect(await still.json()).toMatchObject({ error: { code: "pin.throttled" } });
  });

  it("an override sent by an operator who may open the drawer is never checked, so it neither counts nor clears", async () => {
    const { cfg, operatorId, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const { app } = throttledApp(cfg);
    const device = await enrolConfiguredTillCookie(cfg);
    const staff = await loginOn(app, device, operatorId);
    const supervisor = await loginOn(app, device, supervisorId);

    // Wrong PINs carried by the supervisor's own requests are not tried, so none of them counts.
    for (let i = 0; i < 5; i += 1) {
      const own = await openWith(app, supervisor, { personId: supervisorId, pin: "0000" });
      expect(own.status).toBe(200);
    }
    expect((await openWith(app, staff, { personId: supervisorId, pin: "0000" })).status).toBe(401);

    for (let i = 0; i < 3; i += 1) {
      expect((await openWith(app, staff, { personId: supervisorId, pin: "0000" })).status).toBe(
        401,
      );
    }
    // The right PIN carried by a request that never checks it does not clear the back-off.
    expect((await openWith(app, supervisor, { personId: supervisorId, pin: "5555" })).status).toBe(
      200,
    );
    const still = await openWith(app, staff, { personId: supervisorId, pin: "5555" });
    expect(still.status).toBe(429);
    expect(await still.json()).toMatchObject({ error: { code: "pin.throttled" } });
  });
});

describe("GET /api/drawer/authorizers (eligible cash.drawer supervisors over HTTP)", () => {
  it("returns the active cash.drawer holders (supervisor + admin) to a logged-in operator, excluding staff, no secrets", async () => {
    // Logged in as the STAFF operator (lacks cash.drawer): any logged-in operator may ask WHO could
    // authorize their override, so the roster comes back regardless of the caller's own permission.
    const { cfg, operatorId, supervisorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);

    const res = await app.request("/api/drawer/authorizers", {
      method: "GET",
      headers: { cookie },
    });
    expect(res.status).toBe(200);
    const authorizers = (await res.json()) as { personId: string; displayName: string }[];

    // The venue's cash.drawer holders are the provisioned admin (Administrator) + the seeded
    // supervisor (Supervisor) — the staff operator (Cashier) is NOT one.
    const ids = new Set(authorizers.map((a) => a.personId));
    expect(ids.has(supervisorId)).toBe(true);
    expect(ids.has(operatorId)).toBe(false);
    expect(authorizers).toHaveLength(2); // admin + supervisor, no staff
    // Same no-secrets shape as GET /api/staff: id + name only, no PIN material, role or status.
    expect(Object.keys(authorizers[0]!)).toEqual(["personId", "displayName"]);
    expect(JSON.stringify(authorizers)).not.toContain("scrypt$");
  });

  it("requires a session (401 session.required without one)", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const res = await app.request("/api/drawer/authorizers", { method: "GET" });
    expect(res.status).toBe(401);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "session.required" },
    });
  });
});

describe("original receipt and payment slip actions", () => {
  it("prints an original then a marked duplicate without additional fiscal records", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const id = await ringSale(app, cookie, each.menuItemId);
    for (const action of ["receipt", "reprint"]) {
      const res = await app.request(`/api/sales/${id}/${action}`, {
        method: "POST",
        headers: { cookie },
      });
      expect(res.status).toBe(200);
    }
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(2);
    const original = jobs
      .map((j) => new Uint8Array(j.payload))
      .find((p) => !decodeTicket(p).includes("DUPLICADO"))!;
    const duplicate = printedCommands(
      jobs
        .map((j) => new Uint8Array(j.payload))
        .find((p) => decodeTicket(p).includes("DUPLICADO"))!,
    );
    // `makePrinter` leaves the paper and resolution at the printers table's defaults.
    const { columns } = textGrid("80mm", "180dpi");
    const marker = `${" ".repeat(Math.floor((columns - "DUPLICADO".length) / 2))}DUPLICADO`;
    expect(duplicate.filter((c) => c.text === marker)).toHaveLength(1);
    expect(Buffer.concat(duplicate.filter((c) => c.text !== marker).map((c) => c.bytes))).toEqual(
      Buffer.from(original),
    );
    expect(await fiscalRecordCount()).toBe(1);
    expect(await saleCount()).toBe(1);
  });
});

describe("POST /api/sales/:id/receipt with ifOwed (the print when the window closes)", () => {
  async function owedSetup(printerId?: string) {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: printerId ?? (await makePrinter()) });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    const [sale] = await suite.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, orderId));
    const post = (body?: unknown) =>
      app.request(`/api/sales/${orderId}/receipt`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    return { cfg, operatorId, saleId: sale!.id, post };
  }
  const originals = (saleId: string) =>
    suite.db
      .select({ printerId: printJobs.printerId, status: printJobs.status })
      .from(printJobs)
      .where(and(eq(printJobs.saleId, saleId), eq(printJobs.receiptCopy, false)));

  it("queues the original once, even for two requests sent together", async () => {
    const { saleId, post } = await owedSetup();
    const answers = await Promise.all([post({ ifOwed: true }), post({ ifOwed: true })]);
    expect(answers.map((res) => res.status)).toEqual([200, 200]);
    expect((await post({ ifOwed: true })).status).toBe(200);
    expect(await originals(saleId)).toHaveLength(1);
    expect(await fiscalRecordCount()).toBe(1);
  });

  it("queues nothing once the original email was sent, where a plain print queues a copy", async () => {
    const { operatorId, saleId, post } = await owedSetup();
    await withTransaction(suite.db, async (tx) => {
      const email = await reserveInvoiceDelivery(tx, saleId, {
        requestKey: randomUUID(),
        personId: operatorId,
        medium: "email",
        recipient: "synthetic@example.test",
      });
      await tx
        .update(invoiceDeliveries)
        .set({ status: "sent" })
        .where(eq(invoiceDeliveries.id, email.id));
    });
    expect((await post({ ifOwed: true })).status).toBe(200);
    expect(await suite.db.select().from(printJobs).where(eq(printJobs.saleId, saleId))).toEqual([]);
    expect((await post()).status).toBe(200);
    expect(
      await suite.db
        .select({ receiptCopy: printJobs.receiptCopy })
        .from(printJobs)
        .where(eq(printJobs.saleId, saleId)),
    ).toEqual([{ receiptCopy: true }]);
  });

  it("does nothing while an email is queued, where a plain print is refused", async () => {
    const { operatorId, saleId, post } = await owedSetup();
    await withTransaction(suite.db, (tx) =>
      reserveInvoiceDelivery(tx, saleId, {
        requestKey: randomUUID(),
        personId: operatorId,
        medium: "email",
        recipient: "synthetic@example.test",
      }),
    );
    expect((await post({ ifOwed: true })).status).toBe(200);
    expect(await suite.db.select().from(printJobs).where(eq(printJobs.saleId, saleId))).toEqual([]);
    const plain = await post();
    expect(await plain.json()).toMatchObject({ error: { code: "invoice_delivery.active" } });
  });

  it("queues to a switched-off receipt printer, which prints it once switched on", async () => {
    const printerId = await withTransaction(suite.db, async (tx) => {
      const { id } = await createPrinter(tx, {
        name: "Recibos",
        transport: "network_tcp",
        host: `recibos-${randomUUID()}.test`,
      });
      await updatePrinter(tx, id, { active: false });
      return id;
    });
    const { saleId, post } = await owedSetup(printerId);
    expect((await post({ ifOwed: true })).status).toBe(200);
    expect(await originals(saleId)).toEqual([{ printerId, status: "queued" }]);
    await suite.db.insert(printAgents).values({ id: "agent-one", name: "Agent", tokenHash: "x" });
    const claim = () =>
      withTransaction(suite.db, (tx) => claimPrintJobs(tx, "agent-one", { visibleKeys: [] }));
    expect(await claim()).toEqual([]);
    await withTransaction(suite.db, (tx) => updatePrinter(tx, printerId, { active: true }));
    expect((await claim()).map((job) => job.printer_id)).toEqual([printerId]);
  });

  it("answers 200 and queues nothing when the device has no receipt printer, where a plain print is refused", async () => {
    const { saleId, post } = await owedSetup();
    await configureReceipt({ printerId: null });
    expect((await post({ ifOwed: true })).status).toBe(200);
    expect(await originals(saleId)).toEqual([]);
    const plain = await post();
    expect(plain.status).toBe(409);
    expect(await plain.json()).toMatchObject({ error: { code: "receipt.no_printer" } });
  });

  it("still refuses a plain print to a switched-off printer with receipt.no_printer", async () => {
    const printerId = await makePrinter();
    await withTransaction(suite.db, (tx) => updatePrinter(tx, printerId, { active: false }));
    const { saleId, post } = await owedSetup(printerId);
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "receipt.no_printer" } });
    expect(await originals(saleId)).toEqual([]);
  });

  it.each([["yes"], [1], [null]])(
    "refuses ifOwed %j with management.request_invalid, queuing nothing",
    async (ifOwed) => {
      const { saleId, post } = await owedSetup();
      const res = await post({ ifOwed });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "ifOwed" } },
      });
      expect(await originals(saleId)).toEqual([]);
    },
  );
});

describe("payment slip persisted capture facts", () => {
  it.each([
    { saved: "es-ES", configured: "en-GB" },
    { saved: "ca-ES", configured: "es-ES" },
  ])(
    "A965 payment language uses saved $saved, not the configured language",
    async ({ saved, configured }) => {
      const { cfg, each, operatorId } = await setupVenue();
      cfg.locale = configured;
      await seedVenueSettings(suite.db, { invoiceLocales: [saved] });
      await withTransaction(suite.db, (tx) =>
        writeContentLanguages(tx, { defaultLanguage: "es", languages: ["es", "ca", "en"] }),
      );
      await configureReceipt({ printerId: await makePrinter() });
      const app = new Hono();
      mountTillApi(
        app,
        { ...apiDeps(cfg), cardProvider: new SimulatorPaymentProvider(suite.db) },
        noopLog,
      );
      const cookie = await login(app, cfg, operatorId);
      const deviceCookie = await enrolTillCookie(cfg);
      const id = randomUUID();
      const response = await app.request(`/api/working-orders/${id}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
        body: JSON.stringify({
          dining: "eat_in",
          submissionId: id,
          kind: "share",
          shareOf: 1,
          method: "card",
          entry: "reader",
          simulationOutcome: "captured",
          basket: { lines: linesOf(each.menuItemId, "1000") },
        }),
      });
      expect(response.status).toBe(200);
      const [savedSale] = await suite.db.select().from(sales).where(eq(sales.workingOrderId, id));
      expect(savedSale!.locale).toBe(saved);
      const settledAt = "2026-09-12T07:05:00.000Z";
      await liftPaymentGuard(suite.db, () =>
        suite.db.execute(
          sql`update payments set provider = 'sumup', settled_at = ${settledAt}, card_scheme = 'VISA', card_last4 = '5838', card_entry_mode = 'contactless', card_auth_code = '328600' where working_order_id = ${id}`,
        ),
      );
      await printReaderSlip(cfg, id);
      const jobs = await printJobsFor();
      expect(jobs).toHaveLength(1);
      const text = decodeTicket(new Uint8Array(jobs.at(-1)!.payload));
      const labels = receiptLabelsFor(saved);
      expect(text).toContain(labels.paymentHeading);
      expect(text).toContain(labels.paymentEntry);
      expect(text).toContain(labels.paymentContactless);
      expect(text).not.toContain(labels.owed);
      expect(text).not.toContain(labels.duplicate);
      expect(text).toContain(saved === "ca-ES" ? "1.500,00 €" : "1500,00 €");
      expect(text).toContain("09:05");
      expect(text).not.toContain("Sep");
      expect(await suite.db.select().from(sales).where(eq(sales.workingOrderId, id))).toEqual([
        savedSale,
      ]);
    },
  );

  it.each([true, false])(
    "prints an integrated capture with card facts=%s and preserves fiscal rows",
    async (withCard) => {
      const { cfg, each, operatorId } = await setupVenue();
      await configureReceipt({ printerId: await makePrinter() });
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const cookie = await login(app, cfg, operatorId);
      const id = await ringSale(app, cookie, each.menuItemId, "card");
      // Seed the same persisted columns an integrated provider supplies, without contacting hardware.
      await liftPaymentGuard(suite.db, () =>
        suite.db.execute(
          sql`update payments set provider = 'sumup', card_scheme = ${withCard ? "VISA" : null}, card_last4 = ${withCard ? "5838" : null}, card_entry_mode = ${withCard ? "contactless" : null}, card_auth_code = ${withCard ? "328600" : null} where working_order_id = ${id}`,
        ),
      );
      await printReaderSlip(cfg, id);
      const jobs = await printJobsFor();
      expect(jobs).toHaveLength(1);
      const text = decodeTicket(new Uint8Array(jobs[0]!.payload));
      expect(text).toContain("JUSTIFICANTE DE PAGO");
      expect(text).toMatch(/Importe\s+1,50 €/u);
      expect(text).not.toContain("Cobrado");
      if (withCard) expect(text).toContain("Visa ****5838");
      else expect(text).not.toContain("Tarjeta");
      expect(text).not.toContain("VERI*FACTU");
      expect(commandNames(new Uint8Array(jobs[0]!.payload))).not.toContain("GS ( k");
      expect(await fiscalRecordCount()).toBe(1);
      expect(await saleCount()).toBe(1);
    },
  );
  it("names a card with no recorded entry mode as the receipt does, with no entry row", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const id = await ringSale(app, cookie, each.menuItemId, "card");
    await liftPaymentGuard(suite.db, () =>
      suite.db.execute(
        sql`update payments set provider = 'sumup', card_scheme = 'VISA', card_last4 = '4034', card_entry_mode = null, card_auth_code = '354739' where working_order_id = ${id}`,
      ),
    );
    await printReaderSlip(cfg, id);
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    const text = decodeTicket(new Uint8Array(jobs[0]!.payload));
    const labels = receiptLabelsFor("es-ES");
    expect(text).toContain("Visa ****4034");
    expect(text).toContain("354739");
    expect(text).not.toContain(labels.paymentEntry);
  });
  it("prints the slip asked for at a card payment taken with no reader", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(
      app,
      { ...apiDeps(cfg), cardProvider: new SimulatorPaymentProvider(suite.db) },
      noopLog,
    );
    const cookie = await login(app, cfg, operatorId);
    const deviceCookie = await enrolTillCookie(cfg);
    const id = randomUUID();
    const response = await app.request(`/api/working-orders/${id}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "reader",
        simulationOutcome: "captured",
        basket: { lines: linesOf(each.menuItemId, "1") },
      }),
    });
    expect(response.status).toBe(200);
    const { payment } = (await response.json()) as { payment: { id: string } };
    const printed = await app.request(`/api/working-orders/${id}/payment-slip`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({ paymentId: payment.id }),
    });
    expect(printed.status).toBe(200);
    const slips = (await printJobsFor()).filter((job) =>
      decodeTicket(new Uint8Array(job.payload)).includes(receiptLabelsFor("es-ES").paymentHeading),
    );
    expect(slips).toHaveLength(1);
  });
  it("lays the payment slip out for the device printer's paper width and resolution", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    const printerId = await makePrinter();
    await withTransaction(suite.db, async (tx) => {
      await updatePrinter(tx, printerId, {
        paperWidth: "58mm",
        resolution: "203dpi",
      });
    });
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    expect(await cashSaleAskingSlip(app, cookie, each.menuItemId)).toMatchObject({
      status: 200,
    });
    const [job] = (await printJobsFor()).filter((printed) =>
      decodeTicket(new Uint8Array(printed.payload)).includes("JUSTIFICANTE DE PAGO"),
    );
    const payload = new Uint8Array(job!.payload);
    const commands = printedCommands(payload);
    expect(commands.slice(0, 2).map((command) => command.name)).toEqual(["ESC @", "GS v 0"]);
    for (const name of ["ESC t", "FS ."]) {
      expect(commands.map((command) => command.name)).not.toContain(name);
    }
    for (const { name, widthDots } of commands) {
      if (name === "GS v 0") expect(widthDots).toBe(384);
    }
    const lines = printedLines(payload);
    for (const line of lines) expect(line.length, line).toBeLessThanOrEqual(30);
    expect(lines.join("\n")).toContain("€");
  });
});

describe("payment slip with nothing to print", () => {
  it("keeps a cash sale whose requested slip finds no payment slip printer, and says so", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: null });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    expect(await cashSaleAskingSlip(app, cookie, each.menuItemId)).toMatchObject({
      status: 409,
      json: { error: { code: "receipt.no_printer" } },
    });
    expect(await saleCount()).toBe(1);
    expect(await fiscalRecordCount()).toBe(1);
    expect(await printJobsFor()).toEqual([]);
  });
});

describe("persisted cash receipt facts", () => {
  it("returns the filed department heading on first sale and replay after a rename", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    const scopes = await suite.db.execute<{ zone_id: string; department_id: string }>(sql`
      select id as zone_id, department_id from floor_zones
      limit 1
    `);
    const [scope] = scopes.rows;
    await suite.db.execute(sql`
      update departments set trading_name = 'Terrace Bar' where id = ${scope!.department_id}
    `);
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const deviceCookie = await enrolTillCookie(cfg);
    const id = randomUUID();
    const request = {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "1.50",
        basket: { zoneId: scope!.zone_id, lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
        dining: "eat_in",
      }),
    };
    const first = await app.request(`/api/working-orders/${id}/payments`, request);
    expect(first.status).toBe(200);
    expect((await first.json()).invoice.receiptHeader).toMatchObject({
      tradingName: "Terrace Bar",
      printTradingName: true,
    });
    await suite.db.execute(sql`
      update departments set trading_name = 'Renamed' where id = ${scope!.department_id}
    `);
    const replay = await app.request(`/api/working-orders/${id}/payments`, request);
    expect(replay.status).toBe(200);
    expect((await replay.json()).invoice.receiptHeader).toMatchObject({
      tradingName: "Terrace Bar",
      printTradingName: true,
    });
  });

  it("replays and reprints the original cash handed over and change", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const deviceCookie = await enrolTillCookie(cfg);
    const id = randomUUID();
    const request = {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "20.00",
        basket: { lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
        dining: "eat_in",
      }),
    };
    const first = await app.request(`/api/working-orders/${id}/payments`, request);
    expect(first.status).toBe(200);
    const { invoice: original } = await first.json();
    expect(original.tender).toEqual({ method: "cash", change: "18.50" });
    expect(original.issuer).toMatchObject({ venueName: "Deli Recibos SL" });
    const replay = await app.request(`/api/working-orders/${id}/payments`, request);
    expect(replay.status).toBe(200);
    expect((await replay.json()).invoice.tender).toEqual(original.tender);
    const printed = await app.request(`/api/sales/${id}/reprint`, {
      method: "POST",
      headers: { cookie },
    });
    expect(printed.status).toBe(200);
    const jobs = await printJobsFor();
    expect(jobs).toHaveLength(1);
    const text = decodeTicket(new Uint8Array(jobs[0]!.payload));
    expect(text).toMatch(/Efectivo\s+20,00/);
    expect(text).toMatch(/Cambio\s+18,50/);
    expect(await fiscalRecordCount()).toBe(1);
  });
});

it("duplicates use the filed issuer identity while optional trim follows the current layout", async () => {
  const { cfg, each, operatorId } = await setupVenue();
  await configureReceipt({ printerId: await makePrinter() });
  const app = new Hono();
  mountTillApi(app, apiDeps(cfg), noopLog);
  const cookie = await login(app, cfg, operatorId);
  const id = await ringSale(app, cookie, each.menuItemId);
  const originalTaxId = (
    await suite.db.execute<{ tax_id: string }>(sql`select tax_id from taxpayer where id = 1`)
  ).rows[0]!.tax_id;
  await suite.db.execute(
    sql`update taxpayer set legal_name = 'Changed venue identity' where id = 1`,
  );
  const [header] = await suite.db
    .select({ departmentId: sales.receiptDepartmentId })
    .from(sales)
    .where(eq(sales.workingOrderId, id));
  await seedDepartmentReceipt(suite.db, header!.departmentId!, {
    headerSubtitle: { "es-ES": "Current welcome" },
    footerMessage: { "es-ES": "Current farewell" },
  });

  const res = await app.request(`/api/sales/${id}/reprint`, {
    method: "POST",
    headers: { cookie },
  });
  expect(res.status).toBe(200);
  const jobs = await printJobsFor();
  expect(jobs).toHaveLength(1);
  const text = decodeTicket(new Uint8Array(jobs[0]!.payload));
  expect(text).toContain("Deli Recibos SL");
  expect(text).toContain(originalTaxId);
  expect(text).not.toContain("Changed venue identity");
  expect(text).toContain("Current welcome");
  expect(text).toContain("Current farewell");
  expect(await fiscalRecordCount()).toBe(1);
});

describe("the till's sign-in and drawer override derive the PIN's key outside the write lock", () => {
  afterEach(async () => {
    await watchedOrder();
  });

  function suspend(personId: string) {
    return () =>
      withTransaction(suite.db, (tx) =>
        tx
          .update(persons)
          .set(withFoldedPersonChanges({ status: "suspended" }))
          .where(eq(persons.id, personId)),
      );
  }

  function signIn(app: Hono, deviceCookie: string, personId: string) {
    return app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: deviceCookie },
      body: JSON.stringify({ personId, pin: "5555" }),
    });
  }

  function openWithOverride(
    app: Hono,
    cookie: string,
    override: { personId: string; pin: string },
  ) {
    return app.request("/api/drawer/open", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ override }),
    });
  }

  /** A staff operator signed in at the configured till, whose printer has a drawer. */
  async function staffAtDrawerTill(pinThrottle = createPinThrottle()) {
    const venue = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, { ...apiDeps(venue.cfg), pinThrottle }, noopLog);
    const cookie = await loginAtTill(app, venue.cfg, venue.operatorId);
    return { ...venue, app, cookie };
  }

  it("signs in while another writer commits during the PIN check", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolConfiguredTillCookie(cfg);
    watchDerivations("5555", anotherWriter, anotherWriter, anotherWriter);

    const res = await signIn(app, deviceCookie, operatorId);

    expect(res.status).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
  });

  it("refuses a sign-in whose person is suspended while the PIN's key is being derived", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolConfiguredTillCookie(cfg);
    watchDerivations("5555", suspend(operatorId));

    const res = await signIn(app, deviceCookie, operatorId);

    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("pin.invalid");
  });

  it("opens the drawer on an override while another writer commits during the PIN check", async () => {
    const { app, cookie, supervisorId, operatorId } = await staffAtDrawerTill();
    watchDerivations("5555", anotherWriter, anotherWriter, anotherWriter);

    const res = await openWithOverride(app, cookie, { personId: supervisorId, pin: "5555" });

    expect(res.status).toBe(200);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(await drawerOpensFor()).toEqual([
      expect.objectContaining({
        personId: operatorId,
        authorizedBy: supervisorId,
        viaOverride: true,
      }),
    ]);
  });

  it("refuses an override whose supervisor is suspended while the PIN's key is being derived, writing nothing", async () => {
    const { app, cookie, supervisorId } = await staffAtDrawerTill();
    watchDerivations("5555", suspend(supervisorId));

    const res = await openWithOverride(app, cookie, { personId: supervisorId, pin: "5555" });

    expect(await watchedOrder()).toEqual(["writer", "derived"]);
    expect(res.status).toBe(401);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("pin.invalid");
    expect(await drawerOpensFor()).toEqual([]);
    expect(await printJobsFor()).toEqual([]);
  });

  it("derives no key for an override sent by an operator who holds cash.drawer", async () => {
    const { cfg, supervisorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginAtTill(app, cfg, supervisorId);
    watchDerivations("0000", anotherWriter);

    const res = await openWithOverride(app, cookie, { personId: supervisorId, pin: "0000" });

    expect(res.status).toBe(200);
    expect(await watchedOrder()).toEqual([]);
  });

  it("checks a staff override outside the write lock before refusing the open", async () => {
    const { app, cookie, supervisorId } = await staffAtDrawerTill();

    watchDerivations("0000", anotherWriter);

    const res = await openWithOverride(app, cookie, { personId: supervisorId, pin: "0000" });

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: { code: "pin.invalid", params: {} } });
    expect(await drawerOpensFor()).toEqual([]);
    expect(await printJobsFor()).toEqual([]);
    expect(await watchedOrder()).toEqual(["writer", "derived"]);
  });

  it("counts wrong override PINs sent at once as it counts them sent in turn, deriving as many keys", async () => {
    const { app, cookie, supervisorId } = await staffAtDrawerTill(
      createPinThrottle({ now: () => 1_000_000 }),
    );

    watchDerivations("0000");

    const wrong = await Promise.all(
      Array.from({ length: 5 }, () =>
        openWithOverride(app, cookie, { personId: supervisorId, pin: "0000" }),
      ),
    );
    const derived = watchedDerivationCount();
    const right = await openWithOverride(app, cookie, { personId: supervisorId, pin: "5555" });

    expect(wrong.map((res) => res.status).sort()).toEqual([401, 401, 401, 401, 429]);
    // As many keys as when the five are sent in turn: none for the one the limit refuses.
    expect(derived).toBe(4);
    expect(right.status).toBe(429);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("derives no key for an override the wrong-PIN limit refuses", async () => {
    const { app, cookie, supervisorId } = await staffAtDrawerTill(
      createPinThrottle({ now: () => 1_000_000 }),
    );
    for (let i = 0; i < 4; i += 1) {
      const wrong = await openWithOverride(app, cookie, { personId: supervisorId, pin: "0000" });
      expect(wrong.status).toBe(401);
    }
    watchDerivations("5555", anotherWriter);

    const res = await openWithOverride(app, cookie, { personId: supervisorId, pin: "5555" });

    expect(res.status).toBe(429);
    expect(await watchedOrder()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });
});

describe("receipts, payment slips and the cash drawer follow the requesting device", () => {
  /** A device on its own profile listing `receipt`, `slip` and `drawer`, the first of each its
   *  default. */
  async function enrolPrintingDevice(
    cfg: TradingContext,
    opts: {
      formFactor?: "pos";
      capabilities: string[];
      receipt: string[];
      slip: string[];
      drawer?: string[];
    },
  ): Promise<{ deviceId: string; cookie: string }> {
    tillDeviceCounter += 1;
    const n = tillDeviceCounter;
    const formFactor = opts.formFactor ?? "pos";
    const [profile] = await seedDeviceProfiles(suite.db, {
      name: `Printing profile ${n}`,
      formFactor,
      capabilities: [...BASIC_ACTIONS, ...opts.capabilities],
    });
    await withTransaction(suite.db, (tx) =>
      setProfilePrinterLists(tx, profile!.id, {
        ...emptyPrinterLists(),
        receiptPrinterIds: opts.receipt,
        paymentSlipPrinterIds: opts.slip,
        cashDrawerPrinterIds: opts.drawer ?? [],
        receiptPrinterDefaultId: opts.receipt[0] ?? null,
        paymentSlipPrinterDefaultId: opts.slip[0] ?? null,
        cashDrawerPrinterDefaultId: opts.drawer?.[0] ?? null,
      }),
    );
    const dev = await enrolDeviceForTest(suite.db, cfg, {
      name: `Printing device ${n}`,
      profileId: profile!.id,
    });
    return { deviceId: dev.deviceId, cookie: `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}` };
  }

  async function jobs(): Promise<{ printerId: string; kind: string; payload: number[] }[]> {
    const rows = await suite.db
      .select({ printerId: printJobs.printerId, kind: printJobs.kind, payload: printJobs.payload })
      .from(printJobs);
    return rows.map((row) => ({ ...row, payload: [...new Uint8Array(row.payload!)] }));
  }

  async function venueWithPrinters() {
    const venue = await setupVenue();
    await configureReceipt({});
    // No drawers, so a cash sale on these printers queues documents only.
    const [r1, r2, s1] = [
      await makePrinter(false),
      await makePrinter(false),
      await makePrinter(false),
    ];
    const app = new Hono();
    mountTillApi(app, apiDeps(venue.cfg), noopLog);
    mountDeviceApi(
      app,
      {
        db: suite.db,
        cfg: venue.cfg,
        secureCookies: false,
        pairingMode: createPairingMode(),
      },
      noopLog,
    );
    const signIn = (deviceCookie: string) => loginOnDevice(app, deviceCookie, venue.operatorId);
    return { ...venue, app, signIn, r1: r1!, r2: r2!, s1: s1! };
  }

  async function post(app: Hono, cookie: string, path: string): Promise<Response> {
    return app.request(path, { method: "POST", headers: { cookie } });
  }

  it("prints each device's receipt on its own receipt printer", async () => {
    const { cfg, each, app, signIn, r1, r2, s1 } = await venueWithPrinters();
    const a = await enrolPrintingDevice(cfg, {
      capabilities: [...CAPABILITY_FLAGS],
      receipt: [r1],
      slip: [s1],
    });
    const b = await enrolPrintingDevice(cfg, {
      capabilities: [...CAPABILITY_FLAGS],
      receipt: [r2],
      slip: [r2],
    });
    const onA = await signIn(a.cookie);
    const onB = await signIn(b.cookie);
    const id = await ringSale(app, onA, each.menuItemId);

    expect((await post(app, onA, `/api/sales/${id}/receipt`)).status).toBe(200);
    expect((await post(app, onB, `/api/sales/${id}/receipt`)).status).toBe(200);
    expect((await jobs()).map((job) => [job.printerId, job.kind])).toEqual([[r1, "document"]]);

    const onBSale = await ringSale(app, onB, each.menuItemId);
    expect((await post(app, onB, `/api/sales/${onBSale}/receipt`)).status).toBe(200);

    const printed = await jobs();
    expect(printed.map((job) => [job.printerId, job.kind])).toEqual([
      [r1, "document"],
      [r2, "document"],
    ]);
  });

  it("prints a requested payment slip on the device's payment slip printer, not its receipt printer", async () => {
    const { cfg, each, app, signIn, r1, s1 } = await venueWithPrinters();
    const a = await enrolPrintingDevice(cfg, {
      capabilities: [...CAPABILITY_FLAGS],
      receipt: [r1],
      slip: [s1],
    });
    const onA = await signIn(a.cookie);

    expect(await cashSaleAskingSlip(app, onA, each.menuItemId)).toMatchObject({ status: 200 });

    expect((await jobs()).map((job) => job.printerId)).toEqual([s1]);
  });

  it("reprints on the device's receipt printer", async () => {
    const { cfg, each, app, signIn, r1, s1 } = await venueWithPrinters();
    const a = await enrolPrintingDevice(cfg, {
      capabilities: [...CAPABILITY_FLAGS],
      receipt: [r1],
      slip: [s1],
    });
    const onA = await signIn(a.cookie);
    const id = await ringSale(app, onA, each.menuItemId);

    expect((await post(app, onA, `/api/sales/${id}/reprint`)).status).toBe(200);

    expect((await jobs()).map((job) => job.printerId)).toEqual([r1]);
  });

  it("prints the next payment slip on the printer the device switched to", async () => {
    const { cfg, each, app, signIn, r1, s1 } = await venueWithPrinters();
    const a = await enrolPrintingDevice(cfg, {
      capabilities: [...CAPABILITY_FLAGS],
      receipt: [r1],
      slip: [s1, r1],
    });
    const onA = await signIn(a.cookie);

    const switched = await app.request("/api/device/equipment", {
      method: "PUT",
      headers: { "content-type": "application/json", cookie: onA },
      body: JSON.stringify({ role: "payment_slip", selection: { id: r1 }, via: "list" }),
    });
    expect(switched.status).toBe(200);
    expect(await cashSaleAskingSlip(app, onA, each.menuItemId)).toMatchObject({ status: 200 });

    expect((await jobs()).map((job) => job.printerId)).toEqual([r1]);
  });

  it("opens no drawer on a cash sale when the device's drawer printer no longer has one, whatever its receipt printer has", async () => {
    const { cfg, each, app, signIn } = await venueWithPrinters();
    const detached = await makePrinter();
    const receipt = await makePrinter();
    const device = await enrolPrintingDevice(cfg, {
      capabilities: ["open-cash-drawer", "take-cash"],
      receipt: [receipt],
      slip: [],
      drawer: [detached],
    });
    await suite.db.update(printers).set({ hasCashDrawer: false }).where(eq(printers.id, detached));

    await ringSale(app, await signIn(device.cookie), each.menuItemId);

    expect(await jobs()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("opens a handheld's drawer on a cash sale when its profile allows the drawer", async () => {
    const { cfg, each, app, signIn, operatorId } = await venueWithPrinters();
    const drawer = await makePrinter();
    const handheld = await enrolPrintingDevice(cfg, {
      formFactor: "pos",
      capabilities: ["open-cash-drawer", "take-cash"],
      receipt: [drawer],
      slip: [],
      drawer: [drawer],
    });

    await ringSale(app, await signIn(handheld.cookie), each.menuItemId);

    expect((await jobs()).map((job) => [job.printerId, job.kind, job.payload])).toEqual([
      [drawer, "drawer", [...DRAWER_KICK]],
    ]);
    expect(
      (await drawerOpensFor()).map((row) => [row.reason, row.printerId, row.personId]),
    ).toEqual([["bill_payment", drawer, operatorId]]);
  });

  it("opens no drawer on a cash sale at a till whose profile does not allow the drawer", async () => {
    const { cfg, each, app, signIn } = await venueWithPrinters();
    const drawer = await makePrinter();
    const till = await enrolPrintingDevice(cfg, {
      capabilities: ["take-cash"],
      receipt: [drawer],
      slip: [],
      drawer: [drawer],
    });

    await ringSale(app, await signIn(till.cookie), each.menuItemId);

    expect(await jobs()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("opens the drawer by hand from a handheld whose profile allows it", async () => {
    const { cfg, app, signIn, operatorId, supervisorId } = await venueWithPrinters();
    const drawer = await makePrinter();
    const handheld = await enrolPrintingDevice(cfg, {
      formFactor: "pos",
      capabilities: ["open-cash-drawer"],
      receipt: [drawer],
      slip: [],
      drawer: [drawer],
    });

    const res = await app.request("/api/drawer/open", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await signIn(handheld.cookie) },
      body: JSON.stringify({ override: { personId: supervisorId, pin: "5555" } }),
    });

    expect(res.status).toBe(200);
    expect((await jobs()).map((job) => [job.printerId, job.kind])).toEqual([[drawer, "drawer"]]);
    expect(
      (await drawerOpensFor()).map((row) => [row.reason, row.printerId, row.personId]),
    ).toEqual([["manual", drawer, operatorId]]);
  });

  it("refuses the drawer by hand from a profile that does not allow it", async () => {
    const { cfg, app, signIn } = await venueWithPrinters();

    const drawer = await makePrinter();
    const handheld = await enrolPrintingDevice(cfg, {
      formFactor: "pos",
      capabilities: [],
      receipt: [drawer],
      slip: [],
      drawer: [drawer],
    });

    const res = await post(app, await signIn(handheld.cookie), "/api/drawer/open");

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: "device.forbidden_action", params: { action: "drawer_open" } },
    });
    expect(await jobs()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it("opens the drawer by hand on the device's drawer printer, not its receipt printer", async () => {
    const { cfg, app, signIn, supervisorId } = await venueWithPrinters();
    const receipt = await makePrinter();
    const drawer = await makePrinter();
    const device = await enrolPrintingDevice(cfg, {
      capabilities: ["open-cash-drawer"],
      receipt: [receipt],
      slip: [],
      drawer: [drawer],
    });

    const res = await app.request("/api/drawer/open", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await signIn(device.cookie) },
      body: JSON.stringify({ override: { personId: supervisorId, pin: "5555" } }),
    });

    expect(res.status).toBe(200);
    expect((await jobs()).map((job) => [job.printerId, job.kind, job.payload])).toEqual([
      [drawer, "drawer", [...DRAWER_KICK]],
    ]);
    expect((await drawerOpensFor()).map((row) => [row.reason, row.printerId])).toEqual([
      ["manual", drawer],
    ]);
  });

  it("refuses the drawer by hand from a device whose drawer resolves to none, naming the device, though its receipt printer has a drawer", async () => {
    const { cfg, app, signIn, supervisorId } = await venueWithPrinters();
    const device = await enrolPrintingDevice(cfg, {
      capabilities: ["open-cash-drawer"],
      receipt: [await makePrinter()],
      slip: [],
    });

    const res = await app.request("/api/drawer/open", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: await signIn(device.cookie) },
      body: JSON.stringify({ override: { personId: supervisorId, pin: "5555" } }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: { code: "drawer.no_printer", params: { deviceId: device.deviceId } },
    });
    expect(await jobs()).toEqual([]);
    expect(await drawerOpensFor()).toEqual([]);
  });
});

describe("explicit F1 receipt delivery enrollment", () => {
  async function issued(domicile = "Calle Fiscal 8, Madrid", withDepartment = false) {
    const { cfg, each, operatorId, supervisorId } = await setupVenue();
    const printerId = await makePrinter();
    await configureReceipt({ printerId });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, supervisorId);
    const orderId = randomUUID();
    const sale = await withTransaction(suite.db, async (tx) => {
      await tx.update(taxpayer).set({ taxpayerDomicile: domicile });
      const [department] = withDepartment
        ? await tx.select({ id: departments.id }).from(departments).limit(1)
        : [];
      const [series] = await tx
        .select()
        .from(invoiceSeries)
        .where(eq(invoiceSeries.purpose, "full"));
      const scope = await tx.execute<{ zone_id: string }>(
        sql`select id as zone_id from floor_zones  limit 1`,
      );
      await createOpenOrder(
        tx,
        { ...cfg, origin: jobOrigin("operator_script") },
        orderId,
        [{ menuItemId: each.menuItemId, quantity: "1" }],
        null,
        { zoneId: scope.rows[0]!.zone_id },
      );
      return recordSale(tx, backend, {
        operationDescription: "Venta en establecimiento",
        origin: jobOrigin("operator_script"),
        nodeId: cfg.nodeId,
        seriesId: brandSeriesId(series!.id),
        workingOrderId: brandWorkingOrderId(orderId),
        locale: LOCALE,
        invoiceLocales: [LOCALE],
        counterparty: { taxId: "12345678Z", legalName: "Cliente", countryCode: "ES" },
        recipientAddress: "Calle Cliente 9, Madrid",
        total: "1.50",
        lines: [
          {
            lineNo: 1,
            name: "Coffee",
            descriptions: { "es-ES": "Café" },
            quantity: "1",
            unitPrice: "1.50",
            vatRate: "21",
            lineTotal: "1.50",
          },
        ],
        clock,
        settlement: { kind: "deferred" },
        operatorId,
        ...(department === undefined
          ? {}
          : {
              receipt: {
                guestCount: null,
                departmentId: department.id,
                tradingName: "Deli",
                printsTradingName: false,
              },
            }),
      });
    });
    const post = (action: "receipt" | "reprint" | "receipt/retry") =>
      app.request(`/api/sales/${orderId}/${action}`, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: "{}",
      });
    const email = () =>
      withTransaction(suite.db, (tx) =>
        reserveInvoiceDelivery(tx, sale.saleId, {
          requestKey: randomUUID(),
          personId: operatorId,
          medium: "email",
          recipient: "synthetic@example.test",
        }),
      );
    return { cfg, printerId, sale, orderId, post, email, supervisorId };
  }

  it("answers 409 for an expired print payload on the till receipt retry", async () => {
    const { sale, post } = await issued();
    expect((await post("receipt")).status).toBe(200);
    const [delivery] = await suite.db
      .select()
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.saleId, sale.saleId));
    await withTransaction(suite.db, async (tx) => {
      await tx
        .update(invoiceDeliveries)
        .set({ status: "failed" })
        .where(eq(invoiceDeliveries.id, delivery!.id));
      await tx
        .update(printJobs)
        .set({ status: "failed", attempts: 5, payload: new Uint8Array(0) })
        .where(eq(printJobs.id, delivery!.printJobId!));
    });
    const response = await post("receipt/retry");
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: { code: "print_job.sale_payload_expired" },
    });
  });

  it("enrolls the explicit original once with the requesting staff member, preserving invoice and drawer", async () => {
    const { printerId, sale, post, supervisorId } = await issued();
    const invoices = await suite.db.select().from(sales);
    const fiscal = await suite.db.select().from(verifactuRecords);
    const responses = await Promise.all([post("receipt"), post("receipt")]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const jobs = await suite.db.select().from(printJobs);
    expect(jobs).toHaveLength(1);
    const [delivery] = await suite.db.select().from(invoiceDeliveries);
    expect(delivery).toMatchObject({
      saleId: sale.saleId,
      printJobId: jobs[0]!.id,
      requestKey: jobs[0]!.id,
      personId: supervisorId,
      medium: "receipt",
      designation: "original",
      status: "queued",
      generation: 1,
    });
    expect(jobs[0]).toMatchObject({
      saleId: sale.saleId,
      printerId,
      receiptCopy: false,
      kind: "document",
    });
    expect(decodeTicket(jobs[0]!.payload)).not.toContain("DUPLICADO");
    expect(await suite.db.select().from(sales)).toEqual(invoices);
    expect(await suite.db.select().from(verifactuRecords)).toEqual(fiscal);
    expect(await drawerOpensFor()).toEqual([]);
  });

  it.each(["queued", "sent"] as const)(
    "refuses an unmarked paper original after an email is %s without leaving a job",
    async (status) => {
      const { post, email } = await issued();
      const delivery = await email();
      if (status === "sent")
        await withTransaction(suite.db, async (tx) => {
          await startInvoiceEmail(tx, delivery.id);
          await settleInvoiceEmail(tx, delivery, 1, { status: "sent" }, new Date());
        });
      const res = await post("receipt");
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        error: {
          code:
            status === "queued" ? "invoice_delivery.active" : "invoice_delivery.receipt_invalid",
        },
      });
      expect(await suite.db.select().from(printJobs)).toEqual([]);
      expect(await suite.db.select().from(invoiceDeliveries)).toHaveLength(1);
    },
  );

  it("enrolls a marked paper copy after completed email with the requesting staff member", async () => {
    const { post, email, sale, supervisorId } = await issued();
    const original = await email();
    await withTransaction(suite.db, async (tx) => {
      await startInvoiceEmail(tx, original.id);
      await settleInvoiceEmail(tx, original, 1, { status: "sent" }, new Date());
    });
    expect((await post("reprint")).status).toBe(200);
    const [job] = await suite.db.select().from(printJobs);
    const deliveries = await suite.db.select().from(invoiceDeliveries);
    expect(deliveries).toHaveLength(2);
    expect(deliveries.find((row) => row.printJobId === job!.id)).toMatchObject({
      saleId: sale.saleId,
      personId: supervisorId,
      designation: "duplicate",
      medium: "receipt",
      status: "queued",
      generation: 2,
    });
    expect(job).toMatchObject({ receiptCopy: true, kind: "document" });
    expect(decodeTicket(job!.payload)).toContain("DUPLICADO");
    const second = await post("reprint");
    expect(second.status).toBe(409);
    expect(await second.json()).toMatchObject({ error: { code: "invoice_delivery.active" } });
    expect(await suite.db.select().from(printJobs)).toHaveLength(1);
  });

  it("refuses a marked copy while an email original is queued", async () => {
    const { post, email } = await issued();
    await email();
    const res = await post("reprint");
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "invoice_delivery.active" } });
    expect(await suite.db.select().from(printJobs)).toEqual([]);
  });

  it("enrolls a dashboard copy with its audit actor after completed email", async () => {
    const { cfg, printerId, email, sale, orderId, supervisorId } = await issued();
    const original = await email();
    await withTransaction(suite.db, async (tx) => {
      await startInvoiceEmail(tx, original.id);
      await settleInvoiceEmail(tx, original, 1, { status: "sent" }, new Date());
    });
    const { jobId } = await withTransaction(suite.db, (tx) =>
      reprintOrderReceipt(tx, { backend, tradingContext: cfg }, orderId, printerId, supervisorId),
    );
    const [delivery] = await suite.db
      .select()
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.printJobId, jobId));
    expect(delivery).toMatchObject({
      saleId: sale.saleId,
      personId: supervisorId,
      designation: "duplicate",
      medium: "receipt",
      status: "queued",
    });
    const [audit] = await suite.db.select().from(receiptReprints);
    expect(audit).toMatchObject({ saleId: sale.saleId, personId: supervisorId, printJobId: jobId });
  });

  it("rolls back a dashboard copy and its audit while the email original is active", async () => {
    const { cfg, printerId, email, orderId, supervisorId } = await issued();
    await email();
    await expect(
      withTransaction(suite.db, (tx) =>
        reprintOrderReceipt(tx, { backend, tradingContext: cfg }, orderId, printerId, supervisorId),
      ),
    ).rejects.toMatchObject({ code: "invoice_delivery.active" });
    expect(await suite.db.select().from(printJobs)).toEqual([]);
    expect(await suite.db.select().from(receiptReprints)).toEqual([]);
  });

  it("expires a silent A4 attempt before reserving the requested paper original", async () => {
    const { post, sale, supervisorId } = await issued();
    const original = await withTransaction(suite.db, (tx) =>
      claimA4ForTest(tx, sale.saleId, supervisorId, new Date(Date.now() - 61_000)),
    );
    expect((await post("receipt")).status).toBe(200);
    const deliveries = await suite.db.select().from(invoiceDeliveries);
    expect(deliveries).toHaveLength(2);
    expect(deliveries.find((row) => row.id === original.id)).toMatchObject({
      status: "unknown",
      failureCode: "timeout",
    });
    expect(deliveries.find((row) => row.medium === "receipt")).toMatchObject({
      saleId: sale.saleId,
      designation: "original",
      status: "queued",
      generation: 2,
    });
  });

  it("keeps an F2 explicit receipt outside invoice delivery tracking", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId);
    expect(
      (await app.request(`/api/sales/${orderId}/receipt`, { method: "POST", headers: { cookie } }))
        .status,
    ).toBe(200);
    expect(await suite.db.select().from(printJobs)).toHaveLength(1);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
  });

  it.each([
    ["as the screens save it", "Carrer de Mallorca 123, 08010 Barcelona"],
    ["province and all", "Carrer de Mallorca 123, 08010 Barcelona, Barcelona"],
  ])("prints a registered address that is the venue's, %s, once on paper", async (_, domicile) => {
    const { post } = await issued(domicile, true);
    await seedVenueSettings(suite.db, {
      addressLine1: "Carrer de Mallorca 123",
      addressLine2: null,
      postalCode: "08010",
      city: "Barcelona",
      province: "Barcelona",
    });
    for (const { id } of await suite.db.select({ id: departments.id }).from(departments))
      await seedDepartmentReceipt(suite.db, id, {
        operationDescription: "Venta en establecimiento",
        printAddress: true,
      });
    expect((await post("receipt")).status).toBe(200);
    const [job] = await suite.db.select({ payload: printJobs.payload }).from(printJobs);
    const text = decodeTicket(new Uint8Array(job!.payload!));
    expect(text).toContain("FACTURA");
    expect(text.match(/Carrer de Mallorca 123/gu)).toHaveLength(1);
    expect(text).toContain("08010 Barcelona");
    expect(text).not.toContain("Domicilio fiscal:");
  });

  it("refuses the explicit original and queues no delivery when there is no active printer", async () => {
    const { post } = await issued();
    await configureReceipt({ printerId: null });
    const res = await post("receipt");
    expect(res.status).toBe(409);
    expect((await res.json()) as { error: { code: string } }).toMatchObject({
      error: { code: "receipt.no_printer" },
    });
    expect(await suite.db.select().from(printJobs)).toEqual([]);
    expect(await suite.db.select().from(invoiceDeliveries)).toEqual([]);
  });
});

describe("receipt lines' VAT rates", () => {
  it("a reprinted simplified receipt's lines carry their filed VAT rates", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    const pan = await withTransaction(suite.db, async (tx) => {
      const [category] = await tx.select({ id: products.categoryId }).from(products);
      const product = await createProduct(tx, {
        categoryId: category!.id,
        name: "Pan",
        pricingUnit: "each",
        unitPrice: "2.20",
      });
      await tx.update(departments).set({ dining: "till_choice" });
      await setTakeawayVatRate(tx, each.id, "21.00");
      const item = await addProductToMenu(tx, {
        menuId: each.menuId,
        productId: product.id,
        grossPrice: "2.20",
      });
      await publishWorkingMenu(tx, each.menuId);
      return item;
    });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const workingOrderId = randomUUID();
    const res = await app.request(`/api/working-orders/${workingOrderId}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        dining: "takeaway",
        submissionId: workingOrderId,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "3.70",
        basket: {
          lines: [
            { menuItemId: each.menuItemId, quantity: "1" },
            { menuItemId: pan.id, quantity: "1" },
          ],
        },
      }),
    });
    expect(res.status).toBe(200);
    const { invoice: sold } = (await res.json()) as { invoice: TillSaleResult };
    const [sale] = await suite.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, workingOrderId));
    const reprinted = await withTransaction(suite.db, (tx) =>
      readSettledTicket(backend, tx, cfg, workingOrderId),
    );
    const transaction = await withTransaction(suite.db, (tx) =>
      readTransactionReceipt(backend, tx, cfg, sale!.id),
    );
    for (const ticket of [sold, reprinted, transaction]) {
      expect(ticket.vatBreakdown.map((band) => band.rate)).toEqual(["21.00", "10.00"]);
      expect(ticket.lines.map((line) => [line.gross, line.vatRate])).toEqual([
        ["1.50", "21.00"],
        ["2.20", "10.00"],
      ]);
    }
  });
});

describe("card details on the receipt", () => {
  async function cardSale(externalRef?: string) {
    const { cfg, each, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const workingOrderId = randomUUID();
    const res = await app.request(`/api/working-orders/${workingOrderId}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: workingOrderId,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "manual",
        externalRef,
        basket: { lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      }),
    });
    expect(res.status).toBe(200);
    const { invoice: sold } = (await res.json()) as { invoice: TillSaleResult };
    const [sale] = await suite.db
      .select({ id: sales.id })
      .from(sales)
      .where(eq(sales.workingOrderId, workingOrderId));
    const tickets = async () => [
      await withTransaction(suite.db, (tx) => readSettledTicket(backend, tx, cfg, workingOrderId)),
      await withTransaction(suite.db, (tx) => readTransactionReceipt(backend, tx, cfg, sale!.id)),
    ];
    return { app, cookie, saleId: sale!.id, sold, workingOrderId, tickets };
  }

  it("a connected-reader card payment's brand and last four reach the reprint", async () => {
    const { app, cookie, saleId, workingOrderId, tickets } = await cardSale();
    await liftPaymentGuard(suite.db, () =>
      suite.db.execute(
        sql`update payments set provider = 'sumup', card_scheme = 'VISA', card_last4 = '4034', card_entry_mode = 'contactless', card_auth_code = '354739' where working_order_id = ${workingOrderId}`,
      ),
    );
    for (const ticket of await tickets()) {
      expect(ticket.tender).toEqual({
        method: "card",
        charged: "1.50",
        tip: "0.00",
        reference: null,
        card: { scheme: "VISA", last4: "4034", entryMode: "contactless", authCode: "354739" },
      });
    }
    for (const path of [
      `/api/sales/${workingOrderId}?receiptPreview=1`,
      `/api/transactions/${saleId}/receipt`,
    ]) {
      const res = await app.request(path, { headers: { cookie } });
      expect(res.status).toBe(200);
      const preview = JSON.stringify(((await res.json()) as TillSaleResult).receiptPreview);
      expect(preview).toContain("Visa ****4034");
      expect(preview).toContain("354739");
    }
  });

  it("a card payment that was not captured names no card", async () => {
    const { workingOrderId, tickets } = await cardSale();
    await liftPaymentGuard(suite.db, () =>
      suite.db.execute(
        sql`update payments set provider = 'sumup', state = 'failed', settled_at = null, card_scheme = 'VISA', card_last4 = '4034', card_entry_mode = 'chip', card_auth_code = null where working_order_id = ${workingOrderId}`,
      ),
    );
    for (const ticket of await tickets()) expect(ticket.tender).not.toHaveProperty("card");
  });

  it("a card payment voided after capture still names the card it charged", async () => {
    const { workingOrderId, tickets } = await cardSale();
    await liftPaymentGuard(suite.db, () =>
      suite.db.execute(
        sql`update payments set provider = 'sumup', card_scheme = 'VISA', card_last4 = '4034', card_entry_mode = 'chip', card_auth_code = null where working_order_id = ${workingOrderId}`,
      ),
    );
    const [payment] = await suite.db
      .select({ paymentRef: payments.paymentRef })
      .from(payments)
      .where(eq(payments.workingOrderId, workingOrderId));
    await withTransaction(suite.db, (tx) =>
      recordVoid(tx, { provider: "sumup", paymentRef: payment!.paymentRef }),
    );
    for (const ticket of await tickets())
      expect(ticket.tender).toMatchObject({
        card: { scheme: "VISA", last4: "4034", entryMode: "chip", authCode: null },
      });
  });

  it("a card with no recorded entry mode is still named on the printed reprint, with no bracket", async () => {
    const { cfg, each, operatorId } = await setupVenue();
    await configureReceipt({ printerId: await makePrinter() });
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await login(app, cfg, operatorId);
    const orderId = await ringSale(app, cookie, each.menuItemId, "card");
    await liftPaymentGuard(suite.db, () =>
      suite.db.execute(
        sql`update payments set provider = 'sumup', card_scheme = 'VISA', card_last4 = '4034', card_entry_mode = null, card_auth_code = '354739' where working_order_id = ${orderId}`,
      ),
    );
    const reprint = await app.request(`/api/sales/${orderId}/reprint`, {
      method: "POST",
      headers: { cookie },
    });
    expect(reprint.status).toBe(200);
    const lines = decodeTicket(new Uint8Array((await printJobsFor()).at(-1)!.payload)).split("\n");
    const cardLine = lines.find((line) => line.includes("Visa ****4034"));
    expect(cardLine).toBeDefined();
    expect(cardLine).not.toContain("(");
    expect(lines.some((line) => line.includes("Autorización 354739"))).toBe(true);
  });

  it("a hand-keyed card with no card row prints no card", async () => {
    const { sold, tickets } = await cardSale("OP-77");
    for (const ticket of [sold, ...(await tickets())]) {
      expect(ticket.tender).toMatchObject({ method: "card", reference: "OP-77" });
      expect(ticket.tender).not.toHaveProperty("card");
    }
  });
});
