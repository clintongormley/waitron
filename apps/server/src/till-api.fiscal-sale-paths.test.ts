import { cancelBillOnTill, closeWithoutPayingPath } from "./testing/cancel-bill.js";
import { setTipsForTest } from "./testing/payment-settings.js";
import { seedDeviceProfiles, seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import type { TradingContext } from "./trading-context.js";
import { captureAlerts } from "@waitron/payments/test/capture-alerts.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { ownsEveryPayment } from "@waitron/payments/test/seed.js";
import { offerMenuThroughZone } from "@waitron/venue-service/testing/zone-menus.js";
import { offerProducts } from "./testing/zone-offers.js";
import { randomUUID } from "node:crypto";
import { openFilingCase } from "@waitron/fiscal-verifactu/src/filing-cases.js";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import {
  billPayments,
  devices,
  drawerOpens,
  orderAmendments,
  printJobs,
  saleLines,
  sales,
  withTransaction,
  workingOrderLines,
  workingOrders,
} from "@waitron/db";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import {
  assignMenuToVenue,
  createMenu,
  createCategory,
  addProductToMenu,
  createProduct,
  createExtraList,
  createOptionList,
  listAvailableProducts,
  readContentLanguages,
  setTakeawayVatRate,
  updateProduct,
  writeProductModifiers,
} from "@waitron/menu";
import type { AvailableProduct } from "@waitron/menu";
import { fromRegistroRow, VerifactuBackend, verifactuRecords } from "@waitron/fiscal-verifactu";
import { decodeRegistroRow } from "@waitron/fiscal-verifactu/src/registro-row.js";
import { buildCadena } from "@waitron/verifactu";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { BILL_CANCELLED_REASON } from "@waitron/adjustments";
import { hashPassword, hashPin, loginWithPin, readPersonAuthority } from "@waitron/identity";
import { permissionsForRole } from "@waitron/identity/src/permissions.js";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue } from "@waitron/provisioning";
import type { VenueResult } from "@waitron/provisioning";
import { nodeId as brandNodeId } from "@waitron/shared";
import {
  MANUAL_PROVIDER,
  payments,
  SimulatorPaymentProvider,
  cardReaders,
} from "@waitron/payments";
import { routingCells, departments } from "@waitron/venue-service";
import { createPrinter, type EscSetting } from "@waitron/printing";
import { CARD_PROVIDERS } from "@waitron/composition";
import { StripeTerminalProvider } from "@waitron/payments-stripe";
import type { StripeTerminalProviderOptions } from "@waitron/payments-stripe";
import type { CollectParams, PaymentResult } from "@waitron/payments";
import { FakeStripe } from "@waitron/payments-stripe/src/testing/fake-stripe.js";
import { loadKeyRing, putCredential } from "@waitron/credentials";
import { deploymentEnvironment } from "./config.js";
import type { Logger } from "./logger.js";
import { mountRequestId } from "./request-id.js";
import { ALL_MODULES } from "./modules.js";
import { mountTillApi } from "./till-api.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { OrderFlow } from "./testing/bill-payment-fixture.js";

import type { CardProviderPool } from "./card-provider-pool.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import type { TillSaleResult } from "./till-sale.js";
import { decodeTicket, opensDrawer } from "./testing/decode-ticket.js";
import { DRAWER_KICK, layOutSaleReceipt } from "./receipt-print.js";
import { readReceiptEmailDocument } from "./invoice-document.js";
import { pageRows } from "./testing/invoice-page-rows.js";
import { DEVICE_COOKIE } from "./device-session.js";
import { SESSION_COOKIE } from "./till-session.js";
import { createStation } from "./kitchen.js";
import { nifWithControlLetter } from "@waitron/fiscal-verifactu/src/testing/seed.js";
import { BASIC_ACTIONS } from "./testing/session-device.js";
import { observedPaymentBody } from "./testing/bill-payment-fixture.js";

// The bill payment and working-order routes driven over HTTP to a
// GENUINE chained fiscal record, including the lost-response pay retry that must replay the ticket
// and file no second record. Route logic that needs no real fiscal write lives in the
// hermetic `till-api.test.ts`, whose fiscal seat is an empty object.
const LOCALE = "es-ES";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  timeoutMs: 60_000,
});

let backend: FiscalBackend;
let clock: TrustedClock;

/** A no-op logger: the routes emit structured lines the hermetic suite already asserts; here only
 * the HTTP responses and the database matter. */
const noopLog: Logger = () => {};

/** The wall clock, reported as already confident and anchored. */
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
      throw new Error("till-api.fiscal-sale-paths.test: anchor() is not used by recordSale");
    },
    currentAnchor: () => null,
  };
}

let nifCounter = 0;
function nextNif(): string {
  nifCounter += 1;
  return nifWithControlLetter(60_000_000 + nifCounter);
}

function tillConfigFromVenue(venue: VenueResult): TradingContext {
  return {
    nodeId: brandNodeId(venue.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  };
}

/**
 * Stand up a fresh chained venue + registered SIF, seed a menu and a staff
 * person with a known PIN, and read back the sellable products — one unit product
 * (1.50 gross) and one kg product (24.90 €/kg).
 */
async function setupVenue(taxId: string = nextNif()): Promise<{
  cfg: TradingContext;
  menuId: string;
  available: (AvailableProduct & { menuItemId: string })[];
  operatorId: string;
}> {
  const venue = await applyVenue(
    planVenue(
      {
        country: "ES",
        taxId,
        legalName: "Deli Test SL",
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
          pinHash: hashPin("1234"),
          passwordHash: hashPassword("dashPass123"),
          email: "owner@example.test",
        },
      },
      ALL_MODULES,
    ),
    { db: suite.db, modules: ALL_MODULES },
  );

  const cfg = tillConfigFromVenue(venue);
  const [department] = await suite.db.select().from(departments);
  await seedDepartmentReceipt(suite.db, department!.id, {
    operationDescription: "Venta en establecimiento",
  });
  const { menuId, available, operatorId } = await withTransaction(suite.db, async (tx) => {
    const cat = await createMenu(tx, { name: "Delicatessen" });
    const foodCategory = await createCategory(tx, { name: "Comida" });
    const drinkCategory = await createCategory(tx, { name: "Bebidas" });
    const seededUnits = await tx.execute<{ id: string; seed_key: string }>(sql`
      select id, seed_key from units where seed_key = 'kg'`);
    const kgId = seededUnits.rows.find((unit) => unit.seed_key === "kg")!.id;
    const ham = await createProduct(tx, {
      categoryId: foodCategory.id,
      name: "Jamón cortado",
      unitId: kgId,
      unitPrice: "24.90",
    });
    const water = await createProduct(tx, {
      categoryId: drinkCategory.id,
      name: "Agua mineral",
      unitId: null, // Each (no unit).
      unitPrice: "1.50",
    });
    await assignMenuToVenue(tx, cat.id);
    const hamMenuItem = await addProductToMenu(tx, {
      menuId: cat.id,
      productId: ham.id,
      grossPrice: "24.90",
    });
    const waterMenuItem = await addProductToMenu(tx, {
      menuId: cat.id,
      productId: water.id,
      grossPrice: "1.50",
    });
    const counter = await tx.execute<{ zone_id: string }>(sql`
      select id as zone_id from floor_zones
      where is_counter_default`);
    await offerMenuThroughZone(tx, counter.rows[0]!.zone_id, cat.id, { makeDefault: true });
    await publishWorkingMenu(tx, cat.id);
    const defaultStation = sql`(select id from kitchen_stations
           where is_default)`;
    await tx.insert(routingCells).values([
      { categoryId: foodCategory.id, stationId: defaultStation },
      { categoryId: drinkCategory.id, stationId: defaultStation },
    ]);
    // A staff person with a KNOWN PIN ("5555"), so the login route can verify their credential and
    // the sale is attributed to them.
    const [person] = await seedPersons(tx, {
      displayName: "Cashier",
      pinHash: hashPin("5555"),
      role: "staff",
    });
    const menuItems = new Map([
      [ham.id, hamMenuItem.id],
      [water.id, waterMenuItem.id],
    ]);
    return {
      menuId: cat.id,
      available: (await listAvailableProducts(tx)).products.map((product) => ({
        ...product,
        menuItemId: menuItems.get(product.id)!,
      })),
      operatorId: person!.id,
    };
  });
  return { cfg, menuId, available, operatorId };
}

/** The till API's deps for a provisioned venue: the suite's one database handle, the real fiscal
 * backend + system clock the sale path files through, and `secureCookies:false` so the session
 * cookie rides the non-TLS `app.request`. */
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

/** The vault key ring the seeded `payments.*` credentials are sealed under (a fixed test key). */
const RING = loadKeyRing({
  WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 7).toString("base64"),
  WAITRON_CREDENTIALS_KEY_VERSION: "1",
});

/**
 * A fake `CardProviderPool` shaped like production's: one cached `StripeTerminalProvider` over
 * `FakeStripe` per provider id, and `get` takes no reader — the reader is a per-collect input
 * (`CollectParams.readerRef`). The caching is what lets the two-readers-one-provider case prove
 * the ref is not baked in.
 */
function fakePool(client: FakeStripe): CardProviderPool {
  const cache = new Map<string, StripeTerminalProvider>();
  return {
    get: (providerId) => {
      let provider = cache.get(providerId);
      if (provider === undefined) {
        provider = new StripeTerminalProvider({
          captureAlerts,
          client,
          db: suite.db,
          // No real waiting: FakeStripe resolves synchronously, so a poll never actually stalls.
          poll: { maxAttempts: 3, intervalMs: 0, sleep: () => Promise.resolve() },
        });
        cache.set(providerId, provider);
      }
      return Promise.resolve(provider);
    },
    evict: (providerId) => {
      cache.delete(providerId);
    },
  };
}

/** The composition list lets reader payments resolve the provider's credential purpose. */
function apiDepsWithPool(cfg: TradingContext, pool: CardProviderPool): TillApiDeps {
  return {
    admission: testTradingAdmission(),
    db: suite.db,
    backend,
    clock,
    cfg,
    secureCookies: false,
    venueLocale: cfg.locale,
    pool,
    providers: CARD_PROVIDERS,
  };
}

/** Seed an ACTIVE `card_readers` row (default provider `stripe`) and return its id + `providerRef`. */
async function seedReader(
  opts: { provider?: string; providerRef?: string; name?: string } = {},
): Promise<{ id: string; providerRef: string }> {
  const providerRef = opts.providerRef ?? `reader_${randomUUID()}`;
  const [r] = await suite.db
    .insert(cardReaders)
    .values({
      provider: opts.provider ?? "stripe",
      providerRef,
      name: opts.name ?? "Front counter",
    })
    .returning({ id: cardReaders.id });
  return { id: r!.id, providerRef };
}

async function setChosenReader(deviceId: string, readerId: string): Promise<void> {
  await suite.db.execute(sql`
    update devices set card_reader_id = ${readerId} where id = ${deviceId}`);
  await holdReader(deviceId, readerId);
}

async function holdReader(deviceId: string, readerId: string): Promise<void> {
  await suite.db
    .update(cardReaders)
    .set({ heldByDeviceId: deviceId })
    .where(eq(cardReaders.id, readerId));
}

/** Seal the `payments.stripe` credential so the provider counts as CONNECTED (the pay
 * path's pre-check reads only its presence). */
async function connectStripe(): Promise<void> {
  await withTransaction(suite.db, (tx) =>
    putCredential(tx, RING, {
      personId: null,
      purpose: "payments.stripe",
      value: {
        secretKey: "sk_test_x",
        webhookSecret: "whsec_x",
        successUrl: "https://example.test/ok",
        cancelUrl: "https://example.test/no",
      },
    }),
  );
}

/** The `deviceId` embedded in a `waitron_device=<id>.<token>` cookie. */
function deviceIdOf(cookie: string): string {
  return cookie.split("=")[1]!.split(".")[0]!;
}

function payFreshBasket(
  app: Hono,
  cookie: string,
  billId: string,
  lines: unknown[],
  fields: Record<string, unknown>,
  requestId?: string,
) {
  return app.request(`/api/working-orders/${billId}/payments`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie,
      ...(requestId === undefined ? {} : { "x-request-id": requestId }),
    },
    body: JSON.stringify({
      dining: "eat_in",
      submissionId: billId,
      kind: "share",
      shareOf: 1,
      basket: { lines },
      ...fields,
    }),
  });
}

async function paySavedBill(
  app: Hono,
  cookie: string,
  billId: string,
  applied: string,
  payment: { method: "cash"; tendered: string } | { method: "card"; entry: "manual" },
  outsideCard?: { externalProvider?: unknown; externalMachine?: unknown },
) {
  const path = `/api/working-orders/${billId}/payments`;
  return app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", cookie },
    body: JSON.stringify(
      await observedPaymentBody(suite.db, path, {
        submissionId: billId,
        kind: "share",
        shareOf: 1,
        applied,
        tip: "0.00",
        ...payment,
        ...outsideCard,
      }),
    ),
  });
}

function payFreshBasketOnReader(
  app: Hono,
  cookie: string,
  billId: string,
  menuItemId: string,
  options: { readerId?: string; simulationOutcome?: "captured" } = {},
) {
  return payFreshBasket(app, cookie, billId, [{ menuItemId, quantity: "1" }], {
    method: "card",
    entry: "reader",
    ...options,
  });
}

async function readerIdOnPayment(workingOrderId: string): Promise<string | null> {
  const rows = await suite.db.execute<{ reader_id: string | null }>(sql`
    select reader_id from payments where working_order_id = ${workingOrderId}`);
  return rows.rows[0]?.reader_id ?? null;
}

/**
 * Enrol a `till` device and return its `waitron_device=<id>.<token>` cookie. Its default profile
 * takes cash; reader-payment cases pass a profile declaring `integrated-card-payment`.
 */
let tillDeviceCounter = 0;
async function enrolTillCookie(
  cfg: TradingContext,
  deviceProfileId: string | null = null,
): Promise<string> {
  tillDeviceCounter += 1;
  const profileId = deviceProfileId ?? (await seedProfileFF("pos", ["take-cash"]));
  const dev = await enrolDeviceForTest(suite.db, cfg, {
    name: `Counter till ${tillDeviceCounter}`,
    profileId,
  });
  return `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`;
}

/** Log the operator (PIN "5555") in on `deviceCookie`'s device and return the Set-Cookie session
 *  cookie. The login is device-gated, so without one it enrols a throwaway `till` device. */
async function loginSession(
  app: Hono,
  cfg: TradingContext,
  operatorId: string,
  deviceCookie?: string,
): Promise<string> {
  deviceCookie ??= await enrolTillCookie(cfg);
  const login = await app.request("/api/session", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: deviceCookie },
    body: JSON.stringify({ personId: operatorId, pin: "5555" }),
  });
  expect(login.status).toBe(200);
  return `${login.headers.get("set-cookie")!.split(";")[0]!}; ${deviceCookie}`;
}

/** Create a till profile with the reader, drawer and cash capabilities needed by payment tests. */
async function createTillProfile(): Promise<string> {
  // Through the table definition, not raw SQL: `device_profiles.id` is a `$defaultFn` generator,
  // which a raw insert never runs.
  const [prof] = await seedDeviceProfiles(suite.db, {
    name: "Counter till",
    formFactor: "pos",
    capabilities: [...BASIC_ACTIONS, "integrated-card-payment", "open-cash-drawer", "take-cash"],
  });
  return prof!.id;
}

/** Seed a `device_profiles` row of a given form factor; the counter keeps its unique `name` fresh. */
let profileCounter = 0;
async function seedProfileFF(
  formFactor: "pos" | "kds",
  capabilities: string[] = [],
): Promise<string> {
  profileCounter += 1;
  const [prof] = await seedDeviceProfiles(suite.db, {
    name: `Profile ${formFactor} ${profileCounter}`,
    formFactor,
    capabilities: [...BASIC_ACTIONS, ...capabilities],
  });
  return prof!.id;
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

describe("POST /api/session (PIN login body handling)", () => {
  it("an empty (unparseable) request body is a clean 401 pin.invalid, never a 500", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    // An empty POST body is invalid JSON: a bare `c.req.json()` throws a SyntaxError that escapes to
    // the error boundary as `server.internal` (500). Reading it through `readJsonBody` coerces it to
    // `{}`, so the route's own `personId` validation refuses it with `pin.invalid` (401) — the
    // same code+status a well-formed-but-unknown id gets — instead of a 500.
    const res = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "",
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "pin.invalid" } });
  });
});

describe("the fiscal sale path over HTTP", () => {
  it("returns 404 for the retired reader payment writer", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    const response = await app.request("/api/pay", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({ id: randomUUID(), dining: "eat_in", lines: [] }),
    });
    expect(response.status).toBe(404);
    expect(await response.text()).toBe("404 Not Found");
  });

  it("returns 404 for the retired sale writer", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginSession(app, cfg, operatorId);
    const answer = await app.request("/api/sales", { method: "POST", headers: { cookie } });
    expect(answer.status).toBe(404);
  });

  it("returns 404 for the retired working-order collect writer", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    const id = randomUUID();
    const answer = await app.request(`/api/working-orders/${id}/collect`, {
      method: "POST",
      headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ expectedEdit: null, tender: { method: "cash", amount: "5.00" } }),
    });
    expect(answer.status).toBe(404);
  });

  it.each(["voucher", "deferred", "other"])(
    "refuses the unsupported %s payment method before saving a basket",
    async (method) => {
      const { cfg, available, operatorId } = await setupVenue();
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
      const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
      const each = available.find((item) => item.pricingUnit === "each")!;
      const id = randomUUID();
      const response = await payFreshBasket(
        app,
        cookie,
        id,
        [{ menuItemId: each.menuItemId, quantity: "1" }],
        { method },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "management.request_invalid", params: { field: "method" } },
      });
      expect(await suite.db.select().from(workingOrders).where(eq(workingOrders.id, id))).toEqual(
        [],
      );
      expect(await suite.db.select().from(verifactuRecords)).toEqual([]);
    },
  );

  it("refuses a non-UUID bill address before saving a basket", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    const each = available.find((item) => item.pricingUnit === "each")!;
    const id = "not-a-uuid";
    const response = await payFreshBasket(
      app,
      cookie,
      id,
      [{ menuItemId: each.menuItemId, quantity: "1" }],
      { method: "cash", tendered: "5.00" },
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({
      error: { code: "working_order.not_found", params: { workingOrderId: id } },
    });
    expect(await suite.db.select().from(workingOrders)).toEqual([]);
    expect(await suite.db.select().from(verifactuRecords)).toEqual([]);
  });

  it("answers 400 course.not_found for a course only the body names", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((product) => product.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolTillCookie(cfg);
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    const courseId = randomUUID();

    const id = randomUUID();
    const res = await app.request(`/api/working-orders/${id}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "1.50",
        basket: { lines: [{ menuItemId: each.menuItemId, quantity: "1", courseId }] },
      }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      error: { code: "course.not_found", params: { courseId } },
    });
    expect(await suite.db.select().from(verifactuRecords)).toHaveLength(0);
  });
  it("manual tip validates at the bill payments HTTP boundary", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolTillCookie(
      cfg,
      await seedProfileFF("pos", ["hand-keyed-card-payment"]),
    );
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    const id = randomUUID();
    const url = `/api/working-orders/${id}/payments`;
    for (const addedTip of [null, -1, "-0.30", "bad", "0.001", ["0.30"]]) {
      const answer = await app.request(url, {
        method: "POST",
        headers: { cookie: `${cookie}; ${deviceCookie}`, "content-type": "application/json" },
        body: JSON.stringify({
          submissionId: id,
          kind: "share",
          shareOf: 1,
          method: "card",
          entry: "manual",
          addedTip,
          basket: { lines: [] },
        }),
      });
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "addedTip" } },
      });
    }
  });

  it("returns the active conflict refusal for new cash while replaying the original ticket", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolTillCookie(cfg);
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    const id = randomUUID();
    const pay = (workingOrderId: string) =>
      app.request(`/api/working-orders/${workingOrderId}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
        body: JSON.stringify({
          dining: "eat_in",
          submissionId: workingOrderId,
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "1.50",
          basket: { lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
        }),
      });
    const original = await pay(id);
    expect(original.status).toBe(200);
    const { invoice: ticket } = await original.json();
    const [record] = await suite.db.select().from(verifactuRecords);
    await withTransaction(suite.db, (tx) =>
      openFilingCase(tx, {
        registroId: record!.id,
        cause: "fiscal.duplicado_anulado",
        evidence: { codigo: 3000, mensaje: "Invoice identity conflict", csv: null },
        now: clock.now().instant,
      }),
    );
    const refused = await pay(randomUUID());
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: {
        code: "sif.allocation_invalid",
        params: { reason: "conflict_requires_administrator" },
      },
    });
    const replay = await pay(id);
    expect(replay.status).toBe(200);
    expect((await replay.json()).invoice).toEqual(ticket);
    expect(await suite.db.select().from(verifactuRecords)).toEqual([record]);
  });

  it("saves and pays a fresh cash basket in one request and replays its invoice", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!; // 1.50

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    const deviceCookie = await enrolTillCookie(cfg);
    // 1. Log in through the HTTP surface and capture the session cookie the route sets.
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    expect(cookie).toMatch(/waitron_till_session=/);

    // 2. Ring a sale with that cookie: 2 × 1.50 = 3.00 total, 5.00 tendered → 2.00 change.
    const id = randomUUID();
    const pay = () =>
      app.request(`/api/working-orders/${id}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          submissionId: id,
          dining: "eat_in",
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "5.00",
          basket: { lines: [{ menuItemId: each.menuItemId, quantity: "2" }] },
        }),
      });
    const saleRes = await pay();

    expect(saleRes.status).toBe(200);
    // The sale route neither opens nor rotates the session, so it emits NO Set-Cookie — the cookie
    // the login set is the one that stays in force.
    expect(saleRes.headers.get("set-cookie")).toBeNull();

    // 3. The ticket payload the till prints.
    const { outcome, invoice: ticket } = await saleRes.json();
    expect(outcome).toBe("received");
    expect(ticket.invoiceNumber).toMatch(/^A\/\d+$/);
    expect(ticket.total).toBe("3.00");
    expect(ticket.tender).toEqual({ method: "cash", change: "2.00" });
    expect(ticket.vatBreakdown).toEqual([{ rate: "10.00", base: "2.73", tax: "0.27" }]);
    expect(ticket.issuedAt).toMatch(/^\d{4}-\d\d-\d\dT/); // ISO-8601 instant
    // VerifactuBackend always sets a verification URL, so the QR is a non-empty string.
    expect(typeof ticket.qr).toBe("string");
    expect(ticket.qr.length).toBeGreaterThan(0);

    const retry = await pay();
    expect(retry.status).toBe(200);
    expect((await retry.json()).invoice).toMatchObject({
      invoiceNumber: ticket.invoiceNumber,
      tender: ticket.tender,
      qr: ticket.qr,
    });

    // 4. A GENUINE chained fiscal record exists for this node — one, hashed.
    const fiscalRecords = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(verifactuRecords);
    });
    expect(fiscalRecords.length).toBe(1);
    expect(fiscalRecords[0]!.nodeId).toBe(cfg.nodeId);
    expect(fiscalRecords[0]!.huella).toMatch(/^[0-9A-F]{64}$/);

    // 5. The sale is attributed to the logged-in operator — the whole point of the session guard.
    const saleRows = await withTransaction(suite.db, async (tx) => {
      return tx.select({ operatorId: sales.operatorId }).from(sales);
    });
    expect(saleRows).toEqual([{ operatorId }]);
  });

  // The operator's whole server-side journey — log in, read the menu, ring a MIXED-rate basket built
  // from it — held to the legal ticket standard (findings §14) and an intact hash chain across two
  // sales.
  it("walks the full journey: login → menu → mixed-rate sale → legal ticket + an intact fiscal chain", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    await withTransaction(suite.db, async (tx) => {
      await tx.update(departments).set({ dining: "till_choice" });
      await setTakeawayVatRate(tx, available.find((p) => p.pricingUnit === "each")!.id, "21.00");
    });

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    const deviceCookie = await enrolTillCookie(cfg);
    // 1. Log in through the HTTP surface and capture the session cookie.
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    expect(cookie).toMatch(/waitron_till_session=/);

    // 2. The operator sees the default zone's menu offers. The sale lines are built from those offers,
    // exactly as the real till does (it never invents menu-item ids).
    const productsRes = await app.request("/api/default-service-zone/offers", {
      headers: { cookie },
    });
    expect(productsRes.status).toBe(200);
    const { offers } = (await productsRes.json()) as {
      offers: {
        id: string;
        unit: {
          name: Record<string, string>;
          precision: number;
          hardwareUnit: "kg" | "g" | "mg" | null;
        };
        name: string;
      }[];
    };
    const products = offers.map((offer) => ({ ...offer, menuItemId: offer.id }));
    // The two seeded, sellable products come back — taken away, the weighed one at 10% and the
    // each one at 21% — so the basket below genuinely mixes VAT rates.
    expect(products.map((p) => p.name).sort()).toEqual(["Agua mineral", "Jamón cortado"]);
    const ham = products.find((p) => p.unit.hardwareUnit === "kg")!;
    const water = products.find((p) => p.unit.hardwareUnit === null)!;

    function pay(lines: { menuItemId: string; quantity: string }[]) {
      return app.request(`/api/working-orders/${randomUUID()}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
        body: JSON.stringify({
          submissionId: randomUUID(),
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered: "10.00",
          dining: "takeaway",
          basket: { lines },
        }),
      });
    }
    const invalidQuantity = await pay([{ menuItemId: ham.menuItemId, quantity: "0.2001" }]);
    expect(invalidQuantity.status).toBe(400);
    expect(await invalidQuantity.json()).toMatchObject({
      error: { code: "quantity.invalid", params: { reason: "precision" } },
    });

    // 3. Ring a MIXED basket: 0.200 kg ham (4.98 gross @10%) + 2 × water (3.00 gross @21%) = 7.98,
    // tendered 10.00 → 2.02 change. Two rate groups, so the vatBreakdown must carry a per-rate base
    // for each (findings §14: the base imponible split per rate is mandatory once rates mix).
    const lines = [
      { menuItemId: ham.menuItemId, quantity: "0.200" },
      { menuItemId: water.menuItemId, quantity: "2" },
    ];
    const saleRes = await pay(lines);
    expect(saleRes.status).toBe(200);

    // 4. Every legally-required ticket field (findings §14).
    const { invoice: ticket } = await saleRes.json();
    expect(ticket.invoiceNumber).toMatch(/^A\/\d+$/); // número + serie
    expect(ticket.issuedAt).toMatch(/^\d{4}-\d\d-\d\dT/); // fecha de expedición, ISO-8601…
    expect(Number.isNaN(Date.parse(ticket.issuedAt))).toBe(false); // …and a real instant
    expect(ticket.total).toBe("7.98"); // contraprestación total
    // base imponible per rate — ≥2 rate groups, asserted order-independently.
    expect(ticket.vatBreakdown).toHaveLength(2);
    expect(ticket.vatBreakdown).toEqual(
      expect.arrayContaining([
        { rate: "10.00", base: "4.53", tax: "0.45" },
        { rate: "21.00", base: "2.48", tax: "0.52" },
      ]),
    );
    expect(ticket.tender).toEqual({ method: "cash", change: "2.02" }); // operational efectivo/cambio line
    // The QR is the AEAT verification URL — required on every RRSIF invoice, so a non-empty string.
    expect(typeof ticket.qr).toBe("string");
    expect(ticket.qr.length).toBeGreaterThan(0);
    // Read through the table definition, not a raw `select`: `unit_name` is a `json` column over
    // text (`saleLines.unitName`), and a raw read hands back the stored JSON TEXT. `quantity` counts
    // whole thousandths, so the weighed 0.200 kg line holds 200.
    const snapshottedLine = await suite.db
      .select({
        quantity: sql<string>`cast(${saleLines.quantity} as text)`,
        unit_name: saleLines.unitName,
        unit_precision: saleLines.unitPrecision,
      })
      .from(saleLines)
      .where(sql`${saleLines.quantity} = 200`);
    expect(snapshottedLine).toEqual([
      {
        quantity: "200",
        unit_name: { es: "kg" },
        unit_precision: 3,
      },
    ]);

    // 5. Ring a SECOND identical mixed sale so the chain has a predecessor to link to. Same cookie,
    // same app — invoice A/2.
    const secondRes = await pay(lines);
    expect(secondRes.status).toBe(200);

    // 6. Two chained fiscal records: the first opens the chain (`primerRegistro`, no predecessor
    // pointer), and the second increments `secuencia` and carries the first's huella as
    // `anteriorHuella`.
    const fiscalRecords = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia);
    });
    expect(fiscalRecords).toHaveLength(2);

    const [first, second] = fiscalRecords;
    expect(first!.nodeId).toBe(cfg.nodeId);
    expect(first!.secuencia).toBe(1);
    expect(first!.primerRegistro).toBe(true);
    expect(first!.anteriorHuella).toBeNull();
    expect(first!.huella).toMatch(/^[0-9A-F]{64}$/);
    expect(second!.nodeId).toBe(cfg.nodeId);
    expect(second!.secuencia).toBe(2); // the per-node sequence increments
    expect(second!.primerRegistro).toBe(false);
    expect(second!.huella).toMatch(/^[0-9A-F]{64}$/);
    // …and the chain links: the second's predecessor pointer IS the first's actual huella.
    expect(second!.anteriorHuella).toBe(first!.huella);
    expect(second!.anteriorNumSerieFactura).toBe("A/1");
  });
});

describe("sale-time device from the authenticated session", () => {
  it("refuses payment from a session whose device has been revoked — 401 device.unauthorized, filing nothing", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    const deviceCookie = await enrolTillCookie(cfg);
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await suite.db.execute(
      sql`update devices set active = 0 where id = ${deviceIdOf(deviceCookie)}`,
    );

    const res = await payFreshBasket(
      app,
      cookie,
      randomUUID(),
      [{ menuItemId: each.menuItemId, quantity: "2" }],
      { method: "cash", tendered: "5.00" },
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "device.unauthorized" } });
    // Refused before the fiscal write — the unrecoverable record is never touched (CLAUDE.md §5).
    const fiscalRecords = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(verifactuRecords);
    });
    expect(fiscalRecords).toHaveLength(0);
  });

  it("refuses a cash sale on a kitchen display even with a session written there", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    // A `kds_station` device's profile carries no `take-cash`. Provisioning already seeds "Cocina".
    const station = await withTransaction(suite.db, async (tx) => {
      return createStation(tx, { name: "Pass", isDefault: false });
    });
    const profileId = await seedProfileFF("kds");
    const dev = await enrolDeviceForTest(suite.db, cfg, {
      name: "Pass screen",
      profileId,
      stationId: station.id,
    });
    const deviceCookie = `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`;
    const session = await withTransaction(suite.db, (tx) =>
      loginWithPin(tx, { deviceId: dev.deviceId, personId: operatorId, pin: "5555" }),
    );
    const cookie = `${SESSION_COOKIE}=${session.token}`;

    const id = randomUUID();
    const res = await app.request(`/api/working-orders/${id}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "cash",
        tendered: "5.00",
        basket: { lines: [{ menuItemId: each.menuItemId, quantity: "2" }] },
      }),
    });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: { code: "session.required" } });
    const fiscalRecords = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(verifactuRecords);
    });
    expect(fiscalRecords).toHaveLength(0);
  });
});

describe("/api/working-orders → pay (park & retrieve, idempotent over HTTP)", () => {
  it("saves the edited parked basket with payment and replays the filed invoice", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!; // 1.50

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    // 1. Log in and capture the session cookie.
    const deviceCookie = await enrolTillCookie(cfg);
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);

    // 2. Park an order (client-minted id, its own idempotency key) with 1 × 1.50.
    const workingOrderId = randomUUID();
    const parkRes = await app.request("/api/working-orders", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        dining: "eat_in",
        id: workingOrderId,
        lines: [{ menuItemId: each.menuItemId, quantity: "1" }],
        label: "Mesa 3",
      }),
    });
    expect(parkRes.status).toBe(200);
    expect(await parkRes.json()).toEqual({
      id: workingOrderId,
      orderNumber: 1,
      serviceMode: "prepay",
    });

    // 3. Retrieve it — the held list carries it, and GET /:id rebuilds its basket inputs.
    const list = await app.request("/api/working-orders", { headers: { cookie } });
    expect(((await list.json()) as { id: string }[]).map((o) => o.id)).toContain(workingOrderId);
    const got = await app.request(`/api/working-orders/${workingOrderId}`, { headers: { cookie } });
    expect(got.status).toBe(200);
    const held = await got.json();
    expect(held).toMatchObject({ id: workingOrderId, orderNumber: 1, label: "Mesa 3" });
    const [line] = await suite.db
      .select()
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, workingOrderId));

    // The edited basket doubles the quantity before collecting the cash.
    const pay = (tendered = "5.00", quantity = "2", submissionId = workingOrderId) =>
      app.request(`/api/working-orders/${workingOrderId}/payments`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          submissionId,
          dining: "eat_in",
          kind: "share",
          shareOf: 1,
          method: "cash",
          tendered,
          basket: {
            label: held.label,
            revision: held.revision,
            lines: [{ menuItemId: each.menuItemId, quantity, workingOrderLineId: line!.id }],
          },
        }),
      });
    const declined = await pay("2.00");
    expect(declined.status).toBe(400);
    expect(await declined.json()).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "tendered" } },
    });
    const storedLines = () =>
      suite.db
        .select({ id: workingOrderLines.id, quantity: workingOrderLines.quantity })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, workingOrderId));
    expect(await storedLines()).toEqual([{ id: line!.id, quantity: 1000 }]);
    expect(await suite.db.select().from(verifactuRecords)).toHaveLength(0);

    const paid = await pay();
    expect(paid.status).toBe(200);
    const { invoice: ticket } = await paid.json();
    expect(ticket.invoiceNumber).toMatch(/^A\/\d+$/);
    expect(ticket.total).toBe("3.00");
    expect(ticket.tender).toEqual({ method: "cash", change: "2.00" });
    expect(ticket.qr.length).toBeGreaterThan(0); // a genuine first filing carries the AEAT QR

    // 5. Exactly ONE chained fiscal record; the working order is now `settled` and the sale is filed
    //    under its id and attributed to the logged-in operator.
    const after = await withTransaction(suite.db, async (tx) => {
      return {
        fiscalRecords: await tx.select().from(verifactuRecords),
        wo: await tx
          .select({ status: workingOrders.status })
          .from(workingOrders)
          .where(eq(workingOrders.id, workingOrderId)),
        saleRows: await tx
          .select({ workingOrderId: sales.workingOrderId, operatorId: sales.operatorId })
          .from(sales),
      };
    });
    expect(after.fiscalRecords).toHaveLength(1);
    expect(after.wo).toEqual([{ status: "settled" }]);
    expect(after.saleRows).toEqual([{ workingOrderId, operatorId }]);

    // 6. REPLAY: the till lost the response and re-sends the identical pay. It must REPLAY the ticket
    //    (same invoice number, same total) and file NO second chained record — the crux of park &
    //    retrieve: invoice numbers are never reused, so a double filing is unrepairable.
    const replay = await pay();
    expect(replay.status).toBe(200);
    const { invoice: replayTicket } = await replay.json();
    expect(replayTicket.invoiceNumber).toBe(ticket.invoiceNumber);
    expect(replayTicket.total).toBe("3.00");
    // A retry describes the same filed invoice and cash payment without dispensing change again.
    expect(replayTicket.qr).toBe(ticket.qr);
    expect(replayTicket.qr.length).toBeGreaterThan(0);
    expect(replayTicket.vatBreakdown).toEqual(ticket.vatBreakdown);
    expect(replayTicket.tender).toEqual({ method: "cash", change: "2.00" });

    const paidLines = await storedLines();
    const staleEdit = await pay("5.00", "3", randomUUID());
    expect(staleEdit.status).toBe(409);
    expect(await staleEdit.json()).toMatchObject({ error: { code: "working_order.not_open" } });
    expect(await storedLines()).toEqual(paidLines);

    // Still exactly ONE record — the replay filed nothing.
    const stillOne = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(verifactuRecords);
    });
    expect(stillOne).toHaveLength(1);
    expect(stillOne.map((row) => row.huella)).toEqual(after.fiscalRecords.map((row) => row.huella));
  });
});

describe("paying a parked pay-first order sends its dishes to the kitchen", () => {
  it.each(["cash", "card"] as const)(
    "a %s payment sends its dish once, and a replay sends nothing more",
    async (method) => {
      const { cfg, available, operatorId } = await setupVenue(); // default mode: prepay
      const each = available.find((p) => p.pricingUnit === "each")!;
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const deviceCookie = await enrolTillCookie(cfg);
      const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
      const kitchenItems = async (id: string) =>
        (
          await suite.db.execute<{ items: number; fired: number }>(
            sql`select count(*) as items, count(fired_at) as fired from ticket_items
                where working_order_line_id in (select id from working_order_lines where working_order_id = ${id})`,
          )
        ).rows[0];
      // The kitchen's items stand for one cohort's portions 1 and 2, each on its own dish line.
      const kitchenPortions = async (id: string) => {
        const rows = (
          await suite.db.execute<{ line: string; cohort: string; ordinal: number }>(
            sql`select ti.working_order_line_id as line, p.cohort_id as cohort, p.cohort_ordinal as ordinal
                from ticket_items ti
                join working_order_lines p on p.id = ti.working_order_line_id
                where p.working_order_id = ${id} and p.cohort_id is not null
                order by p.cohort_ordinal`,
          )
        ).rows;
        return {
          lines: new Set(rows.map((row) => row.line)).size,
          cohorts: new Set(rows.map((row) => row.cohort)).size,
          ordinals: rows.map((row) => row.ordinal),
        };
      };

      const workingOrderId = randomUUID();
      const filed = () =>
        withTransaction(suite.db, async (tx) => ({
          fiscalRecords: await tx.select().from(verifactuRecords),
          wo: await tx
            .select({ status: workingOrders.status })
            .from(workingOrders)
            .where(eq(workingOrders.id, workingOrderId)),
        }));
      const park = await app.request("/api/working-orders", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          dining: "eat_in",
          id: workingOrderId,
          lines: [{ menuItemId: each.menuItemId, quantity: "2" }],
          label: "Mesa 3",
        }),
      });
      expect(park.status).toBe(200);
      expect(await kitchenItems(workingOrderId)).toEqual({ items: 0, fired: 0 });

      const path = `/api/working-orders/${workingOrderId}/payments`;
      const pay = async () =>
        app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
          body: JSON.stringify(
            await observedPaymentBody(suite.db, path, {
              submissionId: workingOrderId,
              dining: "eat_in",
              kind: "share",
              shareOf: 1,
              method,
              applied: "3.00",
              tip: "0.00",
              ...(method === "cash" ? { tendered: "5.00" } : { entry: "manual" }),
            }),
          ),
        });
      expect((await pay()).status).toBe(200);
      expect(await kitchenItems(workingOrderId)).toEqual({ items: 2, fired: 2 });
      expect(await kitchenPortions(workingOrderId)).toEqual({
        lines: 2,
        cohorts: 1,
        ordinals: [1, 2],
      });
      const afterPay = await filed();
      expect(afterPay.fiscalRecords).toHaveLength(1);
      expect(afterPay.wo).toEqual([{ status: "settled" }]);

      expect((await pay()).status).toBe(200);
      expect(await kitchenItems(workingOrderId)).toEqual({ items: 2, fired: 2 });
      expect(await kitchenPortions(workingOrderId)).toEqual({
        lines: 2,
        cohorts: 1,
        ordinals: [1, 2],
      });
      const afterReplay = await filed();
      expect(afterReplay.fiscalRecords).toHaveLength(1);
      expect(afterReplay.wo).toEqual([{ status: "settled" }]);
    },
  );
});

describe("reader payments over HTTP", () => {
  it("answers 400 course.not_found for a course only the body names", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((product) => product.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);
    const courseId = randomUUID();

    const response = await payFreshBasket(
      app,
      `${cookie}; ${deviceCookie}`,
      randomUUID(),
      [{ menuItemId: each.menuItemId, quantity: "1", courseId }],
      { method: "card", entry: "reader" },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "course.not_found", params: { courseId } },
    });
  });
  it.each([
    { tip: undefined, tipsEnabled: true, charged: 150, recordedTip: 0 },
    { tip: "0", tipsEnabled: true, charged: 150, recordedTip: 0 },
    { tip: "0.3", tipsEnabled: true, charged: 180, recordedTip: 30 },
    { tip: "0.30", tipsEnabled: false, charged: 150, recordedTip: 0 },
  ])(
    "accepts tip $tip with tipsEnabled $tipsEnabled and records the charged amount",
    async ({ tip, tipsEnabled, charged, recordedTip }) => {
      const { cfg, available, operatorId } = await setupVenue();
      await setTipsForTest(suite.db, tipsEnabled);
      const each = available.find((product) => product.pricingUnit === "each")!;
      const client = new FakeStripe();
      const app = new Hono();
      mountTillApi(app, apiDepsWithPool(cfg, fakePool(client)), noopLog);
      const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
      const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
      await connectStripe();
      const reader = await seedReader();
      await setChosenReader(deviceIdOf(deviceCookie), reader.id);
      const id = randomUUID();

      const response = await payFreshBasket(
        app,
        `${cookie}; ${deviceCookie}`,
        id,
        [{ menuItemId: each.menuItemId, quantity: "1" }],
        { method: "card", entry: "reader", addedTip: tip },
      );

      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({
        outcome: "received",
        invoice: { total: "1.50" },
      });
      expect(suite.db.all(sql`select amount from payments where working_order_id = ${id}`)).toEqual(
        [{ amount: charged }],
      );
      expect(
        suite.db.all(
          sql`select t.amount, t.tip_amount from tenders t join sales s on s.id = t.sale_id where s.working_order_id = ${id}`,
        ),
      ).toEqual([{ amount: charged, tip_amount: recordedTip }]);
    },
  );

  it.each(
    [null, "-5.00", "-0.50", "0.001", "05.50", 1, [], {}, "", "1000000000000.00"].flatMap((tip) => [
      { tip, tipsEnabled: true },
      { tip, tipsEnabled: false },
    ]),
  )(
    "refuses invalid tip $tip with tipsEnabled $tipsEnabled before creating a payment or asking the reader",
    async ({ tip, tipsEnabled }) => {
      const { cfg, available, operatorId } = await setupVenue();
      await setTipsForTest(suite.db, tipsEnabled);
      const each = available.find((product) => product.pricingUnit === "each")!;
      const client = new FakeStripe();
      const app = new Hono();
      mountTillApi(app, apiDepsWithPool(cfg, fakePool(client)), noopLog);
      const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
      const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
      await connectStripe();
      const reader = await seedReader();
      await setChosenReader(deviceIdOf(deviceCookie), reader.id);
      const id = randomUUID();

      const response = await payFreshBasket(
        app,
        `${cookie}; ${deviceCookie}`,
        id,
        [{ menuItemId: each.menuItemId, quantity: "1" }],
        { method: "card", entry: "reader", addedTip: tip },
      );

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "addedTip" } },
      });
      expect(client.lastCreateIntent).toBeUndefined();
      expect(suite.db.all(sql`select id from payments where working_order_id = ${id}`)).toEqual([]);
      expect(suite.db.all(sql`select id from working_orders where id = ${id}`)).toEqual([]);
      expect(suite.db.all(sql`select id from sales where working_order_id = ${id}`)).toEqual([]);
    },
  );

  it("routes to the device's chosen reader, captures, and STAMPS payments.reader_id", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!; // 1.50
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    const workingOrderId = randomUUID();
    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      each.menuItemId,
    );

    expect(payRes.status).toBe(200);
    const outcome = (await payRes.json()) as { outcome: string; invoice?: { total: string } };
    expect(outcome.outcome).toBe("received");
    expect(outcome.invoice?.total).toBe("1.50");
    // The payment records the reader it settled on — the chosen one.
    expect(await readerIdOnPayment(workingOrderId)).toBe(reader.id);
  });

  it("records the card payment and its sale under the device that paid", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    const workingOrderId = randomUUID();
    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      each.menuItemId,
    );

    expect(payRes.status).toBe(200);
    const expected = [{ source: "device", device_id: deviceIdOf(deviceCookie) }];
    for (const table of ["payments", "sales"]) {
      expect(
        suite.db.all(
          sql`select source, device_id from ${sql.raw(table)} where working_order_id = ${workingOrderId}`,
        ),
      ).toEqual(expected);
    }
  });

  it("a request readerId OVERRIDES the device's chosen reader, and stamps that reader", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const dflt = await seedReader({ name: "Default" });
    const other = await seedReader({ name: "Other" });
    await setChosenReader(deviceIdOf(deviceCookie), dflt.id);
    await holdReader(deviceIdOf(deviceCookie), other.id);

    const workingOrderId = randomUUID();
    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      each.menuItemId,
      { readerId: other.id },
    );

    expect(payRes.status).toBe(200);
    expect((await payRes.json()).outcome).toBe("received");
    // The OVERRIDE reader was charged and stamped, not the chosen one.
    expect(await readerIdOnPayment(workingOrderId)).toBe(other.id);
  });

  it("two active readers on ONE provider: two sales route each to its OWN providerRef (not the first)", async () => {
    // The reader ref is a per-collect input, so one cached provider must drive each sale's own
    // reader. `FakeStripe` records the reader id each collect drove, in order.
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const client = new FakeStripe();
    const app = new Hono();
    // One pool, one FakeStripe: the pay path calls `pool.get("stripe")` for BOTH sales and must get
    // the SAME cached provider, so the only thing distinguishing the two collects is `readerRef`.
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(client)), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const readerA = await seedReader({ name: "Reader A" });
    const readerB = await seedReader({ name: "Reader B" });
    await holdReader(deviceIdOf(deviceCookie), readerA.id);
    await holdReader(deviceIdOf(deviceCookie), readerB.id);

    const pay = async (readerId: string): Promise<void> => {
      const res = await payFreshBasketOnReader(
        app,
        `${cookie}; ${deviceCookie}`,
        randomUUID(),
        each.menuItemId,
        { readerId },
      );
      expect(res.status).toBe(200);
      expect((await res.json()).outcome).toBe("received");
    };

    await pay(readerA.id);
    await pay(readerB.id);

    // Each sale drove ITS reader's vendor ref — not readerA's twice (the bug's signature).
    expect(client.processedReaders).toEqual([readerA.providerRef, readerB.providerRef]);
  });

  it("a resolvePending sweep tick BEFORE the first sale does not break the subsequent sale (no 500)", async () => {
    // The boot sweep fetches each provider through `pool.get` and runs `resolvePending`; the pay path
    // then gets the SAME cached instance, which the sweep must leave usable.
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const pool = fakePool(new FakeStripe());
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, pool), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    // The sweep tick: fetch the provider (no reader) and resolve pending — exactly what
    // `connectedCardProviderSweep` does. This caches the provider; it must NOT poison it.
    const swept = await pool.get("stripe");
    await swept.resolvePending(new Date(), await ownsEveryPayment(suite.db));

    const workingOrderId = randomUUID();
    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      each.menuItemId,
    );

    expect(payRes.status).toBe(200); // not a 500
    expect((await payRes.json()).outcome).toBe("received");
    expect(await readerIdOnPayment(workingOrderId)).toBe(reader.id);
  });

  it("a device with no chosen reader, no profile default and no request readerId is reader.not_found", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    // No chosen reader and no `readerId` in the body → nothing resolves.

    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      randomUUID(),
      each.menuItemId,
    );

    expect(payRes.status).toBe(404);
    expect(await payRes.json()).toMatchObject({ error: { code: "reader.not_found" } });
  });

  it("a reader whose provider has NO sealed credential is reader.provider_disconnected (not a decline)", async () => {
    // The provider is NOT connected (no `connectStripe`).
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    const reader = await seedReader(); // active reader, but provider not connected
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      randomUUID(),
      each.menuItemId,
    );

    expect(payRes.status).toBe(409);
    expect(await payRes.json()).toMatchObject({
      error: { code: "reader.provider_disconnected" },
    });
  });

  it("returns 200 { outcome: 'declined' } on a decline — NOT a 4xx, and files nothing", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const client = new FakeStripe();
    client.declineNext();
    const app = new Hono();
    const log = vi.fn<Logger>();
    mountRequestId(app, noopLog, () => 0);
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(client)), log);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    const workingOrderId = randomUUID();
    const payRes = await payFreshBasket(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      [{ menuItemId: each.menuItemId, quantity: "1" }],
      { method: "card", entry: "reader" },
      "reader-decline",
    );

    expect(payRes.status).toBe(200);
    expect(await payRes.json()).toMatchObject({
      outcome: "declined",
      payment: { state: "failed" },
    });
    expect(log).toHaveBeenCalledWith("warn", "payment.collection_failed", {
      orderId: workingOrderId,
      outcome: "declined",
      requestId: "reader-decline",
    });

    const after = await withTransaction(suite.db, async (tx) => {
      return {
        fiscalRecords: await tx.select().from(verifactuRecords),
        wo: await tx
          .select({ status: workingOrders.status })
          .from(workingOrders)
          .where(eq(workingOrders.id, workingOrderId)),
      };
    });
    expect(after.fiscalRecords).toHaveLength(0);
    expect(after.wo).toEqual([{ status: "open" }]);
  });

  it("reserves the fresh basket's reader payment and records it under this box's node id", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    const workingOrderId = randomUUID();
    const payRes = await app.request(`/api/working-orders/${workingOrderId}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: workingOrderId,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "reader",
        basket: { lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      }),
    });

    expect(payRes.status).toBe(200);
    const result = await payRes.json();
    expect(result).toMatchObject({ outcome: "received", invoice: { total: "1.50" } });
    expect(
      suite.db.all(
        sql`select node_id, bill_payment_id from payments where working_order_id = ${workingOrderId}`,
      ),
    ).toEqual([{ node_id: cfg.nodeId, bill_payment_id: result.payment.id }]);
  });

  it("records a hand-keyed card sale's payment under this box's node id", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);

    const id = randomUUID();
    const res = await app.request(`/api/working-orders/${id}/payments`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` },
      body: JSON.stringify({
        dining: "eat_in",
        submissionId: id,
        kind: "share",
        shareOf: 1,
        method: "card",
        entry: "manual",
        basket: { lines: [{ menuItemId: each.menuItemId, quantity: "1" }] },
      }),
    });

    expect(res.status).toBe(200);
    expect(suite.db.all(sql`select node_id from payments where provider = 'manual'`)).toEqual([
      { node_id: cfg.nodeId },
    ]);
  });

  it("demo/prepare drives the local simulator and stamps NO reader", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    // The demo/prepare shape: `deps.cardProvider` is the local simulator (no pool, no reader row).
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: suite.db,
        backend,
        clock,
        cfg,
        secureCookies: false,
        venueLocale: cfg.locale,
        cardProvider: new SimulatorPaymentProvider(suite.db),
      },
      noopLog,
    );
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);

    const workingOrderId = randomUUID();
    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      each.menuItemId,
      { simulationOutcome: "captured" },
    );

    expect(payRes.status).toBe(200);
    expect((await payRes.json()).outcome).toBe("received");
    // A practice sale touches no real reader, so `payments.reader_id` stays NULL.
    expect(await readerIdOnPayment(workingOrderId)).toBeNull();
  });

  it("still 400s an empty walk-up basket — a genuine fault, mapped through run, not a payment outcome", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);
    const payRes = await payFreshBasket(app, `${cookie}; ${deviceCookie}`, randomUUID(), [], {
      method: "card",
      entry: "reader",
    });

    expect(payRes.status).toBe(400);
    expect(await payRes.json()).toMatchObject({ error: { code: "sale.empty_basket" } });
  });
});

/** A Stripe terminal provider that runs `beforeCollect` once the route has made its checks and
 * called `collect`, and before the real `collect` writes its `attempting` row. */
class StripeProviderWithHook extends StripeTerminalProvider {
  constructor(
    opts: StripeTerminalProviderOptions,
    private readonly beforeCollect: () => Promise<void>,
  ) {
    super(opts);
  }

  override async collect(params: CollectParams): Promise<PaymentResult> {
    await this.beforeCollect();
    return super.collect(params);
  }
}

function poolWithHook(client: FakeStripe, beforeCollect: () => Promise<void>): CardProviderPool {
  const provider = new StripeProviderWithHook(
    {
      captureAlerts,
      client,
      db: suite.db,
      poll: { maxAttempts: 3, intervalMs: 0, sleep: () => Promise.resolve() },
    },
    beforeCollect,
  );
  return { get: () => Promise.resolve(provider), evict: () => {} };
}

describe("a reader bill payment when the device changes profile while the payment is starting", () => {
  async function payWhile(
    beforeCollect: (deviceId: string) => Promise<void>,
  ): Promise<{ res: Response; workingOrderId: string; client: FakeStripe }> {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const client = new FakeStripe();
    let deviceId = "";
    const app = new Hono();
    mountTillApi(
      app,
      apiDepsWithPool(
        cfg,
        poolWithHook(client, () => beforeCollect(deviceId)),
      ),
      noopLog,
    );
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    deviceId = deviceIdOf(deviceCookie);
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const reader = await seedReader();
    await setChosenReader(deviceId, reader.id);
    const workingOrderId = randomUUID();
    const res = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      each.menuItemId,
    );
    return { res, workingOrderId, client };
  }

  async function moveDevice(deviceId: string): Promise<void> {
    const movedTo = await seedProfileFF("pos", ["integrated-card-payment"]);
    await suite.db
      .update(devices)
      .set({ deviceProfileId: movedTo })
      .where(eq(devices.id, deviceId));
  }

  it("refuses device.profile_changed, charges nothing and releases the order, when the switch lands before the attempt is written", async () => {
    const { res, workingOrderId, client } = await payWhile(moveDevice);

    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ error: { code: "device.profile_changed" } });
    expect(client.lastCreateIntent).toBeUndefined();
    expect(
      suite.db.all(sql`select id from payments where working_order_id = ${workingOrderId}`),
    ).toEqual([]);
    const [payment] = await suite.db
      .select({ state: billPayments.state })
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, workingOrderId));
    expect(payment).toEqual({ state: "failed" });
  });

  it("charges the card when the device stays on its profile", async () => {
    const { res, workingOrderId } = await payWhile(() => Promise.resolve());

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ outcome: "received" });
    expect(
      suite.db.all(sql`select state from payments where working_order_id = ${workingOrderId}`),
    ).toEqual([{ state: "captured" }]);
  });
});

// GET /api/till: the provider of the reader the device pays on, mapped to the till's union, and the
// `activeReaders` list the reader picker reads.
describe("GET /api/till (per-device card provider, over HTTP)", () => {
  it("maps the device's chosen reader's provider to the till union and lists active readers", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const reader = await seedReader(); // provider "stripe"
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    const res = await app.request("/api/till", { headers: { cookie: deviceCookie } });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      cardProvider: string;
      defaultReaderId: string;
      activeReaders: { id: string; name: string; provider: string }[];
    };
    // "stripe" → "stripe_terminal" (the till's closed union), never the raw seat id.
    expect(body.cardProvider).toBe("stripe_terminal");
    // `cardProvider` names only the provider TYPE, so the reader is named by id.
    expect(body.defaultReaderId).toBe(reader.id);
    expect(body.activeReaders).toEqual([
      {
        id: reader.id,
        name: "Front counter",
        provider: "stripe_terminal",
        printsOwnSlipAutomatically: false,
      },
    ]);
  });

  it("a device with no chosen reader and no profile default gets cardProvider 'none'", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());

    const res = await app.request("/api/till", { headers: { cookie: deviceCookie } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cardProvider).toBe("none");
    expect(body.defaultReaderId).toBeUndefined();
  });

  it("a demo/prepare till surfaces the simulator regardless of any reader", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission: testTradingAdmission(),
        db: suite.db,
        backend,
        clock,
        cfg,
        secureCookies: false,
        venueLocale: cfg.locale,
        cardProvider: new SimulatorPaymentProvider(suite.db),
      },
      noopLog,
    );
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    const res = await app.request("/api/till", { headers: { cookie: deviceCookie } });
    expect(res.status).toBe(200);
    const body = await res.json();
    // Practice mode wins over any configured reader.
    expect(body.cardProvider).toBe("simulator");
    // The real reader's id stays hidden too — there is no reader behind the local simulator.
    expect(body.defaultReaderId).toBeUndefined();
  });
});

// Drive place, prep, advance and collect through the same venue.
// In ticket_then_pay mode, collect files the sale through the real fiscal backend.
describe("place → station queue → per-line advance → collect, over HTTP", () => {
  it("Mode T: place files no fiscal doc; the prep queue tracks it; collect files the sale at collect", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const modeCfg: TradingContext = { ...cfg };
    const each = available.find((p) => p.pricingUnit === "each")!; // 1.50

    const app = new Hono();
    mountTillApi(app, apiDeps(modeCfg), noopLog);

    // 1. Log in.
    const deviceCookie = await enrolTillCookie(cfg);
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);

    // 2. Park then PLACE: 2 × 1.50 = 3.00. Mode T files NO fiscal doc at placing.
    const workingOrderId = randomUUID();
    const park = await app.request("/api/working-orders", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        dining: "eat_in",
        id: workingOrderId,
        lines: [{ menuItemId: each.menuItemId, quantity: "2" }],
        label: "Mesa 9",
      }),
    });
    expect(park.status).toBe(200);
    const placed = await app.request(`/api/working-orders/${workingOrderId}/place`, {
      method: "POST",
      headers: { cookie: `${cookie}; ${deviceCookie}` },
    });
    expect(placed.status).toBe(200);
    expect(await placed.json()).toEqual({ id: workingOrderId, status: "placed" });

    const noSaleYet = await withTransaction(suite.db, async (tx) => {
      return tx.select({ id: sales.id }).from(sales);
    });
    expect(noSaleYet).toEqual([]); // Mode T: nothing filed at placing

    // 3. The per-station kitchen queue shows the fired line `queued` — placing fires the order's lines
    //    to the kitchen (`placeOrder` → `fireLines`), routed to the venue's DEFAULT station
    //    (provisioning seeds one). The display picker reads its stations, then that station's queue,
    //    grouped by order.
    const stations = (await (
      await app.request("/api/stations", { headers: { cookie } })
    ).json()) as { id: string; isDefault: boolean }[];
    const defaultStation = stations.find((s) => s.isDefault)!;
    const queueUrl = `/api/stations/${defaultStation.id}/queue`;
    const queue1 = await app.request(queueUrl, { headers: { cookie } });
    expect(queue1.status).toBe(200);
    const groups1 = ((await queue1.json()) as { items: unknown }).items as {
      orderId: string;
      orderNumber: number;
      label: string | null;
      queuedAt: string;
      status: string;
      thresholds: {
        warmAfterMinutes: number;
        overdueAfterMinutes: number;
        forgottenAfterMinutes: number;
      };
      items: {
        id: string;
        workingOrderLineId: string;
        state: string;
        name: string;
        quantity: string;
        course: { id: string; name: string; displayOrder: number } | null;
        firedAt: string | null;
        queuedAt: string;
        band: string;
      }[];
    }[];
    const queuedWater = {
      id: expect.any(String),
      allergy: null,
      workingOrderLineId: expect.any(String),
      state: "queued",
      // The kitchen name, falling back to the staff name because this product carries none.
      name: "Agua mineral",
      quantity: "1.000",
      unitName: { es: "ud" },
      unitPrecision: 0,
      soldInEach: true,
      // No course, so the item fires immediately: a null course is treated as earliest.
      course: null,
      phase: "waiting",
      requestedAt: expect.any(String),
      firedAt: expect.any(String),
      readyAt: null,
      passControlled: false,
      note: null,
      // No extras picked on this line → an empty modifier sub-item list, and no options list
      // answered → an empty frozen-answer list.
      modifiers: [],
      optionSnapshots: [],
      // Just fired — nowhere near the default station's 5-minute warm threshold.
      queuedAt: expect.any(String),
      band: "fresh",
      // This dish's own allergens are unreviewed, so the profile is empty and flagged pending.
      asServed: { allergens: {}, pending: true },
      // No override, so the diet reads "unknown": an unreviewed plate asserts no positive claim.
      asServedDiet: { vegan: "unknown", vegetarian: "unknown", contains: [] },
    };
    expect(groups1).toEqual([
      {
        bumpMode: "line",
        kitchenNote: null,
        dining: "eat_in",
        orderId: workingOrderId,
        orderNumber: expect.any(Number),
        label: "Mesa 9",
        queuedAt: expect.any(String),
        // A fired-at-PLACING order (Modes I/T) is on the queue as `placed`; the station queue offers
        // Collect on a settled order alone. This one is paid by the fiscal
        // `POST /api/working-orders/:id/payments` below.
        status: "placed",
        // Kitchen timing alerts: the venue's DEFAULT station carries the schema's
        // default thresholds — provisioning never overrides them.
        thresholds: { warmAfterMinutes: 5, overdueAfterMinutes: 10, forgottenAfterMinutes: 15 },
        items: [queuedWater, queuedWater],
      },
    ]);

    // 4. Advance each ticket item over HTTP, per line: queued → preparing → ready.
    const itemIds = groups1[0]!.items.map((item) => item.id);
    expect(new Set(groups1[0]!.items.map((item) => item.workingOrderLineId)).size).toBe(2);
    for (const itemId of itemIds) {
      for (const to of ["preparing", "ready"]) {
        const advance = await app.request(`/api/ticket-items/${itemId}/advance`, {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({ to, stationId: defaultStation.id }),
        });
        expect(advance.status).toBe(200);
      }
    }
    // A `ready` line stays on the queue until its order is handed over.
    const groupsReady = (
      (await (await app.request(queueUrl, { headers: { cookie } })).json()) as { items: unknown }
    ).items as {
      orderId: string;
      items: { state: string }[];
    }[];
    expect(
      groupsReady.find((g) => g.orderId === workingOrderId)!.items.map((item) => item.state),
    ).toEqual(["ready", "ready"]);

    // 5. COLLECT: Mode T files `recordSale` IMMEDIATE here, placed → settled — the genuine chained
    // fiscal write this suite exists to prove.
    const collect = await paySavedBill(app, `${cookie}; ${deviceCookie}`, workingOrderId, "3.00", {
      method: "cash",
      tendered: "5.00",
    });
    expect(collect.status).toBe(200);
    const { invoice: ticket } = await collect.json();
    expect(ticket.invoiceNumber).toMatch(/^A\/\d+$/);
    expect(ticket.total).toBe("3.00");
    expect(ticket.tender).toEqual({ method: "cash", change: "2.00" });
    expect(ticket.qr.length).toBeGreaterThan(0); // a genuine fresh filing carries the AEAT QR

    const after = await withTransaction(suite.db, async (tx) => {
      return {
        wo: await tx
          .select({ status: workingOrders.status })
          .from(workingOrders)
          .where(eq(workingOrders.id, workingOrderId)),
        fiscalRecords: await tx.select().from(verifactuRecords),
      };
    });
    expect(after.wo).toEqual([{ status: "settled" }]);
    expect(after.fiscalRecords).toHaveLength(1); // exactly one chained record, filed at collect

    // 6. Collect records the payment, not the handover, so the paid order stays on the station's
    //    display.
    const queueAfterCollect = await app.request(queueUrl, { headers: { cookie } });
    const groupsAfterCollect = ((await queueAfterCollect.json()) as { items: unknown }).items as {
      orderId: string;
      status: string;
    }[];
    expect(groupsAfterCollect.map(({ orderId, status }) => ({ orderId, status }))).toEqual([
      { orderId: workingOrderId, status: "settled" },
    ]);
  });
});

// rejects a second fire, while still refusing an unpaid order before any write.
describe("Mode P sends preparation with payment", () => {
  it("finds a prepay sale already queued at its station", async () => {
    const { cfg, available, operatorId } = await setupVenue(); // default mode: prepay
    const each = available.find((p) => p.pricingUnit === "each")!;

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    const deviceCookie = await enrolTillCookie(cfg);

    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);

    // A Mode-P walk-up settles immediately (open → settled) — no
    // `place` step at all, since Mode P never places.
    const workingOrderId = randomUUID();
    const sale = await payFreshBasket(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      [{ menuItemId: each.menuItemId, quantity: "1" }],
      { method: "cash", tendered: "5.00" },
    );
    expect(sale.status).toBe(200);

    // It appears on that station's kitchen queue, queued.
    const stations = (await (
      await app.request("/api/stations", { headers: { cookie } })
    ).json()) as { id: string; isDefault: boolean }[];
    const defaultStation = stations.find((s) => s.isDefault)!;
    const queue = await app.request(`/api/stations/${defaultStation.id}/queue`, {
      headers: { cookie },
    });
    expect(((await queue.json()) as { items: unknown }).items).toEqual([
      expect.objectContaining({
        orderId: workingOrderId,
        items: [expect.objectContaining({ state: "queued" })],
      }),
    ]);
  });
});

// The Mode-P counter handover. A settled walk-up fired to the kitchen and walked to `ready` is handed
// over via POST /api/orders/:id/collect — the NON-FISCAL marker that stamps `collected_at` and drops
// the order off the station display. It needs a genuine fiscal settle, which the hermetic suite's
// stub backend cannot make.
describe("POST /api/orders/:id/collect — Mode P's counter handover", () => {
  it("hands over a fired, ready order: 200, collected_at stamped, off the station queue; a still-OPEN order is refused working_order.not_settled", async () => {
    const { cfg, available, operatorId } = await setupVenue(); // default mode: prepay
    const each = available.find((p) => p.pricingUnit === "each")!;

    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const deviceCookie = await enrolTillCookie(cfg);
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);

    // Walk-up settle and preparation fire happen in one transaction.
    const workingOrderId = randomUUID();
    await payFreshBasket(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      [{ menuItemId: each.menuItemId, quantity: "1" }],
      { method: "cash", tendered: "5.00" },
    );
    const stations = (await (
      await app.request("/api/stations", { headers: { cookie } })
    ).json()) as { id: string; isDefault: boolean }[];
    const station = stations.find((s) => s.isDefault)!;
    const queueUrl = `/api/stations/${station.id}/queue`;

    // The group carries the order's `status` — the till reads COLLECTABLE off it (settled = Mode-P pickup).
    const queued = (
      (await (await app.request(queueUrl, { headers: { cookie } })).json()) as { items: unknown }
    ).items as {
      orderId: string;
      status: string;
      items: { id: string }[];
    }[];
    expect(queued[0]!.status).toBe("settled");
    const itemId = queued[0]!.items[0]!.id;

    // Walk it queued → preparing → ready over the per-line advance route. A ready-but-uncollected order
    // STAYS on the queue.
    for (const to of ["preparing", "ready"] as const) {
      const bump = await app.request(`/api/ticket-items/${itemId}/advance`, {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ to, stationId: station.id }),
      });
      expect(bump.status).toBe(200);
    }
    const readyQueue = (
      (await (await app.request(queueUrl, { headers: { cookie } })).json()) as { items: unknown }
    ).items as {
      orderId: string;
    }[];
    expect(readyQueue.map((g) => g.orderId)).toEqual([workingOrderId]);

    // Hand it over — the non-fiscal collect route (an empty body; it needs only the id).
    const collect = await app.request(`/api/orders/${workingOrderId}/collect`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({}),
    });
    expect(collect.status).toBe(200);

    // collected_at is stamped (direct witness) AND the order is GONE from the station queue.
    const [wo] = await withTransaction(suite.db, async (tx) => {
      return tx
        .select({
          // `.mapWith(Boolean)` because `sql<boolean>` is a TypeScript cast and not a read mapping:
          // without it this expression arrives as the number 1, which `toEqual` separates from
          // `true`.
          collected: sql`collected_at is not null`.mapWith(Boolean),
          status: workingOrders.status,
        })
        .from(workingOrders)
        .where(eq(workingOrders.id, workingOrderId));
    });
    expect(wo).toEqual({ collected: true, status: "settled" }); // fiscal state untouched; only the marker moved
    const afterCollect = await app.request(queueUrl, { headers: { cookie } });
    expect(((await afterCollect.json()) as { items: unknown }).items).toEqual([]);

    // A still-OPEN (parked, unpaid) order is refused — not settled, so there is no handover to mark.
    const openId = randomUUID();
    await app.request("/api/working-orders", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        dining: "eat_in",
        id: openId,
        lines: [{ menuItemId: each.menuItemId, quantity: "1" }],
      }),
    });
    const refused = await app.request(`/api/orders/${openId}/collect`, {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({}),
    });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: { code: "working_order.not_settled", params: { workingOrderId: openId } },
    });
  });
});

describe("handheld sales and device capability gates", () => {
  /** Enrol a handheld device and return its `waitron_device=<id>.<token>` cookie. Its default
   * profile takes cash and nothing else. */
  async function enrolHandheldCookie(
    cfg: TradingContext,
    capabilities: string[] = ["take-cash"],
  ): Promise<string> {
    const profileId = await seedProfileFF("pos", capabilities);
    const dev = await enrolDeviceForTest(suite.db, cfg, {
      name: `Waiter phone ${randomUUID()}`,
      profileId,
    });
    return `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`;
  }

  async function loginOperator(
    app: Hono,
    cfg: TradingContext,
    operatorId: string,
    deviceCookie?: string,
  ): Promise<string> {
    const loginDeviceCookie = deviceCookie ?? (await enrolTillCookie(cfg));
    const login = await app.request("/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: loginDeviceCookie },
      body: JSON.stringify({ personId: operatorId, pin: "5555" }),
    });
    expect(login.status).toBe(200);
    return `${login.headers.get("set-cookie")!.split(";")[0]!}; ${loginDeviceCookie}`;
  }

  it.each(["receipt", "reprint"])(
    "requires device proof and print-receipt of the session's device for handheld %s requests",
    async (action) => {
      const { cfg, available, operatorId } = await setupVenue();
      const each = available.find((p) => p.pricingUnit === "each")!;
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const blockedDevice = await enrolHandheldCookie(cfg);
      const allowedDevice = await enrolHandheldCookie(cfg, ["print-receipt"]);
      const blockedSession = await loginOperator(app, cfg, operatorId, blockedDevice);
      const allowedSession = await loginOperator(app, cfg, operatorId, allowedDevice);
      const workingOrderId = randomUUID();
      const sale = await payFreshBasket(
        app,
        blockedSession,
        workingOrderId,
        [{ menuItemId: each.menuItemId, quantity: "2" }],
        { method: "cash", tendered: "5.00" },
      );
      expect(sale.status).toBe(200);
      const route = `/api/sales/${workingOrderId}/${action}`;
      const refused = await app.request(route, {
        method: "POST",
        headers: { cookie: `${blockedSession}; ${blockedDevice}` },
      });
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ error: { code: "device.forbidden_action" } });
      // The handheld has no receipt printer, so a receipt past the gates is refused for that alone.
      for (const [cookie, status] of [
        [allowedSession, 409],
        [allowedSession.split(";")[0]!, 401],
      ] as const) {
        const accepted = await app.request(route, { method: "POST", headers: { cookie } });
        expect(accepted.status).toBe(status);
        if (status === 401) {
          expect(await accepted.json()).toMatchObject({ error: { code: "device.unauthorized" } });
        }
        if (status === 409) {
          expect(await accepted.json()).toMatchObject({ error: { code: "receipt.no_printer" } });
        }
      }
    },
  );

  it("allows a handheld CASH sale (200) and files exactly one chained record under the node/SIF — parity with a counter cash sale", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    const deviceCookie = await enrolHandheldCookie(cfg);
    const sessionPair = await loginOperator(app, cfg, operatorId, deviceCookie);
    // The handheld's own receipt and drawer printer has a drawer; only its profile keeps it shut.
    await withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: "Counter",
        transport: "network_tcp",
        host: "192.0.2.1",
        hasCashDrawer: true,
      });
      await tx.execute(
        sql`update devices set receipt_printer_id = ${printer.id}, cash_drawer_printer_id = ${printer.id} where id = ${deviceIdOf(deviceCookie)}`,
      );
    });

    // A handheld may settle a cash sale: the fiscal chain is keyed by the submitting node (`nodeId`),
    // not the device, so a handheld files under its node's SIF exactly like a till.
    const res = await payFreshBasket(
      app,
      `${sessionPair}; ${deviceCookie}`,
      randomUUID(),
      [{ menuItemId: each.menuItemId, quantity: "2" }],
      { method: "cash", tendered: "5.00" },
    );
    expect(res.status).toBe(200);
    const opens = await suite.db.execute(sql`select id from drawer_opens `);
    expect(opens.rows).toHaveLength(0);

    const { invoice: ticket } = await res.json();
    expect(ticket.invoiceNumber).toMatch(/^A\/\d+$/); // NumSerieFactura-shaped, e.g. "A/1"

    // Exactly one chained record, the same chain-opening shape a counter cash sale files, under
    // `cfg.nodeId`: the SIF is the node, not the device.
    const fiscalRecords = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia);
    });
    expect(fiscalRecords).toHaveLength(1);
    const [only] = fiscalRecords;
    expect(only!.nodeId).toBe(cfg.nodeId);
    expect(only!.secuencia).toBe(1);
    expect(only!.primerRegistro).toBe(true);
    expect(only!.anteriorHuella).toBeNull();
    expect(only!.huella).toMatch(/^[0-9A-F]{64}$/);
    expect(only!.entorno).toBe(deploymentEnvironment(process.env));
  });

  it("allows a handheld MANUAL CARD sale (200) and files one chained record under the node/SIF plus one captured payment — parity with a counter card sale", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    const deviceCookie = await enrolHandheldCookie(cfg);
    const sessionPair = await loginOperator(app, cfg, operatorId, deviceCookie);

    // A hand-keyed card is charged on a separate bank terminal the POS never
    // talks to, so it files the same chained record as cash plus one captured `payments` row.
    const res = await payFreshBasket(
      app,
      `${sessionPair}; ${deviceCookie}`,
      randomUUID(),
      [{ menuItemId: each.menuItemId, quantity: "2" }],
      { method: "card", entry: "manual" },
    );
    expect(res.status).toBe(200);
    const { invoice: ticket } = await res.json();
    expect(ticket.invoiceNumber).toMatch(/^A\/\d+$/); // NumSerieFactura-shaped, e.g. "A/1"

    // Exactly one chained record, the same chain-opening shape as the handheld cash case above.
    const fiscalRecords = await withTransaction(suite.db, async (tx) => {
      return tx.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia);
    });
    expect(fiscalRecords).toHaveLength(1);
    const [only] = fiscalRecords;
    expect(only!.nodeId).toBe(cfg.nodeId);
    expect(only!.secuencia).toBe(1);
    expect(only!.primerRegistro).toBe(true);
    expect(only!.anteriorHuella).toBeNull();
    expect(only!.huella).toMatch(/^[0-9A-F]{64}$/);
    expect(only!.entorno).toBe(deploymentEnvironment(process.env));

    // The manual-card side effect a cash sale does NOT have: exactly one CAPTURED `payments` row for the
    // sale, under the sentinel `manual` provider with a freshly minted `manual-…` ref — no reader, no
    // network call (`recordManualCardPayment` commits inline in the sale transaction). Every column
    // read here is text, so the raw read needs no drizzle mapper.
    const paymentRows = await suite.db.execute<{
      provider: string;
      state: string;
      payment_ref: string;
    }>(sql`select provider, state, payment_ref from payments`);
    expect(paymentRows.rows).toHaveLength(1);
    expect(paymentRows.rows[0]!.provider).toBe(MANUAL_PROVIDER);
    expect(paymentRows.rows[0]!.state).toBe("captured");
    expect(paymentRows.rows[0]!.payment_ref).toMatch(/^manual-/);
  });

  it("allows a sale from an enrolled TILL device (not a handheld) — operator session + till-device cookie — 200", async () => {
    // The counterpart to the handheld cases: a `till`-kind device is not refused.
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    const deviceCookie = await enrolTillCookie(cfg);
    const sessionPair = await loginOperator(app, cfg, operatorId, deviceCookie);
    const res = await payFreshBasket(
      app,
      `${sessionPair}; ${deviceCookie}`,
      randomUUID(),
      [{ menuItemId: each.menuItemId, quantity: "2" }],
      { method: "cash", tendered: "5.00" },
    );
    expect(res.status).toBe(200);
  });

  // Each device capability gate runs after requireSession and before provider, id, or printer checks.
  it.each([
    ["POST /api/sales/:id/reprint", `/api/sales/${randomUUID()}/reprint`, {}],
    ["POST /api/drawer/open", "/api/drawer/open", {}],
  ])(
    "refuses %s from a handheld with 403 device.forbidden_action even with a valid operator session",
    async (_label, path, body) => {
      const { cfg, operatorId } = await setupVenue();
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);

      const deviceCookie = await enrolHandheldCookie(cfg);
      const sessionPair = await loginOperator(app, cfg, operatorId, deviceCookie);

      const res = await app.request(path, {
        method: "POST",
        headers: { "content-type": "application/json", cookie: `${sessionPair}; ${deviceCookie}` },
        body: JSON.stringify(body),
      });
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("device.forbidden_action");
    },
  );

  it("refuses a reader bill payment from a device whose assigned PROFILE LACKS integrated-card-payment (403 device.forbidden_action)", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);

    // Author a capability-less handheld device profile and enrol a device bound to it.
    const [prof] = await seedDeviceProfiles(suite.db, {
      name: `Waiter phone ${randomUUID()}`,
      formFactor: "pos",
      capabilities: [],
    });
    const deviceProfileId = prof!.id;
    const dev = await enrolDeviceForTest(suite.db, cfg, {
      name: `Waiter phone ${randomUUID()}`,
      profileId: deviceProfileId,
    });
    const deviceCookie = `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`;
    const sessionPair = await loginOperator(app, cfg, operatorId, deviceCookie);

    const res = await payFreshBasket(app, `${sessionPair}; ${deviceCookie}`, randomUUID(), [], {
      method: "card",
      entry: "reader",
    });
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe("device.forbidden_action");
  });

  /** Park a two-item order with `cookie` and return its id. */
  async function parkOrder(app: Hono, cookie: string, menuItemId: string): Promise<string> {
    const id = randomUUID();
    const park = await app.request("/api/working-orders", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ dining: "eat_in", id, lines: [{ menuItemId, quantity: "2" }] }),
    });
    expect(park.status).toBe(200);
    return id;
  }

  /** The device the sale filed for `workingOrderId` names. */
  async function saleDeviceOf(workingOrderId: string): Promise<string | null> {
    const [sale] = await withTransaction(suite.db, (tx) =>
      tx
        .select({ deviceId: sales.deviceId })
        .from(sales)
        .where(eq(sales.workingOrderId, workingOrderId)),
    );
    return sale!.deviceId;
  }

  async function amendmentsOf(workingOrderId: string) {
    return withTransaction(suite.db, (tx) =>
      tx
        .select({
          kind: orderAmendments.kind,
          actorId: orderAmendments.actorId,
          reason: orderAmendments.reason,
        })
        .from(orderAmendments)
        .where(eq(orderAmendments.workingOrderId, workingOrderId))
        .orderBy(orderAmendments.sequenceNo),
    );
  }

  async function statusOf(workingOrderId: string): Promise<string> {
    const [order] = await withTransaction(suite.db, (tx) =>
      tx
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, workingOrderId)),
    );
    return order!.status;
  }

  it("handheld and till placement files nothing; collection files each invoice under the collecting device with only payment permission", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    await suite.db.execute(sql`
      update departments set paid_when = 'ticket_then_pay'
      where id in (select id from departments )`);
    const modeCfg: TradingContext = { ...cfg };
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(modeCfg), noopLog);
    await suite.db.execute(sql`
      update roles set permissions = '["payment.take"]' where built_in_key = 'staff'`);
    expect([...(await readPersonAuthority(suite.db, operatorId)).permissions]).toEqual([
      "payment.take",
    ]);

    const handheldCookie = await enrolHandheldCookie(cfg);
    const tillDeviceCookie = await enrolTillCookie(cfg);
    const sessionPair = await loginOperator(app, cfg, operatorId);
    const byHandheld = await parkOrder(app, sessionPair, each.menuItemId);
    const byTill = await parkOrder(app, sessionPair, each.menuItemId);

    for (const [id, deviceCookie] of [
      [byHandheld, handheldCookie],
      [byTill, tillDeviceCookie],
    ] as const) {
      const placed = await app.request(`/api/working-orders/${id}/place`, {
        method: "POST",
        headers: {
          cookie: `${await loginOperator(app, cfg, operatorId, deviceCookie)}; ${deviceCookie}`,
        },
      });
      expect(placed.status).toBe(200);
      expect(await placed.json()).toEqual({ id, status: "placed" });
      expect(await statusOf(id)).toBe("placed");
      expect(await amendmentsOf(id)).toEqual([
        { kind: "order_placed", actorId: operatorId, reason: null },
      ]);
    }

    expect(await withTransaction(suite.db, (tx) => tx.select().from(verifactuRecords))).toEqual([]);
    expect(await withTransaction(suite.db, (tx) => tx.select().from(sales))).toEqual([]);
    for (const [id, deviceCookie] of [
      [byHandheld, handheldCookie],
      [byTill, tillDeviceCookie],
    ] as const) {
      const collected = await paySavedBill(
        app,
        `${await loginOperator(app, cfg, operatorId, deviceCookie)}; ${deviceCookie}`,
        id,
        "3.00",
        { method: "cash", tendered: "5.00" },
      );
      expect(collected.status).toBe(200);
      expect(await collected.json()).toMatchObject({
        invoice: { invoiceNumber: expect.stringMatching(/^A\/\d+$/) },
      });
      expect(await statusOf(id)).toBe("settled");
    }

    const fiscalRecords = await withTransaction(suite.db, (tx) =>
      tx.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia),
    );
    expect(fiscalRecords.map((r) => [r.nodeId, r.secuencia])).toEqual([
      [cfg.nodeId, 1],
      [cfg.nodeId, 2],
    ]);
    expect(await saleDeviceOf(byHandheld)).toBe(deviceIdOf(handheldCookie));
    expect(await saleDeviceOf(byTill)).toBe(deviceIdOf(tillDeviceCookie));
  });

  it("a handheld collects a placed Mode-T order in cash for an operator holding only the payment permission, settling it and filing one record under itself, as a till does", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const modeCfg: TradingContext = { ...cfg };
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(modeCfg), noopLog);
    await suite.db.execute(sql`
      update roles set permissions = '["payment.take"]' where built_in_key = 'staff'`);
    expect([...(await readPersonAuthority(suite.db, operatorId)).permissions]).toEqual([
      "payment.take",
    ]);

    const handheldCookie = await enrolHandheldCookie(cfg);
    const tillDeviceCookie = await enrolTillCookie(cfg);
    const sessionPair = await loginOperator(app, cfg, operatorId);
    const byHandheld = await parkOrder(app, sessionPair, each.menuItemId);
    const byTill = await parkOrder(app, sessionPair, each.menuItemId);

    for (const [id, deviceCookie] of [
      [byHandheld, handheldCookie],
      [byTill, tillDeviceCookie],
    ] as const) {
      const both = `${await loginOperator(app, cfg, operatorId, deviceCookie)}; ${deviceCookie}`;
      const placed = await app.request(`/api/working-orders/${id}/place`, {
        method: "POST",
        headers: { cookie: both },
      });
      expect(placed.status).toBe(200);
      const collect = await paySavedBill(app, both, id, "3.00", {
        method: "cash",
        tendered: "5.00",
      });
      expect(collect.status).toBe(200);
      expect((await collect.json()).invoice.invoiceNumber).toMatch(/^A\/\d+$/);
      expect(await statusOf(id)).toBe("settled");
    }

    const fiscalRecords = await withTransaction(suite.db, (tx) =>
      tx.select().from(verifactuRecords).orderBy(verifactuRecords.secuencia),
    );
    expect(fiscalRecords.map((r) => [r.nodeId, r.secuencia])).toEqual([
      [cfg.nodeId, 1],
      [cfg.nodeId, 2],
    ]);
    expect(await saleDeviceOf(byHandheld)).toBe(deviceIdOf(handheldCookie));
    expect(await saleDeviceOf(byTill)).toBe(deviceIdOf(tillDeviceCookie));
  });

  describe("a device takes cash only when its profile says so", () => {
    async function saleCount(): Promise<number> {
      const rows = await suite.db.execute<{ n: number }>(sql`select count(*) as n from sales`);
      return Number(rows.rows[0]!.n);
    }

    function postSale(app: Hono, cookie: string, menuItemId: string, method: "cash" | "card") {
      return payFreshBasket(
        app,
        cookie,
        randomUUID(),
        [{ menuItemId, quantity: "2" }],
        method === "cash" ? { method, tendered: "5.00" } : { method, entry: "manual" },
      );
    }

    it("refuses a cash sale from a device whose profile lacks take-cash, filing nothing, and takes its card sale", async () => {
      const { cfg, available, operatorId } = await setupVenue();
      const each = available.find((p) => p.pricingUnit === "each")!;
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const deviceCookie = await enrolTillCookie(cfg, await seedProfileFF("pos"));
      const both = `${await loginOperator(app, cfg, operatorId, deviceCookie)}; ${deviceCookie}`;

      const before = await saleCount();
      const refused = await postSale(app, both, each.menuItemId, "cash");
      expect(refused.status).toBe(403);
      expect(await refused.json()).toMatchObject({ error: { code: "device.cash_not_allowed" } });
      expect(await saleCount()).toBe(before);

      const card = await postSale(app, both, each.menuItemId, "card");
      expect(card.status).toBe(200);
      expect(await saleCount()).toBe(before + 1);
    });

    it("takes a cash sale from a handheld whose profile has take-cash", async () => {
      const { cfg, available, operatorId } = await setupVenue();
      const each = available.find((p) => p.pricingUnit === "each")!;
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const deviceCookie = await enrolHandheldCookie(cfg, ["take-cash"]);
      const both = `${await loginOperator(app, cfg, operatorId, deviceCookie)}; ${deviceCookie}`;

      const before = await saleCount();
      const res = await postSale(app, both, each.menuItemId, "cash");
      expect(res.status).toBe(200);
      expect(await saleCount()).toBe(before + 1);
    });

    it("refuses a cash collect from a device whose profile lacks take-cash, leaving the order placed", async () => {
      const { cfg, available, operatorId } = await setupVenue();
      const modeCfg: TradingContext = { ...cfg };
      const each = available.find((p) => p.pricingUnit === "each")!;
      const app = new Hono();
      mountTillApi(app, apiDeps(modeCfg), noopLog);
      const deviceCookie = await enrolHandheldCookie(cfg, []);
      const sessionPair = await loginOperator(app, cfg, operatorId, deviceCookie);
      const both = `${sessionPair}; ${deviceCookie}`;
      const id = await parkOrder(app, sessionPair, each.menuItemId);
      const placed = await app.request(`/api/working-orders/${id}/place`, {
        method: "POST",
        headers: { cookie: both },
      });
      expect(placed.status).toBe(200);

      const collect = await paySavedBill(app, both, id, "1.50", {
        method: "cash",
        tendered: "5.00",
      });
      expect(collect.status).toBe(403);
      expect(await collect.json()).toMatchObject({ error: { code: "device.cash_not_allowed" } });
      expect(await statusOf(id)).toBe("placed");
    });
  });

  it("a handheld cancels a placed order for an operator holding only the payment permission on a supervisor's PIN, as a till does", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    await suite.db.execute(sql`
      update roles set permissions = '["payment.take"]' where built_in_key = 'staff'`);
    expect([...(await readPersonAuthority(suite.db, operatorId)).permissions]).toEqual([
      "payment.take",
    ]);
    const [supervisor] = await seedPersons(suite.db, {
      displayName: "Supervisor",
      pinHash: hashPin("4321"),
      role: "supervisor",
    });

    const handheldCookie = await enrolHandheldCookie(cfg);
    const tillDeviceCookie = await enrolTillCookie(cfg);
    const sessionPair = await loginOperator(app, cfg, operatorId);

    for (const deviceCookie of [handheldCookie, tillDeviceCookie]) {
      const both = `${await loginOperator(app, cfg, operatorId, deviceCookie)}; ${deviceCookie}`;
      const id = await parkOrder(app, sessionPair, each.menuItemId);
      const placed = await app.request(`/api/working-orders/${id}/place`, {
        method: "POST",
        headers: { cookie: both },
      });
      expect(placed.status).toBe(200);
      const cancelled = await cancelBillOnTill({ app, cookie: both, db: suite.db }, id, {
        override: { personId: supervisor!.id, pin: "4321" },
      });
      expect(cancelled).toMatchObject({ status: 200, json: { state: "closed" } });
      expect(await statusOf(id)).toBe("abandoned");
      expect(await amendmentsOf(id)).toEqual([
        { kind: "order_placed", actorId: operatorId, reason: null },
        { kind: "order_cancelled", actorId: operatorId, reason: BILL_CANCELLED_REASON.names.es },
      ]);
    }
  });

  it.each([
    ["place", (id: string) => `/api/working-orders/${id}/place`],
    ["close without paying", closeWithoutPayingPath],
  ] as const)(
    "refuses %s without an operator session with the same answer on a handheld as on a till",
    async (_, pathOf) => {
      const { cfg } = await setupVenue();
      const app = new Hono();
      mountTillApi(app, apiDeps(cfg), noopLog);
      const answers = [];
      for (const deviceCookie of [await enrolHandheldCookie(cfg), await enrolTillCookie(cfg)]) {
        const res = await app.request(pathOf(randomUUID()), {
          method: "POST",
          headers: { "content-type": "application/json", cookie: deviceCookie },
          body: JSON.stringify({ reason: "x" }),
        });
        answers.push({ status: res.status, code: (await res.json()).error.code });
      }
      expect(answers[0]).toEqual({ status: 401, code: "session.required" });
      expect(answers[1]).toEqual(answers[0]);
    },
  );
});

it("files an extras pick and an options answer through cash checkout and reprints their saved facts", async () => {
  const { cfg, menuId, available, operatorId } = await setupVenue();
  const product = available.find((item) => item.pricingUnit === "each")!;
  const { extraListId, cheeseId, optionListId, labelId } = await withTransaction(
    suite.db,
    async (tx) => {
      // Taken away, the extra is a PRODUCT of its own, taxed at its OWN rate — 10%, where the dish
      // is at 21% — so the filed VAT breakdown has to carry two bands.
      await tx.update(departments).set({ dining: "till_choice" });
      await setTakeawayVatRate(tx, product.id, "21.00");
      const cheese = await createProduct(tx, {
        categoryId: null,
        name: "Queso",
        pricingUnit: "each",
        unitPrice: "9.00",
      });
      const extras = await createExtraList(
        tx,
        {
          name: "Extras",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          // Two of one product, which is what this sale picks: `maxPicks` counts the quantities.
          maxPicks: 2,
          active: true,
          items: [{ productId: cheese.id, maxQuantity: 2, preselected: false, price: "0.35" }],
        },
        LOCALE,
      );
      const options = await createOptionList(
        tx,
        {
          name: "Preparación",
          customerName: null,
          kitchenName: null,
          defaultLabelId: null,
          active: true,
          labels: [{ name: "Frío", customerName: null, kitchenName: null, available: true }],
        },
        LOCALE,
      );
      await writeProductModifiers(tx, product.id, [
        { kind: "extras", id: extras.id },
        { kind: "options", id: options.id },
      ]);

      await publishWorkingMenu(tx, menuId);
      return {
        extraListId: extras.id,
        cheeseId: cheese.id,
        optionListId: options.id,
        labelId: options.labels[0]!.id,
      };
    },
  );
  const extras = [{ listId: extraListId, picks: [{ productId: cheeseId, quantity: 2 }] }];
  const options = [{ listId: optionListId, labelId }];
  const app = new Hono();
  mountTillApi(app, apiDeps(cfg), noopLog);
  const profileId = await seedProfileFF("pos", ["print-receipt", "take-cash"]);
  const deviceCookie = await enrolTillCookie(cfg, profileId);
  const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
  const headers = { "content-type": "application/json", cookie: `${cookie}; ${deviceCookie}` };
  const printerId = await withTransaction(suite.db, async (tx) => {
    const printer = await createPrinter(tx, {
      name: "Modifier receipts",
      transport: "cloud_poll",
      pollId: `modifiers-${randomUUID()}`,
    });
    await tx.execute(sql`update devices set receipt_printer_id=${printer.id} `);
    return printer.id;
  });
  const workingOrderId = randomUUID();
  const pay = () =>
    payFreshBasket(
      app,
      headers.cookie,
      workingOrderId,
      [{ menuItemId: product.menuItemId, quantity: "2", extras, options }],
      { method: "cash", tendered: "10.00", dining: "takeaway" },
    );
  const response = await pay();
  expect(response.status, await response.clone().text()).toBe(200);
  const { invoice: ticket } = (await response.json()) as { invoice: TillSaleResult };
  expect(ticket.total).toBe("4.40");
  expect(ticket.tender).toEqual({ method: "cash", change: "5.60" });
  // The dish's line carries the answer it froze; the extras pick is a child line of its own and
  // answers nothing. The default content language keys the staff-name maps, so it is read back from
  // the venue rather than assumed.
  const { defaultLanguage } = await withTransaction(suite.db, async (tx) => {
    return readContentLanguages(tx, cfg.locale);
  });
  const frozenAnswer = {
    listName: { [defaultLanguage]: "Preparación" },
    listCustomerName: null,
    listKitchenName: null,
    labelName: { [defaultLanguage]: "Frío" },
    labelCustomerName: null,
    labelKitchenName: null,
  };
  expect(ticket.lines).toEqual([
    {
      descriptions: { [LOCALE]: "Agua mineral" },
      quantity: "2",
      gross: "3.00",
      unitPriceGross: "1.50",
      vatRate: "21.00",
      parentLineNo: null,
      optionSnapshots: [frozenAnswer],
      unitName: { [defaultLanguage]: "ud" },
      unitPrecision: 0,
      soldInEach: true,
    },
    {
      descriptions: { [LOCALE]: "Queso" },
      quantity: "4",
      gross: "1.40",
      unitPriceGross: "0.35",
      vatRate: "10.00",
      parentLineNo: 1,
      optionSnapshots: [],
      unitName: null,
      unitPrecision: null,
    },
  ]);
  expect(ticket.vatBreakdown).toEqual([
    { rate: "21.00", base: "2.48", tax: "0.52" },
    { rate: "10.00", base: "1.27", tax: "0.13" },
  ]);
  const stored = await withTransaction(suite.db, async (tx) => {
    // `quantity` and `vat_rate` are whole numbers at their own scales — thousandths and basis
    // points — read as text so the assertion pins the stored counts. `unit_name` comes off the
    // table definition rather than a raw `select` for the reason the weighed-line read above
    // states: a raw read of a `json` column returns the stored TEXT.
    const rows = await tx
      .select({
        quantity: sql<string>`cast(${saleLines.quantity} as text)`,
        vat_rate: sql<string>`cast(${saleLines.vatRate} as text)`,
        unit_name: saleLines.unitName,
        unit_precision: saleLines.unitPrecision,
      })
      .from(saleLines)
      .orderBy(saleLines.lineNo);
    const records = await tx.select().from(verifactuRecords);
    return { rows, records };
  });
  expect(stored.rows).toEqual([
    {
      quantity: "2000",
      vat_rate: "2100",
      unit_name: { [defaultLanguage]: "ud" },
      unit_precision: 0,
    },
    {
      quantity: "4000",
      vat_rate: "1000",
      unit_name: null,
      unit_precision: null,
    },
  ]);
  expect(stored.records).toHaveLength(1);
  expect(stored.records[0]!.huella).toMatch(/^[0-9A-F]{64}$/);
  // The options answer IS frozen, on each DISH's working-order line, with the list's and the label's
  // names copied by value; each dish is its own portion with its own two cheeses under it, and the
  // child line answers nothing of its own.
  const frozen = await withTransaction(suite.db, async (tx) => {
    return tx
      .select({
        id: workingOrderLines.id,
        name: workingOrderLines.name,
        quantity: workingOrderLines.quantity,
        parentLineId: workingOrderLines.parentLineId,
        optionSnapshots: workingOrderLines.optionSnapshots,
      })
      .from(workingOrderLines)
      .where(eq(workingOrderLines.workingOrderId, workingOrderId))
      .orderBy(workingOrderLines.lineNo);
  });
  const [dish1, , dish2] = frozen;
  expect(frozen).toEqual([
    {
      ...dish1,
      name: "Agua mineral",
      quantity: 1000,
      parentLineId: null,
      optionSnapshots: [{ ...frozenAnswer, listId: optionListId }],
    },
    {
      id: expect.any(String),
      name: "Queso",
      quantity: 2000,
      parentLineId: dish1!.id,
      optionSnapshots: [],
    },
    {
      ...dish2,
      name: "Agua mineral",
      quantity: 1000,
      parentLineId: null,
      optionSnapshots: [{ ...frozenAnswer, listId: optionListId }],
    },
    {
      id: expect.any(String),
      name: "Queso",
      quantity: 2000,
      parentLineId: dish2!.id,
      optionSnapshots: [],
    },
  ]);
  const portions = (
    await suite.db.execute<{ line: string; portion: string; cohort: string; ordinal: number }>(
      sql`select id as line, id as portion, cohort_id as cohort, cohort_ordinal as ordinal
          from working_order_lines
          where id in (${dish1!.id}, ${dish2!.id}) and cohort_id is not null
          order by cohort_ordinal`,
    )
  ).rows;
  expect(portions.map((row) => [row.line, row.ordinal])).toEqual([
    [dish1!.id, 1],
    [dish2!.id, 2],
  ]);
  expect(new Set(portions.map((row) => row.cohort)).size).toBe(1);
  // Both filed rows, the dish's and the cheese's, stand for both portions.
  const links = (
    await suite.db.execute<{ line_no: number; portion: string }>(
      sql`select sl.line_no as line_no, slp.dish_line_id as portion
          from sale_line_dishes slp join sale_lines sl on sl.id = slp.sale_line_id
          order by sl.line_no, slp.dish_line_id`,
    )
  ).rows;
  const both = portions.map((row) => row.portion).sort();
  expect(links.map((row) => [row.line_no, row.portion])).toEqual([
    [1, both[0]],
    [1, both[1]],
    [2, both[0]],
    [2, both[1]],
  ]);
  // Rename the extra's product AFTER the sale: what a replay and a reprint read must be the names the
  // sale froze, never the menu's current ones.
  await withTransaction(suite.db, async (tx) => {
    await updateProduct(tx, cheeseId, { name: "Manchego" });
  });
  const menuNames = (
    await suite.db.execute<{ id: string; name: string }>(
      sql`select id, name from products where id in (${product.id}, ${cheeseId})`,
    )
  ).rows;
  expect(Object.fromEntries(menuNames.map((row) => [row.id, row.name]))).toEqual({
    [product.id]: "Agua mineral",
    [cheeseId]: "Manchego",
  });
  const replay = await pay();
  expect(replay.status).toBe(200);
  const { invoice: replayTicket } = (await replay.json()) as { invoice: TillSaleResult };
  expect(replayTicket.lines).toEqual(ticket.lines);
  expect(replayTicket.total).toBe("4.40");
  expect(replayTicket.invoiceNumber).toBe(ticket.invoiceNumber);
  const reprint = await app.request(`/api/sales/${workingOrderId}/reprint`, {
    method: "POST",
    headers,
  });
  expect(reprint.status, await reprint.clone().text()).toBe(200);
  const printed = await withTransaction(suite.db, async (tx) => {
    return tx.execute<{ payload: Buffer }>(
      sql`select payload from print_jobs where printer_id=${printerId} and kind='document'`,
    );
  });
  expect(printed.rows).toHaveLength(1);
  const text = decodeTicket(new Uint8Array(printed.rows[0]!.payload));
  // The child line's frozen name proves immutability directly: the extra's original "Queso" appears
  // and the renamed "Manchego" does not.
  expect(text).toContain("Queso");
  expect(text).not.toContain("Manchego");
  // The dish's options answer reached the paper. This list and label stored no customer text, so the
  // staff names are what a diner reads.
  expect(text).toContain("Preparación: Frío");
  expect(text).toContain("DUPLICADO");
  const recordCount = await withTransaction(suite.db, async (tx) => {
    return tx.select({ id: verifactuRecords.id }).from(verifactuRecords);
  });
  expect(recordCount).toHaveLength(1);
  expect(recordCount.map((row) => row.id)).toEqual(stored.records.map((row) => row.id));
});

describe("card readers the till cannot drive, and readers named by id", () => {
  it("GET /api/till maps a chosen SumUp reader and leaves out a reader whose provider it does not know", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const sumup = await seedReader({ provider: "sumup", name: "SumUp Solo" });
    await seedReader({ provider: "carrier_pigeon", name: "Unknown" });
    await setChosenReader(deviceIdOf(deviceCookie), sumup.id);

    const res = await app.request("/api/till", { headers: { cookie: deviceCookie } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cardProvider).toBe("sumup_cloud");
    expect(body.defaultReaderId).toBe(sumup.id);
    expect(body.activeReaders).toEqual([
      {
        id: sumup.id,
        name: "SumUp Solo",
        provider: "sumup_cloud",
        printsOwnSlipAutomatically: false,
      },
    ]);
  });

  it("GET /api/till reports no card provider for a device whose chosen reader's provider is unknown", async () => {
    const { cfg } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const unknown = await seedReader({ provider: "carrier_pigeon", name: "Unknown" });
    await setChosenReader(deviceIdOf(deviceCookie), unknown.id);

    const res = await app.request("/api/till", { headers: { cookie: deviceCookie } });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.cardProvider).toBe("none");
    expect(body.defaultReaderId).toBeUndefined();
    expect(body.activeReaders).toEqual([]);
  });

  it("a reader payment naming a reader id that matches no active reader is reader.not_found", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDepsWithPool(cfg, fakePool(new FakeStripe())), noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    await connectStripe();
    const readerId = randomUUID();

    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      randomUUID(),
      each.menuItemId,
      { readerId },
    );
    expect(payRes.status).toBe(404);
    expect(await payRes.json()).toMatchObject({
      error: { code: "reader.not_found", params: { id: readerId } },
    });
  });

  it("a reader payment without the provider seat list skips the sealed-credential pre-check", async () => {
    const { cfg, available, operatorId } = await setupVenue();
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    const withoutSeats: TillApiDeps = {
      ...apiDepsWithPool(cfg, fakePool(new FakeStripe())),
      providers: undefined,
    };
    mountTillApi(app, withoutSeats, noopLog);
    const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
    const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
    // No `connectStripe()`: with the seat list present this reader answers reader.provider_disconnected.
    const reader = await seedReader();
    await setChosenReader(deviceIdOf(deviceCookie), reader.id);

    const workingOrderId = randomUUID();
    const payRes = await payFreshBasketOnReader(
      app,
      `${cookie}; ${deviceCookie}`,
      workingOrderId,
      each.menuItemId,
    );
    expect(payRes.status).toBe(200);
    expect((await payRes.json()).outcome).toBe("received");
    expect(await readerIdOnPayment(workingOrderId)).toBe(reader.id);
  });
});

describe("POST /api/session by device kind", () => {
  it("refuses a kitchen display as device.forbidden_action naming sign_in", async () => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const station = await withTransaction(suite.db, (tx) =>
      createStation(tx, { name: "Pass", isDefault: false }),
    );
    const dev = await enrolDeviceForTest(suite.db, cfg, {
      name: "Pass screen",
      profileId: await seedProfileFF("kds"),
      stationId: station.id,
    });

    const res = await app.request("/api/session", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`,
      },
      body: JSON.stringify({ personId: operatorId, pin: "5555" }),
    });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: "device.forbidden_action", params: { action: "sign_in" } },
    });
    expect(res.headers.get("set-cookie")).toBeNull();
  });

  it.each(["pos"] as const)("signs a person in on a %s device", async (ff) => {
    const { cfg, operatorId } = await setupVenue();
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const dev = await enrolDeviceForTest(suite.db, cfg, {
      name: `Signs in ${ff}`,
      profileId: await seedProfileFF(ff),
    });

    const res = await app.request("/api/session", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: `${DEVICE_COOKIE}=${dev.deviceId}.${dev.token}`,
      },
      body: JSON.stringify({ personId: operatorId, pin: "5555" }),
    });
    expect(res.status).toBe(200);
  });
});

// Owner decision 2026-10-01 (B30): card slips are kept in the cash drawer.
describe("a hand-keyed card payment opens the drawer of the device that took it, for the slip", () => {
  /** A new printer, with or without a drawer, set as `deviceCookie`'s device's own receipt and drawer
   *  printer, printing receipts automatically. */
  async function deviceReceiptPrinter(
    deviceCookie: string,
    hasCashDrawer: boolean,
  ): Promise<string> {
    return withTransaction(suite.db, async (tx) => {
      const printer = await createPrinter(tx, {
        name: `Recibos ${randomUUID().slice(0, 8)}`,
        transport: "cloud_poll",
        pollId: `poll-${randomUUID()}`,
        hasCashDrawer,
      });
      await tx.execute(
        sql`update devices set receipt_printer_id = ${printer.id}, cash_drawer_printer_id = ${printer.id} where id = ${deviceIdOf(deviceCookie)}`,
      );
      return printer.id;
    });
  }

  const otherDevicesDrawerPrinter = async (cfg: TradingContext) =>
    deviceReceiptPrinter(await enrolDrawerTill(cfg), true);

  /** A till device whose profile allows the drawer. */
  async function enrolDrawerTill(cfg: TradingContext): Promise<string> {
    return enrolTillCookie(cfg, await seedProfileFF("pos", ["open-cash-drawer", "take-cash"]));
  }

  async function drawerOpenRows() {
    return withTransaction(suite.db, (tx) =>
      tx
        .select({
          reason: drawerOpens.reason,
          deviceId: drawerOpens.deviceId,
          printerId: drawerOpens.printerId,
          personId: drawerOpens.personId,
          saleId: drawerOpens.saleId,
          billPaymentId: drawerOpens.billPaymentId,
        })
        .from(drawerOpens),
    );
  }

  /** Every print job's kind and bytes, split into drawer kicks and documents. */
  async function jobs(): Promise<{ drawer: Uint8Array[]; documents: Uint8Array[] }> {
    const rows = await withTransaction(suite.db, (tx) =>
      tx.select({ kind: printJobs.kind, payload: printJobs.payload }).from(printJobs),
    );
    return {
      drawer: rows.filter((row) => row.kind === "drawer").map((row) => row.payload!),
      documents: rows.filter((row) => row.kind === "document").map((row) => row.payload!),
    };
  }

  async function saleIdOf(workingOrderId: string): Promise<string> {
    const [sale] = await withTransaction(suite.db, (tx) =>
      tx.select({ id: sales.id }).from(sales).where(eq(sales.workingOrderId, workingOrderId)),
    );
    return sale!.id;
  }

  async function venueWithTill(orderFlow: OrderFlow = "prepay") {
    const venue = await setupVenue();
    const cfg: TradingContext = { ...venue.cfg };
    await withTransaction(suite.db, (tx) =>
      offerProducts(tx, {
        orderStart: "counter",
        paidWhen: orderFlow,
      }),
    );
    const { available, operatorId } = venue;
    const each = available.find((p) => p.pricingUnit === "each")!;
    const app = new Hono();
    mountTillApi(app, apiDeps(cfg), noopLog);
    const cookie = await loginSession(app, cfg, operatorId);
    // The operator signed in on `deviceCookie`'s device, with that cookie beside the session.
    const on = async (deviceCookie: string) =>
      `${(await loginSession(app, cfg, operatorId, deviceCookie)).split(";")[0]!}; ${deviceCookie}`;
    return { cfg, each, app, cookie, on, operatorId };
  }

  async function cardSale(
    app: Hono,
    cookie: string,
    body: {
      workingOrderId: string;
      menuItemId: string;
      outside?: { externalProvider: "connected_account"; externalMachine: string };
    },
  ): Promise<Response> {
    return await payFreshBasket(
      app,
      cookie,
      body.workingOrderId,
      [{ menuItemId: body.menuItemId, quantity: "2" }],
      { method: "card", entry: "manual", ...body.outside },
    );
  }

  it("a card sale at the device with the drawer opens it once, audited as a card slip naming the payment, and a replay opens nothing more", async () => {
    const { cfg, each, app, on, operatorId } = await venueWithTill();
    const deviceCookie = await enrolTillCookie(
      cfg,
      await seedProfileFF("pos", ["open-cash-drawer", "take-cash", "print-receipt"]),
    );
    const deviceId = deviceIdOf(deviceCookie);
    const printerId = await deviceReceiptPrinter(deviceCookie, true);
    const workingOrderId = randomUUID();

    const cookie = await on(deviceCookie);
    const body = {
      workingOrderId,
      menuItemId: each.menuItemId,
      outside: { externalProvider: "connected_account", externalMachine: "Spare Solo" },
    } as const;
    const first = await cardSale(app, cookie, body);
    expect(first.status).toBe(200);
    const { payment } = await first.json();
    expect(payment).toMatchObject({
      externalProvider: "connected_account",
      externalMachine: "Spare Solo",
    });
    expect(
      (
        await app.request(`/api/sales/${workingOrderId}/receipt`, {
          method: "POST",
          headers: { cookie },
        })
      ).status,
    ).toBe(200);

    expect(await drawerOpenRows()).toEqual([
      {
        reason: "card_slip",
        deviceId,
        printerId,
        personId: operatorId,
        saleId: null,
        billPaymentId: payment.id,
      },
    ]);
    const printed = await jobs();
    expect(printed.drawer.map((payload) => [...payload])).toEqual([[...DRAWER_KICK]]);
    expect(printed.documents).toHaveLength(1);
    expect(decodeTicket(new Uint8Array(printed.documents[0]!))).toContain("VERI*FACTU");
    expect(opensDrawer(new Uint8Array(printed.documents[0]!))).toBe(false);

    const changed = await cardSale(app, cookie, { workingOrderId, menuItemId: each.menuItemId });
    expect(changed.status).toBe(409);
    expect(await changed.json()).toEqual({
      error: { code: "submission.id_reused", params: { submissionId: workingOrderId } },
    });

    const replay = await cardSale(app, await on(deviceCookie), body);
    expect(replay.status, await replay.clone().text()).toBe(200);
    expect((await replay.json()).payment).toMatchObject({
      id: payment.id,
      externalProvider: "connected_account",
      externalMachine: "Spare Solo",
    });
    expect(await drawerOpenRows()).toHaveLength(1);
    expect((await jobs()).drawer).toHaveLength(1);
  });

  it("a card sale on a handheld whose profile does not allow the drawer opens none, although its drawer printer and another printer here have one", async () => {
    const { cfg, each, app, on } = await venueWithTill();
    await otherDevicesDrawerPrinter(cfg);
    const profileId = await seedProfileFF("pos");
    const handheld = await enrolDeviceForTest(suite.db, cfg, {
      name: `Waiter phone ${randomUUID()}`,
      profileId,
    });
    const handheldCookie = `${DEVICE_COOKIE}=${handheld.deviceId}.${handheld.token}`;
    await deviceReceiptPrinter(handheldCookie, true);

    const res = await cardSale(app, await on(handheldCookie), {
      workingOrderId: randomUUID(),
      menuItemId: each.menuItemId,
    });

    expect(res.status).toBe(200);
    expect(await drawerOpenRows()).toEqual([]);
    expect((await jobs()).drawer).toEqual([]);
  });

  it.each(["cash", "card"] as const)(
    "a handheld whose profile allows the drawer explicitly prints a %s sale's receipt on its own printer and opens the drawer, for the sale and by hand",
    async (method) => {
      const { cfg, each, app } = await venueWithTill();
      const [supervisor] = await seedPersons(suite.db, {
        displayName: "Supervisor",
        pinHash: hashPin("5555"),
        role: "supervisor",
      });
      expect(permissionsForRole("supervisor")).toContain("cash.drawer");
      const profileId = await seedProfileFF("pos", [
        "open-cash-drawer",
        "print-receipt",
        "take-cash",
      ]);
      const handheld = await enrolDeviceForTest(suite.db, cfg, {
        name: `Waiter phone ${randomUUID()}`,
        profileId,
      });
      const handheldCookie = `${DEVICE_COOKIE}=${handheld.deviceId}.${handheld.token}`;
      const printerId = await deviceReceiptPrinter(handheldCookie, true);
      const session = (await loginSession(app, cfg, supervisor!.id, handheldCookie)).split(";")[0]!;
      const cookie = `${session}; ${handheldCookie}`;

      const workingOrderId = randomUUID();
      const res = await payFreshBasket(
        app,
        cookie,
        workingOrderId,
        [{ menuItemId: each.menuItemId, quantity: "2" }],
        method === "cash" ? { method, tendered: "5.00" } : { method, entry: "manual" },
      );
      const manual = await app.request("/api/drawer/open", { method: "POST", headers: { cookie } });

      expect(res.status).toBe(200);
      expect(
        (
          await app.request(`/api/sales/${workingOrderId}/receipt`, {
            method: "POST",
            headers: { cookie },
          })
        ).status,
      ).toBe(200);
      expect(manual.status).toBe(200);
      expect((await drawerOpenRows()).map((row) => [row.reason, row.printerId])).toEqual([
        [method === "cash" ? "bill_payment" : "card_slip", printerId],
        ["manual", printerId],
      ]);
      const printed = await jobs();
      expect(printed.drawer.map((payload) => [...payload])).toEqual([
        [...DRAWER_KICK],
        [...DRAWER_KICK],
      ]);
      expect(printed.documents).toHaveLength(1);
      expect(decodeTicket(new Uint8Array(printed.documents[0]!))).toContain("VERI*FACTU");
    },
  );

  it("records a placed order's hand-keyed card payment under this box's node id", async () => {
    const { cfg, each, app, cookie, on } = await venueWithTill("ticket_then_pay");
    const deviceCookie = await enrolDrawerTill(cfg);
    const both = await on(deviceCookie);
    const workingOrderId = randomUUID();
    const park = await app.request("/api/working-orders", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({
        dining: "eat_in",
        id: workingOrderId,
        lines: [{ menuItemId: each.menuItemId, quantity: "2" }],
      }),
    });
    expect(park.status).toBe(200);
    const placed = await app.request(`/api/working-orders/${workingOrderId}/place`, {
      method: "POST",
      headers: { cookie: both },
    });
    expect(placed.status).toBe(200);

    const collected = await paySavedBill(app, both, workingOrderId, "3.00", {
      method: "card",
      entry: "manual",
    });

    expect(collected.status).toBe(200);
    expect(
      suite.db.all(sql`select node_id from payments where working_order_id = ${workingOrderId}`),
    ).toEqual([{ node_id: cfg.nodeId }]);
  });

  it("a card sale at a device whose drawer printer has no drawer opens nothing, while another printer here has one", async () => {
    const { cfg, each, app, on } = await venueWithTill();
    await otherDevicesDrawerPrinter(cfg);
    const deviceCookie = await enrolTillCookie(
      cfg,
      await seedProfileFF("pos", ["open-cash-drawer", "take-cash", "print-receipt"]),
    );
    await deviceReceiptPrinter(deviceCookie, false);

    const cookie = await on(deviceCookie);
    const workingOrderId = randomUUID();
    const res = await cardSale(app, cookie, {
      workingOrderId,
      menuItemId: each.menuItemId,
    });

    expect(res.status).toBe(200);
    expect(
      (
        await app.request(`/api/sales/${workingOrderId}/receipt`, {
          method: "POST",
          headers: { cookie },
        })
      ).status,
    ).toBe(200);
    expect(await drawerOpenRows()).toEqual([]);
    const printed = await jobs();
    expect(printed.drawer).toEqual([]);
    expect(printed.documents).toHaveLength(1);
  });

  it.each(["walk-up", "placed"] as const)(
    "normalizes outside-card details on the %s route",
    async (route) => {
      const { each, app, cookie } = await venueWithTill("ticket_then_pay");
      const id = randomUUID();
      if (route === "placed") {
        const parked = await app.request("/api/working-orders", {
          method: "POST",
          headers: { "content-type": "application/json", cookie },
          body: JSON.stringify({
            dining: "eat_in",
            id,
            lines: [{ menuItemId: each.menuItemId, quantity: "2" }],
          }),
        });
        expect(parked.status).toBe(200);
        expect(
          (
            await app.request(`/api/working-orders/${id}/place`, {
              method: "POST",
              headers: { cookie },
            })
          ).status,
        ).toBe(200);
      }
      const request = (tender: Record<string, unknown>) =>
        route === "walk-up"
          ? payFreshBasket(
              app,
              cookie,
              id,
              [{ menuItemId: each.menuItemId, quantity: "2" }],
              tender.method === "cash"
                ? { method: "cash", tendered: "3.00", externalProvider: tender.externalProvider }
                : {
                    method: "card",
                    entry: "manual",
                    externalProvider: tender.externalProvider,
                    externalMachine: tender.externalMachine,
                  },
            )
          : paySavedBill(
              app,
              cookie,
              id,
              "3.00",
              tender.method === "cash"
                ? { method: "cash", tendered: "3.00" }
                : { method: "card", entry: "manual" },
              {
                externalProvider: tender.externalProvider,
                externalMachine: tender.externalMachine,
              },
            );
      const refused = await request({ method: "cash", amount: "3.00", externalProvider: "other" });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "externalProvider" } },
      });
      const paid = await request({
        method: "card",
        amount: "3.00",
        externalProvider: "other",
        externalMachine: "   ",
      });
      expect(paid.status).toBe(200);
      const body = await paid.json();
      expect(body.payment).not.toHaveProperty("externalMachine");
      expect(
        await suite.db
          .select({ source: payments.externalProvider, machine: payments.externalMachine })
          .from(payments)
          .where(eq(payments.workingOrderId, id)),
      ).toEqual([{ source: "other", machine: null }]);
    },
  );

  it.each(["ticket_then_pay", "ticket_then_pay"] as const)(
    "collecting a placed %s order by hand-keyed card opens the device's drawer once for the slip, and a replay opens nothing more",
    async (orderFlow) => {
      const { cfg, each, app, cookie, on, operatorId } = await venueWithTill(orderFlow);
      const deviceCookie = await enrolDrawerTill(cfg);
      const deviceId = deviceIdOf(deviceCookie);
      const printerId = await deviceReceiptPrinter(deviceCookie, true);
      const both = await on(deviceCookie);

      const workingOrderId = randomUUID();
      const park = await app.request("/api/working-orders", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          dining: "eat_in",
          id: workingOrderId,
          lines: [{ menuItemId: each.menuItemId, quantity: "2" }],
        }),
      });
      expect(park.status).toBe(200);
      const placed = await app.request(`/api/working-orders/${workingOrderId}/place`, {
        method: "POST",
        headers: { cookie: both },
      });
      expect(placed.status).toBe(200);
      expect(await drawerOpenRows()).toEqual([]);

      const collect = () =>
        paySavedBill(
          app,
          both,
          workingOrderId,
          "3.00",
          { method: "card", entry: "manual" },
          { externalProvider: "connected_account", externalMachine: "Spare Solo" },
        );
      const collected = await collect();
      expect(collected.status).toBe(200);
      const { payment } = await collected.json();
      expect(payment).toMatchObject({
        externalProvider: "connected_account",
        externalMachine: "Spare Solo",
      });
      const saleId = await saleIdOf(workingOrderId);
      expect(
        await suite.db
          .select({
            billPaymentId: payments.billPaymentId,
            saleId: payments.saleId,
            source: payments.externalProvider,
            machine: payments.externalMachine,
          })
          .from(payments)
          .where(eq(payments.workingOrderId, workingOrderId)),
      ).toEqual([
        { billPaymentId: payment.id, saleId, source: "connected_account", machine: "Spare Solo" },
      ]);

      expect(await drawerOpenRows()).toEqual([
        {
          reason: "card_slip",
          deviceId,
          printerId,
          personId: operatorId,
          saleId: null,
          billPaymentId: payment.id,
        },
      ]);
      const printed = await jobs();
      expect(printed.drawer.map((payload) => [...payload])).toEqual([[...DRAWER_KICK]]);
      for (const document of printed.documents) {
        expect(opensDrawer(new Uint8Array(document))).toBe(false);
      }

      expect((await collect()).status).toBe(200);
      expect(await drawerOpenRows()).toHaveLength(1);
      expect((await jobs()).drawer).toHaveLength(1);
    },
  );

  it.each([
    ["ticket_then_pay", "cash"],
    ["ticket_then_pay", "card"],
    ["ticket_then_pay", "cash"],
    ["ticket_then_pay", "card"],
  ] as const)(
    "a handheld whose profile does not allow the drawer collecting a placed %s order by %s opens none, although its drawer printer and another printer here have one",
    async (orderFlow, method) => {
      const { cfg, each, app, cookie, on } = await venueWithTill(orderFlow);
      await otherDevicesDrawerPrinter(cfg);
      const profileId = await seedProfileFF("pos", ["take-cash"]);
      const handheld = await enrolDeviceForTest(suite.db, cfg, {
        name: `Waiter phone ${randomUUID()}`,
        profileId,
      });
      const handheldCookie = `${DEVICE_COOKIE}=${handheld.deviceId}.${handheld.token}`;
      await deviceReceiptPrinter(handheldCookie, true);
      const both = await on(handheldCookie);

      const workingOrderId = randomUUID();
      const park = await app.request("/api/working-orders", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({
          dining: "eat_in",
          id: workingOrderId,
          lines: [{ menuItemId: each.menuItemId, quantity: "2" }],
        }),
      });
      expect(park.status).toBe(200);
      const placed = await app.request(`/api/working-orders/${workingOrderId}/place`, {
        method: "POST",
        headers: { cookie: both },
      });
      expect(placed.status).toBe(200);
      expect(await drawerOpenRows()).toEqual([]);
      const collect = await paySavedBill(
        app,
        both,
        workingOrderId,
        "3.00",
        method === "cash" ? { method, tendered: "3.00" } : { method, entry: "manual" },
      );

      expect(collect.status).toBe(200);
      expect(await saleIdOf(workingOrderId)).toBeDefined();
      expect(await drawerOpenRows()).toEqual([]);
      expect((await jobs()).drawer).toEqual([]);
    },
  );
});

describe("a sale cannot hand over settled extras or options", () => {
  async function recorded() {
    return (
      await suite.db.execute(sql`
        select (select count(*) from sales) as sales,
               (select count(*) from working_orders) as orders,
               (select count(*) from verifactu_records) as recordCount`)
    ).rows[0];
  }

  it.each(["frozenExtras", "frozenOptions"] as const)(
    "refuses a line carrying %s and files nothing",
    async (key) => {
      const { cfg, menuId, available, operatorId } = await setupVenue();
      const product = available.find((item) => item.pricingUnit === "each")!;
      const lists = await withTransaction(suite.db, async (tx) => {
        const cheese = await createProduct(tx, {
          categoryId: null,
          name: "Queso",
          pricingUnit: "each",
          unitPrice: "9.00",
        });
        const extras = await createExtraList(
          tx,
          {
            name: "Extras",
            customerName: null,
            kitchenName: null,
            minPicks: 0,
            maxPicks: 2,
            active: true,
            items: [{ productId: cheese.id, maxQuantity: 2, preselected: false, price: "0.35" }],
          },
          LOCALE,
        );
        const options = await createOptionList(
          tx,
          {
            name: "Preparación",
            customerName: null,
            kitchenName: null,
            defaultLabelId: null,
            active: true,
            labels: [{ name: "Frío", customerName: null, kitchenName: null, available: true }],
          },
          LOCALE,
        );
        await writeProductModifiers(tx, product.id, [
          { kind: "extras", id: extras.id },
          { kind: "options", id: options.id },
        ]);
        await publishWorkingMenu(tx, menuId);
        return { cheese, extras, options };
      });
      // The list sells this cheese at 0.35, two at most.
      const settled = {
        frozenExtras: [
          {
            productId: lists.cheese.id,
            name: "Queso",
            descriptions: {},
            kitchenName: null,
            price: "0.00",
            listId: lists.extras.id,
            quantity: 7,
          },
        ],
        frozenOptions: [
          {
            listName: { [LOCALE]: "Preparación" },
            listCustomerName: null,
            listKitchenName: null,
            labelName: { [LOCALE]: "Frío" },
            labelCustomerName: null,
            labelKitchenName: null,
          },
        ],
      };
      expect(lists.extras.items.map((item) => item.productId)).toEqual([
        settled.frozenExtras[0]!.productId,
      ]);
      const app = new Hono();
      mountTillApi(
        app,
        { ...apiDeps(cfg), cardProvider: new SimulatorPaymentProvider(suite.db) },
        noopLog,
      );
      const deviceCookie = await enrolTillCookie(cfg, await createTillProfile());
      const cookie = await loginSession(app, cfg, operatorId, deviceCookie);
      const before = await recorded();
      const id = randomUUID();
      const lines = [
        {
          menuItemId: product.menuItemId,
          quantity: "1",
          options: [{ listId: lists.options.id, labelId: lists.options.labels[0]!.id }],
          [key]: settled[key],
        },
      ];
      const response = await payFreshBasket(app, cookie, id, lines, {
        method: "cash",
        tendered: "10.00",
      });
      expect(response.status, await response.clone().text()).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid", params: { field: "lines" } },
      });
      expect(await recorded()).toEqual(before);
    },
  );
});

describe("a weighed line's filed rows and hash input stay as they are while its paper is printed", () => {
  // The instant and NIF are fixed so the hash input below is the same on every run.
  const PINNED_NIF = "29999997Q";
  const PINNED_INSTANT = new Date("2026-06-15T10:00:00.000Z");
  const PRINTER_80: EscSetting = { paperWidth: "80mm", resolution: "180dpi" };

  function fixedClock(): TrustedClock {
    return {
      now: () => ({
        instant: new Date(PINNED_INSTANT),
        offsetMinutes: 120,
        confident: true,
        confidence: "anchored",
        anchorAgeSeconds: 0,
      }),
      anchor: () => {
        throw new Error("till-api.fiscal-sale-paths.test: anchor() is not used by recordSale");
      },
      currentAnchor: () => null,
    };
  }

  async function filedRows(saleId: string) {
    const rowsOf = async (query: ReturnType<typeof sql>) =>
      (await suite.db.execute<Record<string, unknown>>(query)).rows;
    return {
      sales: await rowsOf(sql`select * from sales where id = ${saleId}`),
      saleLines: await rowsOf(
        sql`select * from sale_lines where sale_id = ${saleId} order by line_no`,
      ),
      records: await rowsOf(sql`select * from verifactu_records where sale_id = ${saleId}`),
    };
  }

  const hashInput = (record: Record<string, unknown>) =>
    buildCadena(fromRegistroRow(decodeRegistroRow(record)));

  /** Pays one dish in cash through the sale route, at the fixed instant. `print` gives the lines
   *  holding `name` on the roll, in two languages, and on the A4 page. */
  async function sellPinned(
    cfg: TradingContext,
    operatorId: string,
    dish: Record<string, unknown>,
  ) {
    const pinnedClock = fixedClock();
    const pinnedBackend = new VerifactuBackend({
      clock: pinnedClock,
      db: suite.db,
      environment: deploymentEnvironment(process.env),
      deploymentEnvironment: deploymentEnvironment(process.env),
    });
    const app = new Hono();
    mountTillApi(app, { ...apiDeps(cfg), backend: pinnedBackend, clock: pinnedClock }, noopLog);
    const cookie = await loginSession(app, cfg, operatorId);
    const sold = await payFreshBasket(app, cookie, randomUUID(), [dish], {
      method: "cash",
      tendered: "10.00",
    });
    expect(sold.status, await sold.clone().text()).toBe(200);
    const [sale] = await suite.db.select({ id: sales.id }).from(sales);
    const saleId = sale!.id;
    const print = (name: string) =>
      withTransaction(suite.db, async (tx) => {
        const roll = async (language: string) =>
          decodeTicket(
            await layOutSaleReceipt(pinnedBackend, tx, cfg, saleId, false, PRINTER_80, language),
          )
            .split("\n")
            .filter((line) => line.includes(name));
        return {
          es: await roll("es-ES"),
          en: await roll("en-GB"),
          a4: pageRows(await readReceiptEmailDocument(pinnedBackend, tx, cfg, saleId)).filter(
            ([item]) => item!.includes(name),
          ),
        };
      });
    return { saleId, print };
  }

  // Generated ids, references to them and the creation time differ between two runs of the same code.
  const varies = (...columns: string[]) =>
    Object.fromEntries(columns.map((column) => [column, expect.any(String)]));
  const VARYING = {
    sales: varies(
      "id",
      "device_id",
      "series_id",
      "node_id",
      "operator_id",
      "receipt_department_id",
      "working_order_id",
    ),
    saleLines: {
      ...varies("id", "sale_id", "product_id", "menu_id", "menu_version_id"),
      // Only the category's id varies.
      classification: expect.stringMatching(
        /^\{"reporting":\[\{"id":"[0-9a-f-]{36}","name":"Comida"\}\]\}$/,
      ),
    },
    records: varies("id", "device_id", "node_id", "sif_id", "sale_id", "creado_en"),
  };

  it("sells 0.350 kg of ham, prints the roll and the A4 page, and leaves the filed rows unchanged", async () => {
    const { cfg, available, operatorId } = await setupVenue(PINNED_NIF);
    const ham = available.find((product) => product.pricingUnit !== "each")!;
    const { saleId, print } = await sellPinned(cfg, operatorId, {
      menuItemId: ham.menuItemId,
      quantity: "0.350",
    });

    const before = await filedRows(saleId);
    expect(before.sales).toEqual([
      {
        ...VARYING.sales,
        source: "device",
        invoice_number: 1,
        issued_at: "2026-06-15T10:00:00.000Z",
        issued_offset_minutes: 120,
        total: 872,
        vat_breakdown: '[{"rate":"10.00","base":"7.93","tax":"0.79"}]',
        locale: "es-ES",
        invoice_locales: '["es-ES"]',
        fiscal_backend: "verifactu",
        fiscal_state: "recorded",
        corrects_sale_id: null,
        replaces_original: 0,
        correction_reason: null,
        restates_sale_id: null,
        restated_total: null,
        restated_vat_breakdown: null,
        credits_sale_id: null,
        supply_day: null,
        counterparty_tax_id: null,
        counterparty_legal_name: null,
        counterparty_country_code: null,
        counterparty_identifier_type: null,
        counterparty_identifier_country_code: null,
        counterparty_address: null,
        taxpayer_domicile: null,
        authorized_by: null,
        receipt_guest_count: null,
        receipt_trading_name: "Sala principal",
        receipt_prints_trading_name: 1,
      },
    ]);
    expect(before.saleLines).toEqual([
      {
        ...VARYING.saleLines,
        line_no: 1,
        name: "Jamón cortado",
        descriptions: '{"es-ES":"Jamón cortado"}',
        variant_name: null,
        variant_descriptions: null,
        variant_kitchen_name: null,
        kitchen_name: null,
        option_snapshots: "[]",
        unit_name: '{"es":"kg"}',
        unit_precision: 3,
        quantity: 350,
        price_quantity: 1000,
        unit_price: 2264,
        vat_rate: 1000,
        line_total: 793,
        category: "Comida",
        parent_line_id: null,
        parent_product_id: null,
        line_gross: 872,
        list_gross: null,
        list_unit_price_gross: null,
        corrects_line_id: null,
        advance_role: null,
        deducts_sale_id: null,
        set_menu_role: null,
        set_menu_part: null,
      },
    ]);
    expect(before.records).toEqual([
      {
        ...VARYING.records,
        corrects_registro_id: null,
        source: "device",
        secuencia: 1,
        tipo_registro: "alta",
        id_emisor_factura: "29999997Q",
        num_serie_factura: "A/1",
        fecha_expedicion_factura: "2026-06-15",
        nombre_razon_emisor: "Deli Test SL",
        tipo_factura: "F2",
        subsanacion: null,
        rechazo_previo: null,
        sin_registro_previo: null,
        tipo_rectificativa: null,
        facturas_rectificadas: null,
        facturas_sustituidas: null,
        importe_rectificacion: null,
        fecha_operacion: null,
        destinatarios: null,
        descripcion_operacion: "Venta en establecimiento",
        desglose:
          '[{"ClaveRegimen":"01","TipoImpositivo":"10.00","BaseImponibleOimporteNoSujeto":"7.93","CuotaRepercutida":"0.79","CalificacionOperacion":"S1"}]',
        cuota_total: "0.79",
        importe_total: "8.72",
        primer_registro: 1,
        anterior_id_emisor_factura: null,
        anterior_num_serie_factura: null,
        anterior_fecha_expedicion_factura: null,
        anterior_huella: null,
        sistema_informatico:
          '{"NombreRazon":"Deli Test SL","NIF":"29999997Q","NombreSistemaInformatico":"Waitron","IdSistemaInformatico":"W1","Version":"0.0.0-dev","NumeroInstalacion":"1","TipoUsoPosibleSoloVerifactu":"S","TipoUsoPosibleMultiOT":"N","IndicadorMultiplesOT":"N"}',
        fecha_hora_huso_gen_registro: "2026-06-15T10:00:00.000Z",
        offset_minutos: 120,
        tipo_huella: "01",
        huella: "814577E7337408D12909E7029E02C6324FD7B57B7185041C539453042EF3F715",
        entorno: "preproduction",
      },
    ]);
    expect(hashInput(before.records[0]!)).toBe(
      "IDEmisorFactura=29999997Q&NumSerieFactura=A/1&FechaExpedicionFactura=15-06-2026" +
        "&TipoFactura=F2&CuotaTotal=0.79&ImporteTotal=8.72&Huella=" +
        "&FechaHoraHusoGenRegistro=2026-06-15T12:00:00+02:00",
    );

    const paper = await print("Jamón");
    expect(await filedRows(saleId)).toEqual(before);
    expect(paper).toEqual({
      es: ["0,35 kg Jamón cortado                 8,72"],
      en: ["0.35 kg Jamón cortado                 8.72"],
      a4: [["Jamón cortado", "0,35 kg", "", "8,72 €"]],
    });
  });

  it("sells water with a 0.350 kg extra of ham, prints the roll and the A4 page, and leaves the filed rows unchanged", async () => {
    const { cfg, menuId, available, operatorId } = await setupVenue(PINNED_NIF);
    const water = available.find((product) => product.pricingUnit === "each")!;
    const { listId, hamId } = await withTransaction(suite.db, async (tx) => {
      const [kg] = (
        await tx.execute<{ id: string }>(sql`select id from units where seed_key = 'kg'`)
      ).rows;
      const ham = await createProduct(tx, {
        categoryId: null,
        name: "Jamón ibérico",
        unitId: kg!.id,
        unitPrice: "90.00",
      });
      const list = await createExtraList(
        tx,
        {
          name: "Extras",
          customerName: null,
          kitchenName: null,
          minPicks: 0,
          maxPicks: 1,
          active: true,
          items: [
            {
              productId: ham.id,
              portion: "0.350",
              maxQuantity: 1,
              preselected: false,
              price: "3.50",
            },
          ],
        },
        LOCALE,
      );
      await writeProductModifiers(tx, water.id, [{ kind: "extras", id: list.id }]);
      await publishWorkingMenu(tx, menuId);
      return { listId: list.id, hamId: ham.id };
    });
    const { saleId, print } = await sellPinned(cfg, operatorId, {
      menuItemId: water.menuItemId,
      quantity: "1",
      extras: [{ listId, picks: [{ productId: hamId, quantity: 1 }] }],
    });

    const before = await filedRows(saleId);
    expect(before.sales).toMatchObject([
      { total: 500, vat_breakdown: '[{"rate":"10.00","base":"4.54","tax":"0.46"}]' },
    ]);
    expect(before.saleLines).toMatchObject([
      {
        line_no: 1,
        descriptions: '{"es-ES":"Agua mineral"}',
        unit_name: '{"es":"ud"}',
        quantity: 1000,
        line_total: 136,
        line_gross: 150,
      },
      {
        line_no: 2,
        descriptions: '{"es-ES":"Jamón ibérico"}',
        unit_name: '{"es":"kg"}',
        unit_precision: 3,
        quantity: 350,
        price_quantity: 350,
        line_total: 318,
        line_gross: 350,
      },
    ]);
    expect(before.records).toMatchObject([
      {
        descripcion_operacion: "Venta en establecimiento",
        desglose:
          '[{"ClaveRegimen":"01","TipoImpositivo":"10.00","BaseImponibleOimporteNoSujeto":"4.54","CuotaRepercutida":"0.46","CalificacionOperacion":"S1"}]',
        cuota_total: "0.46",
        importe_total: "5.00",
        huella: "D32B97511892BBA4F38EE6CEEF5B97857F80EFD0FE68F65DF8F7ED985FF3B446",
      },
    ]);
    expect(hashInput(before.records[0]!)).toBe(
      "IDEmisorFactura=29999997Q&NumSerieFactura=A/1&FechaExpedicionFactura=15-06-2026" +
        "&TipoFactura=F2&CuotaTotal=0.46&ImporteTotal=5.00&Huella=" +
        "&FechaHoraHusoGenRegistro=2026-06-15T12:00:00+02:00",
    );

    const paper = await print("Jamón");
    expect(await filedRows(saleId)).toEqual(before);
    expect(paper).toEqual({
      es: ["  0,35 kg Jamón ibérico               3,50"],
      en: ["  0.35 kg Jamón ibérico               3.50"],
      a4: [["Jamón ibérico", "0,35 kg", "", "3,50 €"]],
    });
  });
});
