import { setGuestSplit } from "../guest-split.js";
import { TORTE } from "./venue-dessert.js";
import { startVenueDay } from "./venue-day.js";
import { deviceProfiles, personStaffRoles, persons } from "@waitron/db";
import { ADJUSTMENTS_PERMISSIONS } from "@waitron/adjustments";
import { registerModulePermissions } from "@waitron/identity";
import {
  ensureFixtureJobRole,
  seedDeviceProfiles,
  seedDepartmentReceipt,
} from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { testTradingAdmission } from "./trading-admission.js";
import { observedClosingBody } from "./party-close-fixture.js";
import { getBillBalance } from "../bill-balance.js";
import { observedPaymentBody } from "./bill-payment-fixture.js";
import { placeOrder } from "./order-writer-fixture.js";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { departments } from "@waitron/venue-service";
import { readBillEditState, readPartyBillIds } from "../bill-editing.js";
import { issueOrderInvoice } from "./issue-order.js";
import { lineIdOf } from "./adjustment-venue.js";
import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import {
  devices as deviceRows,
  billPayments,
  floorZones,
  sales,
  tenders,
  withTransaction,
  workingOrders,
} from "@waitron/db";
import type { Database, Transaction } from "@waitron/db";
import { assignMenuToVenue, createMenu, createCategory, createProduct } from "@waitron/menu";
import { VerifactuBackend } from "@waitron/fiscal-verifactu";
import type { SoftwareIdentity } from "@waitron/fiscal-verifactu/src/software-identity.js";
import type { FiscalBackend, TrustedClock } from "@waitron/fiscal";
import { loginWithPin, type PinThrottle } from "@waitron/identity";
import { cardReaders, insertCapturedPayment } from "@waitron/payments";
import { FakePaymentProvider } from "@waitron/payments/src/testing/fake-provider.js";
import { createPrinter } from "@waitron/printing";
import { planVenue } from "@waitron/provisioning";
import {
  AppError,
  centsToDecimal,
  decimal,
  nodeId as brandNodeId,
  seriesId as brandSeriesId,
  workingOrderId as brandWorkingOrderId,
} from "@waitron/shared";
import type { CardProviderPool } from "../card-provider-pool.js";
import type { CustomerSearchList } from "../customer-search-list.js";
import type { DiskFullState } from "../disk-full-state.js";
import { deploymentEnvironment } from "../config.js";
import { DEVICE_COOKIE } from "../device-session.js";
import type { Logger } from "../logger.js";
import {
  ALL_MODULES,
  enabledBookingPayments,
  enabledCustomerBookings,
  enabledFloorAnnotators,
  enabledTableRemovals,
  VENUE_SERVICE,
} from "../modules.js";
import { createTable } from "./live-table.js";
import { floorLabelSuffix } from "./floor-label.js";
import type { DeviceRequestConfig } from "../trading-context.js";
import type { TradingAdmission } from "../trading-admission.js";
import { mountTillApi } from "../till-api.js";
import { systemClock } from "../till-backend.js";
import { SESSION_COOKIE } from "../till-session.js";
import { writeGroupedLines } from "./grouped-counter-order.js";
import { openPartyTab } from "./serve-line.js";
import { enrolDeviceForTest } from "./enrol.js";
import { offerProducts } from "./zone-offers.js";
import { partyRevisionOfOrder } from "../parties.js";
import { parkOrder } from "../working-order-open.js";
import { BASIC_ACTIONS, deviceRequestCfg } from "./session-device.js";
import { setTipsForTest } from "./payment-settings.js";
import { fixturePasswordHash, fixturePinHash } from "./known-secret-hashes.js";

/**
 * A provisioned venue for the bill payment suites that take a card on a reader: real Veri*Factu
 * filing, two enrolled tills each with its own reader, which it holds, and a {@link FakePaymentProvider} behind the
 * reader pool, so a suite can hold, stall, fail or crash a collect.
 */
const LOCALE = "es-ES";

// Each product's staff, customer-facing and kitchen names differ (docs/developers/products.md).
const MENU: { name: string; customer: string; kitchen: string; price: string }[] = [
  { name: "Seafood rice", customer: "Valencian rice", kitchen: "RICE PAN", price: "35.00" },
  { name: "Steak", customer: "Grilled ribeye", kitchen: "RIBEYE", price: "25.00" },
  { name: "Red wine bottle", customer: "Aged Rioja", kitchen: "RED BTL", price: "30.00" },
  { name: "House salad", customer: "Garden salad", kitchen: "SALAD", price: "12.00" },
  { name: TORTE, customer: "Cheesecake", kitchen: "SLICE", price: "18.00" },
  { name: "Small beer", customer: "Glass of lager", kitchen: "BEER SMALL", price: "3.00" },
  { name: "Croquettes", customer: "Ham croquettes", kitchen: "CROQ", price: "10.00" },
  { name: "Octopus", customer: "Galician octopus", kitchen: "OCTO", price: "20.00" },
];

/** The customer-facing name of the menu product staff call `name`. */
export function customerNameOf(name: string): string {
  const product = MENU.find((entry) => entry.name === name);
  if (product === undefined) throw new Error(`no menu product named ${name}`);
  return product.customer;
}

export interface BillVenue {
  seriesId: ReturnType<typeof brandSeriesId>;
  db: Database;
  backend: FiscalBackend;
  clock: TrustedClock;
  /** The box's device request configuration. */
  cfg: DeviceRequestConfig;
  card: FakePaymentProvider;
  /** Serves the fake card provider as `fake`. */
  pool: CardProviderPool;
  /** Tips on. */
  app: Hono;
  /** The same routes, tips on, on another clock. */
  appAt(clock: TrustedClock): Hono;
  /** The same routes, tips on, with these deps. */
  appWith(opts: {
    guestRing?: import("../till-api-deps.js").TillApiDeps["guestRing"];
    isPrimary?: () => boolean;
    clock?: TrustedClock;
    disk?: DiskFullState;
    log?: Logger;
    workforceEnabled?: boolean;
    attendance?: import("../till-api-deps.js").TillApiDeps["attendance"];
    /** In place of the venue's own seat, as a wrapped seat is handed to the routes. */
    backend?: FiscalBackend;
    clockUnconfirmed?: () => boolean;
    cardProvider?: import("../till-api-deps.js").TillApiDeps["cardProvider"];
    practiceMode?: boolean;
    /** Whether invoice email can be sent now; absent, it cannot. */
    invoiceEmailAvailable?: (tx: Transaction) => Promise<boolean>;
    pinThrottle?: PinThrottle;
    /** Absent, an admission that is ready. */
    admission?: TradingAdmission;
    /** In place of the box's own language. */
    locale?: string;
    customerSearch?: Pick<CustomerSearchList, "find">;
    /** Another box, on its own copy of the venue. */
    box?: { db: Database; cfg: DeviceRequestConfig };
  }): Hono;
  /** The first till's session and device. */
  cookie: string;
  /** The first till's device: `cookie`'s. */
  deviceId: string;
  /** The second till's session and device. */
  cookie2: string;
  /** A till whose profile does not declare `integrated-card-payment`. */
  cookieNoCard: string;
  /** The second till's device: `cookie2`'s. */
  device2Id: string;
  operatorId: string;
  /** The provisioned administrator, PIN 1234. */
  adminId: string;
  offerFor(name: string): string;
  zoneId: string;
}

const quiet: Logger = () => {};
const appDatabases = new WeakMap<Hono, Database>();

export function applyVenueUnderInstallation(name: string): typeof applyVenue {
  return (actions, deps) =>
    applyVenue(
      actions.map((action) =>
        action.kind === "create-series" ? { ...action, code: `${action.code}-${name}` } : action,
      ),
      deps,
      name,
    );
}

export async function provisionBillVenue(
  db: Database,
  // Unset, a historical fiscal identity, as existing-sale suites want. A suite whose box must pass a
  // real selection later hands the first setup it means to run.
  options: {
    apply?: typeof applyVenue;
    identity?: SoftwareIdentity;
    fullSeriesCode?: string;
    printReceipts?: boolean;
    dayCutover?: string;
  } = {},
): Promise<BillVenue> {
  registerModulePermissions(ADJUSTMENTS_PERMISSIONS);
  startVenueDay();
  const clock = systemClock();
  const backend = new VerifactuBackend({
    identity: options.identity,
    clock,
    db,
    environment: deploymentEnvironment(process.env),
    deploymentEnvironment: deploymentEnvironment(process.env),
  });
  const provisioned = await (options.apply ?? applyVenue)(
    planVenue(
      {
        country: "ES",
        taxId: "61000002T",
        legalName: "Cards SL",
        name: "Main room",
        fiscalTerritory: "ES-common",
        invoiceLocales: [LOCALE],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: options.dayCutover ?? "05:00",
        seriesCode: "A",
        ...(options.fullSeriesCode !== undefined && { fullSeriesCode: options.fullSeriesCode }),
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
    { db, modules: ALL_MODULES },
  );
  const cfg = await deviceRequestCfg(db, {
    nodeId: brandNodeId(provisioned.nodeId),
    locale: LOCALE,
    simplifiedInvoiceLimit: null,
  });
  const rows = await db.select().from(departments);
  for (const department of rows)
    await seedDepartmentReceipt(db, department.id, { operationDescription: "Restaurant" });
  const seeded = await withTransaction(db, async (tx) => {
    const cat = await createMenu(tx, { name: `Bill menu ${cfg.nodeId}` });
    const category = await createCategory(tx, { name: "Dishes" });
    const productIds = new Map<string, string>();
    for (const item of MENU) {
      const product = await createProduct(tx, {
        categoryId: category.id,
        name: item.name,
        customerName: { es: item.customer },
        kitchenName: item.kitchen,
        pricingUnit: "each",
        unitPrice: item.price,
      });
      productIds.set(item.name, product.id);
    }
    await assignMenuToVenue(tx, cat.id);
    const offers = await offerProducts(tx, { zone: "tables" });
    const [person] = await seedPersons(tx, {
      displayName: "Anna",
      pinHash: fixturePinHash("5555"),
      role: "staff",
    });
    const [admin] = await tx
      .select({ id: persons.id })
      .from(persons)
      .where(eq(persons.email, "owner@example.test"));
    await tx
      .insert(personStaffRoles)
      .values({ personId: admin!.id, staffRoleId: await ensureFixtureJobRole(tx) });
    const [profile, cashOnly] = await seedDeviceProfiles(tx, [
      {
        name: "Counter till",
        formFactor: "pos",
        capabilities: [
          ...BASIC_ACTIONS,
          "integrated-card-payment",
          ...(options.printReceipts ? (["print-receipt"] as const) : []),
          "open-cash-drawer",
          "take-cash",
        ],
      },
      {
        name: "Cash till",
        formFactor: "pos",
        capabilities: [...BASIC_ACTIONS, "open-cash-drawer", "take-cash"],
      },
    ]);
    const printer = await createPrinter(tx, {
      name: "Receipt printer",
      transport: "cloud_poll",
      pollId: `poll-${randomUUID()}`,
      hasCashDrawer: true,
    });
    const readers = await tx
      .insert(cardReaders)
      .values([
        { provider: "fake", providerRef: "reader-1", name: "Card reader 1" },
        { provider: "fake", providerRef: "reader-2", name: "Card reader 2" },
      ])
      .returning({ id: cardReaders.id });
    return {
      productIds,
      offers,
      personId: person!.id,
      profileId: profile!.id,
      cashOnlyProfileId: cashOnly!.id,
      printerId: printer.id,
      readerIds: readers.map((reader) => reader.id),
    };
  });
  const devices = [];
  for (const [index, name] of ["Bar", "Terrace"].entries()) {
    const device = await enrolDeviceForTest(db, cfg, { name, profileId: seeded.profileId });
    await db
      .update(deviceRows)
      .set({ cardReaderId: seeded.readerIds[index]! })
      .where(eq(deviceRows.id, device.deviceId));
    await db
      .update(cardReaders)
      .set({ heldByDeviceId: device.deviceId })
      .where(eq(cardReaders.id, seeded.readerIds[index]!));
    devices.push(device);
  }
  const cashOnlyDevice = await enrolDeviceForTest(db, cfg, {
    name: "Cash till",
    profileId: seeded.cashOnlyProfileId,
  });
  db.run(
    sql`update devices set receipt_printer_id = ${seeded.printerId}, payment_slip_printer_id = ${seeded.printerId}, cash_drawer_printer_id = ${seeded.printerId}`,
  );

  const card = new FakePaymentProvider(db);
  const pool: CardProviderPool = {
    get: (providerId) =>
      providerId === "fake"
        ? Promise.resolve(card)
        : Promise.reject(new AppError("payment.provider_unknown", { providerId })),
    evict: () => {},
  };
  await setTipsForTest(db, true);
  const mount = ({
    guestRing,
    isPrimary = () => true,
    clock: at = clock,
    disk,
    log = quiet,
    workforceEnabled,
    attendance,
    backend: seat = backend,
    clockUnconfirmed,
    cardProvider,
    practiceMode,
    invoiceEmailAvailable,
    pinThrottle,
    admission = testTradingAdmission(),
    locale = cfg.locale,
    customerSearch,
    box = { db, cfg },
  }: Parameters<BillVenue["appWith"]>[0] = {}): Hono => {
    const app = new Hono();
    mountTillApi(
      app,
      {
        admission,
        isPrimary,
        ...(guestRing && { guestRing }),
        db: box.db,
        backend: seat,
        clock: at,
        cfg: {
          ...box.cfg,
          locale,
          practiceMode,
          ...(clockUnconfirmed === undefined ? {} : { clockUnconfirmed }),
        },
        secureCookies: false,
        venueLocale: LOCALE,
        pool,
        ...(cardProvider && { cardProvider }),
        bookingPayments: enabledBookingPayments(ALL_MODULES),
        customerBookings: enabledCustomerBookings(ALL_MODULES),
        tableRemovals: enabledTableRemovals(ALL_MODULES),
        floorAnnotators: enabledFloorAnnotators(ALL_MODULES),
        ...(disk === undefined ? {} : { disk }),
        ...(workforceEnabled === undefined ? {} : { workforceEnabled }),
        ...(attendance === undefined ? {} : { attendance }),
        ...(clockUnconfirmed === undefined ? {} : { clockUnconfirmed }),
        ...(invoiceEmailAvailable === undefined ? {} : { invoiceEmailAvailable }),
        ...(pinThrottle === undefined ? {} : { pinThrottle }),
        ...(customerSearch === undefined ? {} : { customerSearch }),
      },
      log,
    );
    appDatabases.set(app, box.db);
    return app;
  };
  // The operator's shift on `device`, as signing in there opens it.
  const cookieFor = async (device: { deviceId: string; token: string }) => {
    const session = await withTransaction(db, (tx) =>
      loginWithPin(tx, { deviceId: device.deviceId, personId: seeded.personId, pin: "5555" }),
    );
    return `${SESSION_COOKIE}=${session.token}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
  };
  return {
    db,
    backend,
    clock,
    cfg,
    seriesId: brandSeriesId(provisioned.seriesIds[0]!),
    card,
    pool,
    app: mount(),
    appAt: (at) => mount({ clock: at }),
    appWith: mount,
    cookie: await cookieFor(devices[0]!),
    deviceId: devices[0]!.deviceId,
    cookie2: await cookieFor(devices[1]!),
    cookieNoCard: await cookieFor(cashOnlyDevice),
    device2Id: devices[1]!.deviceId,
    operatorId: seeded.personId,
    adminId: db.all<{ id: string }>(
      sql`select id from persons where email = 'owner@example.test'`,
    )[0]!.id,
    offerFor: (name) => seeded.offers.offerFor(seeded.productIds.get(name)!),
    zoneId: seeded.offers.zoneId,
  };
}

/** A fresh party's bill at a fresh table carrying one of each named dish, in order (line 1, 2, …). */
export function tabWith(venue: BillVenue, ...names: string[]): Promise<string> {
  return withTransaction(venue.db, async (tx) => {
    const table = await createTable(tx, {
      label: `M-${floorLabelSuffix()}`,
      zoneId: venue.zoneId,
    });
    const { tabId } = await openPartyTab(tx, venue.cfg, {
      tableId: table.id,
      lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    });
    return tabId;
  });
}

/**
 * {@link tabWith}'s bill with its lines stored grouped, as lines written before portions: for the
 * cases that edit part of a line in place.
 */
export function groupedTabWith(venue: BillVenue, ...names: string[]): Promise<string> {
  return withTransaction(venue.db, async (tx) => {
    const table = await createTable(tx, {
      label: `M-${floorLabelSuffix()}`,
      zoneId: venue.zoneId,
    });
    const { tabId } = await openPartyTab(tx, venue.cfg, { tableId: table.id });
    await writeGroupedLines(
      tx,
      venue.cfg,
      tabId,
      names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    );
    return tabId;
  });
}

export interface Answer {
  status: number;
  /** A refusal answers `{ error: { code, params } }`; read as its code and params. */
  json: Record<string, unknown>;
}

/** The refunds already on the receipt `saleId`, as a refund window reads them before a press. */
export const refundsSeenOn = async (app: Hono, cookie: string, saleId: string) =>
  (await send(app, cookie, "GET", `/api/transactions/${saleId}/give-back`)).json.refundIds;

export async function send(
  app: Hono,
  cookie: string,
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Answer> {
  const database = appDatabases.get(app);
  const payload =
    database === undefined
      ? body
      : await observedClosingBody(database, path, await observedPaymentBody(database, path, body));
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json", cookie, ...headers },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
  const text = await res.text();
  const parsed = res.headers.get("content-type")?.includes("json")
    ? (JSON.parse(text) as Record<string, unknown>)
    : { body: text };
  const json = (parsed.error as Record<string, unknown> | undefined) ?? parsed;
  return { status: res.status, json };
}

export async function cashPayment(
  venue: Pick<BillVenue, "db" | "app">,
  cookie: string,
  billId: string,
  tendered: string,
): Promise<Answer> {
  const { outstanding } = await getBillBalance(venue, billId, { now: new Date() });
  const path = `/api/working-orders/${billId}/payments`;
  const body = await observedPaymentBody(venue.db, path, {
    submissionId: randomUUID(),
    kind: "share",
    shareOf: 1,
    method: "cash",
    tendered,
    applied: outstanding,
    tip: "0.00",
  });
  return send(venue.app, cookie, "POST", path, body);
}

export async function takeCashContribution(
  venue: Pick<BillVenue, "app" | "cookie">,
  billId: string,
  amount: string,
  ownReceipt = false,
) {
  return takeContribution(venue, billId, amount, { ownReceipt });
}

/** Takes `amount` towards the bill, in cash or on the venue's card reader; its payment's id. */
export async function takeContribution(
  venue: Pick<BillVenue, "app" | "cookie">,
  billId: string,
  amount: string,
  {
    method = "cash",
    ownReceipt = false,
    tip = "0.00",
  }: { method?: "cash" | "card"; ownReceipt?: boolean; tip?: string } = {},
) {
  const path = `/api/working-orders/${billId}/payments`;
  const answer = await send(venue.app, venue.cookie, "POST", path, {
    submissionId: randomUUID(),
    kind: "contribution",
    amount,
    method,
    ...(method === "cash" ? { tendered: amount } : { entry: "reader" }),
    applied: amount,
    ...(tip === "0.00" ? { tip } : { addedTip: tip, tip }),
    ownReceipt,
  });
  if (answer.status !== 200) throw new Error(`Contribution answered ${JSON.stringify(answer)}`);
  return (answer.json.payment as { id: string }).id;
}

export async function refundCashAsManager(
  venue: Pick<BillVenue, "app" | "cookie" | "adminId">,
  billId: string,
  paymentId: string,
  amount: string,
) {
  const answer = await refundAsManager(venue, billId, paymentId, amount);
  if (answer.status !== 200) throw new Error(`Cash refund answered ${JSON.stringify(answer)}`);
}

/** Asks to give back `applied` of the bill's payment, approved by the administrator's PIN unless
 * `withoutPin`; the answer, whatever it is. */
export function refundAsManager(
  venue: Pick<BillVenue, "app" | "cookie" | "adminId">,
  billId: string,
  paymentId: string,
  applied: string,
  more: {
    submissionId?: string;
    tip?: string;
    overpaid?: true;
    withoutPin?: true;
    receipt?: unknown;
    manualConfirmed?: boolean;
    cashInstead?: true;
    drawer?: string;
    outside?: true;
    outsideNote?: string;
    split?: true;
    keptTip?: true;
  } = {},
): Promise<Answer> {
  return send(
    venue.app,
    venue.cookie,
    "POST",
    `/api/working-orders/${billId}/payments/${paymentId}/refunds`,
    {
      submissionId: more.submissionId ?? randomUUID(),
      appliedAmount: applied,
      tipAmount: more.tip ?? "0.00",
      reason: "Extra",
      ...(more.overpaid ? { overpaid: true } : {}),
      ...(more.withoutPin ? {} : { override: { personId: venue.adminId, pin: "1234" } }),
      ...(more.receipt === undefined ? {} : { receipt: more.receipt }),
      ...(more.manualConfirmed === undefined ? {} : { manualConfirmed: more.manualConfirmed }),
      ...(more.cashInstead ? { cashInstead: true } : {}),
      drawer: more.drawer,
      ...(more.outside ? { outside: true } : {}),
      outsideNote: more.outsideNote,
      ...(more.split ? { split: true } : {}),
      ...(more.keptTip ? { keptTip: true } : {}),
    },
  );
}

export function inTx<T>(
  venue: Pick<BillVenue, "db">,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return withTransaction(venue.db, fn);
}

export async function seedHandOverBeforePayment(
  venue: Pick<BillVenue, "db">,
  id: string,
): Promise<string> {
  const collectedAt = new Date().toISOString();
  await withTransaction(venue.db, (tx) =>
    tx.update(workingOrders).set({ collectedAt }).where(eq(workingOrders.id, id)),
  );
  return collectedAt;
}

export async function withTablePayFirst(venue: BillVenue, run: () => Promise<void>): Promise<void> {
  const set = (tablePayFirst: boolean) =>
    inTx(venue, (tx) =>
      tx.update(floorZones).set({ tablePayFirst }).where(eq(floorZones.id, venue.zoneId)),
    );
  await set(true);
  try {
    await run();
  } finally {
    await set(false);
  }
}

/** The revision of the party the bill belongs to, as a bill route is sent it. */
export async function partyRevisionOf(venue: BillVenue, billId: string): Promise<number> {
  const party = await inTx(venue, (tx) => partyRevisionOfOrder(tx, billId));
  return party!.revision;
}

/** The request paying for the bill's second line by reader, as the till would send it now. */
export async function torteByReaderBody(venue: BillVenue, sourceId: string, applied = "18.00") {
  const [party] = await inTx(venue, (tx) =>
    tx
      .select({ partyId: workingOrders.partyId })
      .from(workingOrders)
      .where(eq(workingOrders.id, sourceId)),
  );
  return {
    submissionId: randomUUID(),
    picks: [{ lineId: await lineIdOf(venue, sourceId, 2) }],
    partyId: party!.partyId,
    expectedPartyRevision: await partyRevisionOf(venue, sourceId),
    expectedEdits: [await inTx(venue, (tx) => readBillEditState(tx, sourceId))],
    method: "card",
    entry: "reader",
    applied,
    tip: "0.00",
  };
}

export function paymentRows(venue: BillVenue, billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select()
      .from(billPayments)
      .where(eq(billPayments.workingOrderId, billId))
      .orderBy(billPayments.createdAt),
  );
}

/** `venue`'s routes with a simplified-invoice limit of `limit`. */
export async function withSimplifiedInvoiceLimit<T>(
  venue: BillVenue,
  limit: string,
  run: (app: Hono) => Promise<T>,
): Promise<T> {
  const before = venue.cfg.simplifiedInvoiceLimit;
  venue.cfg.simplifiedInvoiceLimit = decimal(limit);
  try {
    return await run(venue.appWith({}));
  } finally {
    venue.cfg.simplifiedInvoiceLimit = before;
  }
}

export async function statusOf(venue: Pick<BillVenue, "db">, billId: string): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .select({ status: workingOrders.status })
      .from(workingOrders)
      .where(eq(workingOrders.id, billId)),
  );
  return row!.status;
}

/** What a crash straight after P1 leaves: a pending card payment no provider was asked about. */
export async function strandedPending(
  venue: BillVenue,
  billId: string,
  applied: number,
  tip = 0,
  device = { deviceId: venue.device2Id },
  ownReceipt = false,
): Promise<string> {
  const [row] = await inTx(venue, (tx) =>
    tx
      .insert(billPayments)
      .values({
        workingOrderId: billId,
        submissionId: randomUUID(),
        fingerprint: "stranded",
        kind: "contribution",
        method: "card",
        applied,
        tip,
        state: "pending",
        requestedBy: venue.operatorId,
        source: "device",
        deviceId: device.deviceId,
        ...(ownReceipt ? { ownReceipt, invoiceType: "F2" as const } : {}),
      })
      .returning({ id: billPayments.id }),
  );
  return row!.id;
}

/** A pending card payment of `applied` cents whose provider row captured that amount. */
export async function capturedPendingPayment(
  venue: BillVenue,
  billId: string,
  applied: number,
  device?: { deviceId: string },
): Promise<string> {
  const id = await strandedPending(venue, billId, applied, 0, device);
  await inTx(venue, (tx) =>
    insertCapturedPayment(tx, {
      origin: venue.cfg.origin,
      nodeId: venue.cfg.nodeId,
      workingOrderId: brandWorkingOrderId(billId),
      provider: "fake",
      paymentRef: `captured-${randomUUID()}`,
      amount: centsToDecimal(applied),
      settledAt: new Date(),
      billPaymentId: id,
    }),
  );
  return id;
}

export function fiscalRecordCount(venue: Pick<BillVenue, "db">, billId?: string): number {
  const records = sql`
    select cast(count(*) as text) as count
    from verifactu_records r
  `;
  const [row] = venue.db.all<{ count: string }>(
    billId === undefined
      ? records
      : sql`${records}
    join sales s on s.id = r.sale_id
    where s.working_order_id = ${billId}
  `,
  );
  return Number(row!.count);
}

export async function tendersOfBill(venue: BillVenue, billId: string) {
  return inTx(venue, (tx) =>
    tx
      .select({
        method: tenders.method,
        amount: tenders.amount,
        tip: tenders.tipAmount,
        billPaymentId: tenders.billPaymentId,
        saleDeviceId: sales.deviceId,
      })
      .from(tenders)
      .innerJoin(sales, eq(sales.id, tenders.saleId))
      .where(eq(sales.workingOrderId, billId)),
  );
}

/**
 * A party seated through the till's routes at a fresh table, made with `createTable`, one of each
 * named dish sent to the kitchen as one group on the bill seating opens, in order (line 1, 2, …).
 * `revision` is the party's after the order.
 */
export function seatedWith(venue: BillVenue, ...names: string[]) {
  return seatedWithRelease(venue, names, "fire");
}
export function seatedHeldWith(venue: BillVenue, ...names: string[]) {
  return seatedWithRelease(venue, names, "hold");
}
async function seatedWithRelease(
  venue: BillVenue,
  names: string[],
  release: "fire" | "hold",
): Promise<{ partyId: string; tabId: string; tableId: string; revision: number }> {
  const { id: tableId } = await withTransaction(venue.db, (tx) =>
    createTable(tx, { label: `Table s${floorLabelSuffix()}`, zoneId: venue.zoneId }),
  );
  const seated = await send(venue.app, venue.cookie, "POST", `/api/tables/${tableId}/seat`, {});
  if (seated.status !== 200) throw new Error(`seatedWith: seating answered ${seated.status}`);
  const partyId = seated.json.partyId as string;
  await inTx(venue, (tx) =>
    VENUE_SERVICE.writePartyAllergy(tx, partyId, { answer: "none", guests: [] }, venue.operatorId),
  );
  if (names.length > 0) {
    const ordered = await send(venue.app, venue.cookie, "POST", `/api/parties/${partyId}/groups`, {
      expectedEdit: await inTx(venue, (tx) => readBillEditState(tx, seated.json.tabId as string)),
      submissionId: randomUUID(),
      expectedPartyRevision: seated.json.revision,
      groups: [
        {
          lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
          release,
        },
      ],
    });
    if (ordered.status !== 200) throw new Error(`seatedWith: ordering answered ${ordered.status}`);
  }
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${partyId}`,
  );
  return { partyId, tabId: seated.json.tabId as string, tableId, revision: row!.revision };
}

/** Park and place an order of `names`, optionally seed its invoice, run `beforeMove` on the sent order,
 * then move it through the route. */
export async function placedCounterBillMovedTo(
  venue: BillVenue,
  zoneId: string,
  party: { partyId: string; tableId: string },
  issued = false,
  beforeMove?: (id: string) => Promise<void>,
  names = [TORTE],
): Promise<string> {
  const id = randomUUID();
  const deps = { db: venue.db, backend: venue.backend, clock: venue.clock };
  await parkOrder(deps, venue.cfg, {
    id,
    lines: names.map((name) => ({ menuItemId: venue.offerFor(name), quantity: "1" })),
    zoneId,
    operatorId: venue.operatorId,
  });
  if (issued)
    await issueOrderInvoice(
      { ...deps, admission: testTradingAdmission() },
      venue.cfg,
      id,
      venue.operatorId,
    );
  await placeOrder({ ...deps, admission: testTradingAdmission() }, venue.cfg, id, venue.operatorId);
  if (beforeMove !== undefined) await beforeMove(id);
  await moveCounterBillTo(venue, id, party);
  return id;
}

/** Moves a Counter order to a party's table through the route. */
export async function moveCounterBillTo(
  venue: BillVenue,
  id: string,
  party: { partyId: string; tableId: string },
): Promise<void> {
  const [row] = venue.db.all<{ revision: number }>(
    sql`select revision from parties where id = ${party.partyId}`,
  );
  const moved = await send(venue.app, venue.cookie, "POST", `/api/bills/${id}/move`, {
    to: { tableId: party.tableId },
    expectedEdits: await withTransaction(venue.db, async (tx) => {
      const edits = [];
      for (const billId of [id, ...(await readPartyBillIds(tx, [party.partyId]))].sort())
        edits.push(await readBillEditState(tx, billId));
      return edits;
    }),
    otherPartyId: party.partyId,
    expectedOtherPartyRevision: row!.revision,
  });
  if (moved.status !== 200) {
    throw new Error(`moveCounterBillTo: moving answered ${moved.status}`);
  }
}

export async function withoutDrawerRight(
  venue: BillVenue,
  profileId: string,
  run: () => Promise<void>,
) {
  const profile = eq(deviceProfiles.id, profileId);
  const [saved] = await venue.db.select().from(deviceProfiles).where(profile);
  const capabilities = saved!.capabilities as string[];
  await venue.db
    .update(deviceProfiles)
    .set({
      capabilities: capabilities.filter((entry) => entry !== "open-cash-drawer"),
    })
    .where(profile);
  try {
    await run();
  } finally {
    await venue.db.update(deviceProfiles).set({ capabilities }).where(profile);
  }
}

export function startTwoShares(venue: Pick<BillVenue, "db" | "clock">, billId: string) {
  return inTx(venue, (tx) =>
    setGuestSplit(
      tx,
      { submissionId: randomUUID(), billId, set: { kind: "start", people: 2 } },
      null,
      venue.clock.now().instant,
      undefined,
      undefined,
    ),
  );
}
